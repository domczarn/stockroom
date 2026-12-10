'use strict';
// Orders sent from the Chrome extension's button on Vinted → My orders. Bought orders become stock; sold orders
// mark the matching stock as sold. You see everything first and nothing is saved until you tap the button.

const VO_MAX = 300;
const voText = (v, max) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// Read and check what the extension sent. Anything odd is dropped rather than trusted.
function voCheckPayload(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.orders)) return null;
  const side = data.side === 'sold' ? 'sold' : 'bought', seen = new Set(), orders = [];
  for (const o of data.orders.slice(0, VO_MAX)) {
    const id = String(o?.id || '');
    if (!/^[A-Za-z0-9-]{6,64}$/.test(id) || seen.has(id)) continue;
    const title = voText(o.title, 120), price = Number(o.price);
    if (!title || !Number.isFinite(price) || price < 0 || price > 100000) continue;
    seen.add(id);
    const photo = typeof o.photo === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(o.photo) && o.photo.length < 400000 ? o.photo : '';
    orders.push({id, title, price: Math.round(price * 100) / 100, status: voText(o.status, 120), photo});
  }
  const platform = ['Vinted', 'eBay', 'Depop', 'Vestiaire'].includes(data.platform) ? data.platform : 'Vinted';
  return orders.length ? {side, orders, platform} : null;
}

const voCancelled = s => /cancel|refund|not sent|annul|storn|rembours|erstatt/i.test(s);
const voDone = s => /completed|accepted|finalis|abgeschlossen|zakończ|\bpaid out\b/i.test(s);
const voArrived = s => voDone(s) || /delivered|collected|livré|zugestellt|doręczon/i.test(s);
const voPosted = s => voArrived(s) || /sent|on its way|pick-up|dispatched|shipped|posted|envoy|versendet|wysłan/i.test(s);

