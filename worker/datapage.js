// /vinted-reselling-data: real reselling numbers from the founder's own Stockroom, recalculated live.
// Ratios and days only (no totals, no names, no buyers, no items). Too few sales → it says so, nothing made up.
// Sales with no cost recorded (£0) are left out: they'd read as 100% margin and flatter the numbers.
import {ADMIN_EMAIL} from './security.js';
import {loadWorkspace} from './workspace-store.js';
import {pooledStats, MIN_SELLERS} from './anonstats.js';

const MIN_SALES = 10, MIN_BRAND = 3;
const day = d => Date.parse(String(d).slice(0, 10) + 'T12:00:00Z');
const median = xs => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const brandKey = b => String(b || '').trim().replace(/\s+/g, ' ').replace(/^polo\s+/i, '').toLowerCase();

export function resaleStats(data, now = new Date()) {
  const items = new Map((data?.items || []).filter(i => !i.deletedAt).map(i => [i.id, i]));
  const sales = [];
  for (const t of data?.trades || []) {
    const item = items.get(t.itemId), amount = Number(t.amount), cost = Number(t.cost ?? item?.cost);
    if (!item || !(amount > 0) || !(cost > 0) || (t.refunds || []).length || !/^\d{4}-\d{2}-\d{2}/.test(t.soldAt || '')) continue;
    const extra = (Number(t.extraCost) || 0) + (Number(t.packaging) || 0) + (Number(t.platformFee) || 0);
    const profit = amount - cost - extra;
    const from = /^\d{4}-\d{2}-\d{2}/.test(item.listedAt || '') ? item.listedAt : item.purchasedAt;
    const days = from ? Math.round((day(t.soldAt) - day(from)) / 86400000) : null;
    sales.push({margin: profit / amount, multiple: cost > 0 ? amount / cost : null, days: days != null && days >= 0 && days < 1000 ? days : null, brand: item.brand, soldAt: t.soldAt.slice(0, 10)});
  }
  if (sales.length < MIN_SALES) return {enough: false, sales: sales.length, updatedAt: now.toISOString()};
  const days = sales.map(s => s.days).filter(d => d != null);
  const groups = new Map();
  for (const s of sales) { const k = brandKey(s.brand); if (!k) continue; if (!groups.has(k)) groups.set(k, {name: String(s.brand).trim(), xs: []}); groups.get(k).xs.push(s.margin); }
  const brands = [...groups.values()].filter(g => g.xs.length >= MIN_BRAND).map(g => ({name: g.name, sales: g.xs.length, margin: median(g.xs)})).sort((a, b) => b.margin - a.margin).slice(0, 5);
  const multiples = sales.map(s => s.multiple).filter(Boolean);
  const stock = [...items.values()].filter(i => i.status === 'In Stock' || i.status === 'Sold');
  return {
    enough: true, sales: sales.length, updatedAt: now.toISOString(),
    since: sales.map(s => s.soldAt).sort()[0],
    medianMargin: median(sales.map(s => s.margin)),
    medianMultiple: multiples.length ? median(multiples) : null,
    medianDays: days.length ? median(days) : null,
    within30: days.length ? days.filter(d => d <= 30).length / days.length : null,
    sellThrough: stock.length ? stock.filter(i => i.status === 'Sold').length / stock.length : null,
    brands
  };
}

