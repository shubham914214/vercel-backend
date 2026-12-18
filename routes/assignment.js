const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
const multer = require('multer');
const router = express.Router();
const AssignmentSubmission = require('../models/AssignmentSubmission');
const WeeklyAssignment = require('../models/WeeklyAssignment');
const Internship = require('../models/InternshipApplication');
const InternshipOpportunity = require('../models/InternshipOpportunity');
const User = require('../models/User');
const requireAuth = require('../middleware/requireAuth');
const { requireTrustedOrigin } = require('../middleware/requireTrustedOrigin');
const { encryptBuffer, decryptBuffer } = require('../utils/fieldEncryption');
const requireAdmin = require('../middleware/requireAdmin');
const { UPLOAD_DIR: uploadDir } = require('../config/storage');

fs.mkdirSync(uploadDir, { recursive: true, mode: 0o700 });
const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/pdf' && path.extname(file.originalname).toLowerCase() === '.pdf') return cb(null, true);
    return cb(new Error('Only PDF files are allowed.'));
  },
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 2, fieldSize: 1000 },
});
const runUpload = (req, res, next) => upload.single('assignment')(req, res, (error) => {
  if (error) return res.status(400).json({ message: error.code === 'LIMIT_FILE_SIZE' ? 'Assignment must be 10 MB or smaller.' : error.message });
  return next();
});
const requireStudent = (req, res, next) => req.authUser.role === 'student'
  ? next()
  : res.status(403).json({ message: 'Student accounts only can submit assignments.' });

const formatWeeklyAssignment = (assignment) => ({
  id: assignment._id,
  weekNumber: assignment.weekNumber,
  field: assignment.field || null,
  title: assignment.title,
  description: assignment.description,
  dueAt: assignment.dueAt,
  registrationStart: assignment.registrationStart || null,
  registrationEnd: assignment.registrationEnd || null,
  recipientCount: Array.isArray(assignment.recipientIds) ? assignment.recipientIds.length : null,
  createdAt: assignment.createdAt,
});

