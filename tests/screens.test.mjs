import test from 'node:test';
import assert from 'node:assert/strict';
import {tidyScreen} from '../worker/screens.js';

test('screenshot reads keep only the fields each kind allows', () => {
  assert.deepEqual(tidyScreen({kind: 'listing', platform: 'Vinted', name: ' Ralph  Lauren knit ', brand: 'Ralph Lauren', size: 'M', condition: 'Very good', colour: 'Navy', price: '£22.50', description: 'Lovely', extra: 'x'}),
    {kind: 'listing', item: {platform: 'Vinted', name: 'Ralph Lauren knit', brand: 'Ralph Lauren', size: 'M', condition: 'Very good', color: 'Navy', price: 22.5, description: 'Lovely'}});
  assert.deepEqual(tidyScreen({kind: 'listing', name: ''}), {kind: 'other'});
  const o = tidyScreen({kind: 'orders', side: 'weird', orders: [{title: 'North face gilet', price: '15.59', status: 'Order sent'}, {title: 'No price', price: 'x'}, null]});
  assert.deepEqual(o, {kind: 'orders', side: 'bought', orders: [{title: 'North face gilet', price: 15.59, status: 'Order sent'}]});
  assert.deepEqual(tidyScreen({kind: 'label', title: 'Nike tee', code: 'AB12CD', carrier: 'InPost'}), {kind: 'label', title: 'Nike tee', code: 'AB12CD', carrier: 'InPost'});
  assert.deepEqual(tidyScreen({kind: 'hack', x: 1}), {kind: 'other'});
});
