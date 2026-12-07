'use strict';
// Practice run: a hands-on tutorial inside the real app. The user taps the real buttons on a practice
// workspace that lives only in memory: nothing is sent to the server, and their own data is put back at the end.

let tutOn = false, tutStep = /** @type {number|string} */ (0), tutEl = null, tutTimer = 0, tutReal = null, tutPrevS2 = null, tutPrevTab = 'Dashboard';
const TUT_ID = 'P001';

function tutSampleQr() {
  // A made-up QR-style pattern for practice. It isn't a real code.
  const c = document.createElement('canvas'), n = 25, k = 12; c.width = c.height = n * k;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#111';
  for (let y = 0; y < 21; y++) for (let x = 0; x < 21; x++) {
    const corner = (x < 7 && y < 7) || (x > 13 && y < 7) || (x < 7 && y > 13);
    const cx = x % 14, cy = y % 14;
    const on = corner ? (cx === 0 || cx === 6 || cy === 0 || cy === 6 || (cx > 1 && cx < 5 && cy > 1 && cy < 5)) : ((x * 7 + y * 13 + x * y) % 3 === 0);
    if (on) g.fillRect((x + 2) * k, (y + 2) * k, k, k);
  }
  return c.toDataURL('image/png');
}
function tutSampleWorkspace() {
  const today = todayUK(), ago = n => new Date(Date.parse(today + 'T12:00:00Z') - n * 864e5).toISOString().slice(0, 10);
  const item = (id, brand, name, cost, price, extra = {}) => ({id, brand, name, cost, price, status: 'In Stock', refund: null, sale: null, purchasedAt: ago(9), receivedAt: ago(7), size: 'M', condition: 'Very good', platform: 'Vinted', photos: [], ...extra});
  return {...emptyData(), items: [
    item(TUT_ID, 'Ralph Lauren', 'Navy quarter zip jumper', 6, 25, {photos: [tutPhoto('#1f3a6b', '#c8a24a')], listingTitle: 'Ralph Lauren navy quarter zip jumper, size M', listingDescription: 'Ralph Lauren quarter zip in navy. Size M. Very good condition, no flaws.'}),
    item('P002', 'Nike', 'Grey tech fleece hoodie', 14, 38, {stage: 'Listed', listedAt: ago(12), photos: [tutPhoto('#5b6170', '#e6e6e6')]}),
    item('P003', 'Levi’s', '501 jeans, light wash', 4, 18, {stage: 'Listed', listedAt: ago(41), photos: [tutPhoto('#6d8fb8', '#d7b37a')]}),
  ], expenses: [['Mailing bags (100)', 6.99, 'Packaging', null, ago(5), '']]};
}
function tutPhoto(body, trim) {
  // Drawn on a canvas so it's a real PNG, like a phone photo would be.
  const c = document.createElement('canvas'); c.width = 400; c.height = 500;
  const g = c.getContext('2d');
  g.fillStyle = '#ece8e1'; g.fillRect(0, 0, 400, 500);
  g.fillStyle = body; g.beginPath();
  [[110,120],[160,90],[240,90],[290,120],[340,180],[300,210],[270,185],[270,445],[130,445],[130,185],[100,210],[60,180]].forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y));
  g.closePath(); g.fill();
  g.fillStyle = trim; g.beginPath(); g.moveTo(175, 92); g.lineTo(225, 92); g.lineTo(200, 152); g.closePath(); g.fill();
  return c.toDataURL('image/png');
}

// While practising, saves stay in memory and nothing syncs in or out.
function tutWrap() {
  if (tutWrap.done) return; tutWrap.done = true;
  const realPersist = persist, realSync = syncCloud, realAu = typeof auRun === 'function' ? auRun : null;
  persist = async function (next = db, ...rest) {
    if (!tutOn) return realPersist(next, ...rest);
    db = cloneWorkspace(next); render(); return db;
  };
  syncCloud = async function (...a) { if (!tutOn) return realSync(...a); };
  if (realAu) auRun = async function (...a) { if (!tutOn) return realAu(...a); };
  // Toasts that say "saved" would be untrue in practice.
  const realToast = toast;
  toast = function (msg, ...rest) { return realToast(tutOn && /saved/i.test(String(msg)) ? 'Done (practice, not saved)' : msg, ...rest); };
}

