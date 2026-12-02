'use strict';

let stockWorkflowFilter = 'all';
let stockAgeView = false;
let stockAgeFilter = 'all';
const ageFilters = [['all','All unsold'],['30+','Listed 30+ days'],['60+','Unsold 60+ days']];
let stockToolsOpen = false;
let stockBrand = '';
let stockLocation = '';
let layoutPreference;
const stockWorkflows = [
  ['all','Everything'], ['arriving','Arriving'], ['photos','Needs photos'],
  ['ready','Ready to list'], ['listed','Listed'], ['sold','Sold'], ['returns','Returns']
];

function stockWorkflow(item) {
  if (['Refund pending','Refunded'].includes(item.status) || item.stage === 'Return inspection') return 'returns';
  if (item.status !== 'In Stock') return 'sold';
  if (item.stage === 'Awaiting delivery' && !item.receivedAt) return 'arriving';
  if (item.stage === 'Listed' || (!item.stage && item.listedAt)) return 'listed';
  return item.photos?.some(photoUrl) ? 'ready' : 'photos';
}

function daysListed(item, asOf = todayUK()) {
  if (stockWorkflow(item) !== 'listed') return null;
  return daysUnsold({...item, purchasedAt:item.listedAt}, asOf);
}

function askingPriceFields(item, price) {
  return item?.price === price || (item?.price == null && price == null)
    ? {price}
    : {price, priceChangedAt:todayUK()};
}

function stockSelectionBox(item) {
  return selectingStock ? '<input type="checkbox" class="stock-select" data-select-stock="'+esc(item.id)+
    '" aria-label="Select '+esc(item.name)+'" '+(selectedStock.has(item.id)?'checked':'')+'>' : '';
}

function stockPicture(item) {
  const own = photoUrl(item.photos?.[0]);
  const reference = referenceUrl(item.referencePhotos?.[0]?.url);
  return {own,reference,src:own||reference};
}

function stockNextAction(item) {
  if (isReadOnly()) return '';
  const id=esc(item.id);
  const editAction=label=>'<button class="stock-next" type="button" data-edit="'+id+'">'+label+'</button>';
  const tradeAction=(action,label)=>'<button class="stock-next" type="button" data-trade="'+action+'" data-stock-id="'+id+'">'+label+'</button>';
  switch(stockWorkflow(item)){
    case 'arriving': return '<button class="stock-next" type="button" data-stock-receive="'+id+'" title="Record today as the received date">Mark received</button>';
    case 'photos': return '<button class="stock-next" type="button" data-stock-add-photos="'+id+'">Add photos</button>';
    case 'ready': return '<button class="stock-next" type="button" data-listing="'+id+'">Open listing draft</button>';
    case 'listed': return tradeAction('sale','Record sale');
    case 'returns': return editAction(item.status==='Refunded'?'View refund':'Review return');
    default: {
      const order=lastTrade(db,item.id);
      return order ? tradeAction(tradeStatus(order)==='Sold'?'post':'order',tradeStatus(order)==='Sold'?'Mark posted':'View order')
        : tradeAction('sale','Date sale');
    }
  }
}

function stockMore(item) {
  if (isReadOnly()) return '';
  const id=esc(item.id);
  const {own,reference}=stockPicture(item);
  const workflow=stockWorkflow(item);
  const order=item.status==='Sold'&&lastTrade(db,item.id);
  const extras=(item.status==='In Stock'?
    (workflow==='listed'?'':tradeButton('sale','Record sale',item.id))+tradeButton('offer','Got an offer?',item.id):
    order&&tradeStatus(order)==='Sold'?tradeButton('order','View order',item.id):'')+tradeButton('label','Label',item.id);
  return '<details class="stock-more"><summary aria-label="More actions for '+esc(item.name)+'">⋯</summary><div>'+
    '<button class="secondary" type="button" data-edit="'+id+'">Edit item</button>'+
    (item.status==='In Stock'&&workflow!=='ready'?'<button class="secondary" type="button" data-listing="'+id+'">Listing draft</button>':'')+
    (own||reference?'<button class="secondary" type="button" '+(own?'data-photo':'data-reference')+'="'+id+'">View photo</button>':'')+
    extras+'<button class="secondary stock-delete" type="button" data-stock-delete="'+id+'">Delete stock item</button></div></details>';
}

function stockMatchesSearch(item, needle) {
  return [item.name,item.brand,item.id,item.size,item.location,orderSource(item)]
    .join(' ').toLowerCase().includes(needle);
}

const stockFacetValue = (item, field) => String(item[field] ?? '').trim();

function stockFacetOptions(items, field, selected, label) {
  const values = [...new Set(items.map(item=>stockFacetValue(item,field)).filter(Boolean))];
  if (selected && !values.includes(selected)) values.push(selected);
  return '<option value="">'+label+'</option>'+options(values.sort((a,b)=>a.localeCompare(b)),selected);
}

