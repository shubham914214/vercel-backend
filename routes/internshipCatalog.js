const express = require('express');
const router = express.Router();
const multer = require('multer');
const InternshipOpportunity = require('../models/InternshipOpportunity');
const requireAdmin = require('../middleware/requireAdmin');
const { requireTrustedOrigin } = require('../middleware/requireTrustedOrigin');
const { adminApiRateLimit } = require('../middleware/rateLimits');
const {
  getInternshipLogoContentType,
  getInternshipLogoPath,
  removeInternshipLogo,
  saveInternshipLogo,
} = require('../utils/internshipLogoStorage');

const logoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
}).single('logo');
const parseLogoUpload = (req, res, next) => logoUpload(req, res, (error) => {
  if (error instanceof multer.MulterError) {
    const message = error.code === 'LIMIT_FILE_SIZE'
      ? 'Logo image must be 2 MB or smaller.'
      : 'Could not process the logo image.';
    return res.status(400).json({ message });
  }
  if (error) return res.status(400).json({ message: 'Could not process the logo image.' });
  return next();
});

const reservedSlugs = new Set([
  'frontend-developer-intern', 'ai-product-intern', 'ui-ux-design-intern',
  'business-analyst-intern', 'cybersecurity-intern', 'marketing-intern',
]);
const slugify = (value) => value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const toPublicOpportunity = (item) => ({
  id: String(item._id), slug: item.slug,
  logoUrl: item.logoFilename
    ? `/api/internship-catalog/logos/${encodeURIComponent(item.logoFilename)}`
    : item.logoUrl || '',
  title: item.title, category: item.category,
  duration: item.duration, stipend: item.stipend, type: item.type, description: item.description,
  tags: item.tags || [], accent: item.accent || 'from-cyan-500 to-teal-600',
  overview: item.overview || '', responsibilities: item.responsibilities || [],
  learning: item.learning || [], projectFocus: item.projectFocus || '',
  tools: item.tools || [], mentor: item.mentor || '', timeline: item.timeline || '',
  eligibility: item.eligibility || '', applicationSteps: item.applicationSteps || [],
});

const parseTags = (rawTags) => {
  if (Array.isArray(rawTags)) return rawTags.map((tag) => String(tag).trim()).filter(Boolean).slice(0, 12);
  if (typeof rawTags !== 'string' || !rawTags.trim()) return [];
  try {
    const parsed = JSON.parse(rawTags);
    if (Array.isArray(parsed)) return parsed.map((tag) => String(tag).trim()).filter(Boolean).slice(0, 12);
  } catch {
    // Also accept a comma-separated list for older callers.
  }
  return rawTags.split(',').map((tag) => tag.trim()).filter(Boolean).slice(0, 12);
};

router.get('/logos/:filename', async (req, res) => {
  const filename = req.params.filename;
  const filePath = getInternshipLogoPath(filename);
  const contentType = getInternshipLogoContentType(filename);
  if (!filePath || !contentType) return res.status(404).json({ message: 'Logo image not found.' });

  res.set({
    'Content-Type': contentType,
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  });
  return res.sendFile(filePath, (error) => {
    if (error && !res.headersSent) res.status(error.code === 'ENOENT' ? 404 : 500).end();
  });
});

router.get('/', async (req, res) => {
  try {
    const opportunities = await InternshipOpportunity.find({ recordType: 'opportunity' }).sort({ createdAt: -1 }).lean();
    return res.status(200).json({ success: true, opportunities: opportunities.map(toPublicOpportunity) });
  } catch (error) {
    console.error('Failed to load internship opportunities:', error.message);
    return res.status(500).json({ message: 'Could not load internship opportunities.' });
  }
});

router.get('/admin', requireAdmin, async (req, res) => {
  try {
    const opportunities = await InternshipOpportunity.find({ recordType: 'opportunity' }).sort({ createdAt: -1 }).lean();
    return res.status(200).json({ success: true, opportunities: opportunities.map(toPublicOpportunity) });
  } catch (error) {
    console.error('Failed to load admin internship opportunities:', error.message);
    return res.status(500).json({ message: 'Could not load internship fields.' });
  }
});

