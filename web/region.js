'use strict';
// Where you sell: currency, Vinted site, working days, which tax help applies, and whether Stockroom can read
// your Vinted emails yet. Stored as business.country. The UK is the default.

const REGIONS = {
  GB: {name: 'United Kingdom', flag: '🇬🇧', currency: 'GBP', locale: 'en-GB', site: 'vinted.co.uk', email: true},
  IE: {name: 'Ireland', flag: '🇮🇪', currency: 'EUR', locale: 'en-IE', site: 'vinted.ie', email: true},
  FR: {name: 'France', flag: '🇫🇷', currency: 'EUR', locale: 'fr-FR', site: 'vinted.fr'},
  DE: {name: 'Germany', flag: '🇩🇪', currency: 'EUR', locale: 'de-DE', site: 'vinted.de'},
  AT: {name: 'Austria', flag: '🇦🇹', currency: 'EUR', locale: 'de-AT', site: 'vinted.at'},
  BE: {name: 'Belgium', flag: '🇧🇪', currency: 'EUR', locale: 'fr-BE', site: 'vinted.be'},
  NL: {name: 'Netherlands', flag: '🇳🇱', currency: 'EUR', locale: 'nl-NL', site: 'vinted.nl'},
  LU: {name: 'Luxembourg', flag: '🇱🇺', currency: 'EUR', locale: 'fr-LU', site: 'vinted.lu'},
  ES: {name: 'Spain', flag: '🇪🇸', currency: 'EUR', locale: 'es-ES', site: 'vinted.es'},
  PT: {name: 'Portugal', flag: '🇵🇹', currency: 'EUR', locale: 'pt-PT', site: 'vinted.pt'},
  IT: {name: 'Italy', flag: '🇮🇹', currency: 'EUR', locale: 'it-IT', site: 'vinted.it'},
  PL: {name: 'Poland', flag: '🇵🇱', currency: 'PLN', locale: 'pl-PL', site: 'vinted.pl'},
  CZ: {name: 'Czechia', flag: '🇨🇿', currency: 'CZK', locale: 'cs-CZ', site: 'vinted.cz'},
  SK: {name: 'Slovakia', flag: '🇸🇰', currency: 'EUR', locale: 'sk-SK', site: 'vinted.sk'},
  LT: {name: 'Lithuania', flag: '🇱🇹', currency: 'EUR', locale: 'lt-LT', site: 'vinted.lt'},
  LV: {name: 'Latvia', flag: '🇱🇻', currency: 'EUR', locale: 'lv-LV', site: 'vinted.lv'},
  EE: {name: 'Estonia', flag: '🇪🇪', currency: 'EUR', locale: 'et-EE', site: 'vinted.ee'},
  HU: {name: 'Hungary', flag: '🇭🇺', currency: 'HUF', locale: 'hu-HU', site: 'vinted.hu'},
  RO: {name: 'Romania', flag: '🇷🇴', currency: 'RON', locale: 'ro-RO', site: 'vinted.ro'},
  HR: {name: 'Croatia', flag: '🇭🇷', currency: 'EUR', locale: 'hr-HR', site: 'vinted.hr'},
  SI: {name: 'Slovenia', flag: '🇸🇮', currency: 'EUR', locale: 'sl-SI', site: 'vinted.si'},
  GR: {name: 'Greece', flag: '🇬🇷', currency: 'EUR', locale: 'el-GR', site: 'vinted.gr'},
  FI: {name: 'Finland', flag: '🇫🇮', currency: 'EUR', locale: 'fi-FI', site: 'vinted.fi'},
  SE: {name: 'Sweden', flag: '🇸🇪', currency: 'SEK', locale: 'sv-SE', site: 'vinted.se'},
  DK: {name: 'Denmark', flag: '🇩🇰', currency: 'DKK', locale: 'da-DK', site: 'vinted.dk'},
};
const regionCode = () => { const c = typeof db !== 'undefined' && db?.business?.country; return REGIONS[c] ? c : 'GB'; };
const region = () => REGIONS[regionCode()];
const isUK = () => regionCode() === 'GB';
// The symbol on its own, for labels like "You paid (€)".
function curSym(currency = region().currency) {
  const part = new Intl.NumberFormat('en-GB', {style: 'currency', currency, currencyDisplay: 'narrowSymbol'}).formatToParts(0).find(p => p.type === 'currency');
  return part ? part.value : currency;
}
// Money is shown in the seller's currency, written the way that country writes it (12,50 € in France, 12,50 zł in Poland).
const regionFmt = {};
function regionMoney(n) {
  const r = region(), key = r.locale + r.currency;
  regionFmt[key] ||= new Intl.NumberFormat(r.locale, {style: 'currency', currency: r.currency, currencyDisplay: 'narrowSymbol'});
  return regionFmt[key].format(n);
}
// A best guess from the device's time zone, used to pre-select the country on first run.
function regionGuess() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  const map = {'Europe/London': 'GB', 'Europe/Dublin': 'IE', 'Europe/Paris': 'FR', 'Europe/Berlin': 'DE', 'Europe/Vienna': 'AT', 'Europe/Brussels': 'BE', 'Europe/Amsterdam': 'NL', 'Europe/Luxembourg': 'LU', 'Europe/Madrid': 'ES', 'Europe/Lisbon': 'PT', 'Europe/Rome': 'IT', 'Europe/Warsaw': 'PL', 'Europe/Prague': 'CZ', 'Europe/Bratislava': 'SK', 'Europe/Vilnius': 'LT', 'Europe/Riga': 'LV', 'Europe/Tallinn': 'EE', 'Europe/Budapest': 'HU', 'Europe/Bucharest': 'RO', 'Europe/Zagreb': 'HR', 'Europe/Ljubljana': 'SI', 'Europe/Athens': 'GR', 'Europe/Helsinki': 'FI', 'Europe/Stockholm': 'SE', 'Europe/Copenhagen': 'DK'};
  return map[tz] || 'GB';
}
function regionOptions(selected = regionCode()) {
  return Object.entries(REGIONS).map(([code, r]) => '<option value="' + code + '"' + (code === selected ? ' selected' : '') + '>' + r.flag + ' ' + r.name + '</option>').join('');
}
// Save the country (and a default structure, so the business record stays valid).
async function setRegion(code) {
  if (!REGIONS[code] || isReadOnly()) return;
  const next = cloneWorkspace(db);
  next.business = {structure: 'sole', ...(next.business || {}), country: code};
  await persist(next);
  regionLabels(document.body);
  if (typeof i18nApply === 'function') { document.documentElement.lang = appLang(); i18nApply(document.body); }
  render();
}

// Labels written as "(£)" in the page follow the currency.
function regionLabels(root = document.body) {
  const sym = curSym();
  if (!root || (sym === '£' && !regionLabels.changed)) return;
  regionLabels.changed = true;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (/\((?:£|€|zł|Kč|Ft|lei|kr)\)/.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(/\((?:£|€|zł|Kč|Ft|lei|kr)\)/g, '(' + sym + ')');
  root.querySelectorAll?.('[placeholder*="£"]').forEach(el => { el.placeholder = el.placeholder.replace(/£/g, sym); });
}
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  let pending = 0;
  new MutationObserver(() => { if (pending || isUKSafe()) return; pending = requestAnimationFrame(() => { pending = 0; regionLabels(document.body); }); }).observe(document.documentElement, {childList: true, subtree: true});
}
function isUKSafe() { try { return isUK() && !regionLabels.changed; } catch { return true; } }
