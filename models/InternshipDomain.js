const mongoose = require('mongoose');

const internshipDomainSchema = new mongoose.Schema({
  recordType: { type: String, enum: ['domain'], default: 'domain', required: true },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  icon: { type: String, default: '✦', trim: true, maxlength: 16 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true },
}, { timestamps: true });

module.exports = mongoose.model('InternshipDomain', internshipDomainSchema, 'internshipdomin');
