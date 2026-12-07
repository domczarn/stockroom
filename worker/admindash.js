// Admin dashboard data: money, growth, Pip costs, operations, broadcast email and extra member actions.
// Everything here is read from D1 in a handful of queries so the dashboard loads in one request.
import {HttpError, readBody} from './security.js';
import {unsubscribeLink} from './weekly.js';
import {MARKETING_FROM} from './mail.js';

const DAY = 864e5;
const isoDay = t => new Date(t).toISOString().slice(0, 10);
const safe = async (promise, fallback) => { try { return await promise; } catch { return fallback; } };
const all = (env, sql, ...args) => safe(env.DB.prepare(sql).bind(...args).all().then(r => r.results || []), []);
const first = (env, sql, ...args) => safe(env.DB.prepare(sql).bind(...args).first(), null);

// $ per million tokens; Admin → Settings can change them. Converted at a fixed rate for a £ estimate.
const USD_TO_GBP = 0.79;
export function aiCost(rows, priceIn = 1, priceOut = 5) {
  const usd = rows.reduce((s, r) => s + (r.tokens_in || 0) / 1e6 * priceIn + (r.tokens_out || 0) / 1e6 * priceOut, 0);
  return Math.round(usd * USD_TO_GBP * 100) / 100;
}

// Money: what people pay, who's on trial, who's leaving. `members` are shaped rows from admin.js.
export function money(members, now = Date.now()) {
  const paying = members.filter(m => m.paid);
  const yearly = paying.filter(m => m.planUntil && Date.parse(m.planUntil) - now > 60 * DAY);
  const mrr = paying.length * 7 - yearly.length * 2;   // £7 a month, or £60 a year (£5 a month)
  const trials = members.filter(m => m.trialUntil && !m.paid);
  const ending = trials.filter(m => Date.parse(m.trialUntil) - now < 7 * DAY).sort((a, b) => Date.parse(a.trialUntil) - Date.parse(b.trialUntil));
  const trialEnded = members.filter(m => !m.trialUntil && m.joined && !m.comped);
  const converted = trialEnded.filter(m => m.paid || m.stripeCustomer).length;
  const churned = members.filter(m => m.stripeCustomer && !m.paid && m.plan !== 'pro');
  return {mrr, arr: mrr * 12, paying: paying.length, monthly: paying.length - yearly.length, yearly: yearly.length,
    arpu: paying.length ? Math.round(mrr / paying.length * 100) / 100 : 0,
    trials: trials.length, endingSoon: ending.slice(0, 20).map(m => ({email: m.email, userId: m.userId, until: m.trialUntil, items: m.items})),
    conversion: trialEnded.length ? Math.round(converted / trialEnded.length * 1000) / 10 : null, converted, trialEnded: trialEnded.length,
    churned: churned.length, churnedList: churned.slice(0, 20).map(m => ({email: m.email, userId: m.userId, lastActive: m.lastActive}))};
}

export function series(rows, days, now = Date.now(), key = 'day', value = 'n') {
  const map = new Map(rows.map(r => [r[key], Number(r[value]) || 0]));
  return Array.from({length: days}, (_, i) => { const d = isoDay(now - (days - 1 - i) * DAY); return {date: d, value: map.get(d) || 0}; });
}

