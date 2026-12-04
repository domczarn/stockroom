'use strict';
const gmailResult=new URLSearchParams(location.search).get('gmail');
let personalGmail=null;
let gmailBusy=false;
let gmailCheckMessage='';
const gmailFilters={category:'All',review:'unreviewed'};
const gmailCategories=['Purchase','Sale','Delivery','Refund / cancellation'];
const gmailOutcomes={connected:'Inbox connected. Pip is checking for your sale emails.',cancelled:'Connecting was cancelled.',expired:'The connection link expired. Try connecting again.',permission:'Stockroom wasn’t given permission to read your sale emails. Try connecting again.',failed:'Your inbox couldn’t be connected. Try again.'};

function gmailSetup(step){
  const steps=['Choose your Vinted inbox','Check for recent emails','Review your first updates'];
  return '<ol class="gmail-steps" aria-label="Gmail setup progress">'+steps.map((label,index)=>
    '<li'+(index===step?' aria-current="step"':'')+'><span aria-hidden="true">'+(index<step?'✓':index+1)+'</span>'+label+'</li>').join('')+'</ol>';
}

function gmailView(settings=false){
  if(isReadOnly())return '<section class="panel"><h2>Personal Vinted inbox</h2><p>Return to your workspace to manage your Gmail connection.</p></section>';
  const connection='<section class="panel vinted-email-panel"><span class="eyebrow">YOUR VINTED INBOX</span><h2>Sales track themselves</h2><p>Send Stockroom your Vinted, courier, eBay and Depop emails and every sale, label, QR code and delivery appears here by itself.</p><div id="personalGmailPanel">Checking connection…</div><p id="gmailCheckMessage" class="footnote" role="status"></p><p class="footnote">Stockroom searches for recent Vinted emails and saves a private summary for you to review. <a href="/privacy.html" target="_blank" rel="noopener">Gmail data & privacy</a></p></section>';
  return (settings?connection:'<section class="panel"><h2>Vinted updates</h2><p>Every Vinted, eBay, Depop and courier email Stockroom has picked up shows here.</p><button class="secondary" data-settings-section="connections">Email settings</button></section><div hidden>'+connection+'</div>')+'<section class="panel" id="personalGmailUpdates" hidden aria-label="Vinted email updates"></section>';
}

