const assert = require('node:assert/strict');
const test = require('node:test');

const {
  createPasswordResetOtpHash,
  createPasswordResetTokenHash,
  verifyPasswordResetOtp,
  verifyPasswordResetToken,
} = require('../utils/passwordResetOtp');

const secret = 'test-secret-that-is-not-used-outside-this-test';

test('password reset OTP hash is email/role scoped and verifies in constant-time helper', () => {
  const hash = createPasswordResetOtpHash('Student@Example.com', 'student', '123456', secret);

  assert.equal(verifyPasswordResetOtp('student@example.com', 'student', '123456', hash, secret), true);
  assert.equal(verifyPasswordResetOtp('other@example.com', 'student', '123456', hash, secret), false);
  assert.equal(verifyPasswordResetOtp('student@example.com', 'admin', '123456', hash, secret), false);
  assert.equal(verifyPasswordResetOtp('student@example.com', 'student', '654321', hash, secret), false);
  assert.equal(verifyPasswordResetOtp('student@example.com', 'student', '123456', 'invalid', secret), false);
});

test('password reset token is hashed and only its matching value verifies', () => {
  const token = 'random-reset-token-value';
  const hash = createPasswordResetTokenHash(token);

  assert.notEqual(hash, token);
  assert.equal(verifyPasswordResetToken(token, hash), true);
  assert.equal(verifyPasswordResetToken('another-token', hash), false);
  assert.equal(verifyPasswordResetToken(token, 'invalid'), false);
});