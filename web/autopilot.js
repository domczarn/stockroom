'use strict';
// Pip's autopilot: the jobs that used to need a tap now happen by themselves, quietly, in the background.
//  • Prices any stock with no asking price: your own similar sales first (free), otherwise Pip's estimate.
//  • Writes the Vinted title and description once a piece has a photo (Pro).
//  • Marks a piece as listed the moment you paste its Vinted link.
// It never overwrites anything you typed, skips anything open in an editor, and stops for the day at a plan limit.

const AP_KEY = 'stockroom-autopilot', AP_LOG_KEY = 'stockroom-autopilot-log';
const AP_BUDGET = {price: 15, listing: 8};   // per app session, so a big import can't burn through AI credit
let apTimer = 0, apRunning = false, apTried = new Set(), apSpent = {price: 0, listing: 0}, apStopped = {};

function apSettings() {
  const base = {price: true, listing: true, listed: true};
  try { return {...base, ...JSON.parse(localStorage.getItem(AP_KEY) || '{}')}; } catch { return base; }
}
function apSet(key, on) { const s = {...apSettings(), [key]: on}; try { localStorage.setItem(AP_KEY, JSON.stringify(s)); } catch {} }
function apLog() { try { const l = JSON.parse(localStorage.getItem(AP_LOG_KEY) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; } }
function apNote(entry) { const l = [{...entry, at: new Date().toISOString()}, ...apLog()].slice(0, 30); try { localStorage.setItem(AP_LOG_KEY, JSON.stringify(l)); } catch {} }

const apKey = item => [item.brand, item.garment, item.name, item.size, item.condition].map(v => String(v || '').trim().toLowerCase()).join('|').slice(0, 180);
const apLive = item => item && !item.deletedAt && item.status === 'In Stock';
const apWorkflow = item => typeof stockWorkflow === 'function' ? stockWorkflow(item) : '';
const apHasPhoto = item => (item.photos || []).some(p => typeof photoUrl !== 'function' || photoUrl(p));
const apPro = () => account?.plan === 'pro';
// Never touch the workspace while you're editing, adding stock, in a practice run, offline or read-only.
const apBusy = () => !account || !db || isReadOnly() || !navigator.onLine || (typeof tutOn !== 'undefined' && tutOn) ||
  Boolean(document.querySelector('dialog[open]')) || (typeof cloudSaving !== 'undefined' && cloudSaving);

function apJobs() {
  const s = apSettings(), jobs = [];
  for (const item of db.items) {
    if (!apLive(item)) continue;
    // A pasted Vinted link means it's live: no separate "mark listed" tap.
    if (s.listed && item.listingUrl && !item.pipListedUndone && ['ready', 'photos'].includes(apWorkflow(item))) jobs.push({kind: 'listed', item});
    const key = apKey(item);
    if (s.price && !(Number(item.price) > 0) && (item.brand || item.garment || String(item.name || '').trim().length >= 4) && item.pipPriceKey !== key && !apTried.has('price:' + item.id + ':' + key))
      jobs.push({kind: 'price', item, key});
    if (s.listing && apPro() && !item.pipListingUndone && apHasPhoto(item) && apWorkflow(item) !== 'arriving' && !String(item.listingDescription || '').trim() && !String(item.listingTitle || '').trim() && !apTried.has('listing:' + item.id))
      jobs.push({kind: 'listing', item});
  }
  return jobs.filter(j => j.kind === 'listed' || (!apStopped[j.kind] && apSpent[j.kind] < AP_BUDGET[j.kind]));
}

// Apply a change to the latest copy of one item, if it still needs it.
async function apUpdate(id, change) {
  const current = db.items.find(i => i.id === id);
  if (!current) return false;
  const next = change(current);
  if (!next || next === current) return false;
  await persist({...db, items: db.items.map(i => i.id === id ? next : i)});
  return true;
}

async function apPrice(job) {
  const {item, key} = job;
  apTried.add('price:' + item.id + ':' + key);
  let result = null;
  // Free and instant: what your own similar pieces sold for.
  const guide = typeof priceGuide === 'function' ? priceGuide({id: item.id, name: item.name, brand: item.brand, garment: item.garment}) : null;
  if (guide && guide.count >= 2) result = {suggested: guide.suggest, low: guide.low, high: guide.high, why: 'From ' + guide.count + ' similar pieces you’ve sold.', source: 'history'};
  else {
    apSpent.price++;
    const cover = (item.photos || [])[0], photo = cover && typeof listingPhotoData === 'function' ? await listingPhotoData(typeof cover === 'string' ? cover : cover.url || '') : null;
    const r = typeof region === 'function' ? region() : null;
    const res = await api('/api/pip/price', {method: 'POST', body: JSON.stringify({
      item: {brand: item.brand || '', garment: item.garment || '', name: item.name || '', size: item.size || '', color: item.color || '', condition: item.condition || '', flaws: item.flaws || ''},
      market: r ? {site: r.site, currency: r.currency} : undefined, ...(photo ? {photo} : {})})});
    result = {...res, source: 'pip'};
  }
  const done = await apUpdate(item.id, it => {
    if (!apLive(it) || Number(it.price) > 0 || apKey(it) !== key) return it;   // you filled it in, or changed the details, meanwhile
    return {...it, price: result.suggested, pipPrice: result.suggested, pipLow: result.low, pipHigh: result.high, pipWhy: String(result.why || '').slice(0, 200), pipPriceKey: key, pipPricedAt: todayUK()};
  });
  if (done) apNote({kind: 'price', id: item.id, name: item.name, value: result.suggested});
  return done;
}

async function apListing(job) {
  const {item} = job;
  apTried.add('listing:' + item.id);
  apSpent.listing++;
  const cover = (item.photos || [])[0];
  const image = typeof listingPhotoData === 'function' ? await listingPhotoData(typeof cover === 'string' ? cover : cover?.url || '') : null;
  const {listing} = await api('/api/vision/write-listing', {method: 'POST', body: JSON.stringify({image, item: {
    name: item.name, brand: item.brand, garment: item.garment, size: item.size, color: item.color, condition: item.condition,
    flaws: item.flaws, material: item.material, measurements: item.measurements, notes: item.notes}})});
  if (!listing?.title || !listing?.description) return false;
  const title = typeof withStockNo === 'function' ? withStockNo(listing.title, item.id) : listing.title;
  const description = listing.description + (listing.hashtags?.length ? '\n\n' + listing.hashtags.join(' ') : '');
  const done = await apUpdate(item.id, it => (!apLive(it) || String(it.listingTitle || '').trim() || String(it.listingDescription || '').trim()) ? it : {...it, listingTitle: title.slice(0, 150), listingDescription: description.slice(0, 20000), pipListingAt: todayUK(), pipListingTitle: title.slice(0, 150)});
  if (done) apNote({kind: 'listing', id: item.id, name: item.name});
  return done;
}

async function apListed(job) {
  const done = await apUpdate(job.item.id, it => apLive(it) && it.listingUrl && ['ready', 'photos'].includes(apWorkflow(it)) ? {...it, stage: 'Listed', listedAt: it.listedAt || todayUK(), pipListedAt: todayUK()} : it);
  if (done) apNote({kind: 'listed', id: job.item.id, name: job.item.name});
  return done;
}

async function apRun() {
  if (apRunning || apBusy()) return;
  apRunning = true;
  const tally = {price: 0, listing: 0, listed: 0};
  try {
    for (let guard = 0; guard < 40; guard++) {
      if (apBusy()) break;
      const job = apJobs()[0];
      if (!job) break;
      try {
        const ok = await (job.kind === 'price' ? apPrice(job) : job.kind === 'listing' ? apListing(job) : apListed(job));
        if (ok) tally[job.kind]++;
      } catch (error) {
        // Plan limit (402), AI allowance or rate limit: stop that job for this session, keep the rest going.
        if ([402, 403, 429, 503].includes(error.status) || /limit|allowance|Pro/i.test(error.message || '')) apStopped[job.kind] = true;
      }
      await new Promise(r => setTimeout(r, 1200));
    }
  } finally { apRunning = false; }
  const said = [tally.price && 'priced ' + tally.price + ' piece' + (tally.price === 1 ? '' : 's'), tally.listing && 'wrote ' + tally.listing + ' listing' + (tally.listing === 1 ? '' : 's'),
    tally.listed && 'marked ' + tally.listed + ' as listed'].filter(Boolean);
  if (said.length) {
    if (typeof render === 'function' && !document.querySelector('dialog[open]')) render();
    toast('Pip ' + (said.length > 1 ? said.slice(0, -1).join(', ') + ' and ' + said.at(-1) : said[0]) + '. Check them in Stock.');
  }
}
function apSchedule(delay = 2500) { clearTimeout(apTimer); apTimer = setTimeout(() => apRun().catch(() => {}), delay); }
onHook('afterRender', () => apSchedule());
// Dialogs closing (editor saved, Add stock done) is the natural moment to pick up new work.
document.addEventListener('close', () => apSchedule(1500), true);
window.addEventListener('online', () => apSchedule(1500));

// ---------- Settings → Pip autopilot ----------
const AP_CHOICES = [
  ['price', 'Price new stock', 'Anything without an asking price gets one: from your own similar sales when there are some, otherwise Pip’s estimate for your Vinted site. Your own price always wins.'],
  ['listing', 'Write listings', 'Once a piece has a photo, Pip writes the Vinted title, description and hashtags, ready to copy. Pro.'],
  ['listed', 'Mark listed from the link', 'Paste the Vinted link on a piece and it moves to Listed with today’s date.'],
];
function apCanUndo(e) {
  const it = db?.items.find(i => i.id === e.id);
  return Boolean(it && !isReadOnly() && (e.kind === 'price' ? apPriceLive(it) : e.kind === 'listing' ? apListingLive(it) : apListedLive(it)));
}
function apPanel() {
  const s = apSettings(), log = apLog().slice(0, 8);
  const when = iso => { const d = Math.round((Date.now() - Date.parse(iso)) / 6e4); return d < 1 ? 'just now' : d < 60 ? d + ' min ago' : d < 1440 ? Math.round(d / 60) + ' h ago' : Math.round(d / 1440) + ' d ago'; };
  const what = e => e.kind === 'price' ? 'Priced ' + esc(e.name) + ' at ' + gbp(e.value) : e.kind === 'listing' ? 'Wrote the listing for ' + esc(e.name) : 'Marked ' + esc(e.name) + ' as listed';
  return '<div class="st-group"><h3 class="st-title">What Pip does for you</h3><div class="st-card">' + AP_CHOICES.map(([id, label, help]) =>
    '<label class="st-row st-toggle">' + stIcon('autopilot') + '<span class="st-text"><b>' + label + (id === 'listing' && !apPro() ? ' <span class="st-pill">Pro</span>' : '') + '</b><small>' + help + '</small></span><span class="st-right"><span class="st-switch"><input type="checkbox" data-ap-set="' + id + '"' + (s[id] ? ' checked' : '') + '><span></span></span></span></label>').join('') +
    '</div><p class="st-foot">Pip never changes a price or text you’ve typed yourself, and never touches Vinted.</p></div>' +
    '<div class="st-group"><h3 class="st-title">Recently</h3><div class="st-card">' + (log.length ? log.map(e =>
      '<div class="st-row"><span class="st-text"><b>' + what(e) + '</b><small>' + when(e.at) + '</small></span>' + (apCanUndo(e) ? '<span class="st-right"><button type="button" class="ap-undo" data-ap-undo="' + e.kind + ':' + esc(e.id) + '">Undo</button></span>' : '') + '</div>').join('') :
      '<div class="st-row"><span class="st-text"><b>Nothing yet</b><small>Add a piece without a price and watch it fill in.</small></span></div>') + '</div></div>';
}
if (typeof ST_PATHS !== 'undefined') ST_PATHS.autopilot = 'M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z';
if (typeof settingsSections !== 'undefined' && typeof organisedSettings === 'function') {
  settingsSections.splice(1, 0, ['autopilot', 'Pip autopilot', 'Pricing and listings, done for you']);
  const apBaseSettings = organisedSettings;
  organisedSettings = function () {
    const html = apBaseSettings(), at = html.indexOf('<section class="panel settings-panel st-panel" data-settings-panel="business"');
    const panel = settingsPanel('autopilot', 'Pip autopilot', 'The busywork Pip handles by itself, so you only check and copy.', apPanel());
    return at < 0 ? html : html.slice(0, at) + panel + html.slice(at);
  };
}
document.addEventListener('change', event => {
  const box = event.target.closest('[data-ap-set]');
  if (!box) return;
  apSet(box.dataset.apSet, box.checked);
  toast(box.checked ? 'On. Pip will take care of it.' : 'Off.');
  if (box.checked) { apTried = new Set(); apStopped = {}; apSchedule(800); }
});

// ---------- In Add stock and the editor: the price fills itself in ----------
// Uses Pip's suggestion straight away while the price box is empty. Typing your own price turns this off for that form.
function apFormFill(form) {
  if (!apSettings().price || !form) return;
  const price = form.elements.price, box = form.querySelector('.pg-hint');
  if (!price || !box || (price.value !== '' && !price.dataset.apAuto)) return;
  const use = box.querySelector('[data-pg-use]');
  if (use) {
    const value = Number(use.dataset.pgUse).toFixed(2);
    if (price.value !== value) { price.value = value; price.dataset.apAuto = '1'; price.dispatchEvent(new Event('input', {bubbles: true})); }
    box.classList.add('ap-filled');
    use.textContent = '✓ Filled in'; use.disabled = true;
    return;
  }
  const ask = box.querySelector('[data-pg-ask]'), f = form.elements;
  const key = [f.brand?.value, f.garment?.value, f.name?.value].map(v => String(v || '').trim().toLowerCase()).join('|');
  if (!ask || ask.disabled || form.dataset.apAsked === key || !(f.brand?.value || f.garment?.value) || String(f.name?.value || '').trim().length < 3) return;
  clearTimeout(form._apAsk);
  form._apAsk = setTimeout(() => {
    if (!form.isConnected || form.dataset.apAsked === key || (price.value !== '' && !price.dataset.apAuto)) return;
    form.dataset.apAsked = key;
    ask.dataset.auto = '1';
    ask.click();
    let tries = 0;
    const wait = setInterval(() => { if (++tries > 40 || box.querySelector('[data-pg-use]')) { clearInterval(wait); apFormFill(form); } }, 400);
  }, 1500);
}
if (typeof pgRefresh === 'function') {
  const apBasePg = pgRefresh;
  pgRefresh = function (form) { apBasePg(form); try { apFormFill(form); } catch {} };
}
document.addEventListener('input', event => { if (event.isTrusted && event.target.name === 'price') delete event.target.dataset.apAuto; });

// ---------- Undo: everything Pip did by itself can be taken back in one tap ----------
const apPriceLive = item => item.pipPricedAt && Number(item.price) === Number(item.pipPrice) && Number(item.price) > 0;
const apListingLive = item => item.pipListingAt && item.listingTitle && item.listingTitle === item.pipListingTitle;
const apListedLive = item => item.pipListedAt && item.stage === 'Listed';
function apPriceNote(item) {
  if (!apPriceLive(item) || isReadOnly()) return '';
  return '<p class="ap-note"><span>Pip set this price' + (item.pipWhy ? ': ' + esc(item.pipWhy) : '.') + '</span><button type="button" class="ap-undo" data-ap-undo="price:' + esc(item.id) + '">Undo</button></p>';
}
function apListingNote(item) {
  if (!apListingLive(item) || isReadOnly()) return '';
  return '<p class="ap-note"><span>Written by Pip. Check the size and any flaws before you copy it.</span><button type="button" class="ap-undo" data-ap-undo="listing:' + esc(item.id) + '">Undo</button></p>';
}
async function apUndo(kind, id) {
  const done = await apUpdate(id, it => {
    if (kind === 'price' && apPriceLive(it)) return {...it, price: null, pipPricedAt: '', pipUndone: true};   // pipPriceKey stays, so Pip won't price it again
    if (kind === 'listing' && apListingLive(it)) return {...it, listingTitle: '', listingDescription: '', pipListingAt: '', pipListingTitle: '', pipListingUndone: true};
    if (kind === 'listed' && apListedLive(it)) return {...it, stage: '', listedAt: '', pipListedAt: '', pipListedUndone: true};
    return it;
  });
  if (done) { render(); toast(kind === 'price' ? 'Price removed. Pip won’t price this piece again.' : kind === 'listing' ? 'Listing removed. Pip won’t rewrite it.' : 'Back to not listed.'); }
}
document.addEventListener('click', event => {
  const b = event.target.closest('[data-ap-undo]');
  if (!b || isReadOnly()) return;
  event.preventDefault(); event.stopPropagation();
  const [kind, id] = b.dataset.apUndo.split(':');
  apUndo(kind, id).catch(error => toast(error.message));
}, true);
