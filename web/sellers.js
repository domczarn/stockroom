'use strict';
// Several selling accounts in one business (two Vinted accounts, a Depop, an eBay…). Every piece and sale can
// carry the account it belongs to; Stock filters by account and Reports splits the totals. Money stays
// combined for tax, because it's one business. Emails are matched to an account by the address they went to.

const sellers = () => (db && Array.isArray(db.sellers) ? db.sellers : []);
const sellerById = id => sellers().find(s => s.id === id);
let stockSeller = '';   // Stock filter: '' = every account

// The account an email belongs to: the one using that address, or the only account on that platform.
function sellerForInbox(inbox, platform = 'Vinted') {
  const list = sellers();
  const address = String(inbox || (typeof personalGmail !== 'undefined' && personalGmail?.connection?.mode === 'gmail' ? personalGmail.connection.mailbox : '') || '').toLowerCase();
  const byEmail = address && list.find(s => s.email && s.email.toLowerCase() === address && s.platform === platform);
  if (byEmail) return byEmail;
  const same = list.filter(s => s.platform === platform);
  return same.length === 1 ? same[0] : null;
}

// New pieces: the account the Stock list is filtered to, or the only Vinted account.
function sellerDefault() {
  if (stockSeller && stockSeller !== '-' && sellerById(stockSeller)) return stockSeller;
  return sellerForInbox('', 'Vinted')?.id || '';
}

// Item page chip: which account it's sold from.
function sellerChip(item) {
  if (sellers().length < 2) return '';
  const s = sellerById(item.seller);
  return '<button type="button" class="xl-who" data-seller-pick="' + esc(item.id) + '">' + (s ? esc(s.name) : 'Which account?') + ' <span aria-hidden="true">▾</span></button>';
}
function sellerPick(id) {
  const item = db.items.find(i => i.id === id);
  if (!item || isReadOnly()) return;
  document.querySelector('.xl-sheet')?.remove();
  const el = document.createElement('div');
  el.className = 'row-sheet xl-sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Choose account');
  el.innerHTML = '<div class="row-sheet-back" data-xl-close></div><div class="row-sheet-card xl-sheet-card"><div class="xl-sheet-head"><h3>Which account?</h3><button type="button" class="xl-x" data-xl-close aria-label="Close">×</button></div>' +
    sellers().map(s => '<button type="button" class="xl-pick' + (item.seller === s.id ? ' on' : '') + '" data-seller-set="' + esc(s.id + ':' + id) + '"><b>' + esc(s.name) + '</b><small>' + esc(s.platform) + '</small></button>').join('') +
    (item.seller ? '<button type="button" class="link" data-seller-set="' + esc(':' + id) + '">No account</button>' : '') + '</div>';
  el.dataset.id = id; el.dataset.p = 'seller';
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add('open'));
  if (typeof navPushLayer === 'function') navPushLayer(el);
}