router.get('/:slug', async (req, res) => {
  try {
    const opportunity = await InternshipOpportunity.findOne({ slug: req.params.slug, recordType: 'opportunity' }).lean();
    if (!opportunity) return res.status(404).json({ message: 'Internship opportunity not found.' });
    return res.status(200).json({ success: true, opportunity: toPublicOpportunity(opportunity) });
  } catch (error) {
    console.error('Failed to load internship opportunity:', error.message);
    return res.status(500).json({ message: 'Could not load this internship opportunity.' });
  }
});

router.post('/', requireTrustedOrigin, requireAdmin, adminApiRateLimit, parseLogoUpload, async (req, res) => {
  let savedLogoFilename = '';
  try {
    const fields = ['title', 'category', 'duration', 'stipend', 'description'];
    const values = {};
    for (const field of fields) {
      const value = typeof req.body[field] === 'string' ? req.body[field].trim() : '';
      if (!value || value.length > ({ title: 120, category: 80, duration: 30, stipend: 60, description: 2000 })[field]) {
        return res.status(400).json({ message: `Enter a valid ${field}.` });
      }
      values[field] = value;
    }
    const opportunityTextPattern = /^[\p{L}\p{N} .,'&()/-]+$/u;
    if (!opportunityTextPattern.test(values.title)) {
      return res.status(400).json({ message: 'Internship title contains unsupported characters.' });
    }
    if (!/^[\p{L}\p{N} .,'&()/-]+$/u.test(values.category)) return res.status(400).json({ message: 'Internship field contains unsupported characters.' });
    if (!/^(1|2|3|4|5|6) months?$/i.test(values.duration)) return res.status(400).json({ message: 'Duration must be between 1 and 6 months.' });
    const type = req.body.type;
    if (!['Remote', 'Hybrid', 'On-site'].includes(type)) return res.status(400).json({ message: 'Select a valid work mode.' });
    const tags = parseTags(req.body.tags);
    if (tags.some((tag) => tag.length > 40)) return res.status(400).json({ message: 'Each skill tag must be 40 characters or fewer.' });

    const slug = slugify(values.title);
    if (!slug) return res.status(400).json({ message: 'Internship title must contain letters or numbers.' });
    if (reservedSlugs.has(slug) || await InternshipOpportunity.exists({ slug, recordType: 'opportunity' })) {
      return res.status(409).json({ message: 'An internship already uses this title. Choose a different title.' });
    }
    if (req.file) {
      const savedLogo = await saveInternshipLogo(req.file.buffer);
      if (!savedLogo) return res.status(400).json({ message: 'Logo must be a valid PNG, JPEG, or WebP image.' });
      savedLogoFilename = savedLogo.filename;
    }
    const opportunity = await InternshipOpportunity.create({
      ...values,
      logoFilename: savedLogoFilename,
      logoUrl: '',
      slug,
      type,
      tags,
      recordType: 'opportunity',
      createdBy: req.authUser.id,
    });
    return res.status(201).json({ success: true, opportunity: toPublicOpportunity(opportunity) });
  } catch (error) {
    if (savedLogoFilename) await removeInternshipLogo(savedLogoFilename).catch(() => {});
    if (error.code === 11000) return res.status(409).json({ message: 'An internship already uses this title. Choose a different title.' });
    console.error('Failed to create internship opportunity:', error.message);
    return res.status(500).json({ message: 'Could not save the internship opportunity.' });
  }
});

router.put('/:id', requireTrustedOrigin, requireAdmin, adminApiRateLimit, parseLogoUpload, async (req, res) => {
  let savedLogoFilename = '';
  try {
    if (!/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(400).json({ message: 'Invalid internship field ID.' });
    const existingOpportunity = await InternshipOpportunity.findOne({ _id: req.params.id, recordType: 'opportunity' })
      .select('logoFilename logoUrl')
      .lean();
    if (!existingOpportunity) return res.status(404).json({ message: 'Internship field not found.' });
    const fields = ['title', 'category', 'duration', 'stipend', 'description'];
    const values = {};
    for (const field of fields) {
      const value = typeof req.body[field] === 'string' ? req.body[field].trim() : '';
      if (!value || value.length > ({ title: 120, category: 80, duration: 30, stipend: 60, description: 2000 })[field]) {
        return res.status(400).json({ message: `Enter a valid ${field}.` });
      }
      values[field] = value;
    }
    if (!/^[\p{L}\p{N} .,'&()/-]+$/u.test(values.title) || !/^[\p{L}\p{N} .,'&()/-]+$/u.test(values.category)) {
      return res.status(400).json({ message: 'Title or internship field contains unsupported characters.' });
    }
    if (!/^(1|2|3|4|5|6) months?$/i.test(values.duration)) return res.status(400).json({ message: 'Duration must be between 1 and 6 months.' });
    const type = req.body.type;
    if (!['Remote', 'Hybrid', 'On-site'].includes(type)) return res.status(400).json({ message: 'Select a valid work mode.' });
    const tags = parseTags(req.body.tags);
    if (tags.some((tag) => tag.length > 40)) return res.status(400).json({ message: 'Each skill tag must be 40 characters or fewer.' });
    const removeLogo = req.body.removeLogo === 'true';
    if (req.file) {
      const savedLogo = await saveInternshipLogo(req.file.buffer);
      if (!savedLogo) return res.status(400).json({ message: 'Logo must be a valid PNG, JPEG, or WebP image.' });
      savedLogoFilename = savedLogo.filename;
    }
    const logoUpdate = req.file
      ? { logoFilename: savedLogoFilename, logoUrl: '' }
      : removeLogo
        ? { logoFilename: '', logoUrl: '' }
        : {};
    const opportunity = await InternshipOpportunity.findOneAndUpdate(
      { _id: req.params.id, recordType: 'opportunity' },
      { $set: { ...values, ...logoUpdate, type, tags } },
      { returnDocument: 'after', runValidators: true },
    ).lean();
    if (!opportunity) {
      if (savedLogoFilename) await removeInternshipLogo(savedLogoFilename).catch(() => {});
      return res.status(404).json({ message: 'Internship field not found.' });
    }
    if (savedLogoFilename || removeLogo) {
      await removeInternshipLogo(existingOpportunity.logoFilename).catch((error) => {
        console.error('Could not remove replaced internship logo:', error.message);
      });
    }
    return res.status(200).json({ success: true, opportunity: toPublicOpportunity(opportunity) });
  } catch (error) {
    if (savedLogoFilename) await removeInternshipLogo(savedLogoFilename).catch(() => {});
    console.error('Failed to update internship opportunity:', error.message);
    return res.status(500).json({ message: 'Could not update the internship field.' });
  }
});

router.delete('/:id', requireTrustedOrigin, requireAdmin, adminApiRateLimit, async (req, res) => {
  try {
    if (!/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(400).json({ message: 'Invalid internship field ID.' });
    const opportunity = await InternshipOpportunity.findOneAndDelete({ _id: req.params.id, recordType: 'opportunity' }).select('title logoFilename').lean();
    if (!opportunity) return res.status(404).json({ message: 'Internship field not found.' });
    await removeInternshipLogo(opportunity.logoFilename).catch((error) => {
      console.error('Could not remove deleted internship logo:', error.message);
    });
    return res.status(200).json({ success: true, message: `${opportunity.title} was removed from the internship website.` });
  } catch (error) {
    console.error('Failed to delete internship opportunity:', error.message);
    return res.status(500).json({ message: 'Could not delete the internship field.' });
  }
});

module.exports = router;
