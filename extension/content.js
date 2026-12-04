'use strict';
// Stockroom for Vinted: a button on Vinted item pages. Tap it and the piece goes to your Stockroom, either as
// something you're selling (with its link and price) or something you just bought. On My orders, a bar sends the
// orders you've scrolled to (bought or sold) to Stockroom in one go. It only reads the page you're on when you tap.
// It never clicks, scrolls, posts or messages anything on Vinted.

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

  function readItem() {
    const p = productJson() || {};
    const offers = Array.isArray(p.offers) ? p.offers[0] : p.offers || {};
    const images = [].concat(p.image || []).map(x => typeof x === 'string' ? x : x?.url).filter(Boolean);
    if (!images.length) { const og = meta('og:image'); if (og) images.push(og); }
    for (const img of document.querySelectorAll('img[src*="vinted.net"]')) {
      if (images.length >= 4) break;
      const src = img.currentSrc || img.src;
      if (src && !images.includes(src) && img.naturalWidth >= 300) images.push(src);
    }
    const brand = clean(typeof p.brand === 'string' ? p.brand : p.brand?.name) || detail('brand');
    return {
      url: location.origin + location.pathname,
      name: clean(p.name || meta('og:title')).replace(/\s*\|\s*Vinted.*$/i, '').slice(0, 120),
      brand: brand.slice(0, 60),
      size: detail('size').slice(0, 30),
      condition: detail('condition').slice(0, 40),
      color: detail('color').slice(0, 30),
      price: money(offers.price || meta('product:price:amount') || meta('og:price:amount')),
      currency: clean(offers.priceCurrency || meta('product:price:currency')).slice(0, 3),
      description: clean(p.description || meta('og:description')).slice(0, 2000),
      photos: images.slice(0, 4)
    };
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
  const onOrders = () => /^\/my_orders\/?$/.test(location.pathname);
  const orderSide = () => /order_type=sold/.test(location.search) ? 'sold' : 'bought';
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

  const sync = () => { host.hidden = !/\/items\/\d+/.test(location.pathname); bar.hidden = !onOrders(); paintBar(); };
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
    const item = readItem();
    if (!item.name) { b.querySelector('small').textContent = 'Couldn’t read this page. Wait for it to load and try again.'; return; }
    b.disabled = true; b.querySelector('small').textContent = 'Opening Stockroom…';
    chrome.runtime.sendMessage({type: 'stockroom-add', mode: b.dataset.sr, item}, () => {
      b.disabled = false; menu.hidden = true; fab.setAttribute('aria-expanded', 'false');
      b.querySelector('small').textContent = b.dataset.sr === 'selling' ? 'Adds it as live stock with this link and price' : 'Adds it as arriving, with what you paid';
    });
  });
})();
