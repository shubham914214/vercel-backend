const mongoose = require('mongoose');

const passwordResetSchema = new mongoose.Schema({
  email: { type: String, required: true, trim: true, lowercase: true },
  role: { type: String, required: true, enum: ['student', 'admin'] },
  codeHash: { type: String, required: true },
  attempts: { type: Number, default: 0, min: 0 },
  lastSentAt: { type: Date, required: true },
  verifiedAt: { type: Date, default: null },
  resetTokenHash: { type: String, default: null },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
}, { timestamps: true });

passwordResetSchema.index({ email: 1, role: 1 }, { unique: true });

module.exports = mongoose.model('PasswordReset', passwordResetSchema);