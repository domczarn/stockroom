// Public, indexable pages for search: guides and free tools under clean URLs (/vinted-tax-uk etc.).
// Each web/seo/<slug>.html starts with <!--{json}--> (title, description, h1, lead, faq) then its body.
import {readFile, readdir} from 'node:fs/promises';
export const SITE = 'https://stockroom.bookednpaid.com';
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const strip = s => String(s).replace(/<[^>]+>/g, '');
export const ORG = {'@type': 'Organization', '@id': SITE + '/#org', name: 'Booked & Paid Ltd', url: SITE, logo: SITE + '/apple-touch-icon.png', email: 'info@bookednpaid.com',
  identifier: '16714808', foundingLocation: 'England, United Kingdom', brand: {'@type': 'Brand', name: 'Booked & Paid Stockroom'}};
export const APP = {'@type': 'SoftwareApplication', '@id': SITE + '/#app', name: 'Booked & Paid Stockroom', alternateName: ['Stockroom', 'Stockroom app'], url: SITE,
  applicationCategory: 'BusinessApplication', operatingSystem: 'Web, iOS, Android, Chrome', publisher: {'@id': SITE + '/#org'}, image: SITE + '/og-image.png',
  description: 'Stock, sales and profit app for Vinted, eBay and Depop resellers in the UK and Europe. Sales fill in from your emails; Pip, the built-in AI, writes listings and prices stock.',
  offers: [{'@type': 'Offer', name: 'Free', price: '0', priceCurrency: 'GBP'}, {'@type': 'Offer', name: 'Pro (monthly)', price: '7', priceCurrency: 'GBP'}, {'@type': 'Offer', name: 'Pro (yearly)', price: '60', priceCurrency: 'GBP'}]};

export async function seoPages() {
  const names = (await readdir('web/seo')).filter(n => n.endsWith('.html')).sort();
  const pages = [];
  for (const name of names) {
    const raw = await readFile('web/seo/' + name, 'utf8');
    const m = raw.match(/^<!--(\{[\s\S]*?\})-->\n?/);
    if (!m) throw new Error('web/seo/' + name + ' needs a <!--{json}--> header');
    pages.push({...JSON.parse(m[1]), body: raw.slice(m[0].length)});
  }
  return pages;
}

const NAV = [['/reselling-app', 'Features'], ['/vinted-profit-calculator', 'Profit calculator'], ['/vinted-tax-uk', 'Tax guide'], ['/guides', 'All guides']];
export function footerLinks() {
  return '<nav class="foot-guides" aria-label="Guides"><a href="/vinted-profit-tracker">Vinted profit tracker</a><a href="/vinted-profit-calculator">Profit calculator</a><a href="/vinted-spreadsheet">Free Vinted spreadsheet</a><a href="/vinted-tax-uk">Vinted tax UK</a><a href="/reselling-app">Reselling app</a><a href="/chrome-extension">Chrome extension</a><a href="/vinted-reselling-data">Real reselling data</a></nav>';
}

