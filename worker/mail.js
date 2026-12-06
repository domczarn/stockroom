// Marketing and lifecycle emails (weekly report, Pip reminders) go out from the Stockroom domain,
// MARKETING_EMAIL_FROM (pip@stockroom.bookednpaid.com), so they don't share a reputation with sign-in codes.
// Until that domain is verified in Resend, Resend refuses it (403) and the email goes from the sign-in address instead.
export const MARKETING_FROM = 'pip@stockroom.bookednpaid.com';
export async function sendMarketing(env, {to, subject, text, html, headers = {}}) {
  if (!env.RESEND_API_KEY) return null;
  const send = from => (env.RESEND_FETCH || fetch)('https://api.resend.com/emails', {
    method: 'POST', signal: AbortSignal.timeout(10000),
    headers: {authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json'},
    body: JSON.stringify({from: 'Pip at Stockroom <' + from + '>', reply_to: 'info@bookednpaid.com', to: [to], subject, text, html, headers}),
  }).catch(() => null);
  const primary = env.MARKETING_EMAIL_FROM || MARKETING_FROM, fallback = env.AUTH_EMAIL_FROM || 'login@bookednpaid.com';
  let response = await send(primary);
  if ((response?.status === 403 || response?.status === 422) && primary !== fallback) response = await send(fallback);
  return response;
}
