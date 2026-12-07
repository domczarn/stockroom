import {buildPushPayload} from '@block65/webcrypto-web-push';
import {HttpError,readBody} from './security.js';

const options = {
  message:{body:'You have a new message in Stockroom.',tab:'Profile'},
  friend:{body:'There’s an update to your Stockroom friends.',tab:'Profile'},
  purchase:{body:'Verified Vinted purchase details were updated in Stockroom.',tab:'Stock'},
  receipt:{body:'A verified Vinted sale receipt is ready to review.',tab:'Sale receipts'},
  gmail:{body:'New Vinted email updates are ready to review.',tab:'Vinted updates'},
  access:{body:'Someone requested access to Stockroom. Open Admin to review.',tab:'Admin'},
  testmessage:{body:'Stockroom test. Tap to open your selected conversation.',tab:'Profile'},
  test:{body:'Stockroom notifications are working on this device.',tab:'Dashboard'},
  nudge:{body:'Pip has an update on your stock.',tab:'Dashboard'},
  post:{body:'You have parcels to post.',tab:'Inbox'},
  win:{body:'Someone gave your win some love.',tab:'Profile'},
  report:{body:'A Community post or comment was reported. Open Community to check it.',tab:'Profile'}
};
// Which switch in Settings → Notifications each kind of push answers to. Tests and admin alerts always go.
const GROUPS={message:'messages',friend:'messages',purchase:'sales',receipt:'sales',gmail:'sales',nudge:'pip',post:'post',win:'messages'};
export const PUSH_DEFAULTS={post:true,sales:true,messages:true,pip:true,quiet:true,tz:'Europe/London',cur:'£'};
const CURRENCIES=['£','€','zł','Kč','Ft','lei','kr'];
// What a new Vinted email says, as a push: "Sold: Nike hoodie" / "£25 to jsmith. Tap to see what to post."
export function eventCopy(events,cur='£'){
  const money=n=>{const v=Number(n);if(!(v>0))return '';const t=Number.isInteger(v)?String(v):v.toFixed(2);return ['£','€'].includes(cur)?cur+t:t+' '+cur;};
  const name=e=>String(e.title||'An order').slice(0,60);
  const sold=events.filter(e=>e.type==='sold');
  if(sold.length&&sold.length===events.length){
    if(sold.length===1){const e=sold[0];return {title:('Sold: '+name(e)).slice(0,58),body:[money(e.amount),e.buyer?'to '+e.buyer:''].filter(Boolean).join(' ')+(money(e.amount)||e.buyer?'. ':'')+'Tap to see what to post.'};}
    const total=sold.reduce((s,e)=>s+(Number(e.amount)||0),0);
    return {title:sold.length+' new sales',body:(sold.slice(0,2).map(name).join(', ')+(sold.length>2?' and '+(sold.length-2)+' more':'')+(total?'. '+money(total)+' in total.':'.')).slice(0,178)};
  }
  if(events.length===1){
    const e=events[0];
    const one={label:['Shipping label ready',name(e)+': the QR code is in Stockroom, ready to scan at drop-off.'],completed:['Order complete',name(e)+': the money’s on its way to your balance.'],
      delivered:['Delivered',name(e)+' has reached the buyer.'],collect:['Ready to collect',(e.place?'At '+String(e.place).slice(0,80):'Your parcel is waiting')+(e.until?', by '+new Date(e.until+'T12:00:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'}):'')+'. Tap for the QR code.'],refund:['Refund or cancellation',name(e)+'. Check it in Stockroom.'],fee:['Vinted invoice','Added to your business expenses.']}[e.type];
    if(one)return {title:one[0],body:one[1]};
  }
  const counts={};for(const e of events)counts[e.type]=(counts[e.type]||0)+1;
  const words={collect:['parcel to collect','parcels to collect'],sold:['sale','sales'],label:['label','labels'],completed:['completed order','completed orders'],delivered:['delivery','deliveries'],refund:['refund','refunds'],fee:['invoice','invoices']};
  return {title:events.length+' Vinted updates',body:Object.entries(counts).map(([t,n])=>n+' '+(words[t]||['update','updates'])[n===1?0:1]).join(', ')+'.'};
}
function cleanPrefs(raw){
  const out={...PUSH_DEFAULTS};
  for(const k of ['post','sales','messages','pip','quiet'])if(typeof raw?.[k]==='boolean')out[k]=raw[k];
  if(CURRENCIES.includes(raw?.cur))out.cur=raw.cur;
  if(typeof raw?.tz==='string'&&raw.tz.length<=64&&/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(raw.tz)){
    try{new Intl.DateTimeFormat('en-GB',{timeZone:raw.tz});out.tz=raw.tz;}catch{}
  }
  return out;
}
// The table was never in a migration, so make it on first use.
const pushPrefsReady=new WeakMap();
const pushPrefsTable=env=>{
  if(!pushPrefsReady.has(env.DB))pushPrefsReady.set(env.DB,env.DB.prepare('CREATE TABLE IF NOT EXISTS push_prefs (owner_id TEXT PRIMARY KEY, prefs TEXT NOT NULL, updated_at TEXT NOT NULL)').run().catch(e=>{pushPrefsReady.delete(env.DB);throw e;}));
  return pushPrefsReady.get(env.DB);
};
export async function pushPrefs(env,ownerId){
  const row=await env.DB.prepare('SELECT prefs FROM push_prefs WHERE owner_id=?').bind(ownerId).first().catch(()=>null);
  try{return cleanPrefs(row?JSON.parse(row.prefs):{});}catch{return {...PUSH_DEFAULTS};}
}
// Quiet hours: nothing between 10pm and 8am in the seller's own time zone.
export function quietNow(prefs,now=new Date()){
  if(!prefs.quiet)return false;
  const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:prefs.tz||'Europe/London',hour:'numeric',hourCycle:'h23'}).format(now));
  return hour>=22||hour<8;
}
const subject='https://stockroom.bookednpaid.com';
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const keyPattern=/^[A-Za-z0-9_-]+$/;

