'use strict';
// Community → Wins: post a win, give it a Pip, comment. Sale and milestone wins come straight from your Stockroom
// and carry a "Verified" badge, so the feed is real. Nothing about a sale is shared unless you post it.

let wins = [], winsLoaded = false, winsLoading = false, winsMore = false, winsAt = 0, winsError = '';
const winComments = new Map(), winOpen = new Set();

function winAgo(iso) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm';
  if (s < 86400) return Math.floor(s / 3600) + 'h';
  if (s < 604800) return Math.floor(s / 86400) + 'd';
  return new Date(iso).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'});
}
const winAvatar = seed => typeof avatar === 'function' ? avatar(seed) : '';
const WIN_TICK = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const pipOrb = on => '<span class="win-orb' + (on ? ' on' : '') + '" aria-hidden="true">' + (typeof pipFaceSvg === 'function' ? pipFaceSvg(26) : '<img src="/pip-orb.svg" alt="" width="26" height="26">') + '</span>';

async function winsLoad(more = false) {
  if (winsLoading) return;
  winsLoading = true; winsError = '';
  try {
    const before = more && wins.length ? '?before=' + encodeURIComponent(wins.at(-1).createdAt) : '';
    const r = await api('/api/wins' + before);
    wins = more ? [...wins, ...r.posts.filter(p => !wins.some(w => w.id === p.id))] : r.posts;
    winsMore = r.more; winsLoaded = true; winsAt = Date.now();
  } catch (error) { winsError = error.message || 'Couldn’t load wins.'; winsLoaded = true; }
  winsLoading = false;
  winsPaint();
}
function winsPaint() {
  const box = document.getElementById('winsFeed');
  if (box) box.innerHTML = winsFeedHtml();
}

