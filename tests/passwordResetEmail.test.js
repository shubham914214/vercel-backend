const assert = require('node:assert/strict');
const test = require('node:test');
const nodemailer = require('nodemailer');

const sendPasswordResetOtp = require('../utils/sendPasswordResetOtp');

const smtpKeys = ['EMAIL_FROM', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS'];
const saveSmtpEnvironment = () => Object.fromEntries(smtpKeys.map((key) => [key, process.env[key]]));
const restoreSmtpEnvironment = (saved) => smtpKeys.forEach((key) => {
  if (saved[key] === undefined) delete process.env[key];
  else process.env[key] = saved[key];
});

test('password reset OTP is sent using the configured SMTP transport', async () => {
  const originalCreateTransport = nodemailer.createTransport;
  const originalEnvironment = saveSmtpEnvironment();
  let transportOptions;
  let message;
  let closed = false;

  Object.assign(process.env, {
    EMAIL_FROM: 'InternHub <sender@example.test>',
    SMTP_HOST: 'smtp.example.test',
    SMTP_PORT: '465',
    SMTP_SECURE: 'true',
    SMTP_USER: 'sender@example.test',
    SMTP_PASS: 'smtp-test-password',
  });
  nodemailer.createTransport = (options) => {
    transportOptions = options;
    return {
      sendMail: async (outgoingMessage) => {
        message = outgoingMessage;
        return { accepted: [outgoingMessage.to], messageId: 'test-message-id' };
      },
      close: () => { closed = true; },
    };
  };

  try {
    await sendPasswordResetOtp({ email: 'student@example.test', otp: '123456' });
    assert.equal(transportOptions.host, 'smtp.example.test');
    assert.equal(transportOptions.port, 465);
    assert.equal(transportOptions.secure, true);
    assert.equal(message.to, 'student@example.test');
    assert.match(message.text, /123456/);
    assert.equal(closed, true);
  } finally {
    nodemailer.createTransport = originalCreateTransport;
    restoreSmtpEnvironment(originalEnvironment);
  }
});

test('password reset email requires SMTP credentials', async () => {
  const originalEnvironment = saveSmtpEnvironment();
  smtpKeys.forEach((key) => { delete process.env[key]; });
  try {
    await assert.rejects(
      sendPasswordResetOtp({ email: 'student@example.test', otp: '123456' }),
      /Set EMAIL_FROM, SMTP_USER, and SMTP_PASS/,
    );
  } finally {
    restoreSmtpEnvironment(originalEnvironment);
  }
});