function endpointAllowed(value){
  if(typeof value!=='string'||value.length>2500)return false;
  try{
    const url=new URL(value);
    if(url.protocol!=='https:'||url.port||url.username||url.password||url.hash||url.pathname==='/')return false;
    const host=url.hostname;
    return ['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(host)
      || host.endsWith('.push.apple.com') || host.endsWith('.notify.windows.com');
  }catch{return false;}
}
function validKeys(keys){
  return keys&&typeof keys.p256dh==='string'&&keys.p256dh.length===87&&keyPattern.test(keys.p256dh)
    &&typeof keys.auth==='string'&&keys.auth.length===22&&keyPattern.test(keys.auth);
}
async function vapidKeys(env,create=false){
  const query=()=>env.DB.prepare("SELECT public_key,private_key FROM push_keys WHERE id='default'").first();
  let keys=await query();
  if(!keys&&create){
    const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
    const publicKey=b64url(new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey)));
    const privateKey=(await crypto.subtle.exportKey('jwk',pair.privateKey)).d;
    await env.DB.prepare("INSERT INTO push_keys(id,public_key,private_key) VALUES ('default',?,?) ON CONFLICT(id) DO NOTHING")
      .bind(publicKey,privateKey).run();
    keys=await query();
  }
  return keys&&{subject,publicKey:keys.public_key,privateKey:keys.private_key};
}

async function deliver(env,row,keys,kind,chat,body,extra={}){
  try{
    const subscription=JSON.parse(row.subscription);
    if(!endpointAllowed(subscription.endpoint)||!validKeys(subscription.keys))return false;
    const conversation=(kind==='message'||kind==='testmessage')&&/^[a-f0-9]{64}$/.test(chat||'')?chat:null;
    const titles={purchase:'New stock added',gmail:'Vinted update',receipt:'Sale receipt ready',message:'New message',nudge:'Pip',post:'Time to post'};
    const title=typeof extra.title==='string'&&extra.title?extra.title.slice(0,58):titles[kind]||'Stockroom';
    const data=JSON.stringify({title,...(Number.isInteger(extra.badge)&&extra.badge>0?{badge:Math.min(extra.badge,99)}:{}),body:typeof body==='string'&&body?body.slice(0,180):options[kind].body,tab:extra.tab==='Inbox'?'Inbox':options[kind].tab,kind,tag:'stockroom-'+kind+(conversation?'-'+conversation:''),...(conversation?{chat:conversation}:{})});
    const payload=await buildPushPayload({data,options:{ttl:3600}},subscription,keys);
    const response=await fetch(subscription.endpoint,{...payload,redirect:'manual',signal:AbortSignal.timeout(8000)});
    if([404,410].includes(response.status)){
      await env.DB.prepare('DELETE FROM push_devices WHERE endpoint=? AND owner_id=? AND updated_at=?')
        .bind(subscription.endpoint,row.owner_id,row.updated_at).run();
    }
    await response.body?.cancel();
    return response.ok;
  }catch{return false;}
}

async function deliverToAccount(env,ownerId,kind,chat,body,extra){
  if(!ownerId)return;
  if(GROUPS[kind]){
    const prefs=await pushPrefs(env,ownerId);
    if(!prefs[GROUPS[kind]]||quietNow(prefs))return;
    if(Array.isArray(extra?.events)&&extra.events.length){const copy=eventCopy(extra.events,prefs.cur);body=copy.body;extra={...extra,title:copy.title,...(extra.events.some(e=>e.type==='collect')?{tab:'Inbox'}:{})};}
  }
  const rows=await env.DB.prepare('SELECT * FROM push_devices WHERE owner_id=? ORDER BY updated_at DESC LIMIT 8').bind(ownerId).all();
  if(!rows.results.length)return;
  const keys=await vapidKeys(env);
  if(!keys)return;
  const results=await Promise.all(rows.results.map(row=>deliver(env,row,keys,kind,chat,body,extra)));
  console.info('stockroom-push',kind,{accepted:results.filter(Boolean).length,attempted:results.length});
}

