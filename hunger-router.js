// Intelligent Hunger Router: ranks Swiggy's Picks, normal Food delivery and Instamart for one student, right now.
// Plain, deterministic JavaScript (no AI call): the same inputs always give the same order.
// Used in the browser (offline demo) and by the server (live Swiggy MCP data): see server/recommendations.js.
import { CONFIG, pickPrice, pickSaving, directUnitPrice } from './pricing.js';
import { dayContext, clashWith, fmt12, parseClock } from './lib/schedule.js';

export const DIETS = ['any', 'egg', 'veg'];
const EAT_MIN = 20;   // minutes to eat before the next class
const PICKS_FROM = 15 * 60;   // the router offers tonight's Picks from 3 PM (they're dinner, collected at 8 PM)
const etaMax = eta => { if (typeof eta === 'number') return eta; const m = String(eta || '').match(/(\d+)\s*[-–]\s*(\d+)/) || String(eta || '').match(/(\d+)/); return m ? +(m[2] || m[1]) : null; };
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };

// One list of things a student could eat, whatever the screen they come from.
// origin: where the Food and Instamart data came from ('live' | 'cached' | 'captured' | 'sample').
export function buildCandidates({ data, mess, origin = 'captured', livePicks = {} }) {
  const out = [];
  for (const p of mess?.picks || []) {
    if (!p.tonight) continue;
    const lp = livePicks[p.id];
    out.push({ key: 'pick:' + p.id, kind: 'pick', id: p.id, name: p.name, from: p.restaurant, veg: p.veg, img: p.img,
      price: pickPrice(p), alone: p.aloneBill, saving: pickSaving(p), rating: num(p.restRating),
      available: lp ? lp.available !== false : true, source: lp ? lp.source : 'bills', checkedAt: lp?.checkedAt });
  }
  for (const d of data?.swiggyDishes || []) out.push({ key: 'food:' + d.id, kind: 'food', id: d.id, name: d.name, from: d.restaurant, veg: d.veg, img: d.image || `img/${d.id}.jpg`,
    price: directUnitPrice(d), estimate: !d.directIsReal, eta: etaMax(d.eta) ?? 50, etaLabel: d.eta ? String(d.eta).toLowerCase().replace(/\s*-\s*/, '–').replace('mins', 'min') : '35–50 min', rating: num(d.restRating), available: d.inStock !== false, source: origin });
  for (const x of data?.instamart || []) out.push({ key: 'im:' + x.id, kind: 'im', id: x.id, name: x.name, from: 'Instamart', veg: x.veg ?? true, img: x.image || `img/${x.id}.jpg`,
    price: x.price + (x.price >= 99 ? 0 : 25), eta: etaMax(x.eta) ?? 12, rating: null, snack: true, available: x.inStock !== false, source: origin });
  return out;
}

const dietOk = (veg, diet) => diet === 'veg' ? veg === true : diet === 'egg' ? veg === true || veg === 'egg' : true;

