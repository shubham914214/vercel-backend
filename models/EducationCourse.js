const mongoose = require('mongoose');

const submenuSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, trim: true, maxlength: 5000, default: '' },
  points: { type: [String], default: [] },
  code: { type: String, trim: true, maxlength: 12000, default: '' },
});
const menuSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  submenus: { type: [submenuSchema], default: [] },
});
const courseSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  eyebrow: { type: String, trim: true, maxlength: 100, default: '' },
  pageTitle: { type: String, trim: true, maxlength: 160, default: '' },
  description: { type: String, trim: true, maxlength: 1000, default: '' },
  menus: { type: [menuSchema], default: [] },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
}, { timestamps: true });

module.exports = mongoose.model('EducationCourse', courseSchema);
