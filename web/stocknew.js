'use strict';
// New Stock tab: photos first. Wallet-style QR passes for parcels to post, one row of stage tabs,
// an edge-to-edge photo grid (price, profit, days-listed ring), a "View" bottom sheet for everything else,
// press-and-hold for actions, swipe in list view. Behind a switch until it replaces the classic tab.

const S2_KEY = 'stockroom-stock-v2';
// The only Stock tab now (the classic one has been removed). Kept as a function for older callers.
const s2On = () => true;
function s2Set(on) { try { localStorage.setItem(S2_KEY, on ? 'on' : 'off'); } catch {} render(); scrollTo(0, 0); }

let s2Stage = 'live', s2Fan = false, s2StatsOpen = false, s2Search = false;
let s2Layout = (() => { try { return localStorage.getItem('stockroom-stock-v2-layout') || 'grid'; } catch { return 'grid'; } })();

const S2_STAGES = [['all', 'All'], ['arriving', 'Arriving'], ['tolist', 'To list'], ['live', 'Live'], ['topost', 'To post'], ['sold', 'Sold'], ['returns', 'Returns']];
const S2_SORTS = [['label', 'Label # ↑'], ['label-desc', 'Label # ↓'], ['newest', 'Newest'], ['oldest', 'Oldest'], ['price', 'Price'], ['profit', 'Profit'], ['name', 'A–Z']];

function s2StageOf(item, posting) {
  if (posting.has(item.id)) return 'topost';
  const w = stockWorkflow(item);
  return w === 'photos' || w === 'ready' ? 'tolist' : w === 'listed' ? 'live' : w;   // arriving, sold, returns
}
function s2Days(item) {
  if (item.status !== 'In Stock') return null;
  return daysListed(item) ?? daysUnsold(item);
}
function s2Sort(a, b) {
  const num = x => Number(x.id) || 0;
  switch (sortBy) {
    case 'label-desc': return num(b) - num(a) || String(b.id).localeCompare(String(a.id));
    case 'newest': return String(b.purchasedAt || '').localeCompare(String(a.purchasedAt || ''));
    case 'oldest': return String(a.purchasedAt || '9999').localeCompare(String(b.purchasedAt || '9999'));
    case 'price': return (Number(b.price) || 0) - (Number(a.price) || 0);
    case 'profit': return (profit(b) || 0) - (profit(a) || 0);
    case 'name': return a.name.localeCompare(b.name);
    default: return num(a) - num(b) || String(a.id).localeCompare(String(b.id));
  }
}
function s2Items() {
  const posting = new Set(awaitingPost().map(r => r.item.id)), needle = query.trim().toLowerCase();
  const all = db.items.filter(i => !i.deletedAt);
  const counts = Object.fromEntries(S2_STAGES.map(([k]) => [k, 0]));
  for (const i of all) { counts.all++; counts[s2StageOf(i, posting)]++; }
  const shown = all.filter(i => (s2Stage === 'all' || s2StageOf(i, posting) === s2Stage) &&
    (!stockBrand || stockFacetValue(i, 'brand') === stockBrand) && (!stockLocation || stockFacetValue(i, 'location') === stockLocation) &&
    stockMatchesSearch(i, needle)).sort(s2Sort);
  return {shown, counts};
}

// ---------- Pieces ----------
const s2Icon = {
  search: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg>',
  view: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>',
  chev: '<svg class="s2-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
  qr: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM18 18h3v3"/></svg>',
  photo: '<svg width="34" height="34" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true"><rect x="5" y="7" width="22" height="18" rx="4"/><circle cx="12" cy="13" r="2"/><path d="m6 22 6-5 4 3 4-5 6 7"/></svg>',
};

function s2StatsLine() {
  const active = db.items.filter(i => !i.deletedAt && i.status === 'In Stock'), priced = active.filter(i => Number.isFinite(i.price));
  const cost = total(active, i => i.cost), gain = total(priced, i => profit(i)), pricedCost = total(priced, i => i.cost);
  const days = active.map(s2Days).filter(d => d != null), stale = active.filter(i => (daysListed(i) ?? -1) >= 30).length;
  const tile = (label, value, tone = '') => '<div class="s2-stat"><span>' + label + '</span><b' + (tone ? ' class="' + tone + '"' : '') + '>' + value + '</b></div>';
  return '<button type="button" class="s2-statline" data-s2-stats aria-expanded="' + s2StatsOpen + '"><span><b>' + active.length + '</b> in stock · <b>' + gbp(cost).replace('.00', '') + '</b> in · ' +
      (priced.length ? '<b class="s2-good">' + gbp(gain).replace('.00', '') + '</b> if sold' : 'add prices to see profit') + '</span>' + s2Icon.chev + '</button>' +
    (s2StatsOpen ? '<div class="s2-stats">' + tile('Avg days', days.length ? Math.round(days.reduce((a, b) => a + b, 0) / days.length) : '–') +
      tile('Listed 30+ days', stale, stale ? 's2-warn' : '') + tile('Avg return', pricedCost > 0 ? Math.round(gain / pricedCost * 100) + '%' : '–') + '</div>' : '');
}

