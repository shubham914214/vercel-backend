require('dotenv').config();

const mongoose = require('mongoose');
const Internship = require('../models/InternshipApplication');

const indexKey = { certificateNumber: 1 };
const indexOptions = {
  name: 'certificateNumber_1',
  unique: true,
  partialFilterExpression: { certificateNumber: { $type: 'string' } },
};

const main = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error('Set MONGO_URI before running the certificate index migration.');
  }

  await mongoose.connect(process.env.MONGO_URI);
  try {
    const indexes = await Internship.collection.indexes();
    const existingIndex = indexes.find((index) => index.key?.certificateNumber === 1);
    const hasCorrectIndex = existingIndex
      && existingIndex.unique === true
      && existingIndex.partialFilterExpression?.certificateNumber?.$type === 'string';

    if (!hasCorrectIndex) {
      if (existingIndex) {
        await Internship.collection.dropIndex(existingIndex.name);
      }
      await Internship.collection.createIndex(indexKey, indexOptions);
      console.log('Replaced the certificate number index with a partial unique index.');
    } else {
      console.log('Certificate number index is already correct.');
    }
  } finally {
    await mongoose.disconnect();
  }
};

main().catch((error) => {
  console.error('Certificate number index migration failed:', error.message);
  process.exitCode = 1;
});
