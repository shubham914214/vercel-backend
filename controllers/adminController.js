const User = require('../models/User');
const Admin = require('../models/Admin');
const Internship = require('../models/InternshipApplication');
const AssignmentSubmission = require('../models/AssignmentSubmission');
const ChatMessage = require('../models/ChatMessage');
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const mongoose = require('mongoose');
const { decryptBuffer, decryptString } = require('../utils/fieldEncryption');
const { hashPassword, verifyPassword } = require('../utils/passwordHash');
const { UPLOAD_DIR: uploadDir } = require('../config/storage');
const { getPasswordPolicyErrors } = require('../utils/passwordPolicy');
const { createCertificatePdf } = require('../utils/certificatePdf');

const getAdminApplications = async (req, res) => {
  try {
    const pageValue = req.query.page === undefined ? '1' : req.query.page;
    const limitValue = req.query.limit === undefined ? '25' : req.query.limit;
    const page = Number(pageValue);
    const limit = Number(limitValue);
    const allowedStatuses = ['pending', 'reviewed', 'accepted', 'rejected'];
    const status = req.query.status;
    const search = req.query.q === undefined ? '' : req.query.q;

    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({ message: 'Invalid pagination values.' });
    }
    if (status !== undefined && (typeof status !== 'string' || !allowedStatuses.includes(status))) {
      return res.status(400).json({ message: 'Invalid application status.' });
    }
    if (typeof search !== 'string' || search.length > 100) {
      return res.status(400).json({ message: 'Search must be 100 characters or fewer.' });
    }

    const filter = {};
    if (status) filter.status = status;
    const normalizedSearch = search.trim();
    if (normalizedSearch) {
      const escapedSearch = normalizedSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { name: { $regex: escapedSearch, $options: 'i' } },
        { email: { $regex: escapedSearch, $options: 'i' } },
        { mobileNumber: { $regex: escapedSearch, $options: 'i' } },
        { address: { $regex: escapedSearch, $options: 'i' } },
        { collegeName: { $regex: escapedSearch, $options: 'i' } },
        { internshipTitle: { $regex: escapedSearch, $options: 'i' } },
        { internshipSlug: { $regex: escapedSearch, $options: 'i' } },
        { company: { $regex: escapedSearch, $options: 'i' } },
        { message: { $regex: escapedSearch, $options: 'i' } },
        { status: { $regex: escapedSearch, $options: 'i' } },
      ];
    }
    const [applications, total] = await Promise.all([
      Internship.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .select('applicantId name email adharCard mobileNumber address collegeName internshipDuration internshipTitle internshipSlug company message status certificateIssuedAt certificateNumber resume.filename resume.originalName resume.path createdAt')
        .lean(),
      Internship.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      applications: applications.map((application) => ({
        id: application._id,
        applicantId: application.applicantId,
        name: application.name,
        email: application.email,
        adharCard: decryptString(application.adharCard),
        mobileNumber: application.mobileNumber,
        address: application.address,
        collegeName: application.collegeName,
        internshipDuration: application.internshipDuration,
        internshipTitle: application.internshipTitle,
        internshipSlug: application.internshipSlug,
        company: application.company,
        message: application.message || '',
        status: application.status,
        certificateIssuedAt: application.certificateIssuedAt,
        certificateNumber: application.certificateNumber,
        createdAt: application.createdAt,
        resume: {
          available: Boolean(application.resume?.path),
          originalName: application.resume?.originalName || 'resume.pdf',
        },
      })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('Failed to load internship applications:', error.message);
    return res.status(500).json({ message: 'Failed to load internship applications.' });
  }
};

const getAdminApplicationResume = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid application ID.' });
    }

    const application = await Internship.findById(req.params.id).select('resume.path').lean();
    if (!application?.resume?.path) {
      return res.status(404).json({ message: 'Resume not found.' });
    }

    const resumePath = path.resolve(application.resume.path);
    if (path.dirname(resumePath) !== uploadDir) {
      return res.status(404).json({ message: 'Resume not found.' });
    }

    const [realUploadDir, realResumePath] = await Promise.all([
      fs.promises.realpath(uploadDir),
      fs.promises.realpath(resumePath),
    ]);
    if (path.dirname(realResumePath) !== realUploadDir) {
      return res.status(404).json({ message: 'Resume not found.' });
    }

    const storedFile = await fs.promises.readFile(realResumePath);
    const pdf = storedFile.subarray(0, 5).toString('ascii') === '%PDF-'
      ? storedFile
      : decryptBuffer(storedFile);
    if (pdf.subarray(0, 5).toString('ascii') !== '%PDF-') {
      return res.status(404).json({ message: 'Resume file is invalid.' });
    }

    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="resume.pdf"',
      'Content-Length': String(pdf.length),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    return res.status(200).send(pdf);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return res.status(404).json({ message: 'Resume file not found.' });
    }
    console.error('Failed to load internship resume:', error.message);
    return res.status(500).json({ message: 'Failed to load internship resume.' });
  }
};