function s2Passes() {
  const rows = awaitingPost();
  if (!rows.length || isReadOnly()) return '';
  const short = ship => ship.level === 'urgent' ? (ship.by && ship.by < todayUK() ? 'Late' : 'Today') : Number.isFinite(ship.left) ? ship.left + 'd' : '';
  const cards = rows.slice(0, 8).map(({item, ship}, i) => {
    const photo = (item.photos || []).map(photoUrl).find(Boolean);
    const act = item.shipQr ? 'qrShow' : item.shipLabel ? 'labelShow' : 'qrAdd';
    return '<button type="button" class="s2-pass" data-s2-pass="' + esc(item.id) + '" data-s2-do="' + act + '" style="--i:' + i + '" aria-label="' + esc((item.shipQr ? 'Show QR for ' : 'Add QR for ') + item.name) + '">' +
      (photo ? '<img src="' + esc(photo) + '" alt="" loading="lazy">' : '<span class="s2-pass-ph">' + uiIcon('package', 24) + '</span>') +
      '<span class="s2-pass-text"><b>' + esc(item.name) + '</b><small>' + esc([item.shipCarrier, ship.by ? 'post by ' + dateLabel(ship.by) : ship.label].filter(Boolean).join(' · ')) + '</small></span>' +
      '<span class="s2-pass-end">' + (item.shipQr ? s2Icon.qr : '<span class="s2-pass-add">＋ QR</span>') + (short(ship) ? '<em class="' + (ship.level || 'ok') + '">' + short(ship) + '</em>' : '') + '</span></button>';
  }).join('');
  return '<section class="s2-passes' + (s2Fan ? ' fanned' : '') + '" style="--n:' + Math.min(rows.length, 8) + '" aria-label="Parcels to post">' +
    '<div class="s2-passes-head"><span class="s2-eyebrow">To post · ' + rows.length + '</span>' + (rows.length > 1 ? '<button type="button" class="s2-link" data-s2-fan>' + (s2Fan ? 'Stack' : 'Show all') + '</button>' : '') + '</div>' +
    '<div class="s2-stack">' + cards + '</div></section>';
}

// Why there's no price yet: Pip is on it, or it's waiting for you.
function s2NoPrice(item) {
  const pricing = typeof apSettings === 'function' && apSettings().price && typeof apStopped !== 'undefined' && !apStopped.price && item.status === 'In Stock' &&
    (item.brand || item.garment || String(item.name || '').trim().length >= 4) && typeof apKey === 'function' && item.pipPriceKey !== apKey(item);
  return pricing ? '<span class="s2-pricing">Pip is pricing…</span>' : '<span class="s2-noprice">Add a price</span>';
}
// No photo yet: a swatch in the piece's own colour with its brand, so a grid of new stock is still easy to scan.
const S2_SWATCH = [[/black|charcoal/, '#3a3a44'], [/navy/, '#1f2a4a'], [/white|cream|ivory|ecru/, '#d9d4c8'], [/grey|gray|silver/, '#5b5e66'],
  [/blue|denim/, '#2f5d9c'], [/red|burgundy|maroon/, '#8e2f36'], [/green|khaki|olive/, '#3f5b3c'], [/brown|tan|camel/, '#6b4a33'],
  [/beige|stone|sand/, '#a8977c'], [/pink/, '#b8637e'], [/purple|lilac/, '#5e4a8c'], [/yellow|mustard/, '#a98b2c'], [/orange/, '#b0612b']];
