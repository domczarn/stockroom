'use strict';
// Screenshots → Stockroom, the phone version of the Chrome extension. Pip reads each screenshot and works out
// what it is: a listing (opens Add stock filled in), a page of orders (the same preview as the extension) or a
// drop-off QR / label (attached to the sale it belongs to). Android shares straight in; iPhone picks from Photos.

const SR_SHOTS_MAX = 20;
async function srShrink(file) {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const c = document.createElement('canvas'); c.width = Math.round(bitmap.width * scale); c.height = Math.round(bitmap.height * scale);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bitmap, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', .85);
  } finally { bitmap.close(); }
}
// A steady id for an order row read from a screenshot, so sending the same screenshots twice adds nothing.
function srOrderId(o) {
  let h = 2166136261;
  for (const ch of (o.title.toLowerCase() + '|' + o.price.toFixed(2))) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return 'shot-' + (h >>> 0).toString(16).padStart(8, '0');
}
// Rows that appear on two overlapping screenshots count once (same title, price and status, next to each other).
function srMergeOrders(pages) {
  const out = [];
  for (const page of pages) for (const o of page) {
    if (out.some(p => p.title === o.title && p.price === o.price && p.status === o.status)) continue;
    out.push(o);
  }
  return out;
}
// Which sale a QR / label belongs to: the named piece if Pip read a name, else the only sale still waiting for one.
function srLabelTarget(label) {
  const rows = awaitingPost();
  if (!rows.length) return {rows};
  if (label.title) {
    const scored = rows.map(r => ({r, s: typeof auScore === 'function' ? auScore(label.title, r.item) : (r.item.name.toLowerCase().includes(label.title.toLowerCase()) ? 1 : 0)})).sort((a, b) => b.s - a.s);
    if (scored[0].s >= 0.5 && (scored.length === 1 || scored[0].s - scored[1].s >= 0.15)) return {rows, row: scored[0].r};
  }
  const without = rows.filter(r => !r.item.shipQr);
  return {rows, row: without.length === 1 ? without[0] : null};
}
async function srAttachLabel(row, label, file) {
  const next = cloneWorkspace(db), item = next.items.find(i => i.id === row.item.id);
  if (!item) return;
  Object.assign(item, {shipQr: await qrImage(file), shipQrAt: todayUK(), ...(label.code ? {shipCode: label.code} : {}), ...(label.carrier && !item.shipCarrier ? {shipCarrier: label.carrier} : {})});
  await persist(next);
  toast('QR saved to #' + item.id + ' ' + item.name + '. It’s pinned to the top until you post it.');
  render();
}

// ---------- A small sheet for the two questions screenshots can't answer ----------
function srSheet(title, bodyHtml) {
  document.querySelector('.sr-sheet')?.remove();
  const el = document.createElement('div');
  el.className = 'row-sheet xl-sheet sr-sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', title);
  el.innerHTML = '<div class="row-sheet-back" data-sr-close></div><div class="row-sheet-card xl-sheet-card im-card"><div class="xl-sheet-head"><h3>' + esc(title) + '</h3><button type="button" class="xl-x" data-sr-close aria-label="Close">×</button></div>' + bodyHtml + '</div>';
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add('open'));
  if (typeof navPushLayer === 'function') navPushLayer(el);
  return el;
}
function srCloseSheet() {
  const el = document.querySelector('.sr-sheet');
  if (!el) return;
  el.classList.remove('open'); if (typeof navLayerClosed === 'function') navLayerClosed(el);
  setTimeout(() => el.remove(), 200);
}
let srPending = null;   // what the open sheet is asking about
function srAskListing(item, photo, sold, fakes) {
  srPending = {kind: 'listing', item, photo, sold, fakes};
  srSheet('Add this piece', '<p class="im-lead"><b>' + esc(item.name) + '</b>' + (item.price != null ? ' · ' + gbp(item.price) : '') + '</p>' +
    '<div class="im-actions sr-choice"><button type="button" class="action" data-sr-mode="selling">I’m selling this</button><button type="button" class="secondary" data-sr-mode="bought">I bought this</button></div>');
}
function srAskLabel(label, file, rows) {
  srPending = {kind: 'label', label, file};
  srSheet('Which sale is this QR for?', '<p class="im-lead">' + (label.carrier ? esc(label.carrier) + ' · ' : '') + 'Pick the piece you’re posting.</p><ul class="vo-list sr-pick">' +
    rows.slice(0, 30).map(r => '<li><button type="button" data-sr-label="' + esc(r.item.id) + '"><span class="vo-thumb">' + ((r.item.photos || [])[0] ? '<img src="' + esc(r.item.photos[0]) + '" alt="">' : '') + '</span><span class="vo-name">#' + esc(r.item.id) + ' ' + esc(r.item.name) + '</span><span class="vo-right">' + (r.item.shipQr ? '<small>has a QR</small>' : '') + '</span></button></li>').join('') + '</ul>');
}

