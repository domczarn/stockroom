import test from 'node:test';
import assert from 'node:assert/strict';
import {environment} from './support.mjs';
import app from '../dist/server/app.js';
import {promoFrom, promoStrip, rewardReferrer, proBonusUntil} from '../worker/growth.js';

const ids = {admin: ['owner-test', 'dom.czr11@gmail.com'], a: ['member-a', 'a@example.com']};
async function call(env, path, who, method = 'GET', body, extra = {}) {
  const h = {...(who ? {'oai-authenticated-user-id': ids[who][0], 'oai-authenticated-user-email': ids[who][1]} : {}), ...extra};
  if (body !== undefined) h['content-type'] = 'application/json';
  const r = await app.fetch(new Request('https://test.local' + path, {method, headers: h, body: body === undefined ? undefined : JSON.stringify(body)}), env);
  let data; try { data = await r.clone().json(); } catch { data = null; }
  return {status: r.status, data, res: r};
}

test('promo: shows only while on and before its end date; admin limits; landing strip', async () => {
  const later = new Date(Date.now() + 3 * 864e5).toISOString();
  assert.equal(promoFrom({promo_on: '1', promo_title: 'x', promo_ends: new Date(Date.now() - 1000).toISOString()}), null);
  assert.equal(promoFrom({promo_on: '0', promo_title: 'x', promo_ends: later}), null);
  const p = promoFrom({promo_on: '1', promo_title: 'Black Friday', promo_text: '50% off Pro for 3 months.', promo_code: 'BF50', promo_percent: '50', promo_months: '3', promo_ends: later});
  assert.deepEqual([p.title, p.code, p.percent, p.months, p.auto], ['Black Friday', 'BF50', 50, 3, false]);
  assert.match(promoStrip(p), /Black Friday.*BF50/);
  assert.equal(promoStrip(null), '');

  const env = environment();
  assert.equal((await call(env, '/api/admin/settings', 'admin', 'PUT', {promo_percent: 150})).status, 400);
  const saved = await call(env, '/api/admin/settings', 'admin', 'PUT', {promo_on: true, promo_title: 'Black Friday', promo_text: '50% off Pro for 3 months.', promo_code: 'bf-50', promo_percent: 50, promo_months: 3, promo_ends: later});
  assert.equal(saved.status, 200); assert.equal(saved.data.settings.promo_code, 'BF50');
  const me = await call(env, '/api/me', 'a');
  assert.equal(me.data.promo.title, 'Black Friday');
  const landing = await call(env, '/', null);
  assert.match(await landing.res.text(), /promo-strip[\s\S]*BF50/);

  // Stripe code made from admin, then applied at checkout by itself (instead of a code box).
  const sent = [];
  env.STRIPE_SECRET_KEY = 'sk_test_x';
  env.STRIPE_FETCH = async (url, init) => {
    const u = new URL(url), body = new URLSearchParams(init.body || '');
    sent.push([init.method, u.pathname, Object.fromEntries(body)]);
    if (u.pathname === '/v1/coupons') return Response.json({id: 'co_1'});
    if (u.pathname === '/v1/promotion_codes') return Response.json({id: 'promo_1'});
    if (u.pathname === '/v1/prices') return Response.json({data: [{id: 'price_m', lookup_key: 'stockroom_pro_month'}, {id: 'price_y', lookup_key: 'stockroom_pro_year'}]});
    if (u.pathname === '/v1/checkout/sessions') return Response.json({id: 'cs_test_1234567890', url: 'https://checkout.stripe.test/x'});
    return Response.json({});
  };
  const made = await call(env, '/api/admin/promo/stripe', 'admin', 'POST', {});
  assert.equal(made.status, 200); assert.equal(made.data.settings.promo_stripe, 'promo_1');
  const coupon = sent.find(s => s[1] === '/v1/coupons')[2];
  assert.deepEqual([coupon.percent_off, coupon.duration, coupon.duration_in_months], ['50', 'repeating', '3']);
  assert.equal(sent.find(s => s[1] === '/v1/promotion_codes')[2].code, 'BF50');
  env.sql.prepare("INSERT OR REPLACE INTO accounts (id,email,created_at) VALUES ('member-a','a@example.com','2026-01-01T00:00:00Z')").run();
  const checkout = await call(env, '/api/billing/checkout', 'a', 'POST', {interval: 'month'});
  assert.equal(checkout.status, 200);
  const session = sent.filter(s => s[1] === '/v1/checkout/sessions').at(-1)[2];
  assert.equal(session['discounts[0][promotion_code]'], 'promo_1');
  assert.equal(session.allow_promotion_codes, undefined);
  // Changing the discount drops the old Stripe code.
  assert.equal((await call(env, '/api/admin/settings', 'admin', 'PUT', {promo_percent: 40})).data.settings.promo_stripe, '');
});

