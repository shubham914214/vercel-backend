const mongoose = require('mongoose');

const weeklyAssignmentSchema = new mongoose.Schema({
  weekNumber: { type: Number, required: true, min: 1, max: 52 },
  field: { type: String, trim: true, default: null },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, required: true, trim: true, maxlength: 10000 },
  dueAt: { type: Date, default: null },
  registrationStart: { type: Date, default: null },
  registrationEnd: { type: Date, default: null },
  recipientIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true },
}, { timestamps: true });

weeklyAssignmentSchema.index({ weekNumber: 1, createdAt: -1 });

module.exports = mongoose.model('WeeklyAssignment', weeklyAssignmentSchema);
