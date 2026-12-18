const crypto = require('crypto');
const { FIELD_ENCRYPTION_KEY } = require('../config/security');

const encryptBuffer = (value) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', FIELD_ENCRYPTION_KEY, iv);
  const ciphertext = Buffer.concat([cipher.update(value), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
};

const encryptString = (value) => {
  const encrypted = encryptBuffer(Buffer.from(value, 'utf8'));
  return `enc:v1:${encrypted.toString('base64')}`;
};

const decryptBuffer = (encrypted) => {
  if (!Buffer.isBuffer(encrypted) || encrypted.length < 28) {
    throw new Error('Invalid encrypted data.');
  }

  const decipher = crypto.createDecipheriv('aes-256-gcm', FIELD_ENCRYPTION_KEY, encrypted.subarray(0, 12));
  decipher.setAuthTag(encrypted.subarray(12, 28));
  return Buffer.concat([decipher.update(encrypted.subarray(28)), decipher.final()]);
};

const decryptString = (value) => {
  if (typeof value !== 'string' || !value.startsWith('enc:v1:')) {
    return value;
  }

  const encrypted = Buffer.from(value.slice('enc:v1:'.length), 'base64');
  return decryptBuffer(encrypted).toString('utf8');
};

module.exports = { encryptBuffer, encryptString, decryptBuffer, decryptString };
