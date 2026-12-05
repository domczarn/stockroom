import test from 'node:test';
import assert from 'node:assert/strict';
import {brandProfile, marketBrand, ownHistory, factLines} from '../worker/knowledge.js';
import {soldPieces, buildIndex, garmentType} from '../worker/grow.js';

test('brand spellings pool in the price index', () => {
  const ws = (owner, brand) => ({owner, pieces: soldPieces({items: [{id: '1', brand, name: 'Quarter zip'}], trades: [{itemId: '1', amount: 30, soldAt: '2026-10-01'}, {itemId: '1', amount: 34, soldAt: '2026-10-02'}]})});
  const rows = buildIndex([ws('a', 'Polo Ralph Lauren'), ws('b', 'RALPH LAUREN'), ws('c', 'ralph lauren')]);
  const rl = rows.find(r => r.key === 'ralph lauren|Quarter zip');
  assert.ok(rl, 'one pooled group'); assert.equal(rl.n, 6); assert.equal(rl.sellers, 3); assert.equal(rl.label, 'Ralph Lauren');
});

test('brand profiles: tier and fakes notes for known brands, nothing for unknown ones', () => {
  assert.equal(brandProfile('tnf').tier, 'outdoor');
  assert.match(brandProfile('Stone Island').fakes, /badge/);
  assert.equal(brandProfile('Zara').fakes, '');
  assert.equal(brandProfile('Some Tiny Label').tier, '');
  assert.equal(brandProfile(''), null);
});

test('own history prefers the same item type, and fact lines only state real data', () => {
  const data = {items: [
    {id: '1', brand: 'Nike', name: 'Nike hoodie', cost: 5, listedAt: '2026-09-01'}, {id: '2', brand: 'nike', name: 'Nike hoodie grey', cost: 7, listedAt: '2026-09-01'},
    {id: '3', brand: 'Nike', name: 'Nike tee', cost: 2, listedAt: '2026-09-01'}, {id: '4', brand: 'Nike', name: 'Nike hoodie', cost: 6}],
    trades: [{itemId: '1', amount: 30, cost: 5, soldAt: '2026-09-05'}, {itemId: '2', amount: 26, cost: 7, soldAt: '2026-09-11'}, {itemId: '3', amount: 12, cost: 2, soldAt: '2026-09-03'},
      {itemId: '4', amount: 50, cost: 6, soldAt: '2026-09-04', refunds: [{amount: 50}]}]};
  const own = ownHistory(data, 'NIKE', 'Hoodie', garmentType);
  assert.deepEqual(own, {brand: 'Nike', type: 'Hoodie', sold: 2, median: 26, medianCost: 5, days: 4});
  const market = marketBrand({periodStart: '2026-09-25', periodEnd: '2026-10-24', brands: [{rank: 1, name: 'Nike', sales: 310871, price: 17.51}]}, 'nike');
  const lines = factLines({profile: brandProfile('Nike'), market, own, community: null});
  assert.equal(lines.length, 4);
  assert.match(lines[2], /#1 brand, 310,871 sales that month, average sold price £17.51/);
  assert.match(lines[3], /2 sold, median £26/);
  assert.deepEqual(factLines({profile: brandProfile('Some Tiny Label'), market: null, own: null, community: null}), []);
});
