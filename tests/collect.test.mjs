import assert from 'node:assert/strict';
import {courierEvent, collectDetails, verifiedSender} from '../worker/gmail.js';
import {eventCopy} from '../worker/push.js';

// InPost locker, forwarded by Vinted (wording from a real email, personal details changed).
const inpost = 'Vinted forwarded this email from InPost Delivery day, yay! Your parcel from Vinted is ready to collect. Head to the locker and scan the code below to collect it Scan the code at the locker QR code not working? Enter this code instead COLLECTION CODE 123456 PHONE NUMBER 7000000000 Collect by Saturday 5 Dec at 10:31AM Use our app to open your locker without touching the screen Delivered to: INPOST LOCKER 24/7 InPost Locker - Corner Shop SO14 0AA Southampton Directions To the left hand side of entrance Opening times 24 hours, 7 days a week Get directions JJD0002212130249255';
const a = courierEvent('Your parcel is ready to collect', inpost, '2026-12-02T10:31:26Z', 'relay.vinted.com');
assert.equal(a.type, 'collect');
assert.equal(a.tracking, 'JJD0002212130249255');
assert.equal(a.carrier, 'InPost');
assert.equal(a.code, '123456');
assert.equal(a.until, '2026-12-05');
assert.equal(a.place, 'InPost Locker - Corner Shop SO14 0AA Southampton');
assert.equal(a.where, 'To the left hand side of entrance');
assert.ok(!JSON.stringify(a).includes('7000000000'), 'the phone number is never kept');

// Relay shop.
const relay = 'Your Vinted order *is ready for collection 🎉* *Tracking no:* RELRVVZ07ZEC Dear Sam, Your Vinted order is ready to collect from Lodge Road Convenience store. Collect by 2nd December 2026 Show this QR code to the staff when collecting your order. Lodge Road Convenience store 48 Lodge Road Southampton Having issues with your QR code? Staff at the pickup location can manually enter your parcel ID PRET3GX5J94K-261226 Track my delivery';
const b = courierEvent('Your Vinted parcel is ready for pickup!', relay, '2026-11-26T16:23:53Z', 'relaytech.co');
assert.equal(b.type, 'collect');
assert.equal(b.tracking, 'RELRVVZ07ZEC');
assert.equal(b.carrier, 'Relay');
assert.equal(b.code, 'PRET3GX5J94K-261226');
assert.equal(b.until, '2026-12-02');
assert.equal(b.place, 'Lodge Road Convenience store 48 Lodge Road Southampton');

// A collect-by date in January, from a December email, is next year.
assert.equal(collectDetails('Collect by Monday 4 Jan', '2026-12-30T10:00:00Z').until, '2027-01-04');
// Seller-side "ready for your buyer to collect" is not a parcel for you.
assert.notEqual(courierEvent('Your parcel is ready for them to collect', 'Your parcel is ready for them to collect JJD0002212130249255', '2026-12-02T10:00:00Z', 'relay.vinted.com')?.type, 'collect');

// Relay is a trusted sender only with a DMARC pass.
assert.equal(verifiedSender('Relay <notifications@relaytech.co>', 'mx.google.com; dmarc=pass (p=NONE) header.from=relaytech.co'), 'relaytech.co');
assert.equal(verifiedSender('Relay <notifications@relaytech.co>', 'mx.google.com; dmarc=fail header.from=relaytech.co'), null);

// The push says where and by when.
assert.deepEqual(eventCopy([a]), {title: 'Ready to collect', body: 'At InPost Locker - Corner Shop SO14 0AA Southampton, by Sat 5 Dec. Tap for the QR code.'});
console.log('collect ok');

// Which mailbox an email went to (tells several Vinted accounts apart).
const {recipientOf, withInbox} = await import('../worker/gmail.js');
assert.equal(recipientOf('Sam Seller <Sam.Second@Example.com>'), 'sam.second@example.com');
assert.equal(recipientOf('other@example.com, x@y.z'), 'other@example.com');
assert.equal(recipientOf('not an address'), '');
assert.deepEqual(withInbox({id: 'a'}, 'B@x.com'), {id: 'a', inbox: 'b@x.com'});
assert.equal(withInbox(null, 'b@x.com'), null);
console.log('inbox ok');