function s2Swatch(item) {
  const c = String(item.color || item.name || '').toLowerCase(), hit = S2_SWATCH.find(([re]) => re.test(c));
  const brand = String(item.brand || '').trim() || String(item.name || '').trim().split(/\s+/).slice(0, 2).join(' ') || 'Piece';
  return '<span class="s2-ph s2-sw' + (hit && ['#d9d4c8', '#a8977c'].includes(hit[1]) ? ' light' : '') + '" style="--sw:' + (hit ? hit[1] : '#34303f') + '">' +
    '<b>' + esc(brand.slice(0, 24)) + '</b><small>' + esc([item.garment, item.size].filter(Boolean).join(' · ') || 'No photo yet') + '</small>' +
    '<i class="s2-sw-cam" aria-hidden="true">' + s2Icon.photo + '</i></span>';
}
function s2Tile(item) {
  const {src} = stockPicture(item), days = s2Days(item), sold = item.status !== 'In Stock';
  const price = sold ? proceeds(item) : item.price, gain = Number.isFinite(price) ? profit(item) : null;
  // Age in plain words ("12 days", "6 wks") rather than a bare "40d"; amber once it's been over a month.
  const ring = days == null ? '' : '<span class="s2-days' + (days > 30 ? ' old' : '') + '" title="In stock ' + days + (days === 1 ? ' day' : ' days') + '">' + (days < 21 ? days + (days === 1 ? ' day' : ' days') : Math.round(days / 7) + ' wks') + '</span>';
  return '<article class="s2-tile" data-s2-id="' + esc(item.id) + '">' + stockSelectionBox(item) +
    '<button type="button" class="s2-open" data-s2-open="' + esc(item.id) + '" aria-label="Open ' + esc(item.name) + '">' +
      (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" decoding="async">' : s2Swatch(item)) + '</button>' +
    (gain != null ? '<span class="s2-pill' + (gain < 0 ? ' neg' : '') + '">' + (gain < 0 ? '−' : '+') + gbp(Math.abs(gain)) + '</span>' : '') +
    '<span class="s2-scrim"><span class="s2-meta"><b>' + (Number.isFinite(price) ? gbp(price) : s2NoPrice(item)) + '</b><small>' + esc(item.name) + '</small></span>' + ring + '</span></article>';
}

function s2Row(item) {
  const {src} = stockPicture(item), days = s2Days(item), sold = item.status !== 'In Stock';
  const price = sold ? proceeds(item) : item.price, gain = Number.isFinite(price) ? profit(item) : null;
  const posting = !sold ? null : awaitingPost().some(r => r.item.id === item.id);
  const right = !sold ? 'Mark sold' : posting ? 'Mark posted' : '', left = sold ? '' : 'Drop price';
  return '<article class="s2-row" data-s2-id="' + esc(item.id) + '" data-right="' + (right ? 1 : '') + '" data-left="' + (left ? 1 : '') + '">' +
    (right ? '<span class="s2-under right">' + uiIcon('tag', 18) + right + '</span>' : '') + (left ? '<span class="s2-under left">' + left + ' ↓</span>' : '') +
    '<div class="s2-row-body">' + stockSelectionBox(item) +
      '<button type="button" class="s2-open s2-row-open" data-s2-open="' + esc(item.id) + '" aria-label="Open ' + esc(item.name) + '">' + (src ? '<img src="' + esc(src) + '" alt="" loading="lazy">' : '<span class="s2-ph small">' + s2Icon.photo + '</span>') + '</button>' +
      '<span class="s2-row-text"><b>' + esc(item.name) + '</b><small' + (days > 30 ? ' class="s2-warn"' : '') + '>#' + esc(item.id) + (days != null ? ' · ' + days + ' days' : sold ? ' · ' + esc(item.status) : '') + '</small></span>' +
      '<span class="s2-row-money"><b>' + (Number.isFinite(price) ? gbp(price).replace('.00', '') : '–') + '</b>' + (gain != null ? '<small class="' + (gain < 0 ? 's2-bad' : 's2-good') + '">' + (gain < 0 ? '−' : '+') + gbp(Math.abs(gain)) + '</small>' : '') + '</span>' +
    '</div></article>';
}

function s2Results() {
  const {shown} = s2Items();
  if (!shown.length) {
    // Brand-new seller: one clear first step instead of an empty grid.
    if (!query && !db.items.some(i => !i.deletedAt) && !isReadOnly()) return '<div class="s2-first stock-empty">' +
      '<span class="s2-first-ico" aria-hidden="true">＋</span><h3>Your stock lives here</h3>' +
      '<p>Add a piece with a photo or a Vinted screenshot. Pip fills in the details and the price.</p>' +
      '<button type="button" class="action" data-s2-add>＋ Add your first item</button>' +
      '<button type="button" class="s2-link" data-tour-open>Or try a 2-minute practice run</button></div>';
    const label = S2_STAGES.find(([k]) => k === s2Stage)?.[1] || '';
    return '<div class="s2-empty">' + (query ? 'Nothing matches “' + esc(query) + '”.' : 'Nothing in ' + esc(label) + ' right now.') +
      (isReadOnly() ? '' : ' <button type="button" class="s2-link" data-s2-add>＋ Add stock</button>') + '</div>';
  }
  return s2Layout === 'list' ? '<div class="s2-list">' + shown.map(s2Row).join('') + '</div>' : '<div class="s2-grid">' + shown.map(s2Tile).join('') + '</div>';
}

function s2Page() {
  const {counts} = s2Items();
  if (!counts[s2Stage] && s2Stage !== 'all') s2Stage = counts.live ? 'live' : 'all';
  const tabs = S2_STAGES.filter(([k]) => k !== 'returns' || counts.returns).map(([k, label]) =>
    '<button type="button" data-s2-stage="' + k + '" aria-pressed="' + (s2Stage === k) + '">' + label + '<span>' + counts[k] + '</span></button>').join('');
  return '<div class="s2">' +
    '<header class="s2-head"><h1>Stock</h1>' +
      '<button type="button" class="s2-round" data-s2-search aria-label="Search stock" aria-expanded="' + s2Search + '">' + s2Icon.search + '</button>' +
      '<button type="button" class="s2-pillbtn" data-s2-view>' + s2Icon.view + 'View</button></header>' +
    (s2Search || query ? '<input id="s2Search" class="s2-search" type="search" placeholder="Search name, brand, size or #" aria-label="Search stock" value="' + esc(query) + '">' : '') +
    s2StatsLine() + s2Passes() + (typeof onTheWayHtml === 'function' ? onTheWayHtml('stock') : '') +
    '<nav class="s2-tabs" aria-label="Stock stages">' + tabs + '</nav>' +
    (selectingStock ? selectionPanel() : '') +
    '<div id="s2Results">' + s2Results() + '</div></div>';
}

// ---------- View sheet and press-and-hold menu ----------
function s2Sheet(html, label) {
  document.querySelector('.s2-sheet-wrap')?.remove();
  const wrap = document.createElement('div');
  wrap.className = 's2-sheet-wrap';
  wrap.innerHTML = '<button type="button" class="s2-scrimbtn" data-s2-close aria-label="Close"></button><div class="s2-sheet" role="dialog" aria-modal="true" aria-label="' + esc(label) + '"><span class="s2-grip" aria-hidden="true"></span>' + html + '</div>';
  document.body.append(wrap);
  requestAnimationFrame(() => wrap.classList.add('open'));
  wrap.querySelector('.s2-sheet button, .s2-sheet select')?.focus({preventScroll: true});
}
function s2CloseSheet() {
  const wrap = document.querySelector('.s2-sheet-wrap');
  if (!wrap) return;
  wrap.classList.remove('open');
  setTimeout(() => wrap.remove(), 220);
}
function s2ViewSheet() {
  const inventory = db.items.filter(i => !i.deletedAt);
  const chip = (attr, value, label, on) => '<button type="button" ' + attr + '="' + value + '" aria-pressed="' + on + '">' + label + '</button>';
  s2Sheet('<h2 class="s2-eyebrow">Sort</h2><div class="s2-chips">' + S2_SORTS.map(([v, l]) => chip('data-s2-sort', v, l, sortBy === v)).join('') + '</div>' +
    '<h2 class="s2-eyebrow">Layout</h2><div class="s2-seg">' + chip('data-s2-layout', 'grid', 'Photo grid', s2Layout === 'grid') + chip('data-s2-layout', 'list', 'List', s2Layout === 'list') + '</div>' +
    '<h2 class="s2-eyebrow">Filter</h2><div class="s2-filters"><label>Brand <select data-s2-brand>' + stockFacetOptions(inventory, 'brand', stockBrand, 'All brands') + '</select></label>' +
      '<label>Location <select data-s2-location>' + stockFacetOptions(inventory, 'location', stockLocation, 'All locations') + '</select></label></div>' +
    (isReadOnly() ? '' : '<h2 class="s2-eyebrow">Tools</h2><div class="s2-tools"><button type="button" class="secondary" data-bulk="toggle">' + (selectingStock ? 'Stop selecting' : 'Select items') + '</button>' +
      tradeButton('lookup', 'Find stock label') + tradeButton('bundleBuy', 'Purchase bundle') + tradeButton('bundleSell', 'Sell bundle') + '</div>') +
    '', 'View options');
}
function s2ActionSheet(item) {
  const id = esc(item.id), w = stockWorkflow(item), order = item.status === 'Sold' && lastTrade(db, item.id);
  const b = (attrs, label, extra = '') => '<button type="button" class="s2-act' + extra + '" ' + attrs + '>' + label + '</button>';
  const acts = [];
  if (item.status === 'In Stock') {
    if (w === 'arriving') acts.push(b('data-stock-receive="' + id + '"', 'Mark received'));
    acts.push(b('data-trade="sale" data-stock-id="' + id + '"', 'Mark sold'));
    if (w === 'photos') acts.push(b('data-stock-add-photos="' + id + '"', 'Add photos'));
    acts.push(b('data-listing="' + id + '"', 'Vinted listing draft'));
    acts.push(b('data-s2-price="' + id + '"', 'Change price'));
  } else if (order && tradeStatus(order) === 'Sold') acts.push(b('data-trade="post" data-stock-id="' + id + '"', 'Mark posted'));
  acts.push(b('data-edit="' + id + '"', 'Edit item'));
  if (!selectingStock) acts.push(b('data-s2-select="' + id + '"', 'Select more'));
  acts.push(b('data-stock-delete="' + id + '"', 'Delete', ' danger'));
  s2Sheet('<div class="s2-act-head"><b>' + esc(item.name) + '</b><small>#' + id + '</small></div><div class="s2-acts">' + acts.join('') + '</div>', 'Actions for ' + item.name);
}

// Open an item: the photo grows into the item sheet where the browser supports it.
function s2OpenItem(id, focusPrice = false) {
  const item = db.items.find(i => i.id === id);
  if (!item) return;
  // "Change price" goes straight to the editor; everything else opens the item page.
  if (focusPrice) { openItem(item); setTimeout(() => { const f = $('form')?.elements?.price; f?.focus(); f?.select?.(); }, 350); return; }
  const img = document.querySelector('.s2 [data-s2-id="' + CSS.escape(id) + '"] .s2-open img');
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches || !img) return s2ItemOpen(id);
  img.style.viewTransitionName = 's2-hero';
  const run = document.startViewTransition(() => {
    img.style.viewTransitionName = '';
    s2ItemOpen(id);
    const hero = document.querySelector('.s2-item .s2-hero-img');
    if (hero) hero.style.viewTransitionName = 's2-hero';
    document.querySelector('.s2-item')?.classList.add('open', 'instant');
  });
  run.finished.finally(() => { const hero = document.querySelector('.s2-item .s2-hero-img'); if (hero) hero.style.viewTransitionName = ''; document.querySelector('.s2-item')?.classList.remove('instant'); });
}

