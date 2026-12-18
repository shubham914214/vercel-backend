const assert = require('node:assert/strict');
const test = require('node:test');

const { createCertificatePdf } = require('../utils/certificatePdf');

test('certificate PDF contains a valid PDF signature and includes certificate details', () => {
  const pdf = createCertificatePdf({
    name: 'Alex Student',
    internshipTitle: 'Web Development',
    company: 'Nexus SDR',
    duration: '3 months',
    issuedAt: '2026-09-26T00:00:00.000Z',
    certificateNumber: 'IH-2026-AB12CD34EF56',
  });
  const text = pdf.toString('latin1');

  assert.equal(pdf.subarray(0, 8).toString('ascii'), '%PDF-1.4');
  assert.match(text, /Alex Student/);
  assert.match(text, /Web Development/);
  assert.match(text, /Internship Completion/);
  assert.match(text, /INTERNSHIP DURATION/);
  assert.match(text, /NEXUS SDR/);
  assert.match(text, /\/Sig Do/);
  assert.match(text, /\/XObject/);
  assert.match(text, /\/Subtype \/Image/);
  assert.match(text, /\/SMask 9 0 R/);
  assert.doesNotMatch(text, /\(Shubham\) Tj/);
  assert.match(text, /IH-2026-AB12CD34EF56/);
  assert.match(text, /%%EOF/);
});

test('certificate PDF escapes PDF metacharacters in names and titles', () => {
  const pdf = createCertificatePdf({
    name: 'A (Student)',
    internshipTitle: 'Design \\ Product',
    company: 'Nexus SDR',
    duration: '1 month',
    issuedAt: new Date(),
    certificateNumber: 'IH-2026-TEST',
  });
  const text = pdf.toString('latin1');

  assert.ok(text.includes('A \\(Student\\)'));
  assert.ok(text.includes('Design \\\\ Product'));
});