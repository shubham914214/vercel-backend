const sendOtpEmail = require('./sendOtpEmail');

module.exports = ({ email, otp }) => sendOtpEmail({ email, otp, purpose: 'password-reset' });
