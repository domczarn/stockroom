import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

test('haul cost split is penny-exact and respects set prices', () => {
  const c = vm.createContext({document: {addEventListener() {}}, Math, Number, String, Map});
  vm.runInContext(readFileSync('web/haul.js', 'utf8'), c);
  const p = (key, cost = null) => ({key, cost});
  const split = (total, list) => JSON.parse(JSON.stringify(c.haulSplit(total, list)));
  assert.deepEqual(split(10, [p('a'), p('b'), p('c')]), [3.34, 3.33, 3.33]);
  assert.equal(split(10, [p('a'), p('b'), p('c')]).reduce((x, y) => x + y, 0).toFixed(2), '10.00');
  assert.deepEqual(split(20, [p('a', 12), p('b'), p('c')]), [12, 4, 4]);
  assert.deepEqual(split(5, [p('a', 8), p('b')]), [8, 0]);           // set prices over the total: the rest cost nothing
  assert.deepEqual(split(null, [p('a'), p('b')]), [0, 0]);
  assert.equal(c.haulMoney('£12.50'), 12.5); assert.equal(c.haulMoney(''), null); assert.equal(c.haulMoney('abc'), null); assert.equal(c.haulMoney('-3'), null);
});