// Run one of the app's existing actions (record sale, show QR, …) by clicking a hidden button that carries its data attributes.
function s2Fire(data) {
  const button = document.createElement('button');
  button.type = 'button'; button.hidden = true;
  Object.assign(button.dataset, data);
  (document.getElementById('view') || document.body).append(button);
  button.click(); button.remove();
}

// ---------- Wiring ----------
function s2Connect() {
  const search = $('s2Search');
  if (search) {
    search.oninput = () => { query = search.value; $('s2Results').innerHTML = s2Results(); if (typeof refreshStockSelection === 'function') refreshStockSelection(); };
    if (s2Search && !query) search.focus({preventScroll: true});
  }
}

let s2Held = null, s2HoldTimer = 0, s2Swipe = null, s2Suppress = false;
document.addEventListener('click', event => {
  const t = event.target;
  if (s2Suppress && t.closest('.s2-tile, .s2-row')) { s2Suppress = false; event.preventDefault(); event.stopPropagation(); return; }
  if (t.closest('[data-s2-close]')) { s2CloseSheet(); return; }
  // Taps inside a sheet run their own action, then the sheet closes.
  if (t.closest('.s2-sheet .s2-act, .s2-sheet .s2-tools button')) setTimeout(s2CloseSheet, 0);
  const pass = t.closest('[data-s2-pass]');
  if (pass) {
    // Stacked: the first tap fans the passes out. Fanned (or only one): open its QR, label or "add QR" with the app's own handlers.
    if (!s2Fan && awaitingPost().length > 1) { s2Fan = true; pass.closest('.s2-passes').classList.add('fanned'); pass.closest('.s2-passes').querySelector('[data-s2-fan]').textContent = 'Stack'; return; }
    s2Fire({[pass.dataset.s2Do]: pass.dataset.s2Pass});
    return;
  }
  if (t.closest('[data-s2-fan]')) { s2Fan = !s2Fan; const box = t.closest('.s2-passes'); box.classList.toggle('fanned', s2Fan); t.textContent = s2Fan ? 'Stack' : 'Show all'; return; }
  if (t.closest('[data-s2-stats]')) { s2StatsOpen = !s2StatsOpen; render(); return; }
  if (t.closest('[data-s2-search]')) { s2Search = !s2Search; if (!s2Search) query = ''; render(); return; }
  if (t.closest('[data-s2-view]')) { s2ViewSheet(); return; }
  if (t.closest('[data-s2-add]')) { openQuickAdd(); return; }
  const stage = t.closest('[data-s2-stage]');
  if (stage) {
    const next = stage.dataset.s2Stage, swap = () => { s2Stage = next; render(); };
    if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(swap); else swap();
    document.querySelector('.s2-tabs [aria-pressed=true]')?.scrollIntoView?.({inline: 'nearest', block: 'nearest'});
    return;
  }
  const sort = t.closest('[data-s2-sort]');
  if (sort) { sortBy = sort.dataset.s2Sort; try { localStorage.setItem('stockroom-sort2', sortBy); } catch {} s2CloseSheet(); render(); return; }
  const layout = t.closest('[data-s2-layout]');
  if (layout) { s2Layout = layout.dataset.s2Layout; try { localStorage.setItem('stockroom-stock-v2-layout', s2Layout); } catch {} s2CloseSheet(); render(); return; }
  const open = t.closest('[data-s2-open]');
  if (open && !selectingStock) { s2OpenItem(open.dataset.s2Open); return; }
  const price = t.closest('[data-s2-price]');
  if (price) { s2CloseSheet(); s2OpenItem(price.dataset.s2Price, true); return; }
  const sel = t.closest('[data-s2-select]');
  if (sel) { s2CloseSheet(); selectingStock = true; selectedStock.add(sel.dataset.s2Select); render(); }
}, true);
document.addEventListener('change', event => {
  const brand = event.target.closest?.('[data-s2-brand]'), loc = event.target.closest?.('[data-s2-location]');
  if (brand) { stockBrand = brand.value; render(); }
  if (loc) { stockLocation = loc.value; render(); }
});
document.addEventListener('keydown', event => { if (event.key === 'Escape') s2CloseSheet(); });