export function renderPage(p, all) {
  const url = SITE + '/' + p.slug;
  const date = new Date(p.updated + 'T12:00:00Z').toLocaleDateString('en-GB', {day: 'numeric', month: 'long', year: 'numeric'});
  const graph = [ORG, APP,
    {'@type': p.hub ? 'CollectionPage' : 'Article', '@id': url + '#page', headline: p.h1, name: p.title, description: p.description, url, inLanguage: 'en-GB',
      dateModified: p.updated, datePublished: p.published || p.updated, author: {'@id': SITE + '/#org'}, publisher: {'@id': SITE + '/#org'}, about: {'@id': SITE + '/#app'}, image: SITE + '/og-image.png'},
    {'@type': 'BreadcrumbList', itemListElement: [{'@type': 'ListItem', position: 1, name: 'Stockroom', item: SITE + '/'}, ...(p.hub ? [] : [{'@type': 'ListItem', position: 2, name: 'Guides', item: SITE + '/guides'}]), {'@type': 'ListItem', position: p.hub ? 2 : 3, name: p.h1, item: url}]}];
  if (p.faq?.length) graph.push({'@type': 'FAQPage', mainEntity: p.faq.map(([q, a]) => ({'@type': 'Question', name: q, acceptedAnswer: {'@type': 'Answer', text: a}}))});
  if (p.calc) graph.push({'@type': 'WebApplication', name: 'Vinted profit calculator', url, applicationCategory: 'FinanceApplication', operatingSystem: 'Any', offers: {'@type': 'Offer', price: '0', priceCurrency: 'GBP'}, publisher: {'@id': SITE + '/#org'}});
  const related = all.filter(o => o.slug !== p.slug && !o.hub).slice(0, 4);
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0b0b0e">
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.description)}">
<link rel="canonical" href="${url}">
<meta name="robots" content="index,follow,max-image-preview:large">
<meta property="og:type" content="article"><meta property="og:site_name" content="Booked &amp; Paid Stockroom"><meta property="og:locale" content="en_GB">
<meta property="og:title" content="${esc(p.title)}"><meta property="og:description" content="${esc(p.description)}"><meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/og-image.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(p.title)}"><meta name="twitter:description" content="${esc(p.description)}"><meta name="twitter:image" content="${SITE}/og-image.png">
<link rel="icon" type="image/svg+xml" href="/icon.svg"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preload" href="/geist.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/seo.css">
<script type="application/ld+json">${JSON.stringify({'@context': 'https://schema.org', '@graph': graph}).replace(/</g, '\\u003c')}</script>
</head>
<body>
<header class="s-nav"><a class="s-logo" href="/"><img src="/pip-orb.svg" alt="" width="30" height="30"><span><small>Booked &amp; Paid</small><b>Stockroom</b></span></a>
<nav aria-label="Main">${NAV.map(([h, t]) => `<a href="${h}"${h === '/' + p.slug ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav>
<a class="btn" href="/login?start=1">Start free</a></header>
<main class="s-main">
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Stockroom</a>${p.hub ? '' : ' › <a href="/guides">Guides</a>'} › <span>${esc(p.h1)}</span></nav>
<article>
<h1>${esc(p.h1)}</h1>
<p class="lead">${p.lead}</p>
<p class="meta">By Booked &amp; Paid · Updated <time datetime="${p.updated}">${date}</time></p>
${p.body}
${p.faq?.length ? `<section class="s-faq"><h2>Questions</h2>${p.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</section>` : ''}
</article>
<aside class="s-cta"><img src="/pip-orb.svg" alt="" width="72" height="72"><div><h2>Track every sale without typing</h2><p>Stockroom fills in your Vinted sales from your emails and works out your real profit. Free to start, 21 days of Pro free.</p></div><a class="btn big" href="/login?start=1">Start free</a></aside>
${related.length ? `<section class="s-related"><h2>Keep reading</h2><div class="hub">${related.map(o => `<a href="/${o.slug}"><b>${esc(o.h1)}</b><span>${esc(o.description)}</span></a>`).join('')}</div></section>` : ''}
</main>
<footer class="s-foot"><div><b>Booked &amp; Paid Stockroom</b><small>Booked &amp; Paid Ltd · Company number 16714808 · Registered in England and Wales. Not affiliated with Vinted, eBay or Depop.</small></div>
${footerLinks()}
<nav><a href="/privacy.html">Privacy</a><a href="/terms.html">Terms</a><a href="mailto:info@bookednpaid.com">Contact</a></nav></footer>
${p.calc ? '<script src="/seo-calc.js" defer></script>' : ''}
</body>
</html>`;
}

// Landing page extras: canonical, social cards, structured data (FAQ read from its own <details>).
export function enrichLanding(html) {
  const faq = [...html.matchAll(/<details[^>]*><summary>([\s\S]*?)<\/summary><p>([\s\S]*?)<\/p><\/details>/g)].map(([, q, a]) => ({'@type': 'Question', name: strip(q).replace(/&amp;/g, '&'), acceptedAnswer: {'@type': 'Answer', text: strip(a).replace(/&amp;/g, '&')}}));
  const graph = [ORG, APP, {'@type': 'WebSite', '@id': SITE + '/#site', name: 'Booked & Paid Stockroom', alternateName: 'Stockroom', url: SITE + '/', publisher: {'@id': SITE + '/#org'}, inLanguage: 'en-GB'},
    ...(faq.length ? [{'@type': 'FAQPage', mainEntity: faq}] : [])];
  const head = `<link rel="canonical" href="${SITE}/">
<meta name="robots" content="index,follow,max-image-preview:large">
<meta property="og:type" content="website"><meta property="og:site_name" content="Booked &amp; Paid Stockroom"><meta property="og:locale" content="en_GB"><meta property="og:url" content="${SITE}/">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${SITE}/og-image.png">
<script type="application/ld+json">${JSON.stringify({'@context': 'https://schema.org', '@graph': graph}).replace(/</g, '\\u003c')}</script>
</head>`;
  return html.replace('content="https://stockroom.bookednpaid.com/apple-touch-icon.png"', 'content="' + SITE + '/og-image.png"').replace('</head>', head)
    .replace('<footer class="foot">', '<footer class="foot">' + footerLinks());
}