function winCard(p) {
  const badge = p.kind === 'sale' ? '<span class="win-badge" title="Recorded in their Stockroom">' + WIN_TICK + ' Verified sale' + (p.platform ? ' · ' + esc(p.platform === 'Vestiaire' ? 'Vestiaire Collective' : p.platform) : '') + '</span>'
    : p.kind === 'milestone' ? '<span class="win-badge" title="Counted from their Stockroom">' + WIN_TICK + ' Verified milestone</span>' : '';
  const thread = winOpen.has(p.id) ? winThread(p) : '';
  return '<article class="win-card" data-win="' + esc(p.id) + '">' +
    '<header class="win-head">' + winAvatar(p.avatarSeed) + '<div class="win-who"><b>@' + esc(p.username) + '</b><small>' + esc(winAgo(p.createdAt)) + '</small></div>' +
    '<button type="button" class="win-more" data-win-menu aria-label="More options for this post">⋯</button></header>' +
    (p.hidden ? '<p class="win-hidden">Hidden from Community after reports. Only you' + (account?.role === 'admin' ? ' and admins' : '') + ' can see it.</p>' : '') +
    (p.headline ? '<h3 class="win-headline">' + esc(p.headline) + '</h3>' : '') + badge +
    (p.body ? '<p class="win-body">' + esc(p.body).replace(/\n/g, '<br>') + '</p>' : '') +
    '<footer class="win-actions">' +
      '<button type="button" class="win-pip" data-win-pip aria-pressed="' + p.pipped + '" aria-label="' + (p.pipped ? 'Take back your Pip' : 'Give a Pip') + '">' + pipOrb(p.pipped) + '<span>' + (p.pips || '') + ' Pip' + (p.pips === 1 ? '' : 's') + '</span></button>' +
      '<button type="button" class="win-cbtn" data-win-comments aria-expanded="' + winOpen.has(p.id) + '">' + uiIcon('chat', 16) + '<span>' + (p.comments ? p.comments + ' comment' + (p.comments === 1 ? '' : 's') : 'Comment') + '</span></button>' +
    '</footer>' + thread + '</article>';
}
function winThread(p) {
  const list = winComments.get(p.id);
  const rows = !list ? srWait('Loading comments…', {small: true})
    : list.map(c => '<div class="win-comment" data-comment="' + esc(c.id) + '">' + winAvatar(c.avatarSeed) + '<div><b>@' + esc(c.username) + '</b> <small>' + esc(winAgo(c.createdAt)) + '</small>' +
      (c.hidden ? ' <small class="win-hidden">hidden</small>' : '') + '<p>' + esc(c.body) + '</p>' +
      '<span class="win-c-acts">' + (c.canDelete ? '<button type="button" class="link" data-comment-delete>Delete</button>' : '') + (c.mine ? '' : '<button type="button" class="link" data-comment-report>Report</button>') + '</span></div></div>').join('');
  return '<div class="win-thread">' + rows +
    (profile?.username ? '<form class="win-reply" data-win-reply><label class="sr-only" for="wr-' + esc(p.id) + '">Write a comment</label><input id="wr-' + esc(p.id) + '" name="body" maxlength="300" placeholder="Say well done…" autocomplete="off" required><button type="submit" class="action">Post</button></form>'
      : '<p class="footnote">Choose a username in Settings → Profile & privacy to comment.</p>') + '</div>';
}
function winsFeedHtml() {
  if (!winsLoaded) return srWait('Loading wins…', {small: true});
  if (winsError) return '<p class="footnote">' + esc(winsError) + ' <button type="button" class="link" data-wins-retry>Try again</button></p>';
  if (!wins.length) return '<div class="win-empty">' + pipOrb(true) + '<p><b>No wins yet.</b> Sold something you’re proud of? Be the first to post it.</p></div>';
  return wins.map(winCard).join('') + (winsMore ? '<button type="button" class="secondary win-load" data-wins-more>Show older wins</button>' : '');
}
function winsSection() {
  if (!winsLoaded || Date.now() - winsAt > 60000) queueMicrotask(() => winsLoad());
  const can = !isReadOnly();
  return '<section class="panel wins-panel"><div class="wins-top"><div><h2>Wins</h2><p class="footnote">Sales and milestones from Stockroom sellers. Give them a Pip.</p></div>' +
    (can ? '<button type="button" class="action" data-win-new>Post a win</button>' : '') + '</div><div id="winsFeed" aria-live="polite">' + winsFeedHtml() + '</div></section>';
}
// On a phone the profile header is drawn after the page, so keep Wins underneath it.
if (typeof onHook === 'function') onHook('afterRender', () => {
  const wins = document.querySelector('#view .wins-panel'), after = document.querySelector('#view .ig-buttons');
  if (wins && after && after.compareDocumentPosition(wins) & Node.DOCUMENT_POSITION_PRECEDING) after.after(wins);
});
if (typeof profileView === 'function') {
  const winsProfileBase = profileView;
  // Under your profile header (and above the settings rows on a phone), so the page still starts with who you are.
  profileView = function () {
    const html = winsProfileBase(), at = html.indexOf('<h2 class="me-group-title">');
    return at > 0 ? html.slice(0, at) + winsSection() + html.slice(at) : winsSection() + html;
  };
}

