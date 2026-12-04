'use strict';
// Click the Stockroom icon: the app opens in Chrome's side panel. The Vinted button sends pieces there too
// (or to a new tab if the panel can't open).
const STOCKROOM = 'https://stockroom.bookednpaid.com/';
chrome.runtime.onInstalled.addListener(() => chrome.sidePanel.setPanelBehavior({openPanelOnActionClick: true}).catch(() => {}));
chrome.runtime.onStartup.addListener(() => chrome.sidePanel.setPanelBehavior({openPanelOnActionClick: true}).catch(() => {}));

async function shrink(url) {
  try {
    if (!/^https:\/\/[a-z0-9.-]+\.vinted\.net\//i.test(url)) return null;
    const res = await fetch(url);
    if (!res.ok) return null;
    const bitmap = await createImageBitmap(await res.blob());
    const scale = Math.min(1, 1080 / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await canvas.convertToBlob({type: 'image/jpeg', quality: 0.82});
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return 'data:image/jpeg;base64,' + btoa(bin);
  } catch { return null; }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'stockroom-add') return;
  // Open the panel straight away, while Chrome still counts this as your tap.
  const opening = sender.tab?.id != null ? chrome.sidePanel.open({tabId: sender.tab.id}).then(() => true, () => false) : Promise.resolve(false);
  (async () => {
    const photos = (await Promise.all((msg.item.photos || []).slice(0, 4).map(shrink))).filter(Boolean);
    const payload = {v: 1, mode: msg.mode === 'bought' ? 'bought' : 'selling', item: {...msg.item, photos}};
    if (await opening) await chrome.storage.session.set({pending: payload});
    else await chrome.tabs.create({url: STOCKROOM + '#sr-add=' + encodeURIComponent(JSON.stringify(payload)), index: (sender.tab?.index ?? 0) + 1});
    reply({ok: true});
  })();
  return true;
});
