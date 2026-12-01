// Parcel reminders: a morning push when something must be posted today or tomorrow (or is late),
// and an evening one if it's still not posted on its last day. Once per day each, in the seller's time zone.
import {loadWorkspace} from './workspace-store.js';
import {pushAccount, pushPrefs} from './push.js';

const DAY = 864e5;
const UK_BANK_HOLIDAYS = new Set(['2026-01-01', '2026-04-03', '2026-04-06', '2026-05-04', '2026-05-25', '2026-08-31', '2026-12-25', '2026-12-28',
  '2027-01-01', '2027-03-26', '2027-03-29', '2027-05-03', '2027-05-31', '2027-08-30', '2027-12-27', '2027-12-28',
  '2028-01-03', '2028-04-14', '2028-04-17', '2028-05-01', '2028-05-29', '2028-08-28', '2028-12-25', '2028-12-26']);
const iso = d => d.toISOString().slice(0, 10);

export function localClock(now, tz) {
  let zone = 'Europe/London';
  try { new Intl.DateTimeFormat('en-GB', {timeZone: tz}); zone = tz || zone; } catch {}
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', hourCycle: 'h23'})
    .formatToParts(now).map(p => [p.type, p.value]));
  return {date: parts.year + '-' + parts.month + '-' + parts.day, hour: Number(parts.hour)};
}

// Vinted gives 5 working days from the sale. Weekends never count; UK bank holidays only for UK sellers.
export function postDeadline(soldAt, uk = true, days = 5) {
  const d = new Date(String(soldAt).slice(0, 10) + 'T12:00:00Z');
  if (!Number.isFinite(d.getTime())) return null;
  const work = x => x.getUTCDay() % 6 !== 0 && !(uk && UK_BANK_HOLIDAYS.has(iso(x)));
  for (let left = days; left > 0;) { d.setTime(d.getTime() + DAY); if (work(d)) left--; }
  return iso(d);
}

// Orders sold but not posted, with their deadline relative to today.
export function parcelsDue(data, today) {
  const uk = (data.business?.country || 'GB') === 'GB';
  const items = new Map((data.items || []).filter(i => !i.deletedAt).map(i => [i.id, i]));
  const last = new Map();
  for (const t of data.trades || []) last.set(t.itemId, t);
  const out = [];
  for (const [id, t] of last) {
    const item = items.get(id);
    if (!item || item.status !== 'Sold' || t.postedAt || t.completedAt || t.paidAt || (t.refunds || []).some(r => r.restock)) continue;
    const by = postDeadline(t.soldAt, uk);
    if (!by) continue;
    const tomorrow = iso(new Date(Date.parse(today + 'T12:00:00Z') + DAY));
    out.push({name: String(item.name || 'An order').slice(0, 60), by, late: by < today, today: by === today, tomorrow: by === tomorrow, qr: Boolean(item.shipQr)});
  }
  return out.sort((a, b) => a.by.localeCompare(b.by));
}

const list = names => names.length <= 2 ? names.join(' and ') : names.slice(0, 2).join(', ') + ' and ' + (names.length - 2) + ' more';
export function reminderCopy(due, when) {
  const late = due.filter(p => p.late), today = due.filter(p => p.today), tomorrow = due.filter(p => p.tomorrow);
  if (when === 'evening') {
    const urgent = [...late, ...today];
    if (!urgent.length) return null;
    return {title: 'Still to post today', body: list(urgent.map(p => p.name)) + (urgent.length === 1 ? ' hasn’t' : ' haven’t') + ' been marked posted. Drop-off points close soon.'};
  }
  const now = [...late, ...today];
  if (!now.length && !tomorrow.length) return null;
  const qr = due.filter(p => p.qr && (p.late || p.today || p.tomorrow)).length;
  const head = late.length ? (late.length === 1 ? '1 parcel is late' : late.length + ' parcels are late') : now.length ? (now.length === 1 ? '1 parcel to post today' : now.length + ' parcels to post today') : 'Last day tomorrow';
  const names = list((now.length ? now : tomorrow).map(p => p.name));
  const tail = now.length && tomorrow.length ? ' Plus ' + tomorrow.length + ' due tomorrow.' : '';
  return {title: head, body: (names + '.' + tail + (qr ? ' QR codes are ready in Stockroom.' : '')).slice(0, 178), badge: now.length + tomorrow.length};
}

// Cron, every 10 minutes: 8am and 6pm local time, once per day each.
export async function scheduledReminders(env, now = new Date()) {
  const owners = (await env.DB.prepare('SELECT DISTINCT owner_id FROM push_devices LIMIT 500').all()).results || [];
  let budget = 40;
  for (const {owner_id: owner} of owners) {
    if (budget <= 0) break;
    const prefs = await pushPrefs(env, owner);
    if (!prefs.post) continue;
    const clock = localClock(now, prefs.tz);
    const when = clock.hour === 8 ? 'morning' : clock.hour === 18 ? 'evening' : null;
    if (!when) continue;
    const key = 'post-' + when + ':' + clock.date;
    if (await env.DB.prepare('SELECT 1 FROM weekly_reports WHERE owner_id = ? AND week = ?').bind(owner, key).first()) continue;
    await env.DB.prepare('INSERT OR IGNORE INTO weekly_reports (owner_id, week, sent_at) VALUES (?, ?, ?)').bind(owner, key, now.toISOString()).run();
    const stored = await loadWorkspace(env, owner).catch(() => null);
    const copy = stored?.data && reminderCopy(parcelsDue(stored.data, clock.date), when);
    if (!copy) continue;
    budget--;
    await pushAccount(env, owner, 'post', copy.body, {title: copy.title, badge: copy.badge}).catch(() => {});
  }
}
