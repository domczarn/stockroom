import {iapConfig, iapSyncRoute} from './iap.js';
// Plans and Stripe billing.
// Free: 20 new stock items a month. Pro (£7/month or £60/year): unlimited items, Gmail auto-updates and Pip AI.
// No webhook needed: the plan is confirmed when checkout returns, and re-checked with Stripe when the paid period ends.
import {HttpError, readBody} from './security.js';
import {freeLimit, appSettings} from './admin.js';
import {referredBonusDays, proBonusUntil, rewardReferrer, promoFrom} from './growth.js';

export const FREE_ITEMS_PER_MONTH = 20;
const PRICES = {
  month: {lookup: 'stockroom_pro_month', amount: 700, label: '£7 a month'},
  year: {lookup: 'stockroom_pro_year', amount: 6000, label: '£60 a year'},
};
const GRACE_MS = 3 * 86400000; // card retries and clock drift
const LIVE = new Set(['active', 'trialing', 'past_due']);
const month = (now = Date.now()) => new Date(now).toISOString().slice(0, 7);

// Stripe's API takes form-encoded bodies with bracketed keys.
function form(data, prefix = '', out = new URLSearchParams()) {
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || value === null) continue;
    const name = prefix ? prefix + '[' + key + ']' : key;
    if (typeof value === 'object') form(value, name, out);
    else out.append(name, String(value));
  }
  return out;
}
export async function stripeCall(env, method, path, data, version) { return stripe(env, method, path, data, version); }
async function stripe(env, method, path, data, version) {
  if (!env.STRIPE_SECRET_KEY) throw new HttpError(503, 'Payments are not set up yet.');
  const body = data && method !== 'GET' ? form(data) : undefined;
  const query = data && method === 'GET' ? '?' + form(data) : '';
  const response = await (env.STRIPE_FETCH || fetch)('https://api.stripe.com/v1' + path + query, {
    method, body, signal: AbortSignal.timeout(15000),
    headers: {authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, ...(version ? {'stripe-version': version} : {}), ...(body ? {'content-type': 'application/x-www-form-urlencoded'} : {})},
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error('Stripe error', path, response.status, String(result?.error?.message || '').slice(0, 160));
    const error = new HttpError(502, 'Stripe didn’t respond properly. Try again in a minute.');
    error.stripeStatus = response.status;
    throw error;
  }
  return result;
}

// Stripe Managed Payments: Stripe is the seller of record, so it charges and pays VAT and sales tax worldwide.
// Pro is software as a service for businesses. Prices include tax, so £7 stays £7 for the customer.
const TAX_CODE = 'txcd_10103001';
const MANAGED_VERSION = '2025-03-31.basil';
let managedOff = false;   // set when Stripe says Managed Payments isn't switched on for this account yet
// Finds the Pro prices by lookup key, creating the product and both prices the first time.
let priceCache = null;
async function prices(env) {
  if (priceCache) return priceCache;
  const keys = Object.values(PRICES).map(p => p.lookup);
  const found = await stripe(env, 'GET', '/prices', {active: true, lookup_keys: keys, limit: 10});
  const byKey = Object.fromEntries((found.data || []).map(p => [p.lookup_key, p.id]));
  if (keys.some(k => !byKey[k])) {
    const product = await stripe(env, 'POST', '/products', {name: 'Booked & Paid Stockroom Pro', description: 'Unlimited stock, Gmail auto-updates and Pip AI.', tax_code: TAX_CODE});
    for (const [interval, p] of Object.entries(PRICES)) if (!byKey[p.lookup]) {
      const price = await stripe(env, 'POST', '/prices', {product: product.id, currency: 'gbp', unit_amount: p.amount, recurring: {interval}, lookup_key: p.lookup, transfer_lookup_key: true, tax_behavior: 'inclusive'});
      byKey[p.lookup] = price.id;
    }
  }
  priceCache = {month: byKey[PRICES.month.lookup], year: byKey[PRICES.year.lookup]};
  return priceCache;
}

// Make sure someone signed in through Cloudflare Access also has an accounts row.
async function account(env, user) {
  await env.DB.prepare('INSERT OR IGNORE INTO accounts (id, email, created_at) VALUES (?, ?, ?)').bind(user.id, String(user.email).toLowerCase(), new Date().toISOString()).run().catch(() => {});
  return env.DB.prepare('SELECT * FROM accounts WHERE id = ?').bind(user.id).first();
}

const periodEnd = sub => (sub.items?.data?.[0]?.current_period_end || sub.current_period_end || 0) * 1000;
// A paused subscription isn't charged, so Pro runs to the end of what was already paid for (kept in the
// subscription's metadata when pausing) and switches back on when billing resumes.
function proUntil(sub) {
  if (!sub || !LIVE.has(sub.status)) return null;
  if (sub.pause_collection) {
    const paid = Date.parse(sub.metadata?.paid_until || '');
    return Number.isFinite(paid) && paid > Date.now() ? new Date(paid + GRACE_MS).toISOString() : null;
  }
  return new Date(periodEnd(sub) + GRACE_MS).toISOString();
}
const pauseInfo = sub => sub?.pause_collection ? {paused: true, resumesAt: new Date(sub.pause_collection.resumes_at * 1000).toISOString(), paidUntil: sub.metadata?.paid_until || null} : {paused: false};
async function applySubscription(env, accountId, sub) {
  const until = proUntil(sub), live = Boolean(until);
  // Paused and the paid time has run out: remember when billing restarts, so the plan check asks Stripe again then.
  if (!live && sub && LIVE.has(sub.status) && sub.pause_collection) {
    await env.DB.prepare("UPDATE accounts SET plan = 'paused', plan_until = ?, stripe_subscription = ?, stripe_customer = COALESCE(?, stripe_customer) WHERE id = ?")
      .bind(new Date(sub.pause_collection.resumes_at * 1000).toISOString(), sub.id, typeof sub.customer === 'string' ? sub.customer : sub.customer?.id || null, accountId).run();
    return;
  }
  await env.DB.prepare('UPDATE accounts SET plan = ?, plan_until = ?, stripe_subscription = ?, stripe_customer = COALESCE(?, stripe_customer) WHERE id = ?')
    .bind(live ? 'pro' : 'free', until, sub?.id || null, typeof sub?.customer === 'string' ? sub.customer : sub?.customer?.id || null, accountId).run();
}

// New accounts get Pro free for a while (21 days by default, no card). Counted from when the account was made,
// so it can't be restarted. Admin → Settings can change the length, or set 0 to turn trials off.
export const TRIAL_DAYS = 21;
async function trialDays(env) {
  try {
    const r = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'trial_days'").first();
    const n = r ? Number(r.value) : TRIAL_DAYS;
    return Number.isInteger(n) && n >= 0 && n <= 90 ? n : TRIAL_DAYS;
  } catch { return TRIAL_DAYS; }
}
export function trialEndsAt(createdAt, days) {
  const t = Date.parse(createdAt || '');
  return Number.isFinite(t) && days > 0 ? t + days * 864e5 : 0;
}

// A running sale with its Stripe code: applied at checkout by itself. Otherwise people can type any code.
async function promoDiscount(env) {
  try { const s = await appSettings(env), promo = promoFrom(s); if (promo && s.promo_stripe) return {discounts: [{promotion_code: s.promo_stripe}]}; } catch {}
  return {allow_promotion_codes: true};
}
// The single source of truth for what someone can use.
export async function planFor(env, user) {
  if (!user) return {plan: 'free'};
  if (user.admin) return {plan: 'pro', owner: true};
  const row = await env.DB.prepare('SELECT * FROM accounts WHERE id = ?').bind(user.id).first().catch(() => null);
  if (row?.plan === 'paused' && row.stripe_subscription && env.STRIPE_SECRET_KEY && Date.parse(row.plan_until || '') <= Date.now()) {
    try {
      const sub = await stripe(env, 'GET', '/subscriptions/' + encodeURIComponent(row.stripe_subscription));
      await applySubscription(env, row.id, sub);
      const until = proUntil(sub);
      if (until) return {plan: 'pro', until, customer: true};
    } catch {}
  }
  if (row?.plan === 'paused') return {plan: 'free', paused: true, customer: Boolean(row.stripe_customer)};
  if (!row || row.plan !== 'pro') {
    // Invited by a friend: an extra month of trial. Invited a friend who subscribed: a month of Pro.
    const days = (await trialDays(env)) + (row ? await referredBonusDays(env, row.id) : 0), end = trialEndsAt(row?.created_at, days);
    if (end > Date.now()) return {plan: 'pro', trial: true, until: new Date(end).toISOString(), trialDays: days, customer: Boolean(row?.stripe_customer)};
    const bonus = row ? await proBonusUntil(env, row.id) : 0;
    if (bonus) return {plan: 'pro', bonus: true, until: new Date(bonus).toISOString(), customer: Boolean(row?.stripe_customer)};
    return {plan: 'free', customer: Boolean(row?.stripe_customer), ...(end ? {trialEnded: new Date(end).toISOString()} : {})};
  }
  if (row.plan_until && Date.parse(row.plan_until) > Date.now()) return {plan: 'pro', until: row.plan_until, customer: Boolean(row.stripe_customer)};
  // Paid period ran out: ask Stripe whether it renewed.
  if (row.stripe_subscription && env.STRIPE_SECRET_KEY) {
    try {
      const sub = await stripe(env, 'GET', '/subscriptions/' + encodeURIComponent(row.stripe_subscription));
      await applySubscription(env, row.id, sub);
      const until = proUntil(sub);
      if (until) return {plan: 'pro', until, customer: true};
      if (LIVE.has(sub.status) && sub.pause_collection) return {plan: 'free', paused: true, customer: true};
    } catch (error) {
      // Stripe unreachable or erroring: don't lock a paying customer out. But "no such subscription" means it's gone.
      if (error?.stripeStatus !== 404) return {plan: 'pro', until: row.plan_until, customer: true};
      await env.DB.prepare('UPDATE accounts SET stripe_subscription = NULL WHERE id = ?').bind(row.id).run();
    }
  } else if (!row.plan_until) return {plan: 'pro', customer: Boolean(row.stripe_customer)}; // granted by hand
  await env.DB.prepare("UPDATE accounts SET plan = 'free' WHERE id = ?").bind(row.id).run();
  return {plan: 'free', customer: Boolean(row.stripe_customer)};
}
export const isPro = async (env, user) => (await planFor(env, user)).plan === 'pro';
export async function requirePro(env, user, feature) {
  if (!(await isPro(env, user))) throw new HttpError(402, feature + ' is part of Stockroom Pro.');
}

const itemsThisMonth = async (env, ownerId) =>
  (await env.DB.prepare('SELECT COUNT(*) AS n FROM item_adds WHERE owner_id = ? AND month = ?').bind(ownerId, month()).first())?.n || 0;

// Called before a workspace save: refuses new items over the free allowance.
export async function checkNewItems(env, user, previousItems, nextItems) {
  const before = new Set((previousItems || []).map(item => item.id));
  const added = (nextItems || []).map(item => item.id).filter(id => !before.has(id));
  if (!added.length || await isPro(env, user)) return added;
  // Past sales added from your own sale emails are history, not new stock: they don't use up the free allowance.
  // Same for past sales imported from a spreadsheet: they're history too.
  const history = new Set((nextItems || []).filter(item => ['email', 'import'].includes(item.source) && item.status === 'Sold').map(item => item.id));
  const counted = added.filter(id => !history.has(id));
  if (!counted.length) return [];
  const used = await itemsThisMonth(env, user.id), cap = await freeLimit(env);
  if (used + counted.length > cap)
    throw new HttpError(402, 'You’ve added ' + used + ' of ' + cap + ' free items this month. Go Pro for unlimited stock.');
  return counted;
}
export async function recordNewItems(env, ownerId, added) {
  for (const id of added) await env.DB.prepare('INSERT OR IGNORE INTO item_adds (owner_id, item_id, month) VALUES (?, ?, ?)').bind(ownerId, id, month()).run();
}

export async function billingRoute(request, url, env, user) {
  if (!user) throw new HttpError(401, 'Sign in first.');
  const origin = url.origin;
  if (url.pathname === '/api/billing/iap/sync' && request.method === 'POST') return iapSyncRoute(request, env, user);
  if (url.pathname === '/api/billing' && request.method === 'GET') {
    const plan = await planFor(env, user);
    // Paying members see whether they're paused (one Stripe lookup, only for them).
    let pause = {};
    if (plan.customer && !plan.trial && env.STRIPE_SECRET_KEY) {
      const row = await env.DB.prepare('SELECT stripe_subscription FROM accounts WHERE id = ?').bind(user.id).first().catch(() => null);
      if (row?.stripe_subscription) pause = await stripe(env, 'GET', '/subscriptions/' + encodeURIComponent(row.stripe_subscription)).then(pauseInfo).catch(() => ({}));
    }
    return {...plan, ...pause, used: await itemsThisMonth(env, user.id), limit: await freeLimit(env), prices: {month: PRICES.month.label, year: PRICES.year.label}, ready: Boolean(env.STRIPE_SECRET_KEY), iap: iapConfig(env)};
  }
  if (request.method !== 'POST') throw new HttpError(405, 'Method not allowed.');
  const body = await readBody(request, 4000) || {};
  if (url.pathname === '/api/billing/setup') {
    if (!user.admin) throw new HttpError(403, 'Owner only.');
    priceCache = null;
    const ids = await prices(env);
    const price = await stripe(env, 'GET', '/prices/' + ids.month, {});
    // Ready the product for Managed Payments: a digital tax code, and prices that include tax.
    await stripe(env, 'POST', '/products/' + price.product, {tax_code: TAX_CODE}).catch(() => {});
    for (const id of Object.values(ids)) await stripe(env, 'POST', '/prices/' + id, {tax_behavior: 'inclusive'}).catch(() => {});
    managedOff = false;
    return {ok: true, live: price.livemode, product: price.product, prices: ids};
  }
  if (url.pathname === '/api/billing/checkout') {
    if (user.admin) throw new HttpError(400, 'The owner account already has everything.');
    const interval = body.interval === 'year' ? 'year' : 'month';
    { const p = await planFor(env, user); if (p.plan === 'pro' && !p.trial) throw new HttpError(409, 'You’re already on Pro. Use Manage billing to switch.'); if (p.paused) throw new HttpError(409, 'Your Pro is paused. Resume it in Settings → Plan & billing.'); }
    const row = await account(env, user);
    const params = {
      mode: 'subscription', client_reference_id: user.id, ...(await promoDiscount(env)),
      line_items: [{price: (await prices(env))[interval], quantity: 1}],
      ...(row.stripe_customer ? {customer: row.stripe_customer} : {customer_email: row.email}),
      subscription_data: {metadata: {account_id: user.id}},
      success_url: origin + '/?billing=done&session_id={CHECKOUT_SESSION_ID}',
      cancel_url: origin + '/?billing=cancelled',
    };
    // Try Managed Payments first. If Stripe hasn't switched it on for this account yet, fall back to plain
    // Checkout so nobody is ever stopped from subscribing.
    if (!managedOff) {
      try {
        const session = await stripe(env, 'POST', '/checkout/sessions', {...params, managed_payments: {enabled: true}}, MANAGED_VERSION);
        return {url: session.url};
      } catch (error) {
        if (error.stripeStatus !== 400 && error.stripeStatus !== 403) throw error;
        managedOff = true;
        console.error('Managed Payments unavailable, using standard Checkout');
      }
    }
    const session = await stripe(env, 'POST', '/checkout/sessions', params);
    return {url: session.url};
  }
  if (url.pathname === '/api/billing/confirm') {
    const id = String(body.sessionId || '');
    if (!/^cs_[A-Za-z0-9_]{10,200}$/.test(id)) throw new HttpError(400, 'Invalid checkout.');
    const session = await stripe(env, 'GET', '/checkout/sessions/' + id, {expand: ['subscription']});
    if (session.client_reference_id !== user.id) throw new HttpError(403, 'That checkout belongs to another account.');
    if (session.status !== 'complete' || !session.subscription) return {...await planFor(env, user), pending: true};
    await account(env, user);
    await env.DB.prepare('UPDATE accounts SET stripe_customer = ? WHERE id = ?').bind(String(session.customer), user.id).run();
    await applySubscription(env, user.id, session.subscription);
    await rewardReferrer(env, stripe, user.id).catch(error => console.error('Referral reward failed', String(error?.message || error).slice(0, 120)));
    return planFor(env, user);
  }
  if (url.pathname === '/api/billing/portal') {
    const row = await account(env, user);
    if (!row?.stripe_customer) throw new HttpError(400, 'No billing account yet.');
    const portal = await stripe(env, 'POST', '/billing_portal/sessions', {customer: row.stripe_customer, return_url: origin + '/?billing=refresh'});
    return {url: portal.url};
  }
  // Take a break instead of cancelling: no charges for 1 to 3 months, then billing restarts on its own.
  if (url.pathname === '/api/billing/pause' || url.pathname === '/api/billing/resume') {
    const row = await account(env, user);
    if (!row?.stripe_subscription) throw new HttpError(400, 'There’s no Pro subscription to pause.');
    const sub = await stripe(env, 'GET', '/subscriptions/' + encodeURIComponent(row.stripe_subscription));
    if (!LIVE.has(sub.status)) throw new HttpError(400, 'Your subscription isn’t active.');
    let next;
    if (url.pathname === '/api/billing/resume') {
      if (!sub.pause_collection) throw new HttpError(400, 'Your subscription isn’t paused.');
      next = await stripe(env, 'POST', '/subscriptions/' + sub.id, {pause_collection: '', metadata: {paid_until: ''}});
    } else {
      const months = [1, 2, 3].includes(Number(body.months)) ? Number(body.months) : 1;
      if (sub.pause_collection) throw new HttpError(409, 'It’s already paused.');
      if (sub.cancel_at_period_end) throw new HttpError(409, 'It’s already set to cancel. Undo that in Manage billing first.');
      const paidUntil = new Date(periodEnd(sub)).toISOString();
      const resumes = Math.floor((periodEnd(sub) + months * 30 * 864e5) / 1000);
      try {
        next = await stripe(env, 'POST', '/subscriptions/' + sub.id, {pause_collection: {behavior: 'void', resumes_at: resumes}, metadata: {paid_until: paidUntil}});
      } catch (error) {
        if (error.stripeStatus === 400) throw new HttpError(400, 'Pausing isn’t available for this subscription. You can cancel in Manage billing and come back any time.');
        throw error;
      }
    }
    await applySubscription(env, user.id, next);
    return {...await planFor(env, user), ...pauseInfo(next)};
  }
  if (url.pathname === '/api/billing/refresh') {
    const row = await account(env, user);
    if (row?.stripe_subscription) await applySubscription(env, user.id, await stripe(env, 'GET', '/subscriptions/' + encodeURIComponent(row.stripe_subscription)));
    else if (row?.stripe_customer) {
      const list = await stripe(env, 'GET', '/subscriptions', {customer: row.stripe_customer, status: 'all', limit: 1});
      await applySubscription(env, user.id, list.data?.[0] || null);
    }
    return planFor(env, user);
  }
  throw new HttpError(404, 'Not found');
}

// Self-serve account deletion: cancels any subscription, then removes every trace of the account.
export async function deleteOwnAccount(request, env, user) {
  if (request.method !== 'POST') throw new HttpError(405, 'Method not allowed.');
  if (user.admin) throw new HttpError(400, 'The owner account can’t be deleted from here.');
  const {confirm} = await readBody(request, 1000) || {};
  if (confirm !== 'DELETE') throw new HttpError(400, 'Type DELETE to confirm.');
  const row = await env.DB.prepare('SELECT stripe_subscription FROM accounts WHERE id = ?').bind(user.id).first().catch(() => null);
  if (row?.stripe_subscription && env.STRIPE_SECRET_KEY) {
    try { await stripe(env, 'DELETE', '/subscriptions/' + encodeURIComponent(row.stripe_subscription)); }
    catch (error) { if (error?.stripeStatus !== 404) throw new HttpError(502, 'Couldn’t cancel your subscription. Try again, or cancel it in Manage billing first.'); }
  }
  const {deleteMember} = await import('./admin.js');
  await deleteMember(env, user.id, String(user.email).toLowerCase());
  await env.DB.prepare('INSERT INTO audit_events (id,actor_id,owner_id,action,created_at) VALUES (?,?,?,?,?)').bind(crypto.randomUUID(), user.id, user.email, 'member_deleted_self', new Date().toISOString()).run();
  return {deleted: true};
}
