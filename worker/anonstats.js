// Anonymous reselling stats across all sellers who share (on by default, off in Settings → Data & backups).
// Each workspace becomes a small summary of counts in ranges: margins in 5% steps, days to sell, sale-to-cost in
// quarter steps, and brand names with their margin ranges. No items, prices, names, buyers or dates leave it.
// The public page only shows pooled numbers once enough sellers are sharing.
import {HttpError} from './security.js';

export const MIN_SELLERS = 10, MIN_POOLED_SALES = 100, BRAND_SELLERS = 3, BRAND_SALES = 20;
const ready = new WeakSet();
async function ensure(env) {
  if (ready.has(env.DB)) return;
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS stat_prefs (owner_id TEXT PRIMARY KEY, share INTEGER NOT NULL, updated_at TEXT NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS stat_summaries (owner_id TEXT PRIMARY KEY, summary TEXT NOT NULL, updated_at TEXT NOT NULL)')
  ]);
  ready.add(env.DB);
}
const day = d => Date.parse(String(d).slice(0, 10) + 'T12:00:00Z');
const brandKey = b => String(b || '').trim().replace(/\s+/g, ' ').replace(/^polo\s+/i, '').toLowerCase().slice(0, 40);
const bump = (o, k) => { o[k] = (o[k] || 0) + 1; };

// One seller's summary. Same rules as the founder's page: no refunds, no £0 costs.
export function summarise(data) {
  const items = new Map((data?.items || []).filter(i => !i.deletedAt).map(i => [i.id, i]));
  const s = {v: 1, sales: 0, margin: {}, multiple: {}, days: {}, brands: {}, sold: 0, stock: 0};
  for (const t of data?.trades || []) {
    const item = items.get(t.itemId), amount = Number(t.amount), cost = Number(t.cost ?? item?.cost);
    if (!item || !(amount > 0) || !(cost > 0) || (t.refunds || []).length || !/^\d{4}-\d{2}-\d{2}/.test(t.soldAt || '')) continue;
    const extra = (Number(t.extraCost) || 0) + (Number(t.packaging) || 0) + (Number(t.platformFee) || 0);
    const m = Math.max(-20, Math.min(19, Math.floor((amount - cost - extra) / amount * 20)));   // 5% steps, -100%..100%
    s.sales++; bump(s.margin, m);
    bump(s.multiple, Math.min(40, Math.floor(amount / cost * 4)));                            // quarter steps up to 10×
    const from = /^\d{4}-\d{2}-\d{2}/.test(item.listedAt || '') ? item.listedAt : item.purchasedAt;
    const d = from ? Math.round((day(t.soldAt) - day(from)) / 86400000) : NaN;
    if (d >= 0 && d < 1000) bump(s.days, Math.min(365, d));
    const b = brandKey(item.brand);
    if (b) { s.brands[b] ||= {}; bump(s.brands[b], m); }
  }
  for (const i of items.values()) if (i.status === 'Sold' || i.status === 'In Stock') { s.stock++; if (i.status === 'Sold') s.sold++; }
  // Only the 30 most-sold brands, so a summary stays small.
  const top = Object.entries(s.brands).sort((a, b) => Object.values(b[1]).reduce((x, y) => x + y, 0) - Object.values(a[1]).reduce((x, y) => x + y, 0)).slice(0, 30);
  s.brands = Object.fromEntries(top);
  return s;
}

export async function sharing(env, ownerId) {
  await ensure(env);
  const row = await env.DB.prepare('SELECT share FROM stat_prefs WHERE owner_id = ?').bind(ownerId).first();
  return row ? !!row.share : true;
}
// After each save: refresh this seller's summary, or make sure there isn't one if they switched sharing off.
export async function refreshSummary(env, ownerId, data) {
  try {
    if (!(await sharing(env, ownerId))) { await env.DB.prepare('DELETE FROM stat_summaries WHERE owner_id = ?').bind(ownerId).run(); return; }
    const s = summarise(data);
    if (!s.sales) { await env.DB.prepare('DELETE FROM stat_summaries WHERE owner_id = ?').bind(ownerId).run(); return; }
    await env.DB.prepare('INSERT INTO stat_summaries (owner_id, summary, updated_at) VALUES (?, ?, ?) ON CONFLICT(owner_id) DO UPDATE SET summary = excluded.summary, updated_at = excluded.updated_at')
      .bind(ownerId, JSON.stringify(s), new Date().toISOString()).run();
  } catch (error) { console.warn('Stats summary skipped', String(error?.message || error).slice(0, 120)); }
}

