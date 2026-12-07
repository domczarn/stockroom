'use strict';
// Haul mode: back from a car boot with 25 pieces? Photograph each one, enter what the lot cost, and add them all at
// once. On Pro, Pip reads every photo and fills in the name, brand, size, colour, condition and a price as you go.

let haul = null;
const HAUL_MAX = 40;
function haulMoney(v) { const n = Number(String(v ?? '').replace(/[£€,\s]/g, '')); return String(v ?? '').trim() === '' || !Number.isFinite(n) || n < 0 ? null : Math.round(n * 100) / 100; }
const haulPro = () => account?.plan === 'pro' || account?.role === 'admin';

// Split the total across pieces without a cost of their own, to the penny (the first ones take any leftover pence).
function haulSplit(total, pieces) {
  const fixed = pieces.reduce((n, p) => n + (p.cost ?? 0), 0), open = pieces.filter(p => p.cost === null);
  const left = Math.max(0, Math.round(((total ?? 0) - fixed) * 100));
  const each = open.length ? Math.floor(left / open.length) : 0, extra = open.length ? left - each * open.length : 0;
  const share = new Map(open.map((p, i) => [p.key, (each + (i < extra ? 1 : 0)) / 100]));
  return pieces.map(p => p.cost ?? share.get(p.key) ?? 0);
}

function haulOpen() {
  if (isReadOnly()) return;
  document.getElementById('quickAdd')?.close?.();
  haul = {pieces: [], total: null, from: '', date: todayUK(), seq: 0, running: 0, saving: false};
  document.querySelector('.haul-sheet')?.remove();
  const el = document.createElement('div');
  el.className = 'row-sheet xl-sheet haul-sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Haul mode');
  el.innerHTML = '<div class="row-sheet-back" data-haul-close></div><div class="row-sheet-card xl-sheet-card haul-card">' +
    '<div class="xl-sheet-head"><h3>Haul mode</h3><button type="button" class="xl-x" data-haul-close aria-label="Close">×</button></div>' +
    '<p class="im-lead">Snap each piece, one photo each. ' + (haulPro() ? 'Pip fills in the details while you carry on.' : 'Add the names as you go, or later.') + '</p>' +
    '<div class="haul-top"><label class="seller-field"><span>What the lot cost</span><input inputmode="decimal" data-haul-total placeholder="' + esc(typeof curSym === 'function' ? curSym() : '£') + '0.00" autocomplete="off"></label>' +
      '<label class="seller-field"><span>Where from <small>optional</small></span><input data-haul-from maxlength="60" placeholder="e.g. Car boot, BHF" autocomplete="off"></label>' +
      '<label class="seller-field"><span>Date</span><input type="date" data-haul-date value="' + esc(haul.date) + '" max="' + esc(todayUK()) + '"></label></div>' +
    '<div class="haul-add"><label class="action haul-cam"><input type="file" accept="image/*" capture="environment" data-haul-shot hidden>' + uiIcon('camera', 18) + ' Take a photo</label>' +
      '<label class="secondary haul-lib"><input type="file" accept="image/*" multiple data-haul-files hidden>Choose photos</label></div>' +
    (haulPro() ? '' : '<p class="haul-note">On Pro, Pip names, sizes and prices every piece from its photo. <button type="button" class="link" data-haul-upgrade>See Pro</button></p>') +
    '<div class="haul-list" aria-live="polite"></div>' +
    '<div class="haul-foot"><p class="haul-sum"></p><button type="button" class="action" data-haul-save disabled>Add pieces</button></div></div>';
  document.body.append(el);
  haulPaint();
  requestAnimationFrame(() => el.classList.add('open'));
  if (typeof navPushLayer === 'function') navPushLayer(el);
  if (typeof billingInfo !== 'undefined' && !billingInfo && typeof loadBilling === 'function') loadBilling().then(haulPaintFoot).catch(() => {});
}
function haulClose(force) {
  const el = document.querySelector('.haul-sheet');
  if (!el) return;
  if (!force && haul?.pieces.length && !haul.saving) {
    const btn = el.querySelector('[data-haul-close].xl-x');
    if (btn && btn.dataset.armed !== '1') { btn.dataset.armed = '1'; btn.textContent = 'Discard?'; btn.classList.add('armed'); setTimeout(() => { if (btn.isConnected) { btn.dataset.armed = ''; btn.textContent = '×'; btn.classList.remove('armed'); } }, 3500); return; }
  }
  el.classList.remove('open');
  if (typeof navLayerClosed === 'function') navLayerClosed(el);
  setTimeout(() => el.remove(), 200);
  haul = null;
}

