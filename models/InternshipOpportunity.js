const mongoose = require('mongoose');

const internshipOpportunitySchema = new mongoose.Schema({
  recordType: { type: String, enum: ['opportunity'], default: 'opportunity', required: true },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  logoFilename: { type: String, default: '', trim: true, maxlength: 50 },
  // Kept so existing logo URLs continue to work; new logos use validated uploads.
  logoUrl: { type: String, default: '', trim: true, maxlength: 500 },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  category: { type: String, required: true, trim: true, maxlength: 80 },
  duration: { type: String, required: true, trim: true, maxlength: 30 },
  stipend: { type: String, required: true, trim: true, maxlength: 60 },
  type: { type: String, required: true, enum: ['Remote', 'Hybrid', 'On-site'] },
  description: { type: String, required: true, trim: true, maxlength: 2000 },
  tags: { type: [String], default: [] },
  overview: { type: String, default: '', trim: true, maxlength: 2000 },
  responsibilities: { type: [String], default: [] },
  learning: { type: [String], default: [] },
  projectFocus: { type: String, default: '', trim: true, maxlength: 2000 },
  tools: { type: [String], default: [] },
  mentor: { type: String, default: '', trim: true, maxlength: 120 },
  timeline: { type: String, default: '', trim: true, maxlength: 300 },
  eligibility: { type: String, default: '', trim: true, maxlength: 500 },
  applicationSteps: { type: [String], default: [] },
  accent: { type: String, default: 'from-cyan-500 to-teal-600', trim: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true },
}, { timestamps: true });

module.exports = mongoose.model('InternshipOpportunity', internshipOpportunitySchema, 'internshipdomin');
