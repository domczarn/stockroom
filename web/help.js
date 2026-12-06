'use strict';
// Help & guide: every part of Stockroom in plain words, searchable, and one tap away from any page (the ? next
// to the bell opens the topic for the page you're on).

const HELP_TOPICS = [
  {id: 'start', title: 'Getting started', tabs: ['Dashboard'], body: [
    'Stockroom tracks every piece from the moment you buy it to the money landing. Three things get you going:',
    ['Add your first piece: Stock → Add stock. A photo, what you paid, done.', 'Forward your emails: Account → Settings → Connections. Sales, labels and deliveries then update themselves.', 'Turn on Pip autopilot: Account → Settings → Pip autopilot. Pip prices and drafts listings for you.'],
    'After that, open the bell each day. It tells you exactly what needs doing, most urgent first.',
    'New accounts start with the basics. Customer care, Photo studio, Reports and the rest appear in your menu as soon as they’re useful, and Stockroom tells you when. Want everything now? Account → Settings → Advanced → Show every tool.']},
  {id: 'inbox', title: 'The bell: what to do next', tabs: [], body: [
    'The bell is your to-do list. Stockroom fills it from your stock and your emails.',
    ['Now: do these today (post a sale, take a sold piece off another site, collect a parcel).', 'Soon: coming up (a collection deadline, a listing going stale).', 'Worth a look: suggestions, like dropping a price.', 'Tap the moon to snooze something until tomorrow.'],
    'The red dot means something urgent is waiting.']},
  {id: 'stages', keys: 'arriving to list live to post returns', title: 'Stock stages', tabs: ['Stock'], body: [
    'Every piece sits in one stage, shown as chips at the top of Stock:',
    ['Arriving: bought, not here yet. Tap “It’s arrived” when it lands.', 'To list: here, but not on sale yet. Add photos and list it.', 'Live: on sale.', 'To post: sold, needs sending.', 'Sold: done.', 'Returns: a buyer sent it back or asked for a refund.'],
    'Stage moves on by itself when emails come in. Tap any piece to see everything about it and the next step.']},
  {id: 'import', keys: 'import csv spreadsheet excel google sheets history past sales backfill', title: 'Bringing in past sales from a spreadsheet', tabs: [], body: [
    ['Save your spreadsheet as CSV (Excel: File → Save a copy → CSV; Google Sheets: File → Download → CSV).', 'Account → Settings → Data & backups → Import past sales → choose the file.', 'Check the columns Stockroom matched, and the preview.', 'Tap Import. Rows with a sale price become sales, the rest become stock.'],
    'Past sales don’t use up the Free allowance. Changed your mind? Data & backups → Last import → Undo.']},
  {id: 'add', keys: 'new item upload photo', title: 'Adding stock', tabs: ['Stock'], body: [
    ['Stock → Add stock: brand, size, what you paid, a photo.', 'Snap to stock (Pro): take photos and Pip fills in the brand, type, colour and size.', 'Bought on Vinted? With email connected, purchases are added for you as “Arriving”.'],
    'Not sure what to pay at a charity shop? Use Buy or pass: snap the piece and Pip tells you what it sells for.']},
  {id: 'haul', keys: 'haul car boot charity bulk many lots batch photos', title: 'Adding a whole haul at once', tabs: ['Stock'], body: [
    ['Tap + → Lots of pieces? Haul mode.', 'Enter what the lot cost and where it’s from.', 'Take a photo of each piece (or choose them from your camera roll). Add a label photo with “+ label” so sizes come out right.', 'On Pro, Pip fills in each piece while you carry on. Check them, then tap Add.'],
    'The cost is split evenly across the pieces. Type a price on any piece to set it yourself, and the rest share what’s left.']},
  {id: 'extension', keys: 'chrome extension browser button vinted add listing plugin orders import bought sold fill stock phone mobile screenshot share iphone android qr label', title: 'The Chrome extension (side panel)', tabs: [], body: [
    'Stockroom in Chrome’s side panel, next to Vinted, plus a one-tap button on every Vinted listing.',
    ['Install it from the Chrome Web Store: Account → Settings → Connections → Chrome extension → Add to Chrome (or search “Booked & Paid Stockroom” on the Chrome Web Store).', 'Pin it (puzzle-piece icon → pin), then click it to open Stockroom in the side panel. Sign in once in a normal tab first.', 'On any Vinted, eBay or Depop item, tap the Stockroom button in the bottom corner and pick “I’m selling this” or “I just bought this”. It opens in the side panel, filled in: check it and tap Add to stock.', 'To fill your stock in one go: Vinted → My orders → Bought → All. Scroll down until your oldest order shows, then tap Send to Stockroom at the bottom. Check the list and tap Add. Do the same on Sold to record sales: they’re matched by the #number in your titles.', 'Notifications and installing work from a normal tab, not the panel.', 'On your phone: screenshot a listing, your My orders page (scroll and take a few) or a drop-off QR code. Android: Share → Stockroom. iPhone: Add stock → From screenshots → pick them from Photos. Pip reads them: listings open in Add stock, orders open the same preview as the extension, and a QR goes onto the sale it belongs to.'],
    'It only reads the listing you’re on when you tap. It never clicks, posts or messages on Vinted.']},
  {id: 'list', title: 'Listing on Vinted', tabs: ['Stock'], body: [
    ['Open the piece → Write with Pip (or write it yourself).', 'Copy the title and description into the Vinted app.', 'Paste the Vinted link back into Stockroom, or tap Mark as listed.'],
    'Stockroom never logs in to Vinted or posts for you. That keeps your account safe: Vinted doesn’t allow tools that do.']},
  {id: 'crosslist', keys: 'depop ebay vestiaire collective cross list delist', title: 'Selling on Depop, eBay and Vestiaire too', tabs: ['Stock'], body: [
    'One piece can be up on several sites at once. Open the piece → Where it’s listed.',
    ['Tap List it next to a site. You get the title, description and price ready to copy.', 'On Pro, Pip rewrites it for that site (Depop tags, eBay keywords).', 'Paste the link back, or tap Mark as listed.'],
    'When it sells on one site, the bell tells you to take it down from the others. Tap Done once you have. Vestiaire Collective checks listings before they go live and authenticates pieces before they reach the buyer, so it suits designer stock.']},
  {id: 'accounts', keys: 'second account two accounts multiple', title: 'More than one selling account', tabs: [], body: [
    'Two Vinted accounts, or Vinted plus Depop? Keep them in one Stockroom.',
    ['Account → Settings → Selling accounts → add each one, with the email it uses.', 'Each piece shows which account it belongs to. Tap to change it.', 'Stock → View → Account filters to one account.', 'Reports → By account splits the totals. Tax still uses the combined figures.'],
    'Second account on a different email? Forward its Vinted emails to the inbox Stockroom reads. Stockroom sees which address each email went to.']},
  {id: 'email', keys: 'gmail outlook icloud forward forwarding filter privacy safe connect', title: 'Email forwarding: how Stockroom fills itself in', tabs: ['Vinted updates'], body: [
    'Optional, but it’s what makes sales, labels and deliveries appear by themselves.',
    ['Account → Settings → Connections → Forward your emails.', 'Copy your private Stockroom address.', 'In your email on a computer, add a forwarding address and paste it. Stockroom shows the confirmation code your email sends, so you can paste that straight back.', 'Make a filter for emails from Vinted, eBay, Depop and couriers, set to forward to that address. The steps in the app show the exact senders.'],
    'Stockroom never logs in to your email: it only sees what you forward. Home → Vinted updates lists every email it has received. Delete the filter to stop, and turn it off in Settings to delete the saved updates.']},
  {id: 'sold', keys: 'posting post ship shipping send label qr drop off parcel', title: 'When something sells', tabs: ['Stock', 'Activity'], body: [
    ['With email connected, the sale is recorded for you and the piece moves to To post.', 'No email? Open the piece → Record sale and enter the price.', 'When the label email arrives, the QR code shows on the Dashboard under Ready to post. Show it at the drop-off and tap Posted.'],
    'Delivery and payout update by themselves from the emails that follow.']},
  {id: 'collect', keys: 'pickup pick up locker inpost relay evri parcel', title: 'Collecting a parcel', tabs: ['Dashboard'], body: [
    'When something you bought is waiting at a locker or shop, the bell shows a collection pass.',
    ['Open it to see the QR code, the collection code and the deadline.', 'Scan it at the locker or show it at the counter.', 'Tap Collected, then pick which piece it was.']]},
  {id: 'autopilot', keys: 'automatic auto price pricing', title: 'Pip autopilot', tabs: [], body: [
    'Pip does the busywork so you don’t have to ask.',
    ['Prices: new pieces get a suggested price from what similar items actually sold for.', 'Listings: Pip drafts the title and description once there are photos.', 'Everything Pip does shows an Undo on the piece, and Pip won’t redo something you undid.'],
    'Turn each part on or off in Account → Settings → Pip autopilot.']},
  {id: 'repricing', title: 'Pieces that aren’t selling', tabs: ['Repricing'], body: [
    'Stock → Not selling shows what’s been live too long.',
    ['It shows what to drop, refresh or clear, and how much cash those pieces are holding.', 'The bell also offers a one-tap 10% drop on anything live 30 days or more. Change the price on Vinted too.']]},
  {id: 'money', keys: 'profit income earnings spending costs fees', title: 'Money: profit, expenses and reports', tabs: ['Finance', 'Activity', 'Expenses', 'Reports'], body: [
    ['Finance shows profit this month, what’s waiting to be paid out and where money went.', 'Expenses: add postage, packaging, fees or anything else you spend on the business.', 'Reports: pick a month, download a spreadsheet, or print a PDF for your records.'],
    'Profit is sale price minus what you paid, postage, packaging and fees. A piece with no cost entered is flagged so your profit isn’t overstated.']},
  {id: 'tax', keys: 'hmrc self assessment accountant', title: 'Tax', tabs: ['Reports'], body: [
    'Set up Account → Settings → Business first: sole trader or limited company.',
    ['The tax card in Reports tracks your profit against the trading allowance.', 'Download the year’s report for your accountant or your Self Assessment.'],
    'Stockroom helps you keep records. It isn’t tax advice: check anything you’re unsure of with HMRC or an accountant.']},
  {id: 'studio', title: 'Photo studio', tabs: ['Studio'], body: [
    ['Cut the piece out and put it on a clean backdrop (white, marble, linen and more) with a shadow.', 'Do one photo from the piece’s page, or a batch from Photo studio.', 'Flaw finder (Pro) checks photos for marks and wear so you can mention them before a buyer does.']]},
  {id: 'care', title: 'Customer care', tabs: ['Customer care'], body: [
    'Ready-made messages for each step of an order, from thank you to on its way. They fill in the buyer and the piece for you. Copy, tweak, paste into Vinted.']},
  {id: 'plans', keys: 'pro price cost subscription upgrade cancel', title: 'Free vs Pro', tabs: [], body: [
    ['New accounts: 21 days of Pro free, no card. When it ends you keep everything and drop to Free unless you subscribe.', 'Free: 20 new items a month, email tracking for 20 sales a month, 5 Pip price checks and 3 Buy or pass scans a day.', 'Pro: unlimited items, every sale tracked, and all of Pip (Snap to stock, Write with Pip, Tell Pip, Buy or pass, Flaw finder, cross-listing copy).'],
    'Upgrade or cancel in Account → Settings → Plan & billing.']},
  {id: 'data', title: 'Your data, backups and privacy', tabs: ['Account'], body: [
    ['Your stock lives in your own private workspace. Nobody else can see it.', 'Account → Settings → Data & backups: download a full backup any time, or restore one.', 'Your public profile only shows what you choose in Profile & privacy.', 'Anonymous stats: rounded margins, days to sell and brand names from your sales are pooled with other sellers for the public reselling stats page. Never your items, prices, buyers or name, and nothing shows until at least 10 sellers are sharing. To opt out: Account → Settings → Data & backups → switch off Anonymous stats. Your numbers are removed straight away.']]},
  {id: 'fix', title: 'Something looks wrong', tabs: [], body: [
    ['A sale didn’t appear: check Home → Vinted updates. If the email isn’t there, check your forwarding filter includes that sender and is on the inbox Vinted uses. If it is there, open the piece → Record sale.', '“Your change needs saving”: you edited on two devices. Export your changes first, then use the latest version.', 'A wrong number: open the piece and edit it. Every total updates straight away.', 'Still stuck? Ask Pip at the top of Help & guide, in your own words.']]}
];

