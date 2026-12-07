// Stockroom's own sign-in: 6-digit email codes, passwords and passkeys (Face ID / Touch ID / fingerprint).
// Sessions are random tokens in an HttpOnly cookie; only their SHA-256 hash is stored.
import {attachReferral, readRefCookie} from './growth.js';
import {generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse} from '@simplewebauthn/server';
import {HttpError, readBody, ADMIN_EMAIL} from './security.js';
import {appSettings} from './admin.js';

const COOKIE = 'sr_session';
const SESSION_DAYS = 60, CODE_MINUTES = 10, MAX_ATTEMPTS = 5;
const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha = async text => hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = text => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '=')), c => c.charCodeAt(0));
const randomToken = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {status, headers: {'content-type': 'application/json', 'cache-control': 'no-store', ...headers}});
const normaliseEmail = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const validEmail = email => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);

export function readCookie(request, name = COOKIE) {
  const match = (request.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return match ? decodeURIComponent(match[1]) : null;
}
const sessionCookie = (token, maxAge) => COOKIE + '=' + token + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + maxAge;

// Called for every request by entry.js: turns a valid session cookie into the signed-in identity.
export async function sessionIdentity(request, env) {
  const token = readCookie(request);
  if (!token || token.length > 100 || !env.DB) return null;
  const row = await env.DB.prepare('SELECT a.id, a.email FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = ? AND s.expires_at > ?')
    .bind(await sha(token), Date.now()).first().catch(() => null);
  return row ? {id: row.id, email: row.email} : null;
}

// Find or create the account for an email. Existing members keep their id, so their workspace and data carry over.
async function accountFor(env, email) {
  let account = await env.DB.prepare('SELECT * FROM accounts WHERE email = ?').bind(email).first();
  if (account) return account;
  const member = await env.DB.prepare('SELECT user_id FROM members WHERE email = ? AND user_id IS NOT NULL').bind(email).first().catch(() => null);
  // The owner never had a members row under Cloudflare Access: reuse the owner's existing id so their workspace carries over.
  const owner = !member && email === ADMIN_EMAIL ? await env.DB.prepare('SELECT p.user_id FROM profiles p JOIN workspaces w ON w.owner_id = p.user_id WHERE p.owner = 1 ORDER BY w.updated_at DESC LIMIT 1').first().catch(() => null) : null;
  const id = member?.user_id || owner?.user_id || crypto.randomUUID();
  const made = await env.DB.prepare('INSERT OR IGNORE INTO accounts (id, email, created_at) VALUES (?, ?, ?)').bind(id, email, new Date().toISOString()).run();
  const row = await env.DB.prepare('SELECT * FROM accounts WHERE email = ?').bind(email).first();
  return made.meta.changes && !member && !owner ? {...row, fresh: true} : row;
}

async function startSession(env, accountId, request) {
  const token = randomToken();
  const device = (request.headers.get('user-agent') || '').slice(0, 160);
  await env.DB.prepare('INSERT INTO sessions (token_hash, account_id, created_at, expires_at, device) VALUES (?, ?, ?, ?, ?)')
    .bind(await sha(token), accountId, Date.now(), Date.now() + SESSION_DAYS * 86400000, device).run();
  await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(Date.now()).run().catch(() => {});
  return sessionCookie(token, SESSION_DAYS * 86400);
}

async function limit(env, key, max) {
  const window = Math.floor(Date.now() / 600000); // 10-minute windows
  const row = await env.DB.prepare('INSERT INTO rate_limits (key,window,count) VALUES (?,?,1) ON CONFLICT(key) DO UPDATE SET count = CASE WHEN window = excluded.window THEN count + 1 ELSE 1 END, window = excluded.window RETURNING count')
    .bind('auth:' + key, window).first();
  if (row.count > max) throw new HttpError(429, 'Too many attempts. Wait 10 minutes and try again.');
}

function codeEmail(code, origin = 'https://stockroom.bookednpaid.com') {
  const text = 'Welcome to Booked & Paid Stockroom!\n\nYour code: ' + code + '\n\nIt works for ' + CODE_MINUTES + ' minutes. If you didn’t ask for it, ignore this email.';
  const html = '<!doctype html><html><body style="margin:0;background:#131316;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#f4f4f5">' +
    '<table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 16px"><tr><td align="center"><table width="100%" style="max-width:440px;background:#1b1b1f;border:1px solid #2c2c32;border-radius:16px;padding:32px">' +
    '<tr><td align="center"><img src="' + origin + '/pip-wave.gif" width="124" height="104" alt="Pip waving hello" style="display:block;border:0;width:124px;height:104px"></td></tr>' +
    '<tr><td align="center" style="padding:14px 0 4px;font-size:22px;font-weight:600;line-height:1.3">Welcome to Booked &amp; Paid Stockroom!</td></tr>' +
    '<tr><td align="center" style="padding:14px 0 6px;font-size:14px;color:#b9b9c2">Your code:</td></tr>' +
    '<tr><td align="center" style="padding:0 0 20px"><div style="font-size:38px;letter-spacing:10px;font-weight:700;font-family:Menlo,Consolas,monospace">' + code + '</div></td></tr>' +
    '<tr><td align="center" style="font-size:13px;color:#8d8d96;line-height:1.5">It works for ' + CODE_MINUTES + ' minutes.<br>If you didn’t ask for this, you can ignore this email.</td></tr>' +
    '</table></td></tr></table></body></html>';
  return {text, html};
}


// ---------- Passwords ----------
// PBKDF2-SHA256 with a random salt and a server-side pepper. 20,000 rounds keeps a sign-in inside the Workers Free
// CPU limit (about 5 ms); the format carries the round count so it can be raised later and old hashes upgraded.
const PW_ROUNDS = 20000, PW_MIN = 8, PW_MAX = 200;
async function passwordTable(env) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS passwords (account_id TEXT PRIMARY KEY, hash TEXT NOT NULL, updated_at TEXT NOT NULL)').run();
}
export function passwordProblem(password, email = '') {
  if (typeof password !== 'string' || password.length < PW_MIN) return 'Use at least ' + PW_MIN + ' characters.';
  if (password.length > PW_MAX) return 'That’s too long. Use ' + PW_MAX + ' characters or fewer.';
  if (/^(.)\1+$/.test(password) || /^(password|12345678|123456789|qwertyui|stockroom)/i.test(password)) return 'That one’s too easy to guess. Try a short phrase.';
  if (email && password.toLowerCase() === email.toLowerCase()) return 'Don’t use your email as your password.';
  return '';
}
async function derive(env, password, salt, rounds) {
  const pepperKey = await crypto.subtle.importKey('raw', enc.encode(env.STOCKROOM_SERVICE_KEY || env.RESEND_API_KEY || 'stockroom'), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  const peppered = await crypto.subtle.sign('HMAC', pepperKey, enc.encode('password:' + password));
  const key = await crypto.subtle.importKey('raw', peppered, 'PBKDF2', false, ['deriveBits']);
  return b64url(new Uint8Array(await crypto.subtle.deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds}, key, 256)));
}
export async function hashPassword(env, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return 'pbkdf2-sha256$' + PW_ROUNDS + '$' + b64url(salt) + '$' + await derive(env, password, salt, PW_ROUNDS);
}
export async function checkPassword(env, password, stored) {
  const [kind, rounds, salt, hash] = String(stored || '').split('$');
  if (kind !== 'pbkdf2-sha256' || !(Number(rounds) >= 1000 && Number(rounds) <= 100000) || !salt || !hash) return false;
  const got = await derive(env, password, fromB64url(salt), Number(rounds));
  let diff = got.length ^ hash.length;
  for (let i = 0; i < Math.min(got.length, hash.length); i++) diff |= got.charCodeAt(i) ^ hash.charCodeAt(i);
  return diff === 0;
}
async function hasPassword(env, accountId) {
  await passwordTable(env);
  return Boolean(await env.DB.prepare('SELECT 1 FROM passwords WHERE account_id = ?').bind(accountId).first());
}