const legacyFieldBySlug = {
  'frontend-developer-intern': 'web-development',
  'ai-product-intern': 'data-science',
  'ui-ux-design-intern': 'design',
  'business-analyst-intern': 'business',
  'cybersecurity-intern': 'security',
  'marketing-intern': 'marketing',
};
const fieldDisplayNames = {
  'web-development': 'Web Development',
  'data-science': 'Data Science',
  design: 'Design',
  business: 'Business',
  security: 'Security',
  marketing: 'Marketing',
};
const normalizeFieldKey = (value) => {
  const key = String(value || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return key === 'software-dev' ? 'web-development' : key;
};
const getApplicationFieldKey = (application) => application.internshipField
  ? normalizeFieldKey(application.internshipField)
  : legacyFieldBySlug[application.internshipSlug] || normalizeFieldKey(application.internshipSlug);

const parseRegistrationRange = (startValue, endValue) => {
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  if (!datePattern.test(startValue || '') || !datePattern.test(endValue || '')) return { error: 'Select a valid application start and end date.' };
  const start = new Date(`${startValue}T00:00:00.000Z`);
  const end = new Date(`${endValue}T23:59:59.999Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())
    || start.toISOString().slice(0, 10) !== startValue
    || end.toISOString().slice(0, 10) !== endValue
    || start > end) return { error: 'The application date range is invalid.' };
  return { start, end };
};

const getEligibleStudents = async ({ field, startDate, endDate, weekNumber }) => {
  const range = parseRegistrationRange(startDate, endDate);
  if (range.error) return { error: range.error };
  if (typeof field !== 'string' || !/^[a-z0-9-]{1,100}$/.test(field)) return { error: 'Select a valid internship field.' };
  const applications = await Internship.find({
    applicantId: { $ne: null },
    createdAt: { $gte: range.start, $lte: range.end },
  }).select('internshipField internshipSlug applicantId createdAt').sort({ createdAt: 1 }).lean();
  const appliedAtByStudent = new Map();
  applications.forEach((application) => {
    if (getApplicationFieldKey(application) !== field) return;
    const studentId = String(application.applicantId);
    if (!appliedAtByStudent.has(studentId)) appliedAtByStudent.set(studentId, application.createdAt);
  });
  const matchingApplications = [...appliedAtByStudent.keys()];
  const users = matchingApplications.length
    ? await User.find({ _id: { $in: matchingApplications }, role: 'student' })
      .select('_id name email createdAt').sort({ createdAt: 1 }).lean()
    : [];
  const previousAssignments = users.length
    ? await WeeklyAssignment.find({
      weekNumber: Number(weekNumber),
      $or: [
        { recipientIds: { $in: users.map((user) => user._id) } },
        { field: { $in: [null, ''] } },
      ],
    }).select('field recipientIds').lean()
    : [];
  const legacyAssignmentWasGlobal = previousAssignments.some((assignment) => !assignment.field);
  const alreadyAssignedIds = legacyAssignmentWasGlobal
    ? users.map((user) => user._id)
    : previousAssignments.flatMap((assignment) => assignment.recipientIds || []);
  const alreadyAssignedSet = new Set(alreadyAssignedIds.map(String));
  const eligible = users
    .filter((user) => !alreadyAssignedSet.has(String(user._id)))
    .map((user) => ({ ...user, appliedAt: appliedAtByStudent.get(String(user._id)) }));
  return {
    field,
    start: range.start,
    end: range.end,
    matchingCount: users.length,
    alreadyAssignedCount: users.length - eligible.length,
    eligible,
  };
};

router.get('/admin/fields', requireAdmin, async (req, res) => {
  try {
    const [applications, opportunities] = await Promise.all([
      Internship.find({ applicantId: { $ne: null } }).select('internshipField internshipSlug internshipTitle applicantId').lean(),
      InternshipOpportunity.find({ recordType: 'opportunity' }).select('category title').lean(),
    ]);
    const fieldsByKey = new Map();
    opportunities.forEach((opportunity) => {
      const fieldKey = normalizeFieldKey(opportunity.category);
      if (!fieldKey) return;
      const entry = fieldsByKey.get(fieldKey) || { slug: fieldKey, title: opportunity.category, students: new Set() };
      entry.title = opportunity.category;
      fieldsByKey.set(fieldKey, entry);
    });
    applications.forEach((application) => {
      const fieldKey = getApplicationFieldKey(application);
      if (!fieldKey) return;
      const label = fieldDisplayNames[fieldKey] || application.internshipField || application.internshipTitle || fieldKey;
      const entry = fieldsByKey.get(fieldKey);
      if (!entry) return;
      if (!fieldDisplayNames[fieldKey]) entry.title = label;
      entry.students.add(String(application.applicantId));
    });
    const fields = [...fieldsByKey.values()]
      .map((field) => ({ slug: field.slug, title: field.title, studentCount: field.students.size }))
      .sort((a, b) => a.title.localeCompare(b.title));
    return res.status(200).json({ success: true, fields });
  } catch (error) {
    console.error('Failed to load assignment fields:', error.message);
    return res.status(500).json({ message: 'Could not load internship fields.' });
  }
});

router.get('/admin/preview', requireAdmin, async (req, res) => {
  try {
    const weekNumber = Number(req.query.weekNumber);
    if (!Number.isInteger(weekNumber) || weekNumber < 1 || weekNumber > 52) return res.status(400).json({ message: 'Week number must be between 1 and 52.' });
    const slot = await getEligibleStudents({ field: req.query.field, startDate: req.query.startDate, endDate: req.query.endDate, weekNumber });
    if (slot.error) return res.status(400).json({ message: slot.error });
    return res.status(200).json({
      success: true,
      matchingCount: slot.matchingCount,
      alreadyAssignedCount: slot.alreadyAssignedCount,
      eligibleCount: slot.eligible.length,
      eligibleStudents: slot.eligible.map((user) => ({ id: user._id, name: user.name, email: user.email, appliedAt: user.appliedAt })),
    });
  } catch (error) {
    console.error('Failed to preview assignment slot:', error.message);
    return res.status(500).json({ message: 'Could not preview this assignment slot.' });
  }
});

router.get('/weekly', requireAuth, requireStudent, async (req, res) => {
  try {
    const assignments = await WeeklyAssignment.find({
      $or: [
        { recipientIds: req.authUser.id },
        { recipientIds: { $exists: false } },
      ],
    }).sort({ weekNumber: 1, createdAt: -1 }).lean();
    return res.status(200).json({ success: true, assignments: assignments.map(formatWeeklyAssignment) });
  } catch (error) {
    console.error('Failed to load weekly assignments:', error.message);
    return res.status(500).json({ message: 'Failed to load weekly assignments.' });
  }
});

router.get('/admin/weekly', requireAdmin, async (req, res) => {
  try {
    const assignments = await WeeklyAssignment.find({}).sort({ weekNumber: 1, createdAt: -1 }).lean();
    return res.status(200).json({ success: true, assignments: assignments.map(formatWeeklyAssignment) });
  } catch (error) {
    console.error('Failed to load admin weekly assignments:', error.message);
    return res.status(500).json({ message: 'Failed to load weekly assignments.' });
  }
});

router.delete('/admin/weekly', requireTrustedOrigin, requireAdmin, async (req, res) => {
  try {
    const weekNumber = Number(req.query.weekNumber);
    const field = typeof req.query.field === 'string' ? req.query.field : '';
    if (!Number.isInteger(weekNumber) || weekNumber < 1 || weekNumber > 52) {
      return res.status(400).json({ message: 'Week number must be between 1 and 52.' });
    }
    if (!field || (field !== '__all__' && !/^[a-z0-9-]{1,100}$/.test(field))) {
      return res.status(400).json({ message: 'Select a valid internship domain.' });
    }
    const fieldFilter = field === '__all__' ? { $in: [null, ''] } : field;
    const result = await WeeklyAssignment.deleteMany({ weekNumber, field: fieldFilter });
    return res.status(200).json({
      success: true,
      deletedCount: result.deletedCount || 0,
      message: `Deleted ${result.deletedCount || 0} assignment${result.deletedCount === 1 ? '' : 's'} for Week ${weekNumber}.`,
    });
  } catch (error) {
    console.error('Failed to delete weekly assignment group:', error.message);
    return res.status(500).json({ message: 'Could not delete assignments for this week.' });
  }
});

router.get('/admin/submissions', requireAdmin, async (req, res) => {
  try {
    const groupedSubmissions = await AssignmentSubmission.aggregate([
      {
        $group: {
          _id: '$studentId',
          assignmentCount: { $sum: 1 },
          lastSubmittedAt: { $max: '$createdAt' },
        },
      },
      { $sort: { lastSubmittedAt: -1 } },
    ]);
    const studentIds = groupedSubmissions.map((group) => group._id);
    const users = studentIds.length
      ? await User.find({ _id: { $in: studentIds }, role: 'student' }).select('_id name email').lean()
      : [];
    const userById = new Map(users.map((user) => [String(user._id), user]));
    const students = groupedSubmissions.flatMap((group) => {
      const user = userById.get(String(group._id));
      if (!user) return [];
      return [{
        id: user._id,
        name: user.name,
        email: user.email,
        assignmentCount: group.assignmentCount,
        lastSubmittedAt: group.lastSubmittedAt,
      }];
    });

    return res.status(200).json({
      success: true,
      total: students.length,
      students,
    });
  } catch (error) {
    console.error('Failed to load admin assignment student summaries:', error.message);
    return res.status(500).json({ message: 'Could not load students with assignment submissions.' });
  }
});

router.get('/admin/submissions/students/:studentId', requireAdmin, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.studentId)) {
      return res.status(400).json({ message: 'Invalid student ID.' });
    }
    const student = await User.findOne({ _id: req.params.studentId, role: 'student' })
      .select('_id name email')
      .lean();
    if (!student) return res.status(404).json({ message: 'Student account not found.' });

    const submissions = await AssignmentSubmission.find({ studentId: student._id })
      .sort({ createdAt: -1 })
      .select('assignmentTitle approvalStatus approvedAt file.originalName file.size createdAt')
      .lean();
    return res.status(200).json({
      success: true,
      student: { id: student._id, name: student.name, email: student.email },
      total: submissions.length,
      submissions: submissions.map((submission) => ({
        id: submission._id,
        assignmentTitle: submission.assignmentTitle,
        approvalStatus: submission.approvalStatus || 'pending',
        approvedAt: submission.approvedAt || null,
        filename: submission.file.originalName,
        size: submission.file.size,
        submittedAt: submission.createdAt,
      })),
    });
  } catch (error) {
    console.error('Failed to load student assignment submissions:', error.message);
    return res.status(500).json({ message: 'Could not load this student’s assignments.' });
  }
});

router.patch('/admin/submissions/:submissionId/approve', requireTrustedOrigin, requireAdmin, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.submissionId)) {
      return res.status(400).json({ message: 'Invalid assignment submission ID.' });
    }
    const submission = await AssignmentSubmission.findById(req.params.submissionId)
      .select('approvalStatus approvedAt');
    if (!submission) return res.status(404).json({ message: 'Assignment submission not found.' });

    if (submission.approvalStatus !== 'approved') {
      submission.approvalStatus = 'approved';
      submission.approvedAt = new Date();
      await submission.save();
    }

    return res.status(200).json({
      success: true,
      message: 'Assignment approved. The student can now see the approval in their dashboard.',
      submission: {
        id: String(submission._id),
        approvalStatus: submission.approvalStatus,
        approvedAt: submission.approvedAt,
      },
    });
  } catch (error) {
    console.error('Failed to approve assignment submission:', error.message);
    return res.status(500).json({ message: 'Could not approve this assignment.' });
  }
});

router.get('/admin/submissions/:submissionId/file', requireAdmin, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.submissionId)) {
      return res.status(400).json({ message: 'Invalid assignment submission ID.' });
    }
    const submission = await AssignmentSubmission.findById(req.params.submissionId)
      .select('file.filename file.originalName file.encryptedData');
    if (!submission) return res.status(404).json({ message: 'Assignment submission not found.' });

    let pdf;
    if (Buffer.isBuffer(submission.file?.encryptedData)) {
      pdf = decryptBuffer(submission.file.encryptedData);
    } else {
      const storedFilename = submission.file?.filename;
      if (typeof storedFilename !== 'string' || !/^[0-9a-f-]{36}\.pdf\.enc$/i.test(storedFilename)) {
        return res.status(404).json({ message: 'Assignment file not found.' });
      }
      const filePath = path.resolve(uploadDir, storedFilename);
      if (path.dirname(filePath) !== path.resolve(uploadDir)) {
        return res.status(404).json({ message: 'Assignment file not found.' });
      }
      const encryptedFile = await fs.promises.readFile(filePath);
      pdf = decryptBuffer(encryptedFile);
    }
    if (pdf.subarray(0, 5).toString('ascii') !== '%PDF-') {
      return res.status(404).json({ message: 'Assignment file is invalid.' });
    }
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="student-assignment.pdf"',
      'Content-Length': String(pdf.length),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    });
    return res.status(200).send(pdf);
  } catch (error) {
    if (error.code === 'ENOENT') return res.status(404).json({ message: 'Assignment file not found.' });
    console.error('Failed to download admin assignment submission:', error.message);
    return res.status(500).json({ message: 'Could not download this assignment.' });
  }
});

router.post('/admin/weekly', requireTrustedOrigin, requireAdmin, async (req, res) => {
  try {
    const weekNumber = Number(req.body.weekNumber);
    const field = typeof req.body.field === 'string' ? req.body.field.trim() : '';
    const startDate = typeof req.body.startDate === 'string' ? req.body.startDate : '';
    const endDate = typeof req.body.endDate === 'string' ? req.body.endDate : '';
    const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
    const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
    const dueAt = req.body.dueAt ? new Date(req.body.dueAt) : null;
    if (!Number.isInteger(weekNumber) || weekNumber < 1 || weekNumber > 52) {
      return res.status(400).json({ message: 'Week number must be between 1 and 52.' });
    }
    const slot = await getEligibleStudents({ field, startDate, endDate, weekNumber });
    if (slot.error) return res.status(400).json({ message: slot.error });
    if (!title || title.length > 120) return res.status(400).json({ message: 'Enter a title up to 120 characters.' });
    const descriptionText = description.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
    if (!descriptionText || descriptionText.length > 2000 || description.length > 10000) return res.status(400).json({ message: 'Enter assignment details up to 2000 characters.' });
    if (req.body.dueAt && Number.isNaN(dueAt.getTime())) return res.status(400).json({ message: 'Enter a valid due date.' });
    if (!slot.eligible.length) return res.status(400).json({ message: slot.matchingCount ? 'All matching interns already received an assignment for this week.' : 'No interns in this field applied during the selected slot.' });

    const assignment = await WeeklyAssignment.create({
      weekNumber,
      field: slot.field,
      title,
      description,
      dueAt,
      registrationStart: slot.start,
      registrationEnd: slot.end,
      recipientIds: slot.eligible.map((user) => user._id),
      createdBy: req.authUser.id,
    });
    return res.status(201).json({
      success: true,
      message: `Week ${weekNumber} assignment sent to ${slot.eligible.length} eligible interns.`,
      assignment: formatWeeklyAssignment(assignment),
    });
  } catch (error) {
    console.error('Failed to send weekly assignment:', error.message);
    return res.status(500).json({ message: 'Weekly assignment could not be sent.' });
  }
});

router.get('/my-submissions', requireAuth, requireStudent, async (req, res) => {
  try {
    const submissions = await AssignmentSubmission.find({ studentId: req.authUser.id })
      .sort({ createdAt: -1 }).select('assignmentTitle approvalStatus approvedAt file.originalName file.size createdAt').lean();
    return res.status(200).json({ success: true, submissions: submissions.map((submission) => ({
      id: submission._id,
      assignmentTitle: submission.assignmentTitle,
      approvalStatus: submission.approvalStatus || 'pending',
      approvedAt: submission.approvedAt || null,
      filename: submission.file.originalName,
      size: submission.file.size,
      submittedAt: submission.createdAt,
    })) });
  } catch (error) {
    console.error('Failed to load assignment submissions:', error.message);
    return res.status(500).json({ message: 'Failed to load assignment submissions.' });
  }
});

router.post('/submit', requireTrustedOrigin, requireAuth, requireStudent, runUpload, async (req, res) => {
  try {
    const assignmentTitle = typeof req.body.assignmentTitle === 'string' ? req.body.assignmentTitle.trim() : '';
    if (!assignmentTitle || assignmentTitle.length > 120) return res.status(400).json({ message: 'Enter an assignment title up to 120 characters.' });
    if (!req.file) return res.status(400).json({ message: 'Choose a PDF assignment file to upload.' });
    if (req.file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') return res.status(400).json({ message: 'The uploaded assignment is not a valid PDF file.' });

    const filename = `${crypto.randomUUID()}.pdf.enc`;
    const submission = await AssignmentSubmission.create({
      studentId: req.authUser.id,
      assignmentTitle,
      file: {
        filename,
        originalName: path.basename(req.file.originalname).slice(0, 180),
        encryptedData: encryptBuffer(req.file.buffer),
        size: req.file.size,
      },
    });
    return res.status(201).json({
      message: 'Assignment uploaded successfully.',
      submission: {
        id: submission._id,
        assignmentTitle: submission.assignmentTitle,
        filename: submission.file.originalName,
        size: submission.file.size,
        submittedAt: submission.createdAt,
        approvalStatus: submission.approvalStatus,
        approvedAt: submission.approvedAt,
      },
    });
  } catch (error) {
    console.error('Assignment upload failed:', error.message);
    return res.status(500).json({ message: 'Assignment could not be uploaded.' });
  }
});

module.exports = router;
