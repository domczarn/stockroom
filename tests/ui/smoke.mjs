// UI smoke tests: real browser, phone and desktop, against the local dev server.
// Run: npm run build && npm run test:ui   (set CHROME_PATH if Chrome isn't at /usr/bin/google-chrome)
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';

const PORT = 4199, BASE = 'http://localhost:' + PORT + '/';
const server = spawn(process.execPath, ['scripts/dev.mjs'], {env: {...process.env, PORT: String(PORT)}, stdio: 'ignore'});
const wait = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE)).ok) break; } catch {} await wait(100); }

const browser = await chromium.launch({executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox']});
const failures = [];
async function check(name, viewport, fn) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return;   // ONLY="bump" npm run test:ui
  const context = await browser.newContext({viewport, isMobile: viewport.width < 500, hasTouch: viewport.width < 500, reducedMotion: 'reduce'});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  try {
    await page.goto(BASE, {waitUntil: 'networkidle'});
    await page.waitForFunction(() => typeof db !== 'undefined' && db && document.querySelector('#view').children.length);
    await fn(page);
    assert.deepEqual(errors, [], 'page errors');
    let overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    // A momentary overflow mid-animation that's gone half a second later isn't a layout bug.
    if (overflow > 1) { await page.waitForTimeout(500); overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); }
    const culprit = overflow > 1 ? await page.evaluate(() => { let w = null; for (const e of document.querySelectorAll('body *')) { const r = e.getBoundingClientRect(); if (r.right > innerWidth + 1 && (!w || r.right > w.r)) w = {r: r.right, n: e.tagName + '.' + e.className + '#' + e.id}; } return w ? w.n : ''; }) : '';
    assert.ok(overflow <= 1, 'page scrolls sideways by ' + overflow + 'px ' + culprit);
    console.log('ok   ' + name + ' @' + viewport.width);
  } catch (error) {
    failures.push(name + ' @' + viewport.width + ': ' + error.message);
    await page.screenshot({path: '/tmp/fail-' + name.slice(0, 20).replace(/\W+/g, '-') + '-' + viewport.width + '.png'}).catch(() => {});
    console.log('     state', await page.evaluate(() => JSON.stringify({tab, dialogs: [...document.querySelectorAll('dialog[open]')].map(d => d.id), view: document.querySelector('#view')?.firstElementChild?.className})).catch(e => String(e)));
    console.log('FAIL ' + name + ' @' + viewport.width + ': ' + error.message);
  } finally { await context.close(); }
}
const go = (page, tab) => page.evaluate(t => navigate(t), tab).then(() => page.waitForTimeout(400));

