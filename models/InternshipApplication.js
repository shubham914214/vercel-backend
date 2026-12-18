const mongoose = require('mongoose');

const internshipApplicationSchema = new mongoose.Schema({
  applicantId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, trim: true },
  adharCard: { type: String, required: true, trim: true },
  mobileNumber: { type: String, required: true, trim: true },
  address: { type: String, required: true, trim: true },
  collegeName: { type: String, required: true, trim: true },
  internshipDuration: { type: String, required: true, trim: true },
  internshipField: { type: String, required: true, trim: true },
  internshipTitle: { type: String, required: true, trim: true },
  internshipSlug: { type: String, required: true, trim: true },
  company: { type: String, required: true, trim: true },
  message: { type: String, default: '', trim: true, maxlength: 1000 },
  status: {
    type: String,
    enum: ['pending', 'reviewed', 'accepted', 'rejected'],
    default: 'pending',
  },
  certificateIssuedAt: { type: Date, default: null },
  certificateNumber: {
    type: String,
    default: null,
    index: { unique: true, partialFilterExpression: { certificateNumber: { $type: 'string' } } },
  },
  resume: {
    filename: String,
    originalName: String,
    path: String,
  },
}, { timestamps: true });

module.exports = mongoose.model('Internship', internshipApplicationSchema, 'internships');
