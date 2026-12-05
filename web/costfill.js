'use strict';
// Sales with no cost: profit (and tax) is wrong until each one has what was paid. One sheet fills them all in.
// A cost of £0 counts as missing unless the seller says the piece was free.

function costMissing() {
  if (!db) return [];
  const items = new Map(db.items.map(i => [i.id, i])), withTrade = new Set();
  const out = [];
  for (const t of db.trades || []) {
    withTrade.add(t.itemId);
    if ((t.refunds || []).some(r => r.restock) || t.costFree) continue;
    const item = items.get(t.itemId);
    if (!item || item.deletedAt) continue;
    if (!(Number(t.cost) > 0)) out.push({key: 't:' + t.id, trade: t, item, sold: t.amount, date: t.soldAt});
  }
  for (const item of db.items) if (!item.deletedAt && item.status === 'Sold' && !withTrade.has(item.id) && !item.costFree && !(Number(item.cost) > 0))
    out.push({key: 'i:' + item.id, item, sold: item.sale, date: item.soldAt});
  return out.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}

let cfOpen = false;
function costFillOpen() {
  const rows = costMissing();
  if (!rows.length) { toast('Every sale has a cost.'); return; }
  cfOpen = true;
  document.querySelector('.cf-sheet')?.remove();
  const el = document.createElement('div');
  el.className = 'row-sheet xl-sheet cf-sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Add what you paid');
  el.innerHTML = '<div class="row-sheet-back" data-cf-close></div><div class="row-sheet-card xl-sheet-card im-card">' +
    '<div class="xl-sheet-head"><h3>Add what you paid</h3><button type="button" class="xl-x" data-cf-close aria-label="Close">×</button></div>' +
    '<p class="im-lead">' + rows.length + ' sale' + (rows.length === 1 ? ' has' : 's have') + ' no cost, so your profit and tax figures count ' + (rows.length === 1 ? 'it' : 'them') + ' as pure profit. Rough is fine.</p>' +
    '<ul class="vo-list cf-list">' + rows.map(r => '<li data-cf-row="' + esc(r.key) + '"><span class="vo-thumb">' + ((r.item.photos || [])[0] ? '<img src="' + esc(r.item.photos[0]) + '" alt="">' : '') + '</span>' +
      '<span class="cf-text"><b>' + esc(r.item.name) + '</b><small>Sold for ' + gbp(r.sold) + (r.date ? ' · ' + esc(dateLabel(r.date)) : '') + '</small></span>' +
      '<span class="cf-in"><label class="cf-money"><span aria-hidden="true">£</span><input type="text" inputmode="decimal" data-cf-cost placeholder="Paid" aria-label="What you paid for ' + esc(r.item.name) + '"></label>' +
      '<label class="cf-free"><input type="checkbox" data-cf-free> Free</label></span></li>').join('') + '</ul>' +
    '<p class="footnote" id="cfError" role="alert"></p>' +
    '<div class="im-actions"><button type="button" class="action" data-cf-save>Save costs</button></div></div>';
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add('open'));
  if (typeof navPushLayer === 'function') navPushLayer(el);
  el.querySelector('[data-cf-cost]')?.focus();
}
function costFillClose() {
  cfOpen = false;
  const el = document.querySelector('.cf-sheet');
  if (!el) return;
  el.classList.remove('open'); if (typeof navLayerClosed === 'function') navLayerClosed(el);
  setTimeout(() => el.remove(), 200);
}
async function costFillSave(btn) {
  const rows = new Map(costMissing().map(r => [r.key, r]));
  const next = cloneWorkspace(db);
  let n = 0, bad = '';
  for (const li of document.querySelectorAll('.cf-sheet [data-cf-row]')) {
    const r = rows.get(li.dataset.cfRow); if (!r) continue;
    const free = li.querySelector('[data-cf-free]').checked, raw = li.querySelector('[data-cf-cost]').value.trim();
    if (!free && !raw) continue;
    const cost = free ? 0 : Number(raw.replace(/[£,\s]/g, ''));
    if (!free && !(Number.isFinite(cost) && cost >= 0 && cost < 100000)) { bad = 'Check the amount for ' + r.item.name + '.'; break; }
    const pounds = Math.round(cost * 100) / 100;
    const item = next.items.find(i => i.id === r.item.id);
    if (r.trade) { const t = next.trades.find(x => x.id === r.trade.id); t.cost = pounds; if (free) t.costFree = true; else delete t.costFree; }
    if (item && !(Number(item.cost) > 0)) { item.cost = pounds; if (free) item.costFree = true; else delete item.costFree; }
    n++;
  }
  const err = document.getElementById('cfError');
  if (bad) { err.textContent = bad; return; }
  if (!n) { err.textContent = 'Type what you paid, or tick Free.'; return; }
  btn.disabled = true; btn.textContent = 'Saving…';
  try { await persist(next); render(); costFillClose(); toast(n + ' cost' + (n === 1 ? '' : 's') + ' added. Your profit is up to date.'); }
  catch (error) { err.textContent = error.message || 'Couldn’t save that.'; btn.disabled = false; btn.textContent = 'Save costs'; }
}
document.addEventListener('click', e => {
  const t = e.target;
  if (t.closest('[data-cf-open]')) { e.preventDefault(); costFillOpen(); return; }
  if (!t.closest('.cf-sheet')) return;
  if (t.closest('[data-cf-close]')) { costFillClose(); return; }
  const save = t.closest('[data-cf-save]'); if (save) costFillSave(save);
});
document.addEventListener('change', e => { if (e.target.matches('.cf-sheet [data-cf-free]')) { const i = e.target.closest('li').querySelector('[data-cf-cost]'); i.disabled = e.target.checked; if (e.target.checked) i.value = ''; } });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.querySelector('.cf-sheet')) costFillClose(); });

// In the bell, once there's something to fix.
function costInboxEntries() {
  if (!account || isReadOnly()) return [];
  const n = costMissing().length;
  if (!n) return [];
  return [{id: 'cost-missing', group: 'look', tone: 'info', icon: 'receipt', rank: 5, title: n + ' sale' + (n === 1 ? ' has' : 's have') + ' no cost',
    text: 'Your profit counts ' + (n === 1 ? 'it' : 'them') + ' as pure profit until you add what you paid.', keys: ['cost-missing:' + n], actions: [{label: 'Add costs', ib: 'cost-fill', primary: true}]}];
}
