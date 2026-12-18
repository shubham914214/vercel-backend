const sendApplicationConfirmation = async ({ email, name, internshipTitle }) => {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) throw new Error('Application confirmation email is not configured.');

  let response;
  try {
    response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [email],
        subject: `Application received: ${internshipTitle}`,
        text: `Hi ${name},\n\nWe have received your application for ${internshipTitle}. Our team will review it and contact you with updates.\n\nThank you,\nNexus SDR`,
      }),
    });
  } catch (error) {
    const reason = error.name === 'TimeoutError' ? 'Email provider request timed out.' : 'Could not connect to the email provider. Check backend outbound HTTPS access.';
    throw new Error(reason);
  }

  if (!response.ok) {
    const providerResponse = await response.json().catch(() => ({}));
    const providerMessage = typeof providerResponse.message === 'string' ? providerResponse.message : 'The email provider rejected the request.';
    throw new Error(`Email provider error (${response.status}): ${providerMessage}`);
  }
};

module.exports = sendApplicationConfirmation;