let helpOpen = '', helpQuery = '';
const helpTopicFor = tabName => HELP_TOPICS.find(t => t.tabs.includes(tabName))?.id || 'start';
const helpText = t => [t.title, t.keys || '', ...t.body.flat()].join(' ').toLowerCase();

function helpBody(t) {
  return t.body.map(part => Array.isArray(part) ? '<ul>' + part.map(li => '<li>' + esc(li) + '</li>').join('') + '</ul>' : '<p>' + esc(part) + '</p>').join('');
}
function helpPanel() {
  const q = helpQuery.trim().toLowerCase();
  const shown = HELP_TOPICS.filter(t => !q || q.split(/\s+/).every(w => helpText(t).includes(w)));
  return '<form class="ask-pip-bar help-ask" data-ask-pip-form><input name="q" autocomplete="off" maxlength="500" placeholder="Ask Pip how to do anything…" aria-label="Ask Pip how to do something"><button type="submit" aria-label="Ask Pip">↑</button></form>' +
    '<div class="ask-pip-starters"><button type="button" data-ask-pip="Explain every feature in Stockroom">Explain every feature</button><button type="button" data-ask-pip="What should I set up first?">What should I set up first?</button></div>' +
    '<label class="help-search"><span class="sr-only">Search help</span><input type="search" data-help-search placeholder="Search, e.g. “posting” or “tax”" value="' + esc(helpQuery) + '"></label>' +
    '<div class="help-list">' + (shown.length ? shown.map(t => '<details class="help-topic" data-help-topic="' + t.id + '"' + (helpOpen === t.id || (q && shown.length <= 3) ? ' open' : '') + '><summary>' + esc(t.title) + '</summary><div class="help-body">' + helpBody(t) + '</div></details>').join('')
      : '<p class="st-foot">Nothing matches that. Try another word, or ask Pip.</p>') + '</div>';
}
if (typeof settingsSections !== 'undefined' && typeof organisedSettings === 'function') {
  settingsSections.splice(1, 0, ['help', 'Help & guide', 'How every part works']);
  if (typeof ST_PATHS !== 'undefined') ST_PATHS.help = 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01';
  const helpBase = organisedSettings;
  organisedSettings = function () {
    const html = helpBase(), at = html.indexOf('<section class="panel settings-panel st-panel" data-settings-panel="account"');
    const panel = settingsPanel('help', 'Help & guide', 'Everything Stockroom does, in plain words. Tap a topic.', helpPanel());
    return at < 0 ? html : html.slice(0, at) + panel + html.slice(at);
  };
}
function openHelp(topic) {
  helpOpen = topic || 'start'; helpQuery = '';
  if (typeof settingsSection !== 'undefined') settingsSection = 'help';
  navigate('Account'); render();
  requestAnimationFrame(() => document.querySelector('[data-help-topic="' + helpOpen + '"]')?.scrollIntoView({block: 'start', behavior: 'smooth'}));
}

document.addEventListener('input', e => {
  const box = e.target.closest('[data-help-search]');
  if (!box) return;
  helpQuery = box.value;
  const list = box.closest('[data-settings-panel="help"]')?.querySelector('.help-list');
  if (list) list.outerHTML = helpPanel().slice(helpPanel().indexOf('<div class="help-list">'));
});
document.addEventListener('toggle', e => { const d = e.target; if (d.matches?.('.help-topic') && d.open) helpOpen = d.dataset.helpTopic; }, true);
document.addEventListener('click', e => { if (e.target.closest('[data-help-open]')) openHelp(helpTopicFor(typeof tab === 'string' ? tab : '')); });

// The ? next to the bell: help for the page you're on.
(function helpButton() {
  const bell = document.getElementById('notificationBell');
  if (!bell || document.getElementById('helpButton')) return;
  const b = document.createElement('button');
  b.type = 'button'; b.id = 'helpButton'; b.className = 'notification-bell help-button'; b.dataset.helpOpen = '';
  b.setAttribute('aria-label', 'Help for this page'); b.title = 'Help';
  b.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01"/></svg>';
  bell.before(b);
})();