// Press and hold a tile or row for its actions; swipe a list row for the quick action.
document.addEventListener('pointerdown', event => {
  const card = event.target.closest('.s2-tile, .s2-row');
  if (!card || isReadOnly() || selectingStock || event.button > 0) return;
  s2Held = {card, x: event.clientX, y: event.clientY};
  clearTimeout(s2HoldTimer);
  s2HoldTimer = setTimeout(() => {
    const item = db.items.find(i => i.id === card.dataset.s2Id);
    if (!item || !s2Held) return;
    s2Suppress = true; s2Held = null; s2Swipe = null;
    navigator.vibrate?.(12);
    card.classList.add('s2-pressed'); setTimeout(() => card.classList.remove('s2-pressed'), 260);
    s2ActionSheet(item);
  }, 480);
  if (card.classList.contains('s2-row')) s2Swipe = {card, body: card.querySelector('.s2-row-body'), x: event.clientX, y: event.clientY, dx: 0, on: false};
});
document.addEventListener('pointermove', event => {
  if (s2Held && Math.hypot(event.clientX - s2Held.x, event.clientY - s2Held.y) > 10) { clearTimeout(s2HoldTimer); s2Held = null; }
  if (!s2Swipe) return;
  const dx = event.clientX - s2Swipe.x, dy = event.clientY - s2Swipe.y;
  if (!s2Swipe.on) { if (Math.abs(dx) < 10 || Math.abs(dy) > Math.abs(dx)) { if (Math.abs(dy) > 10) s2Swipe = null; return; } s2Swipe.on = true; }
  const allowed = (dx > 0 && s2Swipe.card.dataset.right) || (dx < 0 && s2Swipe.card.dataset.left);
  s2Swipe.dx = allowed ? Math.max(-140, Math.min(140, dx)) : dx / 6;
  s2Swipe.body.style.transform = 'translateX(' + s2Swipe.dx + 'px)';
  s2Swipe.card.classList.toggle('arm', Math.abs(s2Swipe.dx) > 90);
});
function s2Release() {
  clearTimeout(s2HoldTimer); s2Held = null;
  const s = s2Swipe; s2Swipe = null;
  if (!s || !s.on) return;
  s2Suppress = true; setTimeout(() => { s2Suppress = false; }, 50);
  s.body.style.transition = 'transform .25s cubic-bezier(.22,1,.36,1)'; s.body.style.transform = '';
  setTimeout(() => { s.body.style.transition = ''; s.card.classList.remove('arm'); }, 260);
  const item = db.items.find(i => i.id === s.card.dataset.s2Id);
  if (!item || Math.abs(s.dx) < 90) return;
  navigator.vibrate?.(10);
  if (s.dx > 0) s2Fire({trade: item.status === 'In Stock' ? 'sale' : 'post', stockId: item.id});
  else s2OpenItem(item.id, true);
}
document.addEventListener('pointerup', s2Release);
document.addEventListener('pointercancel', s2Release);


