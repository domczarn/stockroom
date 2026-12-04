'use strict';
// Shrinks the listing photos (Stockroom keeps small JPEGs) and opens Stockroom with the piece ready to check.
const STOCKROOM = 'https://stockroom.bookednpaid.com/';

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
  (async () => {
    const photos = (await Promise.all((msg.item.photos || []).slice(0, 4).map(shrink))).filter(Boolean);
    const payload = {v: 1, mode: msg.mode === 'bought' ? 'bought' : 'selling', item: {...msg.item, photos}};
    await chrome.tabs.create({url: STOCKROOM + '#sr-add=' + encodeURIComponent(JSON.stringify(payload)), index: (sender.tab?.index ?? 0) + 1});
    reply({ok: true});
  })();
  return true;
});