const getAdminCertificates = async (req, res) => {
  try {
    const page = Number(req.query.page || 1);
    const limit = Number(req.query.limit || 25);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({ message: 'Invalid pagination values.' });
    }

    const [records, total] = await Promise.all([
      Internship.find({})
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .select('applicantId email name mobileNumber internshipDuration internshipTitle createdAt certificateIssuedAt')
        .lean(),
      Internship.countDocuments({}),
    ]);
    const studentIds = records.map((record) => record.applicantId).filter(Boolean);
    const emails = records.map((record) => record.email).filter(Boolean);
    const linkedStudents = await User.find({ role: 'student', $or: [{ _id: { $in: studentIds } }, { email: { $in: emails } }] }).select('_id email').lean();
    const studentByEmail = new Map(linkedStudents.map((student) => [student.email.toLowerCase(), String(student._id)]));
    const studentIdsById = new Set(linkedStudents.map((student) => String(student._id)));

    const now = Date.now();
    return res.status(200).json({
      success: true,
      records: records.map((record) => {
        const internshipEndDate = calculateInternshipEndDate(record.createdAt, record.internshipDuration);
        return {
          id: record._id,
          studentId: record.applicantId && studentIdsById.has(String(record.applicantId))
            ? String(record.applicantId)
            : studentByEmail.get((record.email || '').toLowerCase()) || '',
          name: record.name,
          mobileNumber: record.mobileNumber,
          internshipTitle: record.internshipTitle,
          internshipDuration: record.internshipDuration,
          createdAt: record.createdAt,
          internshipEndDate,
          isInternshipComplete: Boolean(internshipEndDate && now >= internshipEndDate.getTime()),
          certificateIssuedAt: record.certificateIssuedAt || null,
        };
      }),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('Failed to load internship certificate records:', error.message);
    return res.status(500).json({ message: 'Failed to load internship certificate records.' });
  }
};

const deleteAdminApplication = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid application ID.' });
    }

    const application = await Internship.findById(req.params.id).select('resume.path').lean();
    if (!application) {
      return res.status(404).json({ message: 'Application not found.' });
    }

    await Internship.deleteOne({ _id: application._id });

    let resumeCleanupPending = false;
    if (application.resume?.path) {
      const resumePath = path.resolve(application.resume.path);
      if (path.dirname(resumePath) === uploadDir) {
        try {
          await fs.promises.unlink(resumePath);
        } catch (error) {
          if (error.code !== 'ENOENT') {
            resumeCleanupPending = true;
            console.error('Failed to remove resume file for deleted application:', error.message);
          }
        }
      } else {
        resumeCleanupPending = true;
        console.error('Skipped resume cleanup for deleted application because the path was outside uploads.');
      }
    }

    return res.status(200).json({
      success: true,
      message: 'Application deleted successfully.',
      resumeCleanupPending,
    });
  } catch (error) {
    console.error('Failed to delete internship application:', error.message);
    return res.status(500).json({ message: 'Failed to delete internship application.' });
  }
};

