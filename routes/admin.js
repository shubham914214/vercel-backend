const express = require('express');
const router = express.Router();
const {
	getAdminOverview,
	getAdminUserDetails,
	getAdminAccounts,
	getAdminProfile,
	updateAdminProfile,
	updateAdminPassword,
	createAdmin,
	getAdminApplications,
	getAdminCertificates,
	getAdminApplicationResume,
	previewInternshipCertificate,
	issueInternshipCertificate,
	deleteAdminApplication,
	deleteAdminUser,
	deleteAdminCertificate,
} = require('../controllers/adminController');
const { getAdminChats, getAdminChatMessages, sendAdminMessage } = require('../controllers/chatController');
const requireAdmin = require('../middleware/requireAdmin');
const { registrationRateLimit, sensitiveOperationRateLimit, adminApiRateLimit } = require('../middleware/rateLimits');

router.use(requireAdmin, adminApiRateLimit);
router.post('/register', registrationRateLimit, createAdmin);
router.get('/overview', getAdminOverview);
router.get('/users/:id', getAdminUserDetails);
router.get('/chats', getAdminChats);
router.get('/chats/:studentId/messages', getAdminChatMessages);
router.post('/chats/:studentId/messages', sendAdminMessage);
router.get('/accounts', getAdminAccounts);
router.get('/applications', getAdminApplications);
router.get('/certificates', getAdminCertificates);
router.get('/applications/:id/resume', getAdminApplicationResume);
router.get('/applications/:id/certificate/preview', previewInternshipCertificate);
router.post('/applications/:id/certificate', sensitiveOperationRateLimit, issueInternshipCertificate);
router.delete('/applications/:id/certificate', sensitiveOperationRateLimit, deleteAdminCertificate);
router.delete('/applications/:id', sensitiveOperationRateLimit, deleteAdminApplication);
router.delete('/users/:id', sensitiveOperationRateLimit, deleteAdminUser);
router.get('/profile', getAdminProfile);
router.put('/profile', updateAdminProfile);
router.put('/profile/password', sensitiveOperationRateLimit, updateAdminPassword);

module.exports = router;
