'use strict';
// Item editor, rebuilt: one sticky header (title + Details / Listing switch), photos as a strip,
// then the fields grouped into cards that read top to bottom: the piece, price, buying, where it is, listing details, sale, notes.
// The fields themselves are the same elements as before (same names and ids), only moved, so every save and check still works.

const ED_CARDS = [
  {key: 'piece', title: 'The piece', fields: ['name', 'brand', 'size', 'condition']},
  {key: 'money', title: 'Price', fields: ['cost', 'price', '.pg-hint']},
  {key: 'buying', title: 'Buying', fields: ['purchasedAt', 'purchaseSource', 'paidBy', '.receipt-field[data-receipt-for=item]', 'sourcingRunId']},
  {key: 'where', title: 'Where it is', more: true, fields: ['stage', 'receivedAt', 'listedAt', 'platform', 'location', 'styleCode']},
  {key: 'details', title: 'Listing details', more: true, fields: ['garment', 'color', 'material', 'measurements', '.measure-tool', 'flaws']},
  {key: 'sale', title: 'Sale', more: true, fields: ['status', '#actualLabel', '#refundDateLabel', '#itemTradeHistory']},
  {key: 'notes', title: 'Notes', more: true, fields: ['notes']},
];
const ED_HALF = ['size', 'condition', 'cost', 'price', 'purchaseSource', 'paidBy', 'receivedAt', 'listedAt', 'stage', 'platform', 'garment', 'color', 'status'];
const ED_LISTING = [
  {key: 'pip', title: 'Write it with Pip', parts: ['.listing-intro', '#listingChecks', '.pip-write']},
  {key: 'copy', title: 'Your listing', parts: ['label:has([name=listingTitle])', 'label:has([name=listingDescription])', '.listing-actions', '#copyStatus']},
  {key: 'private', title: 'Private', parts: ['label:has([name=listingNotes])', '#listingPane > details.listing-details']},
];

function edPart(form, pane, key) {
  if (key.startsWith('.') || key.startsWith('#') || key.includes('[') || key.includes(':')) return pane.querySelector(key) || form.querySelector(key);
  const el = form.elements[key];
  return el ? (el.closest('label') || el) : null;
}
/** @param {{key: string, title: string, more?: boolean, fields?: string[], parts?: string[]}} card */
function edCard({key, title, more}) {
  const card = document.createElement('section');
  card.className = 'ed-card ed-' + key + (more ? ' ed-more' : '');
  card.innerHTML = '<h3 class="ed-card-title">' + title + '</h3>';
  return card;
}

function editorRebuild() {
  const modal = document.getElementById('modal'), form = document.getElementById('form');
  if (!modal || !form || modal.classList.contains('ed2')) return;
  const details = document.getElementById('detailsPane'), listing = document.getElementById('listingPane');
  if (!details || !listing) return;
  modal.classList.add('ed2');

  // One sticky header: the Details / Listing switch moves into it.
  const heading = form.querySelector('.sheet-heading'), tabs = form.querySelector('.editor-tabs');
  if (heading && tabs) heading.append(tabs);

  // Photos stay first; the cards follow in reading order.
  const anchor = details.querySelector('.photo-panel');
  let after = anchor;
  for (const def of ED_CARDS) {
    const card = edCard(def);
    for (const f of def.fields) {
      const el = edPart(form, details, f);
      if (!el || card.contains(el)) continue;
      if (ED_HALF.includes(f)) el.classList.add('ed-half');
      card.append(el);
    }
    if (card.children.length < 2) continue;
    if (after) after.insertAdjacentElement('afterend', card); else details.prepend(card);
    after = card;
  }
  // The old "Listing details" fold is now a card of its own.
  details.querySelector('details.listing-details')?.remove();
  details.querySelectorAll('.form-section').forEach(el => el.remove());

  let lafter = null;
  for (const def of ED_LISTING) {
    const card = edCard(def);
    for (const p of def.parts) { const el = listing.querySelector(p); if (el) card.append(el); }
    if (card.children.length < 2) continue;
    if (lafter) lafter.insertAdjacentElement('afterend', card); else listing.prepend(card);
    lafter = card;
  }
}

// Header: "#0002 · Ralph Lauren" above the title, so you always know which piece you're editing.
function editorHeading(item) {
  const modal = document.getElementById('modal');
  const eyebrow = modal?.querySelector('.sheet-heading .eyebrow'), title = document.getElementById('title');
  if (!eyebrow || !title) return;
  eyebrow.textContent = item ? ['#' + item.id, item.brand].filter(Boolean).join(' · ') : 'New piece';
  title.textContent = item ? 'Edit item' : 'Add stock item';
}

editorRebuild();
if (typeof openFullItem === 'function') {
  const edOpen = openFullItem;
  openFullItem = function (item, pane) {
    editorRebuild();
    const out = edOpen(item, pane);
    editorHeading(item || null);
    return out;
  };
}