function renderGmail(){
  const panel=$('personalGmailPanel'), updates=$('personalGmailUpdates');
  if(!panel||!personalGmail||isReadOnly())return;
  const {available,connection,url}=personalGmail;
  $('gmailCheckMessage').textContent=gmailBusy?'Working on your Gmail connection…':gmailCheckMessage;
  const renderPart=(target,markup)=>{if(target.dataset.markup!==markup){target.innerHTML=markup;target.dataset.markup=markup;}};
  if(!connection){
    updates.hidden=true;
    // One tap for Gmail (beta spaces) and Outlook; forwarding for any other email.
    if(personalGmail.forwarding||personalGmail.outlook){
      const here=location.origin===url, off=gmailBusy?' disabled':'';
      const opt=(action,title,text,primary)=>'<button type="button" class="fwd-option'+(primary?' primary':'')+'" data-gmail-action="'+action+'"'+off+'><b>'+title+'</b><span>'+text+'</span></button>';
      renderPart(panel,'<p class="fwd-intro">Stockroom fills itself in from your Vinted, eBay, Depop and courier emails. You choose which emails it gets: it never has access to your inbox.</p><div class="fwd-choice">'+
        (personalGmail.forwarding?opt('forward','Forward your emails (recommended)','Works with Gmail, Outlook, iCloud, anything. Takes about 2 minutes on a computer, once. Free and private.',true):'')+
        (available&&here?opt('connect','Connect Gmail','One tap. Stockroom searches your Gmail for those senders only.',!personalGmail.forwarding):'')+
        (personalGmail.outlook&&here?opt('outlook','Connect Outlook / Hotmail','One tap. Works with outlook.com, hotmail and live addresses.',false):'')+'</div>');
      return;
    }
    const action=!available?'<p class="footnote">Personal Gmail connection is unavailable until Stockroom’s Google setup is complete. You can still find your receipts in Gmail and record items in Stockroom.</p>':
      location.origin!==url?'<a class="action" href="'+esc(url)+'/?open=Vinted%20updates">Continue on stockroom.bookednpaid.com</a>':
      '<button type="button" class="action" data-gmail-action="connect"'+(gmailBusy?' disabled':'')+'>Choose Gmail account</button>';
    renderPart(panel,gmailSetup(0)+action+' <a class="secondary" href="https://mail.google.com/mail/u/0/#search/from%3Ano-reply%40'+(typeof region==='function'?region().site:'vinted.co.uk')+'" target="_blank" rel="noopener noreferrer">Find Vinted emails in Gmail ↗</a>');
    return;
  }
  if(connection.mode==='forward'){renderPart(panel,forwardPanel(connection));gmailReceiptsView(connection,updates,gmailBusy?' disabled':'');return;}
  const locked=gmailBusy?' disabled':'';
  const optionsLocked=!(connection.mode==='outlook'?personalGmail.outlook:available)||gmailBusy?' disabled':'';
  const outlook=connection.mode==='outlook', canSync=outlook?personalGmail.outlook:available;
  const status=!canSync?(outlook?'Outlook connect unavailable':'Google authorisation unavailable'):!connection.enabled?'Paused':
    connection.state==='reconnect'?'Reconnect needed':connection.state==='check_failed'?'Last check failed':'Connected';
  const checked=connection.checkedAt?new Date(connection.checkedAt).toLocaleString('en-GB'):'Not checked yet';
  const needsCheck=!connection.checkedAt||connection.state!=='connected';
  renderPart(panel,gmailSetup(needsCheck?1:2)+'<div class="mini-stat"><span>Connected inbox</span><b>'+esc(connection.mailbox)+'</b></div>'+
    '<div class="mini-stat"><span>Status</span><b>'+status+'</b></div><div class="mini-stat"><span>Last check</span><b>'+esc(checked)+'</b></div>'+
    '<div class="gmail-actions">'+(canSync?'<button type="button" class="action" data-gmail-action="check"'+(locked||(!connection.enabled||connection.state==='reconnect'?' disabled':''))+'>Check now</button>'+
    (location.origin===url?'<button type="button" class="secondary" data-gmail-action="'+(outlook?'outlook':'connect')+'"'+locked+'>'+(connection.state==='reconnect'?'Reconnect '+(outlook?'Outlook':'Gmail'):'Change '+(outlook?'Outlook':'Gmail')+' account')+'</button>':
    '<a href="'+esc(url)+'/?open=Vinted%20updates" class="secondary">Change Gmail account</a>'):'')+
    '<button type="button" class="secondary" data-gmail-action="disconnect"'+locked+'>Disconnect</button></div>'+
    '<div class="gmail-options"><label><input type="checkbox" data-gmail-option="enabled"'+(connection.enabled?' checked':'')+optionsLocked+'> Check while Stockroom is open</label>'+
    '<label><input type="checkbox" data-gmail-option="alerts"'+(connection.alerts?' checked':'')+optionsLocked+'> Push alerts on enabled devices</label>'+
    '<label>Search window <select data-gmail-option="days"'+optionsLocked+'>'+[1,3,7].map(day=>'<option value="'+day+'"'+(day===connection.days?' selected':'')+'>'+day+' '+(day===1?'day':'days')+'</option>').join('')+'</select></label></div>');
  gmailReceiptsView(connection,updates,optionsLocked,needsCheck);
}

