// Promotions and referrals.
// Promo: one sale at a time, set in Admin → Settings (title, text, code, % off, end date). It shows as a banner in the
// app for anyone not paying, on the landing page, and is applied at checkout by itself.
// Referrals: give a month, get a month. A friend who joins through your link gets an extra month of Pro free; when
// they subscribe, you get a month of Pro (credited on your Stripe bill if you already pay).
import {HttpError, readBody} from './security.js';

export const REFERRAL_DAYS = 30;
const CODE = /^[a-z0-9]{6,12}$/;
const day = 864e5;

async function tables(env) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS referral_codes (code TEXT PRIMARY KEY, account_id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS referrals (referred_id TEXT PRIMARY KEY, referrer_id TEXT NOT NULL, created_at TEXT NOT NULL, paid_at TEXT, rewarded TEXT)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS pro_bonus (account_id TEXT PRIMARY KEY, until TEXT NOT NULL)').run();
}

// ---------- Promotions ----------
export function promoFrom(settings, now = Date.now()) {
  const s = settings || {};
  const ends = Date.parse(s.promo_ends || '');
  if (s.promo_on !== '1' || !s.promo_title || !(ends > now)) return null;
  const percent = Number(s.promo_percent) || 0;
  return {title: String(s.promo_title).slice(0, 80), text: String(s.promo_text || '').slice(0, 200), code: String(s.promo_code || '').slice(0, 30),
    percent: percent > 0 && percent <= 100 ? percent : 0, months: Number(s.promo_months) || 0, ends: new Date(ends).toISOString(), auto: Boolean(s.promo_stripe)};
}
export const PROMO_KEYS = ['promo_on', 'promo_title', 'promo_text', 'promo_code', 'promo_percent', 'promo_months', 'promo_ends', 'promo_stripe'];
export function cleanPromoSettings(body) {
  const next = {};
  if ('promo_on' in body) next.promo_on = body.promo_on ? '1' : '0';
  if ('promo_title' in body) next.promo_title = String(body.promo_title || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if ('promo_text' in body) next.promo_text = String(body.promo_text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if ('promo_code' in body) next.promo_code = String(body.promo_code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 30);
  if ('promo_percent' in body) { const n = Number(body.promo_percent); if (!(Number.isInteger(n) && n >= 0 && n <= 100)) throw new HttpError(400, 'Discount must be 0 to 100 per cent.'); next.promo_percent = String(n); }
  if ('promo_months' in body) { const n = Number(body.promo_months); if (!(Number.isInteger(n) && n >= 0 && n <= 12)) throw new HttpError(400, 'Months must be 0 to 12 (0 = first payment only).'); next.promo_months = String(n); }
  if ('promo_ends' in body) { const t = Date.parse(body.promo_ends || ''); if (body.promo_ends && !Number.isFinite(t)) throw new HttpError(400, 'Pick an end date.'); next.promo_ends = body.promo_ends ? new Date(t).toISOString() : ''; }
  return next;
}
// Creates the coupon and promotion code in Stripe so checkout can apply it by itself.
export async function createStripePromo(env, stripe, settings) {
  const p = settings;
  if (!p.promo_code || !(Number(p.promo_percent) > 0)) throw new HttpError(400, 'Set a code and a discount first.');
  const months = Number(p.promo_months) || 0;
  const coupon = await stripe(env, 'POST', '/coupons', {percent_off: Number(p.promo_percent), duration: months ? 'repeating' : 'once', ...(months ? {duration_in_months: months} : {}),
    name: (p.promo_title || p.promo_code).slice(0, 40)});
  const ends = Math.floor(Date.parse(p.promo_ends || '') / 1000);
  const code = await stripe(env, 'POST', '/promotion_codes', {coupon: coupon.id, code: p.promo_code, ...(ends > Date.now() / 1000 ? {expires_at: ends} : {})});
  return code.id;
}
// Landing page strip (no account needed).
export function promoStrip(promo) {
  if (!promo) return '';
  const e = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]);
  const ends = new Date(promo.ends).toLocaleDateString('en-GB', {day: 'numeric', month: 'long', timeZone: 'Europe/London'});
  return '<div class="promo-strip" role="note"><b>' + e(promo.title) + '</b><span>' + e(promo.text || '') + (promo.code ? ' Code <code>' + e(promo.code) + '</code>' : '') + ' · ends ' + e(ends) + '</span><a href="/login">Claim it</a></div>';
}

