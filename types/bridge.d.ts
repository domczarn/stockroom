// What modules/index.js puts on window for the older page scripts. Keep in step with the bridge.
type Core = typeof import('../web/modules/core.js');
type Ledger = typeof import('../web/modules/ledger.js');
type TaxRates = typeof import('../web/modules/taxrates.js');
declare const cloneWorkspace: Core['cloneWorkspace'], newId: Core['newId'], todayUK: Core['todayUK'];
declare const orderStages: Ledger['orderStages'], stockStages: Ledger['stockStages'], cents: Ledger['cents'], pounds: Ledger['pounds'],
  lastTrade: Ledger['lastTrade'], refunded: Ledger['refunded'], saleRemaining: Ledger['saleRemaining'], accountingRows: Ledger['accountingRows'],
  saleRows: Ledger['saleRows'], reportTotals: Ledger['reportTotals'], splitCost: Ledger['splitCost'], saleCosts: Ledger['saleCosts'],
  setSaleCosts: Ledger['setSaleCosts'], recordSale: Ledger['recordSale'], advanceOrder: Ledger['advanceOrder'], returnSale: Ledger['returnSale'];
declare const RATES_UPDATED: TaxRates['RATES_UPDATED'], TAX_RATES: TaxRates['TAX_RATES'], taxYearKey: TaxRates['taxYearKey'], ratesFor: TaxRates['ratesFor'], ratesOn: TaxRates['ratesOn'];
