const { getPasswordPolicyErrors } = require('../utils/passwordPolicy');

const validateRegisterInput = (req, res, next) => {
  const { name, email, password } = req.body;

  if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ message: 'All fields are required.' });
  }

  req.body.name = name.trim();
  req.body.email = email.trim().toLowerCase();

  if (!req.body.name || req.body.name.length > 100 || req.body.email.length > 254
    || !/^[\p{L}\p{M} .'-]+$/u.test(req.body.name)
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(req.body.email)) {
    return res.status(400).json({ message: 'Invalid user data provided.' });
  }
  const passwordErrors = getPasswordPolicyErrors(password);
  if (passwordErrors.length) {
    return res.status(400).json({ message: passwordErrors[0], requirements: passwordErrors });
  }

  next();
};

module.exports = { validateRegisterInput };