// ---------- Settings → Selling accounts ----------
function sellersPanel() {
  const list = sellers(), ro = isReadOnly();
  const rows = list.map(s => '<div class="st-row"><i class="st-ico pf-wrap">' + (typeof platformBadge === 'function' ? platformBadge(s.platform, 32) : '') + '</i><span class="st-text"><b>' + esc(s.name) + '</b><small>' +
    esc([s.platform, s.email || 'No email set: add the address this account uses so its emails sort themselves'].join(' · ')) + '</small></span>' +
    (ro ? '' : '<span class="st-right"><button type="button" class="ap-undo" data-seller-remove="' + esc(s.id) + '">Remove</button></span>') + '</div>').join('');
  const counts = {};
  for (const i of db.items) if (!i.deletedAt && i.seller) counts[i.seller] = (counts[i.seller] || 0) + 1;
  return '<div class="st-group"><h3 class="st-title">Your accounts</h3><div class="st-card">' + (rows || '<div class="st-row"><span class="st-text"><b>No accounts yet</b><small>Add each Vinted, Depop, eBay or Vestiaire Collective account you sell from. One business, one set of books.</small></span></div>') + '</div>' +
    (list.length ? '<p class="st-foot">' + list.map(s => esc(s.name) + ': ' + (counts[s.id] || 0) + ' piece' + ((counts[s.id] || 0) === 1 ? '' : 's')).join(' · ') + '</p>' : '') + '</div>' +
    (ro || list.length >= 12 ? '' : '<div class="st-group"><h3 class="st-title">Add an account</h3><div class="st-card seller-form">' +
      '<label class="seller-field"><span>Platform</span><select data-seller-new="platform"><option>Vinted</option><option>Depop</option><option>eBay</option><option value="Vestiaire">Vestiaire Collective</option></select></label>' +
      '<label class="seller-field"><span>Username or nickname</span><input data-seller-new="name" maxlength="40" placeholder="e.g. dom_vintage"></label>' +
      '<label class="seller-field"><span>Email it uses <small>optional</small></span><input type="email" data-seller-new="email" maxlength="254" placeholder="The address Vinted emails for this account"></label>' +
      '<button type="button" class="action" data-seller-add>Add account</button></div>' +
      '<p class="st-foot">Second Vinted account on another email? Forward its Vinted emails to the inbox Stockroom reads (a Gmail filter does it). Stockroom sees which address each email went to and files the sale under the right account.</p></div>');
}
if (typeof settingsSections !== 'undefined' && typeof organisedSettings === 'function') {
  settingsSections.splice(2, 0, ['accounts', 'Selling accounts', 'Vinted, Depop, eBay and Vestiaire']);
  if (typeof ST_PATHS !== 'undefined') ST_PATHS.accounts = 'M4 7h16v12H4zM8 7V5h8v2M4 12h16';
  const sellersBase = organisedSettings;
  organisedSettings = function () {
    const html = sellersBase(), at = html.indexOf('<section class="panel settings-panel st-panel" data-settings-panel="business"');
    const panel = settingsPanel('accounts', 'Selling accounts', 'Every account you sell from, in one set of books.', sellersPanel());
    return at < 0 ? html : html.slice(0, at) + panel + html.slice(at);
  };
}

document.addEventListener('click', async event => {
  const t = event.target;
  const pick = t.closest('[data-seller-pick]');
  if (pick) { event.preventDefault(); sellerPick(pick.dataset.sellerPick); return; }
  const set = t.closest('[data-seller-set]');
  if (set) {
    const [sid, id] = set.dataset.sellerSet.split(':');
    document.querySelector('.xl-sheet')?.remove();
    await persist({...db, items: db.items.map(i => i.id === id ? {...i, seller: sid} : i)});
    render(); if (typeof s2ItemId !== 'undefined' && s2ItemId === id) s2ItemOpen(id);
    return;
  }
  if (t.closest('[data-seller-add]')) {
    const box = t.closest('.seller-form'), v = k => box.querySelector('[data-seller-new="' + k + '"]').value.trim();
    const name = v('name').replace(/^@/, ''), email = v('email').toLowerCase(), platform = v('platform');
    if (!name) { toast('Add the account’s username or a nickname.'); return; }
    if (email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) { toast('That email doesn’t look right.'); return; }
    let id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'account';
    while (sellers().some(s => s.id === id)) id = id.slice(0, 34) + '-' + Math.floor(Math.random() * 90 + 10);
    const list = [...sellers(), {id, platform, name: name.slice(0, 40), ...(email ? {email} : {})}];
    // The very first account adopts the pieces you already have on that platform.
    const items = list.length === 1 ? db.items.map(i => !i.seller && (i.platform || 'Vinted') === platform ? {...i, seller: id} : i) : db.items;
    try { await persist({...db, sellers: list, items}); render(); toast('Added ' + name + '.'); } catch (error) { toast(error.message); }
    return;
  }
  const rm = t.closest('[data-seller-remove]');
  if (rm) {
    if (rm.dataset.confirm !== '1') { rm.dataset.confirm = '1'; rm.textContent = 'Tap to confirm'; return; }
    const id = rm.dataset.sellerRemove;
    await persist({...db, sellers: sellers().filter(s => s.id !== id), items: db.items.map(i => i.seller === id ? {...i, seller: ''} : i)});
    if (stockSeller === id) stockSeller = '';
    render(); toast('Account removed. Its pieces stay in your stock.');
    return;
  }
  const f = t.closest('[data-stock-seller]');
  if (f) { stockSeller = f.dataset.stockSeller; if (typeof s2CloseSheet === 'function') s2CloseSheet(); render(); }
});

