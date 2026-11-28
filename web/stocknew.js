'use strict';
// New Stock tab: photos first. Wallet-style QR passes for parcels to post, one row of stage tabs,
// an edge-to-edge photo grid (price, profit, days-listed ring), a "View" bottom sheet for everything else,
// press-and-hold for actions, swipe in list view. Behind a switch until it replaces the classic tab.

const S2_KEY = 'stockroom-stock-v2';
const s2On = () => { try { return localStorage.getItem(S2_KEY) === 'on'; } catch { return false; } };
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

function s2Tile(item) {
  const {src} = stockPicture(item), days = s2Days(item), sold = item.status !== 'In Stock';
  const price = sold ? proceeds(item) : item.price, gain = Number.isFinite(price) ? profit(item) : null;
  const ring = days == null ? '' : '<span class="s2-ring' + (days > 30 ? ' old' : '') + '" style="--p:' + Math.min(100, Math.round(days / 60 * 100)) + '"><span>' + days + 'd</span></span>';
  return '<article class="s2-tile" data-s2-id="' + esc(item.id) + '">' + stockSelectionBox(item) +
    '<button type="button" class="s2-open" data-s2-open="' + esc(item.id) + '" aria-label="Open ' + esc(item.name) + '">' +
      (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" decoding="async">' : '<span class="s2-ph">' + s2Icon.photo + '<small>No photo yet</small></span>') + '</button>' +
    (gain != null ? '<span class="s2-pill' + (gain < 0 ? ' neg' : '') + '">' + (gain < 0 ? '−' : '+') + gbp(Math.abs(gain)).replace('.00', '') + '</span>' : '') +
    '<span class="s2-scrim"><span class="s2-meta"><b>' + (Number.isFinite(price) ? gbp(price).replace('.00', '') : 'No price') + '</b><small>' + esc(item.name) + '</small></span>' + ring + '</span></article>';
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
      '<span class="s2-row-money"><b>' + (Number.isFinite(price) ? gbp(price).replace('.00', '') : '–') + '</b>' + (gain != null ? '<small class="' + (gain < 0 ? 's2-bad' : 's2-good') + '">' + (gain < 0 ? '−' : '+') + gbp(Math.abs(gain)).replace('.00', '') + '</small>' : '') + '</span>' +
    '</div></article>';
}

function s2Results() {
  const {shown} = s2Items();
  if (!shown.length) {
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
    '<button type="button" class="link s2-classic" data-s2-classic>Switch back to the classic Stock tab</button>', 'View options');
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
  const go = () => { openItem(item); if (focusPrice) setTimeout(() => { const f = $('form')?.elements?.price; f?.focus(); f?.select?.(); }, 350); };
  const img = document.querySelector('[data-s2-id="' + CSS.escape(id) + '"] .s2-open img');
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches || !img) return go();
  img.style.viewTransitionName = 's2-hero';
  document.startViewTransition(() => { img.style.viewTransitionName = ''; go(); });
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
  if (t.closest('[data-s2-try]')) { s2Set(true); return; }
  if (t.closest('[data-s2-classic]')) { s2CloseSheet(); s2Set(false); return; }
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

// ---------- Hook into the Stock tab ----------
const s2ClassicPage = stockPage, s2ClassicConnect = connectStockControls;
stockPage = function () {
  if (s2On()) return s2Page();
  return '<aside class="s2-try"><span><b>New Stock tab</b> Photos first, QR passes, swipe and hold.</span><button type="button" class="secondary" data-s2-try>Try it</button></aside>' + s2ClassicPage();
};
connectStockControls = function () { return s2On() ? s2Connect() : s2ClassicConnect(); };
