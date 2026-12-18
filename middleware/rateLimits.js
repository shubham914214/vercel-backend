const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many authentication attempts. Please try again later.' },
});

const registrationRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many registration attempts. Please try again later.' },
});

const applicationRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  keyGenerator: (req) => req.authUser?.id
    ? `user:${req.authUser.id}`
    : ipKeyGenerator(req.ip),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Application limit reached. Please try again later.' },
});

const certificateVerificationRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many certificate verification attempts. Please try again later.' },
});

const sensitiveOperationRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many security-sensitive requests. Please try again later.' },
});

const passwordResetRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many password reset attempts. Please try again later.' },
});

const sessionRefreshRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  keyGenerator: (req) => req.authUser?.id
    ? `user:${req.authUser.id}`
    : ipKeyGenerator(req.ip),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Session refresh limit reached. Please login again later.' },
});

const adminApiRateLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  keyGenerator: (req) => req.authUser?.id
    ? `user:${req.authUser.id}`
    : ipKeyGenerator(req.ip),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Admin API request limit reached. Please try again shortly.' },
});

module.exports = {
  authRateLimit,
  registrationRateLimit,
  applicationRateLimit,
  certificateVerificationRateLimit,
  sensitiveOperationRateLimit,
  passwordResetRateLimit,
  sessionRefreshRateLimit,
  adminApiRateLimit,
};
