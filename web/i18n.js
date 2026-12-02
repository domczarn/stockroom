'use strict';
// Translations. The app is written in English; this layer swaps the text on screen for the user's language as it
// appears. Numbers, money, dates and label numbers are kept as written and dropped back into the translated sentence.
// Anything not in the dictionary (item names, notes, emails) stays exactly as typed.

const I18N_MONTHS = {en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']};
const I18N_MONTHS_SHORT = {en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']};
const I18N_DAYS = {en: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']};
const I18N_LANGS = {en: 'English', pl: 'Polski', fr: 'Français', de: 'Deutsch'};
const I18N = {};

// The language this person wants, whether or not its words have downloaded yet.
function i18nWanted() {
  try { const set = localStorage.getItem('stockroom-lang'); if (set && I18N_LANGS[set]) return set; } catch {}
  const c = typeof regionCode === 'function' ? regionCode() : 'GB';
  return {PL: 'pl', FR: 'fr', BE: 'fr', LU: 'fr', DE: 'de', AT: 'de'}[c] || 'en';
}
// Each language's words are a separate file, downloaded only by people who use it. English until it arrives.
const I18N_FILES = {pl: 'i18n-pl.js', fr: 'i18n-fr.js', de: 'i18n-de.js'}, i18nLoading = {};
function i18nLoad(lang) {
  if (lang === 'en' || I18N[lang] || i18nLoading[lang] || !I18N_FILES[lang] || typeof document === 'undefined') return;
  const script = document.createElement('script');
  script.src = I18N_FILES[lang];
  i18nLoading[lang] = script;
  script.onload = () => { if (i18nWanted() === lang && document.body) { document.documentElement.lang = lang; i18nApply(document.body); } };
  script.onerror = () => { delete i18nLoading[lang]; };
  document.head.append(script);
}
function appLang() {
  const want = i18nWanted();
  if (want === 'en' || I18N[want]) return want;
  i18nLoad(want);
  return 'en';
}

// Turn "Post by Fri 4 Dec · 5d left" into a key ("Post by {wd} {n} {mo} · {n}d left") plus the bits it took out.
const I18N_MONEY = /[−-]?[£€$]\s?\d(?:[\d,.]*\d)?|[−-]?\d[\d.,   ]*\d?\s?(?:zł|€|Kč|Ft|lei|kr)(?![a-z])/g;
const I18N_MONTH_RE = new RegExp('\\b(' + I18N_MONTHS.en.join('|') + '|' + I18N_MONTHS_SHORT.en.join('|') + '|Sept)\\b', 'g');
const I18N_DAY_RE = new RegExp('\\b(' + I18N_DAYS.en.join('|') + ')\\b', 'g');
function i18nKey(text) {
  const parts = [];
  const take = (re, tag) => { key = key.replace(re, m => { parts.push([tag, m]); return '\u0001' + String.fromCharCode(0x4e00 + parts.length - 1) + '\u0002'; }); };
  let key = text;
  take(/(?<=\()(?:£|€|zł|Kč|Ft|lei|kr)(?=\))/g, 'c');
  take(I18N_MONEY, 'm');
  take(/\b\d+(?:[.,]\d+)?%/g, 'p');
  take(/#\d{3,}/g, 'id');
  take(I18N_MONTH_RE, 'mo');
  take(I18N_DAY_RE, 'wd');
  take(/\d+/g, 'n');
  const order = [];
  key = key.replace(/\u0001(.)\u0002/g, (_, ch) => { const i = ch.charCodeAt(0) - 0x4e00; order.push(parts[i]); return '{' + parts[i][0] + '}'; });
  return {key, order};
}
const I18N_MONTHS_FORMS = {};   // other grammatical forms, e.g. I18N_MONTHS_FORMS.pl.gen
function i18nWord(lang, tag, value, form) {
  if (tag === 'mo') {
    const s = I18N_MONTHS_SHORT.en.indexOf(value.slice(0, 3)), full = value.length > 3 && value !== 'Sept';
    if (form && I18N_MONTHS_FORMS[lang]?.[form]) return I18N_MONTHS_FORMS[lang][form][s];
    return (full ? I18N_MONTHS : I18N_MONTHS_SHORT)[lang]?.[s] ?? value;
  }
  if (tag === 'wd') return I18N_DAYS[lang]?.[I18N_DAYS.en.indexOf(value)] ?? value;
  if (tag === 'm' && lang !== 'en') return value.replace(/\.(?=\d{2}\b)/, ',');
  return value;
}
function i18nText(text, lang = appLang()) {
  const dict = I18N[lang];
  if (!dict || !text || !/[A-Za-z]/.test(text)) return null;
  const lead = text.match(/^\s*/)[0], tail = text.match(/\s*$/)[0], core = text.trim();
  if (dict[core] !== undefined) return lead + dict[core] + tail;
  const {key, order} = i18nKey(core);
  const out = dict[key];
  if (out === undefined) return null;
  const used = {};
  let lastN = null;
  // {pl:one|few|many} picks the word form for the number just before it (Polish: 1 sprzedaż, 2 sprzedaże, 5 sprzedaży).
  return lead + out.replace(/\{(c|m|p|id|mo|wd|n)(?::(\w+))?\}|\{pl:([^}]*)\}/g, (_, t, form, forms) => {
    if (forms !== undefined) {
      const f = forms.split('|'), cat = lastN === null ? 'other' : new Intl.PluralRules(lang).select(lastN);
      return f[{one: 0, few: 1, many: 2, other: 3}[cat]] ?? f[2] ?? f[0];
    }
    const i = order.findIndex((o, j) => o[0] === t && !used[j]);
    if (i < 0) return '';
    used[i] = true;
    if (t === 'n') lastN = Number(order[i][1]);
    return i18nWord(lang, t, order[i][1], form);
  }) + tail;
}

const I18N_ATTRS = ['placeholder', 'aria-label', 'title'];
function i18nApply(root) {
  const lang = appLang();
  if (lang === 'en' || !I18N[lang] || !root) return;
  const skip = el => !el || el.closest('script,style,textarea,[contenteditable],[data-no-tr]');
  if (root.nodeType === 3) { if (!skip(root.parentElement)) { const t = i18nText(root.nodeValue, lang); if (t != null && t !== root.nodeValue) root.nodeValue = t; } return; }
  if (root.nodeType !== 1 || skip(root)) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (skip(n.parentElement)) continue;
    const t = i18nText(n.nodeValue, lang);
    if (t != null && t !== n.nodeValue) n.nodeValue = t;
  }
  for (const el of [root, ...root.querySelectorAll('[placeholder],[aria-label],[title]')]) for (const a of I18N_ATTRS) {
    const v = el.getAttribute?.(a); if (!v) continue;
    const t = i18nText(v, lang); if (t != null && t !== v) el.setAttribute(a, t);
  }
}
function i18nStart() {
  if (i18nStart.on) return; i18nStart.on = true;
  document.documentElement.lang = appLang();
  i18nApply(document.body);
  new MutationObserver(list => {
    if (appLang() === 'en') return;
    for (const m of list) {
      if (m.type === 'characterData') { i18nApply(m.target); continue; }
      for (const n of m.addedNodes) i18nApply(n);
      if (m.type === 'attributes') i18nApply(m.target);
    }
  }).observe(document.body, {childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: I18N_ATTRS});
}
function setAppLang(lang) {
  const before = appLang();
  try { localStorage.setItem('stockroom-lang', lang); } catch {}
  if (before !== 'en' && lang !== before) { location.reload(); return; }   // put the English back cleanly
  if (lang !== 'en' && !I18N[lang]) { i18nLoad(lang); return; }   // applies itself once downloaded
  document.documentElement.lang = lang;
  i18nApply(document.body);
}
if (typeof document !== 'undefined') {
  (function wait(tries = 0) { if (document.body && typeof db !== 'undefined' && db) i18nStart(); else if (tries < 120) setTimeout(() => wait(tries + 1), 250); })();
}
