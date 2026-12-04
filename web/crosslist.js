'use strict';
// Selling the same piece on Vinted, Depop and eBay at once: where it's listed, a ready-to-paste listing for
// each platform (Pip writes the Depop and eBay versions), and, when it sells on one, a reminder to take it down
// from the others so nobody buys a piece you no longer have. Stockroom never posts or delists on Vinted or
// Depop itself: their terms don't allow tools to.

const XL_PLATS = ['Vinted', 'Depop', 'eBay', 'Vestiaire'];
const XL_FIELD = {Vinted: 'listingUrl', Depop: 'depopUrl', eBay: 'ebayUrl', Vestiaire: 'vestiaireUrl'};
const XL_ON = {Depop: 'onDepop', eBay: 'onEbay', Vestiaire: 'onVestiaire'};
const XL_NAME = {Vestiaire: 'Vestiaire Collective'};
const xlName = p => XL_NAME[p] || p;
// A platform badge: its colour and a short monogram (not the company's logo).
const XL_MONO = {Vinted: 'V', Depop: 'D', eBay: 'eB', Vestiaire: 'VC'};
function platformBadge(p, size = 34) {
  const k = String(p || 'Vinted');
  return '<span class="pf-badge pf-' + k.toLowerCase() + '" style="--pf-size:' + size + 'px" aria-hidden="true">' + (XL_MONO[k] || k[0]) + '</span>';
}

// Where a piece is up for sale right now (or was, before it sold).
function xlOn(item) {
  const live = typeof stockWorkflow === 'function' ? stockWorkflow(item) : '';
  return {
    Vinted: Boolean(item.listingUrl) || live === 'listed' || (item.status !== 'In Stock' && Boolean(item.listedAt)),
    Depop: Boolean(item.onDepop || item.depopUrl),
    eBay: Boolean(item.onEbay || item.ebayUrl),
    Vestiaire: Boolean(item.onVestiaire || item.vestiaireUrl),
  };
}
const xlLink = (item, p) => item[XL_FIELD[p]];
const xlSoldOn = item => { const t = typeof lastTrade === 'function' ? lastTrade(db, item.id) : null; return t?.platform || (item.status === 'Sold' ? item.platform || 'Vinted' : ''); };
const xlDelisted = item => new Set(String(item.delisted || '').split(',').filter(Boolean));

// Still listed somewhere else after selling: these need taking down.
function xlToRemove(item) {
  if (item.deletedAt || item.status === 'In Stock') return [];
  const t = typeof lastTrade === 'function' ? lastTrade(db, item.id) : null;
  if (!t || (t.refunds || []).some(r => r.restock)) return [];
  const sold = xlSoldOn(item), on = xlOn(item), done = xlDelisted(item);
  return XL_PLATS.filter(p => p !== sold && on[p] && !done.has(p));
}

// ---------- Item page: "Where it's listed" ----------
function xlCard(item) {
  if (item.deletedAt) return '';
  const on = xlOn(item), sold = item.status !== 'In Stock', ro = isReadOnly();
  // Only once it's live somewhere: before that, it's just noise on a piece that isn't for sale yet.
  if (!sold && !XL_PLATS.some(p => on[p])) return '';
  const remove = xlToRemove(item);
  const rows = XL_PLATS.map(p => {
    const link = xlLink(item, p), live = on[p], gone = sold && remove.length && !remove.includes(p) && p !== xlSoldOn(item) && live;
    const state = sold && p === xlSoldOn(item) ? '<span class="xl-state sold">Sold here</span>'
      : remove.includes(p) ? '<span class="xl-state warn">Take it down</span>'
      : gone ? '<span class="xl-state">Taken down</span>'
      : live ? '<span class="xl-state on">Listed</span>' : '<span class="xl-state">Not listed</span>';
    const acts = sold ? (remove.includes(p) ? (link ? '<a class="xl-act" href="' + esc(link) + '" target="_blank" rel="noopener">Open</a>' : '') + (ro ? '' : '<button type="button" class="xl-act primary" data-xl-done="' + esc(p + ':' + item.id) + '">Done</button>') : '')
      : (link ? '<a class="xl-act" href="' + esc(link) + '" target="_blank" rel="noopener">Open</a>' : '') + (ro ? '' : '<button type="button" class="xl-act' + (live ? '' : ' primary') + '" data-xl-kit="' + esc(p + ':' + item.id) + '">' + (live ? 'Edit' : 'List it') + '</button>');
    return '<div class="xl-row">' + platformBadge(p) + '<span class="xl-name"><b>' + xlName(p) + '</b>' + state + '</span><span class="xl-acts">' + acts + '</span></div>';
  }).join('');
  const who = typeof sellerChip === 'function' ? sellerChip(item) : '';
  return '<section class="s2-card xl-card"><div class="s2-card-head"><h3 class="s2-eyebrow">Where it’s listed</h3>' + who + '</div>' + rows +
    (sold && remove.length ? '<p class="xl-note">Sold on ' + esc(xlSoldOn(item)) + '. Take it down from ' + esc(remove.map(xlName).join(' and ')) + ' so nobody else buys it.</p>' : '') + '</section>';
}

