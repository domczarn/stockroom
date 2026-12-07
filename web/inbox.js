'use strict';
// Pip's inbox: a prioritised to-do feed worked out from your own stock (parcels due, late arrivals,
// stale listings, tax dates, milestones) on top of messages and email imports. Each row can be acted
// on in place or snoozed until tomorrow. The bell shows a count and the installed app gets a badge.

const IB_PATHS = {
  package: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  truck: '<path d="M3 6h11v10H3zM14 9h4l3 3v4h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
  down: '<path d="M3 7l6 6 4-4 8 8"/><path d="M15 17h6v-6"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  tag: '<path d="M3 12V3h9l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1.3"/>',
  pound: '<path d="M16 7a4 4 0 0 0-7 2.5V18M6 13h7M6 18h11"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4.5a3 3 0 0 0 3.5 4M16 6h3.5a3 3 0 0 1-3.5 4M12 13v4M8.5 20h7"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  return: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  check: '<path d="m5 12 4.5 4.5L19 7"/>',
};
const ibIcon = (name, size = 18) => '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (IB_PATHS[name] || IB_PATHS.check) + '</svg>';
const IB_GROUPS = [['now', 'Needs you now'], ['soon', 'Coming up'], ['look', 'Worth a look'], ['good', 'Good news'], ['updates', 'Updates']];
const IB_SNOOZE_KEY = 'stockroom-inbox-snooze';
const IB_MILESTONES = [1, 10, 25, 50, 100, 250, 500, 1000, 2500];
let ibCache = [], ibShowSnoozed = false;

