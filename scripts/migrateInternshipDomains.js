require('dotenv').config();

const mongoose = require('mongoose');
const Admin = require('../models/Admin');
const InternshipOpportunity = require('../models/InternshipOpportunity');
const InternshipDomain = require('../models/InternshipDomain');

const legacyDomains = [
  { name: 'Software Dev', icon: '💻' },
  { name: 'Data Science', icon: '📊' },
  { name: 'UI/UX Design', icon: '🎨' },
  { name: 'Marketing', icon: '📈' },
  { name: 'Finance & Legal', icon: '💎' },
  { name: 'Product Mgmt', icon: '🎓' },
];
const slugify = (value) => value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const main = async () => {
  if (!process.env.MONGO_URI) throw new Error('Set MONGO_URI before migrating internship domains.');
  await mongoose.connect(process.env.MONGO_URI);
  try {
    const admin = await Admin.findOne().select('_id').lean();
    if (!admin) throw new Error('Create an admin account before migrating internship domains.');
    await InternshipDomain.updateMany({ recordType: { $exists: false } }, { $set: { recordType: 'domain' } });
    const currentCategories = await InternshipOpportunity.distinct('category', { recordType: 'opportunity' });
    const domainsByName = new Map(legacyDomains.map((domain) => [domain.name, domain]));
    currentCategories.filter(Boolean).forEach((name) => {
      if (!domainsByName.has(name)) domainsByName.set(name, { name, icon: '✦' });
    });
    const operations = [...domainsByName.values()].map((domain) => ({
      updateOne: {
        filter: { slug: slugify(domain.name), recordType: 'domain' },
        update: { $setOnInsert: { ...domain, slug: slugify(domain.name), recordType: 'domain', createdBy: admin._id } },
        upsert: true,
      },
    }));
    const result = await InternshipDomain.bulkWrite(operations, { ordered: false });
    console.log(`Internship domain migration complete: ${result.upsertedCount || 0} added, ${result.matchedCount || 0} already present.`);
  } finally {
    await mongoose.disconnect();
  }
};

main().catch((error) => {
  console.error('Internship domain migration failed:', error.message);
  process.exitCode = 1;
});
