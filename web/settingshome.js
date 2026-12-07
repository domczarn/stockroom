'use strict';
// Settings home, Apple-style: one list of sections, grouped, each with its own coloured icon, plus search.
// Used for the desktop Settings sidebar and the phone Profile tab, so both always show the same sections.

const ST_TINT = {account: '#0A84FF', business: '#5E5CE6', accounts: '#64D2FF', connections: '#30D158', autopilot: '#BF5AF2',
  plan: '#FF9F0A', invite: '#FF375F', notifications: '#FF453A', privacy: '#40C8E0', data: '#8E8E93', help: '#0A84FF',
  advanced: '#8E8E93', admin: '#636366', tour: '#FFD60A', community: '#32D74B', studio: '#FF9F0A', care: '#64D2FF', leaderboard: '#FFD60A', contact: '#30D158'};
const STI_PATHS = {
  stack: 'M4 7h16v4H4zM6 11v8h12v-8M9 15h6',
  gift: 'M12 8v13M3 8h18v4H3zM5 12v9h14v-9M12 8S10.5 3 7.5 3a2.5 2.5 0 0 0 0 5M12 8s1.5-5 4.5-5a2.5 2.5 0 0 1 0 5',
  people: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7.5M22 21a7 7 0 0 0-4.5-6.5',
  trophy: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0ZM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3',
  chat: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z',
  camera: 'M4 8h2.5L8 6h8l1.5 2H20a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1ZM12 16.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z',
  spark: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6',
  shieldStar: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6ZM12 8.5l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.3-2.4 1.3.5-2.6-1.9-1.8 2.6-.4Z',
  mail: 'M3 6h18v12H3zM3 7l9 6 9-6',
  out: 'M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3',
};
function stiIcon(key, path) {
  const d = path || STI_PATHS[key] || (typeof ST_PATHS !== 'undefined' && ST_PATHS[key]) || (typeof ST_PATHS !== 'undefined' ? ST_PATHS.advanced : '');
  return '<i class="sti-ico" style="--tint:' + (ST_TINT[key] || '#8E8E93') + '" aria-hidden="true"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="' + d + '"/></svg></i>';
}

// The one list. Each row: [key, title, detail, how to open it, extra attributes].
function stIndex(mode) {
  const phone = mode === 'phone', admin = account?.role === 'admin';
  const plan = admin ? 'Owner' : account?.plan === 'pro' ? (account?.trialUntil ? 'Pro trial' : 'Pro') : 'Free';
  const biz = typeof business === 'function' && business().structure === 'ltd' ? 'Limited company' : 'Sole trader';
  const autopilot = typeof apSettings === 'function' ? (() => { const on = Object.values(apSettings()).filter(Boolean).length; return on ? on + ' of 3 on' : 'Off'; })() : '';
  const accounts = typeof sellers === 'function' ? (() => { const n = sellers().length; return n ? n + ' account' + (n === 1 ? '' : 's') : ''; })() : '';
  const has = id => typeof settingsSections === 'undefined' || settingsSections.some(s => s[0] === id);
  const sec = (key, title, detail = '') => has(key) ? {key, title, detail, attrs: 'data-settings-section="' + key + '"', current: tab === 'Account' && settingsSection === key} : null;
  const unread = Number(document.getElementById('mobileUnread')?.textContent) || 0;
  return [
    {title: 'Selling', rows: [sec('business', 'Business', biz), sec('accounts', 'Selling accounts', accounts), sec('connections', 'Email forwarding', 'Vinted, eBay, Depop'), sec('autopilot', 'Pip autopilot', autopilot)]},
    {title: 'Plan', rows: [sec('plan', 'Plan & billing', plan), sec('invite', 'Invite friends', 'Give a month, get a month')]},
    {title: 'App', rows: [sec('notifications', 'Notifications'), sec('privacy', 'Profile & privacy'), sec('data', 'Data & backups')]},
    phone ? {title: 'Community & tools', rows: [
      {key: 'community', title: 'Friends & messages', attrs: 'data-me-friends', badge: unread},
      {key: 'leaderboard', title: 'Leaderboard', attrs: 'data-tab="Leaderboard"', path: STI_PATHS.trophy},
      {key: 'care', title: 'Customer care', attrs: 'data-tab="Customer care"', path: STI_PATHS.chat},
      {key: 'studio', title: 'Photo studio', attrs: 'data-tab="Studio"', path: STI_PATHS.camera}]} : null,
    {title: 'Help', rows: [sec('help', 'Help & guide', 'How every part works'), {key: 'tour', title: 'App tour', detail: '2-minute practice run', attrs: 'data-tour-open', path: STI_PATHS.spark},
      {key: 'contact', title: 'Contact us', detail: 'info@bookednpaid.com', href: 'mailto:info@bookednpaid.com?subject=Stockroom%20help', path: STI_PATHS.mail}]},
    {title: 'More', rows: [sec('advanced', 'Advanced'), admin ? {key: 'admin', title: 'Admin console', attrs: 'data-tab="Admin"', path: STI_PATHS.shieldStar} : null]},
  ].map(g => g && ({...g, rows: g.rows.filter(Boolean)})).filter(g => g && g.rows.length);
}