for (const viewport of [{width: 390, height: 844}, {width: 1440, height: 900}]) {
  await check('home chart', viewport, async page => {
    await page.evaluate(() => { if (startIsNew()) { const it = db.items.find(i => i.status === 'In Stock' && !i.deletedAt); db = recordSale(db, it.id, 20, todayUK()); render(); } });
    if (viewport.width <= 800) {
      await page.waitForSelector('.mh .mh-chart .mh-line', {state: 'attached'});
      await page.waitForSelector('.mh-sheet .mh-pulse .mh-pulse-cta');
      await page.click('[data-mh-range="7"]');
      await page.waitForSelector('[data-mh-range="7"][aria-pressed="true"]');
      const fits = await page.$eval('.mh-stats', el => el.scrollWidth <= el.clientWidth + 1);
      assert.ok(fits, 'stats strip overflows');
      assert.ok(await page.$('body.home-phone .mh-store'), 'store pill missing');
      return;
    }
    await page.waitForSelector('.revenue-studio .rc-svg .rc-line, .revenue-studio .rc-svg .rc-solo', {state: 'attached'});
    const svg = await page.$('.rc-svg'); const box = await svg.boundingBox();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2);
    await page.evaluate(() => document.querySelector('[data-rc-range="All"]').click());
    assert.ok(await page.$('.rc-nav'), 'timeline strip missing');
  });
  await check('stock', viewport, async page => {
    await go(page, 'Stock');
    await page.evaluate(() => { s2Stage = 'all'; render(); });
    await page.click('[data-s2-view]'); await page.waitForSelector('.s2-sheet-wrap.open');
    await page.click('[data-s2-sort="label"]');
    await page.waitForFunction(() => !document.querySelector('.s2-sheet-wrap'));
    const ids = await page.$$eval('[data-s2-id]', els => els.map(e => e.dataset.s2Id));
    assert.ok(ids.length > 1);
    assert.deepEqual(ids, [...ids].sort((a, b) => Number(a) - Number(b)), 'label sort order');
    const scrolls = await page.$eval('.s2-tabs', el => getComputedStyle(el).overflowX);
    if (viewport.width < 500) assert.ok(['auto', 'scroll'].includes(scrolls), 'stage tabs must scroll on phone');
  });
  await check('add stock sheet', viewport, async page => {
    await page.evaluate(() => openItem(null));
    await page.waitForSelector('#quickAdd[open]');
    const save = await page.$eval('#qaSave', el => { const r = el.getBoundingClientRect(); return r.height > 30 && getComputedStyle(el).display !== 'none'; });
    assert.ok(save, 'save button hidden');
  });
  await check('performance', viewport, async page => {
    await go(page, 'Buying insights');
    assert.equal(await page.$$eval('.pf-kpi', els => els.length), 6);
    for (const dim of ['type', 'delivery', 'band', 'size', 'month']) await page.click('[data-pf-dim="' + dim + '"]');
  });
  await check('reports + tax', viewport, async page => {
    await go(page, 'Reports');
    await page.waitForSelector('.tax-card');
  });
  // Test data for the growth features: stale listings, a sale awaiting postage and a sourcing trip.
  const seedGrowth = page => page.evaluate(() => {
    const ago = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
    const stock = db.items.filter(i => i.status === 'In Stock').slice(0, 3);
    [20, 45, 90].forEach((d, n) => { if (stock[n]) Object.assign(stock[n], {stage: 'Listed', listedAt: ago(d), priceChangedAt: '', price: 40, cost: 12}); });
    db.sourcingRuns = [{id: 'run1', place: 'BHF Ringwood', kind: 'Charity shop', date: ago(30), spend: 24, miles: 12, minutes: 90, notes: ''}];
    db.items.slice(0, 4).forEach(i => { i.sourcingRunId = 'run1'; });
    render();
  });
  await check('repricing coach', viewport, async page => {
    await seedGrowth(page);
    await go(page, 'Repricing');
    await page.waitForSelector('.coach-group');
    const groups = await page.$$eval('.coach-group', els => els.length);
    assert.ok(groups >= 2, 'expected nudge/drop/clear groups, got ' + groups);
    assert.ok(await page.$('[data-coach-price]'), 'no price suggestion button');
  });
  await check('sourcing trips', viewport, async page => {
    await seedGrowth(page);
    await go(page, 'Sourcing');
    await page.waitForSelector('.sourcing-bar');
    assert.ok(await page.$('table'), 'places table missing');
    await page.click('[data-run-new]');
    await page.waitForSelector('#runDialog[open] #runForm');
    const fits = await page.$eval('#runDialog', el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1; });
    assert.ok(fits, 'trip dialog overflows');
  });
  await check('hmrc tracker', viewport, async page => {
    await go(page, 'Reports');
    await page.waitForSelector('.hmrc-card .hmrc-row');
  });
  await check('ship-by deadline', viewport, async page => {
    const by = await page.evaluate(() => [shipDeadline('2026-11-20'), shipDeadline('2026-12-22')]);
    assert.deepEqual(by, ['2026-11-27', '2026-12-31'], 'Fri + 5 working days, and skipping Christmas bank holidays');
  });
  await check('courier emails mark posted + delivered', viewport, async page => {
    const out = await page.evaluate(() => {
      const stock = db.items.find(i => i.status === 'In Stock' && !i.deletedAt);
      let data = recordSale(db, stock.id, 20, todayUK());
      const sold = data.items.find(i => i.id === stock.id);
      const label = auApply({type: 'label', title: sold.name, tracking: 'JJD0002212127199444', labelMedia: '/api/media/x/123e4567-e89b-12d3-a456-426614174000', date: todayUK()}, sold, data);
      data = label.next;
      const qr = auTrackingApply({type: 'qr', tracking: 'JJD0002212127199444', qrMedia: '/api/media/x/223e4567-e89b-12d3-a456-426614174000', code: '245 824 706', date: todayUK()}, data); data = qr.next;
      const posted = auTrackingApply({type: 'posted', tracking: 'JJD0002212127199444', carrier: 'InPost', date: todayUK()}, data); data = posted.next;
      const stranger = auTrackingApply({type: 'posted', tracking: 'H00IAA0000000000', date: todayUK()}, data);
      const delivered = auTrackingApply({type: 'parcel-delivered', tracking: 'JJD0002212127199444', date: todayUK()}, data); data = delivered.next;
      const item = data.items.find(i => i.id === sold.id);
      db = data; render();
      return [item.shipCarrier, !!item.shipQr, item.shipCode, tradeStatus(lastTrade(data, sold.id)), !!item.shipDeliveredAt, stranger === null, !!document.querySelector('.ship-way-row')].join('|');
    });
    assert.equal(out, 'InPost|true|245 824 706|Posted|true|true|true', out);
  });
  await check('money chart: 7D, 30D and 90D agree', viewport, async page => {
    const out = await page.evaluate(() => {
      const today = todayUK(), rows = [{kind: 'Sale', date: today, revenue: 20}, {kind: 'Sale', date: new Date(Date.parse(today) - 10 * 864e5).toISOString().slice(0, 10), revenue: 30}, {kind: 'Expense', date: today, revenue: 0, expense: 5}];
      const end = n => mhSeries(rows, n, today).at(-1).v;
      return [end(30), end(90), mhSeries(rows, 7, today).at(-1).v].join('|');
    });
    assert.equal(out, '50|50|20', out);
  });
  if (viewport.width < 500) await check('home profit is the same at 30D and 90D', viewport, async page => {
    const out = await page.evaluate(() => {
      const old = new Date(Date.parse(todayUK()) - 50 * 864e5).toISOString().slice(0, 10);
      db = {...db, expenses: [...db.expenses, ['Mailing bags', 9.98, 'Packaging', null, old, '']]};
      const read = r => { mhRange = r; render(); return document.querySelectorAll('.mh-stat b')[2].textContent; };
      return [read(30), read(90)];
    });
    assert.equal(out[0], out[1], 'profit 30D ' + out[0] + ' vs 90D ' + out[1]);
  });
  await check('sold + label + QR in the same minute all apply', viewport, async page => {
    const out = await page.evaluate(async w => {
      const item = db.items.find(i => i.status === 'In Stock' && !i.deletedAt);
      const day = todayUK(), t = n => day + 'T16:3' + n + ':00.000Z', title = 'Light Blue Jeans | Size W32 #' + item.id, tr = 'JJD0002212128' + String(w).padStart(6, '0');
      // Newest first, like the server sends them; label and QR share a timestamp.
      personalGmail = {connection: {receipts: [
        {id: 'lbl' + w, receivedAt: t(8), event: {type: 'label', title, tracking: tr, labelMedia: '/api/media/' + encodeURIComponent(account.id) + '/123e4567-e89b-12d3-a456-426614174000', date: day}},
        {id: 'qr' + w, receivedAt: t(8), courier: 'relay.vinted.com', event: {type: 'qr', tracking: tr, qrMedia: '/api/media/' + encodeURIComponent(account.id) + '/223e4567-e89b-12d3-a456-426614174000', code: '1 2 3', carrier: 'InPost', date: day}},
        {id: 'sold' + w, receivedAt: t(7), event: {type: 'sold', title, amount: 5.75, date: day}}]}};
      auDone.clear(); auSignature = '';
      window.__dbg = [!!account, isReadOnly(), !!document.getElementById('pipUpdates'), auBusy, JSON.stringify(auRank(title, auCandidates({type: 'sold', title, amount: 5.75}, db)).slice(0, 2).map(r => [r.item.id, r.score]))];
      const warn = console.warn; let warned = ''; console.warn = (...a) => { warned += a.map(String).join(' '); };
      await auRun();
      console.warn = warn; window.__dbg.push('warn:' + warned, 'sig:' + auSignature);
      document.getElementById('pipUpdates')?.remove();
      const now = db.items.find(i => i.id === item.id);
      return [now.status, now.shipTracking, !!now.shipQr, !!now.shipLabel].join('|') + ' dbg ' + window.__dbg.join(',');
    }, viewport.width);
    assert.match(out.split(' dbg ')[0], /^Sold\|JJD0002212128\d{6}\|true\|true$/, out);
  });
  await check('eBay and Depop emails: Depop sale brings its label, eBay purchase asks in the bell, delivery marks it arrived', viewport, async page => {
    const out = await page.evaluate(async w => {
      const item = db.items.find(i => i.status === 'In Stock' && !i.deletedAt && !i.shipTracking);
      const day = todayUK(), media = n => '/api/media/' + encodeURIComponent(account.id) + '/' + n + '23e4567-e89b-12d3-a456-426614174000';
      const order = '05-15486-' + String(70000 + w).slice(-5);
      personalGmail = {connection: {receipts: [
        {id: 'dp' + w, receivedAt: day + 'T10:00:00.000Z', event: {type: 'sold', title: item.name + ' #' + item.id, amount: 21, platform: 'Depop', buyer: 'ponte290', date: day, labelMedia: media(4), qrMedia: media(5), tracking: 'H01AB2345678901' + w}},
        {id: 'eb' + w, receivedAt: day + 'T09:00:00.000Z', category: 'Purchase', event: {type: 'bought', title: 'Ralph Lauren cable knit jumper navy L', amount: 18.5, orderId: order, seller: 'eagle.16', platform: 'eBay', date: day, listingUrl: 'https://www.ebay.co.uk/itm/168884836529'}}]}};
      auDone.clear(); auSignature = '';
      await auRun();
      document.getElementById('pipUpdates')?.remove();
      const sold = db.items.find(i => i.id === item.id);
      const entry = ibEntries().find(e => e.id === 'bought:eb' + w);
      const stillThere = !!entry && !db.items.some(i => i.sourceOrderId === order);
      await auBoughtAdd('eb' + w);
      const added = db.items.find(i => i.sourceOrderId === order);
      const arriving = stockWorkflow(added);
      personalGmail.connection.receipts.unshift({id: 'ebd' + w, receivedAt: day + 'T12:00:00.000Z', event: {type: 'delivered', title: '32GB', orderId: order, platform: 'eBay', date: day}});
      auSignature = '';
      await auRun();
      document.getElementById('pipUpdates')?.remove();
      return {sold: [sold.status, lastTrade(db, sold.id).platform, !!sold.shipLabel, !!sold.shipQr, sold.shipCarrier].join('|'), entry: entry?.title, stillThere,
        added: [added.name, added.cost, added.boughtOn, arriving].join('|'), received: !!db.items.find(i => i.id === added.id).receivedAt, gone: !ibEntries().some(e => e.id === 'bought:eb' + w)};
    }, viewport.width);
    assert.equal(out.sold, 'Sold|Depop|true|true|Evri');
    assert.equal(out.entry, 'Bought on eBay: Ralph Lauren cable knit jumper navy L');
    assert.ok(out.stillThere, 'nothing added until you say so');
    assert.equal(out.added, 'Ralph Lauren cable knit jumper navy L|18.5|eBay|arriving');
    assert.ok(out.received, 'eBay delivered email marks it arrived');
    assert.ok(out.gone, 'bell entry cleared');
  });
  await check('growth: Chrome card on a computer, promo banner, invite friends, menu link', viewport, async page => {
    await page.route('**/api/referrals', route => route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({code: 'abcd2345', link: 'https://stockroom.bookednpaid.com/?ref=abcd2345', joined: 3, paid: 1, months: 1, bonusUntil: null, days: 30})}));
    await page.evaluate(() => { try { localStorage.removeItem('sr-ext-card-hidden'); localStorage.removeItem('sr-has-ext'); } catch {}
      account.promo = {title: 'Black Friday', text: 'Half price Pro for 3 months.', code: 'BF50', percent: 50, months: 3, ends: new Date(Date.now() + 3 * 864e5).toISOString(), auto: false};
      account.__plan = account.plan; account.plan = 'free'; navigate('Dashboard'); render(); });
    await page.waitForSelector('.promo-card');
    assert.match(await page.textContent('.promo-card'), /Ends in 3 days[\s\S]*Black Friday[\s\S]*BF50/);
    const desk = viewport.width >= 900;
    assert.equal(!!(await page.$('.ext-card')), desk, 'Chrome card only on a computer');
    if (desk) {
      assert.match(await page.getAttribute('.ext-card .ext-go', 'href'), /chromewebstore/);
      await page.click('.ext-card [data-ext-hide]');
      await page.evaluate(() => render());
      assert.equal(await page.$('.ext-card'), null, 'stays hidden');
    }
    await page.click('.promo-card [data-promo-hide]');
    await page.evaluate(() => render());
    assert.equal(await page.$('.promo-card'), null);
    assert.ok(await page.$('.menu-links [data-menu-ext]'), 'menu link');
    await page.evaluate(() => { settingsSection = 'invite'; navigate('Account'); render(); });
    await page.waitForSelector('#refBox .ref-link input');
    assert.match(await page.inputValue('#refBox .ref-link input'), /\?ref=abcd2345$/);
    assert.match(await page.textContent('#refBox .ref-stats'), /3\s*joined/);
    await page.evaluate(() => { account.plan = account.__plan; delete account.promo; navigate('Dashboard'); render(); });
  });
  await check('bulk: drop price, mark arrived, listed and posted in one tap each, with undo', viewport, async page => {
    const out = await page.evaluate(async () => {
      const day = todayUK();
      const next = cloneWorkspace(db), base = Math.max(0, ...next.items.map(i => Number(i.id) || 0)) + 1, id = n => String(base + n).padStart(4, '0');
      next.items.push({id: id(0), name: 'Bulk A', cost: 4, price: 20, status: 'In Stock', photos: [], stage: 'Listed', listedAt: day, purchasedAt: day},
        {id: id(1), name: 'Bulk B', cost: 4, price: 15, status: 'In Stock', photos: [], stage: 'Awaiting delivery', purchasedAt: day},
        {id: id(2), name: 'Bulk C', cost: 4, price: 12, status: 'In Stock', photos: [], stage: 'Ready to photograph', receivedAt: day, purchasedAt: day});
      await persist(next);
      let after = recordSale(cloneWorkspace(db), id(2), 18, day); await persist(after);
      const sold = [id(2)];
      selectingStock = true; selectedStock.clear(); [id(0), id(1)].forEach(x => selectedStock.add(x)); navigate('Stock'); render(); refreshStockSelection();
      const buttons = [...document.querySelectorAll('#stockSelection [data-bulk]')].map(b => b.dataset.bulk);
      await bulkQuick('drop10', selectedItems());
      const dropped = db.items.find(i => i.id === id(0)).price;
      selectedStock.add(id(1)); await bulkQuick('arrived', selectedItems());
      const arrived = !!db.items.find(i => i.id === id(1)).receivedAt;
      selectedStock.add(sold[0]); await bulkQuick('posted', selectedItems());
      const posted = !!lastTrade(db, sold[0]).postedAt;
      document.querySelector('.undo-toast button')?.click(); await new Promise(r => setTimeout(r, 300));
      const undone = !lastTrade(db, sold[0]).postedAt;
      selectingStock = false; selectedStock.clear(); render();
      return {buttons, dropped, arrived, posted, undone};
    });
    assert.ok(out.buttons.includes('drop10') && out.buttons.includes('arrived'), out.buttons.join());
    assert.equal(out.dropped, 18);
    assert.ok(out.arrived); assert.ok(out.posted); assert.ok(out.undone, 'undo puts it back');
  });
  await check('Vinted bump invoices land in expenses once', viewport, async page => {
    const out = await page.evaluate(async w => {
      const day = todayUK(), before = db.expenses.length;
      personalGmail = {connection: {receipts: [
        {id: 'bumpa' + w, receivedAt: day + 'T15:15:00.000Z', category: 'Expense', event: {type: 'fee', title: 'Vinted bump: 1 item, 7 days ' + w, amount: 4.4, date: day}},
        {id: 'bumpb' + w, receivedAt: day + 'T15:13:00.000Z', category: 'Expense', event: {type: 'fee', title: 'Vinted bump: 1 item, 3 days ' + w, amount: 1.25, date: day}}]}};
      auDone.clear(); auSignature = '';
      await auRun();
      const panel = document.getElementById('pipUpdates')?.textContent || '';
      document.getElementById('pipUpdates')?.remove();
      auDone.clear(); auSignature = '';
      await auRun();   // second run (another device): nothing doubles up
      document.getElementById('pipUpdates')?.remove();
      const added = db.expenses.slice(before);
      return {count: added.length, rows: added.map(r => [r[0], r[1], r[2]]), panel: /Expenses/.test(panel) && /£5\.65/.test(panel)};
    }, viewport.width);
    assert.equal(out.count, 2);
    assert.deepEqual(out.rows.map(r => r[2]), ['Promotion', 'Promotion']);
    assert.deepEqual(out.rows.map(r => r[1]).sort(), [1.25, 4.4]);
    assert.ok(out.panel, 'summary shows the expense total');
  });
  await check('tax card says how much to put aside', viewport, async page => {
    await page.evaluate(() => { try { localStorage.removeItem('stockroom-other-income'); } catch {} navigate('Reports'); render(); });
    await page.waitForSelector('.tax-aside [data-tax-other]');
    await page.fill('[data-tax-other]', '24000');
    await page.waitForFunction(() => document.querySelector('.tax-aside-big'));
    const out = await page.evaluate(() => ({text: document.querySelector('.tax-aside').textContent, overflow: document.documentElement.scrollWidth > innerWidth + 1,
      maths: [taxToPutAside(5000, 24000).total, taxToPutAside(20000, 0).total, taxToPutAside(5000, 48000).total]}));
    assert.match(out.text, /£/);
    assert.deepEqual(out.maths, [1000, 1931.8, 1546]);
    assert.equal(out.overflow, false, 'page scrolls sideways');
    await page.locator('.tax-aside').screenshot({path: '/tmp/tax-' + viewport.width + '.png'}).catch(() => {});
  });
  await check('tax print is a clean document and CSVs are spreadsheet-ready', viewport, async page => {
    await page.evaluate(() => { window.print = () => {}; navigate('Reports'); render(); });
    await page.click('[data-tax-print]');
    await page.waitForSelector('#printDoc h1', {state: 'attached'});
    await page.emulateMedia({media: 'print'});
    const shown = await page.evaluate(() => ({doc: getComputedStyle(document.getElementById('printDoc')).display, app: [...document.body.children].filter(el => el.id !== 'printDoc' && getComputedStyle(el).display !== 'none').length, title: document.querySelector('#printDoc h1').textContent}));
    await page.emulateMedia({media: 'screen'});
    assert.equal(shown.doc, 'block'); assert.equal(shown.app, 0, 'only the document prints'); assert.equal(shown.title, 'Self Assessment summary');
    const csv = await page.evaluate(async () => {
      let blob = null; const orig = URL.createObjectURL; URL.createObjectURL = b => { blob = b; return 'blob:x'; };
      HTMLAnchorElement.prototype.click = function () {};
      document.querySelector('[data-tax-csv]').click();
      URL.createObjectURL = orig;
      if (!blob) return '';
      const bytes = new Uint8Array(await blob.arrayBuffer());   // text() would drop the BOM
      return (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF ? 'BOM:' : '') + new TextDecoder().decode(bytes.slice(3));
    });
    assert.ok(csv.startsWith('BOM:Date,Type,Description,Sales (GBP)'), csv.slice(0, 80));
    assert.match(csv, /\r\nTOTAL,/);
    assert.doesNotMatch(csv, /£/);
  });
  await check('business settings switch between sole trader and company', viewport, async page => {
    await page.evaluate(() => { settingsSection = 'business'; navigate('Account'); render(); });
    await page.waitForSelector('#businessForm');
    const soleHidden = await page.evaluate(() => [...document.querySelectorAll('#businessForm [data-biz-only=ltd]')].every(el => el.hidden));
    assert.ok(soleHidden, 'company-only fields hidden for a sole trader');
    await page.click('[data-biz-structure=ltd]');
    await page.fill('#businessForm [name=name]', 'Test Co Ltd');
    await page.fill('#businessForm [name=companyNumber]', '12345678');
    assert.equal(await page.inputValue('#businessForm [name=taxPot]'), '19', 'company default tax pot');
    await page.click('#businessSave');
    await page.waitForFunction(() => db.business?.structure === 'ltd' && !cloudSaving);
    const out = await page.evaluate(() => { navigate('Reports'); render(); return {company: !!document.querySelector('.tax-company'), sa: !!document.querySelector('.tax-aside'), overflow: document.documentElement.scrollWidth > innerWidth + 1}; });
    assert.ok(out.company && !out.sa, 'companies see the company card, not Self Assessment');
    assert.equal(out.overflow, false);
    await page.evaluate(async () => { const next = cloneWorkspace(db); delete next.business; await persist(next); });   // back to sole trader for other checks
  });
  await check('item form has where bought, paid by and receipt', viewport, async page => {
    const out = await page.evaluate(() => { navigate('Stock'); render(); openItem(db.items.find(i => !i.deletedAt)); const f = $('form');
      return {sources: f.elements.purchaseSource.options.length, paid: [...f.elements.paidBy.options].map(o => o.textContent), receipt: !!f.querySelector('[data-receipt-for=item] [data-receipt-input]')}; });
    assert.ok(out.sources > 5);
    assert.deepEqual(out.paid, ['Not recorded', 'Business account', 'Personal']);
    assert.ok(out.receipt);
    await page.evaluate(() => $('modal').close());
  });
  await check('finance overview: periods, month picker, no sideways scroll', viewport, async page => {
    await page.evaluate(() => { const it = db.items.find(i => i.status === 'In Stock' && !i.deletedAt); if (it && !(db.trades || []).length) db = recordSale(db, it.id, 25, todayUK()); });
    await page.click('nav [data-tab="Finance"]');
    await page.waitForSelector('.fin .fin-big');
    assert.equal(await page.evaluate(() => document.querySelector('.subnav [aria-current=page]')?.textContent), 'Overview');
    const bars = await page.$$('.fin-chart [data-fin-month]');
    assert.ok(bars.length >= 1, 'month bars are tappable');
    await bars[0].click();
    await page.waitForFunction(() => document.querySelector('.fin-chart [data-fin-month][aria-pressed=true]'));
    await page.click('[data-fin-period=tax]');
    await page.waitForFunction(() => /tax year/.test(document.querySelector('.fin-hero .fin-eyebrow').textContent));
    await page.click('[data-fin-period=all]');
    await page.waitForFunction(() => /all time/.test(document.querySelector('.fin-hero .fin-eyebrow').textContent));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.click('[data-fin-period=month]');
  });
  await check('Stock tab: stages, View sheet, hold for actions, no classic tab', viewport, async page => {
    await page.evaluate(() => { localStorage.setItem('stockroom-stock-v2', 'off'); navigate('Stock'); render(); });   // an old "classic" choice is ignored now
    await page.waitForSelector('.s2 .s2-grid, .s2 .s2-list, .s2 .s2-empty');
    const tiles = await page.evaluate(() => ({tiles: document.querySelectorAll('.s2-tile, .s2-row').length, heading: !!document.querySelector('.stock-page-heading'), overflow: document.documentElement.scrollWidth > innerWidth + 1}));
    assert.ok(tiles.tiles > 0, 'photos show'); assert.equal(tiles.heading, false, 'no classic heading'); assert.equal(tiles.overflow, false);
    await page.click('.s2-tile .s2-open, .s2-row .s2-open');
    await page.waitForSelector('.s2-item.open .s2-item-title');
    const itemPage = await page.evaluate(() => ({money: document.querySelectorAll('.s2-money > *').length, steps: document.querySelectorAll('.s2-journey li').length, overflow: document.querySelector('.s2-item-scroll').scrollWidth > innerWidth + 1}));
    assert.equal(itemPage.money, 3); assert.equal(itemPage.steps, 6); assert.equal(itemPage.overflow, false);
    await page.click('.s2-item [data-s2-item-more]');
    await page.waitForSelector('.s2-sheet .s2-act');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.s2-sheet-wrap'));
    await page.click('[data-s2-item-close]');
    await page.waitForFunction(() => !document.querySelector('.s2-item'));
    await page.click('[data-s2-stage=tolist]');
    await page.waitForFunction(() => document.querySelector('[data-s2-stage=tolist]')?.getAttribute('aria-pressed') === 'true');
    await page.click('[data-s2-view]');
    await page.waitForSelector('.s2-sheet-wrap.open');
    await page.click('[data-s2-layout=list]');
    await page.waitForSelector('.s2-list');
    await page.waitForFunction(() => !document.querySelector('.s2-sheet-wrap'));
    const row = await page.$('.s2-row'); const box = await row.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.up();
    await page.waitForSelector('.s2-sheet .s2-act');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.s2-sheet-wrap'));
    await page.click('[data-s2-view]'); await page.waitForSelector('.s2-sheet-wrap.open');
    await page.click('[data-s2-layout=grid]');
    await page.waitForFunction(() => !document.querySelector('.s2-sheet-wrap'));
    await page.click('[data-s2-view]'); await page.waitForSelector('.s2-sheet-wrap.open');
    assert.equal(await page.$('[data-s2-classic]'), null, 'no switch back to a second Stock tab');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.s2-sheet-wrap'));
  });
  await check('delete has undo, offline is explained', viewport, async page => {
    await go(page, 'Stock');
    const id = await page.evaluate(() => db.items.find(i => i.status === 'In Stock' && !i.deletedAt).id);
    await page.evaluate(id => { const d = document.getElementById('stockDeleteDialog'); d.dataset.stockId = id; d.showModal(); }, id);
    await page.click('#confirmStockDelete');
    await page.waitForSelector('.undo-toast.show button');
    await page.click('.undo-toast button');
    await page.waitForFunction(id => !db.items.find(i => i.id === id).deletedAt, id);
    await page.context().setOffline(true);
    await page.waitForSelector('#offlineBar');
    await page.context().setOffline(false);
    await page.waitForFunction(() => !document.getElementById('offlineBar'));
  });
  await check('add stock with taps only', viewport, async page => {
    await page.evaluate(() => openQuickAdd());
    const count = await page.evaluate(() => db.items.length);
    for (const sel of ['[data-qa-pick="brand"] [data-v="Nike"]', '[data-qa-pick="garment"] [data-v="Windbreaker"]', '[data-qa-pick="size"] [data-v="M"]', '[data-qa-pick="color"] [data-v="Black"]', '[data-qa-money="cost"] [data-v="8"]', '[data-qa-date] [data-d="1"]']) await page.click('#quickAdd ' + sel);
    await page.click('#qaSave');
    await page.waitForFunction(c => db.items.length === c + 1, count);
    const it = await page.evaluate(() => { const i = db.items.at(-1); return [i.name, i.cost, i.size].join('|'); });
    assert.equal(it, 'Black Nike Windbreaker|8|M');
  });
  await check('add stock: type freely, suggestions narrow down', viewport, async page => {
    await page.evaluate(() => openQuickAdd());
    await page.fill('#quickAdd [data-qa-pick="brand"] input', 'nik');
    const shown = await page.evaluate(() => [...document.querySelectorAll('#quickAdd [data-qa-pick="brand"] [data-v]')].filter(b => !b.hidden).map(b => b.dataset.v));
    assert.deepEqual(shown, ['Nike']);
    await page.fill('#quickAdd [data-qa-pick="brand"] input', 'Arc\'teryx');
    await page.fill('#quickAdd [data-qa-pick="garment"] input', 'Shell Jacket');
    await page.click('#quickAdd [data-qa-money="cost"] [data-v="12"]');
    const count = await page.evaluate(() => db.items.length);
    await page.click('#qaSave');
    await page.waitForFunction(c => db.items.length === c + 1, count);
    assert.equal(await page.evaluate(() => db.items.at(-1).name), "Arc'teryx Shell Jacket");
  });
  await check('mark as posted is one tap with undo', viewport, async page => {
    const id = await page.evaluate(() => { const item = db.items.find(i => i.status === 'In Stock' && !i.deletedAt); db = recordSale(db, item.id, 20, todayUK()); render(); return item.id; });
    await page.evaluate(id => { const b = document.createElement('button'); b.dataset.trade = 'post'; b.dataset.stockId = id; b.id = 'testPost'; document.body.append(b); }, id);
    await page.evaluate(() => document.getElementById('testPost').click());
    await page.waitForFunction(id => tradeStatus(lastTrade(db, id)) === 'Posted', id);
    assert.equal(await page.evaluate(() => !!document.getElementById('tradeDialog')?.open), false, 'no order form opened');
    await page.click('.undo-toast button');
    await page.waitForFunction(id => tradeStatus(lastTrade(db, id)) === 'Sold', id);
  });
  await check('24H chart: hourly, with touch details', viewport, async page => {
    const out = await page.evaluate(() => {
      const now = Date.now(), rows = [{kind: 'Sale', date: todayUK(), time: new Date(now - 5 * 36e5).toISOString(), revenue: 40, cost: 10}, {kind: 'Sale', date: '2001-01-01', time: '2001-01-01T10:00:00Z', revenue: 99, cost: 1}];
      const pts = mhSeries(rows, 1, todayUK(), now);
      const hit = pts.findIndex(p => p.rev === 40);
      return [pts.length, hit, pts.at(-1).v, pts[hit].n].join('|');
    });
    assert.equal(out, '24|18|40|1', out);
    if (viewport.width < 500) {
      await go(page, 'Dashboard');
    await page.evaluate(() => { if (startIsNew()) { const it = db.items.find(i => i.status === 'In Stock' && !i.deletedAt); db = recordSale(db, it.id, 20, todayUK()); render(); } });
      await page.evaluate(() => { mhRange = 1; rc.range = '24H'; render(); });
      assert.match(await page.textContent('.mh-range-note'), /Last 24 hours/);
      await page.locator('.mh-chart-wrap').scrollIntoViewIfNeeded();
      const box = await page.locator('.mh-chart-wrap').boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + 60); await page.mouse.down();
      await page.waitForSelector('.mh-tip:not([hidden])');
      assert.match(await page.textContent('.mh-tip'), /Revenue.*Profit.*Sales/s);
      await page.mouse.up();
      await page.evaluate(() => { mhRange = 30; rc.range = '1M'; render(); });
    } else {
      await page.evaluate(() => { rc.range = '24H'; render(); });
      assert.match(await page.textContent('.rc-eyebrow'), /Last 24 hours/);
      await page.evaluate(() => { rc.range = '1M'; render(); });
    }
  });
  if (viewport.width < 500) await check('phone and web Home numbers match for every range', viewport, async page => {
    await go(page, 'Dashboard');
    const out = await page.evaluate(() => {
      // An expense today must not make them disagree.
      db = {...db, expenses: [...db.expenses, ['Mailing bags', 4.5, 'Packaging', null, todayUK(), '']]};
      const res = [];
      for (const r of [1, 7, 30, 90]) {
        mhRange = r; rc.range = MH_TO_RC[r]; render();
        const phone = [...document.querySelectorAll('.mh-stat b')].slice(1).map(b => b.textContent);
        const t = rcModel(accountingRows(db), todayUK()).total;
        const web = [gbp(t.revenue), gbp(t.profit), String(t.sold)];
        res.push(r + ':' + (JSON.stringify(phone) === JSON.stringify(web) ? 'ok' : JSON.stringify({phone, web})));
      }
      mhRange = 30; rc.range = '1M'; render();
      return res.join(' ');
    });
    assert.equal(out, '1:ok 7:ok 30:ok 90:ok', out);
  });
  await check('admin dashboard: every tab renders, range switches, broadcast counts people', viewport, async page => {
    await page.evaluate(async () => { navigate('Admin'); render(); });
    await page.waitForFunction(() => typeof adminData !== 'undefined' && adminData.overview && adminData.dash, null, {timeout: 20000});
    for (const t of ['overview', 'money', 'members', 'pip', 'ops', 'broadcast', 'invite', 'activity', 'settings']) {
      await page.click('[data-adm-tab="' + t + '"]');
      await page.waitForFunction(k => adminTab === k && document.querySelector('.adm-body'), t);
      const text = await page.textContent('.adm-body');
      assert.ok(text.trim().length > (t === 'activity' ? 0 : 40), t + ' is empty');
      assert.ok(!/undefined|NaN|\[object/.test(text), t + ' shows a broken value: ' + (text.match(/.{0,30}(undefined|NaN|\[object).{0,30}/) || [''])[0]);
    }
    await page.click('[data-adm-tab="money"]');
    await page.click('[data-adm-days="7"]');
    await page.waitForFunction(() => adminData.dash?.days === 7 && document.querySelector('[data-adm-days="7"][aria-pressed="true"]'));
    assert.ok(await page.$('.adm-chart svg rect'));
    await page.click('[data-adm-tab="broadcast"]');
    await page.waitForFunction(() => /\d+\s+(people|person)/.test(document.querySelector('.adm-bc-count')?.textContent || ''));
    await page.selectOption('#admBcSegment', 'pro');
    await page.waitForFunction(() => /\d+\s+(people|person)/.test(document.querySelector('.adm-bc-count')?.textContent || '') && adminBroadcast.segment === 'pro');
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 1, 'no sideways scroll: ' + wide);
    await page.evaluate(() => { navigate('Dashboard'); render(); });
  });
  await check('admin and studio load on first open; hooks keep typing focus', viewport, async page => {
    // (The admin console preloads in the background for admins only; members never download it.)
    assert.equal(await page.evaluate(() => typeof studioView), 'undefined');
    await page.evaluate(() => { navigate('Studio'); render(); });
    await page.waitForFunction(() => typeof studioView === 'function' && !document.querySelector('.lazy-loading'));
    // A re-render while typing in a field keeps focus and cursor.
    const kept = await page.evaluate(() => {
      navigate('Stock'); render();
      const input = document.querySelector('#view input[type="search"], #view input[id]');
      if (!input || !input.id) return 'no-input';
      input.focus(); input.value = 'nike'; input.setSelectionRange(2, 2);
      render();
      const now = document.getElementById(input.id);
      return document.activeElement === now ? 'kept' : 'lost';
    });
    assert.ok(['kept', 'no-input'].includes(kept), kept);
  });
  await check('HMRC reporting counter and Home nudge', viewport, async page => {
    const out = await page.evaluate(() => {
      const saved = db, year = todayUK().slice(0, 4);
      db = {...db, sales: Array.from({length: 31}, (_, i) => ['Thing ' + i, 20, 0, 5, year + '-01-' + String(1 + (i % 28)).padStart(2, '0')])};
      const r = reportingStatus();
      navigate('Dashboard'); render();
      const nudge = document.querySelector('.hmrc-nudge')?.textContent || '';
      navigate('Reports'); render();
      const card = document.querySelector('.hmrc-card h2')?.textContent || '';
      db = saved; navigate('Dashboard'); render();
      return {sales: r.sales, reported: r.reported, nudge, card};
    });
    assert.ok(out.sales >= 31 && out.reported, JSON.stringify(out));
    assert.match(out.nudge, /report your \d{4} sales to HMRC/);
    assert.match(out.card, /HMRC platform reporting/);
  });
  await check('warns before the account gets full', viewport, async page => {
    const msgs = await page.evaluate(() => { const seen = []; const t = toast; toast = m => seen.push(m); storageWarning.shown = 0; storageWarning(0.5); storageWarning(0.8); storageWarning(0.81); storageWarning(0.93); toast = t; return seen; });
    assert.equal(msgs.length, 2);
    assert.match(msgs[0], /80% full/);
    assert.match(msgs[1], /93% full/);
  });
  await check('getting started never shows once you have sales; no change % on the chart', viewport, async page => {
    const out = await page.evaluate(() => {
      navigate('Dashboard'); render();
      if (startIsNew()) { const it = db.items.find(i => i.status === 'In Stock' && !i.deletedAt); db = recordSale(db, it.id, 20, todayUK()); }
      // Some steps still undone (no Gmail, items without photos) must not bring it back.
      render();
      return {card: !!document.querySelector('.start-card'), deltas: document.querySelectorAll('.mh-delta,.rc-delta').length};
    });
    assert.deepEqual(out, {card: false, deltas: 0});
  });
  await check('waiting animation and pull to refresh on any tab', viewport, async page => {
    const loader = await page.evaluate(() => { const box = document.createElement('div'); box.innerHTML = srWait(['A', 'B']); document.body.append(box);
      const ok = !!box.querySelector('.sr-wait-stage img') && box.querySelectorAll('.sr-wait-lines span').length === 2; box.remove();
      return ok && !document.querySelector('#view .lazy-loading p'); });
    assert.ok(loader);
    if (viewport.width > 500) return;   // pull to refresh is a touch gesture
    const spun = await page.evaluate(async () => {
      navigate('Stock'); render(); window.scrollTo(0, 0);
      const target = document.querySelector('#view h1, #view h2, #view') ;
      const touch = y => new Touch({identifier: 1, target, clientX: 180, clientY: y});
      window.dispatchEvent(new TouchEvent('touchstart', {touches: [touch(120)], bubbles: true}));
      target.dispatchEvent(new TouchEvent('touchstart', {touches: [touch(120)], bubbles: true}));
      window.dispatchEvent(new TouchEvent('touchmove', {touches: [touch(320)], bubbles: true}));
      window.dispatchEvent(new TouchEvent('touchend', {touches: [], bubbles: true}));
      const ptr = document.querySelector('.ptr');
      const spinning = ptr.classList.contains('spin');
      for (let i = 0; i < 50 && ptr.classList.contains('spin'); i++) await new Promise(r => setTimeout(r, 100));
      return {spinning, done: !ptr.classList.contains('spin')};
    });
    assert.deepEqual(spun, {spinning: true, done: true});
  });
  await check('chart range buttons morph the chart instead of rebuilding the screen', viewport, async page => {
    const out = await page.evaluate(async () => {
      navigate('Dashboard'); render();
      if (startIsNew()) { const it = db.items.find(i => i.status === 'In Stock' && !i.deletedAt); db = recordSale(db, it.id, 20, todayUK()); render(); }
      const phone = !!document.querySelector('#view .mh');
      const marker = phone ? document.querySelector('#view .mh') : document.querySelector('#financeChart .revenue-studio')?.parentElement?.parentElement || document.getElementById('view');
      const view = document.getElementById('view').firstElementChild;
      const btn = phone ? document.querySelector('[data-mh-range="7"]') : document.querySelector('[data-rc-range]:not([aria-pressed="true"])');
      btn.click();
      await new Promise(r => setTimeout(r, 700));
      return {
        sameScreen: document.getElementById('view').firstElementChild === view,
        pressed: btn.getAttribute('aria-pressed') === 'true' || btn.classList.contains('on') || !!btn.closest('[aria-pressed="true"]'),
        line: !!document.querySelector('.mh-line, .rc-line'),
        swapped: !!document.querySelector('.sr-swapped'),
      };
    });
    assert.equal(out.sameScreen, true, 'screen was rebuilt');
    assert.ok(out.line && out.swapped, JSON.stringify(out));
  });
  await check('email forwarding setup: choice, address, Gmail code', viewport, async page => {
    const out = await page.evaluate(async () => {
      const saved = personalGmail;
      tab = 'Vinted updates'; render();
      await new Promise(r => setTimeout(r, 300));   // let the screen's own Gmail load finish first
      personalGmail = {available: true, forwarding: true, url: location.origin, connection: null};
      renderGmail();
      const choice = [...document.querySelectorAll('.fwd-option b')].map(x => x.textContent);
      personalGmail = {available: true, forwarding: true, url: location.origin, connection: {mode: 'forward', address: 'k3j4h5g6f7d8s9a0@in.stockroom.test', filter: 'from:(no-reply@vinted.co.uk OR @evri.com)', confirm: {code: '738201934'}, state: 'waiting', receipts: [], alerts: true, enabled: true, days: 30}};
      renderGmail();
      const res = {choice, address: document.querySelector('.fwd-copy code')?.textContent, code: document.querySelector('.fwd-code b')?.textContent, overflow: document.documentElement.scrollWidth > innerWidth + 1};
      personalGmail = saved; navigate('Dashboard'); render();
      return res;
    });
    assert.deepEqual(out.choice, ['Forward your emails (recommended)', 'Connect Gmail']);
    assert.equal(out.address, 'k3j4h5g6f7d8s9a0@in.stockroom.test');
    assert.equal(out.code, '738201934');
    assert.equal(out.overflow, false, 'page scrolls sideways');
  });
  await check('first email sync reveal adds past sales in one tap', viewport, async page => {
    const out = await page.evaluate(async () => {
      const savedDb = db, savedGmail = personalGmail;
      db = {...cloneWorkspace(db), trades: []};
      db.items = db.items.filter(i => i.status !== 'Sold');
      const now = new Date().toISOString(), today = todayUK();
      personalGmail = {available: true, url: location.origin, connection: {mode: 'gmail', receipts: [
        {id: 'aa11bb22cc33dd44', category: 'Sale', receivedAt: now, event: {type: 'sold', title: 'Zz Unmatched Vintage Fleece', amount: 31, date: today, buyer: 'jo'}},
        {id: 'aa11bb22cc33dd45', category: 'Sale', receivedAt: now, event: {type: 'label', tracking: 'H00AB12345678901', date: today}},
      ]}};
      try { localStorage.removeItem(revealKey()); } catch {}
      revealMaybe();
      const dialog = document.getElementById('srReveal');
      const shown = !!dialog, addLabel = dialog?.querySelector('[data-rv-add]')?.textContent;
      dialog?.querySelector('[data-rv-add]')?.click();
      for (let i = 0; i < 40 && document.getElementById('srReveal'); i++) await new Promise(r => setTimeout(r, 100));
      const added = db.items.find(i => i.name === 'Zz Unmatched Vintage Fleece');
      const trade = (db.trades || []).find(t => t.itemId === added?.id);
      const res = {shown, addLabel, status: added?.status, emailId: trade?.emailId, amount: trade?.amount, again: (revealMaybe(), !!document.getElementById('srReveal'))};
      document.getElementById('srReveal')?.remove();
      db = savedDb; personalGmail = savedGmail; render();
      return res;
    });
    assert.equal(out.shown, true);
    assert.match(out.addLabel, /Add my 1 sale/);
    assert.deepEqual([out.status, out.emailId, out.amount, out.again], ['Sold', 'aa11bb22cc33dd44', 31, false]);
  });
  await check('drop-off mode: tile opens the first QR, shows the stock number', viewport, async page => {
    const out = await page.evaluate(async () => {
      const saved = db;
      const it = db.items.find(i => i.status === 'In Stock' && !i.deletedAt);
      db = recordSale(db, it.id, 22, todayUK());
      db = {...db, items: db.items.map(i => i.id === it.id ? {...i, shipQr: '/icon-192.png'} : i)};
      navigate('Dashboard'); render();
      const tile = !!document.querySelector('.mh-tile[data-dropoff]') || !document.querySelector('.mh');
      const opened = dropOff();
      await new Promise(r => setTimeout(r, 100));
      const view = document.querySelector('.qr-view');
      const res = {tile, opened, id: view?.querySelector('.qr-id')?.textContent, want: '#' + it.id};
      closeQr(); await new Promise(r => setTimeout(r, 350));
      db = saved; render();
      return res;
    });
    assert.equal(out.tile, true);
    assert.equal(out.opened, true);
    assert.equal(out.id, out.want);
  });
  await check('email is asked for after the first sale, once', viewport, async page => {
    const out = await page.evaluate(async () => {
      const savedDb = db, savedGmail = personalGmail;
      const it = db.items.find(i => i.status === 'In Stock' && !i.deletedAt);
      db = recordSale({...cloneWorkspace(db), trades: []}, it.id, 15, todayUK());
      personalGmail = {available: true, outlook: true, forwarding: false, url: location.origin, connection: null};
      try { localStorage.removeItem(firstSaleKey()); } catch {}
      render(); await new Promise(r => setTimeout(r, 900));
      const shown = !!document.getElementById('srFirstSale');
      document.querySelector('[data-first-sale-close]')?.click();
      render(); await new Promise(r => setTimeout(r, 900));
      const again = !!document.getElementById('srFirstSale');
      db = savedDb; personalGmail = savedGmail; render();
      return {shown, again};
    });
    assert.deepEqual(out, {shown: true, again: false});
  });
  await check('screenshots shared into Stockroom open the screenshot reader', viewport, async page => {
    const out = await page.evaluate(async () => {
      const cache = await caches.open('stockroom-shared');
      const png = await (await fetch('/icon-192.png')).blob();
      await cache.put('/shared/0', new Response(png, {headers: {'content-type': 'image/png', 'x-name': 'sale.png'}}));
      sharedPending = true; render();
      for (let i = 0; i < 30 && !document.getElementById('shotImport')?.open; i++) await new Promise(r => setTimeout(r, 100));
      const opened = !!document.getElementById('shotImport')?.open;
      const left = (await cache.keys()).length;
      document.getElementById('shotImport')?.close();
      return {opened, left};
    });
    assert.deepEqual(out, {opened: true, left: 0});
  });
  await check('saves send changes only, queue offline, then sync', viewport, async page => {
    const bodies = [];
    page.on('request', r => { if (r.url().endsWith('/api/workspace') && ['PATCH', 'PUT'].includes(r.method())) bodies.push({m: r.method(), size: (r.postData() || '').length}); });
    // Online: one price change goes as a small PATCH.
    await page.evaluate(async () => { const next = cloneWorkspace(db); next.items[0] = {...next.items[0], price: (next.items[0].price || 10) + 1}; await persist(next); });
    assert.equal(bodies.at(-1).m, 'PATCH');
    assert.ok(bodies.at(-1).size < 5000, 'small save: ' + bodies.at(-1).size);
    // Offline: the edit is kept on the device and the status says so.
    await page.route('**/api/workspace', route => route.request().method() === 'GET' ? route.continue() : route.abort('internetdisconnected'));
    const offline = await page.evaluate(async () => { const next = cloneWorkspace(db); next.items[0] = {...next.items[0], price: next.items[0].price + 1}; await persist(next); return {status: document.getElementById('cloudStatus').textContent, waiting: !!pendingLocal, price: db.items[0].price}; });
    assert.match(offline.status, /Offline · 1 change waiting/);
    assert.ok(offline.waiting);
    // A second offline edit is allowed too, and counted.
    const two = await page.evaluate(async () => { const next = cloneWorkspace(db); next.items[1] = {...next.items[1], price: (next.items[1].price || 10) + 1}; await persist(next); return document.getElementById('cloudStatus').textContent; });
    assert.match(two, /2 changes waiting/);
    // Back online: everything syncs by itself.
    await page.unroute('**/api/workspace');
    const back = await page.evaluate(async () => { await wsFlush(); return {status: document.getElementById('cloudStatus').textContent, waiting: !!pendingLocal}; });
    assert.equal(back.waiting, false);
    assert.match(back.status, /Synced/);
  });
  await check('new seller: getting started, beginner mode, empty states', viewport, async page => {
    const out = await page.evaluate(() => {
      const saved = db; db = emptyData(); try { localStorage.removeItem(startKey()); localStorage.removeItem('sr-pro-tools:' + account.id); } catch {}
      navigate('Dashboard'); render();
      const card = !!document.querySelector('.start-card'), chartHidden = !document.querySelector('.mh-chart-wrap, .revenue-studio') || getComputedStyle(document.querySelector('.mh-chart-wrap, .revenue-studio')).display === 'none';
      const firstStep = document.querySelector('.start-steps li.current b')?.textContent;
      const hasSkip = !!document.querySelector('.start-steps li.current [data-start-skip-import]');
      document.querySelector('.start-steps li.current [data-start-skip-import]')?.click();
      const afterSkip = document.querySelector('.start-steps li.current b')?.textContent;
      navigate('Stock'); render();
      const tabs = [...document.querySelectorAll('.subnav button')].map(b => b.textContent.trim()).join(',');
      const empty = document.querySelector('.stock-empty .action')?.textContent.trim();
      db = {...db, items: [{id: '0001', name: 'Grey Nike Hoodie', brand: 'Nike', cost: 5, price: null, status: 'In Stock', sale: null, refund: null}]};
      navigate('Dashboard'); render();
      const next = document.querySelector('.start-steps li.current b')?.textContent;
      db = saved; try { localStorage.removeItem('stockroom-import-skip'); } catch {} render();
      return [card, chartHidden, firstStep, hasSkip, afterSkip, tabs, empty, next].join('|');
    });
    assert.equal(out, 'true|true|Already selling? Bring in your past sales|true|Add your first item||＋ Add your first item|Add photos', out);
  });
  await check('stock number in Vinted titles', viewport, async page => {
    const out = await page.evaluate(() => {
      const item = db.items.find(i => i.status === 'In Stock');
      const a = buildListing(item).title;
      const b = withStockNo('Ralph Lauren Navy Quarter Zip Jumper Knit Cotton Pullover Mens Medium Size M Very Long', '0012');
      const c = withStockNo('Nike Hoodie #0012', '0012');
      const ranked = auRank('Grey Hoodie #' + item.id, db.items.filter(i => !i.deletedAt));
      return [a.endsWith(' #' + item.id), b.length <= 70 && b.endsWith(' #0012'), c, ranked[0]?.item.id === item.id && ranked[0].score === 1].join('|');
    });
    assert.equal(out, 'true|true|Nike Hoodie #0012|true', out);
  });
  await check('avatars load', viewport, async page => {
    await page.waitForFunction(() => { const img = document.querySelector('#navAvatar img'); return img && img.complete; });
    assert.ok(await page.evaluate(() => document.querySelector('#navAvatar img').naturalWidth > 0), 'profile avatar is broken');
  });
  if (viewport.width < 500) await check('transactions: tap a row for actions', viewport, async page => {
    await page.evaluate(() => { if (!db.expenses.length) db = {...db, expenses: [['Mailing bags', 4.5, 'Packaging', null, todayUK(), '']]}; });
    await go(page, 'Activity');
    await page.click('[data-view-activity=expenses]');
    await page.click('#view [data-tx-sheet]');
    await page.waitForSelector('.row-sheet.open [data-row-act]');
    await page.goBack(); await page.waitForTimeout(400);
    assert.equal(await page.$('.row-sheet'), null, 'back closes the action sheet');
    assert.equal(await page.evaluate(() => tab), 'Activity');
    await page.click('#view [data-tx-sheet]');
    await page.click('.row-sheet [data-row-act="0"]');
    await page.waitForSelector('dialog[open]');
    await page.keyboard.press('Escape');
    await page.click('[data-view-activity=all]');
  });
  if (viewport.width < 500) await check('home: chart kept, today tiles, actions, tip', viewport, async page => {
    await go(page, 'Dashboard');
    await page.waitForSelector('.mh .mh-chart-wrap');
    assert.equal(await page.$$eval('.hm-tiles .hm-tile', t => t.length), 3);
    assert.ok(await page.$('.hm-actions [data-scan-open]') && await page.$('.hm-tip .mh-pulse-cta'));
    await page.click('[data-hm-tolist]');
    await page.waitForFunction(() => tab === 'Stock');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await go(page, 'Dashboard');
  });
  await check('practice run: real buttons, nothing saved, data restored', viewport, async page => {
    await go(page, 'Dashboard');
    const before = await page.evaluate(() => JSON.stringify(db));
    await page.evaluate(() => { tutOpen(); tutStart(); });
    const tapRing = async () => { await page.waitForTimeout(450); const b = await page.evaluate(() => { const r = document.querySelector('.tut-ring').getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; }); await page.mouse.click(b.x, b.y); };
    await tapRing(); await page.waitForFunction(() => tab === 'Stock');
    await tapRing(); await page.waitForSelector('.s2-item.open');
    await tapRing(); await page.waitForFunction(() => db.items.find(i => i.id === 'P001').stage === 'Listed');
    await tapRing(); await page.waitForSelector('#tradeDialog[open] .tut-inline');
    await page.fill('#tradeDialog [name=amount]', '25'); await page.click('#tradeSave');
    await page.waitForFunction(() => (db.trades || []).some(t => t.itemId === 'P001'));
    await tapRing(); await page.waitForSelector('.qr-view.open');
    await tapRing(); await page.waitForFunction(() => !document.querySelector('.qr-view'));
    await tapRing(); await page.waitForFunction(() => !document.querySelector('.s2-item'));
    await tapRing(); await page.waitForFunction(() => tab === 'Finance');
    await page.click('[data-tut-next]');
    await page.waitForFunction(() => /Chrome extension/.test(document.querySelector('.tut-bubble')?.textContent || ''));
    await page.click('[data-tut-next]');
    await page.waitForFunction(() => /Anonymous stats/.test(document.querySelector('.tut-bubble')?.textContent || ''));
    await page.click('[data-tut-next]');
    await page.waitForFunction(() => !tutOn);
    assert.match(await page.getAttribute('.tut-bubble .tut-store', 'href'), /chromewebstore\.google\.com\/detail\/.+\/dlplpifenmeceeojofehfmalkgikeapp/);
    assert.equal(await page.evaluate(() => JSON.stringify(db)), before, 'real workspace comes back unchanged');
    await page.click('.tut-bubble [data-tut-exit]:not([data-tut-add])');
    await page.waitForFunction(() => !document.querySelector('.tut'));
  });
  await check('first run: one screen to get stock in, best way first for the device', viewport, async page => {
    await page.evaluate(() => openWelcome());
    await page.waitForSelector('.welcome-first.open .wf-way');
    assert.equal(await page.$$eval('.wf-way', l => l.length), 3);
    const first = await page.$eval('.wf-way.primary', el => el.matches('[data-wf-chrome]') ? 'chrome' : el.matches('[data-wf-shots]') ? 'shots' : '?');
    assert.equal(first, viewport.width >= 900 ? 'chrome' : 'shots');
    assert.match(await page.getAttribute('[data-wf-chrome]', 'href'), /chromewebstore\.google\.com/);
    assert.ok(await page.$('[data-wf-practice]'));
    await page.click('[data-wf-explore]');
    await page.waitForFunction(() => !document.querySelector('.welcome-first'));
  });
  await check('countries: Ireland in euros with EU tax help, back to UK', viewport, async page => {
    await page.evaluate(async () => { await setRegion('IE'); });
    const ie = await page.evaluate(() => { navigate('Finance'); render(); const fin = document.querySelector('.fin-big').textContent;
      navigate('Reports'); render(); return {fin, tax: document.querySelector('.tax-card h2')?.textContent || '', rep: document.querySelector('.hmrc-card h2')?.textContent || '', overflow: document.documentElement.scrollWidth > innerWidth + 1}; });
    assert.match(ie.fin, /€/); assert.match(ie.tax, /Tax in Ireland/); assert.match(ie.rep, /DAC7/); assert.equal(ie.overflow, false);
    await page.evaluate(() => { settingsSection = 'business'; navigate('Account'); render(); });
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('#businessForm [data-biz-uk]')].every(e => getComputedStyle(e).display === 'none')), 'UK-only fields hidden');
    await page.evaluate(async () => { await setRegion('GB'); });
    assert.match(await page.evaluate(() => { navigate('Finance'); render(); return document.querySelector('.fin-big').textContent; }), /£/);
    await page.waitForFunction(() => !cloudSaving);
  });
  await check('polish: picking Poland translates the app, money in zł', viewport, async page => {
    await page.evaluate(async () => { await setRegion('PL'); navigate('Finance'); render(); });
    await page.waitForFunction(() => document.querySelector('.fin-head h1')?.textContent === 'Finanse');
    const out = await page.evaluate(() => ({nav: [...document.querySelectorAll('nav [data-tab="Stock"]')].map(b => b.textContent.trim()).join(' '), money: document.querySelector('.fin-big').textContent, lang: document.documentElement.lang}));
    assert.match(out.nav, /Magazyn/); assert.match(out.money, /zł/); assert.equal(out.lang, 'pl');
    await page.evaluate(async () => { await setRegion('GB'); });
    await page.waitForFunction(() => !cloudSaving);
    await page.reload(); await page.waitForFunction(() => typeof db !== 'undefined' && db && document.querySelector('#view').children.length);
    await page.evaluate(() => { try { closeTour(false); } catch {} });
    assert.equal(await page.evaluate(() => appLang()), 'en');
  });
  await check('french & german: country picks the language, plurals and months', viewport, async page => {
    for (const [code, lang, word, re] of [['FR', 'fr', 'Finances', /€/], ['DE', 'de', 'Finanzen', /€/]]) {
      await page.evaluate(async c => { await setRegion(c); navigate('Finance'); render(); }, code);
      await page.waitForFunction(w => document.querySelector('.fin-head h1')?.textContent === w, word);
      const out = await page.evaluate(() => ({lang: document.documentElement.lang, money: document.querySelector('.fin-big').textContent, one: i18nText('Listed 1 days'), two: i18nText('Listed 5 days'), month: i18nText('Profit · November')}));
      assert.equal(out.lang, lang); assert.match(out.money, re);
      assert.match(out.one, lang === 'fr' ? /1 jour$/ : /1 Tag /); assert.match(out.two, lang === 'fr' ? /5 jours$/ : /5 Tagen /);
      assert.match(out.month, lang === 'fr' ? /novembre/ : /November/);
    }
    await page.evaluate(async () => { await setRegion('GB'); });
    await page.waitForFunction(() => !cloudSaving);
    await page.reload(); await page.waitForFunction(() => typeof db !== 'undefined' && db && document.querySelector('#view').children.length);
    await page.evaluate(() => { try { closeTour(false); } catch {} });
    assert.equal(await page.evaluate(() => appLang()), 'en');
  });
  await check('inbox: parcels due first, act in place, snooze, push choices', viewport, async page => {
    await page.evaluate(async () => {
      window.__inboxBefore = cloneWorkspace(db);
      let next = cloneWorkspace(db);
      const id = next.items.find(i => !i.deletedAt && i.status === 'In Stock').id;
      next = recordSale(next, id, 30, todayUK());
      await persist(next); navigate('Dashboard'); render(); window.__inboxSold = id;
    });
    await page.waitForFunction(() => !cloudSaving);
    await page.waitForFunction(() => !document.getElementById('notificationCount').hidden);
    await page.click('#notificationBell');
    await page.waitForSelector('#notificationsDialog[open] .ib-row');
    assert.ok(await page.$('.ib-tabs [data-ib-filter="todo"]'));
    const first = await page.$eval('.ib-row', r => r.textContent);
    assert.match(first, /Post /, 'parcels to post come first');
    await page.click('[data-ib-filter="updates"]');
    assert.equal(await page.$$eval('#notificationList .ib-row', r => r.filter(x => /^Post /.test(x.querySelector('b')?.textContent || '')).length), 0, 'updates filter hides parcels');
    await page.click('[data-ib-filter="all"]');
    await page.waitForSelector('#notificationList .ib-row [data-ib-snooze]');
    const live = await page.$$eval('.ib-row:not(.snoozed)', r => r.length);
    await page.click('.ib-row [data-ib-snooze]');
    await page.waitForFunction(n => document.querySelectorAll('#notificationList .ib-row').length === n - 1, live);
    await page.click('[data-ib-show-snoozed]');
    await page.waitForSelector('.ib-row.snoozed');
    await page.evaluate(() => localStorage.removeItem('stockroom-inbox-snooze'));
    await page.evaluate(() => { navigate('Dashboard'); render(); });
    if (!await page.$('#notificationsDialog[open]')) await page.click('#notificationBell');
    const id = await page.evaluate(() => window.__inboxSold);
    await page.waitForSelector('[data-ib-act="post:' + id + '"]');
    await page.click('.ib-row:has([data-ib-act="post:' + id + '"]) .ib-act:not(.primary)');
    await page.waitForFunction(id => tradeStatus(lastTrade(db, id)) === 'Posted', id);
    assert.equal(await page.$('#notificationsDialog[open]'), null, 'inbox closes after acting');
    await page.waitForFunction(() => !cloudSaving);
    await page.evaluate(() => { settingsSection = 'notifications'; navigate('Account'); render(); });
    await page.waitForSelector('[data-push-pref="post"]:not([disabled])');
    await page.click('label:has([data-push-pref="pip"]) .st-switch');
    await page.waitForFunction(() => ibPrefs && ibPrefs.pip === false);
    await page.click('label:has([data-push-pref="pip"]) .st-switch');
    await page.waitForFunction(() => ibPrefs && ibPrefs.pip === true);
    await page.evaluate(async () => { await persist(window.__inboxBefore); navigate('Dashboard'); render(); });
    await page.waitForFunction(() => !cloudSaving);
  });
  await check('autopilot: prices new stock, marks listed from the link, settings', viewport, async page => {
    const ids = await page.evaluate(async () => {
      window.__apBefore = cloneWorkspace(db);
      const base = db.items.find(i => i.status === 'In Stock' && !i.deletedAt);
      const next = cloneWorkspace(db), n = Math.max(...db.items.map(i => Number(i.id) || 0));
      const id = k => String(n + k).padStart(4, '0'), a = id(1), b = id(2);
      const piece = {name: 'Autopilot Zorbo hoodie', brand: 'Zorbo', garment: 'Hoodie'};
      next.items.push({...base, ...piece, id: id(3), status: 'Sold', sale: 30, price: 30}, {...base, ...piece, id: id(4), status: 'Sold', sale: 34, price: 34});
      next.items.push({...base, ...piece, id: a, price: null, listingUrl: '', stage: '', listedAt: '', receivedAt: todayUK()});
      next.items.push({...base, id: b, name: 'Linked jacket', price: 20, listingUrl: 'https://www.vinted.co.uk/items/1234567-jacket', stage: '', listedAt: '', receivedAt: todayUK()});
      await persist(next); render();
      return {a, b};
    });
    await page.waitForFunction(({a, b}) => {
      const A = db.items.find(i => i.id === a), B = db.items.find(i => i.id === b);
      return A.price > 0 && A.pipPriceKey && B.stage === 'Listed' && B.listedAt === todayUK();
    }, ids, {timeout: 20000});
    const why = await page.evaluate(a => db.items.find(i => i.id === a).pipWhy, ids.a);
    assert.match(why, /similar pieces you’ve sold/);
    // One tap takes Pip's price back, and Pip doesn't redo it.
    await page.evaluate(a => { navigate('Stock'); render(); s2ItemOpen(a); }, ids.a);
    await page.click('.s2-item.open [data-ap-undo^="price:"]');
    await page.waitForFunction(a => { const it = db.items.find(i => i.id === a); return it.price == null && it.pipUndone; }, ids.a);
    await page.evaluate(() => { try { s2ItemClose(); } catch {} });
    await page.waitForTimeout(3500);
    assert.equal(await page.evaluate(a => db.items.find(i => i.id === a).price, ids.a), null, 'Pip leaves an undone price alone');
    await page.waitForFunction(() => !cloudSaving);
    await page.evaluate(() => { settingsSection = 'autopilot'; navigate('Account'); render(); });
    await page.waitForSelector('[data-settings-panel="autopilot"]:not([hidden]) [data-ap-set="price"]');
    assert.match(await page.textContent('[data-settings-panel="autopilot"]'), /Priced .* at/);
    await page.evaluate(async () => { await persist(window.__apBefore); localStorage.removeItem('stockroom-autopilot-log'); navigate('Dashboard'); render(); });
    await page.waitForFunction(() => !cloudSaving);
  });
  await check('collect: pass with QR and code, collected, which piece arrived', viewport, async page => {
    await page.evaluate(async () => {
      window.__colBefore = cloneWorkspace(db);
      const plus = n => { const d = new Date(todayUK() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
      personalGmail = {...(personalGmail || {}), connection: {...(personalGmail?.connection || {}), receipts: [
        {id: 'c1', receivedAt: new Date().toISOString(), event: {type: 'collect', tracking: 'JJD0002212130249255', carrier: 'InPost', code: '626280', until: plus(1), place: 'InPost Locker - Corner Shop SO14 0AA Southampton'}},
        {id: 'c2', receivedAt: new Date().toISOString(), event: {type: 'collect', tracking: 'RELRVVZ07ZEC', carrier: 'Relay', code: 'PRET3GX5J94K-261226', until: plus(5), place: 'Lodge Road Convenience store 48 Lodge Road Southampton'}}]}};
      const base = db.items.find(i => i.status === 'In Stock' && !i.deletedAt);
      const next = cloneWorkspace(db);
      next.items.push({...base, id: '9950', name: 'Arriving test jacket', receivedAt: '', stage: 'Awaiting delivery', listedAt: '', photos: []});
      await persist(next); navigate('Dashboard'); render();
    });
    await page.waitForFunction(() => !cloudSaving);
    if (viewport.width < 500) await page.click('.collect-card');   // phone Home card
    else {                                                        // desktop: from the inbox
      await page.click('#notificationBell');
      await page.click('#notificationsDialog [data-ib-act="collect:JJD0002212130249255"]');
    }
    await page.waitForSelector('.collect-view.open');
    assert.match(await page.textContent('.collect-view .qr-item'), /Corner Shop/);
    assert.match(await page.textContent('.collect-view .qr-item'), /Collect by tomorrow/);
    assert.match(await page.textContent('.collect-view'), /626280/);
    await page.click('[data-collect-step="1"]');
    await page.waitForFunction(() => /Lodge Road Convenience store/.test(document.querySelector('.collect-view .qr-item')?.textContent || ''));
    await page.click('[data-collect-done]');
    await page.waitForSelector('.collect-which');
    await page.click('[data-collect-item="9950"]');
    await page.waitForFunction(() => db.items.find(i => i.id === '9950')?.receivedAt === todayUK());
    assert.deepEqual(await page.evaluate(() => parcelsToCollect().map(p => p.carrier)), ['InPost']);
    await page.waitForFunction(() => !cloudSaving);
    await page.evaluate(async () => { localStorage.removeItem('stockroom-collected'); await persist(window.__colBefore); navigate('Dashboard'); render(); });
    await page.waitForFunction(() => !cloudSaving);
  });
  await check('plan panel: pause choices for paying members, paused state with resume', viewport, async page => {
    const out = await page.evaluate(() => {
      const saved = billingInfo;
      try {
        billingInfo = {plan: 'pro', until: new Date(Date.now() + 20 * 864e5).toISOString(), customer: true, paused: false};
        settingsSection = 'plan'; navigate('Account'); render();
        const picks = [...document.querySelectorAll('[data-settings-panel="plan"] [data-billing-pause]')].map(b => b.textContent).join(',');
        billingInfo = {plan: 'free', paused: true, resumesAt: '2027-03-01T00:00:00Z', customer: true};
        render();
        const p = document.querySelector('[data-settings-panel="plan"]');
        return [picks, /Paused/.test(p.textContent), /1 March/.test(p.textContent), !!p.querySelector('[data-billing-resume]')].join('|');
      } finally { billingInfo = saved; settingsSection = 'account'; navigate('Dashboard'); render(); }
    });
    assert.equal(out, '1 month,2 months,3 months|true|true|true');
  });
  await check('pro trial: plan panel and bell show days left, then the end', viewport, async page => {
    const out = await page.evaluate(() => {
      const saved = {trialUntil: account.trialUntil, trialEnded: account.trialEnded, plan: account.plan, billing: billingInfo};
      try {
        account.trialUntil = new Date(Date.now() + 2 * 864e5 - 60000).toISOString();
        billingInfo = {plan: 'pro', trial: true, until: account.trialUntil, trialDays: 21, used: 3, limit: 20};
        settingsSection = 'plan'; navigate('Account'); render();
        const panel = document.querySelector('[data-settings-panel="plan"]').textContent;
        const soon = ibEntries().find(e => e.id === 'trial-ending');
        account.trialUntil = new Date(Date.now() + 10 * 864e5).toISOString();
        const calm = ibEntries().find(e => e.id === 'trial-on');
        account.trialUntil = null; account.plan = 'free'; account.trialEnded = new Date(Date.now() - 864e5).toISOString();
        const ended = ibEntries().find(e => e.id === 'trial-ended');
        return [/Pro trial/.test(panel), /2 days of Pro left/.test(panel), soon?.group, soon?.title, calm?.group, ended?.group].join('|');
      } finally {
        Object.assign(account, {trialUntil: saved.trialUntil, trialEnded: saved.trialEnded, plan: saved.plan}); billingInfo = saved.billing; settingsSection = 'account'; navigate('Dashboard'); render();
      }
    });
    assert.equal(out, 'true|true|soon|Your Pro trial ends in 2 days|good|look');
  });
  await check('extension hand-off: a Vinted listing opens Add stock filled in and saves as live', viewport, async page => {
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
    const before = await page.evaluate(() => db.items.length);
    const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
    const payload = {v: 1, mode: 'selling', item: {url: 'https://www.vinted.co.uk/items/1234567-grey-nike-club-hoodie', name: 'Grey Nike Club Hoodie', brand: 'Nike', size: 'M', condition: 'Very good', color: 'Grey', price: 24, description: 'Worn twice', photos: [jpeg, 'javascript:alert(1)']}};
    await page.evaluate(h => { location.hash = h; }, '#sr-add=' + encodeURIComponent(JSON.stringify(payload)));
    await page.waitForSelector('#quickAdd[open] #quickAddForm');
    const filled = await page.evaluate(() => { const f = document.getElementById('quickAddForm').elements; return [f.name.value, f.brand.value, f.size.value, f.price.value, quick.photos.length, quick.condition, location.hash].join('|'); });
    assert.equal(filled, 'Grey Nike Club Hoodie|Nike|M|24.00|1|Very good|');
    await page.fill('#quickAddForm [name=cost]', '6');
    await page.click('#qaSave');
    await page.waitForFunction(n => db.items.length === n + 1, before);
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
    const it = await page.evaluate(() => { const i = db.items.at(-1); return [i.listingUrl, i.stage, i.listedAt === todayUK(), i.cost, i.price].join('|'); });
    assert.equal(it, 'https://www.vinted.co.uk/items/1234567-grey-nike-club-hoodie|Listed|true|6|24');
    await page.evaluate(async n => { await persist({...db, items: db.items.slice(0, n)}); navigate('Dashboard'); render(); }, before);
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
  });
  await check('extension hand-off: a Depop listing saves with its Depop link, an eBay purchase as arriving', viewport, async page => {
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
    const before = await page.evaluate(() => db.items.length);
    const send = async payload => {
      await page.evaluate(h => { location.hash = h; }, '#sr-add=' + encodeURIComponent(JSON.stringify(payload)));
      await page.waitForSelector('#quickAdd[open] #quickAddForm');
    };
    await send({v: 1, mode: 'selling', item: {url: 'https://www.depop.com/products/someone-ralph-lauren-black-jumper-c2ca/', platform: 'Depop', name: 'Ralph Lauren Black Sweater', brand: 'Ralph Lauren', size: 'M', condition: 'Excellent', price: 22.5, photos: []}});
    assert.match(await page.textContent('#qaError'), /From your Depop listing/);
    await page.fill('#quickAddForm [name=cost]', '5');
    await page.click('#qaSave');
    await page.waitForFunction(n => db.items.length === n + 1, before);
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
    await send({v: 1, mode: 'bought', item: {url: 'https://www.ebay.co.uk/itm/237209757940', platform: 'eBay', name: 'Quarter-Zip Jumper', price: 36.05, photos: []}});
    assert.equal(await page.inputValue('#quickAddForm [name=cost]'), '36.05');
    await page.click('#qaSave');
    await page.waitForFunction(n => db.items.length === n + 2, before);
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
    const got = await page.evaluate(n => db.items.slice(n).map(i => [i.platform, i.depopUrl || '', i.onDepop || false, i.listingUrl, i.stage, i.price, i.cost, i.ebayUrl || ''].join('|')), before);
    assert.deepEqual(got, ['Depop|https://www.depop.com/products/someone-ralph-lauren-black-jumper-c2ca/|true||Listed|22.5|5|', 'Vinted||false||Awaiting delivery||36.05|']);
    await page.evaluate(async n => { await persist({...db, items: db.items.slice(0, n)}); navigate('Dashboard'); render(); }, before);
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
  });
  await check('extension orders: Vinted purchases preview, add to stock and undo', viewport, async page => {
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
    const before = await page.evaluate(() => db.items.length);
    const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
    await page.evaluate(j => voOpen(voCheckPayload({side: 'bought', orders: [
      {id: 'ui-order-0001', title: 'UI test gilet', price: 15.59, status: 'Order sent and on its way!', photo: j},
      {id: 'ui-order-0002', title: 'UI test top', price: 6.84, status: 'Order completed!'},
      {id: 'ui-order-0003', title: 'UI test coat', price: 9, status: 'Cancelled. Refund processed.'}]})), jpeg);
    await page.waitForSelector('.vo-sheet.open [data-vo-go]');
    assert.match(await page.textContent('.vo-sheet .im-summary'), /2\s*new pieces\s*1\s*still arriving/);
    assert.equal(await page.locator('.vo-sheet .vo-list li').count(), 2);
    await page.click('.vo-sheet [data-vo-go]');
    await page.waitForSelector('.vo-sheet [data-vo-undo]');
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
    const added = await page.evaluate(n => db.items.slice(n).map(i => [i.name, i.cost, i.stage, i.photos.length > 0].join('|')), before);
    assert.deepEqual(added, ['UI test gilet|15.59|Awaiting delivery|true', 'UI test top|6.84||false']);
    await page.click('.vo-sheet [data-vo-undo]');
    await page.waitForFunction(n => db.items.length === n && !document.querySelector('.vo-sheet'), before);
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
  });
  await check('haul mode: snap several pieces, Pip fills them, cost splits, add all', viewport, async page => {
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
    const before = await page.evaluate(() => db.items.length);
    let n = 0;
    await page.route('**/api/pip/snap', route => { n++; route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({item: {name: 'Haul test piece ' + n, brand: 'Nike', size: 'M', garment: 'Hoodie', color: 'Grey', condition: 'Very good', material: '', flaws: '', listingTitle: 'Nike hoodie', listingDescription: 'Nice'}, resale: {suggest: 22, low: 18, high: 26}, flawsFound: [], labelSeen: true, confidence: 'high'})}); });
    await page.evaluate(() => { navigate('Stock'); render(); openQuickAdd(); });
    await page.click('#quickAdd .qa-haul');
    await page.waitForSelector('.haul-sheet.open [data-haul-files]', {state: 'attached'});
    await page.fill('.haul-sheet [data-haul-total]', '10');
    await page.fill('.haul-sheet [data-haul-from]', 'Car boot');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    await page.setInputFiles('.haul-sheet [data-haul-files]', [{name: 'a.png', mimeType: 'image/png', buffer: png}, {name: 'b.png', mimeType: 'image/png', buffer: png}, {name: 'c.png', mimeType: 'image/png', buffer: png}]);
    await page.waitForFunction(() => haul && haul.pieces.length === 3 && haul.pieces.every(p => p.status === 'done' || p.status === 'manual'));
    // Set one piece's price by hand; the other two share what's left.
    await page.fill('.haul-sheet .haul-piece:nth-child(1) [data-haul-f="cost"]', '6');
    assert.match(await page.textContent('.haul-sheet .haul-sum'), /£10 across 3 pieces/);
    await page.click('.haul-sheet [data-haul-save]');
    await page.waitForFunction(n => db.items.length === n + 3 && !document.querySelector('.haul-sheet'), before);
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
    const added = await page.evaluate(n => db.items.slice(n).map(i => [i.cost, i.brand, i.price, i.notes, i.photos.length].join('|')), before);
    const pip = await page.evaluate(() => haulPro());
    assert.deepEqual(added.map(a => a.split('|')[0]), ['6', '2', '2']);
    if (pip) assert.deepEqual(added.map(a => a.split('|').slice(1, 3).join('|')), ['Nike|22', 'Nike|22', 'Nike|22']);
    assert.ok(added.every(a => a.endsWith('|Bought at Car boot|1')));
    await page.unroute('**/api/pip/snap');
    await page.evaluate(async n => { await persist({...db, items: db.items.slice(0, n)}); navigate('Dashboard'); render(); }, before);
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
  });
  await check('simple mode: new accounts see the basics, tools appear as they sell', viewport, async page => {
    const out = await page.evaluate(() => {
      const saved = db, key = 'sr-unlocked:' + account.id, prevSeen = localStorage.getItem(key), prevPro = localStorage.getItem('sr-pro-tools:' + account.id);
      localStorage.removeItem('sr-pro-tools:' + account.id);
      const vis = sel => [...document.querySelectorAll(sel)].some(el => !el.hidden && !el.closest('[hidden]'));
      db = emptyData(); localStorage.removeItem(key); navigate('Dashboard'); render();
      const fresh = [vis('.sidebar [data-tab="Customer care"]'), vis('.aura-btn[data-tab="Studio"]')];
      navigate('Finance'); render();
      const finTabs = [...document.querySelectorAll('.subnav button')].map(b => b.textContent.trim()).join(',');
      db = {...db, items: [{id: '0001', name: 'Tee', cost: 2, price: null, status: 'Sold', sale: 9, refund: null, photos: []}], trades: [{id: '33333333-3333-4333-8333-333333333333', itemId: '0001', name: 'Tee', cost: 2, amount: 9, soldAt: todayUK(), refunds: []}]};
      let toastText = ''; const realToast = toast; toast = m => { toastText = String(m); };
      try { render(); } finally { toast = realToast; }
      const sold = [vis('.sidebar [data-tab="Customer care"]'), vis('.aura-btn[data-tab="Studio"]'), [...document.querySelectorAll('.subnav button')].map(b => b.textContent.trim()).join(',')];
      db = saved; if (prevSeen === null) localStorage.removeItem(key); else localStorage.setItem(key, prevSeen); if (prevPro !== null) localStorage.setItem('sr-pro-tools:' + account.id, prevPro);
      navigate('Dashboard'); render();
      return {fresh, finTabs, sold, toastText};
    });
    assert.deepEqual(out.fresh, [false, false]);
    assert.equal(out.finTabs, 'Overview,Expenses');
    assert.deepEqual(out.sold.slice(0, 2), [true, true]);
    assert.equal(out.sold[2], 'Overview,Transactions,Expenses,Reports');
    assert.match(out.toastText, /New in your menu/);
  });
  await check('screenshots: Pip reads an orders page into the preview, a listing into Add stock, a QR onto its sale', viewport, async page => {
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
    const replies = [];
    await page.route('**/api/pip/screen', route => route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(replies.shift())}));
    const shot = name => page.evaluate(async n => { const c = document.createElement('canvas'); c.width = 60; c.height = 120; c.getContext('2d').fillRect(0, 0, 60, 120); const b = await new Promise(r => c.toBlob(r, 'image/png')); return n; }, name);
    const read = (n, opts) => page.evaluate(async ({n, opts}) => { const files = []; for (let i = 0; i < n; i++) { const c = document.createElement('canvas'); c.width = 60; c.height = 120; c.getContext('2d').fillRect(10, 10, 40, 100); files.push(new File([await new Promise(r => c.toBlob(r, 'image/png'))], 's' + i + '.png', {type: 'image/png'})); } await srRead(files, opts); }, {n, opts});
    // Two overlapping order screenshots: the shared row counts once.
    replies.push({kind: 'orders', side: 'bought', orders: [{title: 'Shot gilet', price: 15.59, status: 'Order sent and on its way!'}, {title: 'Shot jeans', price: 9.64, status: 'Order completed!'}]},
      {kind: 'orders', side: 'bought', orders: [{title: 'Shot jeans', price: 9.64, status: 'Order completed!'}, {title: 'Shot coat', price: 7.99, status: 'Cancelled. Refund processed.'}]});
    await read(2);
    await page.waitForSelector('.vo-sheet.open [data-vo-go]');
    assert.equal(await page.locator('.vo-sheet .vo-list li').count(), 2);
    await page.click('.vo-sheet .xl-x');
    await page.waitForFunction(() => !document.querySelector('.vo-sheet'));
    // A listing: choose selling, Add stock opens filled in.
    replies.push({kind: 'listing', item: {platform: 'Depop', name: 'Shot Ralph knit', brand: 'Ralph Lauren', size: 'M', condition: 'Excellent', color: 'Navy', price: 22.5, description: ''}});
    await read(1);
    await page.click('.sr-sheet [data-sr-mode="selling"]');
    await page.waitForSelector('#quickAdd[open] #quickAddForm');
    assert.equal(await page.inputValue('#quickAddForm [name=name]'), 'Shot Ralph knit');
    assert.match(await page.textContent('#qaError'), /From your Depop listing/);
    await page.evaluate(() => document.getElementById('quickAdd').close());
    // A QR with several sales waiting: Stockroom asks which one, then saves it with the locker code.
    await page.evaluate(() => { window.__ap = awaitingPost; const it = db.items.filter(i => !i.deletedAt).slice(0, 2); awaitingPost = () => it.map(item => ({item, trade: {}, ship: {}})); });
    replies.push({kind: 'label', title: '', code: 'ZX81QR', carrier: 'InPost'});
    await read(1);
    await page.waitForSelector('.sr-sheet [data-sr-label]');
    const id = await page.getAttribute('.sr-sheet [data-sr-label]', 'data-sr-label');
    await page.click('.sr-sheet [data-sr-label]');
    await page.waitForFunction(id => db.items.find(i => i.id === id)?.shipCode === 'ZX81QR' && /^data:image|^\/api\/media\//.test(db.items.find(i => i.id === id).shipQr || ''), id);
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
    await page.evaluate(async id => { awaitingPost = window.__ap; const next = cloneWorkspace(db); Object.assign(next.items.find(i => i.id === id), {shipQr: '', shipQrAt: '', shipCode: ''}); await persist(next); render(); }, id);
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
    await page.unroute('**/api/pip/screen');
  });
  await check('missing costs: the bell and Finance open one sheet, costs save, free pieces stop counting', viewport, async page => {
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
    const ids = await page.evaluate(async () => {
      let next = cloneWorkspace(db), n = Math.max(0, ...next.items.map(i => Number(i.id) || 0));
      const made = [];
      for (const name of ['Cost test hoodie', 'Cost test tee']) { const id = String(++n).padStart(4, '0'); made.push(id);
        next.items.push({id, name, brand: '', garment: '', size: '', color: '', condition: '', notes: '', cost: 0, price: null, photos: [], status: 'In Stock', platform: 'Vinted', purchasedAt: '2026-11-01', purchaseDateReviewed: true, stage: '', receivedAt: '2026-11-01', listedAt: '2026-11-02', sale: null, refund: null, refundedAt: ''});
        next = recordSale(next, id, 20, '2026-11-20'); }
      await persist(next); render(); return made;
    });
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
    assert.ok(await page.evaluate(() => costInboxEntries().some(e => e.id === 'cost-missing')));
    await page.evaluate(() => { navigate('Finance'); render(); });
    await page.click('.fin-attn [data-cf-open]');
    await page.waitForSelector('.cf-sheet.open');
    const rows = page.locator('.cf-sheet [data-cf-row]');
    const keyFor = id => page.evaluate(id => 't:' + db.trades.find(t => t.itemId === id).id, id);
    await page.fill('.cf-sheet [data-cf-row="' + await keyFor(ids[0]) + '"] [data-cf-cost]', '6.50');
    await page.check('.cf-sheet [data-cf-row="' + await keyFor(ids[1]) + '"] [data-cf-free]');
    await page.click('.cf-sheet [data-cf-save]');
    await page.waitForFunction(() => !document.querySelector('.cf-sheet'));
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
    const got = await page.evaluate(ids => ids.map(id => { const t = db.trades.find(x => x.itemId === id); return [t.cost, !!t.costFree]; }), ids);
    assert.deepEqual(got, [[6.5, false], [0, true]]);
    assert.ok(await page.evaluate(ids => !costMissing().some(r => ids.includes(r.item.id)), ids));
    await page.evaluate(async ids => { const next = cloneWorkspace(db); next.trades = next.trades.filter(t => !ids.includes(t.itemId)); next.items = next.items.filter(i => !ids.includes(i.id)); await persist(next); navigate('Dashboard'); render(); }, ids);
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
  });
  await check('password: Settings sets one, the sign-in page uses it instead of a code', viewport, async page => {
    const calls = [];
    await page.route('**/auth/passkeys', route => route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({passkeys: [], hasPassword: calls.some(c => c[0] === 'set')})}));
    await page.route('**/auth/password/set', route => { const b = JSON.parse(route.request().postData()); calls.push(['set', b]);
      route.fulfill({status: b.password.length < 8 ? 400 : 200, contentType: 'application/json', body: JSON.stringify(b.password.length < 8 ? {error: 'Use at least 8 characters.'} : {ok: true, hasPassword: true})}); });
    await page.evaluate(() => { settingsSection = 'account'; navigate('Account'); render(); });
    await page.waitForSelector('[data-pw-toggle]');
    await page.click('[data-pw-toggle]');
    await page.fill('[data-pw-form] input[name="password"]', 'short');
    await page.click('[data-pw-form] button[type="submit"]');
    await page.waitForFunction(() => /8 characters/.test(document.querySelector('.st-pw-error')?.textContent || ''));
    await page.fill('[data-pw-form] input[name="password"]', 'tidy rails 42');
    await page.click('[data-pw-form] button[type="submit"]');
    await page.waitForFunction(() => !document.querySelector('[data-pw-form]') && /Change/.test(document.querySelector('[data-pw-toggle]')?.textContent || ''));
    assert.equal(calls.at(-1)[1].password, 'tidy rails 42');

    await page.route('**/auth/password', route => { calls.push(['login', JSON.parse(route.request().postData())]); route.fulfill({status: 400, contentType: 'application/json', body: JSON.stringify({error: 'That email and password don’t match.'})}); });
    await page.route('**/auth/code', route => { calls.push(['code', JSON.parse(route.request().postData())]); route.fulfill({status: 200, contentType: 'application/json', body: '{"sent":true}'}); });
    // The test browser is signed in (so /login redirects): serve the sign-in page itself.
    await page.route('**/login', route => route.fulfill({status: 200, contentType: 'text/html', body: readFileSync('web/login.html', 'utf8')}));
    await page.goto(BASE + '/login', {waitUntil: 'networkidle'});
    assert.equal(await page.textContent('#sendCode'), 'Email me a code');
    await page.fill('#email', 'me@example.test');
    await page.fill('#password', 'tidy rails 42');
    assert.equal(await page.textContent('#sendCode'), 'Sign in');
    await page.click('#showPassword'); assert.equal(await page.getAttribute('#password', 'type'), 'text');
    await page.click('#sendCode');
    await page.waitForFunction(() => /don’t match/.test(document.getElementById('error').textContent));
    assert.deepEqual(calls.at(-1), ['login', {email: 'me@example.test', password: 'tidy rails 42'}]);
    await page.fill('#password', '');
    assert.equal(await page.textContent('#sendCode'), 'Email me a code');
    await page.click('#sendCode');
    await page.waitForSelector('[data-step="code"]:not([hidden])');
    assert.equal(calls.at(-1)[0], 'code');
  });
  await check('Pip explains the app: free accounts ask from Help & guide, Show me opens the feature', viewport, async page => {
    const asked = [];
    await page.route('**/api/pip/help', route => { asked.push(JSON.parse(route.request().postData() || '{}')); route.fulfill({status: 200, contentType: 'application/json',
      body: JSON.stringify({answer: 'Tap **+** then **From screenshots**.\n- Pick your screenshots', suggestions: ['How do labels work?'], show: [{id: 'costs', label: 'Fill in missing costs', go: 'do:costs'}, {id: 'trips', label: 'Sourcing trips', go: 'settings:data'}]})}); });
    const plan = await page.evaluate(() => { const was = account.plan; account.plan = 'free'; settingsSection = 'help'; navigate('Account'); render(); return was; });
    await page.waitForSelector('[data-settings-panel="help"] .help-ask');
    await page.fill('[data-settings-panel="help"] .help-ask input', 'how do I add from screenshots');
    await page.click('[data-settings-panel="help"] .help-ask button');
    await page.waitForSelector('#askPipDialog[open] .ask-pip-show button');
    assert.equal(asked[0].question, 'how do I add from screenshots');
    assert.match(await page.textContent('#askPipDialog .ask-pip-head h2'), /How Stockroom works/);
    assert.ok(!(await page.textContent('#askPipLog')).includes('SHOW'));
    await page.click('#askPipDialog [data-pip-go="settings:data"]');
    await page.waitForFunction(() => !document.getElementById('askPipDialog').open && tab === 'Account' && settingsSection === 'data');
    await page.evaluate(was => { account.plan = was; navigate('Dashboard'); render(); }, plan);
    await page.unroute('**/api/pip/help');
  });
  await check('anonymous stats: on by default, switch off and back on in Data & backups', viewport, async page => {
    await page.evaluate(() => { settingsSection = 'data'; navigate('Account'); render(); });
    await page.waitForFunction(() => statsShare === true && document.getElementById('statsShareToggle')?.checked);
    await page.click('#statsShareBox .st-switch');
    await page.waitForFunction(() => statsShare === false);
    assert.equal(await page.evaluate(async () => (await api('/api/stats-share')).share), false);
    await page.click('#statsShareBox .st-switch');
    await page.waitForFunction(() => statsShare === true);
    assert.match(await page.textContent('#statsShareBox'), /Never your items, prices, buyers or name/);
    await go(page, 'Dashboard');
  });
  await check('import past sales: CSV, column match, preview, import, undo', viewport, async page => {
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
    const before = await page.evaluate(() => ({items: db.items.length, trades: (db.trades || []).length}));
    await page.evaluate(() => { settingsSection = 'data'; navigate('Account'); render(); });
    await page.click('[data-settings-panel="data"] [data-im-open]');
    await page.waitForSelector('.im-sheet.open [data-im-file]', {state: 'attached'});
    await page.setInputFiles('.im-sheet [data-im-file]', {name: 'my-sales.csv', mimeType: 'text/csv',
      buffer: Buffer.from('Item name,Paid,Sold for,Date sold,Platform\nUI import tee,2,15,03/11/2025,Depop\nUI import cap,1.50,"9,50",13/11/2025,\nUI import scarf,3,,,\n')});
    await page.waitForSelector('.im-sheet .im-summary');
    assert.match(await page.textContent('.im-sheet .im-summary'), /2\s*sales[\s\S]*1\s*pieces in stock/);
    assert.equal(await page.$eval('.im-sheet [data-im-map="sale"]', el => el.selectedOptions[0].textContent), 'Sold for');
    await page.click('.im-sheet [data-im-go="all"]');
    await page.waitForSelector('.im-sheet [data-im-undo]');
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
    const after = await page.evaluate(() => ({items: db.items.length, trades: db.trades.length, depop: db.trades.find(t => t.name === 'UI import tee')?.platform, cap: db.trades.find(t => t.name === 'UI import cap')?.amount}));
    assert.deepEqual(after, {items: before.items + 3, trades: before.trades + 2, depop: 'Depop', cap: 9.5});
    await page.click('.im-sheet [data-im-undo]');
    await page.waitForFunction(n => db.items.length === n && !cloudSaving && !pendingLocal, before.items);
    assert.equal(await page.evaluate(() => db.trades.length), before.trades);
    await page.evaluate(() => { settingsSection = 'account'; navigate('Dashboard'); render(); });
  });
  await check('community wins: post, pip, comment, delete', viewport, async page => {
    await page.evaluate(async () => {
      if (!profile?.username) { const r = await api('/api/profile', {method: 'PUT', body: JSON.stringify({username: 'ui_tester', shareRevenue: false})}); profile = r.profile || {...profile, username: 'ui_tester'}; }
      navigate('Profile'); render();
    });
    await page.waitForSelector('.wins-panel [data-win-new]');
    await page.waitForFunction(() => winsLoaded);
    await page.click('.wins-panel [data-win-new]');
    await page.waitForSelector('.win-sheet.open [data-win-kind="text"]');
    await page.click('.win-sheet [data-win-kind="text"]');
    await page.fill('.win-sheet textarea', 'First hundred-pound week');
    await page.click('.win-sheet [type="submit"]');
    await page.waitForFunction(() => wins.some(w => w.body === 'First hundred-pound week'));
    const id = await page.evaluate(() => wins.find(w => w.body === 'First hundred-pound week').id);
    const card = '[data-win="' + id + '"]';
    await page.waitForSelector(card);
    await page.click(card + ' [data-win-pip]');
    await page.waitForFunction(i => wins.find(w => w.id === i).pipped === true && wins.find(w => w.id === i).pips === 1, id);
    await page.click(card + ' [data-win-comments]');
    await page.waitForSelector(card + ' .win-reply input');
    await page.fill(card + ' .win-reply input', 'Well done');
    await page.press(card + ' .win-reply input', 'Enter');
    await page.waitForFunction(i => wins.find(w => w.id === i).comments === 1, id);
    assert.match(await page.textContent(card + ' .win-thread'), /Well done/);
    await page.click(card + ' [data-win-menu]');
    await page.click(card + ' [data-win-menu]');
    await page.waitForFunction(i => !wins.some(w => w.id === i), id);
    await page.evaluate(() => { navigate('Dashboard'); render(); });
  });
  await check('help: ? opens the page topic, search filters, Vestiaire row', viewport, async page => {
    await page.evaluate(() => { navigate('Reports'); render(); });
    await page.click('#helpButton');
    await page.waitForSelector('[data-settings-panel="help"]:not([hidden]) [data-help-topic="money"][open]');
    await page.fill('[data-help-search]', 'label qr');
    await page.waitForFunction(() => document.querySelectorAll('[data-settings-panel="help"] .help-topic').length >= 1 && document.querySelectorAll('[data-settings-panel="help"] .help-topic').length < 6);
    assert.match(await page.textContent('[data-settings-panel="help"] .help-list'), /When something sells/);
    await page.fill('[data-help-search]', 'zzzqqq');
    await page.waitForFunction(() => /Nothing matches/.test(document.querySelector('[data-settings-panel="help"] .help-list')?.textContent || ''));
    await page.fill('[data-help-search]', '');
    await page.evaluate(() => { settingsSection = 'account'; navigate('Dashboard'); render(); });
  });
  await check('cross-listing: accounts, where it is listed, delist reminder, report by account', viewport, async page => {
    await page.waitForFunction(() => !cloudSaving && !pendingLocal);
    await page.evaluate(async () => { window.__xlBefore = cloneWorkspace(db); settingsSection = 'accounts'; navigate('Account'); render(); });
    try {
      const add = async (platform, name) => {
        await page.waitForSelector('[data-settings-panel="accounts"]:not([hidden]) [data-seller-add]');
        await page.selectOption('[data-settings-panel="accounts"] [data-seller-new="platform"]', platform);
        await page.fill('[data-settings-panel="accounts"] [data-seller-new="name"]', name);
        await page.click('[data-settings-panel="accounts"] [data-seller-add]');
        await page.waitForFunction(n => db.sellers?.some(s => s.name === n), name);
        await page.waitForFunction(() => !cloudSaving && !pendingLocal);
      };
      await add('Vinted', 'main_shop');
      await add('Depop', 'second_shop');
      assert.match(await page.textContent('[data-settings-panel="accounts"]'), /main_shop[\s\S]*second_shop/);
      const id = '9970';
      await page.evaluate(async () => { await persist({...db, items: [...db.items, {id: '9970', name: 'Cross-list test jacket', brand: 'Test', cost: 5, price: 20, status: 'In Stock', photos: [], stage: 'Listed', listedAt: todayUK(), purchasedAt: todayUK(), receivedAt: todayUK(), platform: 'Vinted'}]}); });
      await page.waitForFunction(() => !cloudSaving && !pendingLocal);
      await page.evaluate(i => { navigate('Stock'); render(); s2ItemOpen(i); }, id);
      await page.waitForSelector('.s2-item.open .xl-card');
      assert.match(await page.textContent('.s2-item.open .xl-card'), /Vestiaire Collective/);
      await page.click('.s2-item.open [data-xl-kit^="Depop:"]');
      await page.waitForSelector('.xl-sheet.open [data-xl-save]');
      assert.match(await page.textContent('.xl-sheet'), /List on Depop/);
      await page.fill('.xl-sheet [data-xl-url]', 'https://www.depop.com/products/main-shop-jacket-1/');
      await page.click('.xl-sheet [data-xl-save]');
      await page.waitForFunction(i => db.items.find(x => x.id === i).onDepop === true, id);
      await page.waitForFunction(() => !cloudSaving && !pendingLocal);
      await page.click('.s2-item.open [data-seller-pick]');
      await page.click('.xl-sheet [data-seller-set^="main-shop:"]');
      await page.waitForFunction(i => db.items.find(x => x.id === i).seller === 'main-shop', id);
      await page.waitForFunction(() => !cloudSaving && !pendingLocal);
      // Sells on Vinted while still up on Depop: the inbox says to take it down.
      await page.evaluate(async i => { await persist(recordSale(db, i, 25, todayUK())); render(); }, id);
      await page.waitForFunction(() => !cloudSaving && !pendingLocal);
      assert.deepEqual(await page.evaluate(i => xlToRemove(db.items.find(x => x.id === i)), id), ['Depop']);
      assert.ok(await page.evaluate(i => ibEntries().some(e => e.id === 'delist:' + i && e.group === 'now'), id));
      await page.evaluate(() => { navigate('Reports'); render(); });
      await page.waitForSelector('.sellers-report');
      const want = await page.evaluate(() => db.trades.filter(t => db.items.find(i => i.id === t.itemId)?.seller === 'main-shop').length);
      assert.match(await page.textContent('.sellers-report'), new RegExp('main_shop[^·]*· ' + want + ' sales?'));
      await page.evaluate(i => { navigate('Stock'); render(); s2ItemOpen(i); }, id);
      await page.click('.s2-item.open [data-xl-done^="Depop:"]');
      await page.waitForFunction(i => xlToRemove(db.items.find(x => x.id === i)).length === 0, id);
      await page.waitForFunction(() => !cloudSaving && !pendingLocal);
    } finally {
      await page.evaluate(async () => { try { s2ItemClose(); } catch {} document.querySelector('.xl-sheet')?.remove(); stockSeller = ''; settingsSection = 'account'; await persist(window.__xlBefore); navigate('Dashboard'); render(); });
      await page.waitForFunction(() => !cloudSaving && !pendingLocal);
    }
  });
  await check('reports: period chips, tiles, downloads, ledger', viewport, async page => {
    await go(page, 'Reports');
    await page.waitForSelector('.rep .rep-tile.big');
    const chips = await page.$$('.rep-months [data-report-month]');
    if (chips.length > 1) { await chips[1].click(); await page.waitForFunction(() => document.querySelectorAll('.rep-months [aria-pressed=true]')[0]?.dataset.reportMonth !== ''); }
    await page.click('.rep-months [data-report-month=""]');
    assert.ok(await page.$('.rep [data-trade=csv]') && await page.$('.rep [data-trade=print]'));
    assert.ok(await page.$('.rep .tax-card'));
    await page.click('.rep .report-ledger summary');
    await page.waitForSelector('.rep .report-ledger[open]');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.click('.rep .report-ledger summary');
  });
  await check('settings: grouped rows, one sign-out, business saves', viewport, async page => {
    await page.evaluate(() => { settingsSection = 'account'; navigate('Account'); render(); });
    await page.waitForSelector('.st-panel:not([hidden]) .st-identity');
    await page.waitForTimeout(800);
    assert.equal(await page.$$eval('.st-panel:not([hidden]) [data-sign-out]', b => b.length), 1, 'one sign-out after passkeys load');
    for (const id of ['notifications', 'data', 'advanced', 'business']) {
      await page.evaluate(id => { settingsSection = id; render(); }, id);
      await page.waitForSelector('[data-settings-panel=' + id + ']:not([hidden]) .st-group');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, id + ' fits');
    }
    await page.click('[data-biz-structure=ltd]');
    await page.waitForSelector('[name=companyNumber]:visible');
    await page.click('[data-biz-structure=sole]');
    await page.fill('#businessForm [name=name]', 'Test Trading');
    await page.click('#businessSave');
    await page.waitForFunction(() => db.business?.name === 'Test Trading' && !cloudSaving);
  });
  await check('item editor: cards, sticky header and save, both panes', viewport, async page => {
    await page.evaluate(() => openItem(db.items.find(i => !i.deletedAt && i.status === 'In Stock')));
    await page.waitForSelector('#modal.ed2[open] .ed-card');
    const r = await page.evaluate(() => ({cards: [...document.querySelectorAll('#detailsPane .ed-card .ed-card-title')].map(h => h.textContent), name: !!document.querySelector('.ed-piece [name=name]'), cost: !!document.querySelector('.ed-money [name=cost]'), tabsInHead: !!document.querySelector('.sheet-heading .editor-tabs'), overflow: document.getElementById('modal').scrollWidth > document.getElementById('modal').clientWidth + 1}));
    assert.deepEqual(r.cards.slice(0, 3), ['The piece', 'Price', 'Buying']); assert.ok(r.name && r.cost && r.tabsInHead); assert.equal(r.overflow, false);
    await page.fill('#form [name=price]', '41');
    await page.click('[data-pane=listing]');
    await page.waitForSelector('#listingPane:not([hidden]) .ed-card [name=listingTitle]');
    await page.click('#saveItem');
    await page.waitForFunction(() => !document.getElementById('modal').open);
    assert.ok(await page.evaluate(() => db.items.some(i => i.price === 41)), 'price saved');
  });
  await check('expenses: periods, category filter, stock bought, actions', viewport, async page => {
    await page.evaluate(() => { if (!db.expenses.length) db = {...db, expenses: [['Mailing bags', 4.5, 'Packaging', null, todayUK(), '']]}; });
    await go(page, 'Expenses');
    await page.click('[data-exp-period=all]');
    await page.waitForSelector('.exp .exp-cat');
    await page.click('.exp-cat');
    await page.waitForSelector('.exp-cat.on');
    await page.click('.exp-cat.on');
    await page.waitForFunction(() => !document.querySelector('.exp-cat.on'));
    await page.click('#expList [data-tx-sheet]');
    await page.waitForSelector('.row-sheet.open [data-row-act]');
    await page.click('.row-sheet [data-row-sheet-close].cancel');
    await page.click('[data-view-expense=clothing]');
    await page.waitForFunction(() => document.querySelector('[data-view-expense=clothing]')?.getAttribute('aria-pressed') === 'true');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.click('[data-view-expense=business]');
  });
  await check('transactions: grouped by day, search filters', viewport, async page => {
    await go(page, 'Activity');
    await page.waitForSelector('.tx .tx-row');
    const before = await page.$$eval('.tx-row', r => r.length);
    assert.ok(await page.$('.tx-day h3'), 'day headings');
    await page.fill('#txSearch', 'zzzz-no-match');
    await page.waitForSelector('.tx-empty');
    await page.fill('#txSearch', '');
    await page.waitForFunction(n => document.querySelectorAll('.tx-row').length === n, before);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
  });
  await check('long parcel rows fit the screen', viewport, async page => {
    await page.evaluate(() => {
      let d = db;
      for (const item of d.items.filter(i => i.status === 'In Stock').slice(0, 3)) {
        d = recordSale(d, item.id, 25, todayUK()); d = advanceOrder(d, item.id, 'Posted', todayUK());
        Object.assign(d.items.find(i => i.id === item.id), {name: 'Very Long Vintage Ralph Lauren Quarter Zip Jumper Navy Medium', shipCarrier: 'InPost', shipTracking: 'JJD0002212127199444', shipDeliveredAt: todayUK()});
      }
      db = d; render();
    });
    await page.waitForSelector('.ship-way-row');
    const widths = await page.evaluate(() => [Math.max(...[...document.querySelectorAll('.ship-way-row, .ship-way-panel, .ship-way-text small')].map(e => e.getBoundingClientRect().right)), document.querySelector('main').getBoundingClientRect().right]);
    assert.ok(widths[0] <= widths[1] + 1, 'On the way row sticks out past the page: ' + widths.join(','));
  });
  await check('notifications panel: order and switches', viewport, async page => {
    await page.evaluate(() => { settingsSection = 'notifications'; navigate('Account'); render(); });
    const panel = '[data-settings-panel="notifications"]';
    await page.waitForSelector(panel + ' #deviceNotificationPreferences');
    const titles = await page.$$eval(panel + ' .st-title', els => els.map(e => e.textContent));
    assert.deepEqual(titles, ['This device', 'What Pip sends you', 'Email', 'While Stockroom is open']);
    assert.ok(['On', 'Off', 'Blocked', 'Not here'].includes(await page.textContent('#notificationPill')));
    await page.waitForFunction(() => !document.querySelector('[data-push-pref]')?.disabled);
    const before = await page.isChecked('[data-push-pref="pip"]');
    await page.click('#pushChoices .st-row:has([data-push-pref="pip"]) .st-switch'); await page.waitForTimeout(500);
    await page.evaluate(() => render()); await page.waitForTimeout(300);
    assert.equal(await page.isChecked('[data-push-pref="pip"]'), !before, 'push choice saved');
    await page.click('#pushChoices .st-row:has([data-push-pref="pip"]) .st-switch');
    await page.waitForFunction(b => ibPrefs && ibPrefs.pip === b, before);
    const sound = await page.evaluate(() => soundOn());
    await page.click('.sound-row .st-switch'); await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => soundOn()), !sound, 'sound switch saved');
    await page.click('.sound-row .st-switch');
  });
  await check('settings list: grouped, searchable', viewport, async page => {
    const phone = viewport.width < 500;
    if (phone) await go(page, 'Profile'); else await page.evaluate(() => { settingsSection = 'account'; navigate('Account'); render(); });
    const root = phone ? '.me-hub .sti' : '.settings-navigation .sti';
    await page.waitForSelector(root + ' .sti-row');
    const titles = await page.$$eval(root + ' .sti-title', els => els.map(e => e.textContent));
    for (const t of ['Selling', 'Plan', 'App', 'Help']) assert.ok(titles.includes(t), 'group ' + t);
    assert.ok(await page.isVisible(root + ' .sti-signout'), 'sign out at the bottom');
    await page.fill(root + ' [data-sti-filter]', 'invite');
    const shown = await page.$$eval(root + ' .sti-row', els => els.filter(e => e.offsetParent).map(e => e.textContent.trim()));
    assert.equal(shown.length, 1, 'search leaves one row: ' + shown.join(' | '));
    assert.ok(shown[0].includes('Invite friends'));
    await page.fill(root + ' [data-sti-filter]', 'zzzz');
    assert.ok(await page.isVisible(root + ' .sti-empty'), 'empty message');
    await page.fill(root + ' [data-sti-filter]', '');
    await page.click(root + ' .sti-row[data-settings-section="plan"]'); await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => tab + ':' + settingsSection), 'Account:plan');
    if (!phone) assert.ok(await page.isVisible('.settings-navigation .sti-row[data-settings-section="plan"][aria-current]'), 'active row marked');
  });
  await check('label viewer + back', viewport, async page => {
    // Only this item awaits posting, so it's always on screen however many earlier tests ran.
    const lid = await page.evaluate(() => { const id = db.items.find(i => i.status === 'In Stock').id; let d = recordSale(db, id, 30, todayUK()); for (const t of d.trades) if (t.itemId !== id && !t.postedAt && tradeStatus(t) === 'Sold') t.postedAt = t.soldAt; d.items.find(i => i.id === id).shipLabel = '/favicon.svg'; db = d; render(); return id; });
    const show = '[data-label-show="' + lid + '"]';
    await page.click(show);
    await page.waitForSelector('.label-view .label-frame');
    await page.click('.label-view [data-label-close]');
    assert.equal(await page.$('.label-view'), null, 'label closes with its button');
    await page.click(show);
    await page.waitForSelector('.label-view');
    await page.goBack(); await page.waitForTimeout(300);
    assert.equal(await page.$('.label-view'), null, 'phone back closes the label');
    assert.equal(await page.evaluate(() => tab), 'Dashboard', 'back closed the label without leaving Home');
    await go(page, 'Stock'); await go(page, 'Activity');
    await page.goBack(); await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => tab), 'Stock', 'back returns to the previous screen');
    await page.evaluate(() => openItem(db.items[0]));
    await page.waitForSelector('#modal[open]');
    await page.goBack(); await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => document.getElementById('modal').open), false, 'back closes the item sheet');
    assert.equal(await page.evaluate(() => tab), 'Stock');
    if (viewport.width < 500) {
      await go(page, 'Profile');
      await page.waitForSelector('.me-hub .sti-row');
      assert.ok(!(await page.isVisible('#accountMenu')), 'no ☰ menu on phone');
      await page.click('.me-hub .sti-me[data-settings-section="account"]'); await page.waitForTimeout(400);
      assert.equal(await page.evaluate(() => tab), 'Account');
      assert.ok(await page.isVisible('#screenBack'), 'back button on Settings');
      await page.click('#screenBack'); await page.waitForTimeout(400);
      assert.equal(await page.evaluate(() => tab), 'Profile', 'header back returns to Profile');
    }
  });
  await check('editor measure + crosslist', viewport, async page => {
    await page.evaluate(() => openFullItem(db.items.find(i => i.status === 'In Stock')));
    await page.waitForSelector('#measureBtn', {state: 'attached'});
    await page.waitForSelector('#crosslist', {state: 'attached'});
  });
  await check('item editor + Pip price', viewport, async page => {
    await page.evaluate(() => openFullItem(db.items.find(i => i.status === 'In Stock')));
    await page.waitForSelector('#modal .pg-hint');
  });
}
await browser.close();
server.kill();
if (failures.length) { console.log('\n' + failures.length + ' UI check(s) failed'); process.exit(1); }
console.log('\nAll UI checks passed');