// ---------- Item page: what you see when you tap a piece ----------
// Photos you can swipe, where the piece is in its journey, the money, one clear next step. Editing is a tap away.
let s2ItemId = null;
const s2Money = v => Number.isFinite(v) ? gbp(v).replace('.00', '') : '–';
const s2Btn = (fire, label, cls = 'secondary') => '<button type="button" class="' + cls + '" data-s2-fire=\'' + esc(JSON.stringify(fire)) + '\'>' + label + '</button>';

function s2Journey(item, trade) {
  const w = stockWorkflow(item), past = ['sold', 'returns'].includes(w);
  const listedish = past || w === 'listed';
  const steps = [
    ['Bought', item.purchasedAt, true],
    ['Arrived', item.receivedAt, w !== 'arriving'],
    ['Listed', item.listedAt, listedish],
    ['Sold', trade?.soldAt, past],
    ['Posted', trade?.postedAt, !!trade?.postedAt],
    ['Paid', trade?.paidAt, !!trade?.paidAt],
  ];
  const current = steps.findIndex(([, , done]) => !done);
  return '<ol class="s2-journey" style="--done:' + (current < 0 ? steps.length - 1 : Math.max(0, current - 1)) + '">' + steps.map(([label, date, done], i) =>
    '<li class="' + (done ? 'done' : i === current ? 'now' : '') + '"><i aria-hidden="true"></i><b>' + label + '</b><small>' + (date ? esc(dateLabel(date).replace(/ \d{4}$/, '')) : i === current ? 'Next' : '') + '</small></li>').join('') + '</ol>';
}

function s2NextStep(item, trade) {
  if (isReadOnly()) return '';
  const id = item.id, w = stockWorkflow(item), post = awaitingPost().find(r => r.item.id === id);
  const big = (fire, label, hint) => '<div class="s2-next"><button type="button" class="s2-cta" data-s2-fire=\'' + esc(JSON.stringify(fire)) + '\'>' + label + '</button>' + (hint ? '<small>' + hint + '</small>' : '') + '</div>';
  if (post) {
    const qr = item.shipQr ? {qrShow: id} : item.shipLabel ? {labelShow: id} : {qrAdd: id};
    return big(qr, item.shipQr ? 'Show QR code' : item.shipLabel ? 'Show label' : 'Add drop-off QR', post.ship.by ? 'Post by ' + esc(dateLabel(post.ship.by)) : '') +
      '<div class="s2-next-row">' + s2Btn({trade: 'post', stockId: id}, 'Mark posted') + '</div>';
  }
  if (w === 'arriving') return big({stockReceive: id}, 'Mark received', 'Saves today as the day it arrived');
  if (w === 'photos') return big({stockAddPhotos: id}, 'Add photos', 'Photos first, then the listing');
  if (w === 'ready') return big({s2Listed: id}, 'Mark listed on ' + esc(item.platform || 'Vinted'), 'Copy the listing below first');
  if (w === 'listed') return big({trade: 'sale', stockId: id}, 'Record sale', 'Sold it? Log the price and postage');
  return '';
}