function ibSnoozes() {
  try {
    const all = JSON.parse(localStorage.getItem(IB_SNOOZE_KEY) || '{}'), today = todayUK(), live = {};
    for (const [id, until] of Object.entries(all)) if (typeof until === 'string' && until > today) live[id] = until;
    return live;
  } catch { return {}; }
}
function ibSnooze(id) {
  const all = ibSnoozes(), d = new Date(todayUK() + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  all[id] = d.toISOString().slice(0, 10);
  try { localStorage.setItem(IB_SNOOZE_KEY, JSON.stringify(all)); } catch {}
}
const ibDaysSince = date => { const t = Date.parse(String(date || '').slice(0, 10)); return Number.isFinite(t) ? Math.floor((Date.parse(todayUK()) - t) / 864e5) : null; };
const ibPlural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
const ibDropPrice = price => { const p = price * 0.9; const r = p < 10 ? Math.round(p * 2) / 2 : Math.round(p); return r < price ? r : Math.max(0, price - 1); };
const ibLive = trade => trade && !(trade.refunds || []).some(r => r.restock);

// Everything the inbox can show that comes from your own stock and money.
function ibSmartEntries() {
  if (!account || !db || isReadOnly()) return [];
  const out = [], today = todayUK(), items = db.items.filter(i => !i.deletedAt);
  const photo = item => (item.photos || []).find(p => typeof photoUrl !== 'function' || photoUrl(p)) || '';

  // Parcels to post, most urgent first.
  if (typeof awaitingPost === 'function') for (const {item, trade, ship} of awaitingPost()) {
    const overdue = ship.by && ship.by < today, urgent = ship.level === 'urgent';
    out.push({id: 'post:' + item.id, group: urgent ? 'now' : ship.level === 'soon' ? 'now' : 'soon', tone: urgent ? 'urgent' : ship.level === 'soon' ? 'soon' : 'info',
      icon: 'package', thumb: photo(item), rank: overdue ? 0 : urgent ? 1 : 2,
      title: (overdue ? 'Overdue: post ' : urgent ? 'Post today: ' : 'Post ') + item.name,
      text: [String(ship.label || '').replace(/^Post today · last day$/, 'Last day to post'), item.shipCarrier].filter(Boolean).join(' · '),
      keys: ['post:' + item.id + ':' + trade.soldAt], open: {item: item.id},
      actions: [item.shipQr ? {label: 'Show QR', data: {qrShow: item.id}, primary: true} : {label: item.shipLabel ? 'Show label' : 'Add QR', data: item.shipLabel ? {labelShow: item.id} : {qrAdd: item.id}, primary: true},
        {label: 'Mark posted', data: {trade: 'post', stockId: item.id}}]});
  }

  // Parcels you bought, waiting at a locker or shop.
  if (typeof parcelsToCollect === 'function') for (const p of parcelsToCollect()) {
    const d = collectDays(p), urgent = d !== null && d <= 1;
    out.push({id: 'collect:' + p.tracking, group: urgent ? 'now' : 'soon', tone: urgent ? 'urgent' : 'soon', icon: 'package', rank: urgent ? 0 : 3,
      title: 'Ready to collect: ' + collectShort(p), text: [collectWhen(p), p.carrier].filter(Boolean).join(' · '),
      keys: ['collect:' + p.tracking], open: {collect: p.tracking}, actions: [{label: 'Show QR', data: {collectShow: p.tracking}, primary: true}]});
  }
  if (typeof xlInboxEntries === 'function') out.push(...xlInboxEntries());
  if (typeof trialInboxEntries === 'function') out.push(...trialInboxEntries());
  if (typeof costInboxEntries === 'function') out.push(...costInboxEntries());
  if (typeof auBoughtEntries === 'function') out.push(...auBoughtEntries());
  // Bought but not arrived after a week.
  for (const item of items) {
    if (typeof stockWorkflow !== 'function' || stockWorkflow(item) !== 'arriving') continue;
    const days = ibDaysSince(item.purchasedAt);
    if (days === null || days < 7) continue;
    out.push({id: 'late:' + item.id, group: 'look', tone: days >= 14 ? 'soon' : 'info', icon: 'truck', thumb: photo(item), rank: 20 - Math.min(days, 19),
      title: 'Still not arrived: ' + item.name, text: 'Bought ' + ibPlural(days, 'day', 'days') + ' ago. If it hasn’t moved, message the seller or open a case on Vinted.',
      keys: ['late:' + item.id + ':' + Math.floor(days / 7)], open: {item: item.id}, actions: [{label: 'It’s arrived', ib: 'receive', id: item.id, primary: true}]});
  }

  // Listings that have gone quiet: one-tap 10% drop.
  const stale = items.filter(i => typeof stockWorkflow === 'function' && stockWorkflow(i) === 'listed' && Number(i.price) > 0 && (ibDaysSince(i.listedAt) ?? 0) >= 30)
    .sort((a, b) => String(a.listedAt).localeCompare(String(b.listedAt)));
  for (const item of stale.slice(0, 4)) {
    const days = ibDaysSince(item.listedAt), next = ibDropPrice(Number(item.price));
    out.push({id: 'stale:' + item.id, group: 'look', tone: 'info', icon: 'down', thumb: photo(item), rank: 30,
      title: item.name + ' has gone quiet', text: 'Live ' + ibPlural(days, 'day', 'days') + ' at ' + gbp(item.price) + '. A 10% drop or a fresh first photo usually gets it moving.',
      keys: ['stale:' + item.id + ':' + item.price], open: {item: item.id}, actions: [{label: 'Drop to ' + gbp(next), ib: 'drop', id: item.id, primary: true}]});
  }
  if (stale.length > 4) out.push({id: 'stale-more', group: 'look', tone: 'info', icon: 'down', rank: 31, title: ibPlural(stale.length - 4, 'more listing', 'more listings') + ' over 30 days',
    text: 'Pip can suggest a price for each one.', keys: ['stale-more:' + stale.length], open: {tab: 'Stock'}});

  // Stock sitting still before it’s listed.
  const waiting = kind => items.filter(i => typeof stockWorkflow === 'function' && stockWorkflow(i) === kind && (ibDaysSince(i.receivedAt || i.purchasedAt) ?? 0) >= 3);
  const ready = waiting('ready'), shoot = waiting('photos');
  if (ready.length) out.push({id: 'ready', group: 'look', tone: 'info', icon: 'tag', rank: 40, title: ibPlural(ready.length, 'piece is', 'pieces are') + ' ready to list',
    text: 'Photos are done. ' + gbp(ready.reduce((s, i) => s + (Number(i.price) || 0), 0)) + ' of stock isn’t earning until it’s live.', keys: ['ready:' + ready.map(i => i.id).join(',').slice(0, 150)], open: {tab: 'Stock'}});
  if (shoot.length) out.push({id: 'shoot', group: 'look', tone: 'info', icon: 'camera', rank: 41, title: ibPlural(shoot.length, 'piece needs', 'pieces need') + ' photos',
    text: 'One batch photo session clears the lot.', keys: ['shoot:' + shoot.map(i => i.id).join(',').slice(0, 150)], open: {tab: 'Stock'}});

  // Sales with no cost make profit a guess.
  const noCost = (db.trades || []).filter(t => ibLive(t) && items.some(i => i.id === t.itemId && (i.cost === null || i.cost === undefined || i.cost === '')));
  if (noCost.length) out.push({id: 'nocost', group: 'look', tone: 'info', icon: 'pound', rank: 50, title: ibPlural(noCost.length, 'sale needs', 'sales need') + ' what you paid',
    text: 'Until then your profit is a guess.', keys: ['nocost:' + noCost.length], open: {tab: 'Activity'}});

  // Returns waiting on a refund.
  const refunds = items.filter(i => i.status === 'Refund pending');
  if (refunds.length) out.push({id: 'returns', group: 'look', tone: 'soon', icon: 'return', rank: 10, title: ibPlural(refunds.length, 'refund', 'refunds') + ' pending',
    text: refunds.slice(0, 2).map(i => i.name).join(', ') + (refunds.length > 2 ? ' and more' : '') + '. Check the return status in Stock.', keys: refunds.map(i => 'refund:' + i.id), open: {tab: 'Stock'}});

  // Tax dates and platform reporting.
  const year = today.slice(0, 4), month = today.slice(5, 7);
  if (typeof isUK === 'function' && isUK() && typeof business === 'function' && business().structure !== 'ltd' && (db.trades || []).length && (month === '12' || month === '01')) {
    const due = (month === '12' ? Number(year) + 1 : year) + '-01-31', left = Math.round((Date.parse(due) - Date.parse(today)) / 864e5);
    if (left >= 0) out.push({id: 'sa:' + due, group: left <= 14 ? 'now' : 'soon', tone: left <= 14 ? 'urgent' : 'info', icon: 'calendar', rank: 5,
      title: 'Self Assessment due 31 January', text: (left ? ibPlural(left, 'day', 'days') + ' left. ' : 'Today is the deadline. ') + 'Finance → Reports has your totals ready to copy into HMRC.',
      keys: ['sa:' + due + ':' + (left <= 14 ? 'late' : 'early')], open: {tab: 'Reports'}});
  }
  if (typeof reportingPlatforms === 'function' && typeof REPORT_SALES !== 'undefined') {
    for (const [name, p] of reportingPlatforms(year)) {
      const gross = typeof reportGross === 'function' ? reportGross() : Infinity, who = typeof reportAuthority === 'function' ? reportAuthority() : 'your tax office';
      const hit = p.sales >= REPORT_SALES || p.gross >= gross, near = !hit && (p.sales >= REPORT_SALES * 0.8 || p.gross >= gross * 0.8);
      if (!hit && !near) continue;
      out.push({id: 'report:' + year + ':' + name, group: 'look', tone: 'info', icon: 'chart', rank: 60,
        title: hit ? name + ' will report your ' + year + ' sales' : 'Close to ' + name + '’s reporting limit',
        text: p.sales + ' of ' + REPORT_SALES + ' sales this year. ' + (hit ? 'That’s just paperwork, not a tax bill: Reports shows what counts.' : 'Past the limit, ' + name + ' sends your details to ' + who + '.'),
        keys: ['report:' + year + ':' + name + ':' + (hit ? 'hit' : 'near')], open: {tab: 'Reports'}});
    }
  }

  // Good news: sale milestones and a record month.
  const sold = (db.trades || []).filter(ibLive).sort((a, b) => String(a.soldAt).localeCompare(String(b.soldAt)));
  const mark = IB_MILESTONES.filter(n => sold.length >= n).at(-1);
  if (mark && (ibDaysSince(sold[mark - 1].soldAt) ?? 99) <= 14) {
    const piece = items.find(i => i.id === sold[mark - 1].itemId);
    out.push({id: 'milestone:' + mark, group: 'good', tone: 'good', icon: 'trophy', rank: 70, title: mark === 1 ? 'Your first sale' : mark + ' sales',
      text: (mark === 1 ? 'It starts here: ' : 'Sale number ' + mark + ' was ') + (piece ? piece.name : 'a piece') + ' for ' + gbp(sold[mark - 1].amount) + '.', keys: ['milestone:' + mark]});
  }
  const byMonth = new Map();
  for (const t of sold) { const m = String(t.soldAt).slice(0, 7); if (/^\d{4}-\d\d$/.test(m)) byMonth.set(m, (byMonth.get(m) || 0) + (Number(t.amount) || 0)); }
  const thisMonth = today.slice(0, 7), now = byMonth.get(thisMonth) || 0, before = [...byMonth].filter(([m]) => m < thisMonth).map(([, v]) => v);
  if (before.length >= 2 && now > Math.max(...before)) out.push({id: 'best:' + thisMonth, group: 'good', tone: 'good', icon: 'chart', rank: 71,
    title: 'Best month yet', text: gbp(now) + ' in sales so far, past your old best of ' + gbp(Math.max(...before)) + '.', keys: ['best:' + thisMonth], open: {tab: 'Finance'}});
  return out;
}

// Messages, friend requests and email imports from the original inbox, restyled.
function ibUpdateEntries() {
  const icons = {messages: 'mail', friends: 'people', sales: 'receipt', purchases: 'package', gmail: 'mail'};
  return notificationItems().filter(e => e.id !== 'returns').map(e => ({...e, group: 'updates', tone: e.unreadKeys.length ? 'info' : 'quiet', icon: icons[e.id] || 'mail', rank: 80, base: true}));
}

function ibEntries() {
  const reads = notificationReads, snoozed = ibSnoozes();
  const smart = ibSmartEntries().map(e => ({...e, unreadKeys: reads ? e.keys.filter(k => !reads.has(k)) : []}));
  return [...smart, ...ibUpdateEntries()].map(e => ({...e, snoozed: Boolean(snoozed[e.id])}))
    .sort((a, b) => IB_GROUPS.findIndex(g => g[0] === a.group) - IB_GROUPS.findIndex(g => g[0] === b.group) || a.rank - b.rank);
}
// What the bell counts: anything urgent, plus anything you haven’t seen yet.
const ibCounted = e => !e.snoozed && (e.tone === 'urgent' || e.unreadKeys.length > 0);

// Each kind of entry gets its own colour, like app icons on iPhone notifications.
const IB_TINT = {package: '#FF9F0A', truck: '#64D2FF', down: '#0A84FF', camera: '#BF5AF2', tag: '#30D158', pound: '#30D158', calendar: '#FF453A',
  trophy: '#FFD60A', chart: '#5E5CE6', return: '#FF9F0A', mail: '#0A84FF', people: '#32D74B', receipt: '#30D158', check: '#30D158', moon: '#8E8E93'};
const IB_FILTERS = [['all', 'All'], ['todo', 'To do'], ['updates', 'Updates']];
let ibFilter = 'all';
const ibIsTodo = e => e.group !== 'good' && e.group !== 'updates';
function ibFlag(e) {
  if (/^Overdue/.test(e.title)) return '<span class="ib-flag bad">Overdue</span>';
  if (e.tone === 'urgent') return '<span class="ib-flag bad">Today</span>';
  if (e.tone === 'soon') return '<span class="ib-flag warn">Soon</span>';
  return '';
}
function ibRow(e) {
  const unread = e.unreadKeys.length > 0;
  const lead = '<span class="ib-lead">' + (e.thumb ? '<img class="ib-thumb" src="' + esc(e.thumb) + '" alt="" loading="lazy">' : '<span class="ib-chip" style="--tint:' + (e.tone === 'urgent' ? '#FF453A' : IB_TINT[e.icon] || '#8E8E93') + '">' + ibIcon(e.icon, 17) + '</span>') + (unread ? '<i class="ib-dot" role="img" aria-label="New"></i>' : '') + '</span>';
  const open = e.base ? 'data-notification-entry="' + esc(e.id) + '"' : 'data-ib-open="' + esc(e.id) + '"';
  const acts = (e.actions || []).map((a, i) => '<button type="button" class="ib-act' + (a.primary ? ' primary' : '') + '" data-ib-act="' + esc(e.id) + '" data-ib-i="' + i + '">' + esc(a.label) + '</button>').join('');
  const later = e.base || e.snoozed ? '' : '<button type="button" class="ib-later" data-ib-snooze="' + esc(e.id) + '" title="Hide until tomorrow">Later</button>';
  return '<article class="ib-row tone-' + e.tone + (unread ? ' unread' : '') + (e.snoozed ? ' snoozed' : '') + '">' +
    '<button type="button" class="ib-main" ' + open + '>' + lead + '<span class="ib-text"><span class="ib-title"><b>' + esc(e.title) + '</b>' + ibFlag(e) + '</span><small>' + esc(e.text) + '</small></span>' +
    (e.open || e.base ? '<span class="ib-chev" aria-hidden="true"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg></span>' : '') +
    '</button>' + (acts || later ? '<div class="ib-acts">' + acts + later + '</div>' : '') + '</article>';
}

function ibMarkup(entries) {
  const live = entries.filter(e => !e.snoozed), sleeping = entries.length - live.length;
  const urgent = live.filter(e => e.tone === 'urgent').length;
  const counts = {all: live.length, todo: live.filter(ibIsTodo).length, updates: live.filter(e => !ibIsTodo(e)).length};
  const tabs = '<div class="ib-tabs" role="tablist">' + IB_FILTERS.map(([id, label]) => '<button type="button" role="tab" data-ib-filter="' + id + '" aria-selected="' + (ibFilter === id) + '">' + label + (counts[id] ? ' <span>' + counts[id] + '</span>' : '') + '</button>').join('') + '</div>';
  const alert = urgent ? '<div class="ib-alert" role="status">' + ibIcon('package', 16) + '<b>' + ibPlural(urgent, 'thing needs', 'things need') + ' you today.</b> Start at the top.</div>' : '';
  const pick = e => ibFilter === 'all' || (ibFilter === 'todo' ? ibIsTodo(e) : !ibIsTodo(e));
  const shown = (ibShowSnoozed ? entries : live).filter(pick);
  const body = IB_GROUPS.map(([id, label]) => {
    const rows = shown.filter(e => e.group === id);
    return rows.length ? '<h3 class="ib-sec">' + label + '</h3><div class="ib-group">' + rows.map(ibRow).join('') + '</div>' : '';
  }).join('');
  const empty = !shown.length ? '<div class="ib-empty"><span class="ib-empty-ico">' + ibIcon('check', 26) + '</span><b>' + (ibFilter === 'updates' ? 'No updates' : 'All clear') + '</b><small>' + (ibFilter === 'updates' ? 'Sales, messages and email imports show up here.' : 'Pip will tell you when a parcel’s due or something sells.') + '</small></div>' : '';
  const snoozeLink = sleeping ? '<button type="button" class="ib-snoozed-link" data-ib-show-snoozed>' + (ibShowSnoozed ? 'Hide the ones for later' : ibPlural(sleeping, 'item', 'items') + ' hidden until tomorrow · show') + '</button>' : '';
  return '<div class="ib">' + tabs + alert + body + empty + snoozeLink + '</div>';
}

function ibRender() {
  if (!account || !db) return;
  const entries = ibEntries();
  ibCache = entries;
  const count = entries.filter(ibCounted).length;
  const dot = $('notificationCount'), bell = $('notificationBell');
  if (dot) { dot.hidden = !count; dot.textContent = count > 9 ? '9+' : String(count); dot.classList.add('ib-count'); dot.classList.toggle('hot', entries.some(e => !e.snoozed && e.tone === 'urgent')); }
  if (bell) bell.setAttribute('aria-label', 'Notifications' + (count ? ', ' + count + ' new' : ''));
  // Installed app icon badge (Chrome, Edge, Safari 16.4+ home-screen apps).
  try { if (count && navigator.setAppBadge) navigator.setAppBadge(count).catch(() => {}); else navigator.clearAppBadge?.().catch(() => {}); } catch {}
  const list = $('notificationList');
  if (!list || !$('notificationsDialog')?.open) return;
  $('markNotificationsRead').hidden = !entries.some(e => e.unreadKeys.length);
  const markup = ibMarkup(entries);
  if (list.dataset.ib !== markup) { list.innerHTML = markup; list.dataset.ib = markup; }
}

const ibBaseRender = renderNotifications;
renderNotifications = function () { ibBaseRender(); ibRender(); };

async function ibAct(entry, action) {
  closePanel($('notificationsDialog'));
  if (action.ib === 'drop') {
    const item = db.items.find(i => i.id === action.id);
    if (!item || isReadOnly()) return;
    const price = ibDropPrice(Number(item.price));
    await persist({...db, items: db.items.map(i => i.id === item.id ? {...i, price} : i)});
    render();
    toast('Asking price now ' + gbp(price) + '. Change it on Vinted too.');
    return;
  }
  if (action.ib === 'cost-fill') { if (typeof costFillOpen === 'function') costFillOpen(); return; }
  if (action.ib === 'bought-add') { await auBoughtAdd(action.key); return; }
  if (action.ib === 'bought-skip') { auBoughtSkip(action.key); return; }
  if (action.ib === 'go-pro') { if (typeof openUpgrade === 'function') openUpgrade('Keep Pip, haul mode and unlimited stock.'); return; }
  if (action.href) { window.open(action.href, '_blank', 'noopener'); return; }
  if (action.ib === 'delist') {
    const item = db.items.find(i => i.id === action.id);
    if (!item || isReadOnly()) return;
    const all = [...new Set([...String(item.delisted || '').split(',').filter(Boolean), ...xlToRemove(item)])].join(',');
    await persist({...db, items: db.items.map(i => i.id === item.id ? {...i, delisted: all} : i)});
    render(); toast('Marked as taken down.');
    return;
  }
  if (action.ib === 'receive') {
    const item = db.items.find(i => i.id === action.id);
    if (!item || isReadOnly()) return;
    await persist({...db, items: db.items.map(i => i.id === item.id ? {...i, receivedAt: todayUK(), stage: i.photos?.some(photoUrl) ? 'Ready to list' : 'Ready to photograph'} : i)});
    render();
    toast('Marked as arrived today.');
    return;
  }
  const button = document.createElement('button');
  button.type = 'button'; button.hidden = true;
  Object.assign(button.dataset, action.data);
  (document.getElementById('view') || document.body).append(button);
  button.click(); button.remove();
}
function ibOpen(entry) {
  closePanel($('notificationsDialog'));
  if (entry.open?.collect) { showCollect(entry.open.collect); return; }
  if (entry.open?.item) {
    if (typeof s2ItemOpen === 'function') { if (tab !== 'Stock') navigate('Stock'); s2ItemOpen(entry.open.item); }
    else { const item = db.items.find(i => i.id === entry.open.item); if (item) openItem(item); }
  } else if (entry.open?.tab) navigate(entry.open.tab);
}

document.addEventListener('click', event => {
  const dialog = $('notificationsDialog');
  if (!dialog?.contains(event.target)) return;
  const find = id => ibCache.find(e => e.id === id);
  const read = e => e?.unreadKeys.length && markNotificationKeys(e.unreadKeys).catch(() => {});
  const snooze = event.target.closest('[data-ib-snooze]');
  if (snooze) { ibSnooze(snooze.dataset.ibSnooze); read(find(snooze.dataset.ibSnooze)); ibRender(); toast('Hidden until tomorrow.'); return; }
  if (event.target.closest('[data-ib-show-snoozed]')) { ibShowSnoozed = !ibShowSnoozed; ibRender(); return; }
  const filter = event.target.closest('[data-ib-filter]');
  if (filter) { ibFilter = filter.dataset.ibFilter; ibRender(); return; }
  const act = event.target.closest('[data-ib-act]');
  if (act) { const e = find(act.dataset.ibAct), a = e?.actions?.[Number(act.dataset.ibI)]; if (!a) return; read(e); ibAct(e, a).catch(error => toast(error.message)); return; }
  const open = event.target.closest('[data-ib-open]');
  if (open) { const e = find(open.dataset.ibOpen); if (!e) return; read(e); if (e.open) ibOpen(e); }
});
// "Mark all read" in the original inbox only knows its own rows; cover the stock-based ones too.
document.addEventListener('click', event => {
  if (!event.target.closest('#markNotificationsRead')) return;
  const keys = ibCache.filter(e => !e.base).flatMap(e => e.unreadKeys);
  if (keys.length) markNotificationKeys(keys).catch(() => {});
}, true);
let ibReadsAsked = false;
onHook('afterRender', () => {
  try { ibRender(); } catch {}
  if (!ibReadsAsked && account && !isReadOnly()) { ibReadsAsked = true; loadNotificationReads().catch(() => {}); }
});

// Open the inbox from a push ("See what to post") or a ?inbox=1 link.
function ibOpenInbox() { const bell = $('notificationBell'); if (bell && account && db && !$('notificationsDialog')?.open) bell.click(); }
navigator.serviceWorker?.addEventListener('message', event => {
  if (event.data?.type === 'stockroom-notification' && event.data.tab === 'Inbox') ibOpenInbox();
});
let ibLinkDone = false;
onHook('afterRender', () => {
  if (ibLinkDone || !account || !db) return;
  ibLinkDone = true;
  const params = new URLSearchParams(location.search);
  if (!params.has('inbox')) return;
  params.delete('inbox');
  try { history.replaceState(null, '', location.pathname + (params.size ? '?' + params : '') + location.hash); } catch {}
  setTimeout(ibOpenInbox, 300);
});

// ---------- Settings → Notifications: what Pip pushes, and quiet hours ----------
const IB_PUSH_CHOICES = [
  ['post', 'package', 'Parcels to post', '8am when something’s due, and 6pm if it’s still not posted on its last day.'],
  ['sales', 'receipt', 'Sales and labels', 'The moment a sale, purchase or label lands from Vinted, eBay or Depop.'],
  ['messages', 'people', 'Messages and friends', 'Chats and friend requests.'],
  ['pip', 'chart', 'Pip’s tips', 'The odd nudge when stock has sat still too long.'],
  ['quiet', 'moon', 'Quiet hours', 'Nothing between 10pm and 8am your time. Anything missed waits under the bell.'],
];
let ibPrefs = null, ibPrefsLoading = null;
function ibPrefsGroup() {
  const p = ibPrefs || {post: true, sales: true, messages: true, pip: true, quiet: true};
  return '<div class="st-group" id="pushChoices"><h3 class="st-title">What Pip sends you</h3><div class="st-card">' + IB_PUSH_CHOICES.map(([id, icon, label, help]) =>
    '<label class="st-row st-toggle"><i class="st-ico" aria-hidden="true">' + ibIcon(icon, 18) + '</i><span class="st-text"><b>' + label + '</b><small>' + help + '</small></span><span class="st-right"><span class="st-switch"><input type="checkbox" data-push-pref="' + id + '"' + (p[id] ? ' checked' : '') + (ibPrefs ? '' : ' disabled') + '><span></span></span></span></label>').join('') +
    '</div><p class="st-foot">Covers every device with push on. The bell in the app always shows everything.</p></div>';
}
function ibSyncPrefBoxes() {
  for (const box of document.querySelectorAll('[data-push-pref]')) { box.checked = Boolean(ibPrefs?.[box.dataset.pushPref]); box.disabled = !ibPrefs; }
}
function ibLoadPrefs() {
  if (ibPrefsLoading) return ibPrefsLoading;
  ibPrefsLoading = api('/api/push/prefs').then(p => { ibPrefs = p; ibSyncPrefBoxes(); }).catch(() => {}).finally(() => { ibPrefsLoading = null; });
  return ibPrefsLoading;
}
if (typeof stNotificationsBody === 'function') {
  const ibBaseNotificationsBody = stNotificationsBody;
  stNotificationsBody = function () {
    const html = ibBaseNotificationsBody();
    return html.includes('<!--push-prefs-->') ? html.replace('<!--push-prefs-->', ibPrefsGroup()) : html + ibPrefsGroup();
  };
}
onHook('afterRender', () => { if (document.querySelector('[data-push-pref]')) { ibSyncPrefBoxes(); if (!ibPrefs) ibLoadPrefs(); } });
document.addEventListener('change', async event => {
  const box = event.target.closest('[data-push-pref]');
  if (!box || !ibPrefs) return;
  const before = ibPrefs, tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return 'Europe/London'; } })();
  ibPrefs = {...ibPrefs, [box.dataset.pushPref]: box.checked, tz};
  try { ibPrefs = await api('/api/push/prefs', {method: 'PUT', body: JSON.stringify(ibPrefs)}); toast('Saved.'); }
  catch (error) { ibPrefs = before; toast(error.message || 'Couldn’t save that. Try again.'); }
  ibSyncPrefBoxes();
});

// Keep the server's copy of this seller's time zone and currency current, so reminders land at 8am
// local time and sale pushes show the right money.
let ibPrefsChecked = false;
onHook('afterRender', () => {
  if (ibPrefsChecked || !account || !db || isReadOnly()) return;
  ibPrefsChecked = true;
  setTimeout(async () => {
    try {
      const p = ibPrefs || await api('/api/push/prefs');
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone, cur = typeof curSym === 'function' ? curSym() : '£';
      ibPrefs = p;
      if (p.tz !== tz || p.cur !== cur) ibPrefs = await api('/api/push/prefs', {method: 'PUT', body: JSON.stringify({...p, tz, cur})});
    } catch {}
  }, 4000);
});
