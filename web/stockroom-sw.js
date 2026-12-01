'use strict';
// Offline: network first, last good copy when there is no signal.
// Only plain same-origin GETs are kept: the app itself, your last workspace and photos. Sign-in redirects are never cached.
const CACHE='stockroom-offline-v4';
const KEEP=/^\/(?:$|index\.html$|[\w.-]+\.(?:js|css|woff2|png|svg|webmanifest|json)$|s\/[0-9a-f]+\/[\w.-]+$|api\/(?:me|workspace|gmail|purchases)$|api\/media\/)/;
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key!==CACHE)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const request=event.request, url=new URL(request.url);
  // Shared from another app (Android share sheet → Stockroom): keep the screenshots, then open the reader.
  if(request.method==='POST'&&url.origin===self.location.origin&&url.pathname==='/share'){
    event.respondWith((async()=>{
      try{
        const form=await request.formData(), files=form.getAll('shots').filter(f=>f&&f.size&&/^image\//.test(f.type)).slice(0,20);
        const cache=await caches.open('stockroom-shared');
        await Promise.all((await cache.keys()).map(k=>cache.delete(k)));
        await Promise.all(files.map((f,i)=>cache.put('/shared/'+i,new Response(f,{headers:{'content-type':f.type,'x-name':encodeURIComponent(f.name||'shot-'+i)}}))));
      }catch{}
      return Response.redirect('/?open=shared',303);
    })());
    return;
  }
  if(request.method!=='GET'||url.origin!==self.location.origin||!KEEP.test(url.pathname)||url.pathname==='/version.json')return;
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    const key=request.mode==='navigate'?'/':url.pathname+url.search;
    // Photos and images never change once uploaded: show the saved copy instantly.
    // Versioned files (/s/<version>/…) never change either. When a new version arrives, drop the old ones.
    if(/^\/api\/media\/|^\/s\/|\.(?:png|svg|woff2)$/.test(url.pathname)){
      const hit=await cache.match(key);
      if(hit)return hit;
    }
    try{
      const response=await fetch(request);
      if(response.ok&&response.type==='basic'&&!response.redirected)cache.put(key,response.clone()).catch(()=>{});
      const v=url.pathname.match(/^\/s\/([0-9a-f]+)\//);
      if(v&&response.ok)cache.keys().then(keys=>{for(const k of keys){const p=new URL(k.url).pathname.match(/^\/s\/([0-9a-f]+)\//);if(p&&p[1]!==v[1])cache.delete(k);}}).catch(()=>{});
      return response;
    }catch(error){
      const cached=await cache.match(key)||(request.mode==='navigate'?await cache.match('/'):null);
      if(cached)return cached;
      throw error;
    }
  })());
});
self.addEventListener('push',event=>{
  let payload={};
  try{payload=event.data?.json()||{};}catch{}
  const views=['Dashboard','Profile','Stock','Sale receipts','Admin','Vinted updates','Inbox'];
  const tab=views.includes(payload.tab)?payload.tab:'Dashboard';
  const chat=tab==='Profile'&&/^[a-f0-9]{64}$/.test(payload.chat||'')?payload.chat:null;
  const tag=typeof payload.tag==='string'&&/^stockroom-[a-z]+(?:-[a-f0-9]{64})?$/.test(payload.tag)?payload.tag:'stockroom';
  const title=typeof payload.title==='string'&&payload.title.length<60?payload.title:'Stockroom';
  const body=typeof payload.body==='string'?payload.body.slice(0,180):'You have a new Stockroom update.';
  const kind=typeof payload.kind==='string'&&/^[a-z]{1,20}$/.test(payload.kind)?payload.kind:'';
  const count=Number.isInteger(payload.badge)&&payload.badge>0?Math.min(payload.badge,99):0;
  // Parcel reminders get a straight-to-it button; the app icon shows how many are due.
  const actions=kind==='post'?[{action:'inbox',title:'See what to post'}]:[];
  event.waitUntil(Promise.all([self.registration.showNotification(title,{
    body,icon:'/pip-icon.png',badge:'/pip-icon.png',tag,renotify:true,vibrate:[60,40,120],data:{tab,chat},actions,
    ...(kind==='post'?{requireInteraction:false,timestamp:Date.now()}:{})
  }),count&&self.navigator?.setAppBadge?self.navigator.setAppBadge(count).catch(()=>{}):Promise.resolve(),self.clients.matchAll({type:'window'}).then(windows=>{
    for(const client of windows)client.postMessage({type:'stockroom-update',tab,chat,title,body,kind});
  })]));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const tab=event.notification.data?.tab;
  const views=['Dashboard','Profile','Stock','Sale receipts','Admin','Vinted updates','Inbox'];
  const chat=tab==='Profile'&&/^[a-f0-9]{64}$/.test(event.notification.data?.chat||'')?event.notification.data.chat:null;
  const path=tab==='Inbox'?'/?open=Dashboard&inbox=1':'/?open='+encodeURIComponent(views.includes(tab)?tab:'Dashboard')+(chat?'&chat='+chat:'');
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const existing=windows.find(client=>new URL(client.url).origin===self.location.origin);
    if(existing){
      try{
        const focused=await existing.focus();
        focused.postMessage({type:'stockroom-notification',tab,chat});
        return;
      }catch{}
    }
    await self.clients.openWindow(path);
  })());
});