// ---------- Post a win ----------
function winRecentSales() {
  return (db?.trades || []).filter(t => !(t.refunds || []).some(r => r.restock)).slice().sort((a, b) => String(b.soldAt).localeCompare(String(a.soldAt))).slice(0, 25);
}
function winComposer() {
  if (!profile?.username) { toast('Choose a username first: Settings → Profile & privacy.'); settingsSection = 'privacy'; navigate('Account'); render(); return; }
  document.querySelector('.win-sheet')?.remove();
  const sales = winRecentSales(), n = (db?.trades || []).length;
  const el = document.createElement('div');
  el.className = 'row-sheet xl-sheet win-sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Post a win');
  el.innerHTML = '<div class="row-sheet-back" data-win-close></div><form class="row-sheet-card xl-sheet-card" data-win-form>' +
    '<div class="xl-sheet-head"><h3>Post a win</h3><button type="button" class="xl-x" data-win-close aria-label="Close">×</button></div>' +
    '<div class="s2-chips" role="radiogroup" aria-label="What kind of win">' +
      (sales.length ? '<button type="button" role="radio" aria-checked="true" data-win-kind="sale">A sale</button>' : '') +
      (n ? '<button type="button" role="radio" aria-checked="false" data-win-kind="milestone">A milestone</button>' : '') +
      '<button type="button" role="radio" aria-checked="' + !sales.length + '" data-win-kind="text">Something else</button></div>' +
    '<div data-win-part="sale"' + (sales.length ? '' : ' hidden') + '><label class="seller-field"><span>Which sale?</span><select name="tradeId">' +
      sales.map(t => '<option value="' + esc(t.id) + '">' + esc(t.name || 'Sale') + ' · ' + gbp(t.amount) + ' · ' + esc(new Date(t.soldAt + 'T12:00:00').toLocaleDateString('en-GB', {day: 'numeric', month: 'short'})) + '</option>').join('') + '</select></label>' +
      '<div class="s2-chips" role="radiogroup" aria-label="What to show"><span class="win-show-label">Show</span>' +
        [['price', 'Sold price'], ['profit', 'Profit'], ['none', 'No numbers']].map(([v, l], i) => '<button type="button" role="radio" aria-checked="' + (i === 0) + '" data-win-show="' + v + '">' + l + '</button>').join('') + '</div></div>' +
    '<p data-win-part="milestone" class="win-preview" hidden></p>' +
    '<label class="seller-field"><span data-win-caption>Add a few words <small>optional</small></span><textarea name="body" rows="3" maxlength="280" placeholder="Charity shop find, couldn’t believe it sold that fast…"></textarea></label>' +
    '<p class="st-foot">Sales and milestones are checked against your Stockroom and get a Verified badge. Only what you see here is shared. No links.</p>' +
    '<button type="submit" class="action xl-save">Post</button></form>';
  el.dataset.kind = sales.length ? 'sale' : 'text'; el.dataset.show = 'price';
  document.body.append(el);
  winKindChanged(el);
  requestAnimationFrame(() => el.classList.add('open'));
  if (typeof navPushLayer === 'function') navPushLayer(el);
}
function winKindChanged(el) {
  const k = el.dataset.kind, n = (db?.trades || []).length;
  el.querySelectorAll('[data-win-kind]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.winKind === k)));
  el.querySelectorAll('[data-win-part]').forEach(p => { p.hidden = p.dataset.winPart !== k; });
  const steps = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000].filter(s => s <= n);
  const m = el.querySelector('.win-preview');
  if (m) m.textContent = steps.length ? (steps.at(-1) === 1 ? 'Made my first sale' : 'Hit ' + steps.at(-1).toLocaleString('en-GB') + ' sales') : '';
  el.querySelector('[data-win-caption]').innerHTML = k === 'text' ? 'What’s the win?' : 'Add a few words <small>optional</small>';
  el.querySelector('textarea').required = k === 'text';
}
function winCloseSheet() {
  const el = document.querySelector('.win-sheet');
  if (!el) return;
  el.classList.remove('open');
  if (typeof navLayerClosed === 'function') navLayerClosed(el);
  setTimeout(() => el.remove(), 200);
}