export const pushAccount = (env, ownerId, kind, body, extra) => deliverToAccount(env, ownerId, kind, null, body, extra);
export function notifyAccount(context,env,ownerId,kind,chat,body,extra){
  if(context?.waitUntil)context.waitUntil(deliverToAccount(env,ownerId,kind,chat,body,extra).catch(()=>{}));
}
export function notifyOwner(context,env,kind){
  if(!context?.waitUntil)return;
  context.waitUntil((async()=>{
    const owner=await env.DB.prepare('SELECT user_id FROM profiles WHERE owner=1 LIMIT 1').first();
    await deliverToAccount(env,owner?.user_id,kind);
  })().catch(()=>{}));
}

export async function pushRoute(request,url,env,user,findConnection){
  if(url.pathname==='/api/push/config'&&request.method==='GET'){
    const {publicKey}=await vapidKeys(env,true);
    return {publicKey};
  }
  if(url.pathname==='/api/push/prefs'){
    if(request.method==='GET')return pushPrefs(env,user.id);
    if(request.method!=='PUT')throw new HttpError(405,'Method not allowed.');
    const prefs=cleanPrefs(await readBody(request,2000));
    try{
      await pushPrefsTable(env);
      await env.DB.prepare('INSERT INTO push_prefs(owner_id,prefs,updated_at) VALUES (?,?,?) ON CONFLICT(owner_id) DO UPDATE SET prefs=excluded.prefs,updated_at=excluded.updated_at')
        .bind(user.id,JSON.stringify(prefs),new Date().toISOString()).run();
    }catch{throw new HttpError(503,'Couldn’t save your notification choices yet. Try again in a little while.');}
    return prefs;
  }
  if(url.pathname!=='/api/push/device'&&url.pathname!=='/api/push/test')throw new HttpError(404,'Not found.');
  if(!['PUT','POST','DELETE'].includes(request.method))throw new HttpError(405,'Method not allowed.');
  const body=await readBody(request,5500);
  if(!endpointAllowed(body?.endpoint))throw new HttpError(400,'This browser’s push service is unsupported.');
  if(url.pathname==='/api/push/test'&&request.method==='POST'){
    const row=await env.DB.prepare('SELECT * FROM push_devices WHERE endpoint=? AND owner_id=?').bind(body.endpoint,user.id).first();
    if(!row)throw new HttpError(404,'Enable notifications on this device first.');
    const chat=body.chat;
    if(chat!==undefined){
      if(typeof chat!=='string'||!/^[a-f0-9]{64}$/.test(chat))throw new HttpError(400,'Choose a valid conversation.');
      const connection=await findConnection(env,user.id,chat);
      if(connection?.state!=='accepted')throw new HttpError(404,'Conversation unavailable.');
    }
    const keys=await vapidKeys(env);
    if(!keys||!await deliver(env,row,keys,chat?'testmessage':'test',chat))throw new HttpError(502,'The push service did not accept this notification. Re-enable notifications and try again.');
    return {ok:true};
  }
  if(url.pathname!=='/api/push/device')throw new HttpError(405,'Method not allowed.');
  if(request.method==='DELETE'){
    await env.DB.prepare('DELETE FROM push_devices WHERE endpoint=? AND owner_id=?').bind(body.endpoint,user.id).run();
    return {ok:true};
  }
  if(request.method!=='PUT')throw new HttpError(405,'Method not allowed.');
  if(!validKeys(body.keys))throw new HttpError(400,'Invalid push subscription.');
  const subscription=JSON.stringify({endpoint:body.endpoint,expirationTime:null,keys:{p256dh:body.keys.p256dh,auth:body.keys.auth}});
  await env.DB.prepare('INSERT INTO push_devices(endpoint,owner_id,subscription,updated_at) VALUES (?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET owner_id=excluded.owner_id,subscription=excluded.subscription,updated_at=excluded.updated_at')
    .bind(body.endpoint,user.id,subscription,new Date().toISOString()).run();
  const overflow=await env.DB.prepare('SELECT endpoint FROM push_devices WHERE owner_id=? ORDER BY updated_at DESC,endpoint DESC LIMIT 100 OFFSET 8').bind(user.id).all();
  for(const row of overflow.results)await env.DB.prepare('DELETE FROM push_devices WHERE endpoint=? AND owner_id=?').bind(row.endpoint,user.id).run();
  return {ok:true};
}
