const express = require('express');
const EducationCourse = require('../models/EducationCourse');
const EducationCourseState = require('../models/EducationCourseState');
const requireAdmin = require('../middleware/requireAdmin');
const { requireTrustedOrigin } = require('../middleware/requireTrustedOrigin');
const { adminApiRateLimit, sensitiveOperationRateLimit } = require('../middleware/rateLimits');

const router = express.Router();
const removeLegacyHtmlCourse = async () => {
  const existingState = await EducationCourseState.findOneAndUpdate(
    { _id: 'remove-legacy-html-course-v1' },
    { $setOnInsert: { initializedAt: new Date() } },
    { upsert: true, new: false },
  ).lean();
  if (existingState) return;
  await EducationCourse.deleteOne({ slug: 'html' });
};
const slugify = (name) => name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const shape = (course) => ({
  id: String(course._id), name: course.name, slug: course.slug,
  eyebrow: course.eyebrow || `${course.name} course`,
  pageTitle: course.pageTitle || `Learn ${course.name}`,
  description: course.description,
  menus: (course.menus || []).map((menu) => ({
    id: String(menu._id), title: menu.title,
    submenus: (menu.submenus || []).map((submenu) => ({
      id: String(submenu._id), title: submenu.title, description: submenu.description,
      points: submenu.points, code: submenu.code,
    })),
  })),
});

const validateCourses = (courses) => {
  if (!Array.isArray(courses) || courses.length > 100) return null;
  const result = [];
  for (const course of courses) {
    if (!course || typeof course.name !== 'string' || !course.name.trim() || course.name.trim().length > 100
      || typeof course.description !== 'string' || course.description.length > 1000
      || (course.eyebrow !== undefined && (typeof course.eyebrow !== 'string' || course.eyebrow.length > 100))
      || (course.pageTitle !== undefined && (typeof course.pageTitle !== 'string' || course.pageTitle.length > 160))
      || !Array.isArray(course.menus) || course.menus.length > 100) return null;
    const menus = [];
    for (const menu of course.menus) {
      if (!menu || typeof menu.title !== 'string' || !menu.title.trim() || menu.title.trim().length > 120
        || !Array.isArray(menu.submenus) || menu.submenus.length > 200) return null;
      const submenus = [];
      for (const submenu of menu.submenus) {
        if (!submenu || typeof submenu.title !== 'string' || !submenu.title.trim() || submenu.title.trim().length > 120
          || typeof submenu.description !== 'string' || submenu.description.length > 5000
          || typeof submenu.code !== 'string' || submenu.code.length > 12000
          || !Array.isArray(submenu.points) || submenu.points.length > 30
          || submenu.points.some((point) => typeof point !== 'string' || point.length > 500)) return null;
        submenus.push({ title: submenu.title.trim(), description: submenu.description.trim(), points: submenu.points, code: submenu.code });
      }
      menus.push({ title: menu.title.trim(), submenus });
    }
    result.push({
      name: course.name.trim(), slug: slugify(course.name),
      eyebrow: typeof course.eyebrow === 'string' ? course.eyebrow.trim() : `${course.name.trim()} course`,
      pageTitle: typeof course.pageTitle === 'string' ? course.pageTitle.trim() : `Learn ${course.name.trim()}`,
      description: course.description.trim(), menus,
    });
  }
  if (result.some((course) => !course.slug) || new Set(result.map((course) => course.slug)).size !== result.length) return null;
  return result;
};

router.get('/', async (req, res) => {
  try {
    await removeLegacyHtmlCourse();
    const courses = await EducationCourse.find({}).sort({ name: 1 }).lean();
    return res.json({ success: true, courses: courses.map(shape) });
  } catch (error) {
    console.error('Failed to load education courses:', error.message);
    return res.status(500).json({ message: 'Could not load education courses.' });
  }
});

router.get('/admin', requireAdmin, adminApiRateLimit, async (req, res) => {
  try {
    await removeLegacyHtmlCourse();
    const courses = await EducationCourse.find({}).sort({ name: 1 }).lean();
    return res.json({ success: true, courses: courses.map(shape) });
  } catch (error) {
    console.error('Failed to load admin education courses:', error.message);
    return res.status(500).json({ message: 'Could not load education courses.' });
  }
});

router.put('/admin', requireTrustedOrigin, requireAdmin, adminApiRateLimit, async (req, res) => {
  const courses = validateCourses(req.body?.courses);
  if (!courses) return res.status(400).json({ message: 'Course, menu, or submenu content is invalid. Check required names and content limits.' });
  if (Buffer.byteLength(JSON.stringify(courses), 'utf8') > 28 * 1024) {
    return res.status(413).json({ message: 'Course content is too large. Save it in smaller sections.' });
  }
  try {
    await removeLegacyHtmlCourse();
    for (const course of courses) {
      await EducationCourse.updateOne({ slug: course.slug }, {
        $set: { ...course, createdBy: req.authUser.id },
      }, { upsert: true, runValidators: true });
    }
    await EducationCourse.deleteMany({ slug: { $nin: courses.map((course) => course.slug) } });
    const saved = await EducationCourse.find({}).sort({ name: 1 }).lean();
    return res.json({ success: true, courses: saved.map(shape), message: 'Education courses saved.' });
  } catch (error) {
    console.error('Failed to save education courses:', error.message);
    return res.status(500).json({ message: 'Could not save education courses.' });
  }
});

router.delete('/:id', requireTrustedOrigin, requireAdmin, sensitiveOperationRateLimit, async (req, res) => {
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(400).json({ message: 'Invalid course ID.' });
  try {
    const course = await EducationCourse.findByIdAndDelete(req.params.id).select('name').lean();
    if (!course) return res.status(404).json({ message: 'Course not found.' });
    return res.json({ success: true, message: `${course.name} was deleted.` });
  } catch (error) {
    console.error('Failed to delete education course:', error.message);
    return res.status(500).json({ message: 'Could not delete this course.' });
  }
});

router.get('/:slug', async (req, res) => {
  try {
    await removeLegacyHtmlCourse();
    const course = await EducationCourse.findOne({ slug: req.params.slug }).lean();
    if (!course) return res.status(404).json({ message: 'Course not found.' });
    return res.json({ success: true, course: shape(course) });
  } catch (error) {
    console.error('Failed to load education course:', error.message);
    return res.status(500).json({ message: 'Could not load this course.' });
  }
});

module.exports = router;