function s2ItemHtml(item) {
  const trade = item.status !== 'In Stock' ? lastTrade(db, item.id) : null;
  const own = (item.photos || []).map(photoUrl).filter(Boolean);
  const pics = own.length ? own : (item.referencePhotos || []).map(p => referenceUrl(p.url)).filter(Boolean);
  const sold = item.status !== 'In Stock', price = sold ? proceeds(item) : item.price;
  const gain = Number.isFinite(price) ? profit(item) : null, roi = gain != null && item.cost > 0 ? Math.round(gain / item.cost * 100) : null;
  const days = s2Days(item), listed = daysListed(item);
  const listing = item.listingTitle || item.listingDescription ? {title: item.listingTitle || '', description: item.listingDescription || ''} : buildListing(item);
  const chips = [item.size, item.condition, item.color, item.location && '📍 ' + item.location].filter(Boolean);
  const facts = [
    ['Bought from', [item.purchaseSource, item.bulkOrderId && typeof orderSource === 'function' ? orderSource(item) : ''].filter(Boolean).join(' · ')],
    ['Bought on', item.purchasedAt && dateLabel(item.purchasedAt)],
    ['Paid by', item.paidBy],
    ['Selling on', item.platform || 'Vinted'],
    ['Stored', item.location],
    ['Measurements', item.measurements],
    ['Flaws', item.flaws],
  ].filter(([, v]) => v);
  const id = esc(item.id);
  return '<div class="s2-item-scroll">' +
    '<div class="s2-hero">' +
      (pics.length ? '<div class="s2-gallery" data-s2-gallery>' + pics.map((src, i) => '<button type="button" class="s2-shot" data-s2-zoom="' + i + '" aria-label="View photo ' + (i + 1) + '"><img src="' + esc(src) + '" alt="" ' + (i ? 'loading="lazy"' : 'class="s2-hero-img"') + '></button>').join('') + '</div>' +
        (pics.length > 1 ? '<div class="s2-dots" aria-hidden="true">' + pics.map((_, i) => '<i class="' + (i ? '' : 'on') + '"></i>').join('') + '</div>' : '') +
        (!own.length ? '<span class="s2-ref-note">Seller photos</span>' : '')
        : '<div class="s2-nophoto">' + s2Swatch(item) + '</div>') +
      '<div class="s2-hero-bar"><button type="button" class="s2-glass" data-s2-item-close aria-label="Back to stock"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg></button>' +
        (isReadOnly() ? '' : '<span><button type="button" class="s2-glass wide" data-s2-fire=\'' + esc(JSON.stringify({edit: item.id})) + '\'>Edit</button><button type="button" class="s2-glass" data-s2-item-more aria-label="More actions"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg></button></span>') + '</div>' +
    '</div>' +
    '<div class="s2-item-body">' +
      '<p class="s2-eyebrow">' + esc([item.brand, '#' + item.id].filter(Boolean).join(' · ')) + '</p>' +
      '<h2 class="s2-item-title">' + esc(item.name) + '</h2>' +
      (chips.length ? '<div class="s2-tags">' + chips.map(c => '<span>' + esc(c) + '</span>').join('') + '</div>' : '') +
      '<div class="s2-money">' +
        '<div><span>Paid</span><b>' + s2Money(item.cost) + '</b></div>' +
        '<' + (sold || isReadOnly() ? 'div' : 'button type="button" data-s2-price="' + id + '" aria-label="Change price"') + ' class="s2-money-mid"><span>' + (sold ? 'Sold for' : 'Asking') + '</span><b>' + s2Money(price) + '</b>' + (sold || isReadOnly() ? '' : '<small>Change</small>') + '</' + (sold || isReadOnly() ? 'div' : 'button') + '>' +
        '<div><span>Profit</span><b class="' + (gain == null ? '' : gain < 0 ? 's2-bad' : 's2-good') + '">' + (gain == null ? '–' : (gain < 0 ? '−' : '+') + s2Money(Math.abs(gain))) + '</b>' + (roi != null ? '<small>' + roi + '% return</small>' : '') + '</div>' +
      '</div>' +
      (days != null ? '<p class="s2-age' + ((listed ?? 0) >= 30 ? ' old' : '') + '">' + (listed != null ? 'Listed ' + listed + (listed === 1 ? ' day' : ' days') + (listed >= 30 ? ' · worth a price drop or a bump' : '') : 'In stock ' + days + (days === 1 ? ' day' : ' days')) + '</p>' : '') +
      (!sold && typeof apPriceNote === 'function' ? apPriceNote(item) : '') +
      s2NextStep(item, trade) +
      (typeof xlCard === 'function' ? xlCard(item) : '') +
      '<section class="s2-card"><h3 class="s2-eyebrow">Journey</h3>' + s2Journey(item, trade) + '</section>' +
      (!sold ? '<section class="s2-card s2-listing"><div class="s2-card-head"><h3 class="s2-eyebrow">Listing</h3>' + (isReadOnly() ? '' : '<button type="button" class="s2-link" data-s2-fire=\'' + esc(JSON.stringify({listing: item.id})) + '\'>Edit with Pip</button>') + '</div>' +
        (typeof apListingNote === 'function' ? apListingNote(item) : '') +
        '<b>' + esc(listing.title || item.name) + '</b><p>' + esc(listing.description || '') + '</p>' +
        '<div class="s2-copyrow"><button type="button" class="secondary" data-s2-copy="title">Copy title</button><button type="button" class="secondary" data-s2-copy="all">Copy all</button>' + (item.listingUrl ? '<a class="secondary" href="' + esc(item.listingUrl) + '" target="_blank" rel="noopener">Open on Vinted</a>' : '') + '</div></section>' : '') +
      (facts.length ? '<section class="s2-card"><h3 class="s2-eyebrow">Details</h3><dl class="s2-facts">' + facts.map(([k, v]) => '<div><dt>' + k + '</dt><dd>' + esc(v) + '</dd></div>').join('') + '</dl></section>' : '') +
      (item.notes ? '<section class="s2-card"><h3 class="s2-eyebrow">Notes</h3><p class="s2-notes">' + esc(item.notes) + '</p></section>' : '') +
      (trade ? '<section class="s2-card s2-history">' + tradeHistory(item) + '</section>' : '') +
    '</div></div>';
}