// Your own stock number in a title ("... #0044") means it's one of your listings, so a sale, not a purchase.
function voOwnNo(data, o) { const tag = (o.title.match(/#(\d{3,6})\s*$/) || [])[1]; return tag && data.items.some(i => String(i.id) === tag) ? tag : ''; }
function voBrandWord(s) { return (String(s).toLowerCase().match(/[a-z]{4,}/) || [''])[0]; }
// True when most orders carry your own stock numbers: the batch was sent from the Sold tab.
function voLooksSold(data, p) { return p.side === 'bought' && p.orders.filter(o => voOwnNo(data, o)).length >= Math.max(1, p.orders.length / 2); }

// What would happen, without changing anything.
function voPlan(data, p) {
  const live = data.items.filter(i => !i.deletedAt), out = {add: [], sell: [], skip: []};
  const known = new Set([...data.items.map(i => i.vintedOrder), ...(data.trades || []).map(t => t.vintedOrder)].filter(Boolean));
  for (const o of p.orders) {
    if (known.has(o.id)) { out.skip.push({o, why: 'Already in Stockroom'}); continue; }
    if (voCancelled(o.status)) { out.skip.push({o, why: 'Cancelled or refunded'}); continue; }
    if (p.side === 'bought') {
      const own = voOwnNo(data, o);
      if (own) { out.skip.push({o, why: 'Has your stock number #' + own + ', so it’s one of your sales'}); continue; }
      const brand = voBrandWord(o.title);
      const twin = live.find(i => Math.abs(Number(i.cost) - o.price) < 0.01 &&
        (String(i.name).toLowerCase() === o.title.toLowerCase() || (typeof auScore === 'function' && auScore(o.title, i) >= 0.6) ||
          (brand && voBrandWord(i.name) === brand)));
      if (twin) { out.skip.push({o, why: 'Looks like #' + twin.id + ' you already have'}); continue; }
      out.add.push({o, arrived: voArrived(o.status)});
    } else {
      const tag = (o.title.match(/#([A-Za-z0-9]{2,12})\s*$/) || [])[1];
      let item = tag && live.find(i => String(i.id) === tag);
      if (!item && typeof auRank === 'function') {
        const ranked = auRank(o.title, live.filter(i => i.status === 'In Stock'));
        if (typeof auConfident === 'function' && auConfident(ranked)) item = ranked[0].item;
      }
      if (!item) { out.skip.push({o, why: 'Not in your stock'}); continue; }
      if (item.status !== 'In Stock') { out.skip.push({o, why: '#' + item.id + ' is already sold'}); continue; }
      const last = typeof lastTrade === 'function' ? lastTrade(data, item.id) : null;
      if (last && !last.refunds?.some(r => r.restock)) { out.skip.push({o, why: '#' + item.id + ' already has a sale'}); continue; }
      if (out.sell.some(s => s.item.id === item.id)) { out.skip.push({o, why: 'Two orders for #' + item.id }); continue; }
      out.sell.push({o, item, done: voDone(o.status), posted: voPosted(o.status)});
    }
  }
  return out;
}

function voApply(data, plan, opts) {
  const today = todayUK();
  let next = cloneWorkspace(data);
  let n = Math.max(0, ...next.items.map(i => Number(i.id) || 0));
  for (const {o, arrived} of plan.add.slice(0, opts.limit ?? plan.add.length)) {
    n += 1;
    next.items.push({
      id: String(n).padStart(4, '0'), name: o.title, brand: '', garment: '', size: '', color: '', condition: '', notes: '',
      cost: o.price, price: null, photos: o.photo ? [o.photo] : [], status: 'In Stock', platform: opts.platform || 'Vinted',
      seller: typeof sellerDefault === 'function' ? sellerDefault() : '',
      purchasedAt: today, purchaseDateReviewed: false, stage: arrived ? '' : 'Awaiting delivery', receivedAt: '',
      listedAt: '', sale: null, refund: null, refundedAt: '', vintedOrder: o.id, importId: opts.importId, source: 'vinted-orders'
    });
  }
  for (const {o, item, done, posted} of plan.sell) {
    const wanted = done ? opts.doneDate || today : today;
    const soldAt = item.purchasedAt && wanted < item.purchasedAt ? item.purchasedAt : wanted;
    next = recordSale(next, item.id, o.price, soldAt, null, 0);
    const trade = next.trades.at(-1);
    trade.vintedOrder = o.id;
    if (posted) trade.postedAt = soldAt;
    if (done) Object.assign(trade, {completedAt: soldAt, paidAt: soldAt, paidAmount: o.price});
  }
  return next;
}
function voUndo(data, importId) {
  return {...cloneWorkspace(data), items: data.items.filter(i => i.importId !== importId)};
}

// ---------- The sheet ----------
let voState = null;
function voOpen(p) {
  if (isReadOnly()) return;
  voState = {step: 'check', p, doneDate: todayUK()};
  document.querySelector('.vo-sheet')?.remove();
  const el = document.createElement('div');
  el.className = 'row-sheet xl-sheet vo-sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', p.side === 'sold' ? 'Your Vinted sales' : 'Your Vinted purchases');
  el.innerHTML = '<div class="row-sheet-back" data-vo-close></div><div class="row-sheet-card xl-sheet-card im-card"></div>';
  document.body.append(el);
  voPaint();
  requestAnimationFrame(() => el.classList.add('open'));
  if (typeof navPushLayer === 'function') navPushLayer(el);
  if (p.side === 'bought' && typeof billingInfo !== 'undefined' && !billingInfo && typeof loadBilling === 'function') loadBilling().then(() => voState?.step === 'check' && voPaint());
}
function voClose() {
  const el = document.querySelector('.vo-sheet');
  if (!el) return;
  el.classList.remove('open');
  if (typeof navLayerClosed === 'function') navLayerClosed(el);
  setTimeout(() => el.remove(), 200);
  voState = null;
}
function voPaint() {
  const card = document.querySelector('.vo-sheet .im-card');
  if (!card || !voState) return;
  const head = t => '<div class="xl-sheet-head"><h3>' + t + '</h3><button type="button" class="xl-x" data-vo-close aria-label="Close">×</button></div>';
  const {p} = voState;
  if (voState.step === 'done') {
    card.innerHTML = head('Done') + '<div class="im-done">' + (typeof pipFaceSvg === 'function' ? pipFaceSvg(48) : '') + '<p><b>' + esc(voState.msg) + '</b></p></div>' +
      '<div class="im-actions">' + (voState.importId ? '<button type="button" class="secondary" data-vo-undo>Undo</button>' : '') + '<button type="button" class="action" data-vo-finish>See my stock</button></div>';
    return;
  }
  const plan = voState.plan = voPlan(db, p);
  const skipped = plan.skip.length ? '<details class="im-skip"><summary>' + plan.skip.length + ' order' + (plan.skip.length === 1 ? '' : 's') + ' left out</summary><ul>' +
    plan.skip.slice(0, 100).map(s => '<li>' + esc(s.o.title) + ': ' + esc(s.why) + '</li>').join('') + '</ul></details>' : '';
  const row = (o, right) => '<li><span class="vo-thumb">' + (o.photo ? '<img src="' + o.photo + '" alt="">' : '') + '</span><span class="vo-name">' + esc(o.title) + '</span><span class="vo-right">' + right + '</span></li>';
  if (p.side === 'bought') {
    const pro = account?.plan === 'pro' || account?.role === 'admin';
    const left = !pro && billingInfo && Number.isFinite(billingInfo.limit) ? Math.max(0, billingInfo.limit - billingInfo.used) : null;
    const take = left === null ? plan.add.length : Math.min(left, plan.add.length);
    const arriving = plan.add.filter(a => !a.arrived).length;
    if (voLooksSold(db, p)) {
      card.innerHTML = head('These look like your sales') +
        '<p class="im-lead">Most of these orders carry your own stock numbers (like #' + esc(p.orders.map(o => voOwnNo(db, o)).find(Boolean)) + '), so they’re things you sold, not bought. Nothing has been added.</p>' +
        '<div class="im-actions"><button type="button" class="secondary" data-vo-close>Cancel</button><button type="button" class="action" data-vo-side="sold">Record them as sales</button></div>';
      return;
    }
    card.innerHTML = head('Add your Vinted purchases') +
      '<p class="im-lead">' + p.orders.length + ' orders read from ' + esc(p.platform || 'Vinted') + '. New ones go into your stock with what you paid' + (p.orders.some(o => o.photo) ? ' and the photo' : '') + '.</p>' +
      '<div class="im-summary"><div><b>' + plan.add.length + '</b><span>new pieces</span></div><div><b>' + arriving + '</b><span>still arriving</span></div><div><b>' + gbp(plan.add.reduce((n, a) => n + a.o.price, 0)) + '</b><span>spent</span></div></div>' +
      (plan.add.length ? '<ul class="vo-list">' + plan.add.slice(0, 60).map(a => row(a.o, gbp(a.o.price) + '<small>' + (a.arrived ? 'Here' : 'Arriving') + '</small>')).join('') + '</ul>' : '<p class="im-lead">Nothing new: these are all in Stockroom already.</p>') +
      skipped +
      (plan.add.length ? '<p class="footnote">The orders list doesn’t show dates, so they’re dated today. Brand and size are blank: add them when you list.</p>' : '') +
      (take < plan.add.length ? '<p class="im-warn">' + take + ' of these fit your Free allowance this month. Go Pro to add them all.</p>' : '') +
      '<div class="im-actions"><button type="button" class="action" data-vo-go' + (take ? '' : ' disabled') + ' data-limit="' + take + '">Add ' + take + ' to stock</button></div>';
  } else {
    const finished = plan.sell.filter(s => s.done).length;
    card.innerHTML = head('Record your Vinted sales') +
      '<p class="im-lead">' + p.orders.length + ' orders read from ' + esc(p.platform || 'Vinted') + ', matched to your stock by the #number in the title.</p>' +
      '<div class="im-summary"><div><b>' + plan.sell.length + '</b><span>sales to record</span></div><div><b>' + plan.skip.filter(s => /sold|Already/.test(s.why)).length + '</b><span>already recorded</span></div><div><b>' + gbp(plan.sell.reduce((n, s) => n + s.o.price - (Number(s.item.cost) || 0), 0)) + '</b><span>profit</span></div></div>' +
      (plan.sell.length ? '<ul class="vo-list">' + plan.sell.slice(0, 60).map(s => row(s.o, gbp(s.o.price) + '<small>#' + esc(s.item.id) + (s.done ? ' · finished' : '') + '</small>')).join('') + '</ul>' : '<p class="im-lead">Nothing to record: every sale here is in Stockroom already.</p>') +
      skipped +
      (finished ? '<label class="seller-field"><span>' + finished + ' of these already finished on Vinted. Roughly when did they sell?</span><input type="date" data-vo-date value="' + esc(voState.doneDate) + '" max="' + esc(todayUK()) + '"></label>' : '') +
      (plan.sell.length - finished ? '<p class="footnote">Ones still in progress are dated today.</p>' : '') +
      '<div class="im-actions"><button type="button" class="action" data-vo-go' + (plan.sell.length ? '' : ' disabled') + '>Record ' + plan.sell.length + ' sale' + (plan.sell.length === 1 ? '' : 's') + '</button></div>';
  }
}
async function voGo(btn) {
  const {p, plan} = voState;
  const importId = p.side === 'bought' ? (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())) : '';
  const limit = Number(btn.dataset.limit);
  btn.disabled = true; btn.textContent = 'Saving…';
  try {
    await persist(voApply(db, plan, {importId, limit: Number.isFinite(limit) ? limit : undefined, doneDate: voState.doneDate, platform: p.platform}));
    render();
    const count = p.side === 'bought' ? Math.min(plan.add.length, Number.isFinite(limit) ? limit : Infinity) : plan.sell.length;
    voState = {...voState, step: 'done', importId, msg: p.side === 'bought' ? count + ' piece' + (count === 1 ? '' : 's') + ' added to your stock.' : count + ' sale' + (count === 1 ? '' : 's') + ' recorded.'};
    voPaint();
  } catch (error) {
    toast(error.message || 'Couldn’t save that.');
    btn.disabled = false; voPaint();
  }
}

document.addEventListener('change', e => {
  if (e.target.matches('.vo-sheet [data-vo-date]') && voState) { voState.doneDate = e.target.value && e.target.value <= todayUK() ? e.target.value : todayUK(); }
});
document.addEventListener('click', async e => {
  const t = e.target;
  if (!t.closest('.vo-sheet') || !voState) return;
  if (t.closest('[data-vo-close]')) { voClose(); return; }
  if (t.closest('[data-vo-side]')) { voState.p = {...voState.p, side: 'sold'}; voPaint(); return; }
  const go = t.closest('[data-vo-go]');
  if (go) { voGo(go); return; }
  if (t.closest('[data-vo-undo]')) {
    const id = voState.importId; voClose();
    try { await persist(voUndo(db, id)); render(); toast('Undone.'); } catch (error) { toast(error.message); }
    return;
  }
  if (t.closest('[data-vo-finish]')) { voClose(); navigate('Stock'); render(); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.querySelector('.vo-sheet')) voClose(); });

// From the extension's side panel (or the panel page opened in a tab).
let voPending = null;
function voCheck() {
  if (!voPending || typeof db === 'undefined' || !db || isReadOnly()) return;
  const p = voPending; voPending = null;
  setTimeout(() => voOpen(p), 50);
}
if (typeof onHook === 'function') onHook('afterRender', voCheck);
window.addEventListener('message', e => {
  if (e.source !== window.parent || window.parent === window || !/^chrome-extension:\/\/[a-p]{32}$/.test(e.origin)) return;
  if (e.data?.type !== 'sr-orders') return;
  const p = voCheckPayload(e.data.payload);
  if (p) { voPending = p; voCheck(); }
});
