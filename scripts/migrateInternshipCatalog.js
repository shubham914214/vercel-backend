require('dotenv').config();

const mongoose = require('mongoose');
const path = require('path');
const { pathToFileURL } = require('url');
const Admin = require('../models/Admin');
const InternshipOpportunity = require('../models/InternshipOpportunity');

const main = async () => {
  if (!process.env.MONGO_URI) throw new Error('Set MONGO_URI before migrating the internship catalog.');
  const { internshipData } = await import(pathToFileURL(path.resolve(__dirname, '../../frontend/src/pages/internships/internshipData.js')).href);
  await mongoose.connect(process.env.MONGO_URI);
  try {
    const admin = await Admin.findOne().select('_id').lean();
    if (!admin) throw new Error('Create an admin account before migrating internships.');
    const operations = internshipData.map((item) => ({
      updateOne: {
        filter: { slug: item.slug, recordType: 'opportunity' },
        update: {
          $setOnInsert: {
            recordType: 'opportunity',
            slug: item.slug,
            title: item.title,
            category: item.category,
            duration: item.duration,
            stipend: item.stipend,
            type: item.type,
            description: item.description,
            tags: item.tags || [],
            overview: item.overview || '',
            responsibilities: item.responsibilities || [],
            learning: item.learning || [],
            projectFocus: item.projectFocus || '',
            tools: item.tools || [],
            mentor: item.mentor || '',
            timeline: item.timeline || '',
            eligibility: item.eligibility || '',
            applicationSteps: item.applicationSteps || [],
            accent: item.accent || 'from-cyan-500 to-teal-600',
            createdBy: admin._id,
          },
        },
        upsert: true,
      },
    }));
    const result = await InternshipOpportunity.bulkWrite(operations, { ordered: false });
    console.log(`Internship catalog migration complete: ${result.upsertedCount || 0} added, ${result.matchedCount || 0} already present.`);
  } finally {
    await mongoose.disconnect();
  }
};

main().catch((error) => {
  console.error('Internship catalog migration failed:', error.message);
  process.exitCode = 1;
});
