'use strict';
// Booked & Paid Stockroom: a button on Vinted, eBay and Depop item pages. Tap it and the piece goes to your Stockroom, either as
// something you're selling (with its link and price) or something you just bought. On My orders, a bar sends the
// orders you've scrolled to (bought or sold) to Stockroom in one go. It only reads the page you're on when you tap.
// It never clicks, scrolls, posts or messages anything on Vinted, eBay or Depop.

(() => {
  if (window.__stockroomButton) return;
  window.__stockroomButton = true;

  const LABELS = {
    brand: ['brand', 'marque', 'marke', 'marka', 'marca', 'merk', 'značka', 'prekės ženklas'],
    size: ['size', 'taille', 'größe', 'grösse', 'rozmiar', 'talla', 'taglia', 'maat', 'velikost', 'dydis', 'tamanho'],
    condition: ['condition', 'état', 'zustand', 'stan', 'estado', 'condizioni', 'staat', 'stav', 'būklė'],
    color: ['colour', 'color', 'couleur', 'farbe', 'kolor', 'colore', 'kleur', 'barva', 'spalva', 'cor']
  };
  const clean = v => String(v || '').replace(/\s+/g, ' ').trim();
  // Which site this is, and what counts as an item page there.
  const SITE = /(^|\.)ebay\./.test(location.hostname) ? 'eBay' : /(^|\.)depop\.com$/.test(location.hostname) ? 'Depop' : 'Vinted';
  const ITEM_PATH = {Vinted: /\/items\/\d+/, eBay: /\/itm\/(?:[^/]+\/)?\d{6,}/, Depop: /\/products\/[^/]+/}[SITE];
  const decode = t => { const el = document.createElement('textarea'); el.innerHTML = String(t || ''); return el.value; };
  // eBay's item specifics: <dt>Size</dt><dd>M</dd>.
  function spec(test) {
    for (const dt of document.querySelectorAll('dt')) {
      const label = clean(dt.textContent).toLowerCase().replace(/:$/, '');
      if (label && label.length < 30 && test(label)) { const v = clean(dt.nextElementSibling?.textContent || dt.parentElement?.querySelector('dd')?.textContent); if (v) return v; }
    }
    return '';
  }

  // The structured data most item pages carry (schema.org Product), then Open Graph, then the details list.
  function productJson() {
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const data = JSON.parse(s.textContent);
        const list = Array.isArray(data) ? data : data['@graph'] || [data];
        const p = list.find(x => x && /Product/i.test(String(x['@type'])));
        if (p) return p;
      } catch {}
    }
    return null;
  }
  const meta = name => document.querySelector('meta[property="' + name + '"], meta[name="' + name + '"]')?.content || '';
  // Find a value next to a label like "Brand" / "Size" in the item's details.
  function detail(kind) {
    const words = LABELS[kind];
    const nodes = document.querySelectorAll('[itemprop], dt, span, div, li');
    for (const el of nodes) {
      if (el.children.length > 1) continue;
      const t = clean(el.textContent).toLowerCase().replace(/:$/, '');
      if (!t || t.length > 24 || !words.includes(t)) continue;
      const row = el.closest('dl, li, [class*="details"], [class*="attribute"], div') || el.parentElement;
      const sib = el.nextElementSibling || el.parentElement?.nextElementSibling;
      const val = clean(sib?.textContent || '') || clean(row?.textContent || '').replace(new RegExp('^' + t + ':?', 'i'), '');
      if (val && val.length < 60 && val.toLowerCase() !== t) return val.split('\n')[0];
    }
    return '';
  }
  function money(v) { const n = Number(String(v || '').replace(/[^\d.,]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null; }

  function readItem(mode) {
    const p = productJson() || {};
    const offers = Array.isArray(p.offers) ? p.offers[0] : p.offers || {};
    const images = [].concat(p.image || []).map(x => typeof x === 'string' ? x : x?.url).filter(Boolean);
    if (!images.length) { const og = meta('og:image'); if (og) images.push(og); }
    const imgHost = {Vinted: 'vinted.net', eBay: 'ebayimg.com', Depop: 'depop.com'}[SITE];
    for (const img of document.querySelectorAll('img[src*="' + imgHost + '"]')) {
      if (images.length >= 4) break;
      const src = img.currentSrc || img.src;
      if (src && !images.includes(src) && img.naturalWidth >= 300) images.push(src);
    }
    const ldBrand = clean(decode(typeof p.brand === 'string' ? p.brand : p.brand?.name));
    const item = {
      url: location.origin + location.pathname, platform: SITE,
      name: clean(decode(p.name || meta('og:title'))).replace(/\s*\|\s*(Vinted|eBay|Depop).*$/i, ''),
      brand: ldBrand, size: '', condition: '', color: '',
      price: money(offers.price || meta('product:price:amount') || meta('og:price:amount')),
      currency: clean(offers.priceCurrency || meta('product:price:currency')).slice(0, 3),
      description: clean(decode(p.description || meta('og:description'))),
      photos: images.slice(0, 4)
    };
    if (SITE === 'Vinted') Object.assign(item, {brand: item.brand || detail('brand'), size: detail('size'), condition: detail('condition'), color: detail('color')});
    if (SITE === 'eBay') {
      const id = (location.pathname.match(/\/itm\/(?:[^/]+\/)?(\d{6,})/) || [])[1];
      item.url = location.origin + '/itm/' + id;
      item.name = clean(document.querySelector('.x-item-title__mainTitle, h1')?.textContent) || item.name;
      item.brand = spec(l => l === 'brand') || item.brand;
      item.size = spec(l => l === 'size' || /\bsize\b/.test(l) && !/type|chest|waist|inside/.test(l));
      item.color = spec(l => l === 'colour' || l === 'color' || l === 'main colour');
      item.condition = (spec(l => l === 'condition') || clean(document.querySelector('.x-item-condition-text, .x-item-condition-value')?.textContent)).split(/[:.]/)[0];
      item.description = '';
    }
    if (SITE === 'Depop') {
      item.url = location.origin + location.pathname.replace(/^\/[a-z]{2}\/products\//, '/products/');
      item.name = clean(document.querySelector('h1')?.textContent) || item.name.split(/\n|\.{3}/)[0];
      const attrs = [...document.querySelectorAll('[data-testid="productPrimaryAttributes"] p')].map(e => clean(e.textContent));
      item.size = (attrs.find(a => /^size\s/i.test(a)) || '').replace(/^size\s+/i, '');
      item.condition = (attrs.find(a => /condition$/i.test(a)) || '').replace(/\s*condition$/i, '');
      item.brand = item.brand || attrs.at(-1) || '';
      // Your own listing: the item price, not the buyer's total with fees and postage.
      if (mode === 'selling') {
        const label = [...document.querySelectorAll('p, span, dt')].find(e => !e.children.length && clean(e.textContent) === 'Item price');
        const own = money((label?.nextElementSibling || label?.parentElement?.nextElementSibling)?.textContent);
        if (own) item.price = own;
      }
    }
    return {...item, name: item.name.slice(0, 120), brand: item.brand.slice(0, 60), size: item.size.slice(0, 30), condition: item.condition.slice(0, 40), color: item.color.slice(0, 30), description: item.description.slice(0, 2000)};
  }

  // ---------- The button ----------
  const host = document.createElement('div');
  host.className = 'stockroom-ext';
  host.innerHTML = '<div class="sr-menu" hidden role="menu" aria-label="Send to Stockroom">' +
      '<p class="sr-menu-head">Send to Stockroom</p>' +
      '<button type="button" role="menuitem" data-sr="selling"><b>I’m selling this</b><small>Adds it as live stock with this link and price</small></button>' +
      '<button type="button" role="menuitem" data-sr="bought"><b>I just bought this</b><small>Adds it as arriving, with what you paid</small></button>' +
      '<p class="sr-menu-note">It opens in Stockroom so you can check it before saving.</p>' +
    '</div>' +
    '<button type="button" class="sr-fab" aria-haspopup="menu" aria-expanded="false"><img alt="" src="' + chrome.runtime.getURL('icon-48.png') + '"><span>Stockroom</span></button>';
  document.documentElement.append(host);
  const fab = host.querySelector('.sr-fab'), menu = host.querySelector('.sr-menu');

  // ---------- My orders: send the orders you've scrolled to ----------
  const bar = document.createElement('div');
  bar.className = 'stockroom-ext sr-orders';
  bar.innerHTML = '<img alt="" src="' + chrome.runtime.getURL('icon-48.png') + '"><div class="sr-orders-text"><b></b><small>Scroll down to load older orders first.</small></div>' +
    '<button type="button" class="sr-orders-go">Send to Stockroom</button>';
  document.documentElement.append(bar);
  const onOrders = () => SITE === 'Vinted' && /^\/my_orders\/?$/.test(location.pathname);
  // Vinted can switch between Sold and Bought without changing the address, so read the selected tab as well.
  const orderSide = () => {
    if (/order_type=sold|[?&]type=sold/.test(location.search)) return 'sold';
    if (/order_type=purchased|order_type=bought|[?&]type=(purchased|bought)/.test(location.search)) return 'bought';
    const tab = [...document.querySelectorAll('[role="tab"][aria-selected="true"], [aria-current="page"], [class*="tab"][class*="active"], [class*="selected"]')]
      .map(e => clean(e.textContent).toLowerCase()).find(t => t && t.length < 30 && /\b(sold|bought|purchased|sprzedane|kupione)\b/.test(t));
    return tab && /sold|sprzedane/.test(tab) ? 'sold' : 'bought';
  };
  function readOrders() {
    const out = [];
    for (const a of document.querySelectorAll('a[data-testid="my-orders-item"]')) {
      const id = (String(a.getAttribute('href') || '').match(/\/inbox\/([A-Za-z0-9-]{6,64})/) || [])[1];
      const title = clean(a.querySelector('[data-testid="my-orders-item--title"]')?.textContent);
      const lines = [...a.querySelectorAll('[data-testid="my-orders-item--content"] span')].map(s => clean(s.textContent)).filter(Boolean);
      const price = money(lines.find(l => /\d/.test(l) && /[£€$]|zł|kr|Kč|Ft|lei/.test(l)) || lines[0]);
      const img = a.querySelector('[data-testid="my-orders-item-image--img"]');
      if (id && title && price !== null) out.push({id, title, price, status: lines.at(-1) || '', photo: img?.currentSrc || img?.src || ''});
    }
    return out;
  }
  const barText = bar.querySelector('b'), barGo = bar.querySelector('.sr-orders-go');
  let sending = false;
  function paintBar() {
    if (!onOrders()) return;
    const n = document.querySelectorAll('a[data-testid="my-orders-item"]').length;
    if (!sending) barText.textContent = n ? n + ' ' + (orderSide() === 'sold' ? 'sold' : 'bought') + ' order' + (n === 1 ? '' : 's') + ' loaded' : 'No orders on screen yet';
    barGo.disabled = sending || !n;
  }
  barGo.addEventListener('click', () => {
    const orders = readOrders();
    if (!orders.length) return;
    sending = true; barText.textContent = 'Sending ' + orders.length + ' orders…'; paintBar();
    chrome.runtime.sendMessage({type: 'stockroom-orders', side: orderSide(), orders}, res => {
      sending = false;
      barText.textContent = res?.ok ? 'Sent. Check them in Stockroom.' : 'Couldn’t send. Reload the page and try again.';
      setTimeout(paintBar, 4000);
      barGo.disabled = false;
    });
  });

  const sync = () => { host.hidden = !ITEM_PATH.test(location.pathname); bar.hidden = !onOrders(); paintBar(); };
  setInterval(paintBar, 1000);
  sync();
  // Vinted changes pages without reloading: keep the button only on item pages.
  let last = location.href;
  setInterval(() => { if (location.href !== last) { last = location.href; menu.hidden = true; fab.setAttribute('aria-expanded', 'false'); sync(); } }, 800);

  fab.addEventListener('click', () => { const open = menu.hidden; menu.hidden = !open; fab.setAttribute('aria-expanded', String(open)); if (open) menu.querySelector('button')?.focus(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { menu.hidden = true; fab.setAttribute('aria-expanded', 'false'); fab.focus(); } });
  document.addEventListener('click', e => { if (!host.contains(e.target)) { menu.hidden = true; fab.setAttribute('aria-expanded', 'false'); } });
  menu.addEventListener('click', e => {
    const b = e.target.closest('[data-sr]');
    if (!b) return;
    const item = readItem(b.dataset.sr);
    if (!item.name) { b.querySelector('small').textContent = 'Couldn’t read this page. Wait for it to load and try again.'; return; }
    b.disabled = true; b.querySelector('small').textContent = 'Opening Stockroom…';
    chrome.runtime.sendMessage({type: 'stockroom-add', mode: b.dataset.sr, item}, () => {
      b.disabled = false; menu.hidden = true; fab.setAttribute('aria-expanded', 'false');
      b.querySelector('small').textContent = b.dataset.sr === 'selling' ? 'Adds it as live stock with this link and price' : 'Adds it as arriving, with what you paid';
    });
  });
})();
