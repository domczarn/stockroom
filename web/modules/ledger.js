// The ledger: sales, refunds, order stages, costs and the totals every report is built from.
// Pure data in, data out: no screen code. Tested directly in tests/ledger.test.mjs.
import {cloneWorkspace, newId, todayUK} from './core.js';

export const orderStages = ['Sold','Posted','Completed','Paid'];
export const stockStages = ['Awaiting delivery','Ready to photograph','Ready to list','Listed','Return inspection'];
export const cents = value => Math.round(Number(value)*100);
export const pounds = value => value/100;
export function lastTrade(data, id) {
  const trades = data.trades || [];
  for (let index = trades.length - 1; index >= 0; index--) {
    if (trades[index].itemId === id) return trades[index];
  }
}
export const refunded = trade => pounds(trade.refunds.reduce((sum,r)=>sum+cents(r.amount),0));
export const saleRemaining = trade => pounds(cents(trade.amount)-cents(refunded(trade)));

export function accountingRows(data) {
  const trades = data.trades || [];
  const recorded = new Set(trades.map(trade=>trade.itemId));
  const items = new Map(data.items.map(item=>[item.id,item]));
  const rows = [];
  for (const trade of trades) {
    const name = items.get(trade.itemId)?.name || trade.name;
    rows.push({kind:'Sale',name,date:trade.soldAt,time:trade.soldTime||'',revenue:trade.amount,cost:trade.cost,expense:saleCosts(trade),postage:trade.extraCost||0,packaging:trade.packaging||0,fees:trade.platformFee||0});
    for (const refund of trade.refunds) rows.push({kind:'Sale refund',name,date:refund.date,revenue:-refund.amount,cost:refund.restock?-trade.cost:0,expense:refund.postage});
  }
  for (const item of data.items) {
    // No sale date recorded: fall back to the item's latest known date so every time range counts it the same way.
    const lastSeen = item.priceChangedAt||item.listedAt||item.receivedAt||item.purchasedAt||'';
    if (!recorded.has(item.id) && item.status==='Sold' && Number.isFinite(item.sale))
      rows.push({kind:'Sale',name:item.name,date:item.soldAt||lastSeen,estimated:!item.soldAt,revenue:item.sale,cost:item.cost,expense:0});
    if (item.status==='Refunded' && Number.isFinite(item.refund))
      rows.push({kind:'Purchase refund',name:item.name,date:item.refundedAt||lastSeen,estimated:!item.refundedAt,revenue:0,cost:0,expense:pounds(cents(item.cost)-cents(item.refund))});
  }
  for (const row of data.sales) rows.push({kind:'Sale',name:row[0],date:row[4]||'',revenue:row[1],cost:row[3]??null,expense:0});
  for (const row of data.expenses) rows.push({kind:'Expense',name:row[0],date:row[4]||'',revenue:0,cost:0,expense:row[1]});
  return rows;
}

// The Home numbers on phone and web: sales only (sale price − item cost − sale costs, minus returns).
// Business expenses and purchase refunds live in Finance → Reports, so Home never jumps when you log a parcel bag.
export const saleRows = rows => rows.filter(row => row.kind === 'Sale' || row.kind === 'Sale refund');
export function reportTotals(rows) {
  const sum = key => pounds(rows.reduce((n,row)=>n+cents(row[key]??0),0));
  const revenue = sum('revenue'), cost = sum('cost'), expense = sum('expense');
  return {revenue,cost,expense,profit:pounds(cents(revenue)-cents(cost)-cents(expense)),missing:rows.filter(row=>row.cost===null).length};
}

export function splitCost(amount, weights) {
  const paid = cents(amount);
  const sum = weights.reduce((a,b)=>a+b,0);
  const parts = weights.map((weight,index)=>{
    const exact=paid*(sum?weight/sum:1/weights.length);
    return {index,floor:Math.floor(exact),fraction:exact-Math.floor(exact)};
  });
  const rest = paid-parts.reduce((n,p)=>n+p.floor,0);
  const sorted = [...parts].sort((a,b)=>b.fraction-a.fraction||a.index-b.index);
  for (let i=0;i<rest;i++) sorted[i].floor++;
  return parts.map(part=>pounds(part.floor));
}

