'use strict';
let settingsSection='account';
const settingsSections=[['account','Account','Sign-in and cloud sync'],['business','Business','Sole trader or company, tax'],['plan','Plan & billing','Free or Pro'],['privacy','Profile & privacy','Username and sharing'],['connections','Connections','Gmail and Vinted imports'],['notifications','Notifications','Alerts on this device'],['data','Data & backups','Export and restore'],['advanced','Advanced','Legacy tools and administration']];
function parkNotificationPreferences(){const node=$('deviceNotificationPreferences'),home=$('notificationPreferencesHome');if(node&&home&&node.parentNode!==home)home.append(node);}
// Settings, iOS style: each section is a few labelled groups of rows. Ids and data attributes are unchanged.
const ST_PATHS={account:'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0',business:'M3 8h18v11H3zM8 8V5h8v3M3 13h18',plan:'m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9Z',privacy:'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6Z',connections:'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1',notifications:'M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8M13.7 21a2 2 0 0 1-3.4 0',data:'M21 8 12 3 3 8v8l9 5 9-5ZM3 8l9 5 9-5M12 13v8',advanced:'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-2.5Z',key:'M15 7a4 4 0 1 1-3.9 5H9v2H7v2H4v-3l5.1-5.1A4 4 0 0 1 15 7ZM16 8h.01',lock:'M6 11h12v10H6zM8 11V8a4 4 0 0 1 8 0v3M12 15v2',cloud:'M7 18a5 5 0 1 1 .9-9.9A6 6 0 0 1 19 10a4 4 0 0 1-1 8Z',phone:'M8 2h8a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1ZM11 18h2',out:'M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3',mail:'M3 6h18v12H3zM3 7l9 6 9-6',sound:'M11 5 6 9H3v6h3l5 4ZM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12',sheet:'M4 3h16v18H4zM4 9h16M4 15h16M10 3v18',download:'M12 3v12M7 10l5 5 5-5M4 19h16',upload:'M12 21V9M7 14l5-5 5 5M4 5h16',trash:'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',people:'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7.5M22 21a7 7 0 0 0-4.5-6.5',move:'M4 12h16M14 6l6 6-6 6'};
function stIcon(name){return '<i class="st-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+(ST_PATHS[name]||ST_PATHS.advanced)+'"/></svg></i>';}
// A row: icon, label (+ small line), then whatever goes on the right (a value, a button, a switch).
function stRow(icon,label,sub,right,cls){return '<div class="st-row'+(cls?' '+cls:'')+'">'+(icon?stIcon(icon):'')+'<span class="st-text"><b>'+label+'</b>'+(sub?'<small>'+sub+'</small>':'')+'</span>'+(right?'<span class="st-right">'+right+'</span>':'')+'</div>';}
function stGroup(title,rows,foot){return '<div class="st-group">'+(title?'<h3 class="st-title">'+title+'</h3>':'')+'<div class="st-card">'+rows+'</div>'+(foot?'<p class="st-foot">'+foot+'</p>':'')+'</div>';}
function settingsPanel(id,title,description,body){return '<section class="panel settings-panel st-panel" data-settings-panel="'+id+'" '+(id===settingsSection?'':'hidden')+'><div class="settings-panel-heading">'+stIcon(id)+'<div><h2 id="settingsHeading-'+id+'">'+title+'</h2><p>'+description+'</p></div></div>'+body+'</section>';}
function stAccountBody(){
  const sync=cloudConflict?['Conflict needs attention','warn']:pendingLocal?['Unsaved changes','warn']:cloudAvailable?['Connected','good']:['Reconnecting','warn'];
  const initial=esc(String(account.email||'?').trim().charAt(0).toUpperCase());
  return '<div class="st-identity"><span class="st-avatar" aria-hidden="true">'+initial+'</span><span><b>'+esc(account.email)+'</b><small>'+(account.role==='admin'?'Administrator':'Member')+' · syncs to your own account</small></span><span class="st-pill '+sync[1]+'">'+sync[0]+'</span></div>'+
    securityPanel()+
    stGroup('This device',
      stRow('cloud','Cloud sync','Stock, orders, sales and expenses','<button type="button" class="st-btn" id="checkCloud">Check sync</button>')+
      stRow('phone','Install Stockroom','Opens like an app, works offline','<button type="button" class="st-btn" data-install-app>Install</button>'))+
    '<p class="st-links"><a href="/privacy.html" target="_blank">Privacy policy</a> · <a href="/terms.html" target="_blank">Terms of use</a> · <a href="mailto:info@bookednpaid.com">info@bookednpaid.com</a></p>';
}
function stNotificationsBody(){
  const sw=(attrs,on)=>'<span class="st-switch"><input type="checkbox" '+attrs+(on?' checked':'')+'><span></span></span>';
  return '<div class="st-group np-device"><h3 class="st-title">This device</h3><div class="st-card st-pad" id="settingsNotificationsHost"></div></div>'+
    '<!--push-prefs-->'+
    stGroup('Email',
      '<label class="st-row st-toggle" id="weeklyBox">'+stIcon('mail')+'<span class="st-text"><b>Monday report from Pip</b><small>Last week’s sales and profit, plus a nudge if your stock goes quiet.</small></span><span class="st-right">'+sw('id="weeklyToggle" aria-label="Monday report from Pip"',true)+'</span></label>'+
      stRow('','Send this week’s report now','Goes to '+esc(account.email||'your inbox'),'<button type="button" class="st-btn" id="weeklyPreview">Send</button>'))+
    stGroup('While Stockroom is open',
      '<label class="st-row st-toggle sound-row">'+stIcon('sound')+'<span class="st-text"><b>Pip sound</b><small>A short chime when new stock, a sale or a Vinted update arrives.</small></span><span class="st-right"><button type="button" class="st-btn" data-sound-test>Play</button>'+sw('data-sound-switch aria-label="Pip sound"',soundOn())+'</span></label>');
}
function stDataBody(){
  const admin=account.role==='admin';
  return '<div class="st-group feeds-box" id="feedsBox"><h3 class="st-title">Live spreadsheet</h3><div class="st-card st-pad"><p class="st-lead">Pull your sales, stock and expenses into Google Sheets or Excel. They update by themselves.</p><div id="feedsList"><p class="footnote">Loading your links…</p></div></div></div>'+
    stGroup('Backups',
      stRow('download','Export full backup','Stock, bulk orders, sales, expenses and photos','<button type="button" class="st-btn" id="exportAccount">Export</button>')+
      stRow('upload','Restore a backup','Replaces this workspace on every device. Export first.','<button type="button" class="st-btn" id="restoreSettings" '+(isReadOnly()?'disabled':'')+'>Restore</button>'))+
    stGroup('Danger zone',
      stRow('trash','Delete my account','Removes your stock, sales, photos and sign-ins for good, and cancels any subscription.','<button type="button" class="st-btn danger stock-delete" id="deleteMyAccount" '+(admin?'disabled title="The owner account can’t be deleted"':'')+'>Delete</button>','st-danger'),
      admin?'The owner account can’t be deleted.':'Export a backup first. This can’t be undone.');
}
function stAdvancedBody(){
  const admin=account.role==='admin';
  return stGroup('Stock tools',
      stRow('advanced','Show every tool','New accounts start with the basics. Customer care, Photo studio, Reports and the extra stock tools appear by themselves as you sell. Turn this on to see everything now.','<button type="button" class="st-btn" data-pro-tools>'+(typeof showProTools==='function'&&proToolsSetting()==='on'?'Hide':'Show')+'</button>'))+
    (admin?stGroup('Owner',
      stRow('people','Member administration','Review member workspaces and suspend or reactivate access.','<button type="button" class="st-btn" data-tab="Admin">Manage</button>')+
      stRow('move','Move legacy device data','Import from a browser used before cloud sync. You’re asked before anything is replaced.','<button type="button" class="st-btn" id="migrateDevice">Import</button>')):'');
}
function organisedSettings(){
 const conflict=pendingLocal&&typeof pendingOffline!=='undefined'&&pendingOffline&&!cloudConflict?'<section class="panel conflict-panel"><h2>'+wsPendingCount()+' change'+(wsPendingCount()===1?'':'s')+' waiting to sync</h2><p>They’re saved on this device and send by themselves when you’re back online.</p><div class="account-actions"><button class="action" id="retrySave">Sync now</button></div></section>'
  :pendingLocal?'<section class="panel conflict-panel"><h2>'+(cloudConflict?'A newer version exists':'Your change needs saving')+'</h2><p>Export your unsaved changes before using the latest cloud version.</p><div class="account-actions"><button class="secondary" id="exportPending">Export unsaved changes</button>'+(!cloudConflict?'<button class="action" id="retrySave">Retry save</button>':'')+'<button class="secondary" id="loadLatest">Use latest cloud data</button></div></section>':'';
 return conflict+'<div class="settings-layout st-layout"><div class="settings-navigation" role="navigation" aria-label="Settings sections">'+(typeof stIndexHtml==='function'?stIndexHtml('desktop'):settingsSections.map(([id,title,description])=>'<button type="button" data-settings-section="'+id+'" '+(id===settingsSection?'aria-current="page"':'')+'>'+stIcon(id)+'<span><strong>'+title+'</strong><small>'+description+'</small></span></button>').join(''))+'</div><div class="settings-content">'+
 settingsPanel('account','Account & sign-in','Your sign-in, passkeys and this device.',stAccountBody())+
 settingsPanel('business','Business','How you trade, so your books and tax estimates fit.',typeof businessPanel==='function'?businessPanel():'')+
 settingsPanel('plan','Plan & billing','New accounts get 21 days of Pro free. Free covers 20 new items a month; Pro is unlimited, with every sale tracked and Pip AI.',billingPanel())+
 settingsPanel('privacy','Profile & privacy','How you appear and what you share with the community.',profileSettingsForm())+
 settingsPanel('connections','Connections','The inbox that receives your Vinted, eBay and Depop emails.',(typeof region==='function'&&!region().email?'<p class="st-note-box">Stockroom reads UK and Irish Vinted emails so far. '+esc(region().site)+' emails are in a different language and format, so sales there need adding by hand or telling Pip for now.</p>':'')+gmailView(true)+(account.role==='admin'?vintedEmailPanel():''))+
 settingsPanel('notifications','Notifications','Emails from Pip, sounds and push alerts.',stNotificationsBody())+
 settingsPanel('data','Data & backups','A live spreadsheet, a full backup, and deleting your account.',stDataBody())+
 settingsPanel('advanced','Advanced','Occasional tools, kept away from everyday settings.',stAdvancedBody())+'</div></div>';
}
function connectSettings(){if(tab!=='Account')return;if(settingsSection==='account'&&securityKeys===null)setTimeout(()=>loadPasskeys(),0);if(settingsSection==='plan')void loadBilling();if(settingsSection==='notifications')void loadWeekly();if(settingsSection==='data'&&typeof loadFeeds==='function')void loadFeeds();const node=$('deviceNotificationPreferences');if(node)$('settingsNotificationsHost').append(node);renderNotifications();if(settingsSection==='connections')void loadGmail().catch(error=>{if($('gmailCheckMessage'))$('gmailCheckMessage').textContent=error.message;});if(settingsSection==='notifications')refreshSettingsNotifications();}
function refreshSettingsNotifications(){const apple=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1),installed=matchMedia('(display-mode: standalone)').matches||navigator.standalone;const state=typeof pushState==='function'?pushState():'off';$('notificationDeviceHelp').textContent=apple&&!installed?'On iPhone or iPad: Share → Add to Home Screen, open Stockroom from the new icon, then turn push on here.':state==='blocked'?'Your browser is blocking Stockroom. Allow notifications for this site in the browser’s settings, then come back.':state==='unsupported'?'Push can’t run here. Open Stockroom in a normal browser tab or the installed app.':'Alerts land on this phone or computer even when Stockroom is closed. Turn it on for each device you use.';void preparePush().then(renderNotifications).catch(()=>{$('notificationStatus').textContent='Push could not start on this browser.';});}
document.addEventListener('click',event=>{const b=event.target.closest('[data-settings-section]');if(!b)return;const section=b.dataset.settingsSection;if(!settingsSections.some(([id])=>id===section))return;settingsSection=section;if($('notificationsDialog')?.open)$('notificationsDialog').close();if(tab!=='Account')navigate('Account');else{for(const panel of document.querySelectorAll('[data-settings-panel]'))panel.hidden=panel.dataset.settingsPanel!==section;for(const button of document.querySelectorAll('.settings-navigation [data-settings-section]')){if(button.dataset.settingsSection===section)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');}connectSettings();}const heading=$('settingsHeading-'+section);if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}});

// Sign-in & security: passkeys (Face ID / Touch ID / fingerprint) and signing out.
let securityKeys=null,securityHasPassword=null,pwFormOpen=false;
function securityPanel(){
  const list=securityKeys===null?'<div class="st-row st-note">'+srWait('Checking your passkeys…',{small:true,ghost:false})+'</div>':securityKeys.map(k=>stRow('key',esc(k.name||'Passkey'),'Added '+esc(String(k.created_at).slice(0,10)),'<button type="button" class="st-btn" data-passkey-remove="'+esc(k.id)+'">Remove</button>')).join('');
  return '<div class="st-stack" id="securityBox"><div class="st-group"><h3 class="st-title">Sign-in</h3><div class="st-card">'+
    stRow('key','Passkeys',securityKeys&&securityKeys.length?'Face ID, Touch ID or fingerprint':'None yet. Sign in without email codes.','<button type="button" class="st-btn" data-passkey-add>Add</button>')+list+
    stRow('lock','Password',securityHasPassword?'Sign in with your email and password':'Not set. Sign in with email and password instead of a code.','<button type="button" class="st-btn" data-pw-toggle>'+(securityHasPassword?'Change':'Set')+'</button>')+
    (pwFormOpen?'<form class="st-pw-form" data-pw-form novalidate><input type="email" autocomplete="username" value="'+esc(account?.email||'')+'" hidden>'+
      (securityHasPassword?'<label><span>Current password</span><input type="password" name="current" autocomplete="current-password" maxlength="200" placeholder="Not needed if you signed in just now"></label>':'')+
      '<label><span>New password</span><input type="password" name="password" autocomplete="new-password" maxlength="200" placeholder="At least 8 characters"></label>'+
      '<p class="st-pw-error" role="alert"></p><span class="st-pw-actions"><button type="submit" class="st-btn primary">Save password</button>'+(securityHasPassword?'<button type="button" class="st-btn" data-pw-remove>Remove password</button>':'')+'<button type="button" class="st-btn" data-pw-toggle>Cancel</button></span></form>':'')+
    stRow('mail','Email code','Always works, even without a passkey or password','<span class="st-value">On</span>')+
    '</div></div><div class="st-group"><div class="st-card"><button type="button" class="st-row st-signout" data-sign-out>'+stIcon('out')+'<span class="st-text"><b>Sign out</b><small>Of Stockroom on this device</small></span></button></div></div></div>';
}
async function loadPasskeys(remove){
  try{const r=await fetch('/auth/passkeys',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(remove?{remove}:{})});const d=r.ok?await r.json():{};securityKeys=d.passkeys||[];securityHasPassword=Boolean(d.hasPassword);}catch{securityKeys=[];}
  const box=$('securityBox');if(box)box.outerHTML=securityPanel();
}
async function savePassword(form,path){
  const out=form.querySelector('.st-pw-error');out.textContent='';
  form.querySelectorAll('button').forEach(b=>b.disabled=true);
  try{
    const r=await fetch(path,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({password:form.elements.password?.value||'',current:form.elements.current?.value||''})});
    const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||'Couldn’t save that. Try again.');
    securityHasPassword=d.hasPassword;pwFormOpen=false;const box=$('securityBox');if(box)box.outerHTML=securityPanel();
    toast(d.hasPassword?'Password saved. You can sign in with it now.':'Password removed. Use an email code or a passkey to sign in.');
  }catch(e){out.textContent=e.message;form.querySelectorAll('button').forEach(b=>b.disabled=false);}
}
document.addEventListener('submit',e=>{const f=e.target.closest('[data-pw-form]');if(!f)return;e.preventDefault();void savePassword(f,'/auth/password/set');});
function loadPasskeyKit(){return window.stockroomPasskeys?Promise.resolve():new Promise((ok,fail)=>{const s=document.createElement('script');s.src='/passkeys.js';s.onload=ok;s.onerror=fail;document.head.append(s);});}
document.addEventListener('click',async event=>{
  if(event.target.closest('[data-sign-out]')){
    await fetch('/auth/logout',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:'{}'}).catch(()=>{});
    await clearDeviceData();
    location.href=typeof inPanel!=='undefined'&&inPanel?'/?panel=1':'/login';return;
  }
  if(event.target.closest('[data-pw-toggle]')){pwFormOpen=!pwFormOpen;const box=$('securityBox');if(box)box.outerHTML=securityPanel();if(pwFormOpen)setTimeout(()=>document.querySelector('[data-pw-form] input:not([hidden])')?.focus(),30);return;}
  if(event.target.closest('[data-pw-remove]')){const f=event.target.closest('[data-pw-form]');await savePassword(f,'/auth/password/remove');return;}
  const remove=event.target.closest('[data-passkey-remove]');
  if(remove){if(confirm('Remove this passkey? You can still sign in with an email code.'))await loadPasskeys(remove.dataset.passkeyRemove);return;}
  const add=event.target.closest('[data-passkey-add]');
  if(!add)return;
  add.disabled=true;
  try{
    await loadPasskeyKit();
    if(!window.stockroomPasskeys.browserSupportsWebAuthn())throw Error('This browser can’t use passkeys.');
    const post=async(path,body)=>{const r=await fetch(path,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body||{})});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||'Couldn’t add a passkey.');return d;};
    const {options,challengeId}=await post('/auth/passkey/register/options');
    const response=await window.stockroomPasskeys.startRegistration({optionsJSON:options});
    await post('/auth/passkey/register/verify',{challengeId,response,name:/iPhone|iPad/.test(navigator.userAgent)?'iPhone':/Mac/.test(navigator.userAgent)?'Mac':/Android/.test(navigator.userAgent)?'Android':'This device'});
    toast('Passkey added. Next time, sign in with Face ID or your fingerprint.');
    await loadPasskeys();
  }catch(error){if(error?.name!=='NotAllowedError'&&error?.name!=='AbortError')toast(error.message||'Couldn’t add a passkey.');}
  finally{add.disabled=false;}
});
document.addEventListener('click',event=>{if(event.target.closest('[data-settings-section="account"]'))setTimeout(()=>loadPasskeys(),0);if(event.target.closest('[data-settings-section="plan"]'))setTimeout(()=>loadBilling(),0);});

