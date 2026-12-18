const mongoose = require('mongoose');

const educationCourseStateSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  initializedAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('EducationCourseState', educationCourseStateSchema);
