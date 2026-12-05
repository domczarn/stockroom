'use strict';
// Finance overview: one screen that answers "how am I doing?" Profit for the period with a month-by-month chart,
// where the money went, what's on the way, what to put aside for tax, what's tied up in stock, and what needs fixing.

let finPeriod = (() => { try { return localStorage.getItem('stockroom-fin-period') || 'month'; } catch { return 'month'; } })();
let finMonth = null;   // 'YYYY-MM' picked from the chart; null means this month

const FIN_PERIODS = [['month', 'Month'], ['tax', 'Tax year'], ['all', 'All time']];
const finMonthName = (ym, style = 'long') => new Date(ym + '-15T12:00:00Z').toLocaleDateString('en-GB', {month: style, timeZone: 'UTC'});
const finShift = (ym, n) => { const [y, m] = ym.split('-').map(Number), d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const finMoney = v => (v < 0 ? '−' : '') + gbp(Math.abs(v)).replace(/([.,])00(?=\D*$)/, '').replace(/\s+$/, '');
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
  // A floor on the scale, so one small month (a £10 loss) doesn't fill the whole chart and look like a crisis.
  const top = Math.max(50, ...values.filter(v => v != null).map(Math.abs));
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
    '<span class="fin-flow-bar" aria-hidden="true"><i style="--w:' + Math.min(100, Math.round(Math.abs(value) / scale * 100)) + '"></i></span><b>' + (cls === 'in' || cls === 'total' ? finMoney(value) : value ? '−' + finMoney(value) : finMoney(0)) + '</b></div>';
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
  if (typeof isUK === 'function' && !isUK()) {
    const year = todayUK().slice(0, 4), p = reportTotals(accountingRows(db).filter(x => x.date && x.date.startsWith(year))).profit, pot = business().taxPot || 0;
    tax = ['Put aside for tax', finMoney(Math.max(0, p) * pot / 100), pot + '% of ' + year + ' profit'];
  } else if (typeof isLtd === 'function' && isLtd()) tax = ['Company tax', 'See Reports', 'Corporation tax, not Self Assessment'];
  else {
    const year = taxYearOf(todayUK()), s = taxSummary(year), other = otherIncome();
    const taxable = s.best === 'allowance-free' ? 0 : Math.min(s.actual, s.withAllowance);
    tax = other === null && taxable > 0 ? ['Put aside for tax', 'Set up', 'Add your other income in Reports']
      : ['Put aside for tax', taxable > 0 ? gbp(taxToPutAside(taxable, other || 0).total).replace(/\.00$/, '') : finMoney(0), taxable > 0 ? taxLabel(year) + ' so far' : s.best === 'allowance-free' ? 'Trading allowance covers you' : 'No profit to tax yet'];
  }
  const tile = (attrs, label, value, sub, icon) => '<button type="button" class="fin-tile" ' + attrs + '><span class="fin-tile-icon" aria-hidden="true">' + uiIcon(icon, 18) + '</span><small>' + label + '</small><b>' + value + '</b><span>' + sub + '</span></button>';
  return '<div class="fin-tiles">' +
    tile('data-tab="Activity"', 'On the way', finMoney(owed), unpaid.length ? unpaid.length + ' order' + (unpaid.length === 1 ? '' : 's') + ' not paid out' : 'Nothing waiting', 'truck') +
    tile('data-fin-tax', tax[0], tax[1], tax[2], 'receipt') +
    tile('data-tab="Stock"', 'Tied up in stock', finMoney(tied), stock.length + ' piece' + (stock.length === 1 ? '' : 's') + (priced.length ? ' · ' + finSigned(ifSold) + ' if sold' : ''), 'package') + '</div>';
}

