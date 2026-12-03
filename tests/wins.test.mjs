import test from 'node:test';
import assert from 'node:assert/strict';
import {environment} from './support.mjs';
import app from '../dist/server/app.js';
import {buildWin, cleanText} from '../worker/wins.js';

const users = {a: ['member-a', 'a@example.com'], b: ['member-b', 'b@example.com'], c: ['member-c', 'c@example.com'], d: ['member-d', 'd@example.com']};
async function call(env, path, who, method = 'GET', body) {
  const h = {'oai-authenticated-user-id': users[who][0], 'oai-authenticated-user-email': users[who][1]};
  if (body !== undefined) h['content-type'] = 'application/json';
  const r = await app.fetch(new Request('https://test.local' + path, {method, headers: h, body: body === undefined ? undefined : JSON.stringify(body)}), env);
  let data; try { data = await r.json(); } catch { data = null; }
  return {status: r.status, data};
}
const named = (env, who) => env.sql.prepare("INSERT INTO profiles (user_id,avatar_seed,owner,username) VALUES (?,?,0,?) ON CONFLICT(user_id) DO UPDATE SET username=excluded.username")
  .run(users[who][0], '00000000-0000-4000-8000-00000000000' + Object.keys(users).indexOf(who), 'seller_' + who);
const ws = {items: [{id: 'i1', name: 'Nike hoodie', brand: '', cost: 6, price: 25, status: 'Sold', sale: 25, photos: [], purchasedAt: '2026-11-01'}], sales: [], expenses: [], research: [], sources: [],
  trades: [{id: '11111111-1111-4111-8111-111111111111', itemId: 'i1', name: 'Nike hoodie', cost: 6, amount: 25, soldAt: '2026-11-20', refunds: [], extraCost: 1.5}]};

test('buildWin derives sale and milestone wins from the workspace', () => {
  assert.equal(buildWin(ws, {kind: 'sale', tradeId: '11111111-1111-4111-8111-111111111111', show: 'price'}).headline, 'Sold Nike hoodie for £25');
  assert.equal(buildWin(ws, {kind: 'sale', tradeId: '11111111-1111-4111-8111-111111111111', show: 'profit', cur: '€'}).headline, '€17.50 profit on Nike hoodie');
  const none = buildWin(ws, {kind: 'sale', tradeId: '11111111-1111-4111-8111-111111111111', show: 'none'});
  assert.equal(none.headline, 'Sold Nike hoodie'); assert.equal(none.amount, null); assert.equal(none.verified, 1);
  assert.throws(() => buildWin(ws, {kind: 'sale', tradeId: 'nope'}), /Pick a sale/);
  assert.equal(buildWin(ws, {kind: 'milestone'}).headline, 'Made my first sale');
  assert.throws(() => buildWin({trades: []}, {kind: 'milestone'}), /first sale/);
  assert.throws(() => buildWin(ws, {kind: 'text', body: ''}), /Write something/);
  assert.equal(buildWin(ws, {kind: 'text', body: 'Found a gem'}).verified, 0);
  assert.throws(() => cleanText('buy at www.scam.com', 280), /Links/);
  assert.throws(() => cleanText('see stuff.shop now', 280), /Links/);
  assert.throws(() => cleanText('x'.repeat(281), 280), /280/);
});

test('wins: post, pip, comment, report, block and delete', async () => {
  const env = environment();
  assert.equal((await call(env, '/api/wins', 'a', 'POST', {kind: 'text', body: 'hi'})).status, 400); // no username yet
  for (const w of ['a', 'b', 'c', 'd']) named(env, w);
  const put = await call(env, '/api/workspace', 'a', 'PUT', {data: ws, revision: null}); assert.equal(put.status, 200, JSON.stringify(put.data));
  const made = await call(env, '/api/wins', 'a', 'POST', {kind: 'sale', tradeId: '11111111-1111-4111-8111-111111111111', show: 'profit', body: 'Charity shop find'});
  assert.equal(made.status, 200, JSON.stringify(made.data));
  const id = made.data.post.id;
  assert.equal(made.data.post.headline, '£17.50 profit on Nike hoodie');
  assert.equal(made.data.post.verified, true);
  assert.equal((await call(env, '/api/wins', 'a', 'POST', {kind: 'sale', tradeId: '11111111-1111-4111-8111-111111111111'})).status, 409);
  // B can't fake a sale they don't have.
  assert.equal((await call(env, '/api/wins', 'b', 'POST', {kind: 'sale', tradeId: '11111111-1111-4111-8111-111111111111'})).status, 400);

  let feed = await call(env, '/api/wins', 'b');
  assert.equal(feed.data.posts.length, 1);
  assert.equal(feed.data.posts[0].username, 'seller_a');
  assert.equal(feed.data.posts[0].mine, false);
  assert.ok(!JSON.stringify(feed.data).includes('member-a'));

  assert.equal((await call(env, '/api/wins/' + id + '/pip', 'b', 'POST', {on: true})).data.pips, 1);
  assert.equal((await call(env, '/api/wins/' + id + '/pip', 'b', 'POST', {on: true})).data.pips, 1); // idempotent
  assert.equal((await call(env, '/api/wins/' + id + '/pip', 'c', 'POST', {})).data.pips, 2);
  assert.equal((await call(env, '/api/wins/' + id + '/pip', 'c', 'POST', {on: false})).data.pips, 1);
  feed = await call(env, '/api/wins', 'b');
  assert.equal(feed.data.posts[0].pipped, true);

  const c1 = await call(env, '/api/wins/' + id + '/comments', 'b', 'POST', {body: 'Nice flip!'});
  assert.equal(c1.status, 200);
  assert.equal((await call(env, '/api/wins/' + id + '/comments', 'c', 'POST', {body: 'dm me at www.spam.com'})).status, 400);
  const list = await call(env, '/api/wins/' + id + '/comments', 'a');
  assert.equal(list.data.comments.length, 1);
  assert.equal(list.data.comments[0].canDelete, true); // the poster can tidy their own thread
  assert.equal((await call(env, '/api/wins/' + id + '/comments/' + c1.data.comment.id, 'c', 'DELETE')).status, 403);
  assert.equal((await call(env, '/api/wins', 'b')).data.posts[0].comments, 1);

  // Three reports hide it from everyone but the poster.
  for (const w of ['b', 'c', 'd']) assert.equal((await call(env, '/api/wins/' + id + '/report', w, 'POST', {})).status, 200);
  assert.equal((await call(env, '/api/wins', 'b')).data.posts.length, 0);
  const own = await call(env, '/api/wins', 'a');
  assert.equal(own.data.posts[0].hidden, true);

  // Blocked people don't see each other's wins.
  const t = await call(env, '/api/wins', 'b', 'POST', {kind: 'text', body: 'First £100 week'});
  assert.equal(t.status, 200);
  env.sql.prepare("INSERT INTO connections (id,sender,recipient,state,blocked_by) VALUES (?,?,?,'blocked',?)").run('f'.repeat(64), 'member-c', 'member-b', 'member-c');
  assert.equal((await call(env, '/api/wins', 'c')).data.posts.length, 0);
  assert.equal((await call(env, '/api/wins', 'd')).data.posts.length, 1);

  assert.equal((await call(env, '/api/wins/' + t.data.post.id, 'd', 'DELETE')).status, 403);
  assert.equal((await call(env, '/api/wins/' + t.data.post.id, 'b', 'DELETE')).status, 200);
  assert.equal((await call(env, '/api/wins', 'd')).data.posts.length, 0);
});