// Stock: filter by account (in the View sheet, once there are two or more).
if (typeof s2Items === 'function') {
  const sellersItemsBase = s2Items;
  s2Items = function () {
    const r = sellersItemsBase();
    if (!stockSeller || sellers().length < 2) return r;
    return {...r, shown: r.shown.filter(i => (i.seller || '') === (stockSeller === '-' ? '' : stockSeller))};
  };
}
if (typeof s2ViewSheet === 'function') {
  const sellersViewBase = s2ViewSheet;
  s2ViewSheet = function () {
    sellersViewBase();
    if (sellers().length < 2) return;
    const body = document.querySelector('.s2-sheet-wrap .s2-sheet');
    if (!body) return;
    const at = body.querySelector('h2') || body.firstElementChild;
    at.insertAdjacentHTML('beforebegin', '<h2 class="s2-eyebrow">Account</h2><div class="s2-chips" role="group" aria-label="Account">' +
      [['', 'All accounts'], ...sellers().map(s => [s.id, s.name]), ['-', 'No account']].map(([id, label]) =>
        '<button type="button" aria-pressed="' + (stockSeller === id) + '" data-stock-seller="' + esc(id) + '">' + esc(label) + '</button>').join('') + '</div>');
  };
}

// Emails: a sale or delivery picked up from email tags the piece with the account that email went to.
if (typeof auApply === 'function') {
  const sellersApplyBase = auApply;
  auApply = function (event, item, data) {
    const r = sellersApplyBase(event, item, data);
    if (r?.next && item && sellers().length) {
      const s = sellerForInbox(event.inbox, event.platform || 'Vinted');
      const it = s && r.next.items.find(i => i.id === item.id);
      if (it && !it.seller) it.seller = s.id;
    }
    return r;
  };
}

// Reports: the same totals split by account (sales in the chosen month, or all time).
function sellersReport(month = '') {
  if (sellers().length < 2) return '';
  const by = new Map(sellers().map(s => [s.id, {name: s.name, platform: s.platform, sales: 0, revenue: 0, profit: 0}]));
  by.set('', {name: 'No account', platform: '', sales: 0, revenue: 0, profit: 0});
  for (const t of db.trades || []) {
    if (month && !String(t.soldAt || '').startsWith(month)) continue;
    const item = db.items.find(i => i.id === t.itemId), b = by.get(item?.seller || '') || by.get('');
    const refunded = (t.refunds || []).reduce((n, r) => n + (Number(r.amount) || 0), 0);
    const revenue = (Number(t.amount) || 0) - refunded;
    b.sales++; b.revenue += revenue;
    b.profit += revenue - (Number(t.cost) || 0) - (typeof saleCosts === 'function' ? Number(saleCosts(t)) || 0 : 0);
  }
  const list = [...by.values()].filter(b => b.sales || b.platform);
  return '<section class="fin-card sellers-report"><h2 class="fin-eyebrow">By account</h2>' + list.map(b =>
    '<div class="sr-row">' + (b.platform && typeof platformBadge === 'function' ? platformBadge(b.platform, 30) : '') + '<span class="sr-name"><b>' + esc(b.name) + '</b><small>' + esc(b.platform || 'Untagged') + ' · ' + b.sales + ' sale' + (b.sales === 1 ? '' : 's') + '</small></span><span class="sr-num"><b>' + gbp(b.revenue) + '</b><small>' + gbp(b.profit) + ' profit</small></span></div>').join('') +
    '<p class="fin-sub">One business: tax uses the combined totals above.</p></section>';
}