// Exactly what Stockroom reads and keeps, so nobody has to take it on trust.
function gmailTrustBlock(c){
  const all=(c.receipts||[]),dates=all.map(r=>r.receivedAt).filter(Boolean).sort();
  const how=c.mode==='forward'?'Only the emails your filter forwards reach Stockroom. Nothing else in your inbox can.'
    :c.mode==='outlook'?'Stockroom asks Outlook for messages from the senders below only. It never opens any other email.'
    :'Stockroom only ever searches for messages from the senders below. It can’t send, delete or change anything in your inbox.';
  return '<details class="gmail-trust"><summary>What Stockroom reads</summary><p>'+esc(how)+'</p>'+
    '<p><b>'+all.length+' email'+(all.length===1?'':'s')+' read</b>'+(dates.length?' between '+esc(new Date(dates[0]).toLocaleDateString('en-GB'))+' and '+esc(new Date(dates.at(-1)).toLocaleDateString('en-GB')):'')+'. Every one is listed below with its subject. Stockroom keeps the details it needs (item, price, tracking) and not the rest of the email.</p>'+
    (Array.isArray(c.senders)&&c.senders.length?'<p class="footnote">Senders it looks for:</p><ul class="gmail-senders">'+c.senders.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':'')+
    '<p class="footnote">Turn it off any time below. Disconnecting deletes the saved updates and the access key straight away.</p></details>';
}
function gmailReceiptsView(connection,updates,optionsLocked,needsCheck=!connection.checkedAt){
  const renderPart=(target,markup)=>{if(target.dataset.markup!==markup){target.innerHTML=markup;target.dataset.markup=markup;}};
  const forward=connection.mode!=='gmail';   // only Gmail has a web link to the original email
  updates.hidden=false;
  const filtered=(typeof sortList==='function'?(rows=>sortList('updates',rows.map((item,order)=>({...item,date:item.receivedAt,order:-order})),'newest',['newest','oldest'])):(rows=>rows))(connection.receipts.filter(item=>!item.quiet&&item.category!=='Order update'&&!/confirmation needed|order confirmed|payment successful|purchase confirmed/i.test(item.subject)&&(gmailFilters.category==='All'||item.category===gmailFilters.category)&&
    (gmailFilters.review==='all'||item.reviewed===(gmailFilters.review==='reviewed'))));
  const options=['All',...gmailCategories].map(label=>'<option'+(gmailFilters.category===label?' selected':'')+'>'+esc(label)+'</option>').join('');
  renderPart(updates,'<h2>Vinted updates</h2><p class="footnote">Open the original email to confirm item details and amounts before recording a purchase or sale.</p>'+gmailTrustBlock(connection)+'<div class="gmail-actions">'+
    '<label>Update type <select data-gmail-filter="category">'+options+'</select></label>'+
    '<label>Review status <select data-gmail-filter="review">'+[['unreviewed','To review'],['reviewed','Reviewed'],['all','All updates']].map(([key,label])=>'<option value="'+key+'"'+(gmailFilters.review===key?' selected':'')+'>'+label+'</option>').join('')+'</select></label>'+(typeof sortControl==='function'?sortControl('updates','newest',['newest','oldest']):'')+'</div>'+
    '<ul class="gmail-receipts">'+filtered.map(item=>'<li id="gmail-receipt-'+esc(item.id)+'" tabindex="-1"><div><small>'+esc(item.category)+' · '+esc(new Date(item.receivedAt).toLocaleDateString('en-GB'))+'</small><strong>'+esc(item.subject)+'</strong></div>'+
    '<div class="gmail-actions">'+(forward?'':'<a class="secondary" href="https://mail.google.com/mail/u/'+encodeURIComponent(connection.mailbox)+'/#all/'+encodeURIComponent(item.id)+'" target="_blank" rel="noopener noreferrer">Open email ↗</a>')+
    '<button class="secondary" type="button" data-gmail-review="'+esc(item.id)+'"'+optionsLocked+'>'+(item.reviewed?'Mark to review':'Mark reviewed')+'</button></div></li>').join('')+'</ul>'+
    (filtered.length?'':'<p class="footnote">'+(connection.receipts.length?'No updates match these filters.':
      needsCheck?'Your first successful check will show any verified Vinted emails here.':
      'No verified Vinted emails found. Check that this is the inbox Vinted uses, or try a longer search window.')+'</p>'));
}
// Forwarding setup: copy the address, confirm Gmail's code (it lands here), then one filter. Outlook: one rule.
function forwardPanel(c){
  const copy=(label,value,key)=>'<div class="fwd-copy"><small>'+label+'</small><code>'+esc(value)+'</code><button type="button" class="secondary" data-fwd-copy="'+key+'">Copy</button></div>';
  const working=c.state==='connected';
  const code=c.confirm?'<div class="fwd-code"><small>Gmail’s confirmation code</small><b>'+esc(c.confirm.code)+'</b></div>':'<p class="fwd-wait"><i></i>Waiting for Gmail’s code… it appears here a few seconds after step 2.</p>';
  return '<div class="fwd">'+
    '<p class="fwd-status '+(working?'on':'')+'">'+(working?'✓ Working · last email '+esc(new Date(c.checkedAt).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})):'Takes about 2 minutes, once.')+'</p>'+
    copy('Your private Stockroom address',c.address,'address')+
    (working?'':'<button type="button" class="secondary fwd-mail" data-fwd-mail>'+uiIcon('mail',16)+' On your phone? Email me these steps</button>')+
    '<details class="fwd-steps"'+(working?'':' open')+'><summary>Gmail setup (on a computer, about 2 minutes)</summary><ol>'+
      '<li>Gmail → ⚙️ Settings → <b>See all settings</b> → <b>Forwarding and POP/IMAP</b> → <b>Add a forwarding address</b> → paste your address → Next → Proceed.</li>'+
      '<li>Gmail sends a code to Stockroom. '+code+'</li>'+
      '<li>Type the code into Gmail → <b>Verify</b>. Leave “Disable forwarding” selected: you only want the filter, not all your mail.</li>'+
      '<li>Settings → <b>Filters and Blocked Addresses</b> → <b>Create a new filter</b> → paste this into “From” → Create filter → tick <b>Forward it to</b> your Stockroom address → <b>Create filter</b>.'+copy('From',c.filter.replace(/^from:\(|\)$/g,'').replace(/ OR /g,' OR '),'filter')+'</li>'+
    '</ol></details>'+
    '<details class="fwd-steps"><summary>Outlook / Hotmail</summary><ol><li>Outlook → ⚙️ Settings → <b>Mail</b> → <b>Rules</b> → <b>Add new rule</b>.</li><li>Condition: <b>From</b> → add no-reply@vinted.co.uk (and your courier: evri.com, royalmail.com, inpost.co.uk).</li><li>Action: <b>Redirect to</b> → your Stockroom address → Save.</li></ol></details>'+
    '<p class="footnote">Only emails your filter sends reach Stockroom, and only ones that really came from Vinted, couriers, eBay or Depop are read. Emails from before you set this up aren’t forwarded.</p>'+
    '<div class="gmail-actions"><label><input type="checkbox" data-gmail-option="alerts"'+(c.alerts?' checked':'')+'> Push alerts on enabled devices</label><button type="button" class="secondary" data-gmail-action="disconnect">Stop forwarding</button></div></div>';
}

