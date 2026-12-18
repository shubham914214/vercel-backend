const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const User = require('../models/User');
const Admin = require('../models/Admin');
const PasswordReset = require('../models/PasswordReset');
const EmailVerification = require('../models/EmailVerification');
const { createAdmin } = require('../controllers/adminController');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const requireAuth = require('../middleware/requireAuth');
const requireAdmin = require('../middleware/requireAdmin');
const { JWT_SECRET, ACCESS_TOKEN_TTL } = require('../config/security');
const { authRateLimit, registrationRateLimit, sessionRefreshRateLimit, passwordResetRateLimit } = require('../middleware/rateLimits');
const { validateRegisterInput } = require('../middleware/authValidation');
const { hashPassword, verifyPassword, isPrehashedPassword } = require('../utils/passwordHash');
const { getPasswordPolicyErrors } = require('../utils/passwordPolicy');
const { requireTrustedOrigin } = require('../middleware/requireTrustedOrigin');
const sendPasswordResetOtp = require('../utils/sendPasswordResetOtp');
const sendOtpEmail = require('../utils/sendOtpEmail');
const {
  createPasswordResetOtpHash,
  verifyPasswordResetOtp,
  createPasswordResetTokenHash,
  verifyPasswordResetToken,
} = require('../utils/passwordResetOtp');
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('invalid-login-timing-protection-value', 12);
const PASSWORD_RESET_TTL_MS = 10 * 60 * 1000;
const PASSWORD_RESET_RESEND_DELAY_MS = 60 * 1000;
const PASSWORD_RESET_MAX_ATTEMPTS = 5;
const PASSWORD_RESET_GENERIC_MESSAGE = 'If an account exists for this email, a reset code has been sent.';
const EMAIL_OTP_TTL_MS = 10 * 60 * 1000;
const EMAIL_OTP_RESEND_DELAY_MS = 60 * 1000;
const EMAIL_OTP_MAX_ATTEMPTS = 5;
const EMAIL_OTP_INVALID_MESSAGE = 'The verification code is invalid or expired. Request a new code and try again.';

const findPasswordResetAccount = async (email) => {
  const student = await User.findOne({ email }).select('_id email role').lean();
  if (student) return { account: student, role: 'student', Account: User };

  const admin = await Admin.findOne({ email }).select('_id email role').lean();
  return admin ? { account: admin, role: 'admin', Account: Admin } : null;
};

const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: process.env.COOKIE_SAME_SITE || 'strict',
  path: '/api',
  maxAge: 15 * 60 * 1000,
});

const accessCookieName = (role) => role === 'admin' ? 'adminAccessToken' : 'studentAccessToken';
const setAccessCookie = (res, role, token) => res.cookie(accessCookieName(role), token, cookieOptions());
const clearLegacyCsrfCookies = (res) => {
  const options = {
    path: '/',
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.COOKIE_SAME_SITE || 'strict',
  };
  ['csrfToken', 'studentCsrfToken', 'adminCsrfToken'].forEach((name) => res.clearCookie(name, options));
};