export async function dashboard(env, members, settings, days = 30) {
  const now = Date.now(), since = isoDay(now - (days - 1) * DAY);
  const joinedRows = members.reduce((m, r) => { const d = (r.joined || '').slice(0, 10); if (d >= since) m[d] = (m[d] || 0) + 1; return m; }, {});
  const signups = series(Object.entries(joinedRows).map(([day, n]) => ({day, n})), days, now);
  const usage = await all(env, 'SELECT day, feature, SUM(count) AS n FROM usage_daily WHERE day >= ? GROUP BY day, feature', since);
  const sumBy = prefix => usage.filter(u => u.feature.startsWith(prefix)).reduce((m, u) => { const k = u.feature.slice(prefix.length); m[k] = (m[k] || 0) + u.n; return m; }, {});
  const perDay = prefix => series(Object.entries(usage.filter(u => u.feature.startsWith(prefix)).reduce((m, u) => { m[u.day] = (m[u.day] || 0) + u.n; return m; }, {})).map(([day, n]) => ({day, n})), days, now);

  // Pip and costs
  const ai = await all(env, 'SELECT day, feature, model, calls, tokens_in, tokens_out FROM ai_usage WHERE day >= ?', since);
  const priceIn = Number(settings.ai_price_in) || 1, priceOut = Number(settings.ai_price_out) || 5;
  const byFeature = Object.values(ai.reduce((m, r) => { const f = m[r.feature] ||= {feature: r.feature, calls: 0, tokens_in: 0, tokens_out: 0}; f.calls += r.calls; f.tokens_in += r.tokens_in; f.tokens_out += r.tokens_out; return m; }, {}))
    .map(f => ({...f, cost: aiCost([f], priceIn, priceOut)})).sort((a, b) => b.cost - a.cost);
  const aiDays = series(Object.entries(ai.reduce((m, r) => { m[r.day] = (m[r.day] || 0) + aiCost([r], priceIn, priceOut); return m; }, {})).map(([day, n]) => ({day, n: Math.round(n * 100) / 100})), days, now);
  const people = await all(env, `SELECT p.account_id, SUM(p.calls) AS calls, SUM(p.tokens) AS tokens, COALESCE(m.email, a.email, p.account_id) AS email
    FROM ai_usage_people p LEFT JOIN members m ON m.user_id = p.account_id LEFT JOIN accounts a ON a.id = p.account_id WHERE p.day >= ? GROUP BY p.account_id ORDER BY calls DESC LIMIT 15`, since);

  // Growth: referrals and the running promo
  const refs = await all(env, `SELECT r.referrer_id, COUNT(*) AS joined, SUM(CASE WHEN r.paid_at IS NOT NULL THEN 1 ELSE 0 END) AS paid, COALESCE(m.email, a.email, r.referrer_id) AS email
    FROM referrals r LEFT JOIN members m ON m.user_id = r.referrer_id LEFT JOIN accounts a ON a.id = r.referrer_id GROUP BY r.referrer_id ORDER BY joined DESC LIMIT 15`);

  // Operations
  const errorDays = await all(env, 'SELECT substr(at, 1, 10) AS day, COUNT(*) AS n FROM error_events WHERE at >= ? GROUP BY day', since);
  const errorPaths = await all(env, 'SELECT path, status, COUNT(*) AS n, MAX(at) AS last FROM error_events WHERE at >= ? GROUP BY path, status ORDER BY n DESC LIMIT 12', isoDay(now - 6 * DAY));
  const count = async table => (await first(env, 'SELECT COUNT(*) AS n FROM ' + table))?.n ?? null;
  const tables = {};
  for (const t of ['members', 'accounts', 'sessions', 'workspaces', 'passkeys', 'passwords', 'push_devices', 'gmail_connections', 'email_updates_done', 'audit_events', 'error_events', 'referrals', 'win_posts'])
    tables[t] = await count(t);
  const biggest = await all(env, `SELECT w.owner_id, LENGTH(w.payload) AS bytes, COALESCE(m.email, a.email, w.owner_id) AS email FROM workspaces w
    LEFT JOIN members m ON m.user_id = w.owner_id LEFT JOIN accounts a ON a.id = w.owner_id ORDER BY bytes DESC LIMIT 8`);
  const broadcasts = await all(env, 'SELECT id, at, segment, subject, sent FROM broadcasts ORDER BY at DESC LIMIT 10');

  return {
    days, money: money(members, now),
    growth: {signups, total: members.length, new7: members.filter(m => m.joined && now - Date.parse(m.joined) < 7 * DAY).length,
      active7: members.filter(m => m.lastActive && now - Date.parse(m.lastActive) < 7 * DAY).length,
      active30: members.filter(m => m.lastActive && now - Date.parse(m.lastActive) < 30 * DAY).length,
      referrals: {joined: refs.reduce((s, r) => s + r.joined, 0), paid: refs.reduce((s, r) => s + (r.paid || 0), 0), top: refs}},
    usage: {tabs: sumBy('tab:'), actions: sumBy('use:'), perDay: perDay('tab:')},
    ai: {byFeature, perDay: aiDays, total: Math.round(byFeature.reduce((s, f) => s + f.cost, 0) * 100) / 100,
      calls: byFeature.reduce((s, f) => s + f.calls, 0), people, priceIn, priceOut, off: settings.pip_off === '1'},
    ops: {errors: series(errorDays, days, now), errorPaths, tables, biggest,
      mail: {in: sumBy('mail:in:'), updates: sumBy('mail:update:'), perDay: perDay('mail:in:'), vintedSeen: sumBy('mail:vinted-')}, broadcasts},
  };
}

