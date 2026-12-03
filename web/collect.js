'use strict';
// Parcels you bought that are waiting at a locker or shop (InPost, Relay). Read from the "ready to collect"
// emails: the QR to scan, the backup code, where, and the last day. Shown as a full-screen pass, like the
// drop-off QR, with "Collected" to clear it and mark the piece as arrived.

const COLLECTED_KEY = 'stockroom-collected';
function collectedSet() { try { const v = JSON.parse(localStorage.getItem(COLLECTED_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } }
function markCollected(tracking) {
  const all = collectedSet(); all[tracking] = todayUK();
  // Keep the list short: forget parcels collected more than 60 days ago.
  for (const [k, d] of Object.entries(all)) if (Date.parse(todayUK()) - Date.parse(d) > 60 * 864e5) delete all[k];
  try { localStorage.setItem(COLLECTED_KEY, JSON.stringify(all)); } catch {}
}
// Waiting parcels, soonest deadline first. Gone once collected, or two days after the last collection day.
function parcelsToCollect() {
  const receipts = (typeof personalGmail !== 'undefined' ? personalGmail?.connection?.receipts : null) || [];
  const done = collectedSet(), today = todayUK(), seen = new Map();
  for (const r of receipts) {
    const e = r.event;
    if (e?.type !== 'collect' || !e.tracking || done[e.tracking]) continue;
    if (e.until && Date.parse(e.until) + 2 * 864e5 < Date.parse(today)) continue;
    const prev = seen.get(e.tracking);
    if (!prev || String(r.receivedAt) > String(prev.receivedAt)) seen.set(e.tracking, {...e, receivedAt: r.receivedAt, id: r.id});
  }
  return [...seen.values()].sort((a, b) => String(a.until || '9').localeCompare(String(b.until || '9')));
}
function collectDays(p) {
  if (!p.until) return null;
  return Math.round((Date.parse(p.until) - Date.parse(todayUK())) / 864e5);
}
function collectWhen(p) {
  const d = collectDays(p);
  if (d === null) return '';
  const day = new Date(p.until + 'T12:00:00Z').toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short'});
  return d < 0 ? 'Collection time has passed (' + day + ')' : d === 0 ? 'Collect today' : d === 1 ? 'Collect by tomorrow' : 'Collect by ' + day;
}
// The shop or locker name, without its street address or postcode: "Mayas Supermarket", "Lodge Road Convenience store".
const collectShort = p => String(p.place || p.carrier || 'Pickup point').replace(/^InPost Locker - /i, '').split(/\s+(?=\d+[A-Za-z]?\s)|\s+(?=[A-Z]{1,2}\d[\dA-Z]?\s*\d[A-Z]{2}\b)/)[0].slice(0, 60);

function showCollect(tracking) {
  const all = parcelsToCollect(), index = Math.max(0, all.findIndex(p => p.tracking === tracking)), p = all[index];
  if (!p) return;
  document.querySelector('.qr-view')?.remove();
  const d = collectDays(p), urgent = d !== null && d <= 1;
  const code = p.code ? (p.carrier === 'Relay' ? 'QR not scanning? Staff can type in parcel ID <b>' + esc(p.code) + '</b>.' : 'QR not working? Enter code <b>' + esc(p.code) + '</b> and your phone number at the locker.') : '';
  const map = p.place ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(p.place) : '';
  const el = document.createElement('div');
  el.className = 'qr-view collect-view'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Collection QR code');
  el.dataset.tracking = p.tracking;
  el.innerHTML = '<div class="qr-top"><button type="button" class="qr-close" data-qr-close aria-label="Close">×</button>' +
    (all.length > 1 ? '<span class="qr-count">' + (index + 1) + ' of ' + all.length + '</span>' : '<span></span>') + '<span></span></div>' +
    '<div class="qr-item"><b>' + esc(collectShort(p)) + '</b><small class="' + (urgent ? 'collect-urgent' : '') + '">' + esc([collectWhen(p), p.carrier].filter(Boolean).join(' · ')) + '</small></div>' +
    (p.qrMedia ? '<div class="qr-image"><img src="' + esc(p.qrMedia) + '" alt="QR code to collect your parcel"></div>'
      : '<div class="qr-image collect-code"><span>Your code</span><b>' + esc(p.code || 'No code in the email') + '</b></div>') +
    (code && p.qrMedia ? '<p class="qr-tip">' + code + '</p>' : '') +
    (p.place ? '<p class="qr-tip collect-place">' + esc(p.place) + (p.where ? '<br><span>' + esc(p.where) + '</span>' : '') + (map ? '<br><a href="' + esc(map) + '" target="_blank" rel="noopener">Directions</a>' : '') + '</p>' : '') +
    '<div class="qr-actions">' + (all.length > 1 ? '<button type="button" class="qr-nav" data-collect-step="-1" aria-label="Previous parcel">‹</button>' : '') +
      '<button type="button" class="collect-done" data-collect-done="' + esc(p.tracking) + '">Collected</button>' +
      (all.length > 1 ? '<button type="button" class="qr-nav" data-collect-step="1" aria-label="Next parcel">›</button>' : '') + '</div>';
  document.body.appendChild(el);
  document.body.classList.add('qr-open');
  requestAnimationFrame(() => el.classList.add('open'));
  el.querySelector('[data-qr-close]').focus();
  try { navigator.wakeLock?.request('screen').then(lock => { el._lock = lock; }).catch(() => {}); } catch {}
  if (typeof runHooks === 'function') runHooks('afterShowQr', null);   // back gesture closes it, like the drop-off QR
}

// After "Collected": which piece was it? Marks it arrived today. Skippable.
function collectWhich(el, tracking) {
  const arriving = db.items.filter(i => !i.deletedAt && typeof stockWorkflow === 'function' && stockWorkflow(i) === 'arriving');
  if (!arriving.length || isReadOnly()) return false;
  el.querySelector('.qr-image')?.remove();
  el.querySelectorAll('.qr-tip,.qr-actions').forEach(n => n.remove());
  el.insertAdjacentHTML('beforeend', '<div class="collect-which"><h3>Which piece was it?</h3><p>It moves from Arriving to your stock, dated today.</p>' +
    arriving.slice(0, 8).map(i => '<button type="button" class="collect-pick" data-collect-item="' + esc(i.id) + '">' + esc(i.name) + '</button>').join('') +
    '<button type="button" class="link" data-collect-skip>Not in Stockroom yet</button></div>');
  return true;
}

document.addEventListener('click', async event => {
  const t = event.target;
  const open = t.closest('[data-collect-show]');
  if (open) { event.preventDefault(); if ($('notificationsDialog')?.open) closePanel($('notificationsDialog')); showCollect(open.dataset.collectShow); return; }
  const step = t.closest('[data-collect-step]');
  if (step) {
    const all = parcelsToCollect(), cur = document.querySelector('.collect-view')?.dataset.tracking, i = all.findIndex(p => p.tracking === cur);
    const next = all[(i + Number(step.dataset.collectStep) + all.length) % all.length];
    if (next) showCollect(next.tracking);
    return;
  }
  const done = t.closest('[data-collect-done]');
  if (done) {
    markCollected(done.dataset.collectDone);
    const view = done.closest('.collect-view');
    if (typeof renderNotifications === 'function') renderNotifications();
    if (collectWhich(view, done.dataset.collectDone)) return;   // the screen redraws once they pick (or skip)
    closeQr(); toast('Collected.');
    if (!document.querySelector('dialog[open]')) render();
    return;
  }
  if (t.closest('[data-collect-skip]')) { closeQr(); render(); return; }
  const pick = t.closest('[data-collect-item]');
  if (pick && !isReadOnly()) {
    const id = pick.dataset.collectItem;
    closeQr();
    await persist({...db, items: db.items.map(i => i.id === id ? {...i, receivedAt: todayUK(), stage: (i.photos || []).some(photoUrl) ? 'Ready to list' : 'Ready to photograph'} : i)});
    render();
    toast('Marked as arrived today.');
  }
});

// Home: a pass-style card while anything is waiting.
function collectCard() {
  const all = parcelsToCollect();
  if (!all.length) return '';
  const p = all[0], d = collectDays(p), urgent = d !== null && d <= 1;
  return '<button type="button" class="collect-card' + (urgent ? ' urgent' : '') + '" data-collect-show="' + esc(p.tracking) + '">' +
    '<span class="collect-card-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2M14 18h2v2M18 18h2v2"/></svg></span>' +
    '<span class="collect-card-text"><b>' + (all.length > 1 ? all.length + ' parcels to collect' : 'Ready to collect') + '</b><small>' + esc([collectShort(p), collectWhen(p)].filter(Boolean).join(' · ')) + '</small></span>' +
    '<span class="collect-card-go">Show QR</span></button>';
}