const tutVisible = sel => [...document.querySelectorAll(sel)].find(el => el.offsetParent !== null || getComputedStyle(el).position === 'fixed');
const tutItem = () => db.items.find(i => i.id === TUT_ID);
const TUT_STEPS = [
  {title: 'Your stock lives here', text: 'Tap <b>Stock</b>. Everything in this practice run is made up, so tap away.', target: () => tutVisible('nav [data-tab="Stock"]'), done: () => tab === 'Stock' && document.querySelector('.s2')},
  {title: 'Open a piece', text: 'Tap the <b>navy Ralph Lauren jumper</b>. Each piece has its own page.', target: () => tutVisible('.s2 [data-s2-id="' + TUT_ID + '"] .s2-open'), done: () => document.querySelector('.s2-item.open')},
  {title: 'One clear next step', text: 'Pip already wrote the listing below. Copy it into Vinted, then tap <b>Mark listed</b>.', target: () => tutVisible('.s2-item .s2-cta'), done: () => tutItem()?.stage === 'Listed'},
  {title: 'It sold!', text: 'The days-listed clock started. Pretend a buyer just paid: tap <b>Record sale</b>.', target: () => tutVisible('.s2-item .s2-cta'), done: () => document.getElementById('tradeDialog')?.open},
  {title: 'What did it sell for?', text: 'Type <b>25</b> as the sale price, then tap <b>Save</b>.', dialog: 'tradeDialog', done: () => (db.trades || []).some(t => t.itemId === TUT_ID)},
  {title: 'Post it with the QR code', text: 'Vinted emails you a drop-off QR code and Stockroom attaches it to the sale. Tap <b>Show QR code</b>.', target: () => tutVisible('.s2-item .s2-cta'), done: () => document.querySelector('.qr-view.open')},
  {title: 'Show this at the drop-off', text: 'Brightness up, scan, done. This one’s a practice code. Tap <b>×</b> to close it.', target: () => document.querySelector('.qr-view [data-qr-close]'), done: () => !document.querySelector('.qr-view')},
  {title: 'See your money', text: 'Close the piece, then tap <b>Finance</b>.', target: () => document.querySelector('.s2-item.open') ? document.querySelector('[data-s2-item-close]') : tutVisible('nav [data-tab="Finance"]'), done: () => tab === 'Finance' && document.querySelector('.fin-hero')},
  {title: 'Profit, worked out for you', get text() { return gbp(25).replace(/\.00$/, '') + ' sale, minus the ' + gbp(6).replace(/\.00$/, '') + ' the jumper cost and the mailing bags: that’s your real profit, ready for tax time.'; }, target: () => document.querySelector('.fin-hero'), next: 'Got it'},
  {title: 'On a computer? Add the Chrome extension', text: 'It puts Stockroom next to Vinted, eBay and Depop: add any listing in one tap, or bring in all your orders at once. Get it from <b>Account → Settings → Connections</b>, or the button at the end of this practice.', target: () => document.querySelector('.fin-hero'), next: 'Got it'},
  {title: 'Your numbers stay yours', text: 'Stockroom adds rounded, anonymous figures (margins and days to sell, never your items, prices or name) to its public reselling stats. Don’t want that? <b>Account → Settings → Data &amp; backups</b> and switch off <b>Anonymous stats</b>.', target: () => document.querySelector('.fin-hero'), next: 'Got it'},
];

