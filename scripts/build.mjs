import {build,transform} from 'esbuild';
import {resolve} from 'node:path';
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const files = ['index.html','login.html','welcome.html','welcome.css','panel.css','welcome.js','login.css','privacy.html','terms.html','gmail.js','compat.js','business.js','sync.js','app.js','region.js','i18n.js','i18n-pl.js','i18n-fr.js','i18n-de.js','finance-insights.js','shell.js','screenshots.js','revenue.js','pricing.js','tax.js','finance.js','performance.js','addstock.js','refresh.js','autoupdate.js','reveal.js','iap.js','customer.js','expenses.js','settings.js','billing.js','admin.js','announce.js','studio.js','pipai.js','grow.js','island.js','pipplus.js','mobilehome.js','onboarding.js','shipqr.js','nav.js','editor.js','tutorial.js','collect.js','inbox.js','autopilot.js','crosslist.js','sellers.js','help.js','wins.js','import.js','simple.js','haul.js','vintedin.js','vintedorders.js','seo.css','seo-calc.js','anonstats.js','screenread.js','costfill.js','growth.js','settingshome.js','trial.js','start.js','orders.js','labels.css','app.css','resources.js','resources-data.json','seed.json','receipt.js','listing.js','experience.js','manifest.webmanifest','favicon.svg','icon.svg','pip.svg','pip-orb.svg','constellation.svg','social.js','exports.js','trading.js','bulk.js','stock.js','stocknew.js','market.js','notifications.js','stockroom-sw.js'];
const assets = {};
for (const file of files) {
  const source=await readFile('web/'+file,'utf8');
  assets['/'+file]=file.endsWith('.js')?(await transform(source,{target:'es2019',minifyWhitespace:true,minifySyntax:true})).code
    :file.endsWith('.css')?(await transform(source,{loader:'css',minify:true,target:['safari14','chrome100']})).code:source;
}
{ // Search: guides and tools at clean URLs, the landing page's structured data, and the list the Worker serves sitemap/llms from.
  const {seoPages,renderPage,enrichLanding} = await import('./seo.mjs');
  const pages = await seoPages();
  for (const p of pages) assets['/seo/' + p.slug + '.html'] = renderPage(p, pages);
  assets['/seo-pages.json'] = JSON.stringify(pages.map(({slug, title, description, updated}) => ({slug, title, description, updated})));
  assets['/welcome.html'] = enrichLanding(assets['/welcome.html']);
}
assets['/og-image.png']={base64:(await readFile('web/og-image.png')).toString('base64'),type:'image/png'};
assets['/vinted-spreadsheet-template.csv']={base64:(await readFile('web/vinted-spreadsheet-template.csv')).toString('base64'),type:'text/csv'};
assets['/dialog-polyfill.js']=await readFile('node_modules/dialog-polyfill/dist/dialog-polyfill.js','utf8');
assets['/dialog-polyfill.css']=(await readFile('node_modules/dialog-polyfill/dist/dialog-polyfill.css','utf8')).replace(/(^|\n)(dialog|\._dialog_overlay)/g,'$1.dialog-fallback $2');
// The app's ES modules (web/modules/), bundled into one script that loads before the older page scripts.
const modules = await build({entryPoints:['web/modules/index.js'],bundle:true,platform:'browser',format:'iife',minify:true,target:'es2019',write:false});
assets['/modules.js']=modules.outputFiles[0].text;
const qr = await build({
  stdin:{contents:"import QRCode from 'qrcode/lib/core/qrcode.js'; window.stockroomQrMatrix = value => QRCode.create(value, {errorCorrectionLevel:'M'}).modules;",resolveDir:resolve('.')},
  bundle:true,platform:'browser',format:'iife',minify:true,write:false
});
assets['/stock-qr.js']=qr.outputFiles[0].text;
const login = await build({entryPoints:['web/login-src.js'],bundle:true,platform:'browser',format:'iife',minify:true,target:'es2019',write:false});
assets['/login.js']=login.outputFiles[0].text;
const passkeyKit = await build({stdin:{contents:"import {startRegistration,browserSupportsWebAuthn} from '@simplewebauthn/browser'; window.stockroomPasskeys = {startRegistration, browserSupportsWebAuthn};",resolveDir:resolve('.')},bundle:true,platform:'browser',format:'iife',minify:true,target:'es2019',write:false});
assets['/passkeys.js']=passkeyKit.outputFiles[0].text;
assets['/receipt-ocr.js']=await readFile('node_modules/tesseract.js/dist/tesseract.esm.min.js','utf8');
assets['/receipt-ocr-worker.js']=await readFile('node_modules/tesseract.js/dist/worker.min.js','utf8');
assets['/barcode.js']=await readFile('node_modules/jsbarcode/dist/barcodes/JsBarcode.code128.min.js','utf8');
for(const f of ['apple-touch-icon.png','icon-192.png','icon-maskable.png'])assets['/'+f]={base64:(await readFile('web/'+f)).toString('base64'),type:'image/png'};
assets['/pip-wave.gif']={base64:(await readFile('web/pip-wave.gif')).toString('base64'),type:'image/gif'};   // login email
{ // The Chrome extension, zipped for download from Settings → Connections.
  const {zip} = await import('./zip.mjs');
  const {readdir} = await import('node:fs/promises');
  const names = (await readdir('extension')).sort();
  assets['/stockroom-extension.zip'] = {base64: zip(await Promise.all(names.map(async name => ({name: 'stockroom-extension/' + name, data: await readFile('extension/' + name)})))).toString('base64'), type: 'application/zip'};
}
assets['/pip-icon.png']={base64:(await readFile('web/pip-icon.png')).toString('base64'),type:'image/png'};
assets['/geist.woff2']={base64:(await readFile('node_modules/geist/dist/fonts/geist-sans/Geist-Variable.woff2')).toString('base64'),type:'font/woff2'};
assets['/geist-mono.woff2']={base64:(await readFile('node_modules/geist/dist/fonts/geist-mono/GeistMono-Variable.woff2')).toString('base64'),type:'font/woff2'};
// One script instead of ~50: the app's start-up scripts, joined in page order, compress better together and load as
// a single request. Each file is still written out on its own (some load on demand). The page loads the bundle.
if(!process.env.NO_BUNDLE){
  const tags=[...assets['/index.html'].matchAll(/<script src="([^"]+)" defer><\/script>/g)];
  const names=tags.map(m=>m[1]).filter(n=>typeof assets['/'+n]==='string');
  assets['/app-bundle.js']='"use strict";\n'+names.map(n=>'/* '+n+' */\n'+assets['/'+n]).join('\n;\n');
  let html=assets['/index.html'],first=true;
  for(const n of names)html=html.replace('<script src="'+n+'" defer></script>',()=>{const t=first?'<script src="app-bundle.js" defer></script>':'';first=false;return t;});
  assets['/index.html']=html;
  console.log('Bundled',names.length,'start-up scripts');
}
// Build version: open apps poll /version.json and reload when it changes.
const version=createHash('sha256').update(JSON.stringify(assets)).digest('hex').slice(0,12);
assets['/version.json']=JSON.stringify({version});
assets['/index.html']=assets['/index.html'].replace('<meta charset="utf-8">','<meta charset="utf-8"><meta name="stockroom-version" content="'+version+'">');
assets['/'] = assets['/index.html'];
await rm('dist',{recursive:true,force:true});
await mkdir('dist/server',{recursive:true});
// Static files (scripts, styles, fonts, images) are served by Cloudflare straight from dist/client/s/<version>/,
// cached for a year because the version is in the path. The Worker keeps only pages, JSON, the manifest and the
// service worker, so it stays small and starts fast. Old unversioned paths still work through the Worker.
const keepInWorker=name=>/\.(?:html|json|webmanifest)$/.test(name)||name==='/'||name==='/stockroom-sw.js';
const staticNames=Object.keys(assets).filter(name=>!keepInWorker(name));
const base='/s/'+version+'/';
const escapeRe=v=>v.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const refs=new RegExp('(["\'(])\\/?('+staticNames.map(n=>escapeRe(n.slice(1))).sort((a,b)=>b.length-a.length).join('|')+')(?=["\')?#])','g');
const rewrite=text=>text.replace(refs,(_,quote,name)=>quote+base+name);
for(const name of Object.keys(assets))if(typeof assets[name]==='string'&&!/\.json$/.test(name)&&name!=='/stockroom-sw.js')assets[name]=rewrite(assets[name]);
await mkdir('dist/client'+base,{recursive:true});
for(const name of staticNames){
  const a=assets[name];
  await writeFile('dist/client'+base+name.slice(1),typeof a==='object'?Buffer.from(a.base64,'base64'):a);
}
await writeFile('dist/client/_headers','/s/*\n  Cache-Control: public, max-age=31536000, immutable\n  X-Content-Type-Options: nosniff\n');
const workerAssets=Object.fromEntries(Object.entries(assets).filter(([name])=>keepInWorker(name)));
const banner={js:'const assets = '+JSON.stringify(workerAssets)+';\nconst staticAssets = '+JSON.stringify({base,names:staticNames})+';'};
// index.js is the deployed Worker (verifies Cloudflare Access). app.js skips that wrapper for tests and local dev only.
await build({entryPoints:{index:'worker/entry.js',app:'worker/server.js'},banner,
  bundle:true,format:'esm',platform:'browser',target:'es2022',outdir:'dist/server'});
console.log('Built Stockroom Worker');