router.post('/registration-email-otp', requireTrustedOrigin, registrationRateLimit, async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return res.status(400).json({ message: 'Enter a valid email address.' });
  }

  try {
    const existingAccount = await Promise.all([
      User.exists({ email }),
      Admin.exists({ email }),
    ]);
    if (existingAccount.some(Boolean)) {
      return res.status(409).json({ message: 'An account already exists with this email. Please login instead.' });
    }

    const now = new Date();
    const previous = await EmailVerification.findOne({ email }).select('lastSentAt verifiedAt expiresAt').lean();
    if (previous?.verifiedAt && previous.expiresAt > now) {
      return res.status(200).json({ success: true, alreadyVerified: true, message: 'This email is already verified. You can register.' });
    }
    if (previous?.lastSentAt && now.getTime() - previous.lastSentAt.getTime() < EMAIL_OTP_RESEND_DELAY_MS) {
      return res.status(429).json({ message: 'Please wait one minute before requesting another verification code.' });
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const codeHash = createPasswordResetOtpHash(email, 'student-registration', otp, JWT_SECRET);
    await EmailVerification.findOneAndUpdate(
      { email },
      {
        $set: {
          codeHash,
          attempts: 0,
          verifiedAt: null,
          lastSentAt: now,
          expiresAt: new Date(now.getTime() + EMAIL_OTP_TTL_MS),
        },
      },
      { upsert: true, setDefaultsOnInsert: true, runValidators: true },
    );

    try {
      await sendOtpEmail({ email, otp, purpose: 'registration' });
    } catch (emailError) {
      await EmailVerification.deleteOne({ email, codeHash });
      console.error('Failed to send registration verification email:', emailError.message);
      return res.status(503).json({ message: 'Could not send the verification code. Please try again shortly.' });
    }

    return res.status(200).json({ success: true, message: 'The email server accepted the verification code. Check your inbox and spam folder.' });
  } catch (error) {
    console.error('Registration email verification request failed:', error.message);
    return res.status(500).json({ message: 'Could not send the verification code. Please try again.' });
  }
});

router.post('/verify-registration-email', requireTrustedOrigin, registrationRateLimit, async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !/^\d{6}$/.test(otp)) {
    return res.status(400).json({ message: EMAIL_OTP_INVALID_MESSAGE });
  }

  try {
    const record = await EmailVerification.findOne({
      email,
      expiresAt: { $gt: new Date() },
      attempts: { $lt: EMAIL_OTP_MAX_ATTEMPTS },
    }).select('_id codeHash').lean();
    if (!record) return res.status(400).json({ message: EMAIL_OTP_INVALID_MESSAGE });

    if (!verifyPasswordResetOtp(email, 'student-registration', otp, record.codeHash, JWT_SECRET)) {
      await EmailVerification.updateOne(
        { _id: record._id, attempts: { $lt: EMAIL_OTP_MAX_ATTEMPTS } },
        { $inc: { attempts: 1 } },
      );
      return res.status(400).json({ message: EMAIL_OTP_INVALID_MESSAGE });
    }

    const verified = await EmailVerification.findOneAndUpdate(
      { _id: record._id, codeHash: record.codeHash, expiresAt: { $gt: new Date() }, attempts: { $lt: EMAIL_OTP_MAX_ATTEMPTS } },
      { $set: { verifiedAt: new Date() } },
      { new: true },
    ).select('_id').lean();
    if (!verified) return res.status(400).json({ message: EMAIL_OTP_INVALID_MESSAGE });

    return res.status(200).json({ success: true, message: 'Email verified successfully.' });
  } catch (error) {
    console.error('Registration email verification failed:', error.message);
    return res.status(500).json({ message: 'Could not verify the email code. Please try again.' });
  }
});

// Student registration route
router.post('/register', requireTrustedOrigin, registrationRateLimit, validateRegisterInput, async (req, res) => {
  try {
    const { name, email, password } = req.body;

    if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ message: 'Name, email, and password are required.' });
    }

    const normalizedName = String(name).trim();
    const normalizedEmail = String(email).trim().toLowerCase();

    if (!normalizedName || normalizedName.length > 100 || normalizedEmail.length > 254
      || !/^[\p{L}\p{M} .'-]+$/u.test(normalizedName)
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ message: 'Invalid user data provided.' });
    }

    const passwordErrors = getPasswordPolicyErrors(password);
    if (passwordErrors.length) {
      return res.status(400).json({ message: passwordErrors[0], requirements: passwordErrors });
    }

    const [existingUser, existingAdmin] = await Promise.all([
      User.findOne({ email: normalizedEmail }).select('_id').lean(),
      Admin.findOne({ email: normalizedEmail }).select('_id').lean(),
    ]);
    if (existingUser || existingAdmin) {
      return res.status(400).json({ message: 'An account already exists with this email. Please login instead.' });
    }

    const verifiedEmail = await EmailVerification.findOne({
      email: normalizedEmail,
      verifiedAt: { $ne: null },
      expiresAt: { $gt: new Date() },
    }).select('_id').lean();
    if (!verifiedEmail) {
      return res.status(400).json({ message: 'Please verify your email address with the OTP before registering.' });
    }

    const hashedPassword = await hashPassword(password);

    const user = new User({
      name: normalizedName,
      email: normalizedEmail,
      password: hashedPassword,
      role: 'student',
    });

    await user.save();
    await EmailVerification.deleteOne({ _id: verifiedEmail._id });

    return res.status(201).json({
      message: 'Registration successful! Please login.',
      user: {
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    console.error('User registration failed:', err.message);
    if (err.code === 11000) {
      return res.status(400).json({ message: 'An account already exists with this email. Please login instead.' });
    }
    return res.status(500).json({ message: 'Registration failed.' });
  }
});

