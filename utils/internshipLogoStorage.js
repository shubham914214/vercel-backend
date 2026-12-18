const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { UPLOAD_DIR } = require('../config/storage');

const logoDirectory = path.join(UPLOAD_DIR, 'internship-logos');
const imageTypes = [
  { extension: 'png', contentType: 'image/png', matches: (buffer) => buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) },
  { extension: 'jpg', contentType: 'image/jpeg', matches: (buffer) => buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff },
  { extension: 'webp', contentType: 'image/webp', matches: (buffer) => buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP' },
];

const saveInternshipLogo = async (buffer) => {
  const imageType = imageTypes.find(({ matches }) => matches(buffer));
  if (!imageType) return null;

  const filename = `${crypto.randomUUID()}.${imageType.extension}`;
  await fs.promises.mkdir(logoDirectory, { recursive: true, mode: 0o700 });
  await fs.promises.writeFile(path.join(logoDirectory, filename), buffer, { flag: 'wx', mode: 0o600 });
  return { filename, contentType: imageType.contentType };
};

const isSafeInternshipLogoFilename = (filename) => (
  typeof filename === 'string' && /^[a-f\d-]{36}\.(png|jpg|webp)$/i.test(filename)
);

const removeInternshipLogo = async (filename) => {
  if (!isSafeInternshipLogoFilename(filename)) return;
  await fs.promises.unlink(path.join(logoDirectory, filename)).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
};

const getInternshipLogoPath = (filename) => {
  if (!isSafeInternshipLogoFilename(filename)) return null;
  return path.join(logoDirectory, filename);
};

const getInternshipLogoContentType = (filename) => {
  const extension = path.extname(filename).slice(1).toLowerCase();
  return imageTypes.find((type) => type.extension === extension)?.contentType || null;
};

module.exports = {
  getInternshipLogoContentType,
  getInternshipLogoPath,
  isSafeInternshipLogoFilename,
  removeInternshipLogo,
  saveInternshipLogo,
};