// ---------- Reading ----------
let srBusy = false;
async function srRead(files, {fromShare = false} = {}) {
  files = [...files].filter(f => /^image\//.test(f.type)).slice(0, SR_SHOTS_MAX);
  if (!files.length || srBusy || isReadOnly()) return;
  srBusy = true;
  toast('Pip is reading ' + files.length + ' screenshot' + (files.length === 1 ? '' : 's') + '…');
  const results = new Array(files.length);
  let failed = '';
  try {
    for (let i = 0; i < files.length; i += 2) {
      await Promise.all(files.slice(i, i + 2).map(async (file, k) => {
        try { results[i + k] = {file, ...(await api('/api/pip/screen', {method: 'POST', body: JSON.stringify({image: await srShrink(file)})}))}; }
        catch (error) { results[i + k] = {file, kind: 'error'}; failed ||= error.message; }
      }));
    }
  } finally { srBusy = false; }
  const got = results.filter(Boolean);
  const labels = got.filter(r => r.kind === 'label'), listings = got.filter(r => r.kind === 'listing'), pages = got.filter(r => r.kind === 'orders');
  // QR codes and labels: straight onto their sale, or ask which one.
  for (const r of labels) {
    const {rows, row} = srLabelTarget(r);
    if (!rows.length) { toast('That’s a shipping QR, but nothing is waiting to be posted.'); continue; }
    if (row) await srAttachLabel(row, r, r.file);
    else { srAskLabel(r, r.file, rows); return; }
  }
  if (pages.length) {
    const side = pages.filter(p => p.side === 'sold').length > pages.length / 2 ? 'sold' : 'bought';
    const orders = srMergeOrders(pages.map(p => p.orders)).map(o => ({...o, id: srOrderId(o), photo: ''}));
    const platform = pages.map(p => p.platform).find(Boolean) || 'Vinted';
    const p = voCheckPayload({side, orders, platform});
    if (p) { voOpen(p); return; }
  }
  if (listings.length) {
    const r = listings[0];
    let photo = '';
    try { photo = (await cropListingPhoto(r.file)).image; } catch {}
    srAskListing(r.item, photo, r.sold, r.fakes);
    return;
  }
  if (labels.length) return;
  if (fromShare && typeof addShots === 'function') { srFallbackToPhotos(files); return; }
  toast(failed || 'Pip couldn’t find a listing, orders or a QR code in that. Try a screenshot of the whole screen.');
}
// Shared screenshots that aren't a listing, orders or a label: use them as item photos, as before.
function srFallbackToPhotos(files) {
  const dialog = shotDialog(); shotState.rows = []; renderShots(); document.getElementById('shotError').textContent = '';
  if (!dialog.open) dialog.showModal ? dialog.showModal() : dialog.setAttribute('open', '');
  addShots(files);
}
function srPick() {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = 'image/*'; input.multiple = true;
  input.onchange = () => { const files = [...input.files]; if (files.length) { document.getElementById('quickAdd')?.close?.(); srRead(files); } };
  input.click();
}

document.addEventListener('click', async e => {
  const t = e.target;
  if (t.closest('[data-sr-pick]')) { srPick(); return; }
  if (!t.closest('.sr-sheet')) return;
  if (t.closest('[data-sr-close]')) { srPending = null; srCloseSheet(); return; }
  const mode = t.closest('[data-sr-mode]')?.dataset.srMode;
  if (mode && srPending?.kind === 'listing') {
    const {item, photo, sold, fakes} = srPending; srPending = null; srCloseSheet();
    viOpen({mode, url: '', platform: item.platform || 'Vinted', name: item.name, brand: item.brand, size: item.size, color: item.color, condition: item.condition, price: item.price, description: item.description,
      garment: item.garment, material: item.material, flaws: item.flaws || [], sold, fakes, photos: photo ? [photo] : []});
    return;
  }
  const pick = t.closest('[data-sr-label]')?.dataset.srLabel;
  if (pick && srPending?.kind === 'label') {
    const {label, file} = srPending; srPending = null; srCloseSheet();
    const row = awaitingPost().find(r => r.item.id === pick);
    if (row) try { await srAttachLabel(row, label, file); } catch (error) { toast(error.message); }
  }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.querySelector('.sr-sheet')) { srPending = null; srCloseSheet(); } });

// Entry point in Add stock, under haul mode.
if (typeof onHook === 'function') onHook('afterOpenQuickAdd', () => {
  const form = document.getElementById('quickAddForm');
  if (!form || form.querySelector('.qa-shots')) return;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'qa-haul qa-shots'; b.dataset.srPick = '';
  b.innerHTML = uiIcon('image', 16) + '<span><b>From screenshots</b> A listing, your orders page or a drop-off QR. Pip reads it</span><em aria-hidden="true">›</em>';
  const haul = form.querySelector('.qa-haul');
  haul ? haul.after(b) : form.prepend(b);
});