function haulCard(p, i, cost) {
  const reading = p.status === 'reading' ? '<span class="haul-pip busy">' + (typeof pipFaceSvg === 'function' ? pipFaceSvg(16) : '') + 'Pip is reading…</span>'
    : p.status === 'queued' ? '<span class="haul-pip">Waiting for Pip…</span>'
    : p.status === 'error' ? '<span class="haul-pip err">' + esc(p.error || 'Pip couldn’t read this one') + '</span>'
    : p.status === 'done' ? '<span class="haul-pip ok">Filled by Pip' + (p.price ? ' · sells for about ' + gbp(p.price) : '') + '</span>' : '';
  return '<article class="haul-piece" data-haul-key="' + p.key + '">' +
    '<div class="haul-photo"><img src="' + p.photos[0] + '" alt="">' + (p.photos.length > 1 ? '<span class="haul-count">' + p.photos.length + '</span>' : '') +
      (p.photos.length < 4 ? '<label class="haul-more" title="Add a photo of the label"><input type="file" accept="image/*" data-haul-extra hidden>+ label</label>' : '') + '</div>' +
    '<div class="haul-fields">' +
      '<input class="haul-name" data-haul-f="name" value="' + esc(p.name) + '" placeholder="Piece ' + (i + 1) + '" maxlength="120" aria-label="Name of piece ' + (i + 1) + '">' +
      '<div class="haul-row"><input data-haul-f="brand" value="' + esc(p.brand) + '" placeholder="Brand" maxlength="60" aria-label="Brand">' +
        '<input data-haul-f="size" value="' + esc(p.size) + '" placeholder="Size" maxlength="30" aria-label="Size">' +
        '<input data-haul-f="cost" inputmode="decimal" value="' + (p.cost === null ? '' : p.cost.toFixed(2)) + '" placeholder="' + esc(gbp(cost)) + '" aria-label="Paid for this piece"></div>' +
      reading + '</div>' +
    '<button type="button" class="haul-del" data-haul-del aria-label="Remove piece ' + (i + 1) + '">×</button></article>';
}
function haulPaint() {
  const el = document.querySelector('.haul-sheet');
  if (!el || !haul) return;
  const costs = haulSplit(haul.total, haul.pieces);
  el.querySelector('.haul-list').innerHTML = haul.pieces.length
    ? haul.pieces.map((p, i) => haulCard(p, i, costs[i])).join('')
    : '<div class="win-empty">' + (typeof pipFaceSvg === 'function' ? pipFaceSvg(32) : '') + '<p><b>No pieces yet.</b> Lay the first one flat in good light and take a photo.</p></div>';
  haulPaintFoot();
}
function haulPaintFoot() {
  const el = document.querySelector('.haul-sheet');
  if (!el || !haul) return;
  const n = haul.pieces.length, busy = haul.pieces.some(p => p.status === 'reading' || p.status === 'queued');
  const pro = haulPro(), left = !pro && typeof billingInfo !== 'undefined' && billingInfo && Number.isFinite(billingInfo.limit) ? Math.max(0, billingInfo.limit - billingInfo.used) : null;
  const fixed = haul.pieces.filter(p => p.cost !== null).length;
  el.querySelector('.haul-sum').textContent = !n ? '' : (haul.total !== null ? gbp(haul.total) + ' across ' + n + ' piece' + (n === 1 ? '' : 's') + (fixed ? '' : ', about ' + gbp(haul.total / n) + ' each') : n + ' piece' + (n === 1 ? '' : 's') + '. Add what the lot cost to split it.') +
    (left !== null && n > left ? ' Your Free plan has room for ' + left + ' more this month.' : '');
  const btn = el.querySelector('[data-haul-save]');
  btn.disabled = !n || haul.saving || (left !== null && n > left);
  btn.textContent = haul.saving ? 'Adding…' : busy ? 'Add ' + n + ' now (Pip still reading)' : 'Add ' + n + ' piece' + (n === 1 ? '' : 's');
}

