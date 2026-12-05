// Pip reads a phone screenshot from Vinted, eBay or Depop: a listing, a page of orders, or a drop-off QR / label.
// This is the phone version of the Chrome extension. One screenshot per call; the app sends them a couple at a time.
import {readBody, HttpError} from './security.js';
import {ask, jsonFrom, imageFromDataUrl, aiAllowance} from './llm.js';
import {freeDaily, lookupIndex, garmentType} from './grow.js';
import {canonicalBrand} from './brands.js';
import {brandProfile} from './knowledge.js';

export const FREE_SCREENS = 15;
const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const money = v => { const raw = String(v ?? '').replace(/[^\d.,-]/g, '').replace(',', '.'); if (!/\d/.test(raw)) return null; const n = Number(raw); return Number.isFinite(n) && n >= 0 && n < 100000 ? Math.round(n * 100) / 100 : null; };
const PLATFORMS = ['Vinted', 'eBay', 'Depop', 'Vestiaire'];

const PROMPT = `You are reading a phone screenshot from a resale app (usually Vinted, sometimes eBay, Depop or Vestiaire Collective) for a UK clothing reseller.
Read ONLY what is visible on the screen. Copy text exactly. Never guess: use "" (or null for numbers) for anything you can't read clearly.

How the apps lay things out:
- Vinted listing: photo at the top, then title, then a price and a larger "incl." price with Buyer Protection. The item price is the SMALLER one. Under it a details table with Brand, Size, Condition, Colour, Uploaded. Then the description.
- eBay listing: title, price, "Condition:" line, then "Item specifics" (Brand, Size, Colour, Material).
- Depop listing: title, total price "Incl. fees & shipping" (use the "Item price" in the price breakdown if visible, else the total), then a line like "Size M · Excellent condition · Brand".
- Vinted My orders: tabs Sold / Bought, then rows of: thumbnail, title, price, status line. Sold titles often end with the seller's own stock number like "#0027": keep it in the title.
- eBay Purchases (Purchase history) or Sold: one card per order with the item title, "Order total" or price, and a status like "Delivered", "Dispatched", "Paid" or "Cancelled". Use the item price shown for that item.
- Depop Purchases or Sold items: rows or tiles with the item, price and a status like "Delivered", "Shipped" or "Refunded"; titles may be the first line of the description.
- A drop-off QR screen: a large QR code, often a short code to type at a locker, and the carrier's name or logo (InPost, Evri, Royal Mail, Yodel, DPD).

Reply with ONLY one of these JSON shapes:

1. One item's listing page:
{"kind":"listing","platform":"Vinted"|"eBay"|"Depop"|"Vestiaire"|"","name":string,"brand":string (from the Brand field, else a brand clearly written in the title),"garment":string (item type, e.g. "Quarter zip","Hoodie","Jeans"),"size":string,"condition":string,"colour":string,"material":string (only if stated),"price":number,"description":string (max 600 chars),"flaws":[string] (each flaw the description mentions or that is clearly visible in the photo on screen, e.g. "small mark on left cuff"; [] if none),"confidence":"low"|"medium"|"high"}

2. A list of orders:
{"kind":"orders","platform":"Vinted"|"eBay"|"Depop"|"","side":"bought"|"sold" (from the selected tab or page title, e.g. "Purchases" = bought; "bought" if unsure),"orders":[{"title":string,"price":number,"status":string}]}
Every order row that is fully visible, top to bottom. Skip rows cut off at the top or bottom edge.

3. A shipping QR code or label to post a parcel:
{"kind":"label","title":string (item name on screen, or ""),"code":string (drop-off or locker code shown as text, or ""),"carrier":string}

4. Anything else (a photo of clothing, a chat, a feed):
{"kind":"other"}`;

export async function screenRoute(request, env, user) {
  if (request.method !== 'POST') throw new HttpError(405, 'Method not allowed.');
  const body = await readBody(request, 4_000_000) || {};
  const image = imageFromDataUrl(body.image);
  if (!image) throw new HttpError(400, 'Add a screenshot first.');
  await freeDaily(env, user, 'pip-screen', FREE_SCREENS, 'You’ve used today’s ' + FREE_SCREENS + ' free screenshot reads. Go Pro for unlimited, or try again tomorrow.');
  await aiAllowance(env, user);
  const read = tidyScreen(jsonFrom(await ask(env, {prompt: PROMPT, image, maxTokens: 1600, temperature: 0, vision: true}), 'Pip couldn’t read that screenshot. Try a clearer one.'));
  // A listing: what pieces like it sell for in Stockroom's own sold-price index, when there's enough data.
  if (read.kind === 'listing' && read.item.brand) {
    const index = await lookupIndex(env, read.item.brand, garmentType({name: read.item.name, garment: read.item.garment})).catch(() => null);
    if (index?.median) read.sold = {median: index.median, n: index.n};
    const profile = brandProfile(read.item.brand);
    if (profile?.fakes) read.fakes = profile.fakes;
  }
  return read;
}

// Only the fields each kind allows, trimmed and checked. Exported for tests.
export function tidyScreen(data) {
  if (data?.kind === 'listing') {
    const name = text(data.name, 120);
    if (!name) return {kind: 'other'};
    const flaws = (Array.isArray(data.flaws) ? data.flaws : []).map(f => text(f, 80)).filter(Boolean).slice(0, 6);
    return {kind: 'listing', confidence: ['low', 'medium', 'high'].includes(data.confidence) ? data.confidence : 'medium', item: {platform: PLATFORMS.includes(data.platform) ? data.platform : '', name,
      brand: canonicalBrand(text(data.brand, 60)), garment: text(data.garment, 40), size: text(data.size, 30), condition: text(data.condition, 40), color: text(data.colour, 30),
      material: text(data.material, 120), price: money(data.price), description: text(data.description, 600), flaws}};
  }
  if (data?.kind === 'orders') {
    const orders = (Array.isArray(data.orders) ? data.orders : []).slice(0, 30)
      .map(o => ({title: text(o?.title, 120), price: money(o?.price), status: text(o?.status, 120)})).filter(o => o.title && o.price !== null);
    return orders.length ? {kind: 'orders', platform: PLATFORMS.includes(data.platform) ? data.platform : '', side: data.side === 'sold' ? 'sold' : 'bought', orders} : {kind: 'other'};
  }
  if (data?.kind === 'label') return {kind: 'label', title: text(data.title, 120), code: text(data.code, 40), carrier: text(data.carrier, 40)};
  return {kind: 'other'};
}
