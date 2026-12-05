// Stockroom's resale knowledge: one place every Pip tool gets its facts from, so pricing, Buy or pass, photo reads
// and screenshot reads all reason from the same data:
//  1. Stockroom's own sold-price index (pooled across sellers, brand names unified),
//  2. this seller's own history with the brand and item type,
//  3. the Vinted UK market report in market-seed.json / market_research (brand sales and average prices),
//  4. a brand profile: tier, and whether it's often faked and what to check.
import {canonicalBrand} from './brands.js';
import seed from './market-seed.json' with {type: 'json'};

const T = {lux: 'luxury', des: 'designer', prem: 'premium', street: 'streetwear', out: 'outdoor', sport: 'sportswear', work: 'workwear', hs: 'high street', fast: 'fast fashion', vint: 'heritage'};
const TIERS = {
  [T.lux]: ['Gucci', 'Prada', 'Louis Vuitton', 'Dior', 'Fendi', 'Balenciaga', 'Saint Laurent', 'Givenchy', 'Valentino', 'Chanel', 'Hermès', 'Celine', 'Loewe', 'Bottega Veneta', 'Miu Miu', 'Moncler', 'Burberry', 'Versace', 'Salvatore Ferragamo'],
  [T.des]: ['Stone Island', 'C.P. Company', 'Acne Studios', 'Kenzo', 'Moschino', 'Off-White', 'Palm Angels', 'Dsquared2', 'Vivienne Westwood', 'Paul Smith', 'Max Mara', 'Ganni', 'Amiri', 'Rhude', 'Fear of God', 'Canada Goose', 'Mulberry', 'Michael Kors', 'Coach', 'Kate Spade', 'Longchamp', 'Hugo Boss', 'Armani'],
  [T.street]: ['Stüssy', 'Supreme', 'Palace', 'Bape', 'Corteiz', 'Trapstar', 'Represent', 'Carhartt', 'Kith', 'Aimé Leon Dore', 'Sporty & Rich', 'Obey', 'Huf', 'Thrasher', 'Polar Skate Co.', 'Santa Cruz', 'Dickies', 'Yeezy'],
  [T.out]: ['The North Face', 'Patagonia', 'Arc’teryx', 'Columbia', 'Berghaus', 'Rab', 'Napapijri', 'Barbour', 'Helly Hansen', 'Mammut', 'Salomon', 'Mountain Equipment', 'Montane', 'Jack Wolfskin', 'Woolrich', 'L.L.Bean', 'Eddie Bauer', 'Pendleton', 'Belstaff', 'Regatta', 'Merrell'],
  [T.sport]: ['Nike', 'Jordan', 'Adidas', 'Puma', 'New Balance', 'Asics', 'Reebok', 'Fila', 'Kappa', 'Umbro', 'Champion', 'Ellesse', 'Sergio Tacchini', 'Under Armour', 'Lululemon', 'Gymshark', 'Russell Athletic', 'Starter', 'Mitchell & Ness', 'Oakley'],
  [T.prem]: ['Ralph Lauren', 'Lacoste', 'Tommy Hilfiger', 'Fred Perry', 'Gant', 'Hackett', 'Calvin Klein', 'Diesel', 'G-Star Raw', 'AllSaints', 'Ted Baker', 'Reiss', 'Whistles', 'Sandro', 'Maje', 'The Kooples', 'Barbour International', 'Lyle & Scott', 'Pretty Green', 'Belstaff', 'Aquascutum', 'Daks', 'Pringle of Scotland', 'John Smedley', 'Sunspel', 'Norse Projects', 'Our Legacy', 'Folk', 'Oliver Spencer', 'Studio Nicholson', 'Reformation', 'Free People', 'Levi’s', 'Nudie Jeans', 'Evisu', 'True Religion', 'Edwin', 'Dr. Martens', 'Timberland', 'Birkenstock', 'UGG', 'Clarks'],
  [T.work]: ['Wrangler', 'Lee', 'Harley-Davidson', 'Ma.Strum', 'Weekend Offender', 'Farah', 'Ben Sherman', 'Kangol'],
  [T.hs]: ['Zara', 'H&M', 'Mango', 'COS', '& Other Stories', 'Arket', 'Weekday', 'Monki', 'Topshop', 'Asos', 'River Island', 'Next', 'Marks & Spencer', 'Gap', 'Uniqlo', 'Jack Wills', 'Superdry', 'Hollister', 'Hollister Co.', 'Abercrombie & Fitch', 'Joules', 'Boden', 'Seasalt', 'Fat Face', 'White Stuff', 'Hobbs', 'Phase Eight', 'Jigsaw', 'Urban Outfitters', 'Brandy Melville', 'Pull&Bear', 'Bershka', 'Stradivarius', 'Massimo Dutti', 'New Look', 'Dorothy Perkins', 'Oasis', 'Warehouse', 'Quiksilver', 'Billabong', 'Rip Curl', 'O’Neill', 'Hurley', 'Volcom', 'Element', 'Converse', 'Vans', 'Crocs', 'Hunter', 'Disney', 'Marvel', 'Hard Rock Cafe', 'Majestic'],
  [T.fast]: ['Primark', 'Shein', 'PrettyLittleThing', 'Boohoo', 'Missguided']
};
const TIER_OF = new Map(Object.entries(TIERS).flatMap(([tier, names]) => names.map(n => [n, tier])));
const TIER_NOTE = {
  [T.lux]: 'Luxury: buyers expect proof. Authenticity and condition decide the price more than anything.',
  [T.des]: 'Designer: strong resale when genuine and in good condition; current-season pieces sell fastest.',
  [T.street]: 'Streetwear: hype and specific drops matter; graphics, collabs and box logos sell far above plain pieces.',
  [T.out]: 'Outdoor: sells best in autumn and winter; technical pieces (Gore-Tex, down) and vintage fleeces hold value.',
  [T.sport]: 'Sportswear: huge volume on Vinted; retro, vintage and specific lines (Tech Fleece, ACG, track tops) beat basics.',
  [T.prem]: 'Premium: dependable sellers; logo pieces, knitwear and outerwear do best, plain basics sell slowly.',
  [T.work]: 'Workwear and heritage: vintage and well-worn character can add value.',
  [T.hs]: 'High street: high volume, low prices; only worth it bought very cheaply or as bundles, unless it is a sought-after piece.',
  [T.fast]: 'Fast fashion: very low resale; usually only worth bundling.'
};
// Brands often faked on resale sites, and what a seller can check without special tools.
const FAKES = {
  'Stone Island': 'Check the compass badge (stitched, with buttons on the patch) and the inner label with its authenticity code.',
  'C.P. Company': 'Check the lens/goggle hardware quality and the inner labels.',
  'Moncler': 'Check the felt logo patch, the inner authenticity label (QR / code) and zip quality.',
  'Canada Goose': 'Check the roundel patch quality, the inside hologram label and the fur trim and down fill.',
  'The North Face': 'Nuptse and Denali puffers are widely faked: check embroidery quality, the inside labels and the zip pulls.',
  'Ralph Lauren': 'Check the pony embroidery is clean and in proportion, and the inner labels match the style.',
  'Lacoste': 'Check the crocodile detail and stitching, and the size number on the inner label.',
  'Nike': 'Tech Fleece and trainers are often faked: check the inner style code label and stitching quality.',
  'Jordan': 'Check the box label, size tag and stitching against the exact model.',
  'Adidas': 'Samba, Gazelle and Yeezy pieces are faked: check the style code inside and the stitching.',
  'Supreme': 'Check box logo letter spacing and the inside tags.',
  'Palace': 'Check print quality and the inside tags.',
  'Bape': 'Check the camo pattern and shark-face print quality and the tags.',
  'Corteiz': 'Often faked: check print quality and the inside tags.',
  'Trapstar': 'Often faked: check print quality and the inside tags.',
  'Off-White': 'Check print alignment and the zip tie and inside labels.',
  'Burberry': 'Check the nova check pattern lines up at seams and the labels.',
  'Gucci': 'Luxury: check serial labels, stitching and hardware. Sell only with proof.', 'Louis Vuitton': 'Luxury: check date code, stitching and canvas alignment. Sell only with proof.',
  'Prada': 'Check the triangle plaque and inner labels. Sell only with proof.', 'Dior': 'Check serial and stitching. Sell only with proof.', 'Chanel': 'Check serial sticker or card and stitching. Sell only with proof.',
  'Arc’teryx': 'Check the bird logo embroidery and the inside labels with the model and code.', 'Dr. Martens': 'Check the heel loop and yellow stitching quality.', 'UGG': 'Check the heel logo and the inside label.'
};

