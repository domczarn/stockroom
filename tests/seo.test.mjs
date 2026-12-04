import test from 'node:test';
import assert from 'node:assert/strict';
import {environment} from './support.mjs';
import app from '../dist/server/app.js';
import {resaleStats, renderStats} from '../worker/datapage.js';

const get = (path, env = environment()) => app.fetch(new Request('https://stockroom.bookednpaid.com' + path), env);
const ld = html => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
const SLUGS = ['vinted-profit-tracker', 'vinted-spreadsheet', 'vinted-profit-calculator', 'vinted-tax-uk', 'reselling-app', 'chrome-extension', 'guides', 'vinted-reselling-data'];

test('guides: indexable pages with one canonical URL, unique titles and valid structured data', async () => {
  const titles = new Set();
  for (const slug of SLUGS) {
    const res = await get('/' + slug);
    assert.equal(res.status, 200, slug);
    assert.equal(res.headers.get('x-robots-tag'), null);
    assert.match(res.headers.get('cache-control'), /public/);
    const html = await res.text();
    assert.match(html, new RegExp('<link rel="canonical" href="https://stockroom.bookednpaid.com/' + slug + '">'));
    const title = html.match(/<title>([^<]+)<\/title>/)[1];
    assert.ok(title.length <= 70, slug + ' title too long: ' + title.length);
    assert.ok(!titles.has(title)); titles.add(title);
    const desc = html.match(/<meta name="description" content="([^"]+)"/)[1];
    assert.ok(desc.length >= 70 && desc.length <= 170, slug + ' description length ' + desc.length);
    assert.equal((html.match(/<h1>/g) || []).length, 1, slug + ' needs exactly one h1');
    assert.doesNotMatch(html, /—/, slug + ' has an em dash');
    const types = ld(html).flatMap(d => d['@graph'].map(n => n['@type']));
    assert.ok(types.includes('Organization') && types.includes('SoftwareApplication') && types.includes('BreadcrumbList'), slug);
  }
  assert.equal((await get('/vinted-tax-uk/')).status, 301);
  assert.equal((await get('/not-a-guide')).status, 404);
});

test('robots.txt, sitemap.xml and llms.txt cover every guide', async () => {
  const robots = await (await get('/robots.txt')).text();
  assert.match(robots, /Sitemap: https:\/\/stockroom\.bookednpaid\.com\/sitemap\.xml/);
  assert.match(robots, /Disallow: \/api\//);
  const sitemap = await (await get('/sitemap.xml')).text();
  for (const slug of SLUGS) assert.match(sitemap, new RegExp('<loc>https://stockroom.bookednpaid.com/' + slug + '</loc>'));
  const llms = await get('/llms.txt');
  assert.match(llms.headers.get('content-type'), /text\/plain/);
  const body = await llms.text();
  assert.match(body, /^# Booked & Paid Stockroom/);
  assert.match(body, /vinted-tax-uk/);
});

test('landing page: canonical, social image and FAQ structured data', async () => {
  const html = await (await get('/')).text();
  assert.match(html, /<link rel="canonical" href="https:\/\/stockroom\.bookednpaid\.com\/">/);
  assert.match(html, /og:image" content="https:\/\/stockroom\.bookednpaid\.com\/og-image\.png"/);
  const graph = ld(html)[0]['@graph'];
  const faq = graph.find(n => n['@type'] === 'FAQPage');
  assert.ok(faq.mainEntity.length >= 6);
  assert.ok(faq.mainEntity.every(q => q.name && q.acceptedAnswer.text && !/<|&amp;/.test(q.acceptedAnswer.text)));
  assert.match(html, /href="\/vinted-tax-uk"/);
});

test('live reselling data: medians from real sales, refunds left out, nothing shown under 10 sales', async () => {
  const items = [], trades = [];
  for (let n = 0; n < 12; n++) {
    const id = String(n + 1).padStart(4, '0');
    items.push({id, name: 'Piece ' + n, brand: n < 4 ? 'Nike' : n < 8 ? 'Polo Ralph Lauren' : 'Levi’s', cost: 5, status: 'Sold', purchasedAt: '2026-09-01', listedAt: '2026-09-02'});
    trades.push({itemId: id, amount: 20 + n, cost: 5, soldAt: '2026-09-' + String(3 + n).padStart(2, '0'), refunds: n === 11 ? [{amount: 31}] : [], ...(n === 0 ? {extraCost: 3} : {})});
  }
  items.push({id: '0099', name: 'Unsold', cost: 4, status: 'In Stock', purchasedAt: '2026-10-01'});
  const s = resaleStats({items, trades}, new Date('2026-12-04T12:00:00Z'));
  assert.equal(s.enough, true); assert.equal(s.sales, 11);
  assert.equal(s.medianDays, 6); assert.equal(s.within30, 1);
  assert.equal(Math.round(s.sellThrough * 100), 92);
  assert.equal(s.medianMargin, 0.8); assert.equal(s.medianMultiple, 5);
  assert.deepEqual(s.brands.map(b => b.name), ['Levi’s', 'Polo Ralph Lauren', 'Nike']);
  const html = renderStats(s);
  assert.match(html, /From <b>11 sales<\/b>/); assert.doesNotMatch(html, /£/);
  const few = resaleStats({items, trades: trades.slice(0, 5)});
  assert.equal(few.enough, false); assert.match(renderStats(few), /Not enough sales yet/);
  const page = await (await get('/vinted-reselling-data')).text();
  assert.match(page, /Not enough sales yet|The numbers right now/);
  assert.doesNotMatch(page, /<!--live-data-->/);
});
