'use strict';
// Finance overview: one screen that answers "how am I doing?" Profit for the period with a month-by-month chart,
// where the money went, what's on the way, what to put aside for tax, what's tied up in stock, and what needs fixing.

let finPeriod = (() => { try { return localStorage.getItem('stockroom-fin-period') || 'month'; } catch { return 'month'; } })();
let finMonth = null;   // 'YYYY-MM' picked from the chart; null means this month

const FIN_PERIODS = [['month', 'Month'], ['tax', 'Tax year'], ['all', 'All time']];
const finMonthName = (ym, style = 'long') => new Date(ym + '-15T12:00:00Z').toLocaleDateString('en-GB', {month: style, timeZone: 'UTC'});
const finShift = (ym, n) => { const [y, m] = ym.split('-').map(Number), d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const finMoney = v => (v < 0 ? '−' : '') + gbp(Math.abs(v)).replace(/\.00$/, '');
const finSigned = v => (v < 0 ? '−' : '+') + gbp(Math.abs(v)).replace(/\.00$/, '');
const finEnd = ym => ym + '-31';

function finRange(rows) {
  const today = todayUK(), thisMonth = today.slice(0, 7);
  if (finPeriod === 'tax') {
    const start = taxYearOf(today), [from, to] = taxBounds(start);
    return {label: taxLabel(start) + ' tax year', from, to, rows: rows.filter(r => r.date && r.date >= from && r.date <= to)};
  }
  if (finPeriod === 'all') return {label: 'all time', from: '', to: '9999', rows};
  const ym = finMonth && finMonth <= thisMonth ? finMonth : thisMonth;
  const label = finMonthName(ym) + (ym.slice(0, 4) !== today.slice(0, 4) ? ' ' + ym.slice(0, 4) : '');
  return {label, ym, from: ym + '-01', to: finEnd(ym), rows: rows.filter(r => r.date && r.date.slice(0, 7) === ym)};
}

// Compared with the month before: this month is compared with last month up to the same day, so it's fair mid-month.
function finCompare(rows, range) {
  if (finPeriod !== 'month') return '';
  const today = todayUK(), current = range.ym === today.slice(0, 7), prev = finShift(range.ym, -1);
  const day = today.slice(8, 10), cut = current ? prev + '-' + day : finEnd(prev);
  const before = reportTotals(rows.filter(r => r.date && r.date >= prev + '-01' && r.date <= cut)).profit;
  const now = reportTotals(range.rows).profit, diff = now - before;
  if (!before && !now) return '';
  const when = current ? 'than this point in ' + finMonthName(prev) : 'than ' + finMonthName(prev);
  return '<div class="fin-delta ' + (diff >= 0 ? 'up' : 'down') + '"><span aria-hidden="true">' + (diff >= 0 ? '↑' : '↓') + '</span>' + gbp(Math.abs(diff)).replace(/\.00$/, '') + (diff >= 0 ? ' more ' : ' less ') + when + '</div>';
}

function finChart(rows, range) {
  const thisMonth = todayUK().slice(0, 7);
  let months;
  if (finPeriod === 'tax') { const first = range.from.slice(0, 7); months = Array.from({length: 12}, (_, i) => finShift(first, i)); }
  else { const end = finPeriod === 'month' ? (range.ym > finShift(thisMonth, -5) ? thisMonth : finShift(range.ym, 5)) : thisMonth; months = Array.from({length: finPeriod === 'all' ? 12 : 6}, (_, i) => finShift(end, i - (finPeriod === 'all' ? 11 : 5))); }
  const values = months.map(ym => ym > thisMonth ? null : reportTotals(rows.filter(r => r.date && r.date.slice(0, 7) === ym)).profit);
  const top = Math.max(1, ...values.filter(v => v != null).map(Math.abs));
  const hasNeg = values.some(v => v < 0);
  const bars = months.map((ym, i) => {
    const v = values[i], on = finPeriod === 'month' && ym === range.ym, now = ym === thisMonth;
    const h = v == null ? 0 : Math.max(v ? 3 : 0, Math.round(Math.abs(v) / top * 100));
    const tag = finPeriod === 'month' && v != null ? 'button type="button" data-fin-month="' + ym + '"' : 'div';
    return '<' + tag + ' class="fin-bar' + (on ? ' on' : '') + (now ? ' now' : '') + (v < 0 ? ' neg' : '') + (v == null ? ' future' : '') + '" style="--h:' + h + '"' +
      ' aria-label="' + esc(finMonthName(ym) + ' ' + ym.slice(0, 4) + ': ' + (v == null ? 'not yet' : finMoney(v) + ' profit')) + '"' + (on ? ' aria-pressed="true"' : finPeriod === 'month' ? ' aria-pressed="false"' : '') + '>' +
      '<span class="fin-bar-val">' + (v == null ? '' : finMoney(v)) + '</span><span class="fin-bar-col"><i></i></span><small>' + finMonthName(ym, 'short').slice(0, finPeriod === 'month' ? 3 : 1) + '</small></' + tag.split(' ')[0] + '>';
  }).join('');
  return '<div class="fin-chart' + (hasNeg ? ' has-neg' : '') + (finPeriod === 'month' ? ' pickable' : '') + '" role="group" aria-label="Profit by month">' + bars + '</div>';
}

function finFlow(t, rows) {
  const saleCosts = rows.filter(r => r.kind === 'Sale').reduce((n, r) => n + (Number(r.expense) || 0), 0);
  const other = t.expense - saleCosts;
  const scale = Math.max(t.revenue, 1);
  const line = (label, value, cls, hint) => '<div class="fin-flow-row ' + cls + '"><span>' + label + (hint ? '<small>' + hint + '</small>' : '') + '</span>' +
    '<span class="fin-flow-bar" aria-hidden="true"><i style="--w:' + Math.min(100, Math.round(Math.abs(value) / scale * 100)) + '"></i></span><b>' + (cls === 'in' || cls === 'total' ? finMoney(value) : value ? '−' + finMoney(value) : '£0') + '</b></div>';
  return '<section class="fin-card"><h2 class="fin-eyebrow">Where it went</h2><div class="fin-flow">' +
    line('Sales', t.revenue, 'in', 'after refunds to buyers') +
    line('Clothes you sold', t.cost, 'out', 'what you paid for them') +
    line('Postage, fees & packaging', saleCosts, 'out', 'on those sales') +
    line('Business expenses', other, 'out', 'bags, bumps, tools, returns') +
    line('Profit', t.profit, 'total' + (t.profit < 0 ? ' neg' : '')) + '</div></section>';
}

function finTiles() {
  const unpaid = (db.trades || []).filter(t => payoutEstimate(t) > 0), owed = unpaid.reduce((n, t) => n + payoutEstimate(t), 0);
  const stock = db.items.filter(i => !i.deletedAt && i.status === 'In Stock'), tied = total(stock, i => Number(i.cost) || 0);
  const priced = stock.filter(i => Number.isFinite(i.price)), ifSold = total(priced, i => i.price - (Number(i.cost) || 0));
  let tax;
  if (typeof isLtd === 'function' && isLtd()) tax = ['Company tax', 'See Reports', 'Corporation tax, not Self Assessment'];
  else {
    const year = taxYearOf(todayUK()), s = taxSummary(year), other = otherIncome();
    const taxable = s.best === 'allowance-free' ? 0 : Math.min(s.actual, s.withAllowance);
    tax = other === null && taxable > 0 ? ['Put aside for tax', 'Set up', 'Add your other income in Reports']
      : ['Put aside for tax', taxable > 0 ? gbp(taxToPutAside(taxable, other || 0).total).replace(/\.00$/, '') : '£0', taxable > 0 ? taxLabel(year) + ' so far' : s.best === 'allowance-free' ? 'Trading allowance covers you' : 'No profit to tax yet'];
  }
  const tile = (attrs, label, value, sub, icon) => '<button type="button" class="fin-tile" ' + attrs + '><span class="fin-tile-icon" aria-hidden="true">' + uiIcon(icon, 18) + '</span><small>' + label + '</small><b>' + value + '</b><span>' + sub + '</span></button>';
  return '<div class="fin-tiles">' +
    tile('data-tab="Activity"', 'On the way', finMoney(owed), unpaid.length ? unpaid.length + ' order' + (unpaid.length === 1 ? '' : 's') + ' not paid out' : 'Nothing waiting', 'truck') +
    tile('data-fin-tax', tax[0], tax[1], tax[2], 'receipt') +
    tile('data-tab="Stock"', 'Tied up in stock', finMoney(tied), stock.length + ' piece' + (stock.length === 1 ? '' : 's') + (priced.length ? ' · ' + finSigned(ifSold) + ' if sold' : ''), 'package') + '</div>';
}

function finAttention(all) {
  const missing = all.filter(r => r.kind === 'Sale' && r.cost === null).length, undated = all.filter(r => !r.date || r.estimated).length;
  const items = [];
  if (missing) items.push('<button type="button" class="fin-fix" data-tab="Activity"><b>' + missing + ' sale' + (missing === 1 ? ' has' : 's have') + ' no cost</b><span>Profit is a guess until you add what you paid</span><i aria-hidden="true">›</i></button>');
  if (undated) items.push('<button type="button" class="fin-fix" data-tab="Reports"><b>' + undated + ' line' + (undated === 1 ? ' is' : 's are') + ' missing a date</b><span>They count in all time, not in months or tax years</span><i aria-hidden="true">›</i></button>');
  return items.length ? '<section class="fin-card fin-attn"><h2 class="fin-eyebrow">Needs a look</h2>' + items.join('') + '</section>' : '';
}

function finRecent(all) {
  const rows = all.filter(r => r.date).sort((a, b) => b.date.localeCompare(a.date) || String(b.time || '').localeCompare(String(a.time || ''))).slice(0, 6);
  if (!rows.length) return '';
  const icon = {Sale: 'tag', 'Sale refund': 'mail', Expense: 'receipt', 'Purchase refund': 'package'};
  const row = r => {
    const money = r.kind === 'Sale' ? r.revenue : r.kind === 'Sale refund' ? r.revenue : -(r.expense || 0);
    const gain = r.kind === 'Sale' && r.cost !== null ? r.revenue - r.cost - (r.expense || 0) : null;
    return '<li><span class="fin-ico ' + (money >= 0 ? 'in' : 'out') + '" aria-hidden="true">' + uiIcon(icon[r.kind] || 'tag', 16) + '</span>' +
      '<span class="fin-recent-text"><b>' + esc(r.name) + '</b><small>' + esc(r.kind + ' · ' + dateLabel(r.date).replace(/ \d{4}$/, '')) + '</small></span>' +
      '<span class="fin-recent-money"><b class="' + (money < 0 ? 'out' : '') + '">' + finSigned(money) + '</b>' + (gain !== null ? '<small class="' + (gain < 0 ? 'neg' : 'pos') + '">' + finSigned(gain) + ' profit</small>' : r.kind === 'Sale' ? '<small class="warn">Cost needed</small>' : '') + '</span></li>';
  };
  return '<section class="fin-card"><div class="fin-card-head"><h2 class="fin-eyebrow">Latest</h2><button type="button" class="fin-link" data-tab="Activity">See all</button></div><ul class="fin-recent">' + rows.map(row).join('') + '</ul></section>';
}

function financeView() {
  const all = accountingRows(db), range = finRange(all), t = reportTotals(range.rows);
  const sales = range.rows.filter(r => r.kind === 'Sale').length;
  const chips = FIN_PERIODS.map(([k, l]) => '<button type="button" data-fin-period="' + k + '" aria-pressed="' + (finPeriod === k) + '">' + l + '</button>').join('');
  const empty = !all.length;
  return '<div class="fin">' +
    '<header class="fin-head"><h1>Finance</h1>' + (isReadOnly() ? '' : '<button type="button" class="fin-round" data-trade="csv" aria-label="Export CSV">' + uiIcon('receipt', 18) + '</button>') + '</header>' +
    '<div class="fin-seg" role="group" aria-label="Period">' + chips + '</div>' +
    '<section class="fin-hero">' +
      '<div class="fin-eyebrow">Profit · ' + esc(range.label) + '</div>' +
      '<div class="fin-big' + (t.profit < 0 ? ' neg' : '') + '">' + finMoney(t.profit) + '</div>' +
      finCompare(all, range) +
      '<div class="fin-sub">' + sales + ' sale' + (sales === 1 ? '' : 's') + ' · ' + finMoney(t.revenue) + ' in' + (t.missing ? ' · <span class="warn">' + t.missing + ' missing cost' + (t.missing === 1 ? '' : 's') + '</span>' : '') + '</div>' +
      (empty ? '' : finChart(all, range)) +
    '</section>' +
    (isReadOnly() ? '' : '<div class="fin-actions"><button type="button" class="fin-act" data-ledger="expense">' + uiIcon('receipt', 18) + 'Add expense</button><button type="button" class="fin-act" data-ledger="sale">' + uiIcon('tag', 18) + 'Add a sale</button><button type="button" class="fin-act" data-tab="Reports">' + uiIcon('pen', 18) + 'Reports & tax</button></div>') +
    finTiles() +
    (empty ? '<section class="fin-card fin-empty"><b>No money in or out yet</b><div>Record a sale from Stock or add an expense, and your profit shows up here.</div></section>' : finFlow(t, range.rows)) +
    finAttention(all) + finRecent(all) +
    '</div>';
}

document.addEventListener('click', event => {
  const t = event.target;
  const period = t.closest('[data-fin-period]');
  if (period) { finPeriod = period.dataset.finPeriod; finMonth = null; try { localStorage.setItem('stockroom-fin-period', finPeriod); } catch {} render(); return; }
  const month = t.closest('[data-fin-month]');
  if (month) { finMonth = month.dataset.finMonth === todayUK().slice(0, 7) ? null : month.dataset.finMonth; render(); return; }
  if (t.closest('[data-fin-tax]')) { navigate('Reports'); setTimeout(() => document.querySelector('.tax-card')?.scrollIntoView({block: 'start', behavior: 'smooth'}), 60); }
});

// ---------- Transactions: a bank-app style feed ----------
// Grouped by day, one clean row per sale, expense or return. Tap a sale to open the piece; tap an expense for Edit / Remove.
let txQuery = '';
function txRows() {
  const trades = new Map((db.trades || []).map(t => [t.itemId, t]));
  const rows = [];
  db.sales.forEach((r, i) => rows.push({kind: 'sale', date: r[4] || '', amount: r[1], name: r[0], sub: 'Sale' + (r[2] ? ' · ' + r[2] : ''), order: i,
    gain: Number.isFinite(r[3]) ? r[1] - r[3] : null, needsCost: !Number.isFinite(r[3]),
    acts: [['data-ledger="sale" data-index="' + i + '"', 'Edit'], ['data-kind="sale" data-expense-remove="' + i + '"', 'Remove']]}));
  db.expenses.forEach((r, i) => rows.push({kind: 'expense', date: r[4] || '', amount: -r[1], name: r[0], sub: r[2] || 'Expense', order: 100000 + i,
    acts: [['data-ledger="expense" data-index="' + i + '"', 'Edit'], ['data-expense-remove="' + i + '"', 'Remove']]}));
  db.items.filter(item => item.status !== 'In Stock').forEach((item, i) => {
    const t = trades.get(item.id), sale = item.status === 'Sold';
    const status = sale ? (t ? tradeStatus(t) : 'Sold') : item.status;
    rows.push({kind: sale ? 'sale' : 'return', date: (t && (t.returnedAt || t.soldAt)) || item.soldAt || item.purchasedAt || '', amount: proceeds(item), name: item.name,
      sub: (sale ? 'Sale' : 'Return') + ' · ' + status + (item.id ? ' · #' + item.id : ''), order: 200000 + i, item: item.id,
      gain: profit(item), needsCost: sale && !Number.isFinite(item.cost), toPost: sale && status === 'Sold'});
  });
  return rows;
}
function txDay(date) {
  if (!date) return 'No date';
  const today = todayUK(), y = new Date(Date.parse(today + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
  if (date === today) return 'Today';
  if (date === y) return 'Yesterday';
  const d = new Date(date + 'T12:00:00Z');
  return d.toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC'}) + (date.slice(0, 4) !== today.slice(0, 4) ? ' ' + date.slice(0, 4) : '');
}
function txRow(r) {
  const icon = {sale: 'tag', expense: 'receipt', return: 'package'}[r.kind];
  const money = Number.isFinite(r.amount) ? r.amount : null;
  const right = '<b class="' + (money < 0 ? 'out' : '') + '">' + (money == null ? '–' : finSigned(money)) + '</b>' +
    (r.needsCost ? '<small class="warn">Cost needed</small>' : r.gain != null && r.kind !== 'expense' ? '<small class="' + (r.gain < 0 ? 'neg' : 'pos') + '">' + finSigned(r.gain) + ' profit</small>' : r.toPost ? '<small class="warn">To post</small>' : '');
  const attrs = r.item ? 'data-tx-item="' + esc(r.item) + '"' : 'data-tx-sheet';
  return '<li><button type="button" class="tx-row" ' + attrs + '><span class="fin-ico ' + (r.kind === 'expense' ? 'out' : r.kind === 'return' ? 'ret' : 'in') + '" aria-hidden="true">' + uiIcon(icon, 16) + '</span>' +
    '<span class="fin-recent-text"><b>' + esc(r.name) + '</b><small>' + esc(r.sub) + '</small></span><span class="fin-recent-money">' + right + '</span></button>' +
    (r.acts ? '<span class="tx-acts" hidden>' + r.acts.map(([a, l]) => '<button type="button" ' + a + '>' + l + '</button>').join('') + '</span>' : '') + '</li>';
}
function txList() {
  const needle = txQuery.trim().toLowerCase();
  let rows = txRows().filter(r => activityView === 'all' || r.kind + 's' === activityView || (activityView === 'returns' && r.kind === 'return'));
  if (needle) rows = rows.filter(r => (r.name + ' ' + r.sub).toLowerCase().includes(needle));
  const sorted = sortList('activity', rows, 'newest', DATE_SORTS);
  if (!sorted.length) {
    const msg = needle ? 'Nothing matches “' + esc(txQuery) + '”.' : {all: 'Nothing sold or spent yet', sales: 'No sales yet', expenses: 'No expenses yet', returns: 'No returns yet'}[activityView] || 'Nothing here yet';
    const hint = needle ? '' : activityView === 'expenses' ? 'Log things like mailing bags or petrol to the car boot so your real profit is right.' : typeof personalGmail !== 'undefined' && personalGmail?.connection ? 'When something sells on Vinted it appears here by itself.' : 'Sales appear here when you mark an item sold. Connect Gmail and they appear by themselves.';
    return '<div class="fin-card tx-empty"><b>' + msg + '</b>' + (hint ? '<span>' + hint + '</span>' : '') + '</div>';
  }
  const byDate = ['newest', 'oldest'].includes(listSortKey('activity', 'newest', DATE_SORTS));
  if (!byDate) return '<section class="fin-card tx-group"><ul class="fin-recent">' + sorted.map(txRow).join('') + '</ul></section>';
  const groups = [];
  for (const r of sorted) { const label = txDay(r.date); if (groups.at(-1)?.label !== label) groups.push({label, rows: []}); groups.at(-1).rows.push(r); }
  return groups.map(g => {
    const net = g.rows.reduce((n, r) => n + (Number.isFinite(r.amount) ? r.amount : 0), 0);
    return '<section class="tx-day"><h3><span>' + esc(g.label) + '</span><span>' + finSigned(net) + '</span></h3><div class="fin-card tx-group"><ul class="fin-recent">' + g.rows.map(txRow).join('') + '</ul></div></section>';
  }).join('');
}
function transactionsView() {
  const all = txRows(), ym = todayUK().slice(0, 7);
  const month = all.filter(r => r.date.startsWith(ym));
  const inM = month.filter(r => r.amount > 0).reduce((n, r) => n + r.amount, 0), outM = month.filter(r => r.amount < 0).reduce((n, r) => n - r.amount, 0);
  const counts = {all: all.length, sales: all.filter(r => r.kind === 'sale').length, expenses: all.filter(r => r.kind === 'expense').length, returns: all.filter(r => r.kind === 'return').length};
  const chips = [['all', 'All'], ['sales', 'Sales'], ['expenses', 'Expenses'], ['returns', 'Returns']].filter(([k]) => k !== 'returns' || counts.returns)
    .map(([k, l]) => '<button type="button" data-view-activity="' + k + '" aria-pressed="' + (activityView === k) + '">' + l + '<span>' + counts[k] + '</span></button>').join('');
  return '<div class="fin tx">' +
    '<header class="fin-head"><h1>Transactions</h1>' + (isReadOnly() ? '' : '<button type="button" class="fin-pill" data-ledger="expense">' + uiIcon('plus', 16) + 'Expense</button><button type="button" class="fin-pill" data-ledger="sale">' + uiIcon('plus', 16) + 'Sale</button>') + '</header>' +
    '<div class="tx-month"><div><small>' + esc(finMonthName(ym, 'short')) + ' in</small><b class="pos">' + finSigned(inM) + '</b></div><div><small>' + esc(finMonthName(ym, 'short')) + ' out</small><b>' + (outM ? '−' + finMoney(outM) : '£0') + '</b></div><div><small>' + esc(finMonthName(ym, 'short')) + ' net</small><b class="' + (inM - outM < 0 ? 'neg' : '') + '">' + finSigned(inM - outM) + '</b></div></div>' +
    '<label class="tx-search">' + uiIcon('search', 16) + '<input id="txSearch" type="search" placeholder="Search transactions" aria-label="Search transactions" value="' + esc(txQuery) + '"></label>' +
    '<div class="tx-chips" role="group" aria-label="Filter transactions">' + chips + sortControl('activity', 'newest', DATE_SORTS) + '</div>' +
    '<div id="txList">' + txList() + '</div>' + removedExpensesView('sale') + '</div>';
}

function txSheet(li) {
  const buttons = [...li.querySelectorAll('.tx-acts button')];
  if (!buttons.length || typeof closeRowSheet !== 'function') return;
  closeRowSheet(true);
  const name = li.querySelector('.fin-recent-text b')?.textContent || '', sub = li.querySelector('.fin-recent-text small')?.textContent || '', amount = li.querySelector('.fin-recent-money b')?.textContent || '';
  const el = document.createElement('div');
  el.className = 'row-sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
  el.innerHTML = '<div class="row-sheet-back" data-row-sheet-close></div><div class="row-sheet-card"><span class="row-sheet-grip"></span><b>' + esc(name) + '</b><small>' + esc([sub, amount].join(' · ')) + '</small>' +
    '<div class="row-sheet-actions">' + buttons.map((b, i) => '<button type="button" data-row-act="' + i + '" class="' + (/remove/i.test(b.textContent) ? 'danger' : '') + '">' + esc(b.textContent) + '</button>').join('') +
    '<button type="button" class="cancel" data-row-sheet-close>Cancel</button></div></div>';
  el._buttons = buttons;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('open'));
  navPushLayer(el);
}
document.addEventListener('click', event => {
  const t = event.target;
  const item = t.closest('[data-tx-item]');
  if (item) { if (typeof s2ItemOpen === 'function') s2ItemOpen(item.dataset.txItem); else { const it = db.items.find(i => i.id === item.dataset.txItem); if (it) openItem(it); } return; }
  const row = t.closest('[data-tx-sheet]');
  if (row && !isReadOnly()) txSheet(row.closest('li'));
});
document.addEventListener('input', event => {
  if (event.target.id !== 'txSearch') return;
  txQuery = event.target.value;
  const list = document.getElementById('txList');
  if (list) list.innerHTML = txList();
});
activity = transactionsView;