async function haulAddFiles(files, toKey) {
  for (const file of [...files]) {
    if (!haul) return;
    let photo;
    try { photo = await compressPhoto(file); } catch (error) { toast(error.message); continue; }
    if (toKey) {
      const p = haul.pieces.find(x => x.key === toKey);
      if (p && p.photos.length < 4) { p.photos.push(photo); if (haulPro() && p.status !== 'reading') haulQueue(p, true); }
      continue;
    }
    if (haul.pieces.length >= HAUL_MAX) { toast('That’s ' + HAUL_MAX + ' pieces. Add these, then start another haul.'); break; }
    const p = {key: 'h' + (++haul.seq), photos: [photo], name: '', brand: '', size: '', garment: '', color: '', condition: '', cost: null, price: null, extra: null, status: haulPro() ? 'queued' : 'manual', edited: new Set()};
    haul.pieces.push(p);
    if (haulPro()) haulQueue(p);
  }
  haulPaint();
  const list = document.querySelector('.haul-list'); if (list && !toKey) list.lastElementChild?.scrollIntoView({block: 'nearest'});
}
// Pip reads two pieces at a time so the next photo never waits long.
function haulQueue(p, again) {
  if (again) p.status = 'queued';
  haulPump();
}
async function haulPump() {
  if (!haul) return;
  while (haul && haul.running < 2) {
    const p = haul.pieces.find(x => x.status === 'queued');
    if (!p) return;
    haul.running++; p.status = 'reading'; haulPaint();
    haulRead(p).finally(() => { if (haul) { haul.running--; haulPaint(); haulPump(); } });
  }
}
async function haulRead(p) {
  try {
    const images = (await Promise.all(p.photos.slice(0, 3).map(x => pipImage(x)))).filter(Boolean);
    const r = await api('/api/pip/snap', {method: 'POST', body: JSON.stringify({images})});
    if (!haul?.pieces.includes(p)) return;
    for (const [k, v] of [['name', r.item.name], ['brand', r.item.brand], ['size', r.item.size], ['garment', r.item.garment], ['color', r.item.color]])
      if (v && !p.edited.has(k)) p[k] = String(v).slice(0, k === 'name' ? 120 : 60);
    p.condition = r.item.condition || p.condition;
    p.price = r.resale?.suggest ? Math.round(r.resale.suggest * 100) / 100 : p.price;
    p.extra = {material: r.item.material || '', flaws: r.item.flaws || '', listingTitle: r.item.listingTitle || '', listingDescription: r.item.listingDescription || ''};
    p.status = 'done';
  } catch (error) {
    if (!haul?.pieces.includes(p)) return;
    p.status = 'error'; p.error = /limit|allowance|429/i.test(error.message || '') ? 'Pip’s daily limit is used up. Fill this one in yourself.' : 'Pip couldn’t read this one. Fill it in yourself.';
  }
}

