const getPasswordPolicyErrors = (password) => {
  if (typeof password !== 'string') {
    return ['Password is required.'];
  }

  const errors = [];
  if (password.length < 5) errors.push('Password must be at least 5 characters long.');
  if (!/^[A-Z]/.test(password)) errors.push('Password must start with an uppercase letter.');
  if (!/\d/.test(password)) errors.push('Password must include at least one number.');
  if (!/[^A-Za-z0-9\s]/.test(password)) errors.push('Password must include at least one special character.');
  return errors;
};

module.exports = { getPasswordPolicyErrors };
