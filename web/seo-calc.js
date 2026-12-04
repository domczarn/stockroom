'use strict';
// Vinted profit calculator: profit, margin and return from what you paid and what it sold for.
(() => {
  const form = document.getElementById('calc');
  if (!form) return;
  const num = v => { const n = Number(String(v).replace(/[£,\s]/g, '')); return Number.isFinite(n) && n >= 0 ? n : 0; };
  const gbp = n => (n < 0 ? '−£' : '£') + Math.abs(n).toFixed(2);
  const pct = n => Number.isFinite(n) ? Math.round(n * 100) + '%' : '–';
  function update() {
    const f = Object.fromEntries(new FormData(form));
    const paid = num(f.paid), sold = num(f.sold);
    const profit = sold - paid - num(f.postage) - num(f.packaging) - num(f.fees) - num(f.promo);
    const out = document.getElementById('cProfit');
    out.textContent = gbp(profit); out.classList.toggle('neg', profit < 0);
    document.getElementById('cMargin').textContent = sold > 0 ? pct(profit / sold) : '–';
    document.getElementById('cRoi').textContent = paid > 0 ? pct(profit / paid) : '–';
  }
  form.addEventListener('input', update);
  form.addEventListener('submit', e => e.preventDefault());
  update();
})();
