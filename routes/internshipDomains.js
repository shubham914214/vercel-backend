const express = require('express');
const router = express.Router();
const InternshipDomain = require('../models/InternshipDomain');
const InternshipOpportunity = require('../models/InternshipOpportunity');
const requireAdmin = require('../middleware/requireAdmin');
const { requireTrustedOrigin } = require('../middleware/requireTrustedOrigin');
const { adminApiRateLimit } = require('../middleware/rateLimits');

const slugify = (value) => value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const toDomain = (domain, opportunityCount = 0) => ({
  id: String(domain._id), slug: domain.slug, name: domain.name, icon: domain.icon || '✦', opportunityCount,
});

const getDomains = async () => {
  const [domains, counts] = await Promise.all([
    InternshipDomain.find({ recordType: 'domain' }).sort({ name: 1 }).lean(),
    InternshipOpportunity.aggregate([{ $match: { recordType: 'opportunity' } }, { $group: { _id: '$category', count: { $sum: 1 } } }]),
  ]);
  const countByCategory = new Map(counts.map((item) => [item._id, item.count]));
  return domains.map((domain) => toDomain(domain, countByCategory.get(domain.name) || 0));
};

router.get('/', async (req, res) => {
  try {
    return res.status(200).json({ success: true, domains: await getDomains() });
  } catch (error) {
    console.error('Failed to load internship domains:', error.message);
    return res.status(500).json({ message: 'Could not load internship domains.' });
  }
});

router.get('/admin', requireAdmin, async (req, res) => {
  try {
    return res.status(200).json({ success: true, domains: await getDomains() });
  } catch (error) {
    console.error('Failed to load admin internship domains:', error.message);
    return res.status(500).json({ message: 'Could not load internship domains.' });
  }
});

router.post('/', requireTrustedOrigin, requireAdmin, adminApiRateLimit, async (req, res) => {
  try {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const icon = typeof req.body.icon === 'string' ? req.body.icon.trim() : '';
    const slug = slugify(name);
    if (!name || name.length > 80 || !/^[\p{L}\p{N} .,'&()/-]+$/u.test(name) || !slug) {
      return res.status(400).json({ message: 'Enter a valid internship domain name.' });
    }
    if (icon.length > 16) return res.status(400).json({ message: 'Domain icon must be 16 characters or fewer.' });
    const domain = await InternshipDomain.create({ slug, name, icon: icon || '✦', recordType: 'domain', createdBy: req.authUser.id });
    return res.status(201).json({ success: true, domain: toDomain(domain) });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'This internship domain already exists.' });
    console.error('Failed to create internship domain:', error.message);
    return res.status(500).json({ message: 'Could not save internship domain.' });
  }
});

router.put('/:id', requireTrustedOrigin, requireAdmin, adminApiRateLimit, async (req, res) => {
  try {
    if (!/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(400).json({ message: 'Invalid internship domain ID.' });
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const icon = typeof req.body.icon === 'string' ? req.body.icon.trim() : '';
    const slug = slugify(name);
    if (!name || name.length > 80 || !/^[\p{L}\p{N} .,'&()/-]+$/u.test(name) || !slug) {
      return res.status(400).json({ message: 'Enter a valid internship domain name.' });
    }
    if (icon.length > 16) return res.status(400).json({ message: 'Domain icon must be 16 characters or fewer.' });
    const existing = await InternshipDomain.findOne({ _id: req.params.id, recordType: 'domain' }).select('name').lean();
    if (!existing) return res.status(404).json({ message: 'Internship domain not found.' });
    const duplicate = await InternshipDomain.exists({ slug, recordType: 'domain', _id: { $ne: req.params.id } });
    if (duplicate) return res.status(409).json({ message: 'This internship domain already exists.' });
    const domain = await InternshipDomain.findOneAndUpdate({ _id: req.params.id, recordType: 'domain' }, { $set: { name, slug, icon: icon || '✦' } }, { returnDocument: 'after', runValidators: true }).lean();
    const opportunityCount = await InternshipOpportunity.countDocuments({ category: domain.name, recordType: 'opportunity' });
    return res.status(200).json({ success: true, domain: toDomain(domain, opportunityCount) });
  } catch (error) {
    console.error('Failed to update internship domain:', error.message);
    return res.status(500).json({ message: 'Could not update internship domain.' });
  }
});

router.delete('/:id', requireTrustedOrigin, requireAdmin, adminApiRateLimit, async (req, res) => {
  try {
    if (!/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(400).json({ message: 'Invalid internship domain ID.' });
    const domain = await InternshipDomain.findOneAndDelete({ _id: req.params.id, recordType: 'domain' }).select('name').lean();
    if (!domain) return res.status(404).json({ message: 'Internship domain not found.' });
    return res.status(200).json({ success: true, message: `${domain.name} was removed from Explore Internships.` });
  } catch (error) {
    console.error('Failed to delete internship domain:', error.message);
    return res.status(500).json({ message: 'Could not delete internship domain.' });
  }
});

module.exports = router;
