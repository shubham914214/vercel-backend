const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const router = express.Router();
const Internship = require('../models/InternshipApplication');
const User = require('../models/User');
const InternshipOpportunity = require('../models/InternshipOpportunity');
const requireAuth = require('../middleware/requireAuth');
const { requireTrustedOrigin } = require('../middleware/requireTrustedOrigin');
const { applicationRateLimit, certificateVerificationRateLimit } = require('../middleware/rateLimits');
const { encryptBuffer, encryptString } = require('../utils/fieldEncryption');
const { createCertificatePdf } = require('../utils/certificatePdf');
const sendApplicationConfirmation = require('../utils/sendApplicationConfirmation');
const { UPLOAD_DIR: uploadDir } = require('../config/storage');

fs.mkdirSync(uploadDir, { recursive: true, mode: 0o700 });

const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/pdf' && path.extname(file.originalname).toLowerCase() === '.pdf') {
      cb(null, true);
      return;
    }
    cb(new Error('Only PDF files are allowed.'));
  },
  limits: { fileSize: 3 * 1024 * 1024, files: 1, fields: 12, fieldSize: 10000 },
});

const runUpload = (req, res, next) => {
  upload.single('resume')(req, res, (error) => {
    if (error) {
      return res.status(400).json({
        message: error.code === 'LIMIT_FILE_SIZE' ? 'Resume must be 3 MB or smaller.' : error.message,
      });
    }
    next();
  });
};

