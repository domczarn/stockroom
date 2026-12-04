import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {validateWorkspace} from '../worker/security.js';

const plain = x => JSON.parse(JSON.stringify(x));
const base = () => ({items: [], sales: [], expenses: [], research: [], sources: [], trades: []});
function load(db) {
  const c = vm.createContext({document: {addEventListener() {}}, cloneWorkspace: structuredClone, db, Date, Number, Math, String, crypto: globalThis.crypto, todayUK: () => '2026-12-04',
    setSaleCosts(trade, costs) { for (const [k, v] of [['extraCost', costs.postage], ['platformFee', costs.fees]]) if (Number.isFinite(v) && v > 0) trade[k] = v; }});
  vm.runInContext(readFileSync('web/import.js', 'utf8'), c);
  return c;
}

test('CSV parsing: quotes, semicolons, BOM, money and dates', () => {
  const c = load(base());
  assert.deepEqual(plain(c.imParseCsv('﻿Item,Sold for\n"Coat, wool","£1,234.50"\n\n"Say ""hi""",5\n')), [['Item', 'Sold for'], ['Coat, wool', '£1,234.50'], ['Say "hi"', '5']]);
  assert.deepEqual(plain(c.imParseCsv('Nom;Prix de vente\nVeste;12,50 €\r\n')), [['Nom', 'Prix de vente'], ['Veste', '12,50 €']]);
  assert.equal(c.imMoney('£1,234.50'), 1234.5); assert.equal(c.imMoney('1.234,50'), 1234.5); assert.equal(c.imMoney('12,5 zł'), 12.5); assert.equal(c.imMoney(''), null); assert.equal(c.imMoney('-'), null);
  assert.equal(c.imDate('03/04/2025'), '2025-04-03'); assert.equal(c.imDate('03/04/2025', false), '2025-03-04'); assert.equal(c.imDate('2025-11-02'), '2025-11-02');
  assert.equal(c.imDate('12 Mar 25'), '2025-03-12'); assert.equal(c.imDate('Sept 9, 2025'), '2025-09-09'); assert.equal(c.imDate('31/02/2025'), ''); assert.equal(c.imDate('nonsense'), '');
  assert.equal(c.imGuessDayFirst(['01/02/2025', '13/02/2025']), true); assert.equal(c.imGuessDayFirst(['02/13/2025']), false);
  const map = c.imGuessMap(['Date sold', 'Item name', 'Paid', 'Sold for', 'Platform', 'Brand', 'Shipping']);
  assert.deepEqual(plain(map), {name: 1, sale: 3, cost: 2, soldAt: 0, platform: 4, brand: 5, postage: 6});
});

test('import builds valid sales and stock, skips bad rows and duplicates, and undoes cleanly', () => {
  const db = base();
  db.items.push({id: 'old', name: 'Old jacket', cost: 3, status: 'Sold', sale: 20, price: null, refund: null, photos: []});
  db.trades.push({id: '11111111-1111-4111-8111-111111111111', itemId: 'old', name: 'Old jacket', cost: 3, amount: 20, soldAt: '2025-05-01', refunds: []});
  const c = load(db);
  const rows = c.imParseCsv('Item,Paid,Sold for,Date bought,Date sold,Sold on,Postage\nNike Air Max,12,45,02/09/2025,14/09/2025,Depop,3.2\nLevi 501,6,,15/10/2025,,,\nOld jacket,3,20,,01/05/2025,,\n,4,10,,01/01/2025,,\nFuture,1,9,,01/01/2030,,\nBad date,1,9,,soon,,\nBought late,5,15,20/06/2025,10/06/2025,,\n');
  const state = {rows: rows.slice(1), map: c.imGuessMap(rows[0]), dayFirst: true, fallbackDate: '2026-12-04', platform: 'Vinted'};
  const built = c.imBuild(state);
  assert.equal(built.sold.length, 2); assert.equal(built.stock.length, 1);
  assert.deepEqual(plain(built.skipped.map(s => s.why)), ['Already in Stockroom', 'No item name', 'Sale date is in the future', 'Sold, but the date isn’t readable']);
  assert.equal(built.sold[0].platform, 'Depop'); assert.equal(built.sold[1].purchasedAt, '2025-06-10');
  const next = plain(c.imApply(db, built, '22222222-2222-4222-8222-222222222222'));
  validateWorkspace(next, 'owner');
  const t = next.trades.find(x => x.name === 'Nike Air Max');
  assert.equal(t.amount, 45); assert.equal(t.extraCost, 3.2); assert.equal(t.postedAt, '2025-09-14'); assert.equal(t.paidAt, '2025-09-14');
  assert.equal(next.items.filter(i => i.importId).length, 3);
  assert.equal(next.items.find(i => i.name === 'Levi 501').status, 'In Stock');
  const undone = plain(c.imUndo(next, '22222222-2222-4222-8222-222222222222'));
  validateWorkspace(undone, 'owner');
  assert.equal(undone.items.length, 1); assert.equal(undone.trades.length, 1);
  // No date column at all: every sale takes the fallback date.
  const r2 = c.imParseCsv('Item,Sold for\nCap,8\n');
  const b2 = c.imBuild({rows: r2.slice(1), map: c.imGuessMap(r2[0]), dayFirst: true, fallbackDate: '2026-11-30', platform: 'eBay'});
  assert.equal(b2.sold[0].soldAt, '2026-11-30'); assert.equal(b2.sold[0].platform, 'eBay');
});
