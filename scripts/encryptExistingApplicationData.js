require('dotenv').config();

const fs = require('fs/promises');
const path = require('path');
const mongoose = require('mongoose');
const Internship = require('../models/InternshipApplication');
const { encryptBuffer, encryptString } = require('../utils/fieldEncryption');

const migrateResume = async (application) => {
  const resumePath = application.resume?.path;
  if (!resumePath || !resumePath.endsWith('.pdf')) return false;

  const plaintext = await fs.readFile(resumePath);
  if (plaintext.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new Error(`Unexpected unencrypted resume content for application ${application._id}`);
  }

  const encryptedPath = `${resumePath}.enc`;
  await fs.writeFile(encryptedPath, encryptBuffer(plaintext), { flag: 'wx', mode: 0o600 });

  try {
    application.resume.path = encryptedPath;
    application.resume.filename = path.basename(encryptedPath);
    application.resume.originalName = 'resume.pdf';
    await application.save();
    await fs.unlink(resumePath);
    return true;
  } catch (error) {
    await fs.unlink(encryptedPath).catch(() => {});
    throw error;
  }
};

const main = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error('Set MONGO_URI before running the existing application data migration.');
  }

  await mongoose.connect(process.env.MONGO_URI);
  let encryptedFields = 0;
  let encryptedResumes = 0;

  try {
    const applications = await Internship.find({});
    for (const application of applications) {
      if (typeof application.adharCard === 'string' && !application.adharCard.startsWith('enc:v1:')) {
        application.adharCard = encryptString(application.adharCard);
        await application.save();
        encryptedFields += 1;
      }

      if (await migrateResume(application)) {
        encryptedResumes += 1;
      }
    }
  } finally {
    await mongoose.disconnect();
  }

  console.log(`Encrypted ${encryptedFields} Aadhaar values and ${encryptedResumes} existing resumes.`);
};

main().catch((error) => {
  console.error('Existing data encryption migration failed:', error.message);
  process.exitCode = 1;
});
