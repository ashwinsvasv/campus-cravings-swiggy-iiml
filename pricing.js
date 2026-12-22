// Prices and the numbers the team may still change. Pure functions: used by the browser and the server.
// Every number and time the team may still change lives here.
export const CONFIG = {
  orderBy: '6:30 PM',          // batch cut-off
  collectAt: '8 PM',           // free pickup opens at the mess counter
  collectUntil: '9:30 PM',     // assumption: the counter keeps uncollected bags until then
  arriveWindow: '7:25–8:00 PM',// 55–90 min after the cut-off, from real bulk quotes
  batchSize: 20,
  minBatch: 10,                // under this many paid orders, everyone is refunded

  messMargin: 20,              // assumption: ₹ added to the bulk cost of each Pick
  counterFee: 6,               // assumption: ₹ a Pick, paid to the mess from the Collab Pot
  messHandling: 5,             // assumption: ₹ a Pick

  soloCredit: 5,               // ₹ Swiggy credit per Pick, after pickup
  splitCredit: 10,             // ₹ per friend on a split order, pilot only
  splitMinShare: 200,          // Picks value per friend needed for the ₹10; below it each friend earns soloCredit

  rescueDiscount: 0.20,        // Rescue Shelf: 20% off the Pick price (to be confirmed)
  rescueRefundShare: 1,        // share of the resale price that goes back to the student who cancelled
  rescueMaxPerMonth: 2,        // late cancellations allowed a month
};

// The demo clock. "Next" moves through these four moments of one evening.
export const PHASES = [
  { t: '6:08 PM', label: 'Ordering is open', next: '6:30 cut-off' },
  { t: '6:30 PM', label: 'Cut-off: bulk orders placed', next: 'Batch arrives' },
  { t: '7:42 PM', label: 'The batch is at the mess', next: '8 PM pickup' },
  { t: '8:00 PM', label: 'Counter open for pickup', next: null },
];



export const rupees = n => { const v = Math.round(n * 100) / 100; return '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }); };

/* ---- Mess tab: Swiggy's Picks ---- */
// One portion's share of the real 20-portion bill, plus the mess margin. All fees and GST are inside.
export const pickPrice = p => Math.round(p.bulkBill / CONFIG.batchSize) + CONFIG.messMargin;
export const pickSaving = p => p.aloneBill - pickPrice(p);
export const rescuePrice = p => Math.round(pickPrice(p) * (1 - CONFIG.rescueDiscount));
export const rescueRefund = p => Math.round(rescuePrice(p) * CONFIG.rescueRefundShare);
export const messGainPerPick = CONFIG.messMargin + CONFIG.counterFee - CONFIG.messHandling;

// Whole-rupee equal shares. The organiser takes whatever is left over, so the shares always add up to the total.
export function splitShares(total, n) { const each = Math.floor(total / n); return [Math.round((total - each * (n - 1)) * 100) / 100, ...Array(n - 1).fill(each)]; }

// Swiggy credit one person earns after pickup
export function creditFor(pickQty, pickValue, people = 1) {
  if (!pickQty) return 0;
  if (people === 1) return pickQty * CONFIG.soloCredit;
  return pickValue / people >= CONFIG.splitMinShare ? CONFIG.splitCredit : CONFIG.soloCredit;
}

/* ---- Food tab: normal Swiggy delivery ---- */
// Real one-dish bill in live mode; otherwise menu price + 5% GST + ₹45 delivery + ₹10 platform fee (an estimate, shown with ≈)
export const gst = n => Math.round(n * 0.05);
export const directUnitPrice = d => d.directTotal ?? d.price + gst(d.price) + 55;
export const fixedFees = d => d.directTotal != null ? Math.max(0, d.directTotal - d.price - gst(d.price)) : 55;
export function directCartTotal(lines, dishOf) {
  const byRest = {};
  for (const l of lines) { const d = dishOf(l.id); if (!d) continue; const r = byRest[d.restaurant] ||= { food: 0, fees: 0 }; r.food += d.price * l.qty; r.fees = Math.max(r.fees, fixedFees(d)); }
  return Object.values(byRest).reduce((s, r) => s + r.food + gst(r.food) + r.fees, 0);
}
export const instamartFee = sum => sum >= 99 ? 0 : 25;
