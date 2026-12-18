const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Admin = require('../models/Admin');
const { isTrustedOrigin } = require('./requireTrustedOrigin');

const { JWT_SECRET, SESSION_MAX_AGE_SECONDS } = require('../config/security');

const requireAuth = async (req, res, next) => {
  const requestedRole = req.authRole || (req.get('X-Session-Role') === 'admin' ? 'admin' : 'student');
  const roleCookie = requestedRole === 'admin' ? 'adminAccessToken' : 'studentAccessToken';
  const token = req.cookies?.[roleCookie] || req.cookies?.accessToken;

  if (!token) {
    return res.status(401).json({ message: 'Please login before applying.' });
  }

  try {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !isTrustedOrigin(req.get('origin'))) {
      return res.status(403).json({ message: 'Untrusted request origin.' });
    }

    const decoded = jwt.verify(token, JWT_SECRET, {
      issuer: 'internhub-api',
      audience: 'internhub-web',
    });
    if (decoded.role !== requestedRole) {
      return res.status(403).json({ message: `${requestedRole === 'admin' ? 'Admin' : 'Student'} session required.` });
    }
    const account = decoded.role === 'admin'
      ? await Admin.findById(decoded.id).select('name email role authVersion')
      : await User.findById(decoded.id).select('name email role authVersion');

    if (!account || account.email.toLowerCase() !== String(decoded.email).toLowerCase()) {
      return res.status(401).json({ message: 'Your login session is invalid.' });
    }

    if ((account.authVersion || 0) !== (decoded.authVersion || 0)) {
      return res.status(401).json({ message: 'Your login session has been revoked.' });
    }

    const sessionStartedAt = decoded.sessionStartedAt || decoded.iat;
    if (Date.now() / 1000 - sessionStartedAt > SESSION_MAX_AGE_SECONDS) {
      return res.status(401).json({ message: 'Your session has expired. Please login again.' });
    }

    req.authUser = {
      id: account._id,
      name: account.name,
      email: account.email.toLowerCase(),
      role: account.role || decoded.role,
      authVersion: account.authVersion || 0,
      sessionStartedAt,
    };

    return next();
  } catch (error) {
    return res.status(401).json({ message: 'Your login session has expired. Please login again.' });
  }
};

module.exports = requireAuth;
