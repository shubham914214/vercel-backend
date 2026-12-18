require('dotenv').config();

const mongoose = require('mongoose');
const InternshipDomain = require('../models/InternshipDomain');

const main = async () => {
  if (!process.env.MONGO_URI) throw new Error('Set MONGO_URI before migrating internship records.');
  await mongoose.connect(process.env.MONGO_URI);
  try {
    const source = mongoose.connection.collection('internship_opportunities');
    const target = mongoose.connection.collection('internshipdomin');
    const oldOpportunities = await source.find({}).toArray();
    let migrated = 0;
    if (oldOpportunities.length) {
      const writes = oldOpportunities.map((opportunity) => ({
        updateOne: {
          filter: { _id: opportunity._id },
          update: { $setOnInsert: { ...opportunity, recordType: 'opportunity' } },
          upsert: true,
        },
      }));
      const result = await target.bulkWrite(writes, { ordered: false });
      migrated = result.upsertedCount || 0;
    }

    const domains = await InternshipDomain.updateMany(
      { recordType: { $exists: false }, name: { $exists: true } },
      { $set: { recordType: 'domain' } },
    );
    console.log(`Internship records migration complete: ${migrated} internship listings copied; ${domains.modifiedCount || 0} domain records marked.`);
  } finally {
    await mongoose.disconnect();
  }
};

main().catch((error) => {
  console.error('Internship records migration failed:', error.message);
  process.exitCode = 1;
});
