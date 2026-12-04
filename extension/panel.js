'use strict';
// The side panel is Stockroom itself. Pieces sent from the Vinted button are passed in once the app says it's ready.
const APP = 'https://stockroom.bookednpaid.com';
const frame = document.getElementById('app');
let ready = false;

async function deliver() {
  if (!ready) return;
  const {pending} = await chrome.storage.session.get('pending');
  if (!pending) return;
  await chrome.storage.session.remove('pending');
  frame.contentWindow.postMessage({type: pending.kind === 'orders' ? 'sr-orders' : 'sr-add', payload: pending}, APP);
}
window.addEventListener('message', e => {
  if (e.origin !== APP || e.source !== frame.contentWindow) return;
  if (e.data?.type === 'sr-ready') { ready = true; deliver(); }
  if (e.data?.type === 'sr-open-tab' && typeof e.data.path === 'string' && e.data.path.startsWith('/')) chrome.tabs.create({url: APP + e.data.path});
});
// Ask whether the app is ready each time it (re)loads.
frame.addEventListener('load', () => { ready = false; frame.contentWindow.postMessage({type: 'sr-ping'}, APP); });
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'session' && changes.pending?.newValue) deliver(); });
