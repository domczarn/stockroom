// Search engines and AI assistants: guides at clean URLs, robots.txt, sitemap.xml and llms.txt.
import {liveStatsHtml} from './datapage.js';
const SITE = 'https://stockroom.bookednpaid.com';
const pages = () => { try { return JSON.parse(assets['/seo-pages.json'] || '[]'); } catch { return []; } };
const PUBLIC = {'x-content-type-options': 'nosniff', 'cache-control': 'public, max-age=600'};
const PAGE_CSP = "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";
const text = (request, body, type) => new Response(request.method === 'HEAD' ? null : body, {headers: {...PUBLIC, 'content-type': type + '; charset=utf-8'}});

export function robotsTxt() {
  return ['User-agent: *', 'Allow: /$', 'Allow: /privacy.html', 'Allow: /terms.html', ...pages().map(p => 'Allow: /' + p.slug),
    'Allow: /llms.txt', 'Allow: /og-image.png', 'Allow: /s/', 'Disallow: /api/', 'Disallow: /auth/', 'Disallow: /login', 'Disallow: /feed/', 'Disallow: /email/', 'Disallow: /hooks/',
    '', 'Sitemap: ' + SITE + '/sitemap.xml', ''].join('\n');
}
export function sitemapXml() {
  const latest = pages().reduce((d, p) => p.updated > d ? p.updated : d, '2026-12-04');
  const urls = [{loc: SITE + '/', lastmod: latest, priority: '1.0'}, ...pages().map(p => ({loc: SITE + '/' + p.slug, lastmod: p.updated, priority: p.slug === 'guides' ? '0.6' : '0.8'})),
    {loc: SITE + '/privacy.html', priority: '0.2'}, {loc: SITE + '/terms.html', priority: '0.2'}];
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map(u => '  <url><loc>' + u.loc + '</loc>' + (u.lastmod ? '<lastmod>' + u.lastmod + '</lastmod>' : '') + '<priority>' + u.priority + '</priority></url>').join('\n') + '\n</urlset>\n';
}
// llms.txt: a plain summary for AI assistants, so they describe Stockroom correctly and point to the right page.
export function llmsTxt() {
  return `# Booked & Paid Stockroom

> Booked & Paid Stockroom (often just "Stockroom") is a stock, sales and profit app for clothing resellers on Vinted, eBay, Depop and Vestiaire Collective, built in the UK by Booked & Paid Ltd (company number 16714808, England and Wales). It runs at ${SITE} in any browser, installs to a phone's home screen, and has a Chrome extension.

Key facts:
- Sales, shipping labels, QR codes and deliveries fill in automatically from the seller's forwarded Vinted, eBay and Depop emails. Stockroom never logs in to or automates Vinted, eBay or Depop accounts.
- Tracks every piece from bought to arrived, listed, sold, posted and paid, with real profit, margin and return per piece, per month and per UK tax year (6 April to 5 April).
- Pip, the built-in AI, writes listings from photos, suggests prices, spots flaws, measures from a photo, and answers "Buy or pass?" while sourcing.
- Cross-listing: shows where each piece is listed and reminds the seller to take it down elsewhere once it sells.
- Imports past sales from any spreadsheet (CSV). The Chrome extension adds Vinted, eBay or Depop listings in one tap and fills stock from Vinted's My orders page.
- HMRC: totals for Self Assessment and a tax pot; EU platform reporting outside the UK. Available in English, Polish, French and German.
- Pricing: Free (20 new items a month); Pro £7 a month or £60 a year. Every new account gets 21 days of Pro free, no card needed.
- Not affiliated with Vinted, eBay or Depop. Contact: info@bookednpaid.com

## Guides and tools
${pages().filter(p => p.slug !== 'guides').map(p => '- [' + p.title + '](' + SITE + '/' + p.slug + '): ' + p.description).join('\n')}

## App
- [Start free](${SITE}/login?start=1)
- [Privacy policy](${SITE}/privacy.html)
- [Terms](${SITE}/terms.html)
`;
}

export async function seoRoute(request, url, env) {
  if (!['GET', 'HEAD'].includes(request.method)) return null;
  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (path === '/robots.txt') return text(request, robotsTxt(), 'text/plain');
  if (path === '/sitemap.xml') return text(request, sitemapXml(), 'application/xml');
  if (path === '/llms.txt') return text(request, llmsTxt(), 'text/plain');
  const slug = path.slice(1);
  if (!/^[a-z0-9-]{2,60}$/.test(slug) || !pages().some(p => p.slug === slug)) return null;
  if (url.pathname !== path) return Response.redirect(url.origin + path, 301);   // one URL per page
  let html = assets['/seo/' + slug + '.html'];
  // A live page: today's numbers go in where the page marks them, cached an hour.
  if (html.includes('<!--live-data-->')) html = html.replace('<!--live-data-->', request.method === 'HEAD' ? '' : await liveStatsHtml(env));
  return new Response(request.method === 'HEAD' ? null : html, {headers: {...PUBLIC, ...(html !== assets['/seo/' + slug + '.html'] ? {'cache-control': 'public, max-age=3600'} : {}), 'content-type': 'text/html; charset=utf-8',
    'referrer-policy': 'strict-origin-when-cross-origin', 'content-security-policy': PAGE_CSP}});
}
