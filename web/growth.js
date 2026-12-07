'use strict';
// Add to Chrome (in the app), the promo banner and invite friends (give a month, get a month).

// ---------- Add to Chrome ----------
const EXT_HIDE = 'sr-ext-card-hidden';
const extKnown = () => { try { return (typeof inPanel !== 'undefined' && inPanel) || !!localStorage.getItem('sr-has-ext'); } catch { return false; } };
try { if (typeof inPanel !== 'undefined' && inPanel) localStorage.setItem('sr-has-ext', '1'); } catch {}
const chromeIcon = s => '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 4a2 2 0 1 1 4 0v2h4v4h-2a2 2 0 1 0 0 4h2v4h-4v-2a2 2 0 1 0-4 0v2H6v-4h2a2 2 0 1 0 0-4H6V6h4z"/></svg>';
function chromeCard() {
  if (!onComputer() || extKnown()) return '';
  try { if (localStorage.getItem(EXT_HIDE)) return ''; } catch {}
  return '<section class="ext-card" aria-label="Chrome extension"><span class="ext-ico">' + chromeIcon(22) + '</span>' +
    '<div><b>Add Stockroom to Chrome</b><p>It sits next to Vinted, eBay and Depop. One tap adds any listing, or every order on your orders page.</p></div>' +
    '<a class="action ext-go" href="' + CHROME_STORE_URL + '" target="_blank" rel="noopener" data-ext-go>Add to Chrome</a>' +
    '<button type="button" class="ext-x" data-ext-hide aria-label="Hide this">×</button></section>';
}
document.addEventListener('click', event => {
  if (event.target.closest('[data-ext-hide]')) { try { localStorage.setItem(EXT_HIDE, '1'); } catch {} event.target.closest('.ext-card')?.remove(); return; }
  if (event.target.closest('[data-ext-go]')) { try { localStorage.setItem(EXT_HIDE, '1'); } catch {} setTimeout(() => document.querySelector('.ext-card')?.remove(), 300); }
});
// ☰ menu: always there.
(() => {
  const help = document.querySelector('.menu-links .menu-help');
  if (help && !document.querySelector('.menu-links [data-menu-ext]')) help.insertAdjacentHTML('beforebegin', '<a data-menu-ext href="' + CHROME_STORE_URL + '" target="_blank" rel="noopener"><span>' + chromeIcon(18) + '</span>Chrome extension</a>');
})();
// Add stock: on a computer, the extension is the fastest way in.
if (typeof onHook === 'function') onHook('afterOpenQuickAdd', () => {
  const form = document.getElementById('quickAddForm');
  if (!form || form.querySelector('.qa-ext') || extKnown()) return;
  const a = document.createElement('a');
  a.className = 'qa-haul qa-ext'; a.href = CHROME_STORE_URL; a.target = '_blank'; a.rel = 'noopener';
  a.innerHTML = chromeIcon(16) + '<span><b>Add to Chrome</b> ' + (onComputer() ? 'Add any Vinted, eBay or Depop listing in one tap' : 'On a computer? Add listings straight from Vinted, eBay and Depop') + '</span><em aria-hidden="true">↗</em>';
  const after = form.querySelector('.qa-shots') || form.querySelector('.qa-haul');
  after ? after.after(a) : form.prepend(a);
});

// ---------- Promo banner ----------
const promoKey = p => 'sr-promo-hidden:' + p.title + p.ends;
function promoBanner() {
  const p = account?.promo;
  if (!p || account?.plan === 'pro' && !account?.trialUntil) return '';
  try { if (localStorage.getItem(promoKey(p))) return ''; } catch {}
  const days = Math.max(0, Math.ceil((Date.parse(p.ends) - Date.now()) / 864e5));
  const left = days <= 1 ? 'Ends today' : 'Ends in ' + days + ' days';
  return '<section class="promo-card" aria-label="Offer"><div><span class="promo-left">' + left + '</span><b>' + esc(p.title) + '</b>' + (p.text ? '<p>' + esc(p.text) + '</p>' : '') +
    (p.code && !p.auto ? '<p class="promo-code">Code <code>' + esc(p.code) + '</code> <button type="button" class="promo-copy" data-promo-copy="' + esc(p.code) + '">Copy</button></p>' : p.auto ? '<p class="promo-code">Applied for you at checkout</p>' : '') + '</div>' +
    '<button type="button" class="action promo-go" data-promo-go>Get Pro</button><button type="button" class="ext-x" data-promo-hide aria-label="Hide this offer">×</button></section>';
}
document.addEventListener('click', event => {
  const p = account?.promo;
  if (event.target.closest('[data-promo-hide]') && p) { try { localStorage.setItem(promoKey(p), '1'); } catch {} event.target.closest('.promo-card')?.remove(); return; }
  const copy = event.target.closest('[data-promo-copy]');
  if (copy) { navigator.clipboard?.writeText(copy.dataset.promoCopy).then(() => toast('Code copied.'), () => toast('Code: ' + copy.dataset.promoCopy)); return; }
  if (event.target.closest('[data-promo-go]') && typeof openUpgrade === 'function') openUpgrade(p ? p.title + (p.text ? '. ' + p.text : '') : 'Go Pro.');
});