async function haulSave() {
  if (!haul || haul.saving || !haul.pieces.length) return;
  haul.saving = true; haulPaintFoot();
  const costs = haulSplit(haul.total, haul.pieces), date = haul.date && haul.date <= todayUK() ? haul.date : todayUK();
  let next = Math.max(0, ...db.items.map(row => Number(row.id) || 0));
  const from = haul.from.trim();
  const items = haul.pieces.map((p, i) => ({
    id: String(++next).padStart(4, '0'),
    name: (p.name.trim() || [p.color, p.brand, p.garment].filter(Boolean).join(' ') || 'Haul piece ' + (i + 1)).slice(0, 120),
    brand: p.brand.trim(), garment: p.garment, size: p.size.trim(), color: p.color, condition: p.condition,
    notes: from ? 'Bought at ' + from : '', cost: costs[i], price: p.price, photos: p.photos.slice(0, 4),
    status: 'In Stock', platform: 'Vinted', seller: typeof sellerDefault === 'function' ? sellerDefault() : '',
    purchasedAt: date, purchaseDateReviewed: true, stage: '', receivedAt: date, listedAt: '',
    material: p.extra?.material || '', measurements: '', flaws: p.extra?.flaws || '', listingTitle: p.extra?.listingTitle || '', listingDescription: p.extra?.listingDescription || '',
    listingUrl: '', listingNotes: '', location: '', refundedAt: '', sale: null, refund: null
  }));
  try {
    await persist({...db, items: [...db.items, ...items]});
    haulClose(true); render();
    pipNotify({tone: 'go', tab: 'Stock', title: items.length + ' piece' + (items.length === 1 ? '' : 's') + ' added', body: gbp(costs.reduce((a, b) => a + b, 0)) + ' of stock' + (from ? ' from ' + from : '')});
  } catch (error) {
    if (haul) { haul.saving = false; haulPaintFoot(); }
    toast((error.message || 'Couldn’t add them.') + ' Your pieces are still here.');
  }
}

document.addEventListener('change', e => {
  const t = e.target;
  if (!t.closest('.haul-sheet') || !haul) return;
  if (t.matches('[data-haul-shot], [data-haul-files]')) { haulAddFiles(t.files || []); t.value = ''; return; }
  if (t.matches('[data-haul-extra]')) { haulAddFiles(t.files || [], t.closest('[data-haul-key]').dataset.haulKey); t.value = ''; return; }
  if (t.matches('[data-haul-date]')) haul.date = t.value || todayUK();
});
document.addEventListener('input', e => {
  const t = e.target;
  if (!t.closest('.haul-sheet') || !haul) return;
  if (t.matches('[data-haul-total]')) { haul.total = haulMoney(t.value); haulRepaintCosts(); return; }
  if (t.matches('[data-haul-from]')) { haul.from = t.value; return; }
  const f = t.dataset.haulF, p = f && haul.pieces.find(x => x.key === t.closest('[data-haul-key]')?.dataset.haulKey);
  if (!p) return;
  if (f === 'cost') { p.cost = haulMoney(t.value); haulRepaintCosts(t); }
  else { p[f] = t.value; p.edited.add(f); }
});
// Costs change as you type: update the placeholders in place so the field you're typing in keeps focus.
function haulRepaintCosts(/** @type {any} */ _from) {
  const costs = haulSplit(haul.total, haul.pieces);
  haul.pieces.forEach((p, i) => { const input = document.querySelector('[data-haul-key="' + p.key + '"] [data-haul-f="cost"]'); if (input) input.placeholder = gbp(costs[i]); });
  haulPaintFoot();
}
document.addEventListener('click', e => {
  const t = e.target;
  if (t.closest('[data-haul-open]')) { e.preventDefault(); haulOpen(); return; }
  if (!t.closest('.haul-sheet')) return;
  if (t.closest('[data-haul-close]')) { haulClose(t.closest('.row-sheet-back') ? false : false); return; }
  if (t.closest('[data-haul-upgrade]')) { openUpgrade('Pip fills in every piece of a haul on Stockroom Pro.'); return; }
  if (t.closest('[data-haul-save]')) { haulSave(); return; }
  const del = t.closest('[data-haul-del]');
  if (del && haul) { const key = del.closest('[data-haul-key]').dataset.haulKey; haul.pieces = haul.pieces.filter(p => p.key !== key); haulPaint(); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.querySelector('.haul-sheet')) haulClose(); });

// Entry point: the top of Add stock.
if (typeof onHook === 'function') onHook('afterOpenQuickAdd', () => {
  const form = document.getElementById('quickAddForm');
  if (!form || form.querySelector('.qa-haul')) return;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'qa-haul'; b.dataset.haulOpen = '';
  b.innerHTML = uiIcon('camera', 16) + '<span><b>Lots of pieces?</b> Haul mode: snap them all, add them in one go</span><em aria-hidden="true">›</em>';
  form.prepend(b);
});