const deleteAdminUser = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid user ID.' });
    const user = await User.findOne({ _id: req.params.id, role: 'student' }).select('_id email').lean();
    if (!user) return res.status(404).json({ message: 'Student account not found.' });

    const applicationFilter = { $or: [{ applicantId: user._id }, { email: user.email }] };
    const [applications, submissions] = await Promise.all([
      Internship.find(applicationFilter).select('resume.path').lean(),
      AssignmentSubmission.find({ studentId: user._id }).select('file.path').lean(),
    ]);
    await Promise.all([
      Internship.deleteMany(applicationFilter),
      AssignmentSubmission.deleteMany({ studentId: user._id }),
      ChatMessage.deleteMany({ studentId: user._id }),
    ]);
    await User.deleteOne({ _id: user._id, role: 'student' });

    const storedPaths = [...applications.map((item) => item.resume?.path), ...submissions.map((item) => item.file?.path)].filter(Boolean);
    let filesCleanupPending = false;
    for (const storedPath of storedPaths) {
      const resolvedPath = path.resolve(storedPath);
      if (path.dirname(resolvedPath) !== uploadDir) {
        filesCleanupPending = true;
        continue;
      }
      try {
        const [realUploadDir, realFilePath] = await Promise.all([
          fs.promises.realpath(uploadDir),
          fs.promises.realpath(resolvedPath),
        ]);
        if (path.dirname(realFilePath) !== realUploadDir) {
          filesCleanupPending = true;
          continue;
        }
        await fs.promises.unlink(realFilePath);
      } catch (error) {
        if (error.code !== 'ENOENT') filesCleanupPending = true;
      }
    }

    return res.status(200).json({
      success: true,
      message: filesCleanupPending
        ? 'Student account and related records deleted. Some stored files need cleanup.'
        : 'Student account and all related data deleted successfully.',
      filesCleanupPending,
      deletedApplications: applications.length,
    });
  } catch (error) {
    console.error('Failed to delete student account:', error.message);
    return res.status(500).json({ message: 'Student account could not be deleted.' });
  }
};

const deleteAdminCertificate = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid application ID.' });
    const application = await Internship.findOneAndUpdate(
      { _id: req.params.id, certificateIssuedAt: { $ne: null } },
      { $set: { certificateIssuedAt: null, certificateNumber: null } },
      { returnDocument: 'after', projection: '_id' },
    ).lean();
    if (!application) return res.status(404).json({ message: 'Issued certificate not found.' });
    return res.status(200).json({ success: true, message: 'Certificate deleted successfully.' });
  } catch (error) {
    console.error('Failed to delete issued certificate:', error.message);
    return res.status(500).json({ message: 'Certificate could not be deleted.' });
  }
};

const createAdmin = async (req, res) => {
  try {
    const { name, email, password } = req.body;

    if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ message: 'Name, email, and password are required.' });
    }

    const normalizedName = String(name).trim();
    const normalizedEmail = String(email).trim().toLowerCase();
    if (!normalizedName || normalizedName.length > 100 || normalizedEmail.length > 254
      || !/^[\p{L}\p{M} .'-]+$/u.test(normalizedName)
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ message: 'Invalid admin data provided.' });
    }
    const passwordErrors = getPasswordPolicyErrors(password);
    if (passwordErrors.length) {
      return res.status(400).json({ message: passwordErrors[0], requirements: passwordErrors });
    }

    const existingAdmin = await Admin.findOne({ email: normalizedEmail });
    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingAdmin || existingUser) {
      return res.status(400).json({ message: 'Admin already exists with this email!' });
    }

    const hashedPassword = await hashPassword(password);

    const admin = await Admin.create({
      name: normalizedName,
      email: normalizedEmail,
      password: hashedPassword,
      role: 'admin',
    });

    return res.status(201).json({
      message: 'Admin registered successfully.',
      admin: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
      },
    });
  } catch (error) {
    if (error.code === 11000 || error.codeName === 'DuplicateKey') {
      return res.status(400).json({ message: 'An account already exists with this email.' });
    }
    console.error('Admin creation failed:', error.message);
    return res.status(500).json({ message: 'Admin creation failed.' });
  }
};