export function brandProfile(raw) {
  const name = canonicalBrand(raw);
  if (!name) return null;
  const tier = TIER_OF.get(name) || '';
  return {name, tier, note: TIER_NOTE[tier] || '', fakes: FAKES[name] || ''};
}

// Monthly Vinted UK figures for a brand from the market report (sales volume and average sold price).
export function marketBrand(market, raw) {
  const name = canonicalBrand(raw);
  if (!name) return null;
  const row = (market?.brands || []).find(b => canonicalBrand(b.name) === name);
  return row ? {name: row.name, rank: row.rank, sales: row.sales, price: row.price, period: [market.periodStart, market.periodEnd]} : null;
}
export async function loadMarket(env) {
  try { const r = await env.DB.prepare("SELECT payload FROM market_research WHERE id='vinted-uk'").first(); return r ? JSON.parse(r.payload) : seed; } catch { return seed; }
}

// This seller's own sales of the brand (and type): count, median sold price, median days to sell.
export function ownHistory(data, raw, type, typeOf) {
  const name = canonicalBrand(raw);
  if (!name) return null;
  const items = new Map((data?.items || []).filter(i => !i.deletedAt).map(i => [i.id, i]));
  const rows = [];
  for (const t of data?.trades || []) {
    const item = items.get(t.itemId);
    if (!item || canonicalBrand(item.brand) !== name || (t.refunds || []).length || !(Number(t.amount) > 0)) continue;
    const from = item.listedAt || item.purchasedAt, days = from && t.soldAt ? Math.round((Date.parse(t.soldAt) - Date.parse(from)) / 864e5) : null;
    rows.push({price: Number(t.amount), cost: Number(t.cost ?? item.cost) || 0, days: days >= 0 ? days : null, type: typeOf ? typeOf(item) : ''});
  }
  if (!rows.length) return null;
  const med = xs => { const s = xs.filter(x => x != null).sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
  const same = type ? rows.filter(r => r.type === type) : [];
  const pick = same.length >= 2 ? same : rows;
  return {brand: name, type: same.length >= 2 ? type : '', sold: pick.length, median: med(pick.map(r => r.price)), medianCost: med(pick.map(r => r.cost)), days: med(pick.map(r => r.days))};
}

// The facts block a prompt gets. Every line is real data or a fixed, checked note; nothing is invented here.
export function factLines({profile, market, own, community}) {
  const lines = [];
  if (profile?.tier) lines.push(`Brand: ${profile.name} (${profile.tier}). ${profile.note}`);
  if (profile?.fakes) lines.push(`Often faked: ${profile.fakes}`);
  if (market) lines.push(`Vinted UK market report (${market.period[0]} to ${market.period[1]}): ${market.name} is the #${market.rank} brand, ${market.sales.toLocaleString('en-GB')} sales that month, average sold price £${market.price}.`);
  if (community) lines.push(`Stockroom sellers' sold prices for ${[community.label, community.type].filter(Boolean).join(' ') || 'similar items'}: median £${community.median}, middle half £${community.low} to £${community.high}, ${community.n} sales${community.days != null ? `, typically ${community.days} days to sell` : ''}.`);
  if (own) lines.push(`This seller's own ${own.brand}${own.type ? ' ' + own.type : ''} sales: ${own.sold} sold, median £${own.median}${own.medianCost ? `, usually bought for about £${own.medianCost}` : ''}${own.days != null ? `, median ${own.days} days to sell` : ''}. Lean on this: it's what they actually achieve.`);
  return lines;
}