// Costs tied to one sale: postage you paid (stored as extraCost, as before), packaging and platform fees.
export const saleCosts = trade => pounds(cents(trade.extraCost || 0) + cents(trade.packaging || 0) + cents(trade.platformFee || 0));
export function setSaleCosts(trade, costs) {
  for (const [key, value] of [['extraCost', costs.postage], ['packaging', costs.packaging], ['platformFee', costs.fees]]) {
    if (value === undefined) continue;
    if (Number.isFinite(value) && value > 0) trade[key] = Math.round(value * 100) / 100; else delete trade[key];
  }
}
/** @param {any} data @param {string} itemId @param {number} amount @param {string} soldAt @param {any} [receipt] @param {number|{postage?: number, packaging?: number, fees?: number}} [extraCost] */
export function recordSale(data, itemId, amount, soldAt, receipt, extraCost = 0) {
  const item = data.items.find(row=>row.id===itemId);
  const last = lastTrade(data,itemId);
  if (!item || !['In Stock','Sold'].includes(item.status) || (last && (item.status!=='In Stock'||!last.refunds.some(r=>r.restock))))
    throw Error('This item already has a sale. Open its order history.');
  const lastRefund = last?.refunds.slice(-1)[0];
  if (lastRefund && soldAt < lastRefund.date) throw Error('A resale must come after the previous return.');
  if (!Number.isFinite(amount) || amount<=0 || !soldAt || (item.purchasedAt && soldAt<item.purchasedAt))
    throw Error('Enter a sale amount and a date on or after purchase.');
  const next = cloneWorkspace(data);
  const current = next.items.find(row=>row.id===itemId);
  const trade = {id:newId(),itemId,name:item.name,cost:item.cost,amount,soldAt,listedAt:item.listedAt||'',refunds:[],orderId:receipt?.transactionId||''};
  setSaleCosts(trade, typeof extraCost === 'object' ? extraCost : {postage: extraCost});
  // When it sold, to the minute: the Vinted email's time, or now if you're recording it today. Powers the 24H chart.
  const today = typeof todayUK === 'function' ? todayUK() : new Date().toISOString().slice(0, 10);
  const at = receipt?.at && /^\d{4}-\d\d-\d\dT/.test(receipt.at) ? receipt.at : soldAt === today ? new Date().toISOString() : '';
  if (at && at.slice(0, 10) <= soldAt) trade.soldTime = new Date(at).toISOString();
  (next.trades ||= []).push(trade);
  Object.assign(current,{status:'Sold',sale:amount,soldAt,stage:''});
  return next;
}

export function advanceOrder(data, itemId, stage, date, paidAmount, receipt) {
  const next = cloneWorkspace(data);
  const trade = lastTrade(next,itemId);
  if (!trade || trade.refunds.some(r=>r.restock)) throw Error('This order is closed.');
  if (receipt && trade.orderId && receipt.transactionId!==trade.orderId) throw Error('This receipt belongs to a different order.');
  const fields = {Posted:'postedAt',Completed:'completedAt',Paid:'paidAt'};
  const current = trade.paidAt?'Paid':trade.completedAt?'Completed':trade.postedAt?'Posted':'Sold';
  if (!fields[stage] || orderStages.indexOf(stage)<=orderStages.indexOf(current)) throw Error('Choose a later order stage.');
  if (!date || date<(trade.paidAt||trade.completedAt||trade.postedAt||trade.soldAt)) throw Error('Choose a date on or after the last order update.');
  if (stage==='Paid' && (!Number.isFinite(paidAmount)||paidAmount<0)) throw Error('Enter the amount actually paid out.');
  trade[fields[stage]]=date;
  if (stage==='Paid') trade.paidAmount=paidAmount;
  if (receipt) trade.orderId=receipt.transactionId;
  return next;
}

export function returnSale(data, itemId, refund, receipt) {
  const next = cloneWorkspace(data);
  const trade = lastTrade(next,itemId);
  if (!trade || trade.refunds.some(r=>r.restock)) throw Error('This order is closed.');
  if (receipt && trade.orderId && receipt.transactionId!==trade.orderId) throw Error('This receipt belongs to a different order.');
  if (!refund.date || refund.date<(trade.refunds.slice(-1)[0]?.date||trade.soldAt) || !refund.reason.trim() || !Number.isFinite(refund.amount) || refund.amount<=0 || refund.amount>saleRemaining(trade) || !Number.isFinite(refund.postage) || refund.postage<0)
    throw Error('Enter a refund within the remaining sale amount, a valid date, and a reason.');
  if (refund.restock && refund.amount!==saleRemaining(trade)) throw Error('Restocking requires refunding the full remaining sale amount.');
  if (receipt) trade.orderId=receipt.transactionId;
  trade.refunds.push(refund);
  const item=next.items.find(row=>row.id===itemId);
  if (refund.restock) Object.assign(item,{status:'In Stock',sale:null,soldAt:'',listedAt:'',stage:'Return inspection'});
  return next;
}