// GET/POST /api/stats-share {share}: the seller's own switch. Off deletes their summary straight away.
export async function statsShareRoute(request, env, user) {
  await ensure(env);
  if (request.method === 'GET') return {share: await sharing(env, user.id)};
  if (request.method !== 'POST') throw new HttpError(405, 'Method not allowed');
  const body = await request.json().catch(() => ({}));
  if (typeof body.share !== 'boolean') throw new HttpError(400, 'Choose on or off.');
  await env.DB.batch([
    env.DB.prepare('INSERT INTO stat_prefs (owner_id, share, updated_at) VALUES (?, ?, ?) ON CONFLICT(owner_id) DO UPDATE SET share = excluded.share, updated_at = excluded.updated_at').bind(user.id, body.share ? 1 : 0, new Date().toISOString()),
    ...(body.share ? [] : [env.DB.prepare('DELETE FROM stat_summaries WHERE owner_id = ?').bind(user.id)])
  ]);
  return {share: body.share};
}

// Pooled numbers across sharing sellers, or null until there are enough of them.
const histMedian = h => { const keys = Object.keys(h).map(Number).sort((a, b) => a - b), n = keys.reduce((t, k) => t + h[k], 0); let seen = 0; for (const k of keys) { seen += h[k]; if (seen * 2 >= n) return k; } return null; };
const merge = (into, h) => { for (const [k, v] of Object.entries(h)) into[k] = (into[k] || 0) + v; };
export function pool(summaries) {
  const live = summaries.filter(s => s?.v === 1 && s.sales > 0);
  const sales = live.reduce((n, s) => n + s.sales, 0);
  if (live.length < MIN_SELLERS || sales < MIN_POOLED_SALES) return {enough: false, sellers: live.length};
  const margin = {}, multiple = {}, days = {}, brands = new Map();
  let sold = 0, stock = 0;
  for (const s of live) {
    merge(margin, s.margin); merge(multiple, s.multiple); merge(days, s.days); sold += s.sold; stock += s.stock;
    for (const [b, h] of Object.entries(s.brands || {})) { if (!brands.has(b)) brands.set(b, {sellers: 0, h: {}}); const g = brands.get(b); g.sellers++; merge(g.h, h); }
  }
  const dayCount = Object.values(days).reduce((a, b) => a + b, 0);
  const brandRows = [...brands.entries()].map(([b, g]) => ({brand: b, sellers: g.sellers, sales: Object.values(g.h).reduce((x, y) => x + y, 0), margin: (histMedian(g.h) + 0.5) / 20}))
    .filter(r => r.sellers >= BRAND_SELLERS && r.sales >= BRAND_SALES).sort((a, b) => b.margin - a.margin).slice(0, 8);
  return {
    enough: true, sellers: live.length, sales,
    medianMargin: (histMedian(margin) + 0.5) / 20,
    medianMultiple: (histMedian(multiple) + 0.5) / 4,
    medianDays: dayCount ? histMedian(days) : null,
    within30: dayCount ? Object.entries(days).filter(([k]) => Number(k) <= 30).reduce((n, [, v]) => n + v, 0) / dayCount : null,
    sellThrough: stock ? sold / stock : null,
    brands: brandRows
  };
}
export async function pooledStats(env) {
  await ensure(env);
  const since = new Date(Date.now() - 365 * 864e5).toISOString();
  const rows = (await env.DB.prepare('SELECT summary FROM stat_summaries WHERE updated_at >= ?').bind(since).all()).results || [];
  return pool(rows.map(r => { try { return JSON.parse(r.summary); } catch { return null; } }));
}
