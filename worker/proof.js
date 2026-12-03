// The founder's real numbers for the landing page: counts only, read live from Dom's own Stockroom.
// No money, names, buyers or items leave the workspace. Nothing here is made up: if the read fails, the
// page shows nothing rather than a placeholder.
import {ADMIN_EMAIL} from './security.js';
import {loadWorkspace} from './workspace-store.js';

export function proofStats(data, now = new Date()) {
  const items = (data?.items || []).filter(i => !i.deletedAt);
  const trades = data?.trades || [];
  const dates = items.map(i => i.purchasedAt).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d || '')).sort();
  const month = now.toISOString().slice(0, 7);
  return {
    pieces: items.length,
    sales: trades.length,
    fromEmail: trades.filter(t => t.emailId).length,
    salesThisMonth: trades.filter(t => String(t.soldAt || '').startsWith(month)).length,
    since: dates[0] ? dates[0].slice(0, 7) : null,
    updatedAt: now.toISOString()
  };
}

export async function proofRoute(env) {
  const headers = {'content-type': 'application/json', 'cache-control': 'public, max-age=900', 'x-content-type-options': 'nosniff'};
  try {
    const owner = await env.DB.prepare('SELECT id FROM accounts WHERE email = ?').bind(ADMIN_EMAIL).first();
    const stored = owner ? await loadWorkspace(env, owner.id) : null;
    if (!stored) return new Response(JSON.stringify({available: false}), {headers});
    return new Response(JSON.stringify({available: true, ...proofStats(stored.data)}), {headers});
  } catch {
    return new Response(JSON.stringify({available: false}), {headers});
  }
}
