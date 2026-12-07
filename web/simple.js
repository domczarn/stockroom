'use strict';
// Simple mode: a new account sees the core loop (buy → list → sold → posted → profit): Home, Stock, Finance and
// Account. Everything else appears the moment it's useful, with a one-line heads-up, so nobody opens the app to a
// wall of tools. Settings → Advanced → Show every tool turns it all on at once.

const SIMPLE_TABS = {'Customer care': 'care', Studio: 'studio', Leaderboard: 'leaderboard', 'Vinted updates': 'updates', Repricing: 'repricing', Activity: 'sold', Reports: 'sold'};
const SIMPLE_NAMES = {care: 'Customer care', studio: 'Photo studio', leaderboard: 'the Leaderboard', updates: 'Vinted updates', repricing: 'Not selling (Stock)', sold: 'Transactions and Reports (Finance)'};
const SIMPLE_WHY = {care: 'ready-made messages for your buyers', studio: 'clean backgrounds for your photos', leaderboard: 'see how you rank', updates: 'every email Stockroom has picked up', repricing: 'what to drop, refresh or clear', sold: 'every sale and your monthly reports'};

function featureOn(key) {
  if (!db) return true;
  if (typeof proToolsSetting === 'function' && proToolsSetting() === 'on') return true;
  const items = db.items.filter(i => !i.deletedAt), sales = (db.trades || []).length;
  switch (key) {
    case 'care': case 'leaderboard': case 'sold': return sales >= 1;
    case 'studio': return items.length >= 1;
    case 'updates': return Boolean(typeof personalGmail !== 'undefined' && personalGmail?.connection) || items.some(i => i.source === 'email');
    case 'repricing': return typeof showProTools === 'function' ? showProTools() || items.some(i => typeof daysListed === 'function' && i.status === 'In Stock' && daysListed(i, todayUK()) >= 14) : true;
    default: return true;
  }
}

// Menus: hide the links to tools that aren't useful yet (never the page you're on).
function simpleApply() {
  for (const el of document.querySelectorAll('.sidebar [data-tab], .me-hub .me-row[data-tab], .sti .sti-row[data-tab], .aura-btn[data-tab], nav [data-tab]')) {
    const key = SIMPLE_TABS[el.dataset.tab];
    if (!key || el.closest('.subnav')) continue;
    const show = featureOn(key) || el.dataset.tab === tab;
    el.hidden = !show;
    const row = el.closest('.me-row'); if (row && row !== el) row.hidden = !show;
  }
  simpleAnnounce();
}

// When something switches on, say so once.
function simpleAnnounce() {
  if (!db || (typeof isReadOnly === 'function' && isReadOnly())) return;
  const keyName = 'sr-unlocked:' + (account?.id || '');
  let seen; try { seen = JSON.parse(localStorage.getItem(keyName) || 'null'); } catch { seen = null; }
  const now = Object.keys(SIMPLE_NAMES).filter(featureOn);
  if (!seen) { try { localStorage.setItem(keyName, JSON.stringify(now)); } catch {} return; } // first visit: nothing is "new"
  const fresh = now.filter(k => !seen.includes(k));
  if (!fresh.length) return;
  try { localStorage.setItem(keyName, JSON.stringify([...new Set([...seen, ...now])])); } catch {}
  if (typeof proToolsSetting === 'function' && proToolsSetting() === 'on') return;
  const k = fresh[0];
  toast('New in your menu: ' + SIMPLE_NAMES[k] + ', ' + SIMPLE_WHY[k] + '.');
}

if (typeof onHook === 'function') onHook('afterRender', simpleApply);