// ctx: { now (minutes after midnight), day ('Tue'), classes (confirmed timetable), diet, budget, messOpen }
export function rankRecommendations(cands, ctx) {
  const now = ctx.now, diet = DIETS.includes(ctx.diet) ? ctx.diet : 'any', budget = num(ctx.budget);
  const pickupFrom = parseClock(CONFIG.collectAt), pickupUntil = parseClock(CONFIG.collectUntil);
  const dc = dayContext(ctx.classes || [], ctx.day, now);
  const freeMins = dc.inClass ? 0 : dc.freeUntil - now;
  const short = !!dc.next && freeMins < 60;
  // The timetable only matters when a class is on now or starts within 3 hours
  const constrained = !!dc.inClass || (!!dc.next && dc.next.start - now <= 180);
  const lateNight = now >= 1350 || now < 420;   // after 10:30 PM or before 7 AM, a snack is fine
  const dinnerTime = now >= PICKS_FROM;          // Swiggy's Picks are tonight's dinner
  const W = short ? { t: 0.6, v: 0.25, r: 0.15 } : { t: 0.3, v: 0.5, r: 0.2 };
  const skipped = { unavailable: 0, diet: 0, budget: 0, closed: 0, time: 0 };
  const items = [];
  for (const c of cands) {
    if (!c.available) { skipped.unavailable++; continue; }
    if (!dietOk(c.veg, diet)) { skipped.diet++; continue; }
    if (budget && c.price > budget) { skipped.budget++; continue; }
    const reasons = []; let conflict = null, eatAt;
    if (c.kind === 'pick') {
      if (!ctx.messOpen || !dinnerTime) { skipped.closed++; continue; }
      let ready = Math.max(now, pickupFrom);
      const clash = clashWith(dc.today, ready, ready + EAT_MIN);
      if (clash) {
        ready = Math.max(ready, clash.end);
        if (ready + 10 > pickupUntil) { skipped.time++; continue; }
        reasons.push(`Pick it up at ${fmt12(ready)}, right after ${clash.course || 'class'}`);
      } else reasons.push(`Pick it up free at the mess at ${fmt12(ready)}`);
      eatAt = ready;
    } else {
      const arrive = now + c.eta, need = c.snack ? 5 : EAT_MIN;
      if (dc.inClass && arrive < dc.inClass.end) {
        // In class now: order a little later so it comes as the class ends
        const orderAt = dc.inClass.end - c.eta, gap = dc.freeUntil - dc.inClass.end;
        eatAt = dc.inClass.end;
        if (gap < need) { conflict = dc.next; reasons.push(`Only ${gap} minutes between your classes at ${fmt12(eatAt)}`); }
        else reasons.push(orderAt > now ? `Order at ${fmt12(orderAt)} so it comes when you're free at ${fmt12(eatAt)}` : `Comes when you're free at ${fmt12(eatAt)}`);
      } else {
        eatAt = arrive;
        const clash = clashWith(dc.today, arrive - 5, arrive + need);
        if (clash) { conflict = clash; reasons.push(`Comes at ${fmt12(arrive)}, when you're in ${clash.course || 'class'}`); }
        else if (dc.next && arrive + need <= dc.next.start && constrained) reasons.push(`Comes by ${fmt12(arrive)}, before you're busy at ${fmt12(dc.next.start)}`);
        else reasons.push(c.kind === 'im' ? `Comes in about ${c.eta} minutes` : `Comes in ${c.etaLabel.replace('min', 'minutes')}`);
      }
    }
    const wait = eatAt - now;
    const tScore = conflict ? 0.15 : 1 - Math.min(wait, 180) / 240;
    const cheap = 1 - Math.min(c.price, 600) / 600, savePct = c.saving && c.alone ? c.saving / c.alone : 0;
    const vScore = 0.6 * cheap + 0.4 * Math.min(1, savePct * 3);
    const rScore = c.rating == null ? 0.5 : Math.max(0, Math.min(1, (c.rating - 3.5) / 1.5));
    // A snack is only the top choice when there's no time for a meal, or late at night
    const fit = c.snack && !short && !lateNight ? 0.7 : 1;
    if (c.saving > 0) reasons.push(`₹${c.saving} cheaper than ordering on your own`);
    if (c.source === 'live') reasons.push('In stock on Swiggy right now');
    items.push({ ...c, eatAt, conflict: conflict ? { course: conflict.course, end: conflict.end } : null, reasons: reasons.slice(0, 2),
      score: Math.round(fit * (W.t * tScore + W.v * vScore + W.r * rScore) * 1000) / 1000 });
  }
  items.sort((a, b) => b.score - a.score || a.price - b.price || a.key.localeCompare(b.key));
  // Top three with real choices: at most one snack and two of any other kind
  const top = []; const per = {};
  for (const it of items) { if ((per[it.kind] || 0) >= (it.kind === 'im' ? 1 : 2)) continue; per[it.kind] = (per[it.kind] || 0) + 1; top.push(it); if (top.length === 3) break; }
  // A short gap before class with the batch still open: snack now, Pick after class
  let plan = null;
  if (short && ctx.messOpen && dinnerTime) {
    const snack = items.find(i => i.kind === 'im' && !i.conflict), dinner = items.find(i => i.kind === 'pick');
    if (snack && dinner) plan = { now: snack.key, later: dinner.key };
  }
  const route = { pick: 'mess', food: 'food', im: 'instamart' }[top[0]?.kind] || null;
  let summary;
  if (!(ctx.classes || []).length) summary = 'Sorted by price, how good it is, and how fast it comes.';
  else if (dc.inClass) summary = `You're in ${dc.inClass.course || 'class'} until ${fmt12(dc.inClass.end)}. Here's what you can eat after.`;
  else if (!dc.today.length) summary = 'No classes today. Here are the best deals.';
  else if (!dc.next) summary = 'Your classes are over for today. Here are the best deals.';
  else if (short) summary = `${dc.next.course || 'Your next class'} starts at ${fmt12(dc.next.start)}. You have ${freeMins} minutes.${plan ? ' Eat a quick snack now, and get dinner after.' : ''}`;
  else summary = `${dc.next.course || 'Your next class'} starts at ${fmt12(dc.next.start)}. You have lots of time, so here are the best deals.`;
  return { items, top, plan, route, summary, skipped, context: { day: ctx.day, now, inClass: dc.inClass, next: dc.next, freeMins, constrained, diet, budget } };
}
