import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {validateWorkspace} from '../worker/security.js';

const plain = x => JSON.parse(JSON.stringify(x));
const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
let n = 0;
function load(db) {
  const c = vm.createContext({document: {addEventListener() {}}, window: {addEventListener() {}}, cloneWorkspace: structuredClone, db, Date, Number, Math, String, JSON, Error,
    todayUK: () => '2026-12-04', newId: () => '33333333-3333-4333-8333-' + String(++n).padStart(12, '0'), crypto: globalThis.crypto});
  // Just the pieces this needs from the app: sales from trading.js, title matching from autoupdate.js.
  const fn = (file, name) => { const src = readFileSync(file, 'utf8'), at = src.search(new RegExp('^(function ' + name + '\\b|const ' + name + ' )', 'm')); const end = src.indexOf('\n}\n', at); return src.slice(at, src.slice(at).startsWith('const') && src.indexOf(';\n', at) < end ? src.indexOf(';\n', at) + 1 : end + 2); };
  for (const [f, names] of [['web/trading.js', ['lastTrade', 'setSaleCosts', 'recordSale']], ['web/autoupdate.js', ['AU_SYNONYMS', 'AU_STOP', 'auTokens', 'auScore', 'auRank', 'auConfident']]])
    vm.runInContext(names.map(x => fn(f, x)).join('\n'), c);
  vm.runInContext(readFileSync('web/vintedorders.js', 'utf8'), c);
  return c;
}
const base = () => ({items: [], sales: [], expenses: [], research: [], sources: [], trades: []});
const item = (id, name, cost, extra = {}) => ({id, name, cost, status: 'In Stock', sale: null, price: null, refund: null, photos: [], purchasedAt: '2026-10-01', stage: '', ...extra});

test('payload check drops anything odd', () => {
  const c = load(base());
  assert.equal(c.voCheckPayload(null), null);
  assert.equal(c.voCheckPayload({orders: []}), null);
  const p = plain(c.voCheckPayload({side: 'evil', orders: [
    {id: '01a23823-01de-73ca-b7a3-f90fce3fd195', title: '  North face   gilet ', price: 15.594, status: 'Order sent and on its way!', photo: PHOTO},
    {id: '01a23823-01de-73ca-b7a3-f90fce3fd195', title: 'dupe', price: 1},
    {id: '../x', title: 'bad id', price: 1}, {id: 'abcdefgh', title: '', price: 1}, {id: 'abcdefgi', title: 'no price', price: 'x'},
    {id: 'abcdefgj', title: 'bad photo', price: 2, photo: 'javascript:alert(1)'}]}));
  assert.equal(p.side, 'bought');
  assert.deepEqual(p.orders.map(o => [o.title, o.price, !!o.photo]), [['North face gilet', 15.59, true], ['bad photo', 2, false]]);
});

test('bought orders become stock, skipping cancelled, known and look-alike pieces, and undo cleanly', () => {
  const db = base();
  db.items.push(item('0007', 'Columbia', 11.39));
  db.items.push(item('0008', 'Old buy', 4, {vintedOrder: 'known-order-1'}));
  const c = load(db);
  const p = c.voCheckPayload({side: 'bought', orders: [
    {id: 'order-aaaa1', title: 'North face gilet', price: 15.59, status: 'Order sent and on its way!', photo: PHOTO},
    {id: 'order-aaaa2', title: 'Nike running top', price: 6.84, status: 'Order completed!'},
    {id: 'order-aaaa3', title: 'Columbia', price: 11.39, status: 'Order completed!'},
    {id: 'known-order-1', title: 'Old buy', price: 4, status: 'Order completed!'},
    {id: 'order-aaaa4', title: 'Jacket', price: 9, status: 'Cancelled. Refund processed.'},
    {id: 'order-aaaa5', title: 'Shell', price: 9.03, status: 'The order is ready for pick-up at the post office/pick-up point.'}]});
  const plan = c.voPlan(db, p);
  assert.deepEqual(plain(plan.add.map(a => [a.o.title, a.arrived])), [['North face gilet', false], ['Nike running top', true], ['Shell', false]]);
  assert.deepEqual(plain(plan.skip.map(s => s.why)), ['Looks like #0007 you already have', 'Already in Stockroom', 'Cancelled or refunded']);
  const next = plain(c.voApply(db, plan, {importId: 'imp-1'}));
  validateWorkspace(next, 'owner');
  const added = next.items.slice(2);
  assert.deepEqual(plain(added).map(i => [i.id, i.name, i.cost, i.stage, i.vintedOrder, i.photos.length]),
    [['0009', 'North face gilet', 15.59, 'Awaiting delivery', 'order-aaaa1', 1], ['0010', 'Nike running top', 6.84, '', 'order-aaaa2', 0], ['0011', 'Shell', 9.03, 'Awaiting delivery', 'order-aaaa5', 0]]);
  assert.equal(c.voPlan(next, p).add.length, 0, 'sending the same orders twice adds nothing');
  assert.equal(plain(c.voApply(db, plan, {importId: 'imp-2', limit: 1})).items.length, 3, 'free allowance limit');
  assert.equal(plain(c.voUndo(next, 'imp-1')).items.length, 2);
});

test('sold orders mark the matching #number as sold, with finished ones dated as chosen', () => {
  const db = base();
  db.items.push(item('0027', 'Nike Full Zip Track Jacket', 6));
  db.items.push(item('0032', 'Navy Ralph Lauren Puffer Gilet', 12, {purchasedAt: '2026-11-20'}));
  db.items.push(item('0045', 'Grey Converse Joggers', 2, {status: 'Sold', sale: 7, soldAt: '2026-11-01'}));
  const c = load(db);
  const p = c.voCheckPayload({side: 'sold', orders: [
    {id: 'sold-00001', title: 'Nike Full Zip Track Jacket | Size M #0027', price: 20, status: 'Order sent and on its way!'},
    {id: 'sold-00002', title: 'Navy Ralph Lauren Puffer Gilet | Size M #0032', price: 51, status: 'Order completed successfully. The buyer accepted the item.'},
    {id: 'sold-00003', title: 'Grey Converse Star Chevron Joggers | Size L #0045', price: 7, status: 'Package delivered.'},
    {id: 'sold-00004', title: 'Something else entirely #9999', price: 5, status: 'Package delivered.'},
    {id: 'sold-00005', title: 'Nike Full Zip Track Jacket | Size M #0027', price: 20, status: 'Cancelled. Refund processed.'}]});
  const plan = c.voPlan(db, p);
  assert.deepEqual(plain(plan.sell.map(s => [s.item.id, s.done, s.posted])), [['0027', false, true], ['0032', true, true]]);
  assert.deepEqual(plain(plan.skip.map(s => s.why)), ['#0045 is already sold', 'Not in your stock', 'Cancelled or refunded']);
  const next = plain(c.voApply(db, plan, {doneDate: '2026-11-10'}));
  validateWorkspace(next, 'owner');
  const t27 = next.trades.find(t => t.itemId === '0027'), t32 = next.trades.find(t => t.itemId === '0032');
  assert.deepEqual([t27.amount, t27.soldAt, t27.postedAt, t27.completedAt, t27.vintedOrder], [20, '2026-12-04', '2026-12-04', undefined, 'sold-00001']);
  assert.deepEqual([t32.amount, t32.soldAt, t32.completedAt, t32.paidAmount], [51, '2026-11-20', '2026-11-20', 51], 'never before it was bought');
  assert.equal(next.items.find(i => i.id === '0027').status, 'Sold');
  assert.equal(c.voPlan(next, p).sell.length, 0, 'sending the same orders twice records nothing');
});
