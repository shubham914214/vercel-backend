const nodemailer = require('nodemailer');
const path = require('path');

const getSenderAddress = (from) => {
  const match = String(from || '').match(/<([^<>]+)>/);
  return (match ? match[1] : String(from || '')).trim();
};

const sendOtpEmail = async ({ email, otp, purpose = 'password-reset' }) => {
  const hasSmtpCredentials = Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
  const resendApiKey = process.env.RESEND_API_KEY;
  const resendFrom = process.env.OTP_EMAIL_FROM || process.env.EMAIL_FROM;
  if (!hasSmtpCredentials && resendApiKey && resendFrom) {
    const registration = purpose === 'registration';
    const subject = registration ? 'Nexuss OTP | Email verification code' : 'Nexuss OTP | Password reset code';
    const action = registration ? 'verify your Nexus SDR account email' : 'reset your Nexus SDR account password';
    const text = `Your Nexuss OTP code to ${action} is ${otp}. It expires in 10 minutes. Do not share this code with anyone.`;
    let response;
    try {
      response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        signal: AbortSignal.timeout(8000),
        headers: { Authorization: `Bearer ${resendApiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: resendFrom,
          to: [email],
          subject,
          text,
          html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;color:#172033"><h2>${registration ? 'Verify your email address' : 'Reset your password'}</h2><p>Use this one-time code to ${action}.</p><div style="padding:18px;text-align:center;background:#f0f9ff;border:1px solid #bae6fd;border-radius:12px;font-size:32px;font-weight:bold;letter-spacing:8px">${otp}</div><p>This code expires in 10 minutes. Do not share it with anyone.</p></div>`,
        }),
      });
    } catch (error) {
      const reason = error.name === 'TimeoutError' ? 'Email provider request timed out.' : 'Could not connect to the email provider.';
      throw new Error(reason);
    }
    const providerResponse = await response.json().catch(() => ({}));
    if (!response.ok) {
      const providerMessage = typeof providerResponse.message === 'string' ? providerResponse.message : 'The email provider rejected the request.';
      throw new Error(`Email provider error (${response.status}): ${providerMessage}`);
    }
    console.info('OTP email accepted by Resend:', { id: providerResponse.id || 'unavailable', recipientDomain: email.split('@')[1] || 'unknown' });
    return;
  }

  const configuredFrom = process.env.OTP_EMAIL_FROM || process.env.EMAIL_FROM || process.env.SMTP_USER;
  const user = process.env.SMTP_USER || getSenderAddress(configuredFrom);
  const from = `Nexuss OTP <${user}>`;
  const pass = process.env.SMTP_PASS;
  if (!from || !user || !pass) {
    throw new Error('OTP email is not configured. Set EMAIL_FROM, SMTP_USER, and SMTP_PASS.');
  }

  const port = Number(process.env.SMTP_PORT || 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('SMTP_PORT must be a valid port number.');
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port,
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
    auth: { user, pass },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
  });

  const registration = purpose === 'registration';
  const subject = registration ? 'Nexuss OTP | Email verification code' : 'Nexuss OTP | Password reset code';
  const text = registration
    ? `Your Nexuss OTP email verification code is ${otp}. It expires in 10 minutes. Do not share this code with anyone. If you did not request it, you can ignore this email.`
    : `Your Nexuss OTP password reset code is ${otp}. It expires in 10 minutes. Do not share this code with anyone. If you did not request a password reset, you can ignore this email.`;
  const title = registration ? 'Verify your email address' : 'Reset your password';
  const intro = registration
    ? 'Use this one-time code to securely verify your Nexus SDR account email.'
    : 'Use this one-time code to securely reset your Nexus SDR account password.';
  const logoPath = path.resolve(__dirname, '../../frontend/src/assets/logo.png');

  try {
    const result = await transporter.sendMail({
      from,
      to: email,
      subject,
      text,
      attachments: [{ filename: 'nexuss-otp-logo.png', path: logoPath, cid: 'nexuss-otp-logo' }],
      html: `<!doctype html><html><body style="margin:0;padding:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#172033"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f1f5f9;padding:32px 12px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #e2e8f0;border-radius:18px;overflow:hidden"><tr><td align="center" style="padding:26px 24px 20px;background:#0f172a"><img src="cid:nexuss-otp-logo" width="70" height="90" alt="Nexus SDR" style="display:block;width:70px;height:90px;border:0"><p style="margin:12px 0 0;color:#a5f3fc;font-size:12px;font-weight:700;letter-spacing:3px;text-transform:uppercase">Nexuss OTP</p></td></tr><tr><td style="padding:32px 30px 12px"><p style="margin:0 0 8px;color:#0891b2;font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase">Account security</p><h1 style="margin:0 0 14px;color:#0f172a;font-size:25px;line-height:1.3">${title}</h1><p style="margin:0;color:#475569;font-size:15px;line-height:1.7">Hello,</p><p style="margin:8px 0 22px;color:#475569;font-size:15px;line-height:1.7">${intro}</p><div style="padding:20px 12px;text-align:center;border:1px solid #bae6fd;border-radius:12px;background:#f0f9ff"><span style="color:#0e7490;font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase">Your verification code</span><div style="padding-top:9px;color:#0f172a;font-size:32px;font-weight:700;letter-spacing:9px">${otp}</div></div><p style="margin:20px 0 0;color:#475569;font-size:14px;line-height:1.7"><strong>This code expires in 10 minutes.</strong> For your security, never share it with anyone.</p><p style="margin:18px 0 0;color:#64748b;font-size:13px;line-height:1.7">If you did not request this code, you can safely ignore this email. Your account remains secure.</p></td></tr><tr><td style="padding:22px 30px 26px"><div style="height:1px;background:#e2e8f0"></div><p style="margin:16px 0 0;color:#94a3b8;font-size:12px;line-height:1.6;text-align:center">This is an automated security email from Nexuss OTP for Nexus SDR.<br>Please do not reply to this message.</p></td></tr></table></td></tr></table></body></html>`,
    });
    const acceptedRecipients = (result.accepted || []).map((recipient) => String(recipient).toLowerCase());
    if (!acceptedRecipients.includes(email.toLowerCase())) {
      throw new Error('SMTP did not accept the verification email recipient.');
    }
    console.info('OTP email accepted by SMTP:', { messageId: result.messageId, recipientDomain: email.split('@')[1] || 'unknown' });
  } catch (error) {
    const code = String(error.code || '');
    if (code === 'ETIMEDOUT' || code === 'ESOCKET') {
      throw new Error('Could not connect to the SMTP email server. Check SMTP_HOST, SMTP_PORT, and outbound network access.');
    }
    if (code === 'EAUTH' || code === 'EENVELOPE') {
      throw new Error('SMTP rejected the email credentials or sender address. Check SMTP_USER, SMTP_PASS, and EMAIL_FROM.');
    }
    throw new Error('Could not send the OTP email through SMTP. Check the SMTP configuration.');
  } finally {
    transporter.close();
  }
};

module.exports = sendOtpEmail;
