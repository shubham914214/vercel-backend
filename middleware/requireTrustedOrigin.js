const configuredOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const normalizeOrigin = (origin) => {
  if (typeof origin !== 'string' || origin === 'null') return null;
  try {
    const parsed = new URL(origin);
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    return parsed.origin;
  } catch {
    return null;
  }
};

const trustedOrigins = new Set(configuredOrigins.map(normalizeOrigin).filter(Boolean));

const isTrustedOrigin = (origin) => {
  const normalizedOrigin = normalizeOrigin(origin);
  return Boolean(normalizedOrigin && trustedOrigins.has(normalizedOrigin));
};

const requireTrustedOrigin = (req, res, next) => {
  const origin = typeof req.get === 'function' ? req.get('origin') : req.headers?.origin;
  if (!isTrustedOrigin(origin)) {
    return res.status(403).json({ message: 'Untrusted request origin.' });
  }
  return next();
};

module.exports = { isTrustedOrigin, requireTrustedOrigin };