// Admin registration is available only to an authenticated existing admin.
router.post('/register-admin', requireAdmin, registrationRateLimit, createAdmin);

const loginForRole = (expectedRole) => async (req, res) => {
  try {
    const { email, password } = req.body;

    if (typeof email !== 'string' || typeof password !== 'string' || email.length > 254) {
      return res.status(400).json({ message: 'Email and password are required.' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ message: 'Enter a valid email address.' });
    }
    let account;
    let role = expectedRole;
    if (expectedRole === 'any') {
      account = await User.findOne({ email: normalizedEmail });
      if (account) {
        role = 'student';
      } else {
        account = await Admin.findOne({ email: normalizedEmail });
        role = 'admin';
      }
    } else {
      account = expectedRole === 'admin'
        ? await Admin.findOne({ email: normalizedEmail })
        : await User.findOne({ email: normalizedEmail });
    }

    if (!account) {
      await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    const isMatch = await verifyPassword(password, account.password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    if (!isPrehashedPassword(account.password)) {
      account.password = await hashPassword(password);
      await account.save();
    }

    const tokenExpiry = ACCESS_TOKEN_TTL;
    const token = jwt.sign(
      {
        id: String(account._id),
        email: account.email,
        role,
        authVersion: account.authVersion || 0,
        sessionStartedAt: Math.floor(Date.now() / 1000),
      },
      JWT_SECRET,
      { expiresIn: tokenExpiry, issuer: 'internhub-api', audience: 'internhub-web' }
    );

    setAccessCookie(res, role, token);
    clearLegacyCsrfCookies(res);
    return res.status(200).json({
      message: 'Login successful',
      user: { name: account.name, email: account.email, role }
    });
  } catch (err) {
    console.error('Login failed:', err.message);
    return res.status(500).json({ message: 'Login failed.' });
  }
};

// Independent login endpoints keep student and admin account sessions separate.
router.post('/login', requireTrustedOrigin, authRateLimit, loginForRole('any'));
router.post('/admin-login', requireTrustedOrigin, authRateLimit, loginForRole('admin'));

router.post('/forgot-password', requireTrustedOrigin, passwordResetRateLimit, async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return res.status(400).json({ message: 'Enter a valid email address.' });
  }

  try {
    const resetAccount = await findPasswordResetAccount(email);
    if (resetAccount) {
      const now = new Date();
      const previousReset = await PasswordReset.findOne({ email, role: resetAccount.role })
        .select('lastSentAt')
        .lean();
      if (!previousReset || now.getTime() - previousReset.lastSentAt.getTime() >= PASSWORD_RESET_RESEND_DELAY_MS) {
        const otp = String(crypto.randomInt(100000, 1000000));
        const codeHash = createPasswordResetOtpHash(email, resetAccount.role, otp, JWT_SECRET);
        await PasswordReset.findOneAndUpdate(
          { email, role: resetAccount.role },
          {
            $set: {
              codeHash,
              attempts: 0,
              verifiedAt: null,
              resetTokenHash: null,
              lastSentAt: now,
              expiresAt: new Date(now.getTime() + PASSWORD_RESET_TTL_MS),
            },
          },
          { upsert: true, setDefaultsOnInsert: true, runValidators: true },
        );

        try {
          await sendPasswordResetOtp({ email, otp });
        } catch (emailError) {
          await PasswordReset.deleteOne({ email, role: resetAccount.role, codeHash });
          console.error('Failed to send password reset email:', emailError.message);
        }
      }
    }

    return res.status(200).json({ success: true, message: PASSWORD_RESET_GENERIC_MESSAGE });
  } catch (error) {
    console.error('Password reset request failed:', error.message);
    return res.status(200).json({ success: true, message: PASSWORD_RESET_GENERIC_MESSAGE });
  }
});