// ---------- Broadcast email ----------
export const SEGMENTS = {
  all: ['Everyone', () => true],
  free: ['Free (not paying, not on trial)', m => m.plan !== 'pro' && !m.trialUntil],
  trial: ['On a trial', m => Boolean(m.trialUntil) && !m.paid],
  pro: ['Paying for Pro', m => m.paid],
  inactive: ['Not seen for 14 days', m => !m.lastActive || Date.now() - Date.parse(m.lastActive) > 14 * DAY],
  empty: ['Never added stock', m => !m.items],
  noemail: ['Haven’t set up email updates', m => !m.emails && !m.gmail],
};
export function segmentMembers(members, segment, optedOut = new Set()) {
  const pick = SEGMENTS[segment]?.[1];
  if (!pick) throw new HttpError(400, 'Pick who to send it to.');
  return members.filter(m => m.userId && m.email && m.status !== 'suspended' && !optedOut.has(m.userId) && pick(m));
}
const escHtml = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]);
export function broadcastHtml(subject, body, unsub, origin) {
  const paras = String(body).split(/\n{2,}/).map(p => '<p style="margin:0 0 14px;line-height:1.55">' + escHtml(p).replace(/\n/g, '<br>') + '</p>').join('');
  return '<div style="font-family:-apple-system,Segoe UI,sans-serif;max-width:520px;margin:auto;padding:28px 22px;color:#18181b;font-size:15px">' +
    '<p style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#71717a;margin:0 0 18px">Booked &amp; Paid Stockroom</p>' +
    '<h1 style="font-size:21px;line-height:1.25;margin:0 0 16px">' + escHtml(subject) + '</h1>' + paras +
    '<p style="margin:22px 0"><a href="' + origin + '/" style="display:inline-block;background:#18181b;color:#fff;text-decoration:none;padding:12px 20px;border-radius:999px;font-weight:600">Open Stockroom</a></p>' +
    '<p style="font-size:12px;color:#a1a1aa;margin-top:28px">You’re getting this because you have a Stockroom account. <a href="' + unsub + '" style="color:#a1a1aa">Unsubscribe</a></p></div>';
}
export async function broadcastRoute(request, env, user, members, origin, audit) {
  const body = await readBody(request, 40000) || {};
  const optedOut = new Set((await all(env, 'SELECT owner_id FROM email_prefs WHERE weekly = 0')).map(r => r.owner_id));
  const list = segmentMembers(members, String(body.segment || ''), optedOut);
  if (body.preview) return {count: list.length, sample: list.slice(0, 5).map(m => m.email), segments: Object.fromEntries(Object.entries(SEGMENTS).map(([k, [label]]) => [k, label]))};
  const subject = String(body.subject || '').replace(/\s+/g, ' ').trim().slice(0, 120), text = String(body.body || '').trim().slice(0, 8000);
  if (subject.length < 3 || text.length < 10) throw new HttpError(400, 'Write a subject and a message.');
  if (!env.RESEND_API_KEY) throw new HttpError(503, 'Email sending isn’t set up.');
  const from = 'Dom at Stockroom <' + (env.MARKETING_EMAIL_FROM || MARKETING_FROM) + '>';
  const mail = async (to, unsub) => ({from, reply_to: 'info@bookednpaid.com', to: [to], subject, text: text + '\n\nOpen Stockroom: ' + origin + '/\nUnsubscribe: ' + unsub,
    html: broadcastHtml(subject, text, unsub, origin), headers: {'List-Unsubscribe': '<' + unsub + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'}});
  const post = payload => (env.RESEND_FETCH || fetch)('https://api.resend.com/emails/batch', {method: 'POST', signal: AbortSignal.timeout(20000),
    headers: {authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json'}, body: JSON.stringify(payload)}).catch(() => null);
  if (body.test) {
    const r = await post([await mail(user.email, origin + '/email/unsubscribe')]);
    if (!r?.ok) throw new HttpError(502, 'The test email didn’t send. Check Resend.');
    return {test: true, to: user.email};
  }
  if (String(body.confirm || '') !== 'SEND') throw new HttpError(400, 'Type SEND to confirm.');
  if (list.length > 2000) throw new HttpError(400, 'That’s more than 2,000 people. Split it into smaller segments.');
  let sent = 0;
  for (let i = 0; i < list.length; i += 100) {   // Resend takes up to 100 emails a request
    const batch = await Promise.all(list.slice(i, i + 100).map(async m => mail(m.email, await unsubscribeLink(env, m.userId, origin))));
    const r = await post(batch);
    if (r?.ok) sent += batch.length;
  }
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS broadcasts (id TEXT PRIMARY KEY, at TEXT NOT NULL, segment TEXT NOT NULL, subject TEXT NOT NULL, sent INTEGER NOT NULL)').run();
  await env.DB.prepare('INSERT INTO broadcasts (id, at, segment, subject, sent) VALUES (?, ?, ?, ?, ?)').bind(crypto.randomUUID(), new Date().toISOString(), body.segment, subject, sent).run();
  await audit(env, user, 'app', 'admin_broadcast_' + body.segment + '_' + sent);
  return {sent, of: list.length};
}
