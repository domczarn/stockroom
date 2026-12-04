'use strict';
// Settings → Data & backups: the switch for anonymous reselling stats. On by default; off removes this
// account's summary straight away. The public page is stockroom.bookednpaid.com/vinted-reselling-data.

let statsShare = null;
function statsShareRow() {
  return stGroup('Anonymous stats',
    '<label class="st-row st-toggle" id="statsShareBox">' + stIcon('people') + '<span class="st-text"><b>Add my numbers to Stockroom’s reselling stats</b>' +
    '<small>Only rounded margins, days to sell and brand names, pooled with other sellers. Never your items, prices, buyers or name. <a href="/vinted-reselling-data" target="_blank" rel="noopener">See the stats</a></small></span>' +
    '<span class="st-right"><span class="st-switch"><input type="checkbox" id="statsShareToggle"' + (statsShare === false ? '' : ' checked') + (isReadOnly() ? ' disabled' : '') + '><span></span></span></span></label>');
}
async function loadStatsShare() {
  try { statsShare = (await api('/api/stats-share')).share; const t = $('statsShareToggle'); if (t) t.checked = statsShare; } catch {}
}
const _stDataBody = stDataBody;
stDataBody = function () { return statsShareRow() + _stDataBody(); };
const _connectSettings = connectSettings;
connectSettings = function () { _connectSettings(); if (tab === 'Account' && settingsSection === 'data') void loadStatsShare(); };
document.addEventListener('change', async e => {
  if (e.target.id !== 'statsShareToggle') return;
  const want = e.target.checked;
  e.target.disabled = true;
  try {
    statsShare = (await api('/api/stats-share', {method: 'POST', body: JSON.stringify({share: want})})).share;
    toast(statsShare ? 'Your numbers will be added to the anonymous stats.' : 'Done. Your numbers are out of the stats.');
  } catch (error) { e.target.checked = !want; toast(error.message || 'Couldn’t change that.'); }
  e.target.disabled = false;
});
