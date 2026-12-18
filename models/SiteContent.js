const mongoose = require('mongoose');

const siteContentSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: 'public-site' },
  content: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true },
}, { timestamps: true });

module.exports = mongoose.model('SiteContent', siteContentSchema, 'site_content');
