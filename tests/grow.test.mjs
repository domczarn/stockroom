import test from 'node:test';
import assert from 'node:assert/strict';
import {soldPieces, buildIndex, garmentType, formatMeasurements, MIN_SALES, MIN_SELLERS} from '../worker/grow.js';
import {validateWorkspace} from '../worker/security.js';

const ws = (sales) => ({items: sales.map((s, i) => ({id: String(i), name: s.name, brand: s.brand, status: 'Sold', cost: 5})),
  trades: sales.map((s, i) => ({itemId: String(i), amount: s.price, refunds: s.refund ? [{amount: s.refund}] : [], soldAt: '2026-11-10', listedAt: '2026-11-01'}))});

test('garmentType reads the item type from name or garment', () => {
  assert.equal(garmentType({name: 'M - Qzip - Black'}), 'Quarter zip');
  assert.equal(garmentType({name: 'Nike thing', garment: 'Hoodie'}), 'Hoodie');
  assert.equal(garmentType({name: 'Mystery'}), '');
});

test('soldPieces nets refunds and reads days to sell', () => {
  const pieces = soldPieces(ws([{name: 'Ralph Lauren quarter zip', brand: 'Ralph Lauren', price: 30, refund: 5}]));
  assert.deepEqual(pieces[0], {brand: 'ralph lauren', label: 'Ralph Lauren', type: 'Quarter zip', price: 25, days: 9});
});

test('buildIndex only publishes groups with enough sales and sellers', () => {
  const seller = (owner, n, price) => ({owner, pieces: Array.from({length: n}, () => ({brand: 'nike', label: 'Nike', type: 'Hoodie', price, days: 5}))});
  assert.equal(buildIndex([seller('a', 10, 20), seller('b', 10, 22)]).length, 0, 'two sellers is not enough');
  const rows = buildIndex([seller('a', 2, 20), seller('b', 2, 24), seller('c', 1, 30)]);
  const brandType = rows.find(r => r.key === 'nike|Hoodie');
  assert.ok(brandType, 'published at 5 sales from 3 sellers');
  assert.equal(brandType.n, MIN_SALES);
  assert.equal(brandType.sellers, MIN_SELLERS);
  assert.equal(brandType.median, 24);
  assert.equal(brandType.label, 'Nike');
});

test('formatMeasurements gives cm and inches', () => {
  assert.equal(formatMeasurements({pitToPit: 54, length: 70}), 'Pit to pit 54 cm (21.5 in), Length 70 cm (27.5 in)');
  assert.equal(formatMeasurements({}), '');
});

test('validateWorkspace accepts sourcing trips and rejects bad links', () => {
  const base = () => ({items: [{id: '1', name: 'Jacket', cost: 5, status: 'In Stock', price: null, sale: null, refund: null, sourcingRunId: 'r1'}], sales: [], expenses: [], sources: [], research: [],
    sourcingRuns: [{id: 'r1', place: 'BHF Ringwood', kind: 'Charity shop', date: '2026-11-20', spend: 12, miles: 8, minutes: 60, notes: ''}]});
  assert.ok(validateWorkspace(base(), 'owner'));
  const missing = base(); missing.items[0].sourcingRunId = 'nope';
  assert.throws(() => validateWorkspace(missing, 'owner'), /Sourcing trip could not be found/);
  const badKind = base(); badKind.sourcingRuns[0].kind = 'Heist';
  assert.throws(() => validateWorkspace(badKind, 'owner'), /Invalid sourcing trip/);
});

test('listingGaps suggests what to add', async () => {
  const {listingGaps} = await import('../worker/vision.js');
  assert.deepEqual(listingGaps({Name: 'Nike hoodie', Brand: 'Nike'}, true), ['the size', 'the condition', 'the colour']);
  assert.deepEqual(listingGaps({Name: 'Thing', Brand: 'Nike', Size: 'M', Condition: 'Good', Colour: 'Black', Measurements: 'x'}, false), ['a cover photo', 'the item type']);
});

test('Tell Pip only keeps valid changes to real in-stock items', async () => {
  const {cleanActions} = await import('../worker/pipplus.js');
  const out = cleanActions([
    {type: 'mark_sold', itemId: '0001', amount: '25', buyer: 'fred', date: '2026-11-22'},
    {type: 'mark_sold', itemId: '9999', amount: 10},
    {type: 'set_price', itemId: '0001', price: 19.5},
    {type: 'add_item', name: 'Nike jumper', cost: 4, quantity: 3, date: '2030-01-01', place: 'BHF'},
    {type: 'add_item', name: 'No cost'},
    {type: 'delete_everything'},
    {type: 'log_expense', description: 'Mailing bags', amount: 4.5, category: 'Packaging', date: '2026-11-23'}
  ], new Set(['0001']), '2026-11-23');
  assert.deepEqual(out.map(a => a.type), ['mark_sold', 'set_price', 'add_item', 'log_expense']);
  assert.equal(out[0].amount, 25);
  assert.equal(out[2].purchasedAt, '2026-11-23', 'future dates are pulled back to today');
  assert.equal(out[2].quantity, 3);
});

test('Instagram handles are cleaned and validated', async () => {
  const {instagramHandle} = await import('../worker/social.js');
  assert.equal(instagramHandle('@Dom.Resells'), 'dom.resells');
  assert.equal(instagramHandle('https://www.instagram.com/vintage_rail/?hl=en'), 'vintage_rail');
  assert.equal(instagramHandle('bad handle'), null);
  assert.equal(instagramHandle('two..dots'), null);
  assert.equal(instagramHandle('.leadingdot'), null);
});