const fieldRules = {
  name: { max: 100, pattern: /^[\p{L} .'-]+$/u },
  email: { max: 254, pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
  adharCard: { max: 12, pattern: /^\d{12}$/ },
  mobileNumber: { max: 15, pattern: /^\+?[\d -]{10,15}$/ },
  address: { max: 500, pattern: /^[\p{L}\p{N}\s.,#'/-]+$/u },
  collegeName: { max: 150, pattern: /^[\p{L}\p{N} .,'&()/-]+$/u },
  internshipDuration: { max: 20, pattern: /^(1|2|3|4|5|6) months?$/ },
  internshipTitle: { max: 150, pattern: /^[\p{L}\p{N} .,'&()/-]+$/u },
  internshipSlug: { max: 100, pattern: /^[a-z0-9-]+$/ },
  company: { max: 150, pattern: /^[\p{L}\p{N} .,'&()/-]+$/u },
};

const legacyFieldsBySlug = {
  'frontend-developer-intern': 'Software Dev',
  'ai-product-intern': 'Data Science',
  'ui-ux-design-intern': 'Design',
  'business-analyst-intern': 'Business',
  'cybersecurity-intern': 'Security',
  'marketing-intern': 'Marketing',
};

const cleanAndValidate = (fields) => {
  const cleaned = {};

  for (const [field, rule] of Object.entries(fieldRules)) {
    const value = typeof fields[field] === 'string' ? fields[field].trim() : '';
    if (!value || value.length > rule.max || !rule.pattern.test(value)) {
      return { error: `Invalid ${field}.` };
    }
    cleaned[field] = value;
  }

  const internshipField = typeof fields.internshipField === 'string' ? fields.internshipField.trim() : '';
  if (internshipField && (internshipField.length > 80 || !/^[\p{L}\p{N} .,'&()/-]+$/u.test(internshipField))) {
    return { error: 'Invalid internship field.' };
  }
  cleaned.internshipField = internshipField || legacyFieldsBySlug[cleaned.internshipSlug] || cleaned.internshipTitle;

  cleaned.email = cleaned.email.toLowerCase();
  return { value: cleaned };
};

const requireStudent = (req, res, next) => {
  if (req.authUser.role !== 'student') {
    return res.status(403).json({ message: 'Student accounts only can access personal certificates.' });
  }
  return next();
};

router.get('/certificates/verify/:certificateNumber', certificateVerificationRateLimit, async (req, res) => {
  try {
    const certificateNumber = typeof req.params.certificateNumber === 'string'
      ? req.params.certificateNumber
      : '';
    if (!/^[A-Z0-9-]{5,40}$/.test(certificateNumber)) {
      return res.status(200).json({ success: true, valid: false });
    }

    const certificate = await Internship.findOne({
      certificateNumber,
      certificateIssuedAt: { $ne: null },
    })
      .select('name internshipTitle internshipDuration certificateIssuedAt certificateNumber')
      .collation({ locale: 'simple' })
      .lean();

    if (!certificate) return res.status(200).json({ success: true, valid: false });

    return res.status(200).json({
      success: true,
      valid: true,
      certificate: {
        name: certificate.name,
        internshipTitle: certificate.internshipTitle,
        duration: certificate.internshipDuration,
        issuedAt: certificate.certificateIssuedAt,
        certificateNumber: certificate.certificateNumber,
      },
    });
  } catch (error) {
    console.error('Failed to verify certificate:', error.message);
    return res.status(500).json({ message: 'Could not verify this certificate right now.' });
  }
});

router.get('/certificates/verify/:certificateNumber/preview', certificateVerificationRateLimit, async (req, res) => {
  try {
    const certificateNumber = typeof req.params.certificateNumber === 'string'
      ? req.params.certificateNumber
      : '';
    if (!/^[A-Z0-9-]{5,40}$/.test(certificateNumber)) {
      return res.status(404).json({ message: 'Issued certificate not found.' });
    }

    const certificate = await Internship.findOne({
      certificateNumber,
      certificateIssuedAt: { $ne: null },
    })
      .select('name internshipTitle internshipDuration certificateIssuedAt certificateNumber')
      .collation({ locale: 'simple' })
      .lean();

    if (!certificate) return res.status(404).json({ message: 'Issued certificate not found.' });

    const pdf = createCertificatePdf({
      name: certificate.name,
      internshipTitle: certificate.internshipTitle,
      duration: certificate.internshipDuration,
      issuedAt: certificate.certificateIssuedAt,
      certificateNumber: certificate.certificateNumber,
    });
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline',
      'Content-Length': String(pdf.length),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    return res.status(200).send(pdf);
  } catch (error) {
    console.error('Failed to render verified certificate:', error.message);
    return res.status(500).json({ message: 'Could not display this certificate right now.' });
  }
});

router.get('/my-profile-card', requireAuth, requireStudent, async (req, res) => {
  try {
    const [student, latestApplication] = await Promise.all([
      User.findOne({ _id: req.authUser.id, role: 'student' }).select('_id name email').lean(),
      Internship.findOne({ applicantId: req.authUser.id }).sort({ createdAt: -1 }).select('company internshipField internshipSlug internshipTitle').lean(),
    ]);
    if (!student) return res.status(404).json({ message: 'Student account not found.' });

    return res.status(200).json({
      success: true,
      profile: {
        studentId: String(student._id),
        name: student.name,
        email: student.email,
        companyName: latestApplication?.company || null,
        internshipDomain: latestApplication
          ? latestApplication.internshipField || legacyFieldsBySlug[latestApplication.internshipSlug] || latestApplication.internshipTitle
          : null,
      },
    });
  } catch (error) {
    console.error('Failed to load student profile card:', error.message);
    return res.status(500).json({ message: 'Could not load your student profile card.' });
  }
});

router.get('/my-certificates', requireAuth, requireStudent, async (req, res) => {
  try {
    const certificates = await Internship.find({ applicantId: req.authUser.id, certificateIssuedAt: { $ne: null } })
      .sort({ certificateIssuedAt: -1 })
      .select('internshipTitle internshipDuration certificateIssuedAt certificateNumber')
      .lean();

    return res.status(200).json({
      success: true,
      certificates: certificates.map((certificate) => ({
        id: certificate._id,
        internshipTitle: certificate.internshipTitle,
        internshipDuration: certificate.internshipDuration,
        issuedAt: certificate.certificateIssuedAt,
        certificateNumber: certificate.certificateNumber,
      })),
    });
  } catch (error) {
    console.error('Failed to load student certificates:', error.message);
    return res.status(500).json({ message: 'Failed to load certificates.' });
  }
});

router.get('/my-certificates/:id/download', requireAuth, requireStudent, async (req, res) => {
  try {
    if (!/^[a-f\d]{24}$/i.test(req.params.id)) {
      return res.status(400).json({ message: 'Invalid certificate ID.' });
    }

    const certificate = await Internship.findOne({
      _id: req.params.id,
      applicantId: req.authUser.id,
      certificateIssuedAt: { $ne: null },
    })
      .select('name internshipTitle internshipDuration certificateIssuedAt certificateNumber')
      .lean();

    if (!certificate) {
      return res.status(404).json({ message: 'Issued certificate not found.' });
    }

    const pdf = createCertificatePdf({
      name: certificate.name,
      internshipTitle: certificate.internshipTitle,
      duration: certificate.internshipDuration,
      issuedAt: certificate.certificateIssuedAt,
      certificateNumber: certificate.certificateNumber,
    });
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="Nexus-SDR-Certificate-${certificate._id}.pdf"`,
      'Content-Length': String(pdf.length),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    return res.status(200).send(pdf);
  } catch (error) {
    console.error('Failed to download student certificate:', error.message);
    return res.status(500).json({ message: 'Failed to download certificate.' });
  }
});

router.post('/apply', requireTrustedOrigin, requireAuth, (req, res, next) => {
  if (req.authUser.role !== 'student') {
    return res.status(403).json({ message: 'Student accounts only can submit applications.' });
  }
  return next();
}, applicationRateLimit, runUpload, async (req, res) => {
  let storedResumePath;
  try {
    const {
      name,
      email,
      adharCard,
      mobileNumber,
      address,
      collegeName,
      internshipDuration,
      internshipField,
      internshipTitle,
      internshipSlug,
      company,
      message,
    } = req.body;

    const validatedFields = cleanAndValidate({
      name: req.authUser.name,
      email: req.authUser.email,
      adharCard,
      mobileNumber,
      address,
      collegeName,
      internshipDuration,
      internshipField,
      internshipTitle,
      internshipSlug,
      company,
      message,
    });

    if (validatedFields.error) {
      return res.status(400).json({ message: validatedFields.error });
    }
    const selectedInternship = await InternshipOpportunity.findOne({
      slug: validatedFields.value.internshipSlug,
      recordType: 'opportunity',
    }).select('category').lean();
    if (!selectedInternship) return res.status(400).json({ message: 'Selected internship is no longer available.' });
    validatedFields.value.internshipField = selectedInternship.category;
    const internMessage = typeof message === 'string' ? message.trim() : '';
    if (internMessage.length > 1000) return res.status(400).json({ message: 'Message or query must be 1000 characters or fewer.' });

    if (!req.file) {
      return res.status(400).json({ message: 'Resume file is required.' });
    }

    if (req.file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      return res.status(400).json({ message: 'The uploaded resume is not a valid PDF file.' });
    }

    const filename = `${crypto.randomUUID()}.pdf.enc`;
    const filePath = path.join(uploadDir, filename);
    await fs.promises.writeFile(filePath, encryptBuffer(req.file.buffer), { flag: 'wx', mode: 0o600 });
    storedResumePath = filePath;
    validatedFields.value.adharCard = encryptString(validatedFields.value.adharCard);

    const application = new Internship({
      ...validatedFields.value,
      message: internMessage,
      applicantId: req.authUser.id,
      status: 'pending',
      resume: {
        filename,
        originalName: 'resume.pdf',
        path: filePath,
      },
    });

    await application.save();

    await User.updateOne(
      { _id: req.authUser.id, role: 'student' },
      { $set: { internshipDomain: selectedInternship.category } },
    );

    let confirmationEmailSent = false;
    try {
      await sendApplicationConfirmation({
        email: application.email,
        name: application.name,
        internshipTitle: application.internshipTitle,
      });
      confirmationEmailSent = true;
    } catch (emailError) {
      console.error('Failed to send application confirmation email:', emailError.message);
    }

    return res.status(201).json({
      message: confirmationEmailSent
        ? 'Application submitted successfully. A confirmation email has been sent to your registered email.'
        : 'Application submitted successfully, but we could not send the confirmation email right now.',
      confirmationEmailSent,
      email: application.email,
      application: {
        id: application._id,
        name: application.name,
        internshipTitle: application.internshipTitle,
      },
    });
  } catch (error) {
    if (storedResumePath) {
      await fs.promises.unlink(storedResumePath).catch(() => {});
    }
    console.error('Internship application submission failed:', error.message);
    return res.status(500).json({ message: 'Application could not be submitted.' });
  }
});

module.exports = router;
