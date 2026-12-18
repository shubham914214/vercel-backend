const bcrypt = require('bcryptjs');
const crypto = require('crypto');

const PREHASH_PREFIX = 'sha256-v1:';

const prehashPassword = (password) => crypto
  .createHash('sha256')
  .update(password, 'utf8')
  .digest('base64');

const hashPassword = async (password) => {
  const salt = await bcrypt.genSalt(12);
  const hash = await bcrypt.hash(prehashPassword(password), salt);
  return `${PREHASH_PREFIX}${hash}`;
};

const verifyPassword = async (password, storedHash) => {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;

  if (storedHash.startsWith(PREHASH_PREFIX)) {
    return bcrypt.compare(prehashPassword(password), storedHash.slice(PREHASH_PREFIX.length));
  }

  // Existing bcrypt hashes are verified directly and can be upgraded during login.
  return bcrypt.compare(password, storedHash);
};

const isPrehashedPassword = (storedHash) => typeof storedHash === 'string'
  && storedHash.startsWith(PREHASH_PREFIX);

module.exports = { hashPassword, verifyPassword, isPrehashedPassword };
