// Community wins: post a win, give Pips, comment. Sale and milestone wins are checked against the poster's own
// Stockroom, so a "Verified sale" badge means the sale really is recorded there. Only what the poster chooses to
// show leaves their workspace (the item name, and the price or profit if they pick it).
import {HttpError, readBody} from './security.js';
import {loadWorkspace} from './workspace-store.js';
import {notifyAccount, notifyOwner} from './push.js';

const KINDS = ['sale', 'milestone', 'text'];
const SHOW = ['price', 'profit', 'none'];
const CURS = ['£', '€', 'zł', 'Kč', 'Ft', 'lei', 'kr'];
const POSTS_PER_DAY = 5, COMMENTS_PER_DAY = 40, HIDE_AFTER_REPORTS = 3, PAGE = 20;
const idOk = id => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');

const ready = new WeakSet();
export async function ensureWinTables(env) {
  if (ready.has(env.DB)) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS win_posts (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
      headline TEXT NOT NULL DEFAULT '', amount INTEGER, cur TEXT NOT NULL DEFAULT '£', platform TEXT NOT NULL DEFAULT '', verified INTEGER NOT NULL DEFAULT 0,
      trade_id TEXT NOT NULL DEFAULT '', pips INTEGER NOT NULL DEFAULT 0, comments INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS win_posts_created ON win_posts(created_at)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS win_posts_user ON win_posts(user_id, created_at)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS win_pips (post_id TEXT NOT NULL, user_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (post_id, user_id))'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS win_comments (id TEXT PRIMARY KEY, post_id TEXT NOT NULL, user_id TEXT NOT NULL, body TEXT NOT NULL,
      hidden INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS win_comments_post ON win_comments(post_id, created_at)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS win_reports (post_id TEXT NOT NULL, comment_id TEXT NOT NULL DEFAULT '', user_id TEXT NOT NULL, created_at TEXT NOT NULL,
      PRIMARY KEY (post_id, comment_id, user_id))`)
  ]);
  ready.add(env.DB);
}

// Plain text only: no links (stops spam and scams), no control characters, sensible length.
export function cleanText(value, max) {
  const s = String(value ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f​-‏‪-‮]/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (s.length > max) throw new HttpError(400, 'Keep it under ' + max + ' characters.');
  if (/(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|co\.uk|net|org|io|ly|link|shop|store|me)\b)/i.test(s)) throw new HttpError(400, 'Links aren’t allowed in Community posts.');
  return s;
}
const money = (n, cur) => cur + (Math.round(n * 100) % 100 ? (Math.round(n * 100) / 100).toFixed(2) : String(Math.round(n)));

// What a win says, worked out from the poster's own workspace so nobody can make up a verified sale.
export function buildWin(data, body) {
  const kind = KINDS.includes(body?.kind) ? body.kind : null;
  if (!kind) throw new HttpError(400, 'Pick what kind of win it is.');
  const cur = CURS.includes(body?.cur) ? body.cur : '£';
  const caption = cleanText(body?.body, 280);
  if (kind === 'text') {
    if (!caption) throw new HttpError(400, 'Write something about your win.');
    return {kind, body: caption, headline: '', amount: null, cur, platform: '', verified: 0, trade_id: ''};
  }
  if (kind === 'milestone') {
    const sales = (data?.trades || []).length;
    const steps = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000];
    const hit = steps.filter(n => n <= sales).at(-1);
    if (!hit) throw new HttpError(400, 'Record your first sale to post a milestone.');
    return {kind, body: caption, headline: hit === 1 ? 'Made my first sale' : 'Hit ' + hit.toLocaleString('en-GB') + ' sales', amount: null, cur, platform: '', verified: 1, trade_id: ''};
  }
  const trade = (data?.trades || []).find(t => t.id === body?.tradeId);
  if (!trade) throw new HttpError(400, 'Pick a sale from your Stockroom.');
  if ((trade.refunds || []).some(r => r.restock)) throw new HttpError(400, 'That sale was returned.');
  const item = (data.items || []).find(i => i.id === trade.itemId);
  const name = String(trade.name || item?.name || 'A piece').replace(/\s+/g, ' ').trim().slice(0, 60);
  const show = SHOW.includes(body?.show) ? body.show : 'price';
  const amount = Number(trade.amount) || 0;
  const refunded = (trade.refunds || []).reduce((n, r) => n + (Number(r.amount) || 0), 0);
  const profit = amount - refunded - (Number(trade.cost) || Number(item?.cost) || 0) - (Number(trade.extraCost) || 0) - (Number(trade.packaging) || 0) - (Number(trade.platformFee) || 0);
  const platform = ['Vinted', 'Depop', 'eBay', 'Vestiaire'].includes(trade.platform) ? trade.platform : (item?.platform && ['Vinted', 'Depop', 'eBay', 'Vestiaire'].includes(item.platform) ? item.platform : 'Vinted');
  const headline = show === 'price' ? 'Sold ' + name + ' for ' + money(amount - refunded, cur)
    : show === 'profit' && profit > 0 ? money(profit, cur) + ' profit on ' + name
    : 'Sold ' + name;
  const shown = show === 'price' ? amount - refunded : show === 'profit' && profit > 0 ? profit : null;
  return {kind, body: caption, headline: cleanText(headline, 120), amount: shown === null ? null : Math.round(shown * 100), cur, platform, verified: 1, trade_id: trade.id};
}

async function profileOf(env, user) {
  const p = await env.DB.prepare('SELECT username, avatar_seed FROM profiles WHERE user_id=?').bind(user.id).first();
  if (!p?.username) throw new HttpError(400, 'Choose a username first: Settings → Profile & privacy.');
  return p;
}
const postDTO = (r, me, admin) => ({
  id: r.id, kind: r.kind, body: r.body, headline: r.headline, amount: r.amount === null ? null : r.amount / 100, cur: r.cur, platform: r.platform,
  verified: Boolean(r.verified), pips: r.pips, comments: r.comments, createdAt: r.created_at, username: r.username, avatarSeed: r.avatar_seed,
  mine: r.user_id === me, pipped: Boolean(r.pipped), ...((admin || r.user_id === me) && r.hidden ? {hidden: true} : {})
});
// Posts from people you've blocked (or who blocked you) don't show.
const NOT_BLOCKED = `NOT EXISTS (SELECT 1 FROM connections c WHERE c.state='blocked' AND ((c.sender=?1 AND c.recipient=w.user_id) OR (c.recipient=?1 AND c.sender=w.user_id)))`;

export async function winsRoute(request, url, env, user, context) {
  if (!url.pathname.startsWith('/api/wins')) return null;
  await ensureWinTables(env);
  const parts = url.pathname.split('/').filter(Boolean).slice(2); // after api/wins
  const method = request.method, now = new Date().toISOString(), admin = Boolean(user.admin);

  // GET /api/wins?before=ISO&mine=1
  if (!parts.length && method === 'GET') {
    const before = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(url.searchParams.get('before') || '') ? url.searchParams.get('before') : '9999';
    const mine = url.searchParams.get('mine') === '1';
    const {results = []} = await env.DB.prepare(`SELECT w.*, p.username, p.avatar_seed, EXISTS(SELECT 1 FROM win_pips x WHERE x.post_id=w.id AND x.user_id=?1) AS pipped
      FROM win_posts w JOIN profiles p ON p.user_id=w.user_id
      WHERE w.created_at < ?2 AND p.username IS NOT NULL AND (w.hidden=0 OR w.user_id=?1 OR ?3=1) AND ${NOT_BLOCKED} ${mine ? 'AND w.user_id=?1' : ''}
      ORDER BY w.created_at DESC LIMIT ${PAGE}`).bind(user.id, before, admin ? 1 : 0).all();
    return {posts: results.map(r => postDTO(r, user.id, admin)), more: results.length === PAGE};
  }

  // POST /api/wins
  if (!parts.length && method === 'POST') {
    await profileOf(env, user);
    const body = await readBody(request, 4000);
    const day = new Date(Date.now() - 864e5).toISOString();
    const count = await env.DB.prepare('SELECT count(*) AS n FROM win_posts WHERE user_id=? AND created_at>?').bind(user.id, day).first();
    if ((count?.n || 0) >= POSTS_PER_DAY) throw new HttpError(429, 'That’s ' + POSTS_PER_DAY + ' wins today. Post more tomorrow.');
    const stored = body?.kind === 'text' ? null : await loadWorkspace(env, user.id);
    const win = buildWin(stored?.data, body);
    if (win.trade_id && await env.DB.prepare('SELECT 1 FROM win_posts WHERE user_id=? AND trade_id=?').bind(user.id, win.trade_id).first())
      throw new HttpError(409, 'You’ve already posted that sale.');
    const id = newId();
    await env.DB.prepare(`INSERT INTO win_posts (id,user_id,kind,body,headline,amount,cur,platform,verified,trade_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(id, user.id, win.kind, win.body, win.headline, win.amount, win.cur, win.platform, win.verified, win.trade_id, now).run();
    const row = await env.DB.prepare('SELECT w.*, p.username, p.avatar_seed, 0 AS pipped FROM win_posts w JOIN profiles p ON p.user_id=w.user_id WHERE w.id=?').bind(id).first();
    return {post: postDTO(row, user.id, admin)};
  }

  const postId = parts[0];
  if (!idOk(postId)) throw new HttpError(404, 'Not found.');
  const post = await env.DB.prepare(`SELECT w.* FROM win_posts w WHERE w.id=?2 AND (w.hidden=0 OR w.user_id=?1 OR ?3=1) AND ${NOT_BLOCKED}`).bind(user.id, postId, admin ? 1 : 0).first();
  if (!post) throw new HttpError(404, 'That post has gone.');

  // DELETE /api/wins/:id (yours, or any if admin)
  if (parts.length === 1 && method === 'DELETE') {
    if (post.user_id !== user.id && !admin) throw new HttpError(403, 'You can only delete your own posts.');
    await env.DB.batch([
      env.DB.prepare('DELETE FROM win_pips WHERE post_id=?').bind(postId),
      env.DB.prepare('DELETE FROM win_comments WHERE post_id=?').bind(postId),
      env.DB.prepare('DELETE FROM win_reports WHERE post_id=?').bind(postId),
      env.DB.prepare('DELETE FROM win_posts WHERE id=?').bind(postId)
    ]);
    return {ok: true};
  }

  // POST /api/wins/:id/pip  {on: true|false}
  if (parts[1] === 'pip' && method === 'POST') {
    await profileOf(env, user);
    const body = await readBody(request, 200);
    const on = body?.on !== false;
    const res = on
      ? await env.DB.prepare('INSERT OR IGNORE INTO win_pips (post_id,user_id,created_at) VALUES (?,?,?)').bind(postId, user.id, now).run()
      : await env.DB.prepare('DELETE FROM win_pips WHERE post_id=? AND user_id=?').bind(postId, user.id).run();
    const row = await env.DB.prepare('UPDATE win_posts SET pips=(SELECT count(*) FROM win_pips WHERE post_id=?1) WHERE id=?1 RETURNING pips').bind(postId).first();
    if (on && res.meta?.changes && post.user_id !== user.id) {
      const me = await env.DB.prepare('SELECT username FROM profiles WHERE user_id=?').bind(user.id).first();
      notifyAccount(context, env, post.user_id, 'win', null, '@' + me.username + ' gave your win a Pip', {title: 'Community'});
    }
    return {pips: row?.pips || 0, pipped: on};
  }

  // GET/POST /api/wins/:id/comments, DELETE /api/wins/:id/comments/:cid
  if (parts[1] === 'comments') {
    if (parts.length === 2 && method === 'GET') {
      const {results = []} = await env.DB.prepare(`SELECT c.id, c.body, c.created_at, c.user_id, c.hidden, p.username, p.avatar_seed FROM win_comments c JOIN profiles p ON p.user_id=c.user_id
        WHERE c.post_id=?2 AND (c.hidden=0 OR c.user_id=?1 OR ?3=1)
        AND NOT EXISTS (SELECT 1 FROM connections x WHERE x.state='blocked' AND ((x.sender=?1 AND x.recipient=c.user_id) OR (x.recipient=?1 AND x.sender=c.user_id)))
        ORDER BY c.created_at ASC LIMIT 200`).bind(user.id, postId, admin ? 1 : 0).all();
      return {comments: results.map(c => ({id: c.id, body: c.body, createdAt: c.created_at, username: c.username, avatarSeed: c.avatar_seed, mine: c.user_id === user.id, canDelete: c.user_id === user.id || post.user_id === user.id || admin, ...(admin && c.hidden ? {hidden: true} : {})}))};
    }
    if (parts.length === 2 && method === 'POST') {
      const me = await profileOf(env, user);
      const body = await readBody(request, 2000);
      const text = cleanText(body?.body, 300);
      if (!text) throw new HttpError(400, 'Write a comment first.');
      const day = new Date(Date.now() - 864e5).toISOString();
      const count = await env.DB.prepare('SELECT count(*) AS n FROM win_comments WHERE user_id=? AND created_at>?').bind(user.id, day).first();
      if ((count?.n || 0) >= COMMENTS_PER_DAY) throw new HttpError(429, 'That’s a lot of comments today. Try again tomorrow.');
      const id = newId();
      await env.DB.batch([
        env.DB.prepare('INSERT INTO win_comments (id,post_id,user_id,body,created_at) VALUES (?,?,?,?,?)').bind(id, postId, user.id, text, now),
        env.DB.prepare('UPDATE win_posts SET comments=(SELECT count(*) FROM win_comments WHERE post_id=?1 AND hidden=0) WHERE id=?1').bind(postId)
      ]);
      if (post.user_id !== user.id) notifyAccount(context, env, post.user_id, 'win', null, '@' + me.username + ': ' + text.slice(0, 120), {title: 'New comment on your win'});
      return {comment: {id, body: text, createdAt: now, username: me.username, avatarSeed: me.avatar_seed, mine: true, canDelete: true}};
    }
    if (parts.length === 3 && method === 'DELETE') {
      const c = await env.DB.prepare('SELECT user_id FROM win_comments WHERE id=? AND post_id=?').bind(parts[2], postId).first();
      if (!c) throw new HttpError(404, 'That comment has gone.');
      if (c.user_id !== user.id && post.user_id !== user.id && !admin) throw new HttpError(403, 'You can’t delete that comment.');
      await env.DB.batch([
        env.DB.prepare('DELETE FROM win_comments WHERE id=?').bind(parts[2]),
        env.DB.prepare('UPDATE win_posts SET comments=(SELECT count(*) FROM win_comments WHERE post_id=?1 AND hidden=0) WHERE id=?1').bind(postId)
      ]);
      return {ok: true};
    }
  }

  // POST /api/wins/:id/report  {commentId?}: hidden for everyone after 3 reports; Dom is told straight away.
  if (parts[1] === 'report' && method === 'POST') {
    const body = await readBody(request, 300);
    const commentId = idOk(body?.commentId) ? body.commentId : '';
    await env.DB.prepare('INSERT OR IGNORE INTO win_reports (post_id,comment_id,user_id,created_at) VALUES (?,?,?,?)').bind(postId, commentId, user.id, now).run();
    const n = await env.DB.prepare('SELECT count(*) AS n FROM win_reports WHERE post_id=? AND comment_id=?').bind(postId, commentId).first();
    if ((n?.n || 0) >= HIDE_AFTER_REPORTS) {
      if (commentId) await env.DB.batch([
        env.DB.prepare('UPDATE win_comments SET hidden=1 WHERE id=? AND post_id=?').bind(commentId, postId),
        env.DB.prepare('UPDATE win_posts SET comments=(SELECT count(*) FROM win_comments WHERE post_id=?1 AND hidden=0) WHERE id=?1').bind(postId)
      ]);
      else await env.DB.prepare('UPDATE win_posts SET hidden=1 WHERE id=?').bind(postId).run();
    }
    notifyOwner(context, env, 'report');
    return {ok: true};
  }
  throw new HttpError(405, 'Method not allowed.');
}
