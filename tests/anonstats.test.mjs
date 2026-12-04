import test from 'node:test';
import assert from 'node:assert/strict';
import {environment} from './support.mjs';
import app from '../dist/server/app.js';
import {summarise, pool, refreshSummary, MIN_SELLERS} from '../worker/anonstats.js';

const who = {a: ['member-a', 'a@example.com']};
async function call(env, path, method = 'GET', body) {
  const h = {'oai-authenticated-user-id': who.a[0], 'oai-authenticated-user-email': who.a[1]};
  if (body !== undefined) h['content-type'] = 'application/json';
  const r = await app.fetch(new Request('https://test.local' + path, {method, headers: h, body: body === undefined ? undefined : JSON.stringify(body)}), env);
  return {status: r.status, data: await r.json().catch(() => null)};
}
function workspace(n, brand = 'Nike', amount = 20, cost = 5) {
  const items = [], trades = [];
  for (let i = 0; i < n; i++) {
    const id = String(i + 1).padStart(4, '0');
    items.push({id, name: 'Secret item ' + i, brand, cost, status: 'Sold', purchasedAt: '2026-09-01', listedAt: '2026-09-02'});
    trades.push({itemId: id, amount, cost, soldAt: '2026-09-12', buyer: 'someone', refunds: []});
  }
  items.push({id: '0999', name: 'Free piece', brand, cost: 0, status: 'Sold', purchasedAt: '2026-09-01'});
  trades.push({itemId: '0999', amount: 10, cost: 0, soldAt: '2026-09-05', refunds: []});
  return {items, trades};
}

test('a summary holds ranges and brand names only, never items, prices, buyers or dates', () => {
  const s = summarise(workspace(4, 'Polo Ralph Lauren'));
  assert.equal(s.sales, 4, '£0-cost sale left out');
  assert.deepEqual(s.margin, {15: 4});          // 75% → the 75–80% step
  assert.deepEqual(s.multiple, {16: 4});        // 4×
  assert.deepEqual(s.days, {10: 4});
  assert.deepEqual(Object.keys(s.brands), ['ralph lauren']);
  const text = JSON.stringify(s);
  for (const leak of ['Secret item', 'someone', '2026-09', '"20"', 'buyer']) assert.ok(!text.includes(leak), 'summary leaks ' + leak);
});

test('pooled numbers stay hidden until enough sellers share; small brands stay hidden', () => {
  const few = Array.from({length: MIN_SELLERS - 1}, () => summarise(workspace(20)));
  assert.equal(pool(few).enough, false);
  const many = [...few, summarise(workspace(20, 'Carhartt', 30, 10))];
  const p = pool(many);
  assert.equal(p.enough, true); assert.equal(p.sellers, MIN_SELLERS); assert.equal(p.sales, 200);
  assert.equal(p.medianMargin, 0.775); assert.equal(p.medianDays, 10);
  assert.deepEqual(p.brands.map(b => b.brand), ['nike'], 'Carhartt has one seller: hidden');
});

test('switching sharing off removes the summary at once and stops new ones', async () => {
  const env = environment();
  assert.deepEqual((await call(env, '/api/stats-share')).data, {share: true}, 'on by default');
  await refreshSummary(env, 'member-a', workspace(3));
  const count = () => env.sql.prepare('SELECT COUNT(*) AS n FROM stat_summaries WHERE owner_id = ?').get('member-a').n;
  assert.equal(count(), 1);
  assert.deepEqual((await call(env, '/api/stats-share', 'POST', {share: false})).data, {share: false});
  assert.equal(count(), 0);
  await refreshSummary(env, 'member-a', workspace(3));
  assert.equal(count(), 0, 'no summary while off');
  assert.equal((await call(env, '/api/stats-share', 'POST', {share: 'yes'})).status, 400);
  await call(env, '/api/stats-share', 'POST', {share: true});
  await refreshSummary(env, 'member-a', workspace(3));
  assert.equal(count(), 1);
});
