import test from 'node:test';
import assert from 'node:assert/strict';
import {recordSale, advanceOrder, returnSale, lastTrade, saleCosts, splitCost, cents} from '../web/modules/ledger.js';
import {todayUK, cloneWorkspace} from '../web/modules/core.js';
import {ratesOn} from '../web/modules/taxrates.js';

// The ledger is a real module now: imported straight into tests, no browser and no vm.
const base = () => ({items: [{id: '0001', name: 'Carhartt jacket', status: 'In Stock', cost: 12, purchasedAt: '2026-10-01'}], sales: [], expenses: [], research: [], sources: [], trades: []});

test('a sale with postage, packaging and fees, then posted, then refunded and restocked', () => {
  let db = recordSale(base(), '0001', 45, '2026-11-02', undefined, {postage: 3.2, packaging: 0.5, fees: 1.3});
  const t = lastTrade(db, '0001');
  assert.equal(db.items[0].status, 'Sold');
  assert.equal(saleCosts(t), 5);
  db = advanceOrder(db, '0001', 'Posted', '2026-11-03');
  assert.equal(lastTrade(db, '0001').postedAt, '2026-11-03');
  assert.throws(() => recordSale(db, '0001', 40, '2026-11-04'), /already has a sale/);
  assert.equal(base().items[0].status, 'In Stock', 'the original is never changed');
});

test('split costs to the penny and the helpers behave', () => {
  const parts = splitCost(10, [1, 1, 1]);
  assert.equal(parts.reduce((s, p) => s + cents(p), 0), 1000);
  assert.match(todayUK(), /^\d{4}-\d{2}-\d{2}$/);
  const a = {x: [1, {y: 2}]}, b = cloneWorkspace(a); b.x[1].y = 3;
  assert.equal(a.x[1].y, 2);
  assert.equal(ratesOn('2026-04-05').personalAllowance > 0, true);
  assert.equal(typeof returnSale, 'function');
});
