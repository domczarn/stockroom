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
