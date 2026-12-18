const express = require('express');
const router = express.Router();
const SiteContent = require('../models/SiteContent');
const requireAdmin = require('../middleware/requireAdmin');
const { requireTrustedOrigin } = require('../middleware/requireTrustedOrigin');
const { adminApiRateLimit } = require('../middleware/rateLimits');

router.get('/', async (req, res) => {
  try {
    const settings = await SiteContent.findOne({ key: 'public-site' }).select('content updatedAt').lean();
    return res.status(200).json({ success: true, content: settings?.content || {} });
  } catch (error) {
    console.error('Failed to load website content:', error.message);
    return res.status(500).json({ message: 'Could not load website content.' });
  }
});

router.get('/admin', requireAdmin, async (req, res) => {
  try {
    const settings = await SiteContent.findOne({ key: 'public-site' }).select('content updatedAt').lean();
    return res.status(200).json({ success: true, content: settings?.content || {} });
  } catch (error) {
    console.error('Failed to load editable website content:', error.message);
    return res.status(500).json({ message: 'Could not load editable website content.' });
  }
});

router.put('/admin', requireTrustedOrigin, requireAdmin, adminApiRateLimit, async (req, res) => {
  try {
    const content = req.body?.content;
    if (!content || typeof content !== 'object' || Array.isArray(content) || Object.keys(content).length > 100) {
      return res.status(400).json({ message: 'Website content must be a text key-value object.' });
    }
    const cleanContent = {};
    for (const [key, value] of Object.entries(content)) {
      if (!/^[a-z0-9_.-]{1,100}$/i.test(key) || typeof value !== 'string' || value.length > 5000) {
        return res.status(400).json({ message: 'Each content key must be valid and each text value 5000 characters or fewer.' });
      }
      cleanContent[key] = value;
    }
    const settings = await SiteContent.findOneAndUpdate(
      { key: 'public-site' },
      { $set: { content: cleanContent, updatedBy: req.authUser.id } },
      { returnDocument: 'after', upsert: true, runValidators: true, setDefaultsOnInsert: true },
    ).select('content updatedAt').lean();
    return res.status(200).json({ success: true, content: settings.content, updatedAt: settings.updatedAt });
  } catch (error) {
    console.error('Failed to update website content:', error.message);
    return res.status(500).json({ message: 'Could not update website content.' });
  }
});

module.exports = router;