async function loadGmail(auto=false){
  if(!account||isReadOnly()||gmailBusy)return;
  personalGmail=await api('/api/gmail');
  renderGmail();renderDailyActions();renderNotifications();
  if(typeof revealMaybe==='function')revealMaybe();
  const row=personalGmail.connection;
  if(auto&&personalGmail.available&&row?.mode!=='forward'&&row?.enabled&&row.state!=='reconnect'&&(!row.checkedAt||Date.now()-Date.parse(row.checkedAt)>=30*60000))
    await changeGmail('/api/gmail/check',{method:'POST'},true);
}

async function changeGmail(path,options,automatic=false){
  if(gmailBusy||isReadOnly())return;
  gmailBusy=true;gmailCheckMessage='';renderGmail();
  try{
    const result=await api(path,options);
    if(result.authorizeUrl){openExternal(result.authorizeUrl);return;}
    personalGmail=result;
    if(path.endsWith('/check'))gmailCheckMessage=result.added?result.added+' new Vinted '+(result.added===1?'update':'updates')+' ready to review.':
      result.connection?.state==='connected'?'Vinted inbox up to date.':result.connection?.state==='check_failed'?'The last check failed. Try again in a minute.':'';
    else if(options.method==='DELETE')toast('Gmail disconnected and its receipt summaries removed.');
  }catch(error){
    gmailCheckMessage=error.message;
    if(!automatic&&!gmailTabs.includes(tab))toast(error.message);
    try{personalGmail=await api('/api/gmail');}catch{}
  }finally{gmailBusy=false;renderGmail();renderDailyActions();renderNotifications();if(typeof revealMaybe==='function')revealMaybe();}
}