const rpFor = url => ({rpID: url.hostname, origin: url.origin});

export async function authRoute(request, url, env) {
  if (request.method !== 'POST') throw new HttpError(405, 'Method not allowed.');
  const ip = request.headers.get('cf-connecting-ip') || 'local';

  if (url.pathname === '/auth/code') {
    const {email: raw, turnstile} = await readBody(request, 4000) || {};
    const email = normaliseEmail(raw);
    if (!validEmail(email)) throw new HttpError(400, 'Enter a valid email address.');
    // Bot check (Cloudflare Turnstile), on when TURNSTILE_SECRET is set.
    if (env.TURNSTILE_SECRET) {
      const form = new FormData(); form.append('secret', env.TURNSTILE_SECRET); form.append('response', String(turnstile || '').slice(0, 2048)); if (ip) form.append('remoteip', ip);
      const check = await (env.TURNSTILE_FETCH || fetch)('https://challenges.cloudflare.com/turnstile/v0/siteverify', {method: 'POST', body: form, signal: AbortSignal.timeout(8000)}).then(r => r.json()).catch(() => null);
      if (!check?.success) throw new HttpError(403, 'Just checking you’re human. Tick the box, then try again.');
    }
    await limit(env, 'ip:' + ip, 20); await limit(env, 'code:' + email, 5);
    // Invite-only mode: only people who already have an account or were invited get a code.
    if (email !== ADMIN_EMAIL && (await appSettings(env)).signups_open === '0') {
      const known = await env.DB.prepare('SELECT 1 FROM accounts WHERE email = ? UNION SELECT 1 FROM members WHERE email = ?').bind(email, email).first();
      if (!known) throw new HttpError(403, 'Stockroom is invite-only right now. Ask for an invite at info@bookednpaid.com.');
    }
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
    await env.DB.prepare('INSERT INTO login_codes (email, code_hash, expires_at, attempts) VALUES (?, ?, ?, 0) ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0')
      .bind(email, await sha(email + ':' + code), Date.now() + CODE_MINUTES * 60000).run();
    if (env.RESEND_API_KEY) {
      const {text, html} = codeEmail(code, env.APP_ORIGIN || 'https://stockroom.bookednpaid.com');
      const send = from => (env.RESEND_FETCH || fetch)('https://api.resend.com/emails', {
        method: 'POST', signal: AbortSignal.timeout(10000),
        headers: {authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json'},
        body: JSON.stringify({from: 'Booked & Paid Stockroom <' + from + '>', to: [email], subject: code + ' is your Stockroom code', text, html}),
      }).catch(() => null);
      let response = await send(env.AUTH_EMAIL_FROM || 'login@bookednpaid.com');
      // Sign-in must never break over a sender setting: if Resend refuses the configured address, use the main one.
      if (response?.status === 403 && env.AUTH_EMAIL_FROM && env.AUTH_EMAIL_FROM !== 'login@bookednpaid.com') response = await send('login@bookednpaid.com');
      if (!response?.ok) {
        console.log(JSON.stringify({auth: 'email_failed', status: response?.status || 0, message: (await response?.text().catch(() => '') || '').slice(0, 200)}));
        throw new HttpError(502, 'We couldn’t send the email just now. Try again in a minute.');
      }
      return json({sent: true});
    }
    if (env.AUTH_DEV_CODES === 'show') return json({sent: true, devCode: code}); // local development only
    throw new HttpError(503, 'Email sign-in isn’t switched on yet.');
  }

  if (url.pathname === '/auth/verify') {
    const {email: raw, code} = await readBody(request, 2000) || {};
    const email = normaliseEmail(raw);
    await limit(env, 'ip:' + ip, 30);
    const row = await env.DB.prepare('SELECT * FROM login_codes WHERE email = ?').bind(email).first();
    if (!row || row.expires_at < Date.now() || row.attempts >= MAX_ATTEMPTS) throw new HttpError(400, 'That code has expired. Ask for a new one.');
    if (typeof code !== 'string' || row.code_hash !== await sha(email + ':' + code.replace(/\s/g, ''))) {
      await env.DB.prepare('UPDATE login_codes SET attempts = attempts + 1 WHERE email = ?').bind(email).run();
      throw new HttpError(400, row.attempts + 1 >= MAX_ATTEMPTS ? 'Too many wrong codes. Ask for a new one.' : 'That code isn’t right. Check the email and try again.');
    }
    await env.DB.prepare('DELETE FROM login_codes WHERE email = ?').bind(email).run();
    const account = await accountFor(env, email);
    // Came through a friend's invite link: an extra month of Pro for the new account.
    if (account.fresh) await attachReferral(env, account.id, readRefCookie(request)).catch(() => {});
    const passkeys = await env.DB.prepare('SELECT COUNT(*) AS n FROM passkeys WHERE account_id = ?').bind(account.id).first();
    return json({ok: true, hasPasskey: passkeys.n > 0, hasPassword: await hasPassword(env, account.id)}, 200, {'set-cookie': await startSession(env, account.id, request)});
  }

  if (url.pathname === '/auth/password') {
    const {email: raw, password} = await readBody(request, 4000) || {};
    const email = normaliseEmail(raw);
    if (!validEmail(email) || typeof password !== 'string' || !password || password.length > PW_MAX) throw new HttpError(400, 'Enter your email and password.');
    await limit(env, 'ip:' + ip, 30); await limit(env, 'pw:' + email, 8);
    await passwordTable(env);
    const row = await env.DB.prepare('SELECT a.id, p.hash FROM accounts a JOIN passwords p ON p.account_id = a.id WHERE a.email = ?').bind(email).first();
    // Same work and the same answer whether or not the email has a password, so neither can be guessed from outside.
    const ok = await checkPassword(env, password, row?.hash || 'pbkdf2-sha256$' + PW_ROUNDS + '$AAAAAAAAAAAAAAAAAAAAAA$x');
    if (!row || !ok) throw new HttpError(400, 'That email and password don’t match. No password yet? Use an email code, then add one in Settings.');
    return json({ok: true}, 200, {'set-cookie': await startSession(env, row.id, request)});
  }

  if (url.pathname === '/auth/logout') {
    const token = readCookie(request);
    if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha(token)).run();
    return json({ok: true}, 200, {'set-cookie': sessionCookie('', 0)});
  }

  const {rpID, origin} = rpFor(url);

  if (url.pathname === '/auth/passkey/login/options') {
    await limit(env, 'ip:' + ip, 30);
    const options = await generateAuthenticationOptions({rpID, userVerification: 'preferred'});
    const id = randomToken();
    await env.DB.prepare('INSERT INTO auth_challenges (id, challenge, account_id, expires_at) VALUES (?, ?, NULL, ?)').bind(id, options.challenge, Date.now() + 300000).run();
    return json({options, challengeId: id});
  }

  if (url.pathname === '/auth/passkey/login/verify') {
    const {challengeId, response} = await readBody(request, 20000) || {};
    const challenge = await env.DB.prepare('SELECT * FROM auth_challenges WHERE id = ? AND expires_at > ?').bind(String(challengeId || ''), Date.now()).first();
    if (!challenge) throw new HttpError(400, 'That took too long. Try again.');
    await env.DB.prepare('DELETE FROM auth_challenges WHERE id = ?').bind(challenge.id).run();
    const key = await env.DB.prepare('SELECT * FROM passkeys WHERE id = ?').bind(String(response?.id || '')).first();
    if (!key) throw new HttpError(400, 'This passkey isn’t linked to a Stockroom account. Sign in with an email code instead.');
    let result;
    try {
      result = await verifyAuthenticationResponse({response, expectedChallenge: challenge.challenge, expectedOrigin: origin, expectedRPID: rpID,
        credential: {id: key.id, publicKey: fromB64url(key.public_key), counter: key.counter, transports: key.transports ? JSON.parse(key.transports) : undefined}, requireUserVerification: false});
    } catch { throw new HttpError(400, 'Passkey sign-in failed. Try again or use an email code.'); }
    if (!result.verified) throw new HttpError(400, 'Passkey sign-in failed. Try again or use an email code.');
    await env.DB.prepare('UPDATE passkeys SET counter = ? WHERE id = ?').bind(result.authenticationInfo.newCounter, key.id).run();
    return json({ok: true}, 200, {'set-cookie': await startSession(env, key.account_id, request)});
  }

  // Everything below needs a signed-in user.
  const user = await sessionIdentity(request, env);
  if (!user) throw new HttpError(401, 'Sign in first.');

  // Add, change or remove a password. Changing or removing one needs the current password, or a sign-in in the
  // last 15 minutes (so "forgot it" is: sign in with an email code, then set a new one). Other devices are signed out.
  if (url.pathname === '/auth/password/set' || url.pathname === '/auth/password/remove') {
    const {password, current} = await readBody(request, 4000) || {};
    await limit(env, 'pwset:' + user.id, 10);
    await passwordTable(env);
    const existing = await env.DB.prepare('SELECT hash FROM passwords WHERE account_id = ?').bind(user.id).first();
    const token = readCookie(request), tokenHash = token ? await sha(token) : '';
    const session = await env.DB.prepare('SELECT created_at FROM sessions WHERE token_hash = ?').bind(tokenHash).first();
    const fresh = session && Date.now() - Number(session.created_at) < 15 * 60000;
    if (existing && !fresh && !(typeof current === 'string' && current && await checkPassword(env, current, existing.hash)))
      throw new HttpError(400, current ? 'Your current password isn’t right.' : 'Enter your current password. Forgot it? Sign out, sign in with an email code, then set a new one.');
    if (url.pathname === '/auth/password/remove') {
      await env.DB.prepare('DELETE FROM passwords WHERE account_id = ?').bind(user.id).run();
      return json({ok: true, hasPassword: false});
    }
    const problem = passwordProblem(password, user.email);
    if (problem) throw new HttpError(400, problem);
    await env.DB.prepare('INSERT INTO passwords (account_id, hash, updated_at) VALUES (?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET hash = excluded.hash, updated_at = excluded.updated_at')
      .bind(user.id, await hashPassword(env, password), new Date().toISOString()).run();
    if (existing) await env.DB.prepare('DELETE FROM sessions WHERE account_id = ? AND token_hash != ?').bind(user.id, tokenHash).run();
    return json({ok: true, hasPassword: true});
  }

  if (url.pathname === '/auth/passkey/register/options') {
    const existing = await env.DB.prepare('SELECT id, transports FROM passkeys WHERE account_id = ?').bind(user.id).all();
    const options = await generateRegistrationOptions({rpName: 'Stockroom', rpID, userName: user.email, userDisplayName: user.email, userID: enc.encode(user.id),
      attestationType: 'none', excludeCredentials: existing.results.map(k => ({id: k.id, transports: k.transports ? JSON.parse(k.transports) : undefined})),
      authenticatorSelection: {residentKey: 'required', userVerification: 'preferred'}});
    const id = randomToken();
    await env.DB.prepare('INSERT INTO auth_challenges (id, challenge, account_id, expires_at) VALUES (?, ?, ?, ?)').bind(id, options.challenge, user.id, Date.now() + 300000).run();
    return json({options, challengeId: id});
  }

  if (url.pathname === '/auth/passkey/register/verify') {
    const {challengeId, response, name} = await readBody(request, 20000) || {};
    const challenge = await env.DB.prepare('SELECT * FROM auth_challenges WHERE id = ? AND account_id = ? AND expires_at > ?').bind(String(challengeId || ''), user.id, Date.now()).first();
    if (!challenge) throw new HttpError(400, 'That took too long. Try again.');
    await env.DB.prepare('DELETE FROM auth_challenges WHERE id = ?').bind(challenge.id).run();
    let result;
    try { result = await verifyRegistrationResponse({response, expectedChallenge: challenge.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: false}); }
    catch { throw new HttpError(400, 'Couldn’t save that passkey. Try again.'); }
    if (!result.verified || !result.registrationInfo) throw new HttpError(400, 'Couldn’t save that passkey. Try again.');
    const {credential} = result.registrationInfo;
    await env.DB.prepare('INSERT OR REPLACE INTO passkeys (id, account_id, public_key, counter, transports, name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(credential.id, user.id, b64url(credential.publicKey), credential.counter, JSON.stringify(credential.transports || response?.response?.transports || []),
        String(name || 'Passkey').slice(0, 60), new Date().toISOString()).run();
    return json({ok: true});
  }

  if (url.pathname === '/auth/passkeys') {
    const {remove} = await readBody(request, 2000) || {};
    if (remove) await env.DB.prepare('DELETE FROM passkeys WHERE id = ? AND account_id = ?').bind(String(remove), user.id).run();
    const rows = await env.DB.prepare('SELECT id, name, created_at FROM passkeys WHERE account_id = ? ORDER BY created_at').bind(user.id).all();
    return json({passkeys: rows.results, hasPassword: await hasPassword(env, user.id)});
  }

  throw new HttpError(404, 'Not found.');
}