router.post('/verify-reset-otp', requireTrustedOrigin, passwordResetRateLimit, async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !/^\d{6}$/.test(otp)) {
    return res.status(400).json({ message: 'The reset code is invalid or expired.' });
  }

  try {
    const resetAccount = await findPasswordResetAccount(email);
    if (!resetAccount) return res.status(400).json({ message: 'The reset code is invalid or expired.' });

    const resetRecord = await PasswordReset.findOne({
      email,
      role: resetAccount.role,
      expiresAt: { $gt: new Date() },
      attempts: { $lt: PASSWORD_RESET_MAX_ATTEMPTS },
      verifiedAt: null,
    }).select('codeHash attempts expiresAt').lean();
    if (!resetRecord) return res.status(400).json({ message: 'The reset code is invalid or expired.' });

    if (!verifyPasswordResetOtp(email, resetAccount.role, otp, resetRecord.codeHash, JWT_SECRET)) {
      await PasswordReset.updateOne(
        { _id: resetRecord._id, attempts: { $lt: PASSWORD_RESET_MAX_ATTEMPTS } },
        { $inc: { attempts: 1 } },
      );
      return res.status(400).json({ message: 'The reset code is invalid or expired.' });
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    const now = new Date();
    const verifiedReset = await PasswordReset.findOneAndUpdate(
      {
        _id: resetRecord._id,
        codeHash: resetRecord.codeHash,
        attempts: { $lt: PASSWORD_RESET_MAX_ATTEMPTS },
        expiresAt: { $gt: now },
        verifiedAt: null,
      },
      {
        $set: {
          verifiedAt: now,
          resetTokenHash: createPasswordResetTokenHash(resetToken),
          expiresAt: new Date(now.getTime() + PASSWORD_RESET_TTL_MS),
        },
      },
      { new: true },
    ).select('_id').lean();
    if (!verifiedReset) return res.status(400).json({ message: 'The reset code is invalid or expired.' });

    return res.status(200).json({ success: true, resetToken, message: 'Email verified. You can now choose a new password.' });
  } catch (error) {
    console.error('Password reset code verification failed:', error.message);
    return res.status(500).json({ message: 'Could not verify the code. Please try again.' });
  }
});

router.post('/reset-password', requireTrustedOrigin, passwordResetRateLimit, async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const resetToken = typeof req.body?.resetToken === 'string' ? req.body.resetToken : '';
  const newPassword = req.body?.newPassword;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !/^[a-f\d]{64}$/i.test(resetToken)) {
    return res.status(400).json({ message: 'The reset code is invalid or expired.' });
  }
  const passwordErrors = getPasswordPolicyErrors(newPassword);
  if (passwordErrors.length) {
    return res.status(400).json({ message: passwordErrors[0], requirements: passwordErrors });
  }

  try {
    const resetAccount = await findPasswordResetAccount(email);
    if (!resetAccount) return res.status(400).json({ message: 'The reset code is invalid or expired.' });

    const resetRecord = await PasswordReset.findOne({
      email,
      role: resetAccount.role,
      expiresAt: { $gt: new Date() },
      attempts: { $lt: PASSWORD_RESET_MAX_ATTEMPTS },
      verifiedAt: { $ne: null },
    }).select('resetTokenHash attempts expiresAt').lean();
    if (!resetRecord) return res.status(400).json({ message: 'The reset code is invalid or expired.' });

    if (!verifyPasswordResetToken(resetToken, resetRecord.resetTokenHash)) {
      return res.status(400).json({ message: 'The reset code is invalid or expired.' });
    }

    const hashedPassword = await hashPassword(newPassword);
    const consumedReset = await PasswordReset.findOneAndDelete({
      _id: resetRecord._id,
      resetTokenHash: resetRecord.resetTokenHash,
      attempts: { $lt: PASSWORD_RESET_MAX_ATTEMPTS },
      expiresAt: { $gt: new Date() },
    });
    if (!consumedReset) return res.status(400).json({ message: 'The reset code is invalid or expired.' });

    const updateResult = await resetAccount.Account.updateOne(
      { _id: resetAccount.account._id },
      { $set: { password: hashedPassword }, $inc: { authVersion: 1 } },
    );
    if (!updateResult.matchedCount) return res.status(400).json({ message: 'The reset code is invalid or expired.' });

    return res.status(200).json({ success: true, message: 'Password reset successfully. Please login with your new password.' });
  } catch (error) {
    console.error('Password reset failed:', error.message);
    return res.status(500).json({ message: 'Could not reset password. Please request a new code.' });
  }
});