// ---------- Copy kit: everything to paste into one platform ----------
function xlKitText(item, p) {
  const vTitle = item.listingTitle || item.name, vDesc = item.listingDescription || [item.name, item.size && 'Size ' + item.size, item.condition, item.flaws].filter(Boolean).join('\n');
  if (p === 'Vinted') return {title: vTitle, description: vDesc, pip: Boolean(item.listingDescription)};
  if (p === 'Vestiaire') return {title: item.ebayTitle || vTitle, description: item.ebayDescription || vDesc, pip: Boolean(item.ebayDescription)};
  if (p === 'Depop') return {title: '', description: item.depopDescription || vDesc, pip: Boolean(item.depopDescription)};
  return {title: item.ebayTitle || vTitle.slice(0, 80), description: item.ebayDescription || vDesc, pip: Boolean(item.ebayDescription)};
}
function xlOpenKit(p, id) {
  const item = db.items.find(i => i.id === id);
  if (!item) return;
  document.querySelector('.xl-sheet')?.remove();
  const kit = xlKitText(item, p), on = xlOn(item)[p], link = xlLink(item, p) || '';
  const copy = (label, text, key) => text ? '<div class="xl-field"><div class="xl-field-head"><b>' + label + '</b><button type="button" class="xl-copy" data-xl-copy="' + key + '">Copy</button></div><p>' + esc(text).replace(/\n/g, '<br>') + '</p></div>' : '';
  const canPip = p !== 'Vinted' && !kit.pip;
  const vcNote = p === 'Vestiaire' ? '<p class="xl-hint">Vestiaire checks every listing before it goes live, and when it sells you send it to them to authenticate first. Designer and premium pieces only.</p>' : '';
  const el = document.createElement('div');
  el.className = 'row-sheet xl-sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'List on ' + xlName(p));
  el.dataset.id = id; el.dataset.p = p;
  el.innerHTML = '<div class="row-sheet-back" data-xl-close></div><div class="row-sheet-card xl-sheet-card">' +
    '<div class="xl-sheet-head"><h3>List on ' + xlName(p) + '</h3><button type="button" class="xl-x" data-xl-close aria-label="Close">×</button></div>' +
    (canPip ? '<div class="xl-pip"><span>' + (p === 'Depop' ? 'Depop buyers like short, tagged listings.' : p === 'Vestiaire' ? 'Vestiaire buyers want brand, material and condition up front.' : 'eBay search runs on keywords and item specifics.') + '</span><button type="button" class="xl-act primary" data-xl-pip="' + esc(id) + '">' + (account?.plan === 'pro' ? 'Pip, write it for ' + p : 'Pip writes it (Pro)') + '</button></div>' : '') +
    vcNote + copy('Title', kit.title, 'title') + copy('Description', kit.description, 'description') +
    (Number(item.price) > 0 ? copy('Price', gbp(item.price), 'price') : '') +
    '<label class="xl-link"><span>' + xlName(p) + ' link <small>optional</small></span><input type="url" inputmode="url" placeholder="Paste the ' + xlName(p) + ' listing link" value="' + esc(link) + '" data-xl-url></label>' +
    '<button type="button" class="action xl-save" data-xl-save>' + (on ? 'Save' : 'Mark as listed on ' + xlName(p)) + '</button>' +
    (on && p !== 'Vinted' ? '<button type="button" class="link xl-unlist" data-xl-unlist>Not on ' + xlName(p) + ' any more</button>' : '') + '</div>';
  el._kit = kit;
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add('open'));
  if (typeof navPushLayer === 'function') navPushLayer(el);
}
function xlCloseKit() {
  const el = document.querySelector('.xl-sheet');
  if (!el) return;
  el.classList.remove('open');
  if (typeof navLayerClosed === 'function') navLayerClosed(el);
  setTimeout(() => el.remove(), 200);
}
async function xlUpdate(id, change) {
  const it = db.items.find(i => i.id === id);
  if (!it || isReadOnly()) return;
  await persist({...db, items: db.items.map(i => i.id === id ? change(i) : i)});
  render();
  if (typeof s2ItemId !== 'undefined' && s2ItemId === id && typeof s2ItemOpen === 'function') s2ItemOpen(id);
}

