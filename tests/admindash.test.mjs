import test from 'node:test';
import assert from 'node:assert/strict';
import {environment} from './support.mjs';
import app from '../dist/server/app.js';
import {money, series, aiCost, segmentMembers, broadcastHtml} from '../worker/admindash.js';

const admin = {'oai-authenticated-user-id': 'owner-test', 'oai-authenticated-user-email': 'dom.czr11@gmail.com'};
const call = async (env, path, method = 'GET', body) => {
  const r = await app.fetch(new Request('https://test.local/api/admin' + path, {method, headers: {...admin, ...(body ? {'content-type': 'application/json'} : {})}, body: body ? JSON.stringify(body) : undefined}), env);
  return {status: r.status, data: await r.json().catch(() => null)};
};
const now = Date.parse('2026-12-07T12:00:00Z');

test('money: MRR counts monthly at £7 and yearly at £5, trials ending soon, conversion and churn', () => {
  const m = money([
    {email: 'a', userId: 'a', paid: true, planUntil: '2027-01-01T00:00:00Z', joined: '2026-10-01'},
    {email: 'b', userId: 'b', paid: true, planUntil: '2027-11-01T00:00:00Z', joined: '2026-10-01'},
    {email: 'c', userId: 'c', trialUntil: '2026-12-09T00:00:00Z', joined: '2026-11-18', items: 4},
    {email: 'd', userId: 'd', trialUntil: '2026-12-25T00:00:00Z', joined: '2026-12-04'},
    {email: 'e', userId: 'e', stripeCustomer: 'cus', plan: 'free', joined: '2026-09-01'},
    {email: 'f', userId: 'f', plan: 'free', joined: '2026-09-01'},
  ], now);
  assert.deepEqual([m.mrr, m.arr, m.paying, m.monthly, m.yearly, m.arpu], [12, 144, 2, 1, 1, 6]);
  assert.deepEqual([m.trials, m.endingSoon.map(x => x.email)], [2, ['c']]);
  assert.deepEqual([m.trialEnded, m.converted, m.conversion, m.churned], [4, 3, 75, 1]);
});

test('series fills empty days, and AI cost turns tokens into pounds', () => {
  assert.deepEqual(series([{day: '2026-12-06', n: 3}], 3, now).map(x => x.value), [0, 3, 0]);
  assert.equal(aiCost([{tokens_in: 1e6, tokens_out: 2e5}], 1, 5), 1.58);
});

test('segments skip suspended and unsubscribed people; the email escapes what you type', () => {
  const people = [{userId: '1', email: 'a@x', plan: 'free'}, {userId: '2', email: 'b@x', plan: 'free', status: 'suspended'}, {userId: '3', email: 'c@x', plan: 'free'}, {userId: '4', email: 'd@x', paid: true, plan: 'pro'}];
  assert.deepEqual(segmentMembers(people, 'free', new Set(['3'])).map(p => p.email), ['a@x']);
  assert.deepEqual(segmentMembers(people, 'pro').map(p => p.email), ['d@x']);
  assert.throws(() => segmentMembers(people, 'nope'));
  const html = broadcastHtml('Hi <b>', 'Line one\nline two\n\n<script>x</script>', 'https://u', 'https://o');
  assert.ok(!html.includes('<script>') && html.includes('&lt;script&gt;') && html.includes('line two') && html.includes('https://u'));
});

test('admin dashboard loads; broadcast previews, tests and sends only after SEND; gift Pro days', async () => {
  const env = environment();
  env.sql.prepare("INSERT INTO members (email, user_id, name, status, created_at) VALUES ('m1@example.com','u1','M1','active','2026-12-01T00:00:00Z'), ('m2@example.com','u2','M2','active','2026-11-01T00:00:00Z')").run();
  env.sql.prepare("INSERT OR REPLACE INTO accounts (id,email,created_at) VALUES ('u1','m1@example.com','2026-12-01T00:00:00Z'), ('u2','m2@example.com','2026-11-01T00:00:00Z')").run();
  const d = await call(env, '/dashboard?days=7');
  assert.equal(d.status, 200);
  assert.equal(d.data.days, 7); assert.equal(d.data.growth.signups.length, 7);
  assert.ok('mrr' in d.data.money && 'byFeature' in d.data.ai && 'tables' in d.data.ops);

  const pv = await call(env, '/broadcast', 'POST', {segment: 'all', preview: true});
  assert.equal(pv.status, 200); assert.ok(pv.data.count >= 2); assert.ok(pv.data.segments.inactive);
  const posts = [];
  env.RESEND_API_KEY = 'k'; env.RESEND_FETCH = async (url, init) => { posts.push([url, JSON.parse(init.body)]); return new Response('{}', {status: 200}); };
  assert.equal((await call(env, '/broadcast', 'POST', {segment: 'all', subject: 'New: eBay', body: 'Stockroom now reads eBay purchases.'})).status, 400, 'needs SEND');
  const t = await call(env, '/broadcast', 'POST', {segment: 'all', subject: 'New: eBay', body: 'Stockroom now reads eBay purchases.', test: true});
  assert.equal(t.data.to, 'dom.czr11@gmail.com'); assert.equal(posts.length, 1);
  const sent = await call(env, '/broadcast', 'POST', {segment: 'all', subject: 'New: eBay', body: 'Stockroom now reads eBay purchases.', confirm: 'SEND'});
  assert.equal(sent.status, 200); assert.equal(sent.data.sent, sent.data.of);
  const batch = posts.at(-1)[1];
  assert.match(posts.at(-1)[0], /emails\/batch$/);
  assert.ok(batch.every(e => /\/email\/unsubscribe\?u=/.test(e.headers['List-Unsubscribe'])));
  assert.equal((await call(env, '/dashboard')).data.ops.broadcasts[0].subject, 'New: eBay');

  const gift = await call(env, '/people/u2/action', 'POST', {action: 'gift_days', days: 14});
  assert.equal(gift.status, 200);
  const until = Date.parse(env.sql.prepare("SELECT until FROM pro_bonus WHERE account_id = 'u2'").get().until);
  assert.ok(Math.abs(until - Date.now() - 14 * 864e5) < 60000);
  assert.equal((await call(env, '/people/u2/action', 'POST', {action: 'gift_days', days: 0})).status, 400);
  assert.equal((await call(env, '/settings', 'PUT', {pip_off: true, ai_price_in: 0.8})).data.settings.pip_off, '1');
});