function tutHtml() {
  return '<div class="tut-shade" data-s="t"></div><div class="tut-shade" data-s="l"></div><div class="tut-shade" data-s="r"></div><div class="tut-shade" data-s="b"></div>' +
    '<div class="tut-ring" aria-hidden="true"></div><div class="tut-bubble" role="dialog" aria-live="polite" aria-label="Practice run"></div>';
}
function tutBubble(step) {
  const n = TUT_STEPS.length;
  if (step === 'intro') return '<img src="/pip-orb.svg" alt="" width="56" height="56" class="tut-pip"><div class="tut-copy"><small>Practice run · 2 minutes</small><b>Try it with a practice piece</b><p>You’ll list, sell and post a made-up jumper by tapping the real buttons. Nothing is saved, and your own stock is safe.</p><div class="tut-actions"><button type="button" class="tut-go" data-tut-start>Start practice</button><button type="button" class="tut-link" data-tut-exit>Not now</button></div></div>';
  if (step === 'outro') return '<img src="/pip-orb.svg" alt="" width="56" height="56" class="tut-pip"><div class="tut-copy"><small>Practice run · done</small><b>That’s the whole loop</b><p>Add, list, sell, post, profit. The practice jumper is gone and your real Stockroom is back.</p><div class="tut-actions"><button type="button" class="tut-go" data-tut-exit data-tut-add>Add my first piece</button><button type="button" class="tut-link" data-tut-exit>Look around</button></div><a class="tut-link tut-store" href="https://chromewebstore.google.com/detail/stockroom-for-vinted/dlplpifenmeceeojofehfmalkgikeapp" target="_blank" rel="noopener">Add the Chrome extension ↗</a></div>';
  const s = TUT_STEPS[step];
  return '<img src="/pip-orb.svg" alt="" width="44" height="44" class="tut-pip"><div class="tut-copy"><small>Step ' + (step + 1) + ' of ' + n + ' · practice</small><b>' + s.title + '</b><p>' + s.text + '</p>' +
    '<div class="tut-actions">' + (s.next ? '<button type="button" class="tut-go" data-tut-next>' + s.next + '</button>' : '') + '<button type="button" class="tut-link" data-tut-exit>End practice</button></div></div>';
}

// Shade everything except the target, ring it, and put the bubble where it doesn't cover it.
function tutPlace() {
  if (!tutEl) return;
  const step = TUT_STEPS[tutStep], bubble = tutEl.querySelector('.tut-bubble'), ring = tutEl.querySelector('.tut-ring');
  const shades = Object.fromEntries([...tutEl.querySelectorAll('.tut-shade')].map(s => [s.dataset.s, s]));
  const W = innerWidth, H = innerHeight;
  const el = typeof tutStep === 'number' && step?.target ? step.target() : null;
  const dlg = step?.dialog && document.getElementById(step.dialog)?.open;
  tutEl.classList.toggle('over-dialog', !!dlg);
  if (!el || dlg) {
    Object.assign(shades.t.style, {top: 0, left: 0, width: W + 'px', height: (dlg ? 0 : H) + 'px'});
    for (const k of ['l', 'r', 'b']) shades[k].style.height = '0px';
    ring.style.opacity = '0';
    bubble.classList.toggle('center', !dlg);
    bubble.classList.toggle('top', !!dlg);
    return;
  }
  const r = el.getBoundingClientRect(), pad = 6;
  if (r.bottom < 0 || r.top > H) { el.scrollIntoView({block: 'center', behavior: 'smooth'}); }
  const x = Math.max(0, r.left - pad), y = Math.max(0, r.top - pad), x2 = Math.min(W, r.right + pad), y2 = Math.min(H, r.bottom + pad);
  Object.assign(shades.t.style, {top: 0, left: 0, width: W + 'px', height: y + 'px'});
  Object.assign(shades.b.style, {top: y2 + 'px', left: 0, width: W + 'px', height: Math.max(0, H - y2) + 'px'});
  Object.assign(shades.l.style, {top: y + 'px', left: 0, width: x + 'px', height: (y2 - y) + 'px'});
  Object.assign(shades.r.style, {top: y + 'px', left: x2 + 'px', width: Math.max(0, W - x2) + 'px', height: (y2 - y) + 'px'});
  Object.assign(ring.style, {opacity: '1', top: y + 'px', left: x + 'px', width: (x2 - x) + 'px', height: (y2 - y) + 'px'});
  bubble.classList.remove('center', 'top');
  const below = H - y2 > y;
  const bh = bubble.offsetHeight || 160, bw = Math.min(380, W - 24);
  bubble.style.width = bw + 'px';
  bubble.style.left = Math.max(12, Math.min(W - bw - 12, (x + x2) / 2 - bw / 2)) + 'px';
  bubble.style.top = (below ? Math.min(H - bh - 12, y2 + 14) : Math.max(12, y - bh - 14)) + 'px';
}
function tutPaint() {
  if (!tutEl) return;
  const bubble = tutEl.querySelector('.tut-bubble');
  bubble.innerHTML = tutBubble(tutStep);
  bubble.classList.remove('pop'); void bubble.offsetWidth; bubble.classList.add('pop');
  // During the sale step the form is on top of everything, so the tip goes inside it.
  document.querySelectorAll('.tut-inline').forEach(n => n.remove());
  const s = TUT_STEPS[tutStep];
  if (s?.dialog) { const d = document.getElementById(s.dialog); d?.querySelector('form')?.insertAdjacentHTML('afterbegin', '<p class="tut-inline"><b>Practice:</b> ' + s.text + '</p>'); }
  tutPlace();
  setTimeout(() => bubble.querySelector('.tut-go, .tut-link')?.focus({preventScroll: true}), 60);
}
function tutTick() {
  if (!tutEl) return;
  const s = TUT_STEPS[tutStep];
  if (s?.dialog && document.getElementById(s.dialog)?.open && !document.querySelector('#' + s.dialog + ' .tut-inline')) tutPaint();
  if (typeof tutStep === 'number' && s?.done && s.done()) { tutAdvance(); return; }
  tutPlace();
}
function tutAdvance() {
  tutStep = tutStep + 1 >= TUT_STEPS.length ? 'outro' : tutStep + 1;
  if (tutStep === 'outro') { tutRestore(); }
  tutPaint();
}