const getAdminOverview = async (req, res) => {
  try {
    const search = req.query.q === undefined ? '' : req.query.q;
    if (typeof search !== 'string' || search.length > 100) {
      return res.status(400).json({ message: 'Search must be 100 characters or fewer.' });
    }

    const userFilter = {};
    const normalizedSearch = search.trim();
    if (normalizedSearch) {
      const escapedSearch = normalizedSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      userFilter.$or = [
        { name: { $regex: escapedSearch, $options: 'i' } },
        { email: { $regex: escapedSearch, $options: 'i' } },
        { role: { $regex: escapedSearch, $options: 'i' } },
      ];
    }

    const [studentCount, adminCount, totalUsers, users] = await Promise.all([
      User.countDocuments({ role: 'student' }),
      Admin.countDocuments(),
      User.countDocuments(),
      User.find(userFilter).sort({ createdAt: -1 }).limit(200).select('name email role internshipDomain createdAt').lean(),
    ]);
    const studentIds = users.filter((user) => user.role === 'student').map((user) => user._id);
    const studentEmailToId = new Map(users.filter((user) => user.role === 'student').map((user) => [user.email.toLowerCase(), String(user._id)]));
    const studentEmails = [...studentEmailToId.keys()];
    const applications = studentIds.length
      ? await Internship.find({ $or: [{ applicantId: { $in: studentIds } }, { email: { $in: studentEmails } }] })
        .sort({ createdAt: -1 })
        .select('applicantId email adharCard mobileNumber address collegeName internshipField internshipTitle internshipSlug company internshipDuration message status createdAt')
        .lean()
      : [];
    const applicationsByStudent = new Map();
    applications.forEach((application) => {
      const studentId = application.applicantId
        ? String(application.applicantId)
        : studentEmailToId.get((application.email || '').toLowerCase());
      if (!studentId) return;
      const studentApplications = applicationsByStudent.get(studentId) || [];
      studentApplications.push({
        adharCard: decryptString(application.adharCard),
        mobileNumber: application.mobileNumber,
        address: application.address,
        collegeName: application.collegeName,
        field: application.internshipField,
        title: application.internshipTitle,
        slug: application.internshipSlug,
        company: application.company,
        duration: application.internshipDuration,
        message: application.message || '',
        status: application.status,
        appliedAt: application.createdAt,
      });
      applicationsByStudent.set(studentId, studentApplications);
    });

    return res.status(200).json({
      success: true,
      summary: {
        totalUsers,
        studentCount,
        adminCount,
      },
      users: users.map((user) => ({
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
        adharCard: applicationsByStudent.get(String(user._id))?.[0]?.adharCard || '',
        internshipDomain: user.internshipDomain || applicationsByStudent.get(String(user._id))?.[0]?.field || '',
        internships: applicationsByStudent.get(String(user._id)) || [],
        createdAt: user.createdAt,
      })),
      adminEmail: 'admin@internshipportal.com',
    });
  } catch (error) {
    console.error('Failed to load admin overview:', error.message);
    return res.status(500).json({ message: 'Failed to load admin overview.' });
  }
};

