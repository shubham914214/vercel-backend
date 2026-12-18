const mongoose = require('mongoose');
const ChatMessage = require('../models/ChatMessage');
const User = require('../models/User');
const Internship = require('../models/InternshipApplication');
const CHAT_RETENTION_MS = 24 * 60 * 60 * 1000;

const serializeMessage = (message) => ({
  id: String(message._id),
  studentId: String(message.studentId),
  senderRole: message.senderRole,
  senderId: String(message.senderId),
  message: message.message,
  createdAt: message.createdAt,
});

const getStudentMessages = async (req, res) => {
  try {
    const messages = await ChatMessage.find({ studentId: req.authUser.id, createdAt: { $gte: new Date(Date.now() - CHAT_RETENTION_MS) } }).sort({ createdAt: -1 }).limit(500).lean();
    return res.status(200).json({ success: true, messages: messages.reverse().map(serializeMessage) });
  } catch (error) {
    console.error('Failed to load student chat:', error.message);
    return res.status(500).json({ message: 'Could not load chat messages.' });
  }
};

const sendStudentMessage = async (req, res) => {
  try {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message || message.length > 2000) return res.status(400).json({ message: 'Message must be between 1 and 2000 characters.' });
    const saved = await ChatMessage.create({ studentId: req.authUser.id, senderId: req.authUser.id, senderRole: 'student', message });
    return res.status(201).json({ success: true, message: serializeMessage(saved) });
  } catch (error) {
    console.error('Failed to send student chat message:', error.message);
    return res.status(500).json({ message: 'Could not send your message.' });
  }
};

const getAdminChats = async (req, res) => {
  try {
    const latestMessages = await ChatMessage.aggregate([
      { $match: { createdAt: { $gte: new Date(Date.now() - CHAT_RETENTION_MS) } } },
      { $sort: { createdAt: -1 } },
      { $group: { _id: '$studentId', latestMessage: { $first: '$message' }, latestSenderRole: { $first: '$senderRole' }, updatedAt: { $first: '$createdAt' } } },
      { $sort: { updatedAt: -1 } },
    ]);
    const studentIds = latestMessages.map((item) => item._id);
    const students = await User.find({ _id: { $in: studentIds }, role: 'student' }).select('name email internshipDomain').lean();
    const studentById = new Map(students.map((student) => [String(student._id), student]));
    const applications = students.length ? await Internship.find({
      $or: [{ applicantId: { $in: studentIds } }, { email: { $in: students.map((student) => student.email) } }],
    }).sort({ createdAt: -1 }).select('applicantId email internshipField').lean() : [];
    const domainByStudentId = new Map();
    applications.forEach((application) => {
      const studentId = application.applicantId
        ? String(application.applicantId)
        : String(students.find((student) => student.email.toLowerCase() === (application.email || '').toLowerCase())?._id || '');
      if (studentId && !domainByStudentId.has(studentId)) domainByStudentId.set(studentId, application.internshipField);
    });
    const conversations = latestMessages.flatMap((item) => {
      const student = studentById.get(String(item._id));
      return student ? [{
        studentId: String(student._id),
        name: student.name,
        email: student.email,
        internshipDomain: student.internshipDomain || domainByStudentId.get(String(student._id)) || '',
        latestMessage: item.latestMessage,
        latestSenderRole: item.latestSenderRole,
        updatedAt: item.updatedAt,
      }] : [];
    });
    return res.status(200).json({ success: true, conversations });
  } catch (error) {
    console.error('Failed to load admin chats:', error.message);
    return res.status(500).json({ message: 'Could not load chats.' });
  }
};

const getAdminChatMessages = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.studentId)) return res.status(400).json({ message: 'Invalid student ID.' });
    const studentExists = await User.exists({ _id: req.params.studentId, role: 'student' });
    if (!studentExists) return res.status(404).json({ message: 'Student not found.' });
    const messages = await ChatMessage.find({ studentId: req.params.studentId, createdAt: { $gte: new Date(Date.now() - CHAT_RETENTION_MS) } }).sort({ createdAt: -1 }).limit(500).lean();
    return res.status(200).json({ success: true, messages: messages.reverse().map(serializeMessage) });
  } catch (error) {
    console.error('Failed to load admin conversation:', error.message);
    return res.status(500).json({ message: 'Could not load this conversation.' });
  }
};

const sendAdminMessage = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.studentId)) return res.status(400).json({ message: 'Invalid student ID.' });
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message || message.length > 2000) return res.status(400).json({ message: 'Message must be between 1 and 2000 characters.' });
    const studentExists = await User.exists({ _id: req.params.studentId, role: 'student' });
    if (!studentExists) return res.status(404).json({ message: 'Student not found.' });
    const saved = await ChatMessage.create({ studentId: req.params.studentId, senderId: req.authUser.id, senderRole: 'admin', message });
    return res.status(201).json({ success: true, message: serializeMessage(saved) });
  } catch (error) {
    console.error('Failed to send admin chat message:', error.message);
    return res.status(500).json({ message: 'Could not send your reply.' });
  }
};

module.exports = { getStudentMessages, sendStudentMessage, getAdminChats, getAdminChatMessages, sendAdminMessage };
