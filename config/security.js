const crypto = require('crypto');
const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET || Buffer.byteLength(JWT_SECRET, 'utf8') < 32 || JWT_SECRET === 'fallback_secret') {
  throw new Error('JWT_SECRET must be configured with at least 32 random characters.');
}
if (process.env.NODE_ENV === 'production' && Buffer.byteLength(JWT_SECRET, 'utf8') < 64) {
  throw new Error('Production JWT_SECRET must contain at least 64 random characters.');
}

const configuredEncryptionKey = process.env.FIELD_ENCRYPTION_KEY;
if (configuredEncryptionKey && !/^[0-9a-f]{64}$/i.test(configuredEncryptionKey)) {
  throw new Error('FIELD_ENCRYPTION_KEY must be a 64-character hexadecimal key.');
}
if (process.env.NODE_ENV === 'production' && !configuredEncryptionKey) {
  throw new Error('FIELD_ENCRYPTION_KEY must be configured for production.');
}

const FIELD_ENCRYPTION_KEY = configuredEncryptionKey
  ? Buffer.from(configuredEncryptionKey, 'hex')
  : crypto.createHmac('sha256', JWT_SECRET).update('internhub-development-field-encryption-v1').digest();

module.exports = {
  JWT_SECRET,
  FIELD_ENCRYPTION_KEY,
  ACCESS_TOKEN_TTL: '15m',
  SESSION_MAX_AGE_SECONDS: 8 * 60 * 60,
};