// Auto-refresh session API
router.post('/refresh-token', (req, res, next) => {
  req.authRole = req.get('X-Session-Role') === 'admin' ? 'admin' : 'student';
  return next();
}, requireTrustedOrigin, requireAuth, sessionRefreshRateLimit, (req, res) => {
  const role = req.authUser.role;
  const tokenExpiry = ACCESS_TOKEN_TTL;
  const newToken = jwt.sign(
    {
      id: String(req.authUser.id),
      email: req.authUser.email,
      role,
      authVersion: req.authUser.authVersion,
      sessionStartedAt: req.authUser.sessionStartedAt,
    },
    JWT_SECRET,
    { expiresIn: tokenExpiry, issuer: 'internhub-api', audience: 'internhub-web' }
  );

  setAccessCookie(res, role, newToken);
  clearLegacyCsrfCookies(res);
  return res.status(200).json({ message: 'Session refreshed successfully.' });
});

router.post('/logout', requireTrustedOrigin, async (req, res) => {
  const requestedRole = req.get('X-Session-Role') === 'admin' ? 'admin' : 'student';
  const selectedCookie = accessCookieName(requestedRole);
  const roleToken = req.cookies?.[selectedCookie];
  const token = roleToken || req.cookies?.accessToken;

  if (token) {
    try {
      const decoded = jwt.verify(token, JWT_SECRET, {
        issuer: 'internhub-api',
        audience: 'internhub-web',
      });
      if (decoded.role !== requestedRole) {
        return res.status(403).json({ message: 'Cannot log out a different account type from this session.' });
      }
      const Account = decoded.role === 'admin'
        ? require('../models/Admin')
        : User;
      await Account.updateOne({ _id: decoded.id }, { $inc: { authVersion: 1 } });
    } catch (error) {
      console.error('Session revocation failed; clearing browser cookies anyway:', error.message);
    }
  }

  res.clearCookie(selectedCookie, { ...cookieOptions(), maxAge: undefined });
  if (!roleToken && req.cookies?.accessToken) {
    res.clearCookie('accessToken', { ...cookieOptions(), maxAge: undefined });
  }
  res.clearCookie('studentCsrfToken', { path: '/', secure: process.env.NODE_ENV === 'production', sameSite: process.env.COOKIE_SAME_SITE || 'strict' });
  res.clearCookie('adminCsrfToken', { path: '/', secure: process.env.NODE_ENV === 'production', sameSite: process.env.COOKIE_SAME_SITE || 'strict' });
  res.clearCookie('csrfToken', { path: '/', secure: process.env.NODE_ENV === 'production', sameSite: process.env.COOKIE_SAME_SITE || 'strict' });
  return res.status(200).json({ message: 'Logged out successfully.' });
});

router.get('/me', requireAuth, (req, res) => {
  return res.status(200).json({
    user: {
      name: req.authUser.name,
      email: req.authUser.email,
      role: req.authUser.role,
    },
  });
});

module.exports = router;