function visibleStock() {
  const needle=query.trim().toLowerCase();
  if(stockAgeView){
    const asOf=todayUK();
    return db.items.filter(item=>!item.deletedAt&&item.status==='In Stock'&&
      (stockAgeFilter!=='30+'||(daysListed(item,asOf)??-1)>=30)&&
      (stockAgeFilter!=='60+'||(daysUnsold(item,asOf)??-1)>=60)&&
      stockMatchesSearch(item,needle))
      .sort((a,b)=>(stockAgeFilter==='30+' ? (daysListed(b,asOf)??-1)-(daysListed(a,asOf)??-1) : 0)||
        (daysUnsold(b,asOf)??-1)-(daysUnsold(a,asOf)??-1)||b.cost-a.cost);
  }
  return db.items.filter(item=>!item.deletedAt&&(filter==='All'||filter===item.status)&&
    (stockWorkflowFilter==='all'||stockWorkflow(item)===stockWorkflowFilter)&&
    (!stockBrand||stockFacetValue(item,'brand')===stockBrand)&&
    (!stockLocation||stockFacetValue(item,'location')===stockLocation)&&
    stockMatchesSearch(item,needle))
    .sort((a,b)=>sortBy==='label'?(Number(a.id)||0)-(Number(b.id)||0)||String(a.id).localeCompare(String(b.id)):sortBy==='label-desc'?(Number(b.id)||0)-(Number(a.id)||0)||String(b.id).localeCompare(String(a.id)):sortBy==='name'?a.name.localeCompare(b.name):sortBy==='profit'?(profit(b)??-Infinity)-(profit(a)??-Infinity):
      sortBy==='cost'?b.cost-a.cost:sortBy==='oldest'?(a.purchasedAt||'9999').localeCompare(b.purchasedAt||'9999'):
        (b.purchasedAt||'').localeCompare(a.purchasedAt||''));
}

function resetStockFilters() {
  query='';
  filter='All';
  stockWorkflowFilter='all';
  stockAgeFilter='all';
  stockBrand='';
  stockLocation='';
}

function initialiseStock() {
  const deleteDialog=$('stockDeleteDialog');
  const deleteButton=$('confirmStockDelete');
  deleteButton.onclick=async()=>{
    const id=deleteDialog.dataset.stockId;
    if(tab!=='Stock'||isReadOnly()||!db.items.some(row=>row.id===id&&!row.deletedAt)){
      closePanel(deleteDialog);
      return;
    }
    deleteButton.disabled=true;
    try{
      await persist({...db,items:db.items.map(row=>row.id===id?{...row,deletedAt:todayUK()}:row)});
      selectedStock.delete(id);
      refreshStockSelection();
      closePanel(deleteDialog);
      const restore = async () => { await persist({...db,items:db.items.map(row=>row.id===id?{...row,deletedAt:undefined}:row)}); render(); toast('Item restored.'); };
      if (typeof undoToast === 'function') undoToast('Item deleted.', restore); else toast('Stock item deleted.');
    }catch(error){toast(error.message);}
    finally{deleteButton.disabled=false;}
  };
  document.addEventListener('click',async event=>{
    const remove=event.target.closest('[data-stock-delete]');
    if(remove&&tab==='Stock'&&!isReadOnly()){
      const item=db.items.find(row=>row.id===remove.dataset.stockDelete&&!row.deletedAt);
      if(!item)return;
      deleteDialog.dataset.stockId=item.id;
      $('stockDeleteName').textContent=item.name;
      openPanel(deleteDialog);
      return;
    }
    const control=event.target.closest('[data-stock-filter],[data-stock-view],[data-stock-age],[data-stock-jump],[data-stock-receive],[data-stock-add-photos]');
    if(!control||tab!=='Stock')return;
    const {stockFilter,stockView,stockAge,stockJump,stockReceive,stockAddPhotos}=control.dataset;
    if(stockAddPhotos!==undefined){
      const item=db.items.find(row=>row.id===stockAddPhotos);
      if(!item||isReadOnly())return;
      openItem(item);
      $('photos').focus();
      return;
    }
    if(stockReceive!==undefined){
      if(isReadOnly()||control.disabled)return;
      const item=db.items.find(row=>row.id===stockReceive);
      if(!item||stockWorkflow(item)!=='arriving')return;
      control.disabled=true;
      try{
        await persist({...db,items:db.items.map(row=>row.id===item.id?{...row,receivedAt:todayUK(),
          stage:row.photos?.some(photoUrl)?'Ready to list':'Ready to photograph'}:row)});
        toast('Received date saved.');
      }catch(error){toast(error.message);}
      finally{control.disabled=false;}
      return;
    }
    if(stockView)stockAgeView=stockView==='ageing';
    if(stockAge)stockAgeFilter=stockAge;
    if(stockFilter){stockWorkflowFilter=stockFilter;filter='All';}
    if(stockJump){
      resetStockFilters();
      stockAgeView=stockJump==='ageing';
      if(stockAgeView)stockAgeFilter='30+';
      else stockWorkflowFilter=stockJump;
    }
    render();
    const next=stockJump?document.querySelector(stockAgeView?'[data-stock-age="30+"]':'[data-stock-filter][aria-pressed="true"]'):
      document.querySelector(stockView?'[data-stock-view][aria-pressed="true"]':stockAge?'[data-stock-age][aria-pressed="true"]':
        '[data-stock-filter][aria-pressed="true"]');
    next?.focus({preventScroll:true});
    if(stockJump)next?.scrollIntoView({block:'nearest'});
  });
  document.addEventListener('click',event=>{
    for(const menu of document.querySelectorAll('.stock-more[open]')){
      if(!menu.contains(event.target)||event.target.closest('.stock-more button'))menu.open=false;
    }
  });
}