test('shipping QR codes must be an image or this account’s stored media', () => {
  const base = qr => ({items: [{id: '1', name: 'Jacket', cost: 5, status: 'In Stock', price: null, sale: null, refund: null, shipQr: qr}], sales: [], expenses: [], sources: [], research: []});
  assert.ok(validateWorkspace(base('data:image/png;base64,iVBORw0KGgo='), 'owner'));
  assert.ok(validateWorkspace(base('/api/media/owner/123e4567-e89b-12d3-a456-426614174000'), 'owner'));
  assert.ok(validateWorkspace(base(''), 'owner'));
  assert.throws(() => validateWorkspace(base('/api/media/someone-else/123e4567-e89b-12d3-a456-426614174000'), 'owner'), /Invalid shipping QR/);
  assert.throws(() => validateWorkspace(base('https://evil.example/qr.png'), 'owner'), /Invalid shipping QR/);
});

test('tracking, label and courier fields are validated', () => {
  const base = extra => ({items: [{id: '1', name: 'Jacket', cost: 5, status: 'In Stock', price: null, sale: null, refund: null, ...extra}], sales: [], expenses: [], sources: [], research: []});
  assert.ok(validateWorkspace(base({shipTracking: 'JJD0002212127199444', shipCarrier: 'InPost', shipCode: '245 824 706', shipLabel: '/api/media/owner/123e4567-e89b-12d3-a456-426614174000', shipPostedAt: '2026-11-20', shipDeliveredAt: '2026-11-22', shipDeadline: '2026-11-25'}), 'owner'));
  assert.throws(() => validateWorkspace(base({shipTracking: 'jjd<script>'}), 'owner'), /tracking/);
  assert.throws(() => validateWorkspace(base({shipLabel: 'https://evil.example/l.pdf'}), 'owner'), /label/);
  assert.throws(() => validateWorkspace(base({shipPostedAt: 'yesterday'}), 'owner'), /shipping date/);
});

test('Pip price needs something to go on', async () => {
  const {priceRoute} = await import('../worker/grow.js');
  const req = body => new Request('https://x/api/pip/price', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
  await assert.rejects(() => priceRoute(req({item: {}}), {DB: {}}, {id: 'u'}), /brand or category/);
});

test('free accounts get a few Pip price checks and Buy or pass scans a day, then Pro', async () => {
  const {environment} = await import('./support.mjs');
  const app = (await import('../dist/server/app.js')).default;
  const env = environment();
  env.ANTHROPIC_API_KEY = 'test'; env.ANTHROPIC_FETCH = async () => new Response(JSON.stringify({content: [{type: 'text', text: '{"low":10,"high":20,"suggested":15,"why":"ok","name":"Tee","brand":"Nike","category":"T-shirt","confidence":"medium"}'}]}), {status: 200});
  const call = (path, body) => app.fetch(new Request('https://x' + path, {method: 'POST', headers: {'content-type': 'application/json', 'oai-authenticated-user-id': 'free-1', 'oai-authenticated-user-email': 'free@example.test'}, body: JSON.stringify(body)}), env);
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await call('/api/pip/price', {item: {brand: 'Nike', garment: 'T-shirt'}})).status);
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 402]);
  const photo = 'data:image/png;base64,' + Buffer.from('fakeimage').toString('base64');
  const scans = [];
  for (let i = 0; i < 4; i++) scans.push((await call('/api/pip/scan', {image: photo, price: 3})).status);
  assert.equal(scans[3], 402);
  assert.ok(scans.slice(0, 3).every(s => s !== 402), scans.join());
});

test('Pip prices for the seller’s own Vinted site and currency; bad markets fall back to the UK', async () => {
  const {environment} = await import('./support.mjs');
  const app = (await import('../dist/server/app.js')).default;
  const env = environment(); let prompt = '';
  env.ANTHROPIC_API_KEY = 'test';
  env.ANTHROPIC_FETCH = async (url, init) => { prompt = JSON.stringify(JSON.parse(init.body).messages); return new Response(JSON.stringify({content: [{type: 'text', text: '{"low":10,"high":20,"suggested":15,"why":"ok"}'}]}), {status: 200}); };
  const call = body => app.fetch(new Request('https://x/api/pip/price', {method: 'POST', headers: {'content-type': 'application/json', 'oai-authenticated-user-id': 'mkt-1', 'oai-authenticated-user-email': 'mkt@example.test'}, body: JSON.stringify(body)}), env);
  assert.equal((await call({item: {brand: 'Nike', garment: 'Hoodie'}, market: {site: 'vinted.fr', currency: 'EUR'}})).status, 200);
  assert.match(prompt, /vinted\.fr/); assert.match(prompt, /in EUR/);
  await call({item: {brand: 'Nike', garment: 'Hoodie'}, market: {site: 'evil.example', currency: 'BTC'}});
  assert.match(prompt, /vinted\.co\.uk/); assert.match(prompt, /in GBP/);
});

test('Vinted links from any Vinted site are accepted, other links are not', async () => {
  const {validateWorkspace} = await import('../worker/security.js');
  const ws = url => ({items: [{id: '1', name: 'Jacket', cost: 5, status: 'In Stock', price: null, sale: null, refund: null, listingUrl: url}], sales: [], expenses: [], sources: [], research: []});
  for (const url of ['https://www.vinted.co.uk/items/123-nike', 'https://www.vinted.fr/items/456', 'https://vinted.de/items/789-x'])
    assert.ok(validateWorkspace(ws(url), 'owner'), url);
  for (const url of ['https://www.vinted.evil.com/items/1', 'https://evil.example/items/1', 'javascript:alert(1)'])
    assert.throws(() => validateWorkspace(ws(url), 'owner'), /Vinted item link/, url);
});
