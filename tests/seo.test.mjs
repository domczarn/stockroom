import test from 'node:test';
import assert from 'node:assert/strict';
import {environment} from './support.mjs';
import app from '../dist/server/app.js';

const get = (path, env = environment()) => app.fetch(new Request('https://stockroom.bookednpaid.com' + path), env);
const ld = html => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
const SLUGS = ['vinted-profit-tracker', 'vinted-spreadsheet', 'vinted-profit-calculator', 'vinted-tax-uk', 'reselling-app', 'chrome-extension', 'guides'];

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