function tutOpen() {
  if (tutEl || isReadOnly()) return;
  if (typeof closeTour === 'function') closeTour(false);
  tutStep = 'intro';
  tutEl = document.createElement('div');
  tutEl.className = 'tut';
  tutEl.innerHTML = tutHtml();
  document.body.append(tutEl);
  document.body.classList.add('tut-open');
  requestAnimationFrame(() => tutEl.classList.add('open'));
  tutPaint();
  tutTimer = setInterval(tutTick, 250);
  addEventListener('resize', tutPlace); addEventListener('scroll', tutPlace, true);
}
function tutStart() {
  tutWrap();
  tutReal = db; tutPrevTab = tab; tutOn = true;
  try { tutPrevS2 = localStorage.getItem('stockroom-stock-v2'); localStorage.setItem('stockroom-stock-v2', 'on'); } catch {}
  if (typeof s2Stage !== 'undefined') s2Stage = 'all';
  db = tutSampleWorkspace();
  db.items.find(i => i.id === TUT_ID).shipQr = tutSampleQr();
  document.body.classList.add('practice-mode');
  navigate('Dashboard'); render();
  tutStep = 0; tutPaint();
}
// Put the real workspace back, exactly as it was.
function tutRestore() {
  if (!tutOn) return;
  document.querySelector('.qr-view') && typeof closeQr === 'function' && closeQr();
  typeof s2ItemClose === 'function' && s2ItemClose();
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  document.querySelectorAll('.tut-inline').forEach(n => n.remove());
  tutOn = false; db = tutReal; tutReal = null;
  try { if (tutPrevS2 === null) localStorage.removeItem('stockroom-stock-v2'); else localStorage.setItem('stockroom-stock-v2', tutPrevS2); } catch {}
  document.body.classList.remove('practice-mode');
  navigate('Dashboard'); render();
}
function tutClose(addFirst = false) {
  tutRestore();
  clearInterval(tutTimer);
  removeEventListener('resize', tutPlace); removeEventListener('scroll', tutPlace, true);
  try { localStorage.setItem('sr-practised:' + (account?.id || 'guest'), new Date().toISOString()); } catch {}
  if (typeof markTourDone === 'function') markTourDone();
  const el = tutEl; tutEl = null;
  if (el) { el.classList.remove('open'); setTimeout(() => el.remove(), 250); }
  document.body.classList.remove('tut-open');
  if (addFirst) setTimeout(() => openItem(null), 300);
}
document.addEventListener('click', event => {
  const t = event.target;
  if (t.closest('[data-tut-open]')) { event.preventDefault(); tutOpen(); return; }
  if (!tutEl) return;
  if (t.closest('[data-tut-start]')) { tutStart(); return; }
  if (t.closest('[data-tut-next]')) { tutAdvance(); return; }
  const exit = t.closest('[data-tut-exit]');
  if (exit) { tutClose(!!exit.dataset.tutAdd); return; }
});
document.addEventListener('keydown', event => { if (tutEl && event.key === 'Escape' && !document.querySelector('dialog[open], .qr-view, .s2-item')) tutClose(); });
// The ☰ "App tour" and Profile's "App tour" now open the practice run.
document.addEventListener('click', event => {
  if (!event.target.closest('[data-tour-open]')) return;
  event.stopImmediatePropagation(); event.preventDefault();
  document.getElementById('accountMenu')?.removeAttribute('open');
  tutOpen();
}, true);