document.addEventListener('click', async event => {
  const t = event.target;
  const kit = t.closest('[data-xl-kit]');
  if (kit) { const [p, id] = kit.dataset.xlKit.split(':'); xlOpenKit(p, id); return; }
  const done = t.closest('[data-xl-done]');
  if (done) {
    const [p, id] = done.dataset.xlDone.split(':');
    await xlUpdate(id, i => ({...i, delisted: [...new Set([...xlDelisted(i), p])].join(',')}));
    toast('Taken down from ' + xlName(p) + '.');
    if (typeof renderNotifications === 'function') renderNotifications();
    return;
  }
  const sheet = t.closest('.xl-sheet');
  if (!sheet) return;
  const id = sheet.dataset.id, p = sheet.dataset.p;
  if (t.closest('[data-xl-close]')) { xlCloseKit(); return; }
  const cp = t.closest('[data-xl-copy]');
  if (cp) {
    const item = db.items.find(i => i.id === id), which = cp.dataset.xlCopy;
    const text = which === 'price' ? String(Number(item.price)) : sheet._kit[which];
    try { await navigator.clipboard.writeText(text); cp.textContent = 'Copied'; setTimeout(() => { cp.textContent = 'Copy'; }, 1400); } catch { toast('Couldn’t copy. Select the text instead.'); }
    return;
  }
  if (t.closest('[data-xl-pip]')) {
    if (account?.plan !== 'pro') { openUpgrade('Pip writes Depop and eBay listings on Stockroom Pro.'); return; }
    const btn = t.closest('[data-xl-pip]'), item = db.items.find(i => i.id === id);
    btn.disabled = true; btn.textContent = 'Pip is writing…';
    try {
      const r = await api('/api/pip/crosslist', {method: 'POST', body: JSON.stringify({item: {name: item.name, brand: item.brand, garment: item.garment, size: item.size, color: item.color, condition: item.condition, flaws: item.flaws, material: item.material, measurements: item.measurements, description: item.listingDescription}})});
      await xlUpdate(id, i => ({...i, depopDescription: (r.depop.description + (r.depop.hashtags.length ? '\n\n' + r.depop.hashtags.join(' ') : '')).slice(0, 20000), ebayTitle: r.ebay.title.slice(0, 80),
        ebayDescription: (r.ebay.description + (Object.keys(r.ebay.specifics || {}).length ? '\n\n' + Object.entries(r.ebay.specifics).map(([k, v]) => k + ': ' + v).join('\n') : '')).slice(0, 20000)}));
      xlOpenKit(p, id);
    } catch (error) { btn.disabled = false; btn.textContent = 'Try again'; toast(error.message || 'Pip couldn’t write that.'); }
    return;
  }
  if (t.closest('[data-xl-save]')) {
    const url = sheet.querySelector('[data-xl-url]').value.trim();
    const field = XL_FIELD[p];
    try {
      await xlUpdate(id, i => ({...i, [field]: url, ...(XL_ON[p] ? {[XL_ON[p]]: true} : {stage: i.stage === 'Awaiting delivery' ? i.stage : 'Listed', listedAt: i.listedAt || todayUK()})}));
      xlCloseKit(); toast('Listed on ' + xlName(p) + '.');
    } catch (error) { toast(error.message || 'Check the link and try again.'); }
    return;
  }
  if (t.closest('[data-xl-unlist]')) {
    await xlUpdate(id, i => ({...i, [XL_ON[p]]: false, [XL_FIELD[p]]: ''}));
    xlCloseKit(); toast('Removed from ' + xlName(p) + '.');
  }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.querySelector('.xl-sheet')) xlCloseKit(); });

// ---------- Inbox: sold on one platform, still up on another ----------
function xlInboxEntries() {
  if (!db || isReadOnly()) return [];
  return db.items.filter(i => xlToRemove(i).length).map(item => {
    const left = xlToRemove(item), link = xlLink(item, left[0]);
    return {id: 'delist:' + item.id, group: 'now', tone: 'urgent', icon: 'down', rank: 0.5,
      title: 'Take ' + item.name + ' off ' + left.map(xlName).join(' and '), text: 'Sold on ' + xlSoldOn(item) + '. Remove it so nobody else buys it.',
      keys: ['delist:' + item.id + ':' + left.join(',')], open: {item: item.id},
      actions: [...(link ? [{label: 'Open ' + xlName(left[0]), href: link}] : []), {label: 'Done', ib: 'delist', id: item.id, primary: true}]};
  });
}
