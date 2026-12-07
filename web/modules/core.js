// Core helpers every part of the app uses. A real ES module: imported by other modules, and handed to the
// older page scripts through modules/index.js until they move into modules too.

/** Deep copy of a workspace (or any plain data). @template T @param {T} value @returns {T} */
export function cloneWorkspace(value) {
  return typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value));
}

/** A random id (UUID v4). @returns {string} */
export function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, n => n.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}

// Called hundreds of times per render: one formatter, and the answer is reused for 20 seconds.
const ukDayFormat = new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit'});
let ukDayCache = {at: 0, value: ''};
/** Today's date in the UK, as YYYY-MM-DD. @returns {string} */
export function todayUK() {
  const now = Date.now();
  if (now - ukDayCache.at < 20000 && ukDayCache.value) return ukDayCache.value;
  const values = Object.fromEntries(ukDayFormat.formatToParts(new Date(now)).map(({type, value}) => [type, value]));
  ukDayCache = {at: now, value: values.year + '-' + values.month + '-' + values.day};
  return ukDayCache.value;
}