const getAdminUserDetails = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid student ID.' });
    const user = await User.findOne({ _id: req.params.id, role: 'student' }).select('name email internshipDomain createdAt').lean();
    if (!user) return res.status(404).json({ message: 'Student not found.' });

    const applications = await Internship.find({
      $or: [{ applicantId: user._id }, { email: user.email }],
    }).sort({ createdAt: -1 }).select('adharCard mobileNumber address collegeName internshipField internshipTitle internshipSlug company internshipDuration message status createdAt').lean();

    const internshipApplications = applications.map((application) => ({
      adharCard: decryptString(application.adharCard),
      mobileNumber: application.mobileNumber,
      address: application.address,
      collegeName: application.collegeName,
      field: application.internshipField,
      title: application.internshipTitle,
      slug: application.internshipSlug,
      company: application.company,
      duration: application.internshipDuration,
      message: application.message || '',
      status: application.status,
      appliedAt: application.createdAt,
    }));

    return res.status(200).json({
      success: true,
      student: {
        id: String(user._id),
        name: user.name,
        email: user.email,
        adharCard: internshipApplications[0]?.adharCard || '',
        internshipDomain: user.internshipDomain || internshipApplications[0]?.field || '',
        createdAt: user.createdAt,
        internships: internshipApplications,
      },
    });
  } catch (error) {
    console.error('Failed to load student details:', error.message);
    return res.status(500).json({ message: 'Failed to load student details.' });
  }
};

const getAdminProfile = async (req, res) => {
  try {
    const admin = await Admin.findById(req.authUser.id).select('-password').lean();
    if (!admin) {
      return res.status(404).json({ message: 'Admin not found.' });
    }

    return res.status(200).json({
      success: true,
      admin: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
        createdAt: admin.createdAt,
      },
    });
  } catch (error) {
    console.error('Failed to load admin profile:', error.message);
    return res.status(500).json({ message: 'Failed to load admin profile.' });
  }
};

const getAdminAccounts = async (req, res) => {
  try {
    const admins = await Admin.find({})
      .sort({ createdAt: -1 })
      .select('name email role createdAt')
      .lean();
    return res.status(200).json({
      success: true,
      admins: admins.map((admin) => ({
        id: String(admin._id),
        name: admin.name,
        email: admin.email,
        role: admin.role,
        createdAt: admin.createdAt,
      })),
    });
  } catch (error) {
    console.error('Failed to load admin accounts:', error.message);
    return res.status(500).json({ message: 'Failed to load admin accounts.' });
  }
};

const updateAdminProfile = async (req, res) => {
  try {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > 100 || !/^[\p{L} .'-]+$/u.test(name)) {
      return res.status(400).json({ message: 'Enter a valid name (up to 100 characters).' });
    }

    const admin = await Admin.findById(req.authUser.id);
    if (!admin) {
      return res.status(404).json({ message: 'Admin not found.' });
    }

    admin.name = name;
    await admin.save();

    return res.status(200).json({
      success: true,
      message: 'Profile updated successfully.',
      admin: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
        createdAt: admin.createdAt,
      },
    });
  } catch (error) {
    console.error('Failed to update admin profile:', error.message);
    return res.status(500).json({ message: 'Failed to update admin profile.' });
  }
};

const updateAdminPassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
      return res.status(400).json({ message: 'Current password and new password are required.' });
    }

    const passwordErrors = getPasswordPolicyErrors(newPassword);
    if (passwordErrors.length) {
      return res.status(400).json({ message: passwordErrors[0], requirements: passwordErrors });
    }

    const admin = await Admin.findById(req.authUser.id);
    if (!admin) {
      return res.status(404).json({ message: 'Admin not found.' });
    }

    const isMatch = await verifyPassword(currentPassword, admin.password);
    if (!isMatch) return res.status(400).json({ message: 'Current password is incorrect.' });

    admin.password = await hashPassword(newPassword);
    admin.authVersion = (admin.authVersion || 0) + 1;
    await admin.save();

    return res.status(200).json({
      success: true,
      message: 'Password updated successfully.',
    });
  } catch (error) {
    console.error('Failed to update admin password:', error.message);
    return res.status(500).json({ message: 'Failed to update admin password.' });
  }
};

