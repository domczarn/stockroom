import assert from 'node:assert/strict';
import {postDeadline, parcelsDue, reminderCopy, localClock} from '../worker/reminders.js';
import {quietNow, PUSH_DEFAULTS, eventCopy} from '../worker/push.js';
import {ADMIN_EMAIL} from '../worker/security.js';
import {environment} from './support.mjs';
import app from '../dist/server/app.js';

// Five working days, skipping weekends and (UK only) bank holidays.
assert.equal(postDeadline('2026-12-01'), '2026-12-08');
assert.equal(postDeadline('2026-12-21'), '2026-12-30');        // 25th and 28th are UK bank holidays
assert.equal(postDeadline('2026-12-21', false), '2026-12-28');  // not for EU sellers
assert.equal(localClock(new Date('2026-07-01T07:30:00Z'), 'Europe/London').hour, 8);
assert.equal(localClock(new Date('2026-07-01T07:30:00Z'), 'Europe/Warsaw').hour, 9);
assert.equal(localClock(new Date('2026-07-01T07:30:00Z'), 'Not/AZone').hour, 8);

const data = {business: {country: 'GB'}, items: [
  {id: 'a', name: 'Nike hoodie', status: 'Sold', shipQr: 'x'}, {id: 'b', name: 'Ralph polo', status: 'Sold'},
  {id: 'c', name: 'Posted jacket', status: 'Sold'}, {id: 'd', name: 'Later jeans', status: 'Sold'}, {id: 'e', name: 'Stock', status: 'In Stock'}],
  trades: [{itemId: 'a', soldAt: '2026-11-24', refunds: []}, {itemId: 'b', soldAt: '2026-11-25', refunds: []},
    {itemId: 'c', soldAt: '2026-11-24', postedAt: '2026-11-25', refunds: []}, {itemId: 'd', soldAt: '2026-11-30', refunds: []}]};
const due = parcelsDue(data, '2026-12-01');
assert.deepEqual(due.map(p => p.name), ['Nike hoodie', 'Ralph polo', 'Later jeans']);
assert.equal(due[0].today, true); assert.equal(due[1].tomorrow, true); assert.equal(due[2].by, '2026-12-07');
const morning = reminderCopy(due, 'morning');
assert.equal(morning.title, '1 parcel to post today');
assert.match(morning.body, /^Nike hoodie\. Plus 1 due tomorrow\. QR codes are ready/);
assert.equal(morning.badge, 2);
assert.match(reminderCopy(due, 'evening').body, /Nike hoodie hasn’t been marked posted/);
assert.equal(reminderCopy(parcelsDue(data, '2026-11-26'), 'morning'), null);   // nothing due within a day
assert.equal(reminderCopy(parcelsDue(data, '2026-12-03'), 'morning').title, '2 parcels are late');
assert.ok(!/—/.test(JSON.stringify([morning, reminderCopy(due, 'evening')])));

// Quiet hours: 10pm to 8am in the seller's own zone.
assert.equal(quietNow(PUSH_DEFAULTS, new Date('2026-12-01T23:00:00Z')), true);
assert.equal(quietNow(PUSH_DEFAULTS, new Date('2026-12-01T12:00:00Z')), false);
assert.equal(quietNow({...PUSH_DEFAULTS, quiet: false}, new Date('2026-12-01T23:00:00Z')), false);
assert.equal(quietNow({...PUSH_DEFAULTS, tz: 'Europe/Warsaw'}, new Date('2026-12-01T07:30:00Z')), false);

// Saving choices: only known switches and a real time zone are kept.
const env = environment(), origin = 'https://stockroom.test';
const call = async (method, body) => {
  const headers = {'oai-authenticated-user-id': 'owner', 'oai-authenticated-user-email': ADMIN_EMAIL};
  if (body) Object.assign(headers, {'content-type': 'application/json', origin});
  const res = await app.fetch(new Request(origin + '/api/push/prefs', {method, headers, body: body ? JSON.stringify(body) : undefined}), env, {waitUntil() {}});
  return {status: res.status, data: await res.json()};
};
assert.deepEqual((await call('GET')).data, PUSH_DEFAULTS);
const saved = await call('PUT', {post: false, quiet: false, tz: 'Europe/Paris', evil: true});
assert.equal(saved.status, 200);
assert.deepEqual(saved.data, {...PUSH_DEFAULTS, post: false, quiet: false, tz: 'Europe/Paris'});
assert.equal((await call('PUT', {tz: '../../etc'})).data.tz, 'Europe/London');
assert.equal((await call('GET')).data.tz, 'Europe/London');
// Vinted email pushes say what happened.
assert.deepEqual(eventCopy([{type: 'sold', title: 'Nike hoodie', amount: 25, buyer: 'jsmith'}]), {title: 'Sold: Nike hoodie', body: '£25 to jsmith. Tap to see what to post.'});
assert.equal(eventCopy([{type: 'sold', title: 'Polo', amount: 12.5}], '€').body, '€12.50. Tap to see what to post.');
assert.equal(eventCopy([{type: 'sold', title: 'Polo', amount: 40}], 'zł').body, '40 zł. Tap to see what to post.');
assert.deepEqual(eventCopy([{type: 'sold', title: 'A', amount: 10}, {type: 'sold', title: 'B', amount: 15}, {type: 'sold', title: 'C', amount: 5}]), {title: '3 new sales', body: 'A, B and 1 more. £30 in total.'});
assert.equal(eventCopy([{type: 'label', title: 'Jeans'}]).title, 'Shipping label ready');
assert.equal(eventCopy([{type: 'sold', title: 'A'}, {type: 'label', title: 'B'}, {type: 'label', title: 'C'}]).body, '1 sale, 2 labels.');
assert.equal((await call('PUT', {cur: 'zł'})).data.cur, 'zł');
assert.equal((await call('PUT', {cur: '<b>'})).data.cur, '£');
// The live database never ran migration 0021: saving must still work when the table is missing.
{
  const bare = environment();
  await bare.DB.prepare('DROP TABLE push_prefs').run();
  const res = await app.fetch(new Request(origin + '/api/push/prefs', {method: 'PUT', headers: {'oai-authenticated-user-id': 'owner', 'oai-authenticated-user-email': ADMIN_EMAIL, 'content-type': 'application/json', origin}, body: JSON.stringify({sales: false})}), bare, {waitUntil() {}});
  assert.equal(res.status, 200, 'switches save without the migration');
  assert.equal((await res.json()).sales, false);
}
console.log('reminders ok');