// ---------- Referrals ----------
export function readRefCookie(request) {
  const m = (request.headers.get('cookie') || '').match(/(?:^|;\s*)sr_ref=([a-z0-9]{6,12})/);
  return m ? m[1] : '';
}
export function refCookie(url) {
  const ref = String(url.searchParams.get('ref') || '').toLowerCase();
  return CODE.test(ref) ? 'sr_ref=' + ref + '; Path=/; Max-Age=' + 30 * 86400 + '; HttpOnly; Secure; SameSite=Lax' : '';
}
async function codeFor(env, accountId) {
  await tables(env);
  const have = await env.DB.prepare('SELECT code FROM referral_codes WHERE account_id = ?').bind(accountId).first();
  if (have) return have.code;
  for (let i = 0; i < 5; i++) {
    const code = [...crypto.getRandomValues(new Uint8Array(8))].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
    const r = await env.DB.prepare('INSERT OR IGNORE INTO referral_codes (code, account_id, created_at) VALUES (?, ?, ?)').bind(code, accountId, new Date().toISOString()).run();
    if (r.meta.changes) return code;
    const again = await env.DB.prepare('SELECT code FROM referral_codes WHERE account_id = ?').bind(accountId).first();
    if (again) return again.code;
  }
  throw new HttpError(500, 'Couldn’t make your invite link. Try again.');
}
// A brand-new account that arrived through someone's link.
export async function attachReferral(env, newAccountId, code) {
  if (!CODE.test(code || '')) return false;
  await tables(env);
  const owner = await env.DB.prepare('SELECT account_id FROM referral_codes WHERE code = ?').bind(code).first();
  if (!owner || owner.account_id === newAccountId) return false;
  const r = await env.DB.prepare('INSERT OR IGNORE INTO referrals (referred_id, referrer_id, created_at) VALUES (?, ?, ?)').bind(newAccountId, owner.account_id, new Date().toISOString()).run();
  return Boolean(r.meta.changes);
}
export async function referredBonusDays(env, accountId) {
  try { await tables(env); return (await env.DB.prepare('SELECT 1 FROM referrals WHERE referred_id = ?').bind(accountId).first()) ? REFERRAL_DAYS : 0; } catch { return 0; }
}
export async function proBonusUntil(env, accountId) {
  try { await tables(env); const r = await env.DB.prepare('SELECT until FROM pro_bonus WHERE account_id = ?').bind(accountId).first(); const t = Date.parse(r?.until || ''); return t > Date.now() ? t : 0; } catch { return 0; }
}
// The friend just subscribed: thank whoever invited them, once.
export async function rewardReferrer(env, stripe, friendId) {
  await tables(env);
  const ref = await env.DB.prepare('SELECT * FROM referrals WHERE referred_id = ? AND rewarded IS NULL').bind(friendId).first();
  if (!ref) return null;
  const claim = await env.DB.prepare("UPDATE referrals SET paid_at = ?, rewarded = 'pending' WHERE referred_id = ? AND rewarded IS NULL").bind(new Date().toISOString(), friendId).run();
  if (!claim.meta.changes) return null;
  const referrer = await env.DB.prepare('SELECT * FROM accounts WHERE id = ?').bind(ref.referrer_id).first();
  let how = 'bonus';
  // Already paying: a month off their next Stripe bill. Otherwise: a month of Pro straight away.
  if (referrer?.plan === 'pro' && referrer.stripe_customer && referrer.stripe_subscription && env.STRIPE_SECRET_KEY) {
    try { await stripe(env, 'POST', '/customers/' + encodeURIComponent(referrer.stripe_customer) + '/balance_transactions', {amount: -700, currency: 'gbp', description: 'Stockroom referral: a month of Pro'}); how = 'credit'; } catch { how = 'bonus'; }
  }
  if (how === 'bonus') {
    const now = Date.now(), current = await proBonusUntil(env, ref.referrer_id);
    const until = new Date(Math.max(current, now) + REFERRAL_DAYS * day).toISOString();
    await env.DB.prepare('INSERT INTO pro_bonus (account_id, until) VALUES (?, ?) ON CONFLICT(account_id) DO UPDATE SET until = excluded.until').bind(ref.referrer_id, until).run();
  }
  await env.DB.prepare('UPDATE referrals SET rewarded = ? WHERE referred_id = ?').bind(how, friendId).run();
  return how;
}
export async function referralsRoute(request, env, user, origin) {
  if (request.method !== 'GET') throw new HttpError(405, 'Method not allowed.');
  const code = await codeFor(env, user.id);
  const rows = (await env.DB.prepare('SELECT paid_at, rewarded FROM referrals WHERE referrer_id = ?').bind(user.id).all()).results || [];
  const until = await proBonusUntil(env, user.id);
  return {code, link: origin + '/?ref=' + code, joined: rows.length, paid: rows.filter(r => r.paid_at).length,
    months: rows.filter(r => r.rewarded && r.rewarded !== 'pending').length, bonusUntil: until ? new Date(until).toISOString() : null, days: REFERRAL_DAYS};
}