function s2ItemOpen(id) {
  const item = db.items.find(i => i.id === id && !i.deletedAt);
  if (!item) return;
  let page = document.querySelector('.s2-item');
  const fresh = !page;
  if (fresh) { page = document.createElement('div'); page.className = 's2-item'; page.setAttribute('role', 'dialog'); page.setAttribute('aria-modal', 'true'); document.body.append(page); }
  page.setAttribute('aria-label', item.name);
  s2HookNav();
  s2ItemId = id;
  page.innerHTML = s2ItemHtml(item);
  document.body.classList.add('s2-item-open');
  if (fresh) {
    requestAnimationFrame(() => page.classList.add('open'));
    if (typeof navPushLayer === 'function') navPushLayer(page);
    page.querySelector('[data-s2-item-close]')?.focus({preventScroll: true});
  }
  const gallery = page.querySelector('[data-s2-gallery]');
  if (gallery) gallery.onscroll = () => { const n = Math.round(gallery.scrollLeft / gallery.clientWidth); page.querySelectorAll('.s2-dots i').forEach((d, i) => d.classList.toggle('on', i === n)); };
}
function s2ItemClose(fromHistory = false) {
  const page = document.querySelector('.s2-item');
  if (!page) return;
  s2ItemId = null;
  if (!fromHistory && typeof navLayerClosed === 'function') navLayerClosed(page);
  page.classList.remove('open');
  document.body.classList.remove('s2-item-open');
  setTimeout(() => page.remove(), 260);
}
// Keep the page in step after a save (sale recorded, edit saved, received…).
onHook('afterRender', () => {
  if (!s2ItemId) return;
  const item = db.items.find(i => i.id === s2ItemId && !i.deletedAt);
  if (!item) return s2ItemClose();
  const page = document.querySelector('.s2-item'), top = page?.querySelector('.s2-item-scroll')?.scrollTop || 0;
  s2ItemOpen(s2ItemId);
  const scroller = document.querySelector('.s2-item .s2-item-scroll');
  if (scroller) scroller.scrollTop = top;
});
// The phone's back gesture closes the item page too. nav.js loads after this file, so hook in on first use.
let s2NavHooked = false;
function s2HookNav() {
  if (s2NavHooked || typeof navTopLayer !== 'function') return;
  s2NavHooked = true;
  const s2NavTop = navTopLayer, s2NavClose = navCloseLayer;
  navTopLayer = () => s2NavTop() || document.querySelector('.s2-sheet-wrap') || document.querySelector('.s2-item.open');
  navCloseLayer = layer => {
    if (layer.classList?.contains('s2-sheet-wrap')) { layer._navLayer = 0; return s2CloseSheet(); }
    if (layer.classList?.contains('s2-item')) { layer._navLayer = 0; return s2ItemClose(true); }
    return s2NavClose(layer);
  };
}

async function s2MarkListed(id) {
  const item = db.items.find(i => i.id === id);
  if (!item || isReadOnly()) return;
  try {
    await persist({...db, items: db.items.map(r => r.id === id ? {...r, stage: 'Listed', listedAt: r.listedAt || todayUK()} : r)});
    toast('Marked listed. The days-listed clock has started.');
  } catch (error) { toast(error.message); }
}
async function s2Copy(which) {
  const item = db.items.find(i => i.id === s2ItemId);
  if (!item) return;
  const l = item.listingTitle || item.listingDescription ? {title: item.listingTitle || '', description: item.listingDescription || ''} : buildListing(item);
  const text = which === 'title' ? l.title : [l.title, l.description].filter(Boolean).join('\n\n');
  try { await navigator.clipboard.writeText(text); toast(which === 'title' ? 'Title copied.' : 'Listing copied. Paste it into Vinted.'); }
  catch { toast('Copy failed. Open Edit with Pip to copy from there.'); }
}
document.addEventListener('click', event => {
  const t = event.target, page = t.closest('.s2-item');
  if (!page && !t.closest('.s2-sheet-wrap')) return;
  if (t === page || t.closest('[data-s2-item-close]')) { s2ItemClose(); return; }
  if (t.closest('[data-s2-item-more]')) { const item = db.items.find(i => i.id === s2ItemId); if (item) s2ActionSheet(item); return; }
  const copy = t.closest('[data-s2-copy]');
  if (copy) { s2Copy(copy.dataset.s2Copy); return; }
  const zoom = t.closest('[data-s2-zoom]');
  if (zoom) { const img = zoom.querySelector('img'); $('fullPhoto').src = img.src; $('fullPhoto').alt = 'Photo of ' + (page.getAttribute('aria-label') || 'item'); openPanel($('lightbox')); return; }
  const fire = t.closest('[data-s2-fire]');
  if (fire) {
    const data = JSON.parse(fire.dataset.s2Fire);
    if (data.s2Listed) { s2MarkListed(data.s2Listed); return; }
    if (data.edit) { const item = db.items.find(i => i.id === data.edit); if (item) openItem(item); return; }
    if (data.listing) { const item = db.items.find(i => i.id === data.listing); if (item) openItem(item, 'listing'); return; }
    s2Fire(data);
  }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && document.querySelector('.s2-item.open') && !document.querySelector('.s2-sheet-wrap, dialog[open], .qr-view, .label-view')) s2ItemClose();
});

// ---------- Hook into the Stock tab ----------
function stockPage() { return s2Page(); }
function connectStockControls() { return s2Connect(); }
