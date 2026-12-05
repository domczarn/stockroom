// Pip reads a phone screenshot from Vinted, eBay or Depop: a listing, a page of orders, or a drop-off QR / label.
// This is the phone version of the Chrome extension. One screenshot per call; the app sends them a couple at a time.
import {readBody, HttpError} from './security.js';
import {ask, jsonFrom, imageFromDataUrl, aiAllowance} from './llm.js';
import {freeDaily} from './grow.js';

export const FREE_SCREENS = 15;
const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const money = v => { const raw = String(v ?? '').replace(/[^\d.,-]/g, '').replace(',', '.'); if (!/\d/.test(raw)) return null; const n = Number(raw); return Number.isFinite(n) && n >= 0 && n < 100000 ? Math.round(n * 100) / 100 : null; };
const PLATFORMS = ['Vinted', 'eBay', 'Depop', 'Vestiaire'];

const PROMPT = `This is a phone screenshot from a resale app (usually Vinted, sometimes eBay, Depop or Vestiaire Collective). Read ONLY what is visible. Never guess.
Decide what it shows and reply with ONLY one of these JSON shapes:

1. A single item's listing page:
{"kind":"listing","platform":"Vinted"|"eBay"|"Depop"|"Vestiaire"|"","name":string (the listing title),"brand":string,"size":string,"condition":string,"colour":string,"price":number (the item price in GBP, NOT a total with buyer protection or postage),"description":string (the visible description text, max 600 chars)}

2. A list of orders (e.g. Vinted "My orders", bought or sold):
{"kind":"orders","side":"bought"|"sold" (from the selected tab or wording; "bought" if unsure),"orders":[{"title":string,"price":number,"status":string (the status line exactly as shown)}]}
Include every order row that is fully visible, top to bottom. Skip rows cut off at the top or bottom edge.

3. A shipping QR code or shipping label to post a parcel:
{"kind":"label","title":string (the item name shown on screen, or ""),"code":string (a drop-off or locker code shown as text, or ""),"carrier":string (e.g. "InPost", "Evri", "Royal Mail", "Yodel", "DPD", or "")}

4. Anything else (a photo of clothing, a chat, a home feed):
{"kind":"other"}`;

export async function screenRoute(request, env, user) {
  if (request.method !== 'POST') throw new HttpError(405, 'Method not allowed.');
  const body = await readBody(request, 4_000_000) || {};
  const image = imageFromDataUrl(body.image);
  if (!image) throw new HttpError(400, 'Add a screenshot first.');
  await freeDaily(env, user, 'pip-screen', FREE_SCREENS, 'You’ve used today’s ' + FREE_SCREENS + ' free screenshot reads. Go Pro for unlimited, or try again tomorrow.');
  await aiAllowance(env, user);
  return tidyScreen(jsonFrom(await ask(env, {prompt: PROMPT, image, maxTokens: 1400, temperature: 0}), 'Pip couldn’t read that screenshot. Try a clearer one.'));
}

// Only the fields each kind allows, trimmed and checked. Exported for tests.
export function tidyScreen(data) {
  if (data?.kind === 'listing') {
    const name = text(data.name, 120);
    if (!name) return {kind: 'other'};
    return {kind: 'listing', item: {platform: PLATFORMS.includes(data.platform) ? data.platform : '', name, brand: text(data.brand, 60), size: text(data.size, 30),
      condition: text(data.condition, 40), color: text(data.colour, 30), price: money(data.price), description: text(data.description, 600)}};
  }
  if (data?.kind === 'orders') {
    const orders = (Array.isArray(data.orders) ? data.orders : []).slice(0, 30)
      .map(o => ({title: text(o?.title, 120), price: money(o?.price), status: text(o?.status, 120)})).filter(o => o.title && o.price !== null);
    return orders.length ? {kind: 'orders', side: data.side === 'sold' ? 'sold' : 'bought', orders} : {kind: 'other'};
  }
  if (data?.kind === 'label') return {kind: 'label', title: text(data.title, 120), code: text(data.code, 40), carrier: text(data.carrier, 40)};
  return {kind: 'other'};
}