// Weekly Pip report preference and preview.
async function loadWeekly(){try{const r=await api('/api/pip/weekly');const t=$('weeklyToggle');if(t)t.checked=r.weekly;}catch{}}
document.addEventListener('change',async event=>{if(event.target.id!=='weeklyToggle')return;try{await api('/api/pip/weekly',{method:'PUT',body:JSON.stringify({weekly:event.target.checked})});toast(event.target.checked?'Monday report on.':'Monday report off.');}catch(error){toast(error.message);event.target.checked=!event.target.checked;}});
document.addEventListener('click',async event=>{const b=event.target.closest('#weeklyPreview');if(!b)return;b.disabled=true;try{await api('/api/pip/weekly/preview',{method:'POST',body:'{}'});toast('Sent. Check your inbox.');}catch(error){toast(error.message);}finally{b.disabled=false;}});
document.addEventListener('click',event=>{if(event.target.closest('[data-settings-section="notifications"]'))setTimeout(()=>loadWeekly(),0);});

// Removes everything Stockroom keeps on this device: offline cache, local copy of the workspace and preferences.
async function clearDeviceData(){
  try{for(const key of await caches.keys())if(key.startsWith('stockroom'))await caches.delete(key);}catch{}
  try{indexedDB.deleteDatabase('domczarn-stockroom');}catch{}
  try{Object.keys(localStorage).filter(k=>/^(stockroom|domczarn)/.test(k)).forEach(k=>localStorage.removeItem(k));}catch{}
}

document.addEventListener('click',async event=>{
  const b=event.target.closest('#deleteMyAccount');if(!b)return;
  const typed=prompt('This deletes your whole Stockroom account and cancels any subscription. It can’t be undone.\n\nType DELETE to confirm.');
  if(typed!=='DELETE'){if(typed!==null)toast('Account not deleted. You need to type DELETE.');return;}
  b.disabled=true;
  try{await api('/api/account/delete',{method:'POST',body:JSON.stringify({confirm:'DELETE'})});await clearDeviceData();location.href='/login';}
  catch(error){toast(error.message);b.disabled=false;}
});
