const express = require('express');
const requireAuth = require('../middleware/requireAuth');
const { getStudentMessages, sendStudentMessage } = require('../controllers/chatController');

const router = express.Router();

router.use(requireAuth, (req, res, next) => {
  if (req.authUser?.role !== 'student') return res.status(403).json({ message: 'Student accounts only can use student chat.' });
  return next();
});

router.get('/messages', getStudentMessages);
router.post('/messages', sendStudentMessage);

module.exports = router;