// The Gmail section appears on Vinted updates and in Settings (tab 'Account').
const gmailTabs=['Vinted updates','Account'];
function initialiseGmail(){
  if(gmailResult&&gmailOutcomes[gmailResult]){
    tab='Vinted updates';
    history.replaceState(null,'','/?open=Vinted%20updates');
    toast(gmailOutcomes[gmailResult]);
  }
  document.addEventListener('click',event=>{
    if(event.target.closest('[data-fwd-mail]')){const b=event.target.closest('[data-fwd-mail]');b.disabled=true;api('/api/gmail/forward/email',{method:'POST',body:'{}'}).then(r=>{b.textContent='✓ Sent to '+r.to;toast('Sent. Open it on a computer when you’re next on one.');},e=>{b.disabled=false;toast(e.message);});return;}
    const copyKey=event.target.closest('[data-fwd-copy]')?.dataset.fwdCopy;
    if(copyKey){const c=personalGmail?.connection;const v=copyKey==='address'?c?.address:c?.filter?.replace(/^from:\(|\)$/g,'');if(v)navigator.clipboard?.writeText(v).then(()=>toast('Copied'),()=>toast(v));return;}
    const jump=event.target.closest('[data-gmail-jump]');
    if(jump&&!isReadOnly()){
      gmailFilters.category='All';gmailFilters.review='unreviewed';
      navigate('Vinted updates');
      const receipt=$('gmail-receipt-'+jump.dataset.gmailJump);
      receipt?.focus({preventScroll:true});
      receipt?.scrollIntoView({block:'center'});
      return;
    }
    if(!gmailTabs.includes(tab)||isReadOnly()||gmailBusy)return;
    const action=event.target.closest('[data-gmail-action]')?.dataset.gmailAction;
    if(action==='connect')void changeGmail('/api/gmail/connect',{method:'POST'});
    else if(action==='forward')void changeGmail('/api/gmail/forward',{method:'POST'});
    else if(action==='outlook')void changeGmail('/api/outlook/connect',{method:'POST'});
    else if(action==='check')void changeGmail('/api/gmail/check',{method:'POST'});
    else if(action==='disconnect'){
      if(confirm('Disconnect Gmail and remove its Vinted email summaries from Stockroom?'))void changeGmail('/api/gmail',{method:'DELETE'});
    }else{
      const id=event.target.closest('[data-gmail-review]')?.dataset.gmailReview;
      const receipt=personalGmail?.connection?.receipts.find(item=>item.id===id);
      if(receipt)void changeGmail('/api/gmail/review',{method:'PUT',body:JSON.stringify({id,reviewed:!receipt.reviewed})});
    }
  });
  document.addEventListener('change',event=>{
    if(!gmailTabs.includes(tab)||isReadOnly())return;
    const {gmailOption,gmailFilter}=event.target.dataset;
    if(gmailFilter){gmailFilters[gmailFilter]=event.target.value;renderGmail();return;}
    const row=personalGmail?.connection;
    if(!gmailOption||!row)return;
    const {enabled,alerts,days}=row;
    const value=gmailOption==='days'?Number(event.target.value):event.target.checked;
    void changeGmail('/api/gmail',{method:'PUT',body:JSON.stringify({enabled,alerts,days,[gmailOption]:value})});
  });
  setInterval(()=>{if(!document.hidden)loadGmail(true).catch(()=>{});},5*60000);
}

// App version: after connecting Gmail in the phone's browser, coming back to the app picks up the connection.
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&typeof isNativeApp==='function'&&isNativeApp()&&account&&typeof loadGmail==='function')loadGmail(true).then(()=>render()).catch(()=>{});});