document.addEventListener('click', async e => {
  const t = e.target;
  if (t.closest('[data-win-new]')) { winComposer(); return; }
  if (t.closest('[data-wins-retry]')) { winsLoaded = false; winsPaint(); winsLoad(); return; }
  if (t.closest('[data-wins-more]')) { winsLoad(true); return; }
  const sheet = t.closest('.win-sheet');
  if (sheet) {
    if (t.closest('[data-win-close]')) { winCloseSheet(); return; }
    const k = t.closest('[data-win-kind]');
    if (k) { sheet.dataset.kind = k.dataset.winKind; winKindChanged(sheet); return; }
    const sh = t.closest('[data-win-show]');
    if (sh) { sheet.dataset.show = sh.dataset.winShow; sheet.querySelectorAll('[data-win-show]').forEach(b => b.setAttribute('aria-checked', String(b === sh))); return; }
    return;
  }
  const card = t.closest('[data-win]');
  if (!card) return;
  const id = card.dataset.win, post = wins.find(w => w.id === id);
  if (!post) return;
  if (t.closest('[data-win-pip]')) {
    if (isReadOnly()) return;
    if (!profile?.username) { toast('Choose a username first: Settings → Profile & privacy.'); return; }
    const on = !post.pipped;
    post.pipped = on; post.pips = Math.max(0, (post.pips || 0) + (on ? 1 : -1)); winsPaint();
    try { const r = await api('/api/wins/' + id + '/pip', {method: 'POST', body: JSON.stringify({on})}); post.pips = r.pips; post.pipped = r.pipped; }
    catch (error) { post.pipped = !on; post.pips = Math.max(0, post.pips + (on ? -1 : 1)); toast(error.message); }
    winsPaint();
    return;
  }
  if (t.closest('[data-win-comments]')) {
    if (winOpen.has(id)) winOpen.delete(id); else { winOpen.add(id); if (!winComments.has(id)) api('/api/wins/' + id + '/comments').then(r => { winComments.set(id, r.comments); winsPaint(); }).catch(err => { winOpen.delete(id); toast(err.message); winsPaint(); }); }
    winsPaint();
    if (winOpen.has(id)) requestAnimationFrame(() => document.querySelector('[data-win="' + id + '"] .win-reply input')?.focus());
    return;
  }
  const cm = t.closest('[data-comment]');
  if (cm && t.closest('[data-comment-delete]')) {
    try { await api('/api/wins/' + id + '/comments/' + cm.dataset.comment, {method: 'DELETE'}); winComments.set(id, (winComments.get(id) || []).filter(c => c.id !== cm.dataset.comment)); post.comments = Math.max(0, post.comments - 1); winsPaint(); }
    catch (error) { toast(error.message); }
    return;
  }
  if (cm && t.closest('[data-comment-report]')) {
    try { await api('/api/wins/' + id + '/report', {method: 'POST', body: JSON.stringify({commentId: cm.dataset.comment})}); toast('Reported. Thanks for keeping Community friendly.'); }
    catch (error) { toast(error.message); }
    return;
  }
  if (t.closest('[data-win-menu]')) {
    const btn = t.closest('[data-win-menu]');
    const mine = post.mine || account?.role === 'admin';
    if (btn.dataset.armed === '1') {
      btn.dataset.armed = '';
      try {
        if (mine) { await api('/api/wins/' + id, {method: 'DELETE'}); wins = wins.filter(w => w.id !== id); toast('Post deleted.'); }
        else { await api('/api/wins/' + id + '/report', {method: 'POST', body: '{}'}); toast('Reported. Thanks for keeping Community friendly.'); }
      } catch (error) { toast(error.message); }
      winsPaint();
      return;
    }
    btn.dataset.armed = '1'; btn.textContent = mine ? 'Delete?' : 'Report?'; btn.classList.add('armed');
    setTimeout(() => { if (btn.isConnected && btn.dataset.armed === '1') { btn.dataset.armed = ''; btn.textContent = '⋯'; btn.classList.remove('armed'); } }, 4000);
  }
});

document.addEventListener('submit', async e => {
  const form = e.target;
  if (form.matches('[data-win-form]')) {
    e.preventDefault();
    const sheet = form.closest('.win-sheet'), kind = sheet.dataset.kind;
    const btn = form.querySelector('[type="submit"]'); btn.disabled = true; btn.textContent = 'Posting…';
    try {
      const body = {kind, body: form.elements.body.value, cur: typeof curSym === 'function' ? curSym() : '£',
        ...(kind === 'sale' ? {tradeId: form.elements.tradeId.value, show: sheet.dataset.show} : {})};
      const r = await api('/api/wins', {method: 'POST', body: JSON.stringify(body)});
      wins = [r.post, ...wins]; winCloseSheet(); winsPaint(); toast('Win posted.');
    } catch (error) { btn.disabled = false; btn.textContent = 'Post'; toast(error.message); }
    return;
  }
  if (form.matches('[data-win-reply]')) {
    e.preventDefault();
    const id = form.closest('[data-win]').dataset.win, input = form.elements.body, text = input.value.trim();
    if (!text) return;
    input.disabled = true;
    try {
      const r = await api('/api/wins/' + id + '/comments', {method: 'POST', body: JSON.stringify({body: text})});
      winComments.set(id, [...(winComments.get(id) || []), r.comment]);
      const post = wins.find(w => w.id === id); if (post) post.comments++;
      winsPaint();
      requestAnimationFrame(() => document.querySelector('[data-win="' + id + '"] .win-reply input')?.focus());
    } catch (error) { input.disabled = false; toast(error.message); }
  }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.querySelector('.win-sheet')) winCloseSheet(); });