function finAttention(all) {
  const missing = typeof costMissing === 'function' ? costMissing().length : all.filter(r => r.kind === 'Sale' && r.cost === null).length, undated = all.filter(r => !r.date || r.estimated).length;
  const items = [];
  if (missing && !isReadOnly()) items.push('<button type="button" class="fin-fix" data-cf-open><b>' + missing + ' sale' + (missing === 1 ? ' has' : 's have') + ' no cost</b><span>Profit is a guess until you add what you paid</span><i aria-hidden="true">›</i></button>');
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
    '<div class="tx-month"><div><small>' + esc(finMonthName(ym, 'short')) + ' in</small><b class="pos">' + finSigned(inM) + '</b></div><div><small>' + esc(finMonthName(ym, 'short')) + ' out</small><b>' + (outM ? '−' + finMoney(outM) : finMoney(0)) + '</b></div><div><small>' + esc(finMonthName(ym, 'short')) + ' net</small><b class="' + (inM - outM < 0 ? 'neg' : '') + '">' + finSigned(inM - outM) + '</b></div></div>' +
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

// ---------- Expenses: where the money goes, then every cost as a feed ----------
let expPeriod = (() => { try { return localStorage.getItem('stockroom-exp-period') || 'all'; } catch { return 'all'; } })();
let expQuery = '';
const EXP_SORTS = ['added', 'added-old', 'newest', 'oldest', 'high', 'low', 'name'];
const EXP_ICONS = {Packaging: 'package', Postage: 'mail', 'Platform subscription': 'tag', Promotion: 'megaphone', Equipment: 'ruler', 'Phone & internet': 'chat', Software: 'pen', Cleaning: 'image', Repairs: 'pen', Other: 'receipt'};
const EXP_LABELS = {Postage: 'Postage supplies', Promotion: 'Bumps & promotion', 'Phone & internet': 'Phone & internet share'};
const expCat = c => EXP_LABELS[c] || c || 'Other';

function expInPeriod(date) {
  if (expPeriod === 'all') return true;
  if (!date) return false;
  const today = todayUK();
  if (expPeriod === 'month') return date.slice(0, 7) === today.slice(0, 7);
  const [from, to] = taxBounds(taxYearOf(today));
  return date >= from && date <= to;
}
function expPeriodLabel() {
  const today = todayUK();
  return expPeriod === 'month' ? finMonthName(today.slice(0, 7)) : expPeriod === 'tax' ? taxLabel(taxYearOf(today)) + ' tax year' : 'all time';
}
function expBusinessRows() {
  return db.expenses.map((row, index) => ({row, index, date: row[4] || '', amount: row[1], name: row[0], order: index, cat: row[2] || 'Other'}))
    .filter(r => expInPeriod(r.date));
}
function expStockRows() {
  const orders = (db.bulkOrders || []).filter(o => o.stage !== 'Cancelled'), orderIds = new Set(orders.map(o => o.id));
  const soldIds = new Set((db.trades || []).map(t => t.itemId));
  const items = db.items.filter(i => !orderIds.has(i.bulkOrderId) && (!i.deletedAt || i.status === 'Sold' || soldIds.has(i.id)) && Number(i.cost) > 0)
    .map((i, n) => ({name: i.name, sub: [i.brand, i.status === 'In Stock' ? 'In stock' : i.status].filter(Boolean).join(' · '), date: i.purchasedAt || '', amount: Number(i.cost), item: i.id, order: n}));
  const bulk = orders.map((o, n) => ({name: o.supplier || o.reference || 'Bulk order', sub: 'Bulk order · ' + (o.stage || ''), date: String(o.orderedAt || o.createdAt || '').slice(0, 10), amount: orderTotal(o), order: 100000 + n, bulk: true}));
  return [...items, ...bulk].filter(r => expInPeriod(r.date));
}

function expFeed(rows, sortKey, rowHtml) {
  if (!['newest', 'oldest'].includes(sortKey)) return '<section class="fin-card tx-group"><ul class="fin-recent">' + rows.map(r => rowHtml(r, true)).join('') + '</ul></section>';
  const groups = [];
  for (const r of rows) { const label = txDay(r.date); if (groups.at(-1)?.label !== label) groups.push({label, rows: []}); groups.at(-1).rows.push(r); }
  return groups.map(g => '<section class="tx-day"><h3><span>' + esc(g.label) + '</span><span>−' + finMoney(g.rows.reduce((n, r) => n + (Number(r.amount) || 0), 0)) + '</span></h3><div class="fin-card tx-group"><ul class="fin-recent">' + g.rows.map(r => rowHtml(r, false)).join('') + '</ul></div></section>').join('');
}
function expBusinessRow(r, withDate) {
  const notes = r.row[5], receipt = r.row[9];
  const sub = [expCat(r.cat), withDate ? (r.date ? dateLabel(r.date).replace(/ \d{4}$/, '') : 'No date') : '', notes].filter(Boolean).join(' · ');
  return '<li><button type="button" class="tx-row" data-tx-sheet><span class="fin-ico out" aria-hidden="true">' + uiIcon(EXP_ICONS[r.cat] || 'receipt', 16) + '</span>' +
    '<span class="fin-recent-text"><b>' + esc(r.name) + '</b><small>' + esc(sub) + '</small></span><span class="fin-recent-money"><b class="out">−' + finMoney(r.amount) + '</b>' +
    (receipt ? '<small class="pos">Receipt ✓</small>' : !r.date ? '<small class="warn">Date needed</small>' : '') + '</span></button>' +
    '<span class="tx-acts" hidden><button type="button" data-ledger="expense" data-index="' + r.index + '">Edit</button><button type="button" data-expense-remove="' + r.index + '">Remove</button></span></li>';
}
function expStockRow(r, withDate) {
  const sub = [r.sub, withDate ? (r.date ? dateLabel(r.date).replace(/ \d{4}$/, '') : 'No date') : ''].filter(Boolean).join(' · ');
  const attrs = r.item ? 'data-tx-item="' + esc(r.item) + '"' : 'data-tab="Orders"';
  return '<li><button type="button" class="tx-row" ' + attrs + '><span class="fin-ico" aria-hidden="true">' + uiIcon(r.bulk ? 'truck' : 'tag', 16) + '</span>' +
    '<span class="fin-recent-text"><b>' + esc(r.name) + '</b><small>' + esc(sub) + '</small></span><span class="fin-recent-money"><b class="out">−' + finMoney(r.amount) + '</b></span></button></li>';
}

function expList() {
  const needle = expQuery.trim().toLowerCase();
  if (expenseView === 'clothing') {
    let rows = expStockRows();
    if (needle) rows = rows.filter(r => (r.name + ' ' + r.sub).toLowerCase().includes(needle));
    const key = listSortKey('clothing', 'newest', DATE_SORTS), sorted = sortList('clothing', rows, 'newest', DATE_SORTS);
    return sorted.length ? expFeed(sorted, key, expStockRow) : '<div class="fin-card tx-empty"><b>' + (needle ? 'Nothing matches “' + esc(expQuery) + '”.' : 'No stock bought in ' + esc(expPeriodLabel())) + '</b></div>';
  }
  let rows = expBusinessRows().filter(r => expenseCategory === 'All' || r.cat === expenseCategory);
  if (needle) rows = rows.filter(r => (r.name + ' ' + expCat(r.cat) + ' ' + (r.row[5] || '')).toLowerCase().includes(needle));
  const key = listSortKey('expenses', 'added', EXP_SORTS), sorted = sortList('expenses', rows, 'added', EXP_SORTS);
  if (sorted.length) return expFeed(sorted, key, expBusinessRow);
  return '<div class="fin-card tx-empty"><b>' + (needle ? 'Nothing matches “' + esc(expQuery) + '”.' : 'No business expenses in ' + esc(expPeriodLabel())) + '</b>' +
    (needle ? '' : '<span>Log mailing bags, bumps, petrol to the car boot. Every one lowers the profit you pay tax on.</span>' + (isReadOnly() ? '' : '<button type="button" class="fin-pill" data-ledger="expense">' + uiIcon('plus', 16) + 'Add expense</button>')) + '</div>';
}

function expensesViewNew() {
  if (expenseView === 'all') expenseView = 'business';
  const business = expBusinessRows(), stock = expStockRows();
  const spent = business.reduce((n, r) => n + (Number(r.amount) || 0), 0), bought = stock.reduce((n, r) => n + (Number(r.amount) || 0), 0);
  const sales = reportTotals(accountingRows(db).filter(r => expInPeriod(r.date) && (r.kind === 'Sale' || r.kind === 'Sale refund'))).revenue;
  const cats = Object.entries(business.reduce((m, r) => { m[r.cat] = m[r.cat] || {sum: 0, n: 0}; m[r.cat].sum += Number(r.amount) || 0; m[r.cat].n++; return m; }, {})).sort((a, b) => b[1].sum - a[1].sum);
  const top = Math.max(1, ...cats.map(([, v]) => v.sum));
  if (expenseCategory !== 'All' && !cats.some(([c]) => c === expenseCategory)) expenseCategory = 'All';
  const seg = [['month', 'Month'], ['tax', 'Tax year'], ['all', 'All time']].map(([k, l]) => '<button type="button" data-exp-period="' + k + '" aria-pressed="' + (expPeriod === k) + '">' + l + '</button>').join('');
  const catRows = cats.map(([c, v]) => '<button type="button" class="exp-cat' + (expenseCategory === c ? ' on' : '') + '" data-expense-category="' + esc(expenseCategory === c ? 'All' : c) + '" aria-pressed="' + (expenseCategory === c) + '">' +
    '<span class="fin-ico out" aria-hidden="true">' + uiIcon(EXP_ICONS[c] || 'receipt', 16) + '</span><span class="exp-cat-text"><b>' + esc(expCat(c)) + '</b><span class="fin-flow-bar" aria-hidden="true"><i style="--w:' + Math.max(3, Math.round(v.sum / top * 100)) + '"></i></span></span>' +
    '<span class="exp-cat-num"><b>' + finMoney(v.sum) + '</b><small>' + v.n + '×</small></span></button>').join('');
  const views = [['business', 'Business expenses', business.length], ['clothing', 'Stock bought', stock.length]].map(([k, l, n]) => '<button type="button" data-view-expense="' + k + '" aria-pressed="' + (expenseView === k) + '">' + l + '<span>' + n + '</span></button>').join('');
  const sortCtl = expenseView === 'clothing' ? sortControl('clothing', 'newest', DATE_SORTS) : sortControl('expenses', 'added', EXP_SORTS);
  return '<div class="fin tx exp">' +
    '<header class="fin-head"><h1>Expenses</h1>' + (isReadOnly() ? '' : '<button type="button" class="fin-pill" data-ledger="expense">' + uiIcon('plus', 16) + 'Expense</button>') + '</header>' +
    '<div class="fin-seg" role="group" aria-label="Period">' + seg + '</div>' +
    '<section class="fin-hero exp-hero"><div class="fin-eyebrow">Business expenses · ' + esc(expPeriodLabel()) + '</div><div class="fin-big">' + (spent ? '−' : '') + finMoney(spent) + '</div>' +
      '<div class="fin-sub">' + business.length + ' cost' + (business.length === 1 ? '' : 's') + (sales > 0 ? ' · ' + Math.round(spent / sales * 100) + 'p of every £1 you sold' : '') + '</div>' +
      '<div class="exp-stock"><span>' + uiIcon('tag', 16) + 'Stock bought</span><b>' + finMoney(bought) + '</b></div>' +
      '<div class="fin-sub exp-note">Business expenses come off your profit. Stock counts when it sells, as the cost of the piece.</div></section>' +
    (cats.length ? '<section class="fin-card"><div class="fin-card-head"><h2 class="fin-eyebrow">Where it goes</h2>' + (expenseCategory !== 'All' ? '<button type="button" class="fin-link" data-expense-category="All">Show all</button>' : '') + '</div><div class="exp-cats">' + catRows + '</div></section>' : '') +
    '<div class="tx-chips exp-views" role="group" aria-label="Show">' + views + (expenseCategory !== 'All' && expenseView === 'business' ? '<button type="button" data-expense-category="All" aria-pressed="true">' + esc(expCat(expenseCategory)) + ' ✕</button>' : '') + sortCtl + '</div>' +
    '<label class="tx-search">' + uiIcon('search', 16) + '<input id="expSearch" type="search" placeholder="Search ' + (expenseView === 'clothing' ? 'stock bought' : 'expenses') + '" aria-label="Search" value="' + esc(expQuery) + '"></label>' +
    '<div id="expList">' + expList() + '</div>' + (expenseView === 'business' ? removedExpensesView() : '') + '</div>';
}
document.addEventListener('click', event => {
  const p = event.target.closest('[data-exp-period]');
  if (p) { expPeriod = p.dataset.expPeriod; try { localStorage.setItem('stockroom-exp-period', expPeriod); } catch {} render(); }
});
document.addEventListener('input', event => {
  if (event.target.id !== 'expSearch') return;
  expQuery = event.target.value;
  const list = document.getElementById('expList');
  if (list) list.innerHTML = expList();
});
expensesView = expensesViewNew;

// ---------- Reports: the numbers for a period, then the paperwork (tax, HMRC, exports, ledger) ----------
function repPeriodLabel(ym) { return ym ? finMonthName(ym, 'short') + ' ' + ym.slice(2, 4) : 'All time'; }
function repLedgerRow(r) {
  const gain = r.cost === null ? null : r.revenue - r.cost - r.expense;
  const money = r.revenue ? r.revenue : -(r.expense || r.cost || 0);
  const icon = {Sale: 'tag', 'Sale refund': 'mail', Expense: 'receipt', 'Purchase refund': 'package'}[r.kind] || 'receipt';
  return '<li><div class="tx-row rep-row"><span class="fin-ico ' + (money >= 0 ? 'in' : 'out') + '" aria-hidden="true">' + uiIcon(icon, 16) + '</span>' +
    '<span class="fin-recent-text"><b>' + esc(r.name) + '</b><small>' + esc(r.kind + ' · ' + (r.date ? dateLabel(r.date) + (r.estimated ? ' (estimated)' : '') : 'No date')) + '</small></span>' +
    '<span class="fin-recent-money"><b class="' + (money < 0 ? 'out' : '') + '">' + finSigned(money) + '</b>' +
    (r.kind === 'Sale' ? (gain === null ? '<small class="warn">Cost needed</small>' : '<small class="' + (gain < 0 ? 'neg' : 'pos') + '">' + finSigned(gain) + ' profit</small>') : '') + '</span></div></li>';
}
function reportsViewNew() {
  const all = accountingRows(db);
  const months = [...new Set(all.map(r => r.date.slice(0, 7)).filter(Boolean))].sort().reverse();
  if (reportMonth && !months.includes(reportMonth)) reportMonth = '';
  const rows = all.filter(r => !reportMonth || r.date.startsWith(reportMonth));
  const t = reportTotals(rows);
  const pending = pounds((db.trades || []).reduce((n, tr) => n + cents(payoutEstimate(tr)), 0));
  const chips = ['', ...months].map(m => '<button type="button" data-report-month="' + m + '" aria-pressed="' + (reportMonth === m) + '">' + repPeriodLabel(m) + '</button>').join('');
  const sorted = sortList('reports', rows.map((r, order) => ({...r, amount: r.revenue || r.expense || r.cost, order})), 'newest', DATE_SORTS);
  const undated = all.filter(r => !r.date).length;
  const tile = (label, value, sub, cls = '') => '<div class="rep-tile ' + cls + '"><small>' + label + '</small><b>' + value + '</b>' + (sub ? '<span>' + sub + '</span>' : '') + '</div>';
  const doc = (attrs, icon, label, sub, btn) => '<div class="rep-doc">' + '<span class="fin-tile-icon" aria-hidden="true">' + uiIcon(icon, 18) + '</span><span class="fin-recent-text"><b>' + label + '</b><small>' + sub + '</small></span><button type="button" class="fin-pill" ' + attrs + '>' + btn + '</button></div>';
  return '<div class="fin rep">' +
    '<header class="fin-head"><h1>Reports</h1></header>' +
    '<div class="tx-chips rep-months" role="group" aria-label="Period">' + chips + '</div>' +
    '<section class="rep-tiles">' +
      tile('Profit · ' + esc(reportMonth ? finMonthName(reportMonth) + ' ' + reportMonth.slice(0, 4) : 'all time'), finMoney(t.profit), t.missing ? '<em class="warn">' + t.missing + ' sale cost' + (t.missing === 1 ? '' : 's') + ' missing · provisional</em>' : 'After costs, expenses and returns', 'big' + (t.profit < 0 ? ' neg' : '')) +
      tile('Sales', finMoney(t.revenue), 'After refunds to buyers') +
      tile('Expenses', finMoney(t.expense), 'Incl. postage, fees, returns') +
      tile('Awaiting payout', finMoney(pending), 'All recorded orders') +
    '</section>' +
    (rows.length ? finFlow(t, rows) : '') +
    (typeof sellersReport === 'function' ? sellersReport(reportMonth) : '') +
    '<section class="fin-card"><h2 class="fin-eyebrow">Download</h2>' +
      doc('data-trade="csv"', 'receipt', 'Spreadsheet (CSV)', 'Every line for ' + esc(repPeriodLabel(reportMonth).toLowerCase() === 'all time' ? 'all time' : finMonthName(reportMonth) + ' ' + reportMonth.slice(0, 4)) + ', for your accountant or Excel', 'Export') +
      doc('data-trade="print"', 'pen', 'Report (PDF)', 'Summary, totals by type and the full ledger. Print or save as PDF', 'Print') +
    '</section>' +
    (typeof taxCard === 'function' ? taxCard() : '') +
    (typeof reportingCard === 'function' ? reportingCard() : '') +
    '<details class="report-ledger fin-card"' + (reportLedgerOpen ? ' open' : '') + '><summary><span class="fin-eyebrow">All transactions</span><span class="view-count">' + rows.length + '</span></summary>' +
      '<div class="rep-ledger-tools">' + sortControl('reports', 'newest', DATE_SORTS) + (undated && !reportMonth ? '<small>' + undated + ' undated line' + (undated === 1 ? '' : 's') + ' included in All time</small>' : '') + '</div>' +
      (sorted.length ? '<ul class="fin-recent">' + sorted.map(repLedgerRow).join('') + '</ul>' : '<p class="fin-sub">No entries in this period.</p>') +
    '</details></div>';
}
document.addEventListener('click', event => {
  const m = event.target.closest('[data-report-month]');
  if (m) { reportMonth = m.dataset.reportMonth; render(); }
});
reportsView = reportsViewNew;
