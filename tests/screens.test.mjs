import test from 'node:test';
import assert from 'node:assert/strict';
import {tidyScreen} from '../worker/screens.js';

test('screenshot reads keep only the fields each kind allows', () => {
  assert.deepEqual(tidyScreen({kind: 'listing', platform: 'Vinted', name: ' Ralph  Lauren knit ', brand: 'POLO RALPH LAUREN', garment: 'Jumper', size: 'M', condition: 'Very good', colour: 'Navy', material: '100% cotton', price: '£22.50', description: 'Lovely', flaws: ['small mark on cuff', '', 7], confidence: 'high', extra: 'x'}),
    {kind: 'listing', confidence: 'high', item: {platform: 'Vinted', name: 'Ralph Lauren knit', brand: 'Ralph Lauren', garment: 'Jumper', size: 'M', condition: 'Very good', color: 'Navy', material: '100% cotton', price: 22.5, description: 'Lovely', flaws: ['small mark on cuff', '7']}});
  assert.deepEqual(tidyScreen({kind: 'listing', name: ''}), {kind: 'other'});
  const o = tidyScreen({kind: 'orders', side: 'weird', orders: [{title: 'North face gilet', price: '15.59', status: 'Order sent'}, {title: 'No price', price: 'x'}, null]});
  assert.deepEqual(o, {kind: 'orders', platform: '', side: 'bought', orders: [{title: 'North face gilet', price: 15.59, status: 'Order sent'}]});
  assert.deepEqual(tidyScreen({kind: 'label', title: 'Nike tee', code: 'AB12CD', carrier: 'InPost'}), {kind: 'label', title: 'Nike tee', code: 'AB12CD', carrier: 'InPost'});
  assert.deepEqual(tidyScreen({kind: 'hack', x: 1}), {kind: 'other'});
});

import {canonicalBrand} from '../worker/brands.js';
test('brands come out the way resellers write them, unknown ones are only tidied', () => {
  const pairs = [['tnf', 'The North Face'], ['POLO RALPH LAUREN', 'Ralph Lauren'], ['Nike Air', 'Nike'], ['levis', 'Levi’s'], ['stussy', 'Stüssy'], ['CP COMPANY', 'C.P. Company'], ['h&m', 'H&M'], ['some new label', 'Some New Label'], ['MyBrand', 'MyBrand'], ['', '']];
  for (const [raw, want] of pairs) assert.equal(canonicalBrand(raw), want, raw);
});