// Home (and Stock on a computer) carry the banners.
if (typeof announcementBar === 'function') {
  const baseBar = announcementBar;
  announcementBar = function () {
    const extra = tab === 'Dashboard' ? promoBanner() + chromeCard() : tab === 'Stock' ? chromeCard() : tab === 'Account' ? promoBanner() : '';
    return baseBar() + extra;
  };
}

// ---------- Invite friends ----------
let refData = null, refLoading = false;
async function refLoad() {
  if (refLoading || isReadOnly()) return;
  refLoading = true;
  try { refData = await api('/api/referrals'); } catch { refData = {error: true}; }
  refLoading = false;
  const box = document.getElementById('refBox'); if (box) box.outerHTML = refPanel();
}
function refPanel() {
  if (!refData) { void refLoad(); return '<div id="refBox" class="ref-box"><p class="st-foot">Loading your invite link…</p></div>'; }
  if (refData.error) return '<div id="refBox" class="ref-box"><p class="st-foot">Couldn’t load your invite link. Pull down to refresh.</p></div>';
  const r = refData;
  return '<div id="refBox" class="ref-box">' +
    '<div class="ref-hero"><b>Give a month, get a month</b><p>Friends who join with your link get an extra month of Pro free. When they subscribe, you get a month of Pro' + (account?.plan === 'pro' && !account?.trialUntil ? ' off your next bill' : '') + '.</p></div>' +
    '<div class="ref-link"><input readonly value="' + esc(r.link) + '" aria-label="Your invite link"><button type="button" class="st-btn primary" data-ref-share>' + (navigator.share ? 'Share' : 'Copy') + '</button></div>' +
    '<div class="ref-stats"><div><b>' + r.joined + '</b><span>joined</span></div><div><b>' + r.paid + '</b><span>subscribed</span></div><div><b>' + r.months + '</b><span>month' + (r.months === 1 ? '' : 's') + ' earned</span></div></div>' +
    (r.bonusUntil ? '<p class="st-foot">Your free Pro runs until ' + new Date(r.bonusUntil).toLocaleDateString('en-GB', {day: 'numeric', month: 'long'}) + '.</p>' : '') + '</div>';
}
document.addEventListener('click', async event => {
  if (!event.target.closest('[data-ref-share]') || !refData?.link) return;
  const text = 'I track my Vinted, eBay and Depop stock with Stockroom. Join with my link and get an extra month of Pro free:';
  if (navigator.share) { try { await navigator.share({title: 'Stockroom', text, url: refData.link}); return; } catch (e) { if (e?.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(refData.link); toast('Invite link copied.'); } catch { toast(refData.link); }
});
// A Settings section of its own, after Plan & billing.
if (typeof ST_PATHS !== 'undefined') ST_PATHS.invite = 'M12 8v13M3 8h18v4H3zM5 12v9h14v-9M12 8S10.5 3 7.5 3a2.5 2.5 0 0 0 0 5M12 8s1.5-5 4.5-5a2.5 2.5 0 0 1 0 5';
if (typeof settingsSections !== 'undefined' && typeof organisedSettings === 'function' && !settingsSections.some(s => s[0] === 'invite')) {
  const at = settingsSections.findIndex(s => s[0] === 'plan');
  settingsSections.splice(at >= 0 ? at + 1 : settingsSections.length, 0, ['invite', 'Invite friends', 'Give a month, get a month']);
  const refBaseSettings = organisedSettings;
  organisedSettings = function () {
    const html = refBaseSettings(), at = html.indexOf('<section class="panel settings-panel st-panel" data-settings-panel="privacy"');
    const panel = settingsPanel('invite', 'Invite friends', 'Share your link. Everyone who joins with it starts with an extra month of Pro.', settingsSection === 'invite' ? refPanel() : '');
    return at < 0 ? html + panel : html.slice(0, at) + panel + html.slice(at);
  };
}
