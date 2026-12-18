const requireAuth = require('./requireAuth');

const requireAdmin = (req, res, next) => {
  req.authRole = 'admin';
  return requireAuth(req, res, () => {
    if (req.authUser?.role !== 'admin') {
      return res.status(403).json({ message: 'Admin access only.' });
    }

    return next();
  });
};

module.exports = requireAdmin;
