const mongoose = require('mongoose');

const assignmentSubmissionSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  assignmentTitle: { type: String, required: true, trim: true, maxlength: 120 },
  approvalStatus: { type: String, enum: ['pending', 'approved'], default: 'pending', index: true },
  approvedAt: { type: Date, default: null },
  file: {
    filename: { type: String, required: true },
    originalName: { type: String, required: true, maxlength: 180 },
    path: { type: String },
    encryptedData: { type: Buffer },
    size: { type: Number, required: true },
  },
}, { timestamps: true });

module.exports = mongoose.model('AssignmentSubmission', assignmentSubmissionSchema);
