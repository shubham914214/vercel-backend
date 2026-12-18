const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');

const {
  getInternshipLogoContentType,
  getInternshipLogoPath,
  isSafeInternshipLogoFilename,
  removeInternshipLogo,
  saveInternshipLogo,
} = require('../utils/internshipLogoStorage');

test('internship logo storage accepts only a valid image signature and safe generated names', async () => {
  assert.equal(await saveInternshipLogo(Buffer.from('not an image')), null);

  const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const stored = await saveInternshipLogo(pngSignature);
  assert.ok(stored);
  assert.equal(isSafeInternshipLogoFilename(stored.filename), true);
  assert.equal(getInternshipLogoContentType(stored.filename), 'image/png');
  assert.ok(fs.existsSync(getInternshipLogoPath(stored.filename)));

  await removeInternshipLogo(stored.filename);
  assert.equal(fs.existsSync(getInternshipLogoPath(stored.filename)), false);
});

test('internship logo storage rejects unsafe file paths', () => {
  assert.equal(isSafeInternshipLogoFilename('../private.png'), false);
  assert.equal(getInternshipLogoPath('../private.png'), null);
});