const calculateInternshipEndDate = (startDate, duration) => {
  const durationMatch = typeof duration === 'string' ? duration.match(/^(\d+) months?$/i) : null;
  if (!durationMatch) return null;

  const months = Number(durationMatch[1]);
  if (!Number.isInteger(months) || months < 1 || months > 6) return null;

  const endDate = new Date(startDate);
  const originalDay = endDate.getUTCDate();
  endDate.setUTCDate(1);
  endDate.setUTCMonth(endDate.getUTCMonth() + months);
  const lastDayOfEndMonth = new Date(Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth() + 1, 0)).getUTCDate();
  endDate.setUTCDate(Math.min(originalDay, lastDayOfEndMonth));
  return endDate;
};

const issueInternshipCertificate = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid application ID.' });
    }

    const application = await Internship.findById(req.params.id)
      .select('name certificateIssuedAt certificateNumber')
      .lean();
    if (!application) {
      return res.status(404).json({ message: 'Internship application not found.' });
    }

    if (application.certificateIssuedAt) {
      return res.status(200).json({
        success: true,
        alreadyIssued: true,
        certificateIssuedAt: application.certificateIssuedAt,
        certificateNumber: application.certificateNumber,
        message: 'Certificate has already been issued.',
      });
    }

    const issuedAt = new Date();
    const certificateNumber = `IH-${issuedAt.getUTCFullYear()}-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const updated = await Internship.findOneAndUpdate(
      { _id: application._id, $or: [{ certificateIssuedAt: null }, { certificateIssuedAt: { $exists: false } }] },
      { $set: { certificateIssuedAt: issuedAt, certificateNumber } },
      { returnDocument: 'after', projection: 'certificateIssuedAt certificateNumber' },
    ).lean();

    if (!updated) {
      const current = await Internship.findById(application._id).select('certificateIssuedAt certificateNumber').lean();
      if (current?.certificateIssuedAt) {
        return res.status(200).json({
          success: true,
          alreadyIssued: true,
          certificateIssuedAt: current.certificateIssuedAt,
          certificateNumber: current.certificateNumber,
          message: 'Certificate has already been issued.',
        });
      }
      return res.status(404).json({ message: 'Internship application not found.' });
    }

    return res.status(200).json({
      success: true,
      alreadyIssued: false,
      certificateIssuedAt: updated.certificateIssuedAt,
      certificateNumber: updated.certificateNumber,
      message: `Certificate issued for ${application.name}.`,
    });
  } catch (error) {
    console.error('Failed to issue internship certificate:', error.message);
    return res.status(500).json({ message: 'Failed to issue internship certificate.' });
  }
};

const previewInternshipCertificate = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid application ID.' });
    }

    const application = await Internship.findById(req.params.id)
      .select('name internshipTitle internshipDuration certificateIssuedAt certificateNumber')
      .lean();
    if (!application) {
      return res.status(404).json({ message: 'Internship application not found.' });
    }

    const isPreview = !application.certificateIssuedAt;
    const pdf = createCertificatePdf({
      name: application.name,
      internshipTitle: application.internshipTitle,
      duration: application.internshipDuration,
      issuedAt: application.certificateIssuedAt || new Date(),
      certificateNumber: application.certificateNumber || 'PREVIEW',
      isPreview,
    });
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="Nexus-SDR-Certificate-Preview-${application._id}.pdf"`,
      'Content-Length': String(pdf.length),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    return res.status(200).send(pdf);
  } catch (error) {
    console.error('Failed to preview internship certificate:', error.message);
    return res.status(500).json({ message: 'Failed to preview internship certificate.' });
  }
};

module.exports = {
  getAdminOverview,
  getAdminUserDetails,
  getAdminAccounts,
  getAdminProfile,
  updateAdminProfile,
  updateAdminPassword,
  createAdmin,
  getAdminApplications,
  getAdminCertificates,
  getAdminApplicationResume,
  previewInternshipCertificate,
  issueInternshipCertificate,
  deleteAdminApplication,
  deleteAdminUser,
  deleteAdminCertificate,
};
