'use strict';
// Pieces sent from the Stockroom Chrome extension arrive as #sr-add=… and open in Add stock, filled in, for you to
// check and save. Nothing is saved without you tapping Add.

const VI_CONDITIONS = [
  [/new with tags|neuf avec étiquette|neu mit etikett|nowy z metką/i, 'New with tags'],
  [/new without tags|neuf sans étiquette|neu ohne etikett|nowy bez metki/i, 'New without tags'],
  [/very good|très bon|sehr gut|bardzo dobry/i, 'Very good'],
  [/good|bon|gut|dobry/i, 'Good'],
  [/satisfactory|satisfaisant|zufriedenstellend|zadowalający/i, 'Satisfactory']
];
const viText = (v, max) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// Read and check what the extension sent. Anything odd is dropped rather than trusted.
function viParse(hash) {
  const m = String(hash || '').match(/^#sr-add=(.+)$/);
  if (!m) return null;
  let data;
  try { data = JSON.parse(decodeURIComponent(m[1])); } catch { return null; }
  return viCheckPayload(data);
}
function viCheckPayload(data) {
  const it = data?.item;
  if (!it || typeof it !== 'object') return null;
  const raw = String(it.url || '');
  const platform = /^https:\/\/(www\.)?vinted\.(co\.uk|ie|fr|de|at|be|nl|lu|es|pt|it|pl|cz|sk|lt|lv|ee|hu|ro|hr|si|gr|fi|se|dk)\/items\/\d+[^\s#?]*$/.test(raw) ? 'Vinted'
    : /^https:\/\/(www\.)?ebay\.(co\.uk|com|ie|de|fr|it|es|at|be|nl|pl)\/itm\/\d{6,}$/.test(raw) ? 'eBay'
    : /^https:\/\/(www\.)?depop\.com\/products\/[A-Za-z0-9_-]{3,120}\/?$/.test(raw) ? 'Depop' : '';
  const url = platform ? raw : '';
  const price = Number(it.price);
  return {
    mode: data.mode === 'bought' ? 'bought' : 'selling', url, platform: platform || 'Vinted',
    name: viText(it.name, 120), brand: viText(it.brand, 60), size: viText(it.size, 30), color: viText(it.color, 30),
    condition: (VI_CONDITIONS.find(([re]) => re.test(String(it.condition || ''))) || [])[1] || '',
    price: Number.isFinite(price) && price > 0 && price < 100000 ? Math.round(price * 100) / 100 : null,
    description: viText(it.description, 2000),
    photos: (Array.isArray(it.photos) ? it.photos : []).filter(p => typeof p === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p) && p.length < 1500000).slice(0, 4)
  };
}

function viOpen(p) {
  if (!p.name) return;
  openQuickAdd();
  const form = document.getElementById('quickAddForm');
  if (!form) return;
  const set = (name, value) => { const el = form.elements[name]; if (el && value != null && value !== '') el.value = value; };
  set('name', p.name); set('brand', p.brand); set('size', p.size); set('color', p.color); set('garment', p.garment);
  if (p.mode === 'selling') { set('price', p.price?.toFixed(2)); quick.arrived = true; }
  else { set('cost', p.price?.toFixed(2)); quick.arrived = false; }
  quick.photos = p.photos;
  quick.condition = p.condition;
  quick.read = true;
  // Selling: the link goes where that site's links live (Vinted listing, or the Depop / eBay cross-listing).
  const link = p.mode === 'selling' && p.url ? (p.platform === 'Depop' ? {depopUrl: p.url, onDepop: true} : p.platform === 'eBay' ? {ebayUrl: p.url, onEbay: true} : {listingUrl: p.url}) : {};
  quick.extra = {...(quick.extra || {}), ...(p.mode === 'selling' && p.url ? {listed: true, listingDescription: p.description, platform: p.platform, links: link} : {}),
    ...(p.material ? {material: p.material} : {}), ...(p.flaws?.length ? {flaws: p.flaws.join('; ')} : {}), ...(p.garment ? {garment: p.garment} : {}),
    ...(p.mode === 'selling' && !p.url ? {listed: true, listingDescription: p.description, platform: p.platform} : {})};
  if (typeof qaSyncPicks === 'function') qaSyncPicks(form);
  syncQuick();
  const err = document.getElementById('qaError');
  const extras = [p.mode === 'bought' && p.fakes ? 'often faked, check it when it arrives' : '', p.flaws?.length ? p.flaws.length + ' flaw' + (p.flaws.length === 1 ? '' : 's') + ' noted' : '', p.sold ? 'pieces like this sell for about ' + gbp(p.sold.median) + ' in Stockroom' : ''].filter(Boolean).join(' · ');
  if (err) err.textContent = (p.mode === 'selling' ? 'From your ' + p.platform + ' listing. Add what you paid, then save.' : 'From ' + p.platform + '. Check the price you paid, then save.') + (extras ? ' ' + extras.charAt(0).toUpperCase() + extras.slice(1) + '.' : '');
  form.elements.cost?.focus();
}

let viPending = viParse(location.hash);
if (viPending) try { history.replaceState(null, '', location.pathname + location.search); } catch {}
function viCheck() {
  if (!viPending || typeof db === 'undefined' || !db || isReadOnly()) return;
  const p = viPending; viPending = null;
  setTimeout(() => viOpen(p), 50);
}
if (typeof onHook === 'function') onHook('afterRender', viCheck);
window.addEventListener('hashchange', () => { const p = viParse(location.hash); if (p) { try { history.replaceState(null, '', location.pathname + location.search); } catch {} viPending = p; viCheck(); } });

// Settings → Connections: the extension.
if (typeof gmailView === 'function') {
  const viGmailBase = gmailView;
  gmailView = function (settings) {
    const html = viGmailBase.apply(this, arguments);
    if (!settings) return html;
    return html + '<section class="panel vi-ext"><div class="vi-ext-head"><img src="/pip-icon.png" alt="" width="40" height="40"><div><h2>Chrome extension</h2><p>Your whole Stockroom in Chrome’s side panel, next to Vinted. Plus a button on every Vinted, eBay and Depop listing to add the piece you’re selling or just bought, photos and all.</p></div></div>' +
      '<a class="action vi-store" href="https://chromewebstore.google.com/detail/stockroom-for-vinted/dlplpifenmeceeojofehfmalkgikeapp" target="_blank" rel="noopener">Add to Chrome <span aria-hidden="true">↗</span></a>' +
      '<ol class="vi-steps"><li>Tap <b>Add to Chrome</b>, then <b>Add to Chrome</b> again on the Chrome Web Store.</li><li>Pin it: puzzle-piece icon → pin Stockroom. Click it to open Stockroom in the side panel.</li><li>Sign in here in a normal tab once; the panel picks it up.</li><li>On any Vinted, eBay or Depop item, the Stockroom button is in the bottom corner.</li><li>To fill your stock: Vinted → My orders → Bought (or Sold) → All. Scroll down until your oldest order shows, then tap <b>Send to Stockroom</b>.</li></ol><p class="footnote">On your phone? Screenshot a listing, your orders or a drop-off QR, then share it to Stockroom (Android) or use Add stock → From screenshots (iPhone).</p>' +
      '<p class="footnote">It only reads the page you’re on when you tap it. It never clicks, posts or messages on Vinted, and nothing is saved until you check it in Stockroom.</p></section>';
  };
}

// ---------- Inside the Chrome extension's side panel ----------
// The panel frames the app, so a few things work differently: pieces arrive by message instead of a link,
// and anything Chrome won't allow inside a panel (installing, notifications, signing in) opens in a normal tab.
const inPanel = (() => { try { return window.top !== window.self && /^chrome-extension:\/\//.test(location.ancestorOrigins?.[0] || document.referrer || ''); } catch { return false; } })();
if (inPanel) {
  document.documentElement.classList.add('in-panel');
  const ready = () => { try { window.parent.postMessage({type: 'sr-ready'}, '*'); } catch {} };
  window.addEventListener('message', e => {
    if (e.source !== window.parent || !/^chrome-extension:\/\/[a-p]{32}$/.test(e.origin)) return;
    if (e.data?.type === 'sr-ping') { if (typeof db !== 'undefined' && db) ready(); return; }
    if (e.data?.type !== 'sr-add') return;
    const p = viCheckPayload(e.data.payload);
    if (p) { viPending = p; viCheck(); }
  });
  // Tell the panel once your stock has loaded, so it can pass in anything waiting.
  const waitReady = setInterval(() => { if (typeof db !== 'undefined' && db) { clearInterval(waitReady); ready(); } }, 300);
  // "Open in a tab" for the things a panel can't do.
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-open-tab]');
    if (b) { e.preventDefault(); window.open(b.dataset.openTab || '/', '_blank', 'noopener'); }
  }, true);
}