test('referrals: invite link, the friend gets an extra month, the inviter gets a month when they subscribe', async () => {
  const env = environment(); env.AUTH_DEV_CODES = 'show';
  env.sql.prepare("INSERT OR REPLACE INTO app_settings (key,value,updated_at) VALUES ('trial_days','21','2026-01-01')").run();
  env.sql.prepare("INSERT OR REPLACE INTO accounts (id,email,created_at) VALUES ('member-a','a@example.com',?)").run(new Date(Date.now() - 60 * 864e5).toISOString());
  const mine = await call(env, '/api/referrals', 'a');
  assert.equal(mine.status, 200); assert.match(mine.data.code, /^[a-z0-9]{8}$/); assert.equal(mine.data.link, 'https://test.local/?ref=' + mine.data.code);
  assert.equal((await call(env, '/api/referrals', 'a')).data.code, mine.data.code, 'same code every time');
  assert.equal(mine.data.joined, 0);

  // The friend lands on the invite link: a cookie remembers it.
  const land = await call(env, '/?ref=' + mine.data.code, null);
  const cookie = (land.res.headers.get('set-cookie') || '').split(';')[0];
  assert.equal(cookie, 'sr_ref=' + mine.data.code);
  assert.equal((await call(env, '/?ref=../../x', null)).res.headers.get('set-cookie'), null);

  // They sign up with that cookie.
  const post = (path, body) => app.fetch(new Request('https://test.local' + path, {method: 'POST', headers: {'content-type': 'application/json', cookie}, body: JSON.stringify(body)}), env);
  const {devCode} = await (await post('/auth/code', {email: 'friend@example.test'})).json();
  assert.equal((await post('/auth/verify', {email: 'friend@example.test', code: devCode})).status, 200);
  const friend = env.sql.prepare("SELECT id FROM accounts WHERE email = 'friend@example.test'").get();
  const plan = await app.fetch(new Request('https://test.local/api/billing', {headers: {'oai-authenticated-user-id': friend.id, 'oai-authenticated-user-email': 'friend@example.test'}}), env).then(r => r.json());
  assert.equal(plan.trialDays, 21 + 30, 'a month on top of the trial');
  assert.equal((await call(env, '/api/referrals', 'a')).data.joined, 1);

  // An existing account signing in with the cookie doesn't count.
  const again = await (await post('/auth/code', {email: 'a@example.com'})).json();
  await post('/auth/verify', {email: 'a@example.com', code: again.devCode});
  assert.equal((await call(env, '/api/referrals', 'a')).data.joined, 1);

  // The friend subscribes: the inviter (on Free) gets a month of Pro, once.
  assert.equal((await call(env, '/api/billing', 'a')).data.plan, 'free');
  assert.equal(await rewardReferrer(env, async () => ({}), friend.id), 'bonus');
  assert.equal(await rewardReferrer(env, async () => ({}), friend.id), null, 'only once');
  const left = ((await proBonusUntil(env, 'member-a')) - Date.now()) / 864e5;
  assert.ok(left > 29.9 && left < 30.1);
  const after = await call(env, '/api/billing', 'a');
  assert.equal(after.data.plan, 'pro'); assert.equal(after.data.bonus, true);
  const stats = (await call(env, '/api/referrals', 'a')).data;
  assert.deepEqual([stats.joined, stats.paid, stats.months], [1, 1, 1]);
});

test('a paying inviter gets a month off their Stripe bill instead', async () => {
  const env = environment(); env.STRIPE_SECRET_KEY = 'sk_test_x';
  const calls = [];
  const stripe = async (e, method, path, data) => { calls.push([method, path, data]); return {}; };
  env.sql.prepare("INSERT OR REPLACE INTO accounts (id,email,created_at,plan,plan_until,stripe_customer,stripe_subscription) VALUES ('payer','p@example.com','2026-01-01','pro',?, 'cus_1','sub_1')").run(new Date(Date.now() + 20 * 864e5).toISOString());
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS referrals (referred_id TEXT PRIMARY KEY, referrer_id TEXT NOT NULL, created_at TEXT NOT NULL, paid_at TEXT, rewarded TEXT)').run();
  env.sql.prepare("INSERT INTO referrals (referred_id, referrer_id, created_at) VALUES ('newbie','payer','2026-12-01')").run();
  assert.equal(await rewardReferrer(env, stripe, 'newbie'), 'credit');
  assert.deepEqual(calls[0], ['POST', '/customers/cus_1/balance_transactions', {amount: -700, currency: 'gbp', description: 'Stockroom referral: a month of Pro'}]);
});
