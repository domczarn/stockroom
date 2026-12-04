'use strict';
// Vinted-style "Add stock": photos first, then simple rows, one save button.
// Editing an existing item still opens the full editor.

// New stock opens the quick sheet; existing items open the full editor (openFullItem in app.js).
function openItem(item, pane) { return item ? openFullItem(item, pane) : openQuickAdd(); }

const quick = {photos: [], busy: false, arrived: false, condition: ''};
const CONDITIONS = ['New with tags', 'New without tags', 'Very good', 'Good', 'Satisfactory'];

function recentValues(field, limit = 12) {
  return [...new Set(db.items.filter(row => !row.deletedAt && row[field]).slice().reverse().map(row => String(row[field]).trim()))].slice(0, limit);
}

const QA_COMMON = {
  brand: ['Nike', 'Ralph Lauren', 'The North Face', 'Adidas', 'Carhartt', 'Stone Island', 'Lacoste', 'Tommy Hilfiger', 'Levi\'s', 'Patagonia', 'Berghaus', 'Columbia'],
  garment: ['Hoodie', 'Sweatshirt', 'Jumper', 'Quarter Zip', 'Zip Up', 'Jacket', 'Coat', 'Windbreaker', 'Fleece', 'T-Shirt', 'Polo Shirt', 'Shirt', 'Jeans', 'Joggers', 'Trousers', 'Shorts', 'Trainers'],
  size: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
  color: ['Black', 'White', 'Grey', 'Navy', 'Blue', 'Green', 'Red', 'Beige', 'Brown', 'Pink', 'Multi']
};
// One row of tap-to-choose chips: your recent picks first, then common ones, then "Other".
// Type freely, or tap a suggestion. Suggestions narrow down as you type.
function qaPick(field, label) {
  return '<div class="qa-row qa-pick" data-qa-pick="' + field + '"><span>' + label + '</span>' +
    '<input name="' + field + '" class="qa-other" placeholder="Type or tap a suggestion" autocomplete="off" enterkeyhint="next">' +
    '<div class="qa-chips" aria-label="Suggested ' + label.toLowerCase() + '"></div></div>';
}
function qaFillPicks(form) {
  for (const row of form.querySelectorAll('[data-qa-pick]')) {
    const field = row.dataset.qaPick, recent = recentValues(field, 6);
    const seen = new Set(), list = [...recent, ...QA_COMMON[field]].filter(v => { const k = v.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, field === 'size' ? 9 : 10);
    if (field === 'size') list.sort((a, b) => (QA_COMMON.size.indexOf(a) + 1 || 99) - (QA_COMMON.size.indexOf(b) + 1 || 99));
    row.querySelector('.qa-chips').innerHTML = list.map(v => '<button type="button" data-v="' + esc(v) + '">' + esc(v) + '</button>').join('');
  }
  qaSyncPicks(form);
}
function qaSyncPicks(form) {
  for (const row of form.querySelectorAll('[data-qa-pick]')) {
    const input = row.querySelector('input'), value = input.value.trim().toLowerCase();
    const exact = [...row.querySelectorAll('[data-v]')].some(b => b.dataset.v.toLowerCase() === value);
    row.querySelectorAll('[data-v]').forEach(b => {
      const v = b.dataset.v.toLowerCase();
      b.setAttribute('aria-pressed', String(!!value && v === value));
      // While typing, only show suggestions that fit what you've typed (all of them once one is picked).
      b.hidden = !!value && !exact && !v.includes(value);
    });
  }
  for (const box of form.querySelectorAll('[data-qa-money]')) {
    const v = Number(form.elements[box.dataset.qaMoney].value);
    box.querySelectorAll('[data-v]').forEach(b => b.setAttribute('aria-pressed', String(form.elements[box.dataset.qaMoney].value !== '' && Number(b.dataset.v) === v)));
  }
  const d = form.elements.purchasedAt.value, t = todayUK(), y = new Date(Date.parse(t) - 864e5).toISOString().slice(0, 10);
  form.querySelectorAll('[data-qa-date] [data-d]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.d === '0' ? d === t : b.dataset.d === '1' ? d === y : !form.elements.purchasedAt.hidden)));
}
document.addEventListener('click', event => {
  const form = event.target.closest('#quickAddForm');
  if (!form) return;
  const pick = event.target.closest('[data-qa-pick] [data-v]');
  if (pick) {
    const input = pick.closest('[data-qa-pick]').querySelector('input');
    input.value = pick.getAttribute('aria-pressed') === 'true' ? '' : pick.dataset.v;
    qaSyncPicks(form); if (typeof pgRefresh === 'function') pgRefresh(form); return;
  }
  const money = event.target.closest('[data-qa-money] [data-v]');
  if (money) { const input = form.elements[money.closest('[data-qa-money]').dataset.qaMoney]; input.value = money.getAttribute('aria-pressed') === 'true' ? '' : Number(money.dataset.v).toFixed(2); qaSyncPicks(form); if (typeof pgRefresh === 'function') pgRefresh(form); return; }
  const day = event.target.closest('[data-qa-date] [data-d]');
  if (day) {
    const input = form.elements.purchasedAt;
    if (day.dataset.d === 'pick') { input.hidden = false; try { input.showPicker?.(); } catch { input.focus(); } }
    else { input.hidden = true; input.value = new Date(Date.parse(todayUK()) - Number(day.dataset.d) * 864e5).toISOString().slice(0, 10); }
    qaSyncPicks(form);
  }
});
document.addEventListener('input', event => { const form = event.target.closest('#quickAddForm'); if (form && event.target.matches('[name=cost],[name=price],[name=purchasedAt],[data-qa-pick] input')) qaSyncPicks(form); });

function quickSheet() {
  let dialog = document.getElementById('quickAdd');
  if (dialog) return dialog;
  dialog = document.createElement('dialog');
  dialog.id = 'quickAdd';
  dialog.className = 'quick-add';
  dialog.innerHTML =
    '<header class="qa-top"><button type="button" class="qa-x" data-qa-close aria-label="Close">✕</button><h2>Add stock</h2><span></span></header>' +
    '<form id="quickAddForm" novalidate>' +
    '<section class="qa-photos"><div id="qaGrid" class="qa-grid"></div>' +
    '<label class="qa-upload"><input type="file" id="qaFiles" accept="image/*" multiple hidden><span class="qa-up-ico" aria-hidden="true">＋</span><span>Add photos</span><small>Or a Vinted screenshot, and Pip fills in the details</small></label>' +
    '<div class="qa-reading" id="qaReading" hidden><span class="qa-pip"></span><div><strong>Pip is reading your screenshot…</strong><small>Title, brand, size, condition, colour and price</small></div></div></section>' +
    '<section class="qa-group qa-link"><label class="qa-field"><span>Vinted link <small>optional · fills the title and brand</small></span>' +
      '<input name="vintedUrl" type="url" inputmode="url" placeholder="Paste the listing link" autocomplete="off"></label></section>' +
    // Tap, don't type: every detail has one-tap choices, with "Other" for anything unusual.
    '<section class="qa-group"><h3 class="qa-title">The piece</h3>' +
      qaPick('brand', 'Brand') + qaPick('garment', 'Category') + qaPick('size', 'Size') + qaPick('color', 'Colour') +
      '<div class="qa-row qa-cond"><span>Condition</span><div class="qa-chips" id="qaCondition">' +
        CONDITIONS.map(c => '<button type="button" data-qa-cond="' + c + '">' + c + '</button>').join('') + '</div></div>' +
    '</section>' +
    '<section class="qa-group"><h3 class="qa-title">Money &amp; dates</h3>' +
      '<div class="qa-row qa-pick"><span>Price paid</span><div class="qa-chips" data-qa-money="cost">' + [0, 3, 5, 8, 10, 12, 15, 20].map(v => '<button type="button" data-v="' + v + '">' + (v ? (typeof gbp === 'function' ? gbp(v).replace(/[.,]00(?=\D*$)/, '') : '£' + v) : 'Free') + '</button>').join('') + '</div><span class="qa-money">' + (typeof curSym === 'function' ? curSym() : '£') + '<input name="cost" inputmode="decimal" placeholder="other amount" autocomplete="off"></span></div>' +
      '<div class="qa-row qa-pick"><span>Selling for <small>optional</small></span><div class="qa-chips" data-qa-money="price">' + [10, 15, 20, 25, 30, 40, 50].map(v => '<button type="button" data-v="' + v + '">' + (typeof gbp === 'function' ? gbp(v).replace(/[.,]00(?=\D*$)/, '') : '£' + v) + '</button>').join('') + '</div><span class="qa-money">' + (typeof curSym === 'function' ? curSym() : '£') + '<input name="price" inputmode="decimal" placeholder="other amount" autocomplete="off"></span></div>' +
      '<div class="pg-hint qa-pg" aria-live="polite"></div>' +
      '<div class="qa-row qa-pick"><span>Bought</span><div class="qa-chips" data-qa-date><button type="button" data-d="0">Today</button><button type="button" data-d="1">Yesterday</button><button type="button" data-d="pick">Pick a date</button></div><input type="date" name="purchasedAt" class="qa-date" hidden></div>' +
      '<div class="qa-row"><span>Delivery</span><div class="qa-seg" role="group"><button type="button" data-qa-arrived="false">On its way</button><button type="button" data-qa-arrived="true">Got it</button></div></div>' +
    '</section>' +
    '<section class="qa-group"><h3 class="qa-title">Title &amp; notes</h3>' +
      '<label class="qa-field"><span>Title <small>optional · we build it from your choices</small></span><input name="name" maxlength="120" placeholder="e.g. Black Nike Windbreaker" autocomplete="off"></label>' +
      '<label class="qa-field"><span>Notes <small>optional</small></span><textarea name="notes" rows="2" placeholder="e.g. worn once, no flaws"></textarea></label>' +
    '</section>' +
    '<p id="qaError" class="qa-error" role="alert"></p>' +
    '<div class="qa-links"><button type="button" class="link qa-more" data-scan-receipt>Scan a receipt instead</button><button type="button" class="link qa-more" data-qa-more>Full editor</button></div>' +
    '<footer class="qa-foot"><button type="submit" class="action" id="qaSave">Add to stock</button></footer>' +
    '</form>';
  document.body.append(dialog);
  dialog.querySelector('#qaFiles').onchange = event => addQuickPhotos([...event.target.files]).finally(() => { event.target.value = ''; });
  dialog.querySelector('[name=vintedUrl]').addEventListener('input', event => fillFromVintedLink(event.target.value));
  dialog.querySelector('#quickAddForm').onsubmit = event => { event.preventDefault(); void saveQuick(); };
  return dialog;
}

function syncQuick() { syncQuickView(); runHooks('afterSyncQuick'); }
function syncQuickView() {
  const grid = document.getElementById('qaGrid');
  grid.innerHTML = quick.photos.map((src, i) => '<figure><img src="' + src + '" alt=""><button type="button" data-qa-remove="' + i + '" aria-label="Remove photo">✕</button>' + (i === 0 ? '<span>Cover</span>' : '') + '</figure>').join('');
  grid.hidden = !quick.photos.length;
  document.querySelector('.qa-upload').classList.toggle('compact', quick.photos.length > 0);
  document.querySelector('.qa-upload').hidden = quick.photos.length >= 4;
  document.querySelectorAll('[data-qa-cond]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.qaCond === quick.condition)));
  document.querySelectorAll('[data-qa-arrived]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.qaArrived === String(quick.arrived))));
  document.getElementById('qaSave').disabled = quick.busy;
  const form = document.getElementById('quickAddForm'); if (form) qaSyncPicks(form);
}

function openQuickAdd() { const opened = openQuickAddView(); runHooks('afterOpenQuickAdd'); return opened; }
function openQuickAddView() {
  if (!db || isReadOnly()) { toast('This account is read-only.'); return; }
  const dialog = quickSheet();
  const form = dialog.querySelector('form');
  form.reset();
  Object.assign(quick, {photos: [], busy: false, arrived: false, condition: '', read: false});
  document.getElementById('qaReading').hidden = true;
  form.elements.purchasedAt.value = todayUK();
  form.elements.purchasedAt.max = todayUK();
  form.elements.purchasedAt.hidden = true;
  qaFillPicks(form);
  document.getElementById('qaError').textContent = '';
  syncQuick();
  if (typeof pgRefresh === 'function') pgRefresh(form);
  dialog.showModal ? dialog.showModal() : dialog.setAttribute('open', '');
  dialog.scrollTop = 0;
}

async function addQuickPhotos(files) {
  const error = document.getElementById('qaError');
  const room = 4 - quick.photos.length;
  if (!files.length || room <= 0) return;
  quick.busy = true; syncQuick(); error.textContent = 'Adding photos…';
  try {
    for (const file of files.slice(0, room)) {
      const bitmap = await createImageBitmap(file);
      const tall = bitmap.height / bitmap.width > 1.8; bitmap.close();
      if (tall && typeof cropListingPhoto === 'function') {
        const crop = await cropListingPhoto(file);
        quick.photos.push(crop.image);
        if (!quick.read && account?.plan === 'pro') { quick.read = true; void readListing(file); }
      } else quick.photos.push(await compressPhoto(file));
    }
    error.textContent = files.length > room ? 'Only 4 photos per item. Extra photos were skipped.' : '';
  } catch (e) {
    error.textContent = e.message || 'That photo could not be opened.';
  } finally { quick.busy = false; syncQuick(); }
}

// Vinted links carry the listing title in the URL: /items/1234567890-nike-windbreaker-jacket.
// Read it from the link itself; nothing is fetched from Vinted.
const KNOWN_BRANDS = ['Nike','Adidas','Ralph Lauren','Polo Ralph Lauren','The North Face','North Face','True Religion','Berghaus','ASICS','Carhartt','Stone Island','Lacoste','Tommy Hilfiger','Levi\'s','Patagonia','Arc\'teryx','New Balance','Under Armour','Puma','Reebok','Champion','Fila','Columbia','Barbour','Hugo Boss','Boss','Calvin Klein','Diesel','Stussy','Supreme','Corteiz','Trapstar','Moncler','Canada Goose','Burberry','Gucci','Zara','H&M','Uniqlo','Jordan','Umbro','Kappa','Ellesse','Fred Perry','Ben Sherman','CP Company','Napapijri','Salomon','Montbell','Mammut','Rab','Helly Hansen','Timberland','Dickies','Vans','Converse','Sergio Tacchini'];
function fillFromVintedLink(value) {
  const form = document.getElementById('quickAddForm');
  let url;
  try { url = new URL(value.trim()); } catch { return; }
  if (!/(^|\.)vinted\.[a-z.]+$/i.test(url.hostname)) { document.getElementById('qaError').textContent = 'That is not a Vinted link.'; return; }
  const slug = (url.pathname.match(/\/items\/\d+-([^/?#]+)/) || [])[1];
  if (!slug) { document.getElementById('qaError').textContent = 'Could not read a title from that link.'; return; }
  const words = decodeURIComponent(slug).replace(/[-_]+/g, ' ').trim();
  const title = words.replace(/\b([a-z])/g, c => c.toUpperCase()).replace(/\b(Xs|Xxl|Xl|Uk)\b/g, w => w.toUpperCase());
  if (!form.elements.name.value.trim()) form.elements.name.value = title;
  const brands = [...new Set([...recentValues('brand', 60), ...KNOWN_BRANDS])].sort((a, b) => b.length - a.length);
  const brand = brands.find(b => new RegExp('\\b' + b.replace(/[.*+?^${}()|[\]\\']/g, '.?') + '\\b', 'i').test(words));
  if (brand && !form.elements.brand.value.trim()) form.elements.brand.value = brand;
  const size = (words.match(/\bsize (xxs|xs|s|m|l|xl|xxl|xxxl|\d{1,2})\b/i) || words.match(/\b(xxs|xs|xl|xxl|xxxl|small|medium|large)\b/i) || [])[1];
  if (size && !form.elements.size.value.trim()) form.elements.size.value = ({small: 'S', medium: 'M', large: 'L'})[size.toLowerCase()] || size.toUpperCase();
  if (!form.elements.notes.value.includes(url.origin + url.pathname)) form.elements.notes.value = (form.elements.notes.value ? form.elements.notes.value + '\n' : '') + 'Bought from: ' + url.origin + url.pathname;
  document.getElementById('qaError').textContent = 'Filled from the link. Add photos and what you paid.';
  qaSyncPicks(form);
  form.querySelectorAll('[name=name],[name=brand],[name=size]').forEach(el => { if (el.value) { el.closest('.qa-field,.qa-row')?.classList.remove('qa-flash'); void el.offsetWidth; el.closest('.qa-field,.qa-row')?.classList.add('qa-flash'); } });
}

// Send the full screenshot to Pip (Workers AI) and fill only the fields that are still empty.
async function screenshotForReading(file) {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1000 / bitmap.width), canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.8);
  } finally { bitmap.close(); }
}
async function readListing(file) {
  const panel = document.getElementById('qaReading'), error = document.getElementById('qaError');
  const form = document.getElementById('quickAddForm');
  panel.hidden = false; panel.classList.remove('done');
  try {
    const {listing} = await api('/api/vision/listing', {method: 'POST', body: JSON.stringify({image: await screenshotForReading(file)})});
    if (!document.getElementById('quickAdd').open) return;
    const filled = [];
    const set = (name, value) => { const el = form.elements[name]; if (value && el && !el.value.trim()) { el.value = value; filled.push(el); } };
    set('name', listing.title); set('brand', listing.brand); set('size', listing.size); set('color', listing.colour);
    set('garment', listing.category); set('notes', listing.description);
    if (listing.price && !form.elements.cost.value.trim()) { form.elements.cost.value = listing.price.toFixed(2); filled.push(form.elements.cost); }
    if (listing.condition && !quick.condition) { quick.condition = listing.condition; syncQuick(); }
    filled.forEach(el => { const row = el.closest('.qa-field,.qa-row'); row?.classList.remove('qa-flash'); void row?.offsetWidth; row?.classList.add('qa-flash'); });
    panel.classList.add('done');
    if (typeof pgRefresh === 'function') pgRefresh(form);
    qaSyncPicks(form);
    panel.querySelector('strong').textContent = filled.length || listing.condition ? 'Pip filled in the details' : 'Pip could not find listing details';
    panel.querySelector('small').textContent = listing.price ? 'Price paid uses the listing price. Add buyer protection and postage if you want them counted.' : 'Check everything before saving.';
  } catch (e) {
    panel.hidden = true;
    error.textContent = (e.message || 'Could not read the screenshot.') + ' You can still fill it in yourself.';
  }
}

const money = value => { const n = Number(String(value).replace(/[£,\s]/g, '')); return String(value).trim() === '' ? null : n; };

async function saveQuick() {
  if (quick.busy) return;
  const form = document.getElementById('quickAddForm');
  const error = document.getElementById('qaError');
  const f = Object.fromEntries(new FormData(form));
  const cost = money(f.cost), price = money(f.price);
  if (!f.name.trim()) f.name = [f.color, f.brand, f.garment].map(v => (v || '').trim()).filter(Boolean).join(' ');
  if (!f.name.trim()) { error.textContent = 'Pick a brand or category, or add a title.'; return; }
  if (cost === null || !Number.isFinite(cost) || cost < 0) { error.textContent = 'Enter what you paid.'; form.elements.cost.focus(); return; }
  if (price !== null && (!Number.isFinite(price) || price < 0)) { error.textContent = 'Selling price must be a number.'; form.elements.price.focus(); return; }
  const today = todayUK();
  const item = {
    id: String(Math.max(0, ...db.items.map(row => Number(row.id) || 0)) + 1).padStart(4, '0'),
    name: f.name.trim(), brand: f.brand.trim(), garment: f.garment.trim(), size: f.size.trim(), color: f.color.trim(),
    condition: quick.condition, notes: f.notes.trim(), cost: Math.round(cost * 100) / 100,
    price: price === null ? null : Math.round(price * 100) / 100,
    photos: [...quick.photos], status: 'In Stock', platform: quick.extra?.platform || 'Vinted',
    seller: typeof sellerDefault === 'function' ? sellerDefault() : '',
    purchasedAt: f.purchasedAt || today, purchaseDateReviewed: true,
    stage: quick.extra?.listed ? 'Listed' : quick.arrived ? '' : 'Awaiting delivery', receivedAt: quick.arrived ? today : '',
    listedAt: quick.extra?.listed ? today : '', material: quick.extra?.material || '', measurements: '', flaws: quick.extra?.flaws || '', listingTitle: quick.extra?.listingTitle || '', listingDescription: quick.extra?.listingDescription || '', listingUrl: quick.extra?.listingUrl || '', listingNotes: '', location: '', ...(quick.extra?.links || {}),
    refundedAt: '', sale: null, refund: null
  };
  quick.busy = true; syncQuick(); error.textContent = 'Saving…';
  try {
    await persist({...db, items: [...db.items, item]});
    document.getElementById('quickAdd').close();
    render();
    pipNotify({tone: 'go', tab: 'Stock', title: 'Added to stock', body: item.name + ' · ' + gbp(item.cost)});
  } catch (e) {
    error.textContent = (e.message || 'Could not save.') + ' Your details are still here.';
  } finally { quick.busy = false; if (document.getElementById('quickAdd').open) syncQuick(); }
}

document.addEventListener('click', event => {
  if (!event.target.closest('#quickAdd')) return;
  if (event.target.closest('[data-qa-close]')) { document.getElementById('quickAdd').close(); return; }
  const cond = event.target.closest('[data-qa-cond]');
  if (cond) { quick.condition = quick.condition === cond.dataset.qaCond ? '' : cond.dataset.qaCond; syncQuick(); return; }
  const arrived = event.target.closest('[data-qa-arrived]');
  if (arrived) { quick.arrived = arrived.dataset.qaArrived === 'true'; syncQuick(); return; }
  const remove = event.target.closest('[data-qa-remove]');
  if (remove) { quick.photos.splice(Number(remove.dataset.qaRemove), 1); syncQuick(); return; }
  if (event.target.closest('[data-qa-more]')) { document.getElementById('quickAdd').close(); openFullItem(null); }
});
