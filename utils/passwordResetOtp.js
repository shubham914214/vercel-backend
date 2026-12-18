const crypto = require('crypto');

const createPasswordResetOtpHash = (email, role, otp, secret) => crypto
  .createHmac('sha256', secret)
  .update(`password-reset:${role}:${email.trim().toLowerCase()}:${otp}`)
  .digest('hex');

const createPasswordResetTokenHash = (token) => crypto
  .createHash('sha256')
  .update(token)
  .digest('hex');

const verifyPasswordResetOtp = (email, role, otp, expectedHash, secret) => {
  if (typeof expectedHash !== 'string' || !/^[a-f\d]{64}$/i.test(expectedHash)) return false;
  const suppliedHash = createPasswordResetOtpHash(email, role, otp, secret);
  return crypto.timingSafeEqual(Buffer.from(suppliedHash, 'hex'), Buffer.from(expectedHash, 'hex'));
};

const verifyPasswordResetToken = (token, expectedHash) => {
  if (typeof token !== 'string' || typeof expectedHash !== 'string'
    || !/^[a-f\d]{64}$/i.test(expectedHash)) return false;
  const suppliedHash = createPasswordResetTokenHash(token);
  return crypto.timingSafeEqual(Buffer.from(suppliedHash, 'hex'), Buffer.from(expectedHash, 'hex'));
};

module.exports = {
  createPasswordResetOtpHash,
  verifyPasswordResetOtp,
  createPasswordResetTokenHash,
  verifyPasswordResetToken,
};