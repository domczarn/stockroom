// Clothing brands resellers handle most, with the ways people (and screenshots) spell them.
// canonicalBrand('tnf') → 'The North Face'. Unknown brands come back tidied, never invented.
const BRANDS = {
  'Ralph Lauren': ['polo ralph lauren', 'polo by ralph lauren', 'rl', 'prl', 'lauren ralph lauren', 'ralph'], 'Nike': ['nike sportswear', 'nike acg', 'nikelab'], 'Adidas': ['adidas originals', 'addidas'],
  'The North Face': ['north face', 'tnf', 'northface'], 'Patagonia': [], 'Carhartt': ['carhartt wip', 'carhart'], 'Stüssy': ['stussy', 'stüssy'], 'Levi’s': ['levis', "levi's", 'levi strauss', 'levi'],
  'Tommy Hilfiger': ['tommy', 'tommy jeans', 'hilfiger'], 'Lacoste': [], 'Fred Perry': [], 'Ben Sherman': [], 'Barbour': [], 'Burberry': ['burberrys'], 'Stone Island': ['stoney', 'stone island shadow project'],
  'C.P. Company': ['cp company', 'c.p company', 'cp'], 'Moncler': [], 'Canada Goose': [], 'Arc’teryx': ['arcteryx', "arc'teryx", 'arc teryx'], 'Columbia': ['columbia sportswear'], 'Berghaus': [], 'Rab': [],
  'Napapijri': ['napa'], 'Champion': [], 'Fila': [], 'Kappa': [], 'Umbro': [], 'Reebok': [], 'Puma': [], 'New Balance': ['nb'], 'Asics': [], 'Converse': [], 'Vans': [], 'Timberland': [], 'Dr. Martens': ['dr martens', 'doc martens', 'docs'],
  'Hugo Boss': ['boss', 'hugo', 'boss orange', 'boss green'], 'Armani': ['emporio armani', 'armani exchange', 'ea7', 'giorgio armani', 'armani jeans'], 'Calvin Klein': ['ck', 'calvin klein jeans'], 'Diesel': [], 'G-Star Raw': ['g star', 'gstar', 'g-star'],
  'Gant': [], 'Hackett': [], 'Jack Wills': [], 'Superdry': [], 'Hollister': [], 'Abercrombie & Fitch': ['abercrombie', 'a&f'], 'Gap': [], 'Uniqlo': [], 'Zara': [], 'H&M': ['h & m', 'hm', 'h and m'], 'Mango': [], 'COS': [],
  '& Other Stories': ['other stories'], 'Arket': [], 'Weekday': [], 'Monki': [], 'Topshop': [], 'Asos': ['asos design'], 'River Island': [], 'Next': [], 'Primark': [], 'Marks & Spencer': ['m&s', 'marks and spencer', 'marks & spencers'],
  'Whistles': [], 'Reiss': [], 'AllSaints': ['all saints'], 'Ted Baker': [], 'Jigsaw': [], 'Joules': [], 'Boden': [], 'Seasalt': ['seasalt cornwall'], 'Fat Face': ['fatface'], 'White Stuff': [], 'Hobbs': [], 'Phase Eight': [],
  'Free People': [], 'Urban Outfitters': ['uo', 'bdg'], 'Brandy Melville': ['brandy'], 'Reformation': [], 'Ganni': [], 'Acne Studios': ['acne'], 'Sandro': [], 'Maje': [], 'The Kooples': [], 'Paul Smith': ['ps paul smith'],
  'Vivienne Westwood': ['westwood'], 'Dsquared2': ['dsquared'], 'Off-White': ['off white'], 'Palm Angels': [], 'Represent': [], 'Corteiz': ['crtz'], 'Trapstar': [], 'Palace': [], 'Supreme': [], 'Bape': ['a bathing ape'],
  'Kenzo': [], 'Moschino': [], 'Versace': ['versace jeans couture'], 'Gucci': [], 'Prada': [], 'Louis Vuitton': ['lv'], 'Dior': ['christian dior'], 'Fendi': [], 'Balenciaga': [], 'Saint Laurent': ['ysl', 'yves saint laurent'],
  'Givenchy': [], 'Valentino': [], 'Chanel': [], 'Hermès': ['hermes'], 'Celine': ['céline'], 'Loewe': [], 'Bottega Veneta': [], 'Miu Miu': [], 'Max Mara': ['maxmara'], 'Michael Kors': ['mk'], 'Coach': [], 'Kate Spade': [],
  'Mulberry': [], 'Longchamp': [], 'Lululemon': ['lulu'], 'Gymshark': [], 'Under Armour': ['ua'], 'Oakley': [], 'Ellesse': [], 'Sergio Tacchini': [], 'Lyle & Scott': ['lyle and scott'], 'Pretty Green': [], 'Farah': [],
  'Dickies': [], 'Wrangler': [], 'Lee': [], 'Edwin': [], 'Evisu': [], 'True Religion': [], 'Nudie Jeans': ['nudie'], 'Weekend Offender': [], 'Ma.Strum': ['mastrum', 'ma strum'], 'Belstaff': [], 'Pendleton': [],
  'Woolrich': [], 'L.L.Bean': ['ll bean', 'llbean'], 'Eddie Bauer': [], 'Helly Hansen': [], 'Mammut': [], 'Salomon': [], 'Merrell': [], 'Mountain Equipment': [], 'Montane': [], 'Jack Wolfskin': [], 'Regatta': [],
  'Quiksilver': [], 'Billabong': [], 'Rip Curl': [], 'O’Neill': ["o'neill", 'oneill'], 'Hurley': [], 'Volcom': [], 'Element': [], 'Obey': [], 'Huf': [], 'Thrasher': [], 'Santa Cruz': [], 'Polar Skate Co.': ['polar'],
  'Harley-Davidson': ['harley davidson'], 'Disney': [], 'Marvel': [], 'Hard Rock Cafe': ['hard rock'], 'Russell Athletic': ['russell'], 'Starter': [], 'Mitchell & Ness': ['mitchell and ness'], 'Majestic': [], 'Kangol': [],
  'Clarks': [], 'Birkenstock': [], 'UGG': ['ugg australia'], 'Hunter': [], 'Crocs': [], 'Jordan': ['air jordan', 'jordan brand'], 'Yeezy': [], 'Salvatore Ferragamo': ['ferragamo'], 'Barbour International': [], 'Aquascutum': [],
  'Daks': [], 'Pringle of Scotland': ['pringle'], 'John Smedley': [], 'Sunspel': [], 'Oliver Spencer': [], 'Folk': [], 'Norse Projects': [], 'Our Legacy': [], 'Wood Wood': [], 'Story mfg.': ['story mfg'], 'Studio Nicholson': [],
  'Fear of God': ['essentials', 'fear of god essentials', 'fog'], 'Rhude': [], 'Amiri': [], 'Kith': [], 'Aimé Leon Dore': ['aime leon dore', 'ald'], 'Sporty & Rich': ['sporty and rich'], 'Hollister Co.': [], 'Pull&Bear': ['pull and bear', 'pull & bear'],
  'Bershka': [], 'Stradivarius': [], 'Massimo Dutti': [], 'Shein': [], 'PrettyLittleThing': ['plt', 'pretty little thing'], 'Boohoo': [], 'Missguided': [], 'New Look': [], 'Dorothy Perkins': [], 'Oasis': [], 'Warehouse': []
};
const tidyKey = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’'`.]/g, '').replace(/[^a-z0-9&]+/g, ' ').trim();
const INDEX = new Map();
for (const [name, aliases] of Object.entries(BRANDS)) for (const a of [name, ...aliases]) if (!INDEX.has(tidyKey(a))) INDEX.set(tidyKey(a), name);

export function canonicalBrand(raw) {
  const value = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!value) return '';
  const key = tidyKey(value);
  if (INDEX.has(key)) return INDEX.get(key);
  // "Polo Ralph Lauren Sport", "Nike Air": the longest known brand at the start.
  const words = key.split(' ');
  for (let n = Math.min(4, words.length - 1); n >= 1; n--) { const head = words.slice(0, n).join(' '); if (INDEX.has(head) && head.length > 2) return INDEX.get(head); }
  // Unknown: keep what was read, tidied to title case if it came in all one case.
  return value === value.toUpperCase() || value === value.toLowerCase() ? value.toLowerCase().replace(/(^|[\s&-])([a-z])/g, (m, a, b) => a + b.toUpperCase()) : value;
}
export const KNOWN_BRANDS = Object.keys(BRANDS);