function stiRow(r) {
  const inner = stiIcon(r.key, r.path) + '<span class="sti-text"><b>' + esc(r.title) + '</b></span>' + (r.detail ? '<span class="sti-detail">' + esc(r.detail) + '</span>' : '') +
    (r.badge ? '<span class="sti-badge">' + r.badge + '</span>' : '') + '<span class="sti-chev" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg></span>';
  const search = esc((r.title + ' ' + (r.detail || '') + ' ' + (r.key || '')).toLowerCase());
  return r.href ? '<a class="sti-row" href="' + r.href + '" data-sti-search="' + search + '">' + inner + '</a>'
    : '<button type="button" class="sti-row" ' + r.attrs + ' data-sti-search="' + search + '"' + (r.current ? ' aria-current="page"' : '') + '>' + inner + '</button>';
}

function stIndexHtml(mode) {
  const p = (typeof profile !== 'undefined' && profile) || {};
  const name = p.username ? '@' + p.username : (account?.name || 'Your account');
  const email = account?.email || '';
  const me = '<button type="button" class="sti-me" data-settings-section="account"' + (tab === 'Account' && settingsSection === 'account' ? ' aria-current="page"' : '') + ' data-sti-search="account sign-in password passkey email sign out ' + esc(email.toLowerCase()) + '">' +
    '<span class="sti-avatar">' + (typeof avatar === 'function' ? avatar(p.avatarSeed) : esc((email || '?')[0].toUpperCase())) + '</span>' +
    '<span class="sti-me-text"><b>' + esc(name) + '</b><small>' + esc(email) + '</small><small>Account, sign-in &amp; this device</small></span>' +
    '<span class="sti-chev" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg></span></button>';
  return '<div class="sti" data-sti-mode="' + mode + '">' +
    '<label class="sti-search"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg>' +
    '<input type="search" data-sti-filter placeholder="Search settings" aria-label="Search settings" autocomplete="off"></label>' +
    '<div class="sti-group sti-group-me">' + me + '</div>' +
    stIndex(mode).map(g => '<h3 class="sti-title">' + esc(g.title) + '</h3><div class="sti-group">' + g.rows.map(stiRow).join('') + '</div>').join('') +
    '<div class="sti-group sti-group-out"><button type="button" class="sti-row sti-signout" data-sign-out data-sti-search="sign out log out">' + '<span class="sti-text"><b>Sign out</b></span></button></div>' +
    '<p class="sti-empty" hidden>No settings match that.</p>' +
    (mode === 'phone' ? '<p class="sti-foot">Booked &amp; Paid Stockroom</p>' : '') + '</div>';
}

// Search: hide rows that don't match, and any group left empty.
document.addEventListener('input', event => {
  const box = event.target.closest('[data-sti-filter]'); if (!box) return;
  const root = box.closest('.sti'), q = box.value.trim().toLowerCase();
  let shown = 0;
  for (const group of root.querySelectorAll('.sti-group')) {
    let any = false;
    for (const row of group.querySelectorAll('[data-sti-search]')) { const ok = !q || row.dataset.stiSearch.includes(q); row.hidden = !ok; any ||= ok; if (ok) shown++; }
    group.hidden = !any;
    const title = group.previousElementSibling; if (title?.classList.contains('sti-title')) title.hidden = !any;
  }
  root.querySelector('.sti-empty').hidden = shown > 0;
});

// The page feels lighter: soft colour behind the glass on Settings and Profile.
if (typeof onHook === 'function') onHook('afterRender', () => {
  document.body.classList.toggle('st-page', tab === 'Account' || tab === 'Profile');
  // On a phone, Settings with no section open is the Profile tab.
  if (typeof navPhone === 'function' && navPhone() && tab === 'Account' && !settingsSection) { navigate('Profile'); render(); }
});
