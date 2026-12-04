'use strict';
// Import past sales and stock from a spreadsheet, so day one shows real profit instead of an empty app.
// CSV from Excel, Google Sheets, Numbers or Vinted tracking sheets. Columns are guessed from their headings
// (English, French, German, Polish), checked in a preview, and the whole import can be undone in one tap.

const IM_FIELDS = [
  ['name', 'Item', true, /^(item|item name|name|title|product|description|article|nom|artikel|bezeichnung|nazwa|przedmiot|opis)$/],
  ['sale', 'Sold for', false, /(sold for|sale price|selling price|sold price|^sold$|^sale$|revenue|^price sold|prix de vente|vendu|verkaufspreis|verkauft|cena sprzedaży|sprzedane za)/],
  ['cost', 'Paid', false, /(paid|cost|buy price|bought for|purchase price|^bought$|prix d'achat|achat|einkaufspreis|einkauf|cena zakupu|koszt|kupione za)/],
  ['soldAt', 'Date sold', false, /(date sold|sold date|sale date|sold on|^sold at$|date de vente|verkaufsdatum|data sprzedaży)/],
  ['purchasedAt', 'Date bought', false, /(date bought|bought date|purchase date|bought on|date d'achat|kaufdatum|data zakupu)/],
  ['platform', 'Sold on', false, /(platform|sold on|^site$|marketplace|^where$|plateforme|plattform|platforma)/],
  ['brand', 'Brand', false, /^(brand|label|marque|marke|marka)$/],
  ['size', 'Size', false, /^(size|taille|größe|grösse|rozmiar)$/],
  ['fees', 'Fees', false, /(fee|fees|frais|gebühr|prowizja)/],
  ['postage', 'Postage', false, /(postage|shipping|delivery|p&p|envoi|versand|wysyłka)/]
];
const IM_MAX_ROWS = 2000;
let imState = null;

// ---------- Reading the file ----------
function imParseCsv(text) {
  text = String(text || '').replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const delim = [',', ';', '\t'].map(d => [d, firstLine.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map(r => r.map(x => x.trim())).filter(r => r.some(Boolean));
}
// "£12.50", "12,50 €", "1,234.50", "1.234,50", "-" → number or null.
function imMoney(v) {
  let s = String(v ?? '').replace(/[^\d,.\-]/g, '');
  if (!s || s === '-') return null;
  const lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.');
  if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(Math.abs(n) * 100) / 100 : null;
}
// Dates: 2025-03-12, 12/03/2025, 12.03.25, 12 Mar 2025, Mar 12 2025. dayFirst decides 03/04 (UK default).
const IM_MONTHS = {jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12};
function imDate(v, dayFirst = true) {
  const s = String(v || '').trim().toLowerCase();
  if (!s) return '';
  let y, m, d, x;
  if ((x = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) [y, m, d] = [+x[1], +x[2], +x[3]];
  else if ((x = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) { const a = +x[1], b = +x[2]; y = +x[3]; [d, m] = dayFirst ? [a, b] : [b, a]; }
  else if ((x = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?,?\s+(\d{2,4})/))) [d, m, y] = [+x[1], IM_MONTHS[x[2].slice(0, x[2] === 'sept' ? 4 : 3)], +x[3]];
  else if ((x = s.match(/^([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{2,4})/))) [m, d, y] = [IM_MONTHS[x[1].slice(0, 3)], +x[2], +x[3]];
  else return '';
  if (y < 100) y += 2000;
  if (!m || m > 12 || !d || d > 31 || y < 2000 || y > 2100) return '';
  const iso = y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  return new Date(iso + 'T12:00:00Z').toISOString().slice(0, 10) === iso ? iso : '';
}
function imGuessDayFirst(values) {
  for (const v of values) { const x = String(v || '').match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/); if (x) { if (+x[1] > 12) return true; if (+x[2] > 12) return false; } }
  return true;
}
function imPlatform(v, fallback) {
  const s = String(v || '').toLowerCase();
  return /depop/.test(s) ? 'Depop' : /ebay/.test(s) ? 'eBay' : /vestiaire/.test(s) ? 'Vestiaire' : /vinted/.test(s) ? 'Vinted' : fallback;
}
function imGuessMap(headers) {
  const map = {}, used = new Set();
  for (const [key, , , re] of IM_FIELDS) {
    const i = headers.findIndex((h, n) => !used.has(n) && re.test(h.toLowerCase().trim()));
    if (i >= 0) { map[key] = i; used.add(i); }
  }
  return map;
}

// ---------- Turning rows into stock and sales ----------
function imBuild(state) {
  const {rows, map, dayFirst, fallbackDate, platform} = state;
  const get = (r, k) => map[k] === undefined || map[k] === '' ? '' : r[map[k]] ?? '';
  const today = typeof todayUK === 'function' ? todayUK() : new Date().toISOString().slice(0, 10);
  const seen = new Set((db.trades || []).map(t => [String(t.name).toLowerCase(), Number(t.amount), t.soldAt].join('|')));
  const out = {sold: [], stock: [], skipped: []};
  rows.slice(0, IM_MAX_ROWS).forEach((r, n) => {
    const line = n + 2, name = String(get(r, 'name')).replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!name) { out.skipped.push({line, why: 'No item name'}); return; }
    const sale = imMoney(get(r, 'sale')), cost = imMoney(get(r, 'cost')) ?? 0;
    let soldAt = imDate(get(r, 'soldAt'), dayFirst), purchasedAt = imDate(get(r, 'purchasedAt'), dayFirst);
    const row = {line, name, cost, brand: String(get(r, 'brand')).slice(0, 60), size: String(get(r, 'size')).slice(0, 30),
      platform: imPlatform(get(r, 'platform'), platform), fees: imMoney(get(r, 'fees')) || 0, postage: imMoney(get(r, 'postage')) || 0};
    if (sale && sale > 0) {
      if (!soldAt) soldAt = map.soldAt === undefined || map.soldAt === '' ? fallbackDate : '';
      if (!soldAt) { out.skipped.push({line, why: 'Sold, but the date isn’t readable'}); return; }
      if (soldAt > today) { out.skipped.push({line, why: 'Sale date is in the future'}); return; }
      if (purchasedAt && purchasedAt > soldAt) purchasedAt = soldAt;
      const key = [name.toLowerCase(), sale, soldAt].join('|');
      if (seen.has(key)) { out.skipped.push({line, why: 'Already in Stockroom'}); return; }
      seen.add(key);
      out.sold.push({...row, sale, soldAt, purchasedAt: purchasedAt || soldAt});
    } else {
      out.stock.push({...row, purchasedAt: purchasedAt && purchasedAt <= today ? purchasedAt : today});
    }
  });
  const room = Math.max(0, 3000 - (db.trades || []).length);
  if (out.sold.length > room) { out.sold.splice(room).forEach(r => out.skipped.push({line: r.line, why: 'Stockroom holds 3,000 sales per account'})); }
  if (rows.length > IM_MAX_ROWS) out.skipped.push({line: IM_MAX_ROWS + 2, why: 'Only the first ' + IM_MAX_ROWS + ' rows are imported at once'});
  return out;
}
const imId = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
function imApply(data, built, importId) {
  const next = cloneWorkspace(data);
  next.trades ||= [];
  const base = {price: null, refund: null, photos: [], stage: '', importId, source: 'import'};
  for (const r of built.sold) {
    const id = imId();
    next.items.push({...base, id, name: r.name, brand: r.brand, size: r.size, cost: r.cost, status: 'Sold', sale: r.sale, soldAt: r.soldAt, purchasedAt: r.purchasedAt, platform: r.platform});
    const trade = {id: imId(), itemId: id, name: r.name, cost: r.cost, amount: r.sale, soldAt: r.soldAt, listedAt: '', refunds: [], orderId: '', platform: r.platform,
      // History: already posted, delivered and paid, so none of it lands in To post or the bell.
      postedAt: r.soldAt, completedAt: r.soldAt, paidAt: r.soldAt, paidAmount: r.sale};
    if (typeof setSaleCosts === 'function') setSaleCosts(trade, {postage: r.postage, fees: r.fees});
    next.trades.push(trade);
  }
  for (const r of built.stock)
    next.items.push({...base, id: imId(), name: r.name, brand: r.brand, size: r.size, cost: r.cost, status: 'In Stock', sale: null, purchasedAt: r.purchasedAt, platform: r.platform});
  return next;
}
function imUndo(data, importId) {
  const gone = new Set(data.items.filter(i => i.importId === importId).map(i => i.id));
  return {...cloneWorkspace(data), items: data.items.filter(i => !gone.has(i.id)), trades: (data.trades || []).filter(t => !gone.has(t.itemId))};
}
function imLastImport() {
  const items = (db?.items || []).filter(i => i.importId);
  if (!items.length) return null;
  const id = items.at(-1).importId;
  return {id, count: items.filter(i => i.importId === id).length};
}

// ---------- The sheet ----------
function imOpen() {
  if (isReadOnly()) return;
  imState = {step: 'file'};
  document.querySelector('.im-sheet')?.remove();
  const el = document.createElement('div');
  el.className = 'row-sheet xl-sheet im-sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Import past sales');
  el.innerHTML = '<div class="row-sheet-back" data-im-close></div><div class="row-sheet-card xl-sheet-card im-card"></div>';
  document.body.append(el);
  imPaint();
  requestAnimationFrame(() => el.classList.add('open'));
  if (typeof navPushLayer === 'function') navPushLayer(el);
  if (typeof billingInfo !== 'undefined' && !billingInfo && typeof loadBilling === 'function') loadBilling().then(() => { if (imState?.step === 'map') imPaint(); });
}
function imClose() {
  const el = document.querySelector('.im-sheet');
  if (!el) return;
  el.classList.remove('open');
  if (typeof navLayerClosed === 'function') navLayerClosed(el);
  setTimeout(() => el.remove(), 200);
  imState = null;
}
function imPaint() {
  const card = document.querySelector('.im-sheet .im-card');
  if (!card || !imState) return;
  const head = t => '<div class="xl-sheet-head"><h3>' + t + '</h3><button type="button" class="xl-x" data-im-close aria-label="Close">×</button></div>';
  if (imState.step === 'file') {
    card.innerHTML = head('Bring in your past sales') +
      '<p class="im-lead">Already tracking sales in a spreadsheet? Bring them in and Stockroom shows your real profit from day one.</p>' +
      '<label class="im-drop"><input type="file" accept=".csv,text/csv,text/plain,.tsv" data-im-file><b>Choose a CSV file</b><span>One row per item. Sold rows become sales; rows without a sale price become stock.</span></label>' +
      '<details class="im-how"><summary>How do I get a CSV?</summary><ul><li>Excel: File → Save a copy → CSV UTF-8 (.csv)</li><li>Google Sheets: File → Download → Comma-separated values (.csv)</li><li>Numbers: File → Export To → CSV</li></ul><p>Columns can be in any order. Item name is the only one you need; sold price, what you paid and dates make your profit right.</p></details>' +
      '<button type="button" class="link im-sample" data-im-sample>Download an example file</button>';
    return;
  }
  if (imState.step === 'map') {
    const {headers, rows, map} = imState, built = imBuild(imState);
    imState.built = built;
    const opts = i => '<option value="">Not in my file</option>' + headers.map((h, n) => '<option value="' + n + '"' + (String(map[i]) === String(n) ? ' selected' : '') + '>' + esc(h || 'Column ' + (n + 1)) + '</option>').join('');
    const pro = account?.plan === 'pro' || account?.role === 'admin';
    const left = !pro && billingInfo && Number.isFinite(billingInfo.limit) ? Math.max(0, billingInfo.limit - billingInfo.used) : null;
    const over = left !== null && built.stock.length > left;
    const sample = built.sold.slice(0, 4).map(r => '<tr><td>' + esc(r.name) + '</td><td>' + gbp(r.cost) + '</td><td>' + gbp(r.sale) + '</td><td>' + esc(new Date(r.soldAt + 'T12:00:00').toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: '2-digit'})) + '</td></tr>').join('');
    const profit = built.sold.reduce((n, r) => n + r.sale - r.cost - r.fees - r.postage, 0);
    const noName = map.name === undefined || map.name === '';
    const matched = IM_FIELDS.filter(([k]) => map[k] !== undefined && map[k] !== '').length;
    const columns = '<div class="im-map">' + IM_FIELDS.map(([k, label, req]) => '<label class="seller-field"><span>' + label + (req ? '' : ' <small>optional</small>') + '</span><select data-im-map="' + k + '">' + opts(k) + '</select></label>').join('') + '</div>' +
      '<div class="im-row2"><label class="seller-field"><span>Dates are written</span><select data-im-dayfirst><option value="1"' + (imState.dayFirst ? ' selected' : '') + '>Day first (31/12/2025)</option><option value="0"' + (imState.dayFirst ? '' : ' selected') + '>Month first (12/31/2025)</option></select></label>' +
      '<label class="seller-field"><span>Sold on, if not in the file</span><select data-im-platform>' + ['Vinted', 'Depop', 'eBay', 'Vestiaire'].map(p => '<option' + (imState.platform === p ? ' selected' : '') + ' value="' + p + '">' + (p === 'Vestiaire' ? 'Vestiaire Collective' : p) + '</option>').join('') + '</select></label></div>';
    card.innerHTML = head('Check before importing') +
      '<p class="im-lead"><b>' + esc(imState.file) + '</b>: ' + rows.length + ' rows.</p>' +
      (noName ? '<p class="im-warn">Stockroom couldn’t find the item names. Pick that column below.</p>' : '') +
      '<div class="im-summary" aria-live="polite"><div><b>' + built.sold.length + '</b><span>sales</span></div><div><b>' + built.stock.length + '</b><span>pieces in stock</span></div><div><b>' + gbp(profit) + '</b><span>profit</span></div></div>' +
      (sample ? '<table class="im-preview"><thead><tr><th>Item</th><th>Paid</th><th>Sold</th><th>Date</th></tr></thead><tbody>' + sample + '</tbody></table>' : '') +
      (built.skipped.length ? '<details class="im-skip"><summary>' + built.skipped.length + ' row' + (built.skipped.length === 1 ? '' : 's') + ' won’t be imported</summary><ul>' + built.skipped.slice(0, 50).map(s => '<li>Row ' + s.line + ': ' + esc(s.why) + '</li>').join('') + '</ul></details>' : '') +
      (map.soldAt === undefined || map.soldAt === '' ? '<label class="seller-field"><span>Your file has no sale dates. Date to use for them</span><input type="date" data-im-fallback value="' + esc(imState.fallbackDate) + '" max="' + esc(todayUK()) + '"></label>' : '') +
      (over ? '<p class="im-warn">Past sales are free to import. Stock counts towards your Free allowance: ' + left + ' of these ' + built.stock.length + ' pieces fit this month. Go Pro to bring them all in, or import just your sales.</p>' : '') +
      '<div class="im-actions">' +
        (over ? '<button type="button" class="secondary" data-im-go="sold"' + (built.sold.length ? '' : ' disabled') + '>Import ' + built.sold.length + ' sales only</button>' : '') +
        '<button type="button" class="action" data-im-go="all"' + ((built.sold.length + built.stock.length) && !noName ? '' : ' disabled') + '>Import ' + (built.sold.length + built.stock.length) + ' rows</button></div>' +
      '<details class="im-cols"' + (noName || imState.colsOpen ? ' open' : '') + '><summary>Columns: ' + matched + ' matched. Something wrong? Change them</summary>' + columns + '</details>';
    return;
  }
  if (imState.step === 'done') {
    card.innerHTML = head('Done') + '<div class="im-done">' + (typeof pipFaceSvg === 'function' ? pipFaceSvg(48) : '') +
      '<p><b>' + imState.result.sold + ' sales and ' + imState.result.stock + ' pieces added.</b> Your profit, reports and tax now include them.</p></div>' +
      '<div class="im-actions"><button type="button" class="secondary" data-im-undo>Undo import</button><button type="button" class="action" data-im-finish>See my profit</button></div>';
  }
}
async function imRead(file) {
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) { toast('That file is over 5 MB. Split it into smaller files.'); return; }
  if (/\.(xlsx|xls|numbers)$/i.test(file.name)) { toast('Save it as CSV first: in Excel, File → Save a copy → CSV.'); return; }
  const rows = imParseCsv(await file.text());
  if (rows.length < 2) { toast('That file has no rows under the headings.'); return; }
  const headers = rows[0].map(h => h.slice(0, 60)), body = rows.slice(1);
  const map = imGuessMap(headers);
  const dates = map.soldAt !== undefined ? body.map(r => r[map.soldAt]) : map.purchasedAt !== undefined ? body.map(r => r[map.purchasedAt]) : [];
  imState = {step: 'map', file: file.name.slice(0, 80), headers, rows: body, map, dayFirst: imGuessDayFirst(dates), fallbackDate: todayUK(), platform: 'Vinted'};
  imPaint();
}
async function imGo(which) {
  const built = {...imState.built, ...(which === 'sold' ? {stock: []} : {})};
  const importId = imId();
  const btns = document.querySelectorAll('.im-sheet [data-im-go]');
  btns.forEach(b => { b.disabled = true; }); btns[btns.length - 1].textContent = 'Importing…';
  try {
    await persist(imApply(db, built, importId));
    render();
    imState = {step: 'done', importId, result: {sold: built.sold.length, stock: built.stock.length}};
    imPaint();
  } catch (error) {
    toast(error.message || 'Couldn’t import that.');
    btns.forEach(b => { b.disabled = false; }); imPaint();
  }
}
async function imUndoLast(importId) {
  try { await persist(imUndo(db, importId)); render(); toast('Import undone.'); } catch (error) { toast(error.message); }
}

document.addEventListener('change', e => {
  const t = e.target;
  if (t.matches('[data-im-file]')) { imRead(t.files?.[0]); return; }
  if (!imState || imState.step !== 'map') return;
  if (t.matches('[data-im-map]')) { imState.map[t.dataset.imMap] = t.value === '' ? '' : Number(t.value); imState.colsOpen = true; imPaint(); }
  else if (t.matches('[data-im-dayfirst]')) { imState.dayFirst = t.value === '1'; imState.colsOpen = true; imPaint(); }
  else if (t.matches('[data-im-platform]')) { imState.platform = t.value; imState.colsOpen = true; imPaint(); }
  else if (t.matches('[data-im-fallback]')) { imState.fallbackDate = t.value || todayUK(); imPaint(); }
});
document.addEventListener('click', async e => {
  const t = e.target;
  if (t.closest('[data-im-open]')) { e.preventDefault(); imOpen(); return; }
  const undoBtn = t.closest('[data-im-undo-last]');
  if (undoBtn) {
    if (undoBtn.dataset.confirm !== '1') { undoBtn.dataset.confirm = '1'; undoBtn.textContent = 'Tap to confirm'; return; }
    await imUndoLast(undoBtn.dataset.imUndoLast); return;
  }
  if (!t.closest('.im-sheet')) return;
  if (t.closest('[data-im-close]')) { imClose(); return; }
  if (t.closest('[data-im-sample]')) {
    const csv = 'Item,Brand,Size,Paid,Sold for,Date bought,Date sold,Sold on,Postage\nNike Air Max 90,Nike,UK 9,12.00,45.00,02/09/2025,14/09/2025,Vinted,\nRalph Lauren knit,Ralph Lauren,M,4.50,28.00,10/09/2025,01/10/2025,Depop,3.20\nLevi’s 501 jeans,Levi’s,W32,6.00,,15/10/2025,,,\n';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], {type: 'text/csv'})); a.download = 'stockroom-import-example.csv';
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return;
  }
  const go = t.closest('[data-im-go]');
  if (go) { imGo(go.dataset.imGo); return; }
  if (t.closest('[data-im-undo]')) { const id = imState.importId; imClose(); await imUndoLast(id); return; }
  if (t.closest('[data-im-finish]')) { imClose(); navigate('Dashboard'); render(); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.querySelector('.im-sheet')) imClose(); });

// Settings → Data & backups: import row, and undo for the last import.
if (typeof stDataBody === 'function') {
  const imDataBase = stDataBody;
  stDataBody = function () {
    const html = imDataBase(), last = imLastImport(), at = html.indexOf('<div class="st-group"><h3 class="st-title">Backups');
    const group = stGroup('Import',
      stRow('upload', 'Import past sales', 'From a spreadsheet (CSV). Sales and stock, with a preview first.', '<button type="button" class="st-btn" data-im-open' + (isReadOnly() ? ' disabled' : '') + '>Import</button>') +
      (last ? stRow('download', 'Last import: ' + last.count + ' rows', 'Takes out everything that import added.', '<button type="button" class="st-btn" data-im-undo-last="' + esc(last.id) + '">Undo</button>') : ''));
    return at < 0 ? html + group : html.slice(0, at) + group + html.slice(at);
  };
}