const pct = x => Math.round(x * 100) + '%';
const titleCase = b => b.replace(/(^|[\s'’-])([a-z])/g, (m, a, c) => a + c.toUpperCase());
// Pooled numbers from every seller who shares, rounded to the ranges they're stored in.
export function renderPooled(p) {
  if (!p.enough) return '<p class="fine">Numbers pooled from every Stockroom seller appear here once ' + MIN_SELLERS + ' sellers are sharing. Each seller can switch sharing off in Settings.</p>';
  const stats = [
    ['Median margin', pct(p.medianMargin), 'of the sale price kept as profit'],
    ['Typical sale price', p.medianMultiple.toFixed(2).replace(/0$/, '') + '×', 'what the piece cost to buy'],
    p.medianDays != null && ['Median days to sell', String(p.medianDays), 'from listing to sale'],
    p.within30 != null && ['Sold within 30 days', pct(p.within30), 'of pieces, counted from listing'],
    p.sellThrough != null && ['Sell-through', pct(p.sellThrough), 'of everything bought has sold']
  ].filter(Boolean);
  return '<section class="answer"><h2>Across all Stockroom sellers</h2><p>From <b>' + p.sales + ' sales</b> by <b>' + p.sellers + ' sellers</b> who share anonymous stats. Margins are rounded to 5% steps.</p>' +
    '<div class="calc-out stats">' + stats.map(([k, v, note]) => '<div><span>' + k + '</span><b>' + v + '</b><small>' + note + '</small></div>').join('') + '</div></section>' +
    (p.brands.length ? '<h2>Best brands by margin, all sellers</h2><table class="cols"><thead><tr><th>Brand</th><th>Median margin</th><th>Sales</th></tr></thead><tbody>' +
      p.brands.map(b => '<tr><td>' + esc(titleCase(b.brand)) + '</td><td>' + pct(b.margin) + '</td><td>' + b.sales + '</td></tr>').join('') + '</tbody></table>' : '');
}

export function renderStats(s) {
  const when = new Date(s.updatedAt).toLocaleString('en-GB', {day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London'});
  if (!s.enough) return '<section class="answer"><h2>Not enough sales yet</h2><p>This page fills in once there are at least ' + MIN_SALES + ' sales to work from. Nothing here is estimated or made up.</p></section>';
  const since = new Date(s.since + 'T12:00:00Z').toLocaleDateString('en-GB', {month: 'long', year: 'numeric'});
  const stats = [
    ['Median margin', pct(s.medianMargin), 'of the sale price kept as profit, after what was paid, postage and packaging'],
    s.medianMultiple && ['Typical sale price', s.medianMultiple.toFixed(1) + '×', 'what the piece cost to buy'],
    s.medianDays != null && ['Median days to sell', String(Math.round(s.medianDays)), 'from listing to sale'],
    s.within30 != null && ['Sold within 30 days', pct(s.within30), 'of pieces, counted from listing'],
    s.sellThrough != null && ['Sell-through', pct(s.sellThrough), 'of everything bought has sold']
  ].filter(Boolean);
  return '<section class="answer"><h2>The founder’s own numbers</h2><p>From <b>' + s.sales + ' sales</b> since ' + esc(since) + '. Last recalculated ' + esc(when) + '.</p>' +
    '<div class="calc-out stats">' + stats.map(([k, v, note]) => '<div><span>' + k + '</span><b>' + v + '</b><small>' + note + '</small></div>').join('') + '</div></section>' +
    (s.brands.length ? '<h2>Best brands by margin</h2><table class="cols"><thead><tr><th>Brand</th><th>Median margin</th><th>Sales</th></tr></thead><tbody>' +
      s.brands.map(b => '<tr><td>' + esc(b.name) + '</td><td>' + pct(b.margin) + '</td><td>' + b.sales + '</td></tr>').join('') + '</tbody></table><p class="fine">Brands with at least ' + MIN_BRAND + ' sales.</p>' : '');
}

export async function liveStatsHtml(env) {
  try {
    const owner = await env.DB.prepare('SELECT id FROM accounts WHERE email = ?').bind(ADMIN_EMAIL).first();
    const stored = owner ? await loadWorkspace(env, owner.id) : null;
    const pooled = await pooledStats(env).catch(() => ({enough: false}));
    return renderPooled(pooled) + renderStats(resaleStats(stored?.data || {}));
  } catch {
    return '<section class="answer"><h2>Numbers unavailable</h2><p>The live numbers couldn’t be read just now. Try again in a few minutes.</p></section>';
  }
}
