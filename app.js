import { CONFIG, PHASES, rupees, pickPrice, pickSaving, rescuePrice, rescueRefund, messGainPerPick, splitShares, creditFor, directUnitPrice, directCartTotal, instamartFee } from './pricing.js';
import { buildCandidates, rankRecommendations } from './hunger-router.js';
import { DAYS, parseClock, fmt12 } from './lib/schedule.js';
import * as ClassSync from './classsync.js';

const C = CONFIG;
// Where the API lives: same origin by default (Express serves both). A <meta name="api-base"> can point elsewhere in development.
const API = (document.querySelector('meta[name="api-base"]')?.content || '').replace(/\/$/, '');
const api = p => API + p;
/* ============ state ============ */
const HOSTELS = Array.from({ length: 18 }, (_, i) => 'H' + (i + 1));
const LS = 'swiggy_mess_v1';
const FRESH = () => ({ hostel: 'H17', cart: [], split: null, orders: [], phase: 0, shelf: [], shelfSeeded: false, shelfSeen: [], credit: 0, lateCancels: 0, voted: null, restVote: null, popupIn: false, suggested: [], stock: {}, prices: {}, checks: {}, vegOnly: false, pay: 'upi', showMcp: false, diet: 'any', budget: '', demoDay: '', fyHidden: false, fyNudgeHidden: false });
// mode: 'live' only while showing data read from Swiggy MCP in this session. origin: live | cached | captured | sample
const S = { mode: 'demo', origin: 'captured', data: null, mess: null, ...FRESH() };
const SAVED = Object.keys(FRESH());
const $app = document.getElementById('app');
const save = () => { try { localStorage.setItem(LS, JSON.stringify(Object.fromEntries(SAVED.map(k => [k, S[k]])))); } catch (e) {} };
// The single-file build carries its data and pictures inside the page
const asset = p => window.__ASSETS?.[p] || p;
const loadJson = async p => window.__DATA?.[p] || (await fetch(p, { cache: 'no-store' })).json();

async function probe() {
  // A saved single-file copy or a file:// page has no server: go straight to the offline demo
  if (window.__DATA || location.protocol === 'file:' || location.hostname.endsWith('github.io')) return null;   // GitHub Pages: files only, no server
  try {
    const r = await fetch(api('/api/health'), { cache: 'no-store', credentials: API ? 'include' : 'same-origin' });
    if (r.status === 401) { location.href = api('/access?next=' + encodeURIComponent(location.pathname + location.hash)); return null; }
    return r.ok && r.headers.get('content-type')?.includes('json') ? await r.json() : null;   // e.g. GitHub Pages: 404 → offline demo
  } catch { return null; }
}
function useData(d) {
  S.data = d;
  S.origin = d.origin || (d.source === 'sample' ? 'sample' : 'captured');
  S.mode = S.origin === 'live' || S.origin === 'cached' ? 'live' : 'demo';
  S.livePicks = d.livePicks || {};
}
async function boot() {
  const [d, m] = await Promise.all([loadJson('data/demo-data.json'), loadJson('data/mess-data.json')]);
  S.mess = m; useData(d);
  S.messMenu = S.data.nightMess.menu;
  try { Object.assign(S, JSON.parse(localStorage.getItem(LS) || '{}')); } catch (e) {}
  window.addEventListener('hashchange', () => { document.querySelectorAll('.sheet-bg').forEach(x => x.remove()); render(); });
  window.addEventListener('scroll', () => document.querySelector('.top')?.classList.toggle('scrolled', scrollY > 4));
  // Broken remote photos just disappear (no inline handlers, so a strict CSP works)
  document.addEventListener('error', e => { if (e.target?.classList?.contains('photo')) e.target.remove(); }, true);
  const hj = await probe();
  if (hj) S.health = hj;
  if (hj?.signIn) S.signIn = api(hj.signIn + (hj.servers?.food?.status === 'connected' ? '?server=instamart' : ''));
  if (hj?.ok) S.loadingLive = true;
  render(); nextBtn(); setTimeout(welcomeCard, 500);
  if (!hj?.ok) return;
  try {
    const r = await fetch(api('/api/campus-data'), { cache: 'no-store', credentials: API ? 'include' : 'same-origin' });
    if (r.ok) useData(await r.json());
    else { try { S.liveError = (await r.json()).error; } catch (e) { S.liveError = 'HTTP ' + r.status; } }
  } catch (e) { S.liveError = 'Could not reach the server'; }
  S.loadingLive = false; S.recKey = null; render();
}

/* ============ helpers ============ */
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function ic(i, s = 44) { const r = Math.floor(i / 6), c = i % 6; return `<span class="ic" style="width:${s}px;height:${s}px;background-size:${s * 6}px ${s * 7}px;background-position:${-c * s}px ${-r * s}px"></span>`; }
const vn = veg => veg === 'egg' ? `<span class="vn egg" title="Egg"><i></i></span>` : `<span class="vn ${veg ? 'veg' : 'non'}" title="${veg ? 'Veg' : 'Non-veg'}"><i></i></span>`;
const icn = (name, sz = 44, cls = '') => `<img class="icn ${cls}" src="${asset(`img/icons/${name}.png`)}" width="${sz}" height="${sz}" alt="">`;
const pic = src => `<img class="photo" src="${esc(asset(src))}" alt="" referrerpolicy="no-referrer" loading="lazy">`;
const svg = {
  pin: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>',
  back: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
  bag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 7h12l-1 13H7z"/><path d="M9 7a3 3 0 0 1 6 0"/></svg>',
  mess: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18M5 21V9l7-5 7 5v12"/><path d="M9 21v-6h6v6"/></svg>',
  homeS: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3l9 8h-3v9h-5v-6h-2v6H6v-9H3z"/></svg>',
  search: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  chev: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
  up: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M12 7l7 9H5z"/></svg>',
  seal: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/></svg>'
};
function toast(msg, ms = 2600) { const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), ms); }
const route = () => { const [path, qs] = location.hash.replace(/^#\/?/, '').split('?'); return { parts: path.split('/').filter(Boolean), q: new URLSearchParams(qs || '') }; };
const go = h => { if (location.hash === h) render(); else location.hash = h; };
const vegOk = x => !S.vegOnly || x.veg === true;

const pick = id => S.mess.picks.find(p => p.id === id);
const tonight = () => S.mess.picks.filter(p => p.tonight);
const messItem = id => { const m = S.messMenu.find(x => x.id === id); return m && { ...m, price: S.prices[id] ?? m.price }; };
const foodDish = id => S.data.swiggyDishes.find(d => d.id === id);
const imItem = id => S.data.instamart.find(d => d.id === id);
const open = () => S.phase === 0;

const qtyOf = key => S.cart.find(l => l.key === key)?.qty || 0;
const count = lines => lines.reduce((s, l) => s + l.qty, 0);
const sum = lines => lines.reduce((s, l) => s + l.price * l.qty, 0);
const groupOf = kind => kind === 'food' || kind === 'im' ? kind : 'mess';
/* ---- Pay later: the mess bill. Only Mess tab orders can go on it; Food delivery and Instamart are paid by UPI ---- */
const payOf = g => g === 'mess' && S.pay === 'bill' ? 'bill' : 'upi';
const onBill = o => o.pay === 'bill';
const backTo = o => onBill(o) ? 'off your mess bill' : 'back to your UPI';
const dayLabel = () => STORY.on || S.demoDay ? '22 Dec' : new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const myShare = o => o.split ? o.split.filter((x, i) => !i || x.cover).reduce((a, x) => a + x.amt, 0) : o.total;
const lineSummary = lines => Object.entries(lines.reduce((m, l) => (m[l.name] = (m[l.name] || 0) + l.qty, m), {})).map(([n, q]) => `${q} × ${n}`).join(', ');
function billLines() {
  const L = (S.mess.bill?.history || []).map(x => ({ ...x }));
  [...S.orders].reverse().filter(o => onBill(o) && o.status !== 'cancelled').forEach(o => {
    L.push({ date: o.date, what: lineSummary(o.lines), from: o.split ? `Split & Save, your share${o.split.some(x => x.cover) ? ' + a friend\'s' : ''}` : o.lines.some(l => l.kind === 'pick') ? "Swiggy's Pick" : o.lines.some(l => l.kind === 'rescue') ? 'Rescue Shelf' : 'Annapoorna mess', amt: myShare(o), orderId: o.id });
    if (o.refund) L.push({ date: o.date, what: 'Your meal sold on the Rescue Shelf', from: 'Taken off your bill', amt: -o.refund, orderId: o.id });
  });
  return L;
}
const billTotal = () => billLines().reduce((a, l) => a + l.amt, 0);
const isLive = o => o.status === 'active' || o.status === 'collected';
// Portions of a Pick paid for in this demo (a rescued portion was already in the batch)
const myPicks = id => S.orders.filter(isLive).flatMap(o => o.lines).filter(l => l.kind === 'pick' && l.id === id).reduce((s, l) => s + l.qty, 0);
// Before the cut-off: example orders plus yours. After it, the demo shows a full batch.
const joined = p => open() ? Math.min(C.batchSize, p.joined + myPicks(p.id)) : C.batchSize;
const left = p => C.batchSize - joined(p);

/* ============ cart ============ */
function add(kind, id) {
  const key = kind + ':' + id;
  const it = kind === 'pick' ? pick(id) : kind === 'mess' ? messItem(id) : kind === 'food' ? foodDish(id) : imItem(id);
  if (!it) return;
  if (S.cart.length && groupOf(S.cart[0].kind) !== groupOf(kind))
    return confirmSheet('Start a new cart?', `Mess, Food and Instamart check out separately. Clear your cart and add ${it.name}?`, 'Clear and add', () => { S.cart = []; S.split = null; add(kind, id); });
  if (kind === 'pick') {
    if (pickOff(it)) return toast(`${it.short} isn't offering this on Swiggy right now`);
    if (!open()) return toast(`Tonight's batch closed at ${C.orderBy}`);
    if (qtyOf(key) >= left(it)) return toast(`Only ${left(it)} left in tonight's ${it.short} batch`);
  }
  const l = S.cart.find(x => x.key === key);
  if (l) l.qty++;
  else S.cart.push({ key, kind, id, name: it.name, veg: it.veg ?? true, qty: 1, price: kind === 'pick' ? pickPrice(it) : it.price, from: kind === 'pick' ? it.restaurant : kind === 'mess' ? 'Annapoorna mess' : kind === 'im' ? 'Instamart' : it.restaurant });
  save(); render();
}
function dec(key) { const l = S.cart.find(x => x.key === key); if (!l) return; if (--l.qty <= 0) S.cart = S.cart.filter(x => x !== l); if (!S.cart.length) S.split = null; save(); render(); }
function claimRescue(shelfId) {
  const r = S.shelf.find(x => x.id === shelfId); if (!r || r.status !== 'open') return toast('Someone else got it first');
  if (r.mine) return toast("You can't buy back your own cancelled order");
  if (S.cart.some(l => l.kind === 'rescue' && l.id === shelfId)) return go('#/cart');
  const p = pick(r.pickId);
  const put = () => { S.cart.push({ key: 'rescue:' + r.id, kind: 'rescue', id: r.id, pickId: p.id, name: p.name, veg: p.veg, qty: 1, price: rescuePrice(p), from: p.restaurant }); S.split = null; save(); go('#/cart'); };
  if (S.cart.length && groupOf(S.cart[0].kind) !== 'mess') return confirmSheet('Start a new cart?', `Clear your cart and rescue this ${p.name}?`, 'Clear and rescue', () => { S.cart = []; put(); });
  put();
}
const aloneTotal = lines => lines.reduce((s, l) => s + l.qty * (l.kind === 'pick' ? pick(l.id).aloneBill : l.kind === 'rescue' ? pick(l.pickId).aloneBill : l.price), 0);
const pickLines = lines => lines.filter(l => l.kind === 'pick' && !l.shelved);
const orderCredit = o => creditFor(count(pickLines(o.lines)), sum(pickLines(o.lines)), o.split ? o.split.length : 1);

/* ============ the evening: demo clock ============ */
function setPhase(n) {
  if (n >= PHASES.length) return;
  S.phase = n;
  let msg = '';
  if (n === 1) {
    const unpaid = S.orders.filter(o => o.status === 'split');
    unpaid.forEach(o => { o.status = 'cancelled'; o.why = `Not every share was paid by ${C.orderBy}, so everyone was refunded.${onBill(o) ? ' Your share is off your mess bill.' : ''}`; });
    if (S.cart.some(l => l.kind === 'pick')) { S.cart = S.cart.filter(l => l.kind !== 'pick'); S.split = null; }
    msg = unpaid.length ? 'Split order cancelled. Everyone is refunded.' : `It's ${C.orderBy}. The mess has ordered all the food.`;
  }
  const mine = S.orders.some(o => o.status === 'active' && o.lines.some(l => (l.kind === 'pick' || l.kind === 'rescue') && !l.shelved));
  if (n === 2 && mine) msg = `🔔 Your food is at the mess. Pick it up from ${C.collectAt}.`;
  if (n === 3 && mine) msg = '🔔 The counter is open. Show your code.';
  save(); render(); if (msg) toast(msg, 3400);
}
function collect(o) {
  const c = orderCredit(o); o.status = 'collected'; o.credit = c; S.credit += c; save(); render();
  toast(c ? `Collected. ${rupees(c)} Swiggy credit added.` : 'Collected. Enjoy your meal!');
}
function resetDemo() { const keep = { showMcp: S.showMcp, hostel: S.hostel }; Object.assign(S, FRESH(), keep); S.autoplay = false; save(); go('#/'); toast('Starting over'); }

/* ============ Rescue Shelf ============ */
const shelfOpen = () => S.shelf.filter(r => r.status === 'open' && !r.mine && vegOk(pick(r.pickId)));
function seedShelf() { if (S.shelfSeeded || open()) return; S.shelfSeeded = true; S.shelf.push({ id: 'rs' + Date.now(), pickId: 'p1', status: 'open', mine: false }); save(); }
function sendToShelf(o, line) {
  const p = pick(line.id);
  const back = rescueRefund(p) * line.qty;
  if (S.lateCancels >= C.rescueMaxPerMonth) return toast(`You've used your ${C.rescueMaxPerMonth} late cancellations this month`);
  confirmSheet("Can't collect it?", `The food is already bought, so we can't just refund it. We'll offer your ${p.name} to other students for ${rupees(rescuePrice(p))}. If ${line.qty > 1 ? 'all ' + line.qty + ' sell' : 'someone buys it'}, you get ${rupees(back)} ${backTo(o)}${o.split ? ', shared by everyone who paid' : ''}. If nobody buys it, you don't get money back.`, 'Send to shelf', () => {
    line.shelved = true; S.lateCancels++;
    for (let i = 0; i < line.qty; i++) S.shelf.push({ id: `rm${Date.now()}${i}`, pickId: p.id, status: 'open', mine: true, orderId: o.id, lineKey: line.key });
    save(); render(); toast('On the Rescue Shelf. Other students see it now.');
  }, 'Keep my order');
}
function sellMine(r) {
  r.status = 'sold'; const o = S.orders.find(x => x.id === r.orderId); const amt = rescueRefund(pick(r.pickId));
  if (o) o.refund = (o.refund || 0) + amt;
  save(); render(); toast(o && onBill(o) ? `Sold! ${rupees(amt)} is taken off your mess bill.` : `Sold! ${rupees(amt)} is on its way back to your UPI.`, 3400);
}
function rescuePopup(r, preview) {
  if (document.querySelector('.sheet-bg')) return;
  const p = pick(r.pickId), now = rescuePrice(p);
  const bg = document.createElement('div'); bg.className = 'sheet-bg center';
  bg.innerHTML = `<div class="rpop" role="dialog" aria-modal="true" aria-label="Rescue Shelf"><button class="x" aria-label="Close">×</button>
    <div class="rpop-pic">${pic(p.img)}<span class="rpop-off">${Math.round(C.rescueDiscount * 100)}% OFF</span></div>
    <div class="rpop-b"><small class="rpop-k">RESCUE SHELF · 1 JUST FREED UP</small><h3>${esc(p.name)}</h3><p>${esc(p.restaurant)}. Someone can't pick it up. ${S.phase >= 2 ? "It's sealed and waiting at the mess." : "It comes sealed with tonight's food."}</p>
    <div class="rpop-p"><b>${rupees(now)}</b><s>${rupees(pickPrice(p))}</s><span>Save ${rupees(pickPrice(p) - now)}</span></div>
    <button class="cta orange" data-ok>Grab it for ${rupees(now)}</button><button class="rpop-no" data-no>Not now</button><small class="mute">Collect free at the mess${S.phase < 3 ? ` from ${C.collectAt}` : ' now'}. First to pay gets it.</small></div></div>`;
  bg.onclick = e => { const t = e.target; if (t === bg || t.closest('.x') || t.closest('[data-no]')) bg.remove(); else if (t.closest('[data-ok]')) { bg.remove(); preview ? sellMine(r) : claimRescue(r.id); } };
  document.body.appendChild(bg);
}
function maybePopup(p0) {
  clearTimeout(maybePopup._t);
  if (STORY.on) return;   // the guided story controls its own pop-ups
  if (open() || !['mess', 'home', 'food', undefined].includes(p0)) return;
  maybePopup._t = setTimeout(() => {
    if (document.querySelector('.sheet-bg')) return;
    seedShelf(); const r = shelfOpen().find(x => !S.shelfSeen.includes(x.id)); if (!r) return;
    S.shelfSeen.push(r.id); save(); render(); rescuePopup(r);
  }, 1800);
}

/* ============ shared UI ============ */
function top(opts = {}) {
  const pill = '';
  if (opts.title !== undefined) return `<header class="top"><a class="back" href="${opts.back || '#/'}" aria-label="Back">${svg.back}</a><div class="title">${opts.title}</div>${pill}</header>`;
  return `<header class="top"><div class="loc" data-sheet="hostel" role="button" tabindex="0"><b>${svg.pin}${S.hostel}, IIM Lucknow ${svg.chev}</b><small>Prabandh Nagar, Lucknow</small></div>${pill}<a class="avatar" href="#/classsync" aria-label="Timetable and preferences">A</a></header>`;
}
const services = on => `<nav class="svc" aria-label="Services">${[['food', 'Food', 1], ['instamart', 'Instamart', 34], ['dineout', 'Dineout', 13], ['mess', 'Mess', 8]].map(([k, l, i]) => `<a href="#/${k}" class="${on === k ? 'on' : ''}">${ic(i, 36)}<span>${l}</span>${k === 'mess' ? '<em>NEW</em>' : ''}</a>`).join('')}</nav>`;
function nav(on) {
  const n = S.orders.filter(o => o.status === 'active' || o.status === 'split').length;
  const it = (href, k, icon, label) => `<a href="${href}" class="${on === k ? 'on' : ''}">${icon}<span>${label}</span></a>`;
  return `<nav class="nav">${it('#/', 'home', svg.home, 'Home')}${it('#/mess', 'mess', svg.mess, 'Mess')}${it('#/orders', 'orders', svg.bag, n ? `Orders (${n})` : 'Orders')}${it('#/staff', 'staff', svg.menu, 'Mess staff')}</nav>`;
}
function cartBar() {
  if (!S.cart.length) return '';
  const g = groupOf(S.cart[0].kind), t = g === 'food' ? directCartTotal(S.cart, foodDish) : sum(S.cart);
  return `<a class="cartbar" href="#/cart"><div><b>${plural(count(S.cart), 'item')} · ${rupees(t)}</b><small>${g === 'mess' ? `Collect free at the mess${S.phase < 3 ? `, ${C.collectAt}` : ''}` : g === 'im' ? 'Instamart · ~10 min' : 'To the hostel gate · 35–50 min'}</small></div><b>View cart ›</b></a>`;
}
const mcpTag = (...t) => S.showMcp ? `<div class="mcpline">${t.map(x => `<span class="mcp">⚡ ${x}</span>`).join('')}</div>` : '';
const foot = () => '<div class="foot-gap"></div>';
const demoBar = extra => '';
function addBtn(kind, id, off) {
  const key = kind + ':' + id, q = qtyOf(key);
  return off ? `<span class="add off">${off}</span>` : q ? `<div class="stepper"><button data-dec="${key}" aria-label="Remove one">−</button><span>${q}</span><button data-add="${key}" aria-label="Add one">+</button></div>` : `<button class="add" data-add="${key}">ADD</button>`;
}
const vegSwitch = () => `<button class="vegsw solo ${S.vegOnly ? 'on' : ''}" data-veg aria-pressed="${S.vegOnly}"><small>${S.vegOnly ? 'VEG ONLY' : 'ALL FOOD'}</small><i></i></button>`;
const meter = p => { const j = joined(p); return `<div class="meter"><div class="bar"><i style="width:${j / C.batchSize * 100}%"></i></div><small><b>${j} of ${C.batchSize}</b> ${open() ? 'joined' : 'ordered'}</small></div>`; };
const pickLive = p => S.mode === 'live' ? S.livePicks?.[p.id] : null;
const pickOff = p => pickLive(p)?.available === false;
function pickCard(p) {
  const lv = pickLive(p);
  return `<article class="pick ${pickOff(p) ? 'off' : ''}"><div class="pick-pic">${pic(p.img)}<span class="badge">Swiggy's Pick</span></div><div class="pick-b"><div class="pick-h"><div>${vn(p.veg)}<b>${esc(p.name)}</b><small>${esc(p.restaurant)} · ★ ${p.restRating} · ${p.km} km</small></div>${addBtn('pick', p.id, pickOff(p) ? 'UNAVAILABLE' : !open() ? 'CLOSED' : left(p) || qtyOf('pick:' + p.id) ? '' : 'FULL')}</div>
    ${lv?.source === 'live' ? `<small class="livechk ${lv.available ? '' : 'no'}">${lv.available ? `On ${esc(p.short)}'s Swiggy menu right now` : `Not on ${esc(p.short)}'s Swiggy menu right now`}</small>` : ''}
    <div class="pick-p"><b>${rupees(pickPrice(p))}</b><span>usually <s>${rupees(p.aloneBill)}</s></span><em>Save ${rupees(pickSaving(p))}</em></div>${meter(p)}</div></article>`;
}
const rescueStrip = () => { const n = shelfOpen().length; return n ? `<a class="banner green" href="#/rescue">${icn('ic-rescue-shelf', 40)}<span><b>${plural(n, 'sealed meal')} on the Rescue Shelf</b><br>${Math.round(C.rescueDiscount * 100)}% off, from ${rupees(Math.min(...shelfOpen().map(r => rescuePrice(pick(r.pickId)))))}</span><b class="go">See ›</b></a>` : ''; };
const urgent = () => `<a class="urgent" href="#/instamart">${ic(0, 34)}<span><b>Need it in minutes?</b><small>Instamart brings snacks in about 10 min</small></span><b class="go">Instamart ›</b></a>`;

function liveStatus() {
  const h = S.health; if (!h) return '';
  if (!h.liveSwiggy) return '';
  const L = S.data.live || {}, out = [];
  if (S.loadingLive) return `<div class="banner info"><span class="spin"></span><span><b>Loading real dishes from Swiggy near IIM Lucknow…</b><br>Searching restaurants and reading delivery bills. This takes about a minute the first time.</span></div>`;
  if (h.servers?.food?.status !== 'connected') out.push(`<a class="banner warn" href="${S.signIn || api('/auth/start')}">${icn('ic-order-by', 36)}<span><b>Connect your Swiggy account</b><br>Sign in on Swiggy's page to load real dishes near IIM Lucknow. Nothing is ordered.</span></a>`);
  else if (S.liveError) out.push(`<div class="banner warn">${ic(41, 30)}<span><b>Couldn't load Swiggy data</b><br>${esc(S.liveError)}. Showing sample dishes. ${h.mode === 'local' ? `<a href="${api('/api/debug')}" target="_blank" rel="noopener"><b>Open debug info</b></a>` : ''}</span></div>`);
  else if (L.needsCampusAddress) out.push(`<div class="banner warn">${icn('ic-night-mess', 40)}<span><b>Swiggy needs IIM Lucknow as a saved address</b><br>Swiggy searches around one of your saved addresses, and none of your ${L.savedAddresses} is on campus. Until then you'll see dishes saved earlier.<span class="addform"><input id="cname" placeholder="Your name" autocomplete="name"><input id="cphone" placeholder="10-digit mobile" inputmode="numeric" maxlength="10" autocomplete="tel-national"></span><small>Swiggy asks for the account holder's name and number to save an address. They go only to Swiggy.</small><button class="mini-cta" id="addcampus">Add IIM Lucknow to my Swiggy addresses</button></span></div>`);
  else if (S.mode === 'live' && L.dishes === 0) out.push(`<div class="banner warn">${ic(41, 30)}<span><b>Swiggy returned no dishes we could read</b><br>${esc((S.data.notes || [])[0] || '')} ${h.mode === 'local' ? `<a href="${api('/api/debug')}" target="_blank" rel="noopener"><b>Open debug info</b></a>` : ''}</span></div>`);
  if (h.servers?.food?.status === 'connected' && h.servers?.instamart?.status === 'needs-auth') out.push(`<a class="banner info" href="${api('/auth/start?server=instamart')}">${ic(0, 30)}<span><b>Connect Instamart too</b><br>Instamart needs its own sign-in to show real snacks and prices.</span></a>`);
  return out.join('');
}

/* ============ data origin, clock and the Hunger Router ============ */
function originText() {
  const t = iso => iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'an earlier date';
  if (S.origin === 'live') return `Food and Instamart read from Swiggy MCP just now (${t(S.data.fetchedAt)}).`;
  if (S.origin === 'cached') return `Food and Instamart read from Swiggy MCP ${Math.max(1, Math.round((S.data.ageSec || 0) / 60))} min ago and cached on the server.`;
  if (S.origin === 'sample') return 'Food and Instamart items are made-up samples.';
  return `Food and Instamart items were saved from Swiggy MCP on ${t(S.data.capturedAt)}. Not live.`;
}
const SRC = { live: 'Live', cached: 'Cached', captured: 'Saved data', sample: 'Sample', bills: 'Bills 21 Dec' };
const srcLabel = s => SRC[s] || 'Saved data';
// The demo clock by default; "Real time" uses this phone's clock
function clockNow() {
  const d = new Date();
  return { day: S.demoDay || DAYS[d.getDay()], now: S.storyTime ?? parseClock(PHASES[S.phase].t) };
}
function recInputs() {
  const sc = ClassSync.load(), ck = clockNow();
  return { classes: sc?.classes || [], diet: S.diet || 'any', budget: S.budget ? +S.budget : null, clock: { day: ck.day, now: ck.now }, messOpen: open() && ck.now < parseClock(C.orderBy) };
}
// Ranks in the browser from the data on screen; with live Swiggy data, asks the server (fresh menus, live Pick checks)
function getRec() {
  const inp = recInputs(), key = JSON.stringify([inp, S.origin, S.data.fetchedAt || S.data.capturedAt]);
  if (S.recKey === key && S.rec) return S.rec;
  const local = () => rankRecommendations(buildCandidates({ data: S.data, mess: S.mess, origin: S.origin, livePicks: S.mode === 'live' ? S.livePicks : {} }), { ...inp, day: inp.clock.day, now: inp.clock.now });
  S.recKey = key;
  if (S.mode !== 'live') return (S.rec = local());
  S.rec = S.rec && !S.recPending ? S.rec : local(); S.recPending = true;
  fetch(api('/api/recommendations'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(inp), credentials: API ? 'include' : 'same-origin' })
    .then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)))
    .then(j => { if (S.recKey !== key) return; S.rec = j; S.rec.fromServer = true; })
    .catch(() => { if (S.recKey === key) S.rec = local(); })
    .finally(() => { if (S.recKey !== key) return; S.recPending = false; if (!route().parts[0]) render(); });
  return S.rec;
}
const hasTimetable = () => !!ClassSync.load()?.classes?.length;
// Only when the timetable really changes the answer (a class now, or one within 3 hours)
const fitRoute = () => { if (!hasTimetable() || S.fyHidden) return null; const r = getRec(); return r.context?.constrained ? r.route : null; };
const fitTag = r => fitRoute() === r ? ' <em class="fit">Fits your timetable</em>' : '';
const TAB = { pick: 'mess', food: 'food', im: 'instamart' };
function forYou() {
  const prefs = S.diet !== 'any' || !!S.budget;
  if (!hasTimetable() && !prefs) return S.fyNudgeHidden ? '' : `<div class="fy-nudge"><a href="#/classsync">${icn('ic-order-by', 36)}<span><b>See what you have time to eat</b><small>Add your class timetable. It stays on your phone.</small></span></a><button data-fy-nudge aria-label="Hide this tip">×</button></div>`;
  if (S.fyHidden) return `<div class="fy-show"><button class="link" data-fy-show>Show suggestions for you</button></div>`;
  const r = getRec(), ck = clockNow(), byKey = k => r.items.find(i => i.key === k);
  const off = i => i.kind === 'pick' ? (pickOff(pick(i.id)) ? 'UNAVAILABLE' : !open() ? 'CLOSED' : left(pick(i.id)) || qtyOf('pick:' + i.id) ? '' : 'FULL') : '';
  const card = i => `<div class="mini fy-card"><a href="#/${TAB[i.kind]}"><div class="thumb">${pic(i.img)}<span class="src badge">${esc({ pick: 'Mess', food: 'Delivery', im: 'Instamart' }[i.kind])}</span></div></a><div class="mini-add">${addBtn(i.kind, i.id, off(i))}</div>
    <small class="mrest">${esc(i.from)}</small><b>${esc(i.name)}</b><div class="price"><span class="now">${i.estimate ? '≈' : ''}${rupees(i.price)}</span><small>total</small></div><small class="fy-why ${i.conflict ? 'warn' : ''}">${esc(i.reasons[0] || '')}</small></div>`;
  const now = r.plan && byKey(r.plan.now), later = r.plan && byKey(r.plan.later);
  const plan = now && later ? `<div class="fy-plan"><span><small>EAT NOW</small><b>${esc(now.name)}</b><em>${rupees(now.price)} · Instamart</em></span><i>›</i><span><small>DINNER LATER</small><b>${esc(later.name)}</b><em>${rupees(later.price)} · pick up ${fmt12(later.eatAt)}</em></span></div>` : '';
  const hidden = r.skipped.diet ? ` ${plural(r.skipped.diet, 'option')} hidden by your diet.` : '';
  return `<section class="sec fy"><div class="fy-h"><div><h3>Picked for you</h3><small>${esc(r.summary)}${hidden}</small></div><button class="link" data-fy-hide>Hide</button></div>${plan}
    <div class="hscroll">${r.top.map(card).join('') || `<div class="hint nomar">Nothing fits your filters right now. <a href="#/classsync">Change them</a></div>`}</div>
    <small class="fy-foot">${ck.day}, ${fmt12(ck.now)} · Based on your classes${S.recPending ? ' · updating…' : ''} · <a href="#/classsync">Change</a></small></section>`;
}
const csEnv = () => ({ top, foot, nav, esc, asset, api, toast, render, confirm: confirmSheet,
  aiEnabled: !!S.health?.ai?.enabled,
  aiNote: S.health ? "This server has no AI key, so screenshots can't be read here. Use the sample or type your classes." : "Reading screenshots needs the app's server. In this offline demo, use the sample or type your classes.",
  prefs: { diet: S.diet, budget: S.budget },
  setPref: (k, v) => { S[k] = v; if (k === 'diet') S.vegOnly = v === 'veg'; S.recKey = null; save(); },
  changed: () => { S.recKey = null; S.fyHidden = false; save(); } });
const classsync = () => ClassSync.view(csEnv());

/* ============ Muskaan's evening: press 0 for the next moment ============ */
// Each step sets the time and the situation, opens the right screen, and explains it in a pop-up.
const STORY = { on: false, i: -1 };
const myOrder = () => S.orders.find(o => o.id === STORY.order);
const myShelf = () => S.shelf.find(r => r.orderId === STORY.order);
const wait = ms => new Promise(r => setTimeout(r, ms));
// Puts one portion of a line on the Rescue Shelf (a friend may still collect the other)
function shelveOne(o, line) {
  let l = line;
  if (line.qty > 1) { line.qty--; l = { ...line, key: line.key + '#' + Date.now().toString(36), qty: 1 }; o.lines.push(l); }
  l.shelved = true; S.lateCancels++;
  S.shelf.push({ id: 'rm' + Date.now(), pickId: l.id, status: 'open', mine: true, orderId: o.id, lineKey: l.key });
}
const T = (h, m) => h * 60 + m;
const bir = () => pick('p1');
// Each step: the time on her phone (it drives every screen), the screen, and what the pop-up says
const SCENES = [
  { at: T(16, 45), title: 'Meet Muskaan', text: "Muskaan is a student. She lives in hostel H17. Her classes are at different times every day, and today she has a Financial Management quiz at 6 PM. She's already a bit hungry.",
    run: () => { Object.assign(S, FRESH(), { hostel: 'H17', demoDay: 'Tue', shelfSeeded: true, fyNudgeHidden: false }); ClassSync.storyReset(); save(); go('#/'); } },
  { at: T(16, 46), title: 'She adds her timetable', text: 'She takes a photo of her class timetable and uploads it. The app reads every class for her: the day, the time and the room.',
    run: () => { go('#/classsync'); ClassSync.storyRead(csEnv()); } },
  { at: T(16, 47), title: 'She checks it and saves it', text: "She checks the classes, adds tonight's quiz (6 to 7:30 PM) and taps Confirm. Now the app knows when she's free and when she's busy. Her timetable stays only on her phone.",
    run: async () => { go('#/classsync'); await ClassSync.storyConfirm(csEnv(), { day: 'Tue', start: T(18, 0), end: T(19, 30), course: 'Financial Management quiz', room: 'CR109' }); } },
  { at: T(17, 23), title: 'Only 37 minutes before her quiz', text: 'Her quiz starts at 6 PM. Food delivery would arrive in the middle of the quiz. So the app tells her: eat a quick snack now, and get dinner from the mess after the quiz.',
    run: () => { S.fyHidden = false; S.recKey = null; save(); go('#/'); } },
  { at: T(17, 24), title: 'A quick snack from Instamart', text: () => { const x = imItem('im2'); return `She orders ${x.name.split(' (')[0]} from Instamart for ${rupees(x.price + instamartFee(x.price))}, delivery included. It comes in about ${x.eta} minutes, so she can eat before her quiz.`; },
    delay: 450, run: async () => { const x = imItem('im2'); S.cart = [{ key: 'im:im2', kind: 'im', id: 'im2', name: x.name, veg: true, qty: 1, price: x.price, from: 'Instamart' }]; S.split = null; placeOrder(); await wait(1450); } },
  { at: T(17, 25), title: "Dinner: Swiggy's Picks", text: () => `The Mess tab shows tonight's Picks. The app suggested KFC, but Muskaan loves biryani. ${C.batchSize} students order it together, so it costs ${rupees(pickPrice(bir()))} instead of ${rupees(bir().aloneBill)}. Here's why it's cheaper.`,
    run: () => { S.orders.filter(o => o.group === 'im' && o.status === 'active').forEach(o => { o.stage = STAGES.im.length - 1; o.status = 'collected'; }); save(); go('#/mess'); }, after: () => sheet('why') },
  { at: T(17, 26), title: 'Split & Save with Kabir', text: () => `Her friend Kabir wants biryani too. She adds two and taps Split & Save, so each of them pays ${rupees(pickPrice(bir()))}. It's the end of the month and her UPI balance is low, so she picks "Mess bill": pay later, with her monthly mess bill.`,
    run: () => { const p = bir(); S.cart = [{ key: 'pick:p1', kind: 'pick', id: 'p1', name: p.name, veg: p.veg, qty: 2, price: pickPrice(p), from: p.restaurant }]; S.split = ['Kabir']; S.pay = 'bill'; save(); go('#/cart'); } },
  { at: T(17, 27), title: 'Kabir pays his share', text: () => `Muskaan's ${rupees(pickPrice(bir()))} goes on her mess bill. She pays nothing now. Kabir gets a message in his app and chooses how to pay his share. If he didn't pay by 6:30 PM, the order would be cancelled and they'd both get their money back.`,
    delay: 450, run: async () => { placeOrder(); await wait(1450); STORY.order = S.orders[0]?.id; }, after: () => { const o = myOrder(); if (o?.status === 'split') friendSheet(o, 1); } },
  { at: T(18, 30), title: 'Ordering closes', text: `This is what the mess team sees. At ${C.orderBy}, their screen turns all the students' orders into one big Swiggy order for each restaurant. One trip brings 20 biryanis, instead of 20 riders making 20 trips.`,
    run: () => { const o = myOrder(); if (o?.status === 'split') { o.split.forEach(x => x.paid = true); o.status = 'active'; } S.phase = 0; save(); go('#/staff'); }, after: () => bulkSheet() },
  { at: T(19, 42), title: 'Oh no! A surprise interview', text: "Right after her quiz, a company calls her for an interview at 8 PM. She can't pick up her biryani. Kabir will still get his. Instead of wasting hers, she puts it on the Rescue Shelf.",
    run: () => { S.phase = 2; const o = myOrder(), l = o?.lines.find(x => x.kind === 'pick' && !x.shelved); if (o && l && !myShelf()) shelveOne(o, l); save(); go('#/order/' + STORY.order); } },
  { at: T(19, 50), title: 'Diya spots a deal', text: () => `Diya lives in hostel H15 and hasn't eaten yet. A pop-up shows her Muskaan's biryani, still sealed, for ${rupees(rescuePrice(bir()))}. She grabs it.`,
    run: () => { S.phase = 2; save(); go('#/order/' + STORY.order); }, after: () => { const r = myShelf(); if (r && r.status === 'open') rescuePopup(r, true); } },
  { at: T(19, 52), title: 'Nothing goes to waste', text: () => `Diya gets dinner for less. ${rupees(rescueRefund(bir()))} comes off Muskaan's mess bill. And no food goes in the bin.`,
    run: () => { const r = myShelf(); if (r && r.status === 'open') sellMine(r); go('#/order/' + STORY.order); } },
  { at: T(20, 0), title: 'Kabir picks up his biryani', text: 'At 8 PM the counter opens. Kabir shows his 4-digit code, the mess staff type it in, and he gets his sealed bag. He also gets Swiggy credit for ordering with a friend.',
    run: () => { S.phase = 3; save(); go('#/staff?tab=counter'); },
    after: () => { const o = myOrder(), i = document.getElementById('otp'); if (!o || !i || o.status !== 'active') return; let k = 0; const t = setInterval(() => { i.value = o.otp.slice(0, ++k); if (k >= 4) { clearInterval(t); setTimeout(() => document.getElementById('otpbtn')?.click(), 500); } }, 260); } },
  { at: T(20, 5), title: 'The mess runs it all from one screen', text: `Swiggy gives the mess its own screen: tonight's orders, the pickup counter, and its own menu. When Egg Bhurji runs out, one tap hides it from every student's app. The mess earns ${rupees(messGainPerPick)} on every Pick, without cooking.`,
    run: () => { S.phase = 3; save(); go('#/staff?tab=menu'); }, after: () => { if (S.stock.nm4 !== false) { S.stock.nm4 = false; save(); render(); toast('Egg Bhurji is now sold out for everyone'); } } },
  { at: T(21, 30), title: "What's cooking next week?", text: 'Muskaan votes for the dish she wants next week. She also asks for Chhena Poda, a sweet she misses from home. Restaurants see the votes before they agree on a price.',
    run: () => { S.voted = S.voted || 'v1'; if (!S.suggested.includes('Chhena Poda')) S.suggested = [...S.suggested, 'Chhena Poda']; save(); go('#/vote'); } },
  { at: T(21, 32), title: 'Pop-up Night on Dineout', text: 'Some favourite restaurants are too far to deliver. On Dineout, students vote for one to come and cook on campus for a night. Muskaan votes for Pista House, 16 km away, and books a plate. She pays only once the date is set.',
    run: () => { S.restVote = S.restVote || 'r1'; S.popupIn = true; save(); go('#/dineout'); } },
  { at: T(21, 34), title: 'One bill at the end of the month', text: () => `Muskaan checks her mess bill. Tonight's biryani was added, and the ${rupees(rescueRefund(bir()))} from the Rescue Shelf was taken off. Swiggy Mess OS keeps her whole month in one place. On 31 December she gets one bill in the Swiggy app and pays it in one tap. Swiggy then pays the mess its share.`,
    run: () => go('#/messbill'), after: () => { go('#/staff?tab=bill'); toast('This is what the mess sees in Swiggy Mess OS', 3000); } },
  { at: T(21, 35), title: "That's Swiggy Mess", text: 'One app for her whole evening: food that fits around her classes, cheaper dinners when students order together, pay later on her mess bill, no wasted meals, and a mess that earns more without cooking more. Press 0 to watch again.',
    run: () => go('#/') }
];
function storyCard(sc, n) {
  document.querySelectorAll('.sheet-bg').forEach(x => x.remove());
  const bg = document.createElement('div'); bg.className = 'sheet-bg center story-bg';
  const text = typeof sc.text === 'function' ? sc.text() : sc.text;
  bg.innerHTML = `<div class="story" role="dialog" aria-modal="true" aria-label="${esc(sc.title)}"><button class="x" aria-label="Close">×</button>
    <div class="story-top"><img src="${asset('img/muskaan.svg')}" alt="" width="72" height="72"><div><small>Tuesday, ${fmt12(sc.at)}</small><h3>${esc(sc.title)}</h3></div></div>
    <p>${esc(text)}</p><div class="story-foot"><span class="dots">${SCENES.map((_, i) => `<i class="${i === n ? 'on' : i < n ? 'done' : ''}"></i>`).join('')}</span><button class="story-go" data-story-ok>${n === SCENES.length - 1 ? 'Done' : 'OK'}</button></div></div>`;
  const close = () => { bg.remove(); sc.after?.(); };
  bg.onclick = e => { if (e.target === bg || e.target.closest('.x') || e.target.closest('[data-story-ok]')) close(); };
  document.body.appendChild(bg);
}
async function nextScene() {
  STORY.on = true; STORY.i = (STORY.i + 1) % SCENES.length;
  const sc = SCENES[STORY.i], n = STORY.i;
  document.querySelectorAll('.sheet-bg, .paying').forEach(x => x.remove());
  nextBtn();
  S.storyTime = sc.at;          // one clock for every screen: the time in the pop-up
  await sc.run();
  if (STORY.i !== n) return;    // 0 was pressed again while this step was loading
  setTimeout(() => { if (STORY.i === n) storyCard(sc, n); }, sc.delay || 350);
  nextBtn();
}
/* ---- How a visitor moves through the story: 0 on a keyboard, or the Next button on a phone ---- */
const TOUCH = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
function nextBtn() {
  if (!TOUCH) return;
  let b = document.getElementById('story-next');
  if (!b) { b = document.createElement('button'); b.id = 'story-next'; b.className = 'story-next'; b.onclick = () => nextScene(); document.body.appendChild(b); }
  const i = STORY.on ? STORY.i : -1, last = i === SCENES.length - 1;
  b.innerHTML = i < 0 ? '<b>Start the story</b><span>›</span>' : last ? '<b>Watch again</b><span>↺</span>' : `<small>${i + 1}/${SCENES.length}</small><b>Next</b><span>›</span>`;
  b.setAttribute('aria-label', i < 0 ? 'Start the story' : last ? 'Watch the story again' : `Next step, ${i + 2} of ${SCENES.length}`);
}
function welcomeCard() {
  try { if (sessionStorage.getItem('sm_welcome')) return; sessionStorage.setItem('sm_welcome', '1'); } catch (e) {}
  if (STORY.on || document.querySelector('.story-bg')) return;
  const bg = document.createElement('div'); bg.className = 'sheet-bg center story-bg';
  bg.innerHTML = `<div class="story" role="dialog" aria-modal="true" aria-label="Welcome to Swiggy Mess"><button class="x" aria-label="Close">×</button>
    <div class="story-top"><img src="${asset('img/muskaan.svg')}" alt="" width="72" height="72"><div><small>Welcome to Swiggy Mess</small><h3>Follow Muskaan's evening</h3></div></div>
    <p>Muskaan is a student at IIM Lucknow. See how Swiggy Mess helps her eat well, around her classes, for less. It's ${SCENES.length} short steps.</p>
    <div class="howto">${TOUCH ? '<span class="key tap">Next ›</span><span>Tap <b>Next</b> at the bottom of the screen to go to each step.</span>' : '<span class="key">0</span><span>Press <b>0</b> on your keyboard to go to each step.</span>'}</div>
    <div class="story-foot"><button class="rpop-no" data-look>Look around first</button><button class="story-go" data-start>Start</button></div></div>`;
  bg.onclick = e => { const t = e.target; if (t.closest('[data-start]')) { bg.remove(); nextScene(); } else if (t === bg || t.closest('.x') || t.closest('[data-look]')) bg.remove(); };
  document.body.appendChild(bg);
}
document.addEventListener('keydown', e => {
  if (e.target.closest?.('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === '0') { e.preventDefault(); nextScene(); }
  if (e.key === 'm' || e.key === 'M') sheet('mcp');   // how each screen uses Swiggy MCP (for the video)
});

/* ============ screens ============ */
const whenCards = () => { const imMin = Math.min(...S.data.instamart.map(x => x.price)), fMin = Math.min(...S.data.swiggyDishes.map(directUnitPrice)), mMin = Math.min(...tonight().map(pickPrice));
  return `<div class="router">
    <a class="route ${fitRoute() === 'instamart' ? 'fits' : ''}" href="#/instamart"><span class="tile" style="background:#FDEDEA">${ic(0, 36)}</span><span class="body"><b>In minutes${fitTag('instamart')}</b><small>Snacks in about 10 minutes</small></span><span class="meta"><b>from ${rupees(imMin)}</b></span></a>
    <a class="route ${fitRoute() === 'food' ? 'fits' : ''}" href="#/food"><span class="tile" style="background:#EEF4FE">${icn('ic-direct-delivery', 44)}</span><span class="body"><b>Soon${fitTag('food')}</b><small>A full meal at your hostel gate in 35–50 minutes</small></span><span class="meta"><b>from ≈${rupees(fMin)}</b></span></a>
    <a class="route best" href="#/mess"><span class="tile" style="background:#E9F8F1">${icn('ic-counter-pickup', 46)}</span><span class="body"><b>I can wait and save${fitTag('mess')}</b><small>${open() ? `Order by ${C.orderBy}, pick up at the mess at ${C.collectAt}` : 'Mess food and the Rescue Shelf'}</small></span><span class="meta"><b class="green">${open() ? `Save up to ${rupees(Math.max(...tonight().map(pickSaving)))}` : 'Open'}</b><small>${open() ? `Dinner from ${rupees(mMin)}` : ''}</small></span></a></div>`; };
function home() {
  return `${top()}<main class="screen">${services('')}${forYou()}
    <section class="sec"><h3 class="big">When do you want to eat?</h3>${mcpTag('food.get_addresses', 'food.search_menu', 'instamart.search_products')}${whenCards()}</section>
    ${rescueStrip()}
    <section class="sec"><h3>Swiggy's Picks for IIML tonight<small>${open() ? `Order by ${C.orderBy}, pick up at ${C.collectAt}` : `Ordering closed at ${C.orderBy}. New dishes tomorrow.`}</small></h3>
      <div class="hscroll">${tonight().map(p => `<a class="mini" href="#/mess"><div class="thumb">${pic(p.img)}<span class="src badge">${esc(p.short)}</span></div><b>${esc(p.name)}</b><div class="price"><span class="now">${rupees(pickPrice(p))}</span><small>usually <s>${rupees(p.aloneBill)}</s></small></div>${meter(p)}</a>`).join('')}</div></section>
    <div class="divider"></div>${howItWorks()}
    <section class="sec">${voteCards()}</section>${foot()}</main>${cartBar()}${nav('home')}`;
}
const howItWorks = () => `<section class="sec how"><h3>How 20 orders become 1</h3><div class="steps3">
  <div>${icn('ic-order-by', 54)}<b>You order by ${C.orderBy}</b></div><i>›</i><div>${icn('ic-group-orders', 54)}<b>The mess buys 20 together</b></div><i>›</i><div>${icn('ic-counter-pickup', 54)}<b>You pick it up free at ${C.collectAt}</b></div></div>
  <button class="link" data-sheet="why">Why is it cheaper?</button></section>`;
const voteCards = () => `<a class="card rowcard" href="#/vote">${icn('ic-vote-dish', 46)}<span><b>What's cooking next week?</b><small>${S.voted ? 'Your vote is in. See the results.' : 'Vote for a dish'}</small></span><b class="go">${S.voted ? 'See ›' : 'Vote ›'}</b></a>
  <a class="card rowcard" href="#/dineout">${ic(14, 46)}<span><b>Pop-up Nights</b><small>A far-off favourite cooks on campus</small></span><b class="go">Open ›</b></a>`;

function mess() {
  const menu = S.messMenu.map(x => messItem(x.id)).filter(x => vegOk(x));
  const picks = tonight().filter(vegOk), next = S.mess.picks.filter(p => !p.tonight);
  const cd = open()
    ? `<div class="cd"><span class="cd-n">${Math.max(0, parseClock(C.orderBy) - clockNow().now)}<small>MIN</small></span><span class="cd-t"><b>Order by ${C.orderBy}</b><small>Pick it up free at the mess at ${C.collectAt}. It's ${fmt12(clockNow().now)} now.</small></span></div>`
    : `<div class="cd"><span class="cd-t"><b>Ordering closed at ${C.orderBy}</b><small>${S.phase === 1 ? `The food reaches the mess between ${C.arriveWindow.replace('–', ' and ')}` : S.phase === 2 ? `The food is here. Pickup opens at ${C.collectAt}.` : 'The counter is open. Come and get your food!'}</small></span></div>`;
  return `${top()}<main class="screen">${services('mess')}${cd}
    ${open() ? '' : `<div class="gap"></div>${rescueStrip()}${urgent()}`}
    <section class="sec"><div class="h-row"><h3>Swiggy's Picks for IIML tonight<small>The mess buys 20 of each together, so they cost less</small></h3>${vegSwitch()}</div>${mcpTag('food.search_restaurants', 'food.search_menu', 'food.update_food_cart (20 portions)')}
      ${picks.map(pickCard).join('') || `<div class="hint nomar">Both Picks tonight are non-veg. Tomorrow has a veg one.</div>`}
      <p class="policy">The price includes all fees and taxes. If fewer than ${C.minBatch} students order a dish, everyone gets their money back.</p>
      ${next.map(p => `<div class="nextpick"><span class="vimg">${pic(p.img)}</span><span><small>Tomorrow's Pick</small><b>${vn(p.veg)} ${esc(p.name)}</b><small>${esc(p.restaurant)}</small></span><span class="r"><b>${rupees(pickPrice(p))}</b><small>usually <s>${rupees(p.aloneBill)}</s></small></span></div>`).join('')}</section>
    ${open() ? urgent() : ''}
    <div class="divider"></div>
    <section class="sec"><h3>From Annapoorna<small>The mess's own dishes, at mess prices</small></h3>
      ${menu.map(x => `<div class="dish"><div class="info">${vn(x.veg)}<b>${esc(x.name)}</b><div class="price"><span class="now">${rupees(x.price)}</span></div><div class="rest">${esc(x.cat)}</div></div><div class="pic"><div class="thumb">${pic(`img/${x.id}.jpg`)}</div>${addBtn('mess', x.id, S.stock[x.id] === false ? 'SOLD OUT' : '')}</div></div>`).join('')}</section>
    <div class="divider"></div>${howItWorks()}<section class="sec">${voteCards()}${demoBar()}</section>${foot()}</main>${cartBar()}${nav('mess')}`;
}

function food() {
  const p = tonight()[0];
  return `${top()}<main class="screen">${services('food')}${liveStatus()}
    ${open() ? `<a class="combo" href="#/mess">${icn('ic-counter-pickup', 46)}<span><b>Can you wait till ${C.collectAt}?</b><small>${esc(p.short)} ${esc(p.name.toLowerCase())} is ${rupees(pickPrice(p))} at the mess, ${rupees(p.aloneBill)} delivered alone.</small></span><b class="cd-go">Mess ›</b></a>` : rescueStrip()}
    <section class="sec"><div class="h-row"><h3>Delivered to your gate<small>Comes to your hostel gate in 35–50 minutes</small></h3>${vegSwitch()}</div>${mcpTag('food.search_menu', 'food.get_food_cart')}
    ${S.data.swiggyDishes.filter(vegOk).map(x => `<div class="dish"><div class="info">${vn(x.veg)}<b>${esc(x.name)}</b><div class="price"><span class="now">${x.directIsReal ? '' : '≈'}${rupees(directUnitPrice(x))}</span><small class="mute">total${x.directIsReal ? '' : ', about'}</small></div><div class="rest">${esc(x.restaurant)}${x.restRating ? ` · ★ ${esc(x.restRating)}` : ''}${x.km != null ? ` · ${x.km} km` : ''}</div></div><div class="pic"><div class="thumb">${pic(x.image || `img/${x.id}.jpg`)}</div>${addBtn('food', x.id)}</div></div>`).join('')}</section>${foot()}</main>${cartBar()}${nav('')}`;
}
function instamart() {
  return `${top()}<main class="screen im">${services('instamart')}<div class="cd im-cd"><span class="cd-n">~10<small>MIN</small></span><span class="cd-t"><b>Urgent? You're in the right place</b><small>Snacks brought to ${S.hostel}. Free delivery over ₹99.</small></span></div>
    <section class="sec"><h3>Eat in minutes</h3>${mcpTag('instamart.search_products')}<div class="pgrid">${S.data.instamart.map(x => { const off = x.mrp > x.price ? Math.round((1 - x.price / x.mrp) * 100) : 0, k = 'im:' + x.id, q = qtyOf(k);
      return `<div class="pcard"><div class="pimg">${pic(x.image || `img/${x.id}.jpg`)}${q ? `<div class="pstep"><button data-dec="${k}" aria-label="Remove one">−</button><span>${q}</span><button data-add="${k}" aria-label="Add one">+</button></div>` : `<button class="padd" data-add="${k}" aria-label="Add">+</button>`}</div><div class="pp"><b>${rupees(x.price)}</b>${off ? `<s>${rupees(x.mrp)}</s>` : ''}</div><div class="poff">${off ? off + '% OFF' : ' '}</div><div class="pname">${esc(x.name)}</div><div class="peta">${x.eta} MINS</div></div>`; }).join('')}</div></section>
    ${open() ? `<a class="combo" href="#/mess">${icn('ic-counter-pickup', 46)}<span><b>Snack now, dinner at ${C.collectAt}</b><small>Join tonight's group order from ${rupees(Math.min(...tonight().map(pickPrice)))}.</small></span><b class="cd-go">Mess ›</b></a>` : ''}${foot()}</main>${cartBar()}${nav('')}`;
}
function dineout() {
  const R = S.mess.popup.restaurants, tot = R.reduce((s, r) => s + r.votes, 0) + (S.restVote ? 1 : 0), n = r => r.votes + (S.restVote === r.id ? 1 : 0);
  const lead = [...R].sort((a, b) => n(b) - n(a))[0];
  return `${top()}<main class="screen">${services('dineout')}
    <div class="popup-hero"><div class="ph-pic">${pic(lead.img || 'img/sw1.jpg')}</div><div class="ph-b"><small>POP-UP NIGHT · LEADING THE VOTE</small><h2>${esc(lead.name)} cooks on campus</h2><p>${lead.km} km away, so one ${esc(lead.dish)} costs ${rupees(lead.alone)} delivered alone.</p>
      ${S.popupIn ? `<div class="seal">${icn('ic-sealed-bag', 32)}<span>You're on the list. Pay only once the date and price are confirmed.</span></div><button class="link" data-popin>Take me off the list</button>` : `<button class="cta orange" data-popin>Book a plate on Dineout</button><small class="mute">Free to join. You pay once the date and price are set.</small>`}</div></div>
    <section class="sec"><h3>Who should come next?<small>Top vote gets the invite. One vote per student.</small></h3>
    ${R.map(r => `<button class="opt ${S.restVote === r.id ? 'on' : ''}" data-restvote="${r.id}" ${S.restVote ? 'disabled' : ''}><span class="radio"></span><span class="vimg">${r.img ? pic(r.img) : ic(r.icon, 34)}</span><span class="grow"><b>${esc(r.name)}</b><small>${esc(r.dish)} · ${r.km} km</small>${S.restVote ? `<div class="bar"><i style="width:${n(r) / tot * 100}%"></i></div>` : ''}</span>${S.restVote ? `<span class="right">${Math.round(n(r) / tot * 100)}%</span>` : ''}</button>`).join('')}
    <div class="card note-card"><b>How a Pop-up Night runs</b><ol><li>Students vote for a restaurant.</li><li>Students prepay for plates on Dineout.</li><li>It goes ahead only if enough plates are paid for. If not, everyone is refunded.</li></ol></div></section>${foot()}</main>${cartBar()}${nav('')}`;
}

/* ============ cart and Split & Save ============ */
function lineHtml(l) { return `<div class="line">${l.kind === 'im' ? '' : vn(l.veg)}<span class="nm">${esc(l.name)}${l.kind === 'rescue' ? ' <span class="badge green">Rescue</span>' : ''}<small>${esc(l.from)}</small></span>${l.kind === 'rescue' ? `<button class="ghostchip" data-dec="${l.key}">Remove</button>` : `<span class="qty"><button data-dec="${l.key}" aria-label="Remove one">−</button><span>${l.qty}</span><button data-add="${l.key}" aria-label="Add one">+</button></span>`}<b class="amt">${rupees(l.price * l.qty)}</b></div>`; }
function cart() {
  if (!S.cart.length) return `${top({ title: 'Cart', back: '#/mess' })}<main class="screen"><div class="empty">${ic(29, 64)}<p>Your cart is empty.</p><a class="cta orange" href="#/mess">See tonight's Picks</a></div></main>${nav('')}`;
  const g = groupOf(S.cart[0].kind), L = S.cart, items = sum(L);
  const bill = payOf(g) === 'bill';
  const payBar = (amt, label, note) => `<div class="paybar"><button class="pb-using" data-sheet="pay"><small>PAY USING ${svg.up}</small><b>${bill ? 'Mess bill' : 'UPI'}</b></button><button class="pb-go" id="place"><b>${bill ? label.replace(/^Pay my share$/, 'Add my share').replace(/^Pay$/, 'Add to mess bill') : label} ${rupees(amt)}</b>${note || bill ? `<small>${bill ? 'Pay nothing now. Pay it on your mess bill' : note}</small>` : ''}</button></div>`;
  const more = href => `<div class="cart-acts"><a href="${href}" class="ghostchip">+ Add items</a></div>`;
  if (g !== 'mess') {
    const im = g === 'im', total = im ? items + instamartFee(items) : directCartTotal(L, foodDish);
    return `${top({ title: im ? 'Instamart' : 'Food delivery', back: im ? '#/instamart' : '#/food' })}<main class="screen has-paybar"><section class="sec"><div class="card">${L.map(lineHtml).join('')}${more(im ? '#/instamart' : '#/food')}</div>
      <div class="card bill"><div class="row"><span>Item total</span><span>${rupees(items)}</span></div><div class="row"><span>${im ? 'Delivery (free over ₹99)' : 'Delivery, platform fee and GST'}</span>${total - items ? `<span>${rupees(total - items)}</span>` : '<span class="free">FREE</span>'}</div><div class="row total"><span>To pay</span><span>${rupees(total)}</span></div></div></section>${foot()}</main>${payBar(total, 'Pay', im ? 'Arrives in ~10 min' : 'To the gate, 35–50 min')}`;
  }
  const saved = aloneTotal(L) - items, hasPick = L.some(l => l.kind === 'pick'), rescue = L.some(l => l.kind === 'rescue');
  const canSplit = hasPick && open(), sp = canSplit ? S.split : null, n = sp ? sp.length + 1 : 1, shares = splitShares(items, n);
  const pv = sum(pickLines(L)), credit = creditFor(count(pickLines(L)), pv, n);
  const toTen = sp && n > 1 && credit < C.splitCredit ? C.splitMinShare * n - pv : 0;
  return `${top({ title: 'Your mess order', back: '#/mess' })}<main class="screen has-paybar">${saved > 0 ? `<div class="savestrip"><b>${rupees(saved)} less</b> than ordering ${count(L) > 1 ? 'these' : 'this'} on your own</div>` : ''}<section class="sec">
    <div class="card">${L.map(lineHtml).join('')}${more('#/mess')}</div>
    <div class="card rowcard">${icn('ic-counter-pickup', 46)}<span><b>Collect at the Annapoorna counter</b><small>${S.phase < 3 ? `From ${C.collectAt}` : 'Open now'}. Sealed bag. Show your 4-digit code.</small></span><b class="green">FREE</b></div>
    ${canSplit ? `<div class="card"><b class="card-h">How do you want to pay?</b><div class="seg two"><button class="${sp ? '' : 'on'}" data-split="off">Pay alone</button><button class="${sp ? 'on' : ''}" data-split="on">Split &amp; Save</button></div>
      ${sp ? `<p class="policy">Pick friends. Each one pays their share to Swiggy, inside the app.</p><div class="friends">${S.mess.friends.map(f => `<button class="${sp.includes(f) ? 'on' : ''}" data-friend="${f}"><i>${f[0]}</i>${f}</button>`).join('')}</div>
        ${n > 1 ? `<div class="sharebox"><span><small>${n} people</small><b>${rupees(shares[1])} each</b>${shares[0] !== shares[1] ? `<small>You pay ${rupees(shares[0])}</small>` : ''}</span><span class="green"><b>+${rupees(credit)} credit each</b><small>after pickup${credit === C.splitCredit ? ', special offer' : ''}</small></span></div>${toTen > 0 ? `<p class="policy">Add ${rupees(toTen)} of Picks and it becomes ${rupees(C.splitCredit)} each.</p>` : ''}` : '<p class="policy">Choose at least one friend.</p>'}`
        : `<p class="policy">You earn ${rupees(credit)} Swiggy credit after pickup.</p>`}</div>` : ''}
    <div class="card bill">${hasPick || rescue ? `<div class="row"><span>If you ordered it on your own</span><s>${rupees(aloneTotal(L))}</s></div>` : ''}<div class="row"><span>Food, with all fees and taxes</span><span>${rupees(items)}</span></div><div class="row"><span>Pickup at the mess</span><span class="free">FREE</span></div><div class="row total"><span>${n > 1 ? 'Order total' : 'To pay'}</span><span>${rupees(items)}</span></div>${n > 1 ? `<div class="row total"><span>Your share</span><span>${rupees(shares[0])}</span></div>` : ''}</div>
    <p class="policy">${rescue ? 'Rescue Shelf meals are final. They can\'t be cancelled again.' : hasPick ? `Cancel free until ${C.orderBy}. After that, your meal goes to the Rescue Shelf and you get money back only if someone buys it.` : 'Cooked by the mess and handed over at the counter.'}</p></section>${foot()}</main>
    ${sp && n === 1 ? payBar(items, 'Pay', 'or choose friends to split') : payBar(shares[0], n > 1 ? 'Pay my share' : 'Pay', n > 1 ? `${plural(n - 1, 'friend')} will be asked` : '')}`;
}
const STAGES = { food: ['Order placed', 'Food being prepared', 'Rider on the way', 'At the hostel gate'], im: ['Order placed', 'Packed', 'On the way', 'Delivered'] };
function placeOrder() {
  const g = groupOf(S.cart[0].kind), L = S.cart, items = sum(L);
  const lost = L.find(l => l.kind === 'rescue' && S.shelf.find(r => r.id === l.id)?.status !== 'open');
  if (lost) { S.cart = L.filter(l => l !== lost); save(); render(); return toast('Someone else got it first'); }
  const total = g === 'mess' ? items : g === 'im' ? items + instamartFee(items) : directCartTotal(L, foodDish);
  const pay = payOf(g);
  const split = g === 'mess' && open() && S.split?.length && L.some(l => l.kind === 'pick') ? splitShares(total, S.split.length + 1).map((amt, i) => ({ name: i ? S.split[i - 1] : 'You', amt, paid: !i, ...(i ? {} : { pay: payOf(g) }) })) : null;
  const id = 'SM' + Math.random().toString(36).slice(2, 7).toUpperCase();
    const o = { id, group: g, lines: L, total, split, pay, date: dayLabel(), status: split ? 'split' : 'active', stage: 0, otp: String(1000 + Math.floor(Math.random() * 9000)), hostel: S.hostel };
  const ov = document.createElement('div'); ov.className = 'paying' + (pay === 'bill' ? ' bill' : '');
  ov.innerHTML = pay === 'bill' ? `<div class="ph-top"><b>MESS BILL</b><small>${rupees(split ? split[0].amt : total)} added for ${esc(S.mess.bill?.month || 'this month')}</small></div><div class="ring"></div><h2>Adding it to your mess bill</h2><p>No payment now. You pay one mess bill in the Swiggy app at the end of the month.</p>`
    : `<div class="ph-top"><b>UPI PAYMENT</b><small>${rupees(split ? split[0].amt : total)} to Swiggy</small></div><div class="ring"></div><h2>Paying with UPI</h2><p>Just a second…</p>`;
  document.body.appendChild(ov);
  setTimeout(() => {
    ov.remove();
    L.filter(l => l.kind === 'rescue').forEach(l => { S.shelf.find(r => r.id === l.id).status = 'sold'; });
    S.orders.unshift(o); S.cart = []; S.split = null; save(); go('#/order/' + id);
  }, 1300);
}
function payShare(o, i, cover, how = 'upi') {
  const s = o.split[i]; if (s.paid || o.status !== 'split') return; s.paid = true; s.pay = cover ? o.pay : how; if (cover) s.cover = true;
  const all = o.split.every(x => x.paid); if (all) o.status = 'active';
  save(); render(); toast(all ? "Everyone has paid. You're in tonight's order." : cover && onBill(o) ? `${s.name}'s ${rupees(s.amt)} is on your mess bill` : `${s.name}'s ${rupees(s.amt)} is paid`);
}
function friendSheet(o, i) {
  const s = o.split[i];
  const bg = sheetEl(`<small class="rpop-k">WHAT ${esc(s.name.toUpperCase())} SEES</small><h3>Your friend in ${o.hostel} is splitting dinner</h3><p class="sheet-p">${o.lines.map(l => `${l.qty} × ${esc(l.name)}`).join(', ')}. Collect together at the mess at ${C.collectAt}.</p>
    <div class="sharebox"><span><small>Your share</small><b>${rupees(s.amt)}</b></span><span class="green"><b>+${rupees(orderCredit(o))} credit</b><small>after pickup</small></span></div><div class="two-b"><button class="cta ghost" data-b>Add to my mess bill</button><button class="cta" data-p>Pay ${rupees(s.amt)} by UPI</button></div><p class="policy">Pay or add it to your mess bill before ${C.orderBy}, or the order is cancelled and everyone is refunded.</p>`);
  bg.querySelector('[data-p]').onclick = () => { bg.remove(); payShare(o, i, false, 'upi'); };
  bg.querySelector('[data-b]').onclick = () => { bg.remove(); payShare(o, i, false, 'bill'); };
}

/* ============ orders ============ */
const statusOf = o => o.status === 'cancelled' ? 'Cancelled' : o.status === 'split' ? 'Waiting for friends' : o.status === 'collected' ? 'Collected'
  : o.group !== 'mess' ? STAGES[o.group][o.stage] : o.lines.every(l => l.shelved) ? (S.shelf.filter(r => r.orderId === o.id).every(r => r.status === 'sold') ? 'Rescued' : 'On the Rescue Shelf') : [onBill(o) ? "You're in!" : "Paid. You're in!", 'The mess has ordered', 'At the mess', 'Ready to pick up'][S.phase];
function order(id) {
  const o = S.orders.find(x => x.id === id);
  if (!o) return `${top({ title: 'Order', back: '#/orders' })}<main class="empty">Order not found.</main>${nav('orders')}`;
  const H = top({ title: 'Order #' + o.id, back: '#/orders' }), end = `${foot()}</main>${nav('orders')}`;
  const items = `<div class="card">${o.lines.map(l => `<div class="line"><span class="nm">${l.qty} × ${esc(l.name)}${l.kind === 'rescue' ? ' <span class="badge green">Rescue</span>' : l.shelved ? (S.shelf.some(r => r.orderId === o.id && r.lineKey === l.key && r.status === 'open') ? ' <span class="badge orange">On shelf</span>' : ' <span class="badge green">Rescued</span>') : ''}<small>${esc(l.from)}</small></span><b>${rupees(l.price * l.qty)}</b></div>`).join('')}<div class="bill"><div class="row total"><span>${o.status === 'cancelled' ? (onBill(o) ? 'Taken off your mess bill' : 'Refunded to UPI') : o.split ? 'Total, split ' + o.split.length + ' ways' : onBill(o) ? 'On your mess bill' : 'Paid by UPI'}</span><span>${rupees(o.total)}</span></div>${o.split && onBill(o) && o.status !== 'cancelled' ? `<div class="row"><span>${o.split.some(x => x.cover) ? 'You + covered share, on your mess bill' : 'Your share, on your mess bill'}</span><span>${rupees(myShare(o))}</span></div>` : ''}${o.refund ? `<div class="row"><span class="green">Rescue Shelf: ${onBill(o) ? 'off your mess bill' : 'back to UPI'}</span><b class="green">−${rupees(o.refund)}</b></div>` : ''}</div></div>${onBill(o) && o.status !== 'cancelled' ? `<a class="card rowcard billlink" href="#/messbill">${icn('ic-mess-bill', 40)}<span><b>Pay later</b><small>On your ${esc(S.mess.bill?.month || '')} mess bill. You pay it in the Swiggy app at the end of the month.</small></span><b>›</b></a>` : ''}`;
  if (o.status === 'cancelled') return `${H}<main class="screen"><section class="sec"><div class="eta done"><small>Cancelled</small><h2>Full refund</h2>${esc(o.why)}</div>${items}<a class="cta orange" href="#/mess">Back to Mess</a></section>${end}`;
  if (o.status === 'split') {
    const wait = o.split.filter(s => !s.paid);
    return `${H}<main class="screen"><section class="sec"><div class="splitcard"><div class="sp-top">Split &amp; Save</div><div class="sp-b"><small>Group order for ${o.split.length}</small><h2>${rupees(o.total)}</h2><b class="sp-each">${rupees(o.split[1].amt)} each</b>
      ${o.split.map((s, i) => `<div class="sp-row"><span>${esc(s.name)}</span>${s.paid ? `<b class="green">${s.pay === 'bill' ? 'On mess bill' : 'Paid'}</b>` : `<span class="sp-act"><button data-see="${i}">Open ${esc(s.name)}'s app</button><b>Asked</b></span>`}</div>`).join('')}
      <div class="sp-credit">${rupees(orderCredit(o))} credit each after pickup</div>
      <button class="cta dark" data-remind>Remind ${wait.length === 1 ? esc(wait[0].name) : plural(wait.length, 'friend')}</button>
      <div class="two-b"><button class="cta ghost" data-cover>Cover ${rupees(wait[0].amt)} for ${esc(wait[0].name)}</button><button class="cta ghost" data-cancel>Cancel free</button></div></div></div>
      <p class="policy">All shares must be paid by ${C.orderBy}. If not, the order is cancelled and everyone is refunded.</p>${items}${demoBar()}</section>${end}`;
  }
  if (o.group !== 'mess') {
    const st = STAGES[o.group], last = st.length - 1, done = o.stage >= last;
    return `${H}<main class="screen"><section class="sec"><div class="eta ${done ? 'done' : ''}"><small>${st[o.stage]}</small><h2>${done ? 'Enjoy!' : o.group === 'im' ? 'Arriving in ~10 min' : 'Arriving in 35–50 min'}</h2><div class="bar"><i style="width:${o.stage / last * 100}%"></i></div></div><div class="card"><div class="steps">${st.map((t, i) => `<div class="step ${i < o.stage || done ? 'done' : i === o.stage ? 'cur' : ''}"><b>${t}</b></div>`).join('')}</div></div>${items}
</section>${end}`;
  }
  const mine = S.shelf.filter(r => r.orderId === o.id), waiting = mine.find(r => r.status === 'open'), gone = o.lines.every(l => l.shelved), done = o.status === 'collected';
  const p = done ? 4 : S.phase, rest = o.lines.some(l => l.kind !== 'mess');
  const steps = [[onBill(o) ? "On your mess bill. You're in!" : "Paid. You're in!", rest ? 'Swiggy puts every order for the same restaurant together' : 'The mess has your order', 'ic-order-by'], ...(rest ? [[`The mess orders all 20 at ${C.orderBy}`, 'One big order for each restaurant', 'ic-group-orders'], ['Food reaches the mess', `Two riders bring all of it, ${C.arriveWindow}`, 'ic-rider-to-mess']] : []), ['Ready to pick up', `Annapoorna counter, from ${C.collectAt}`, 'ic-counter-pickup'], ['Picked up', 'Enjoy your meal', 'ic-sealed-bag']];
  const cur = rest ? p : p === 4 ? 2 : p === 3 ? 1 : 0;
  const pct = cur / (steps.length - 1) * 100;
  return `${H}<main class="screen"><section class="sec">
    ${gone ? `<div class="eta done"><small>Rescue Shelf</small><h2>${waiting ? 'Waiting for a buyer' : 'Someone rescued it'}</h2>${waiting ? "If nobody buys it tonight, you don't get money back." : `${rupees(o.refund || 0)} ${onBill(o) ? 'is taken off your mess bill' : 'is going back to your UPI'}.`}</div>`
    : `<div class="eta ${done ? 'done' : ''}"><small>${steps[cur][0]}</small><h2>${done ? 'Enjoy your meal!' : S.phase === 3 ? 'Pick it up now' : S.phase === 2 && rest ? 'Your food is at the mess' : `Pick it up at ${C.collectAt}`}</h2><div class="bar"><i style="width:${pct}%"></i></div></div>
      ${done ? (o.credit ? `<div class="seal">${ic(5, 34)}<span>${rupees(o.credit)} Swiggy credit added${o.split ? ' for each of you' : ''}. Balance ${rupees(S.credit)}.</span></div>` : '') : S.phase === 3 ? `<div class="otp"><small>Show this code at the counter</small><b>${o.otp.split('').map(d => `<i>${d}</i>`).join('')}</b><button data-collect>I picked it up ›</button></div>` : ''}
      <div class="card"><div class="steps">${steps.map(([t, s, im], i) => `<div class="step has-icn ${i < cur || done ? 'done' : i === cur ? 'cur' : ''}">${icn(im, 40, 'sicn')}<b>${t}</b><small>${s}</small></div>`).join('')}</div></div>`}
    ${waiting ? `<div class="card rowcard shelfcard">${icn('ic-rescue-shelf', 46)}<span><b>Your meal is on the Rescue Shelf</b><small>Offered at ${rupees(rescuePrice(pick(waiting.pickId)))}. If it sells, you get ${rupees(rescueRefund(pick(waiting.pickId)))} ${backTo(o)}.</small></span><button data-preview="${waiting.id}">See the pop-up</button></div>` : ''}
    ${items}
    ${done || gone ? '' : open() ? `<button class="cta ghost" data-cancel>Cancel free until ${C.orderBy}</button>` : o.lines.filter(l => l.kind === 'pick' && !l.shelved).map(l => `<button class="cta ghost" data-shelve="${l.key}">Can't pick up your ${esc(l.name)}?</button>`).join('')}
    ${done ? '' : demoBar(gone ? '' : `<button data-auto>${S.autoplay ? 'Pause' : 'Play'}</button>`)}</section>${end}`;
}
function orders() {
  const bt = billTotal();
  return `${top({ title: 'Your orders' })}<main class="screen"><section class="sec"><a class="card rowcard billlink" href="#/messbill">${icn('ic-mess-bill', 44)}<span><b>Mess bill, ${esc(S.mess.bill?.month || 'this month')}</b><small>Pay later: ${rupees(bt)} so far. Your bill comes in the Swiggy app on ${esc(S.mess.bill?.closes || 'month-end')}.</small></span><b>›</b></a>${S.credit ? `<div class="mbill">${ic(5, 32)}<span>Swiggy credit: <b>${rupees(S.credit)}</b> to use on your next Pick</span></div>` : ''}${S.orders.map(o => `<a class="card ocard" href="#/order/${o.id}"><div><b>#${o.id}</b><span class="badge ${o.status === 'collected' ? 'green' : 'orange'}">${statusOf(o)}</span></div><small>${o.lines.map(l => `${l.qty} × ${esc(l.name)}`).join(', ')}</small><b>${rupees(o.total)}${o.split ? ` <small>split ${o.split.length} ways</small>` : ''}${onBill(o) ? ' <small>· mess bill</small>' : ''}</b></a>`).join('') || `<div class="empty">No orders yet.<br><br><a class="cta orange" href="#/mess">See tonight's Picks</a></div>`}</section></main>${cartBar()}${nav('orders')}`;
}

function messbill() {
  const B = S.mess.bill || {}, L = billLines(), t = billTotal();
  return `${top({ title: 'Your mess bill', back: '#/orders' })}<main class="screen"><section class="sec">
    <div class="billhead">${icn('ic-mess-bill', 56)}<div><small>${esc(B.month || '')} · pay later</small><h2>${rupees(t)}</h2><span>Mess orders so far. Your bill comes in the Swiggy app on ${esc(B.closes || 'month-end')}.</span></div></div>
    <div class="card note-card"><b>How pay later works</b><ol><li>At checkout, tap <b>Add to mess bill</b>. You pay nothing now.</li><li>Swiggy Mess OS adds it to your mess bill for the month.</li><li>At the end of the month, your bill comes in the Swiggy app.</li><li>You pay it in one tap by UPI. Swiggy pays the mess its share.</li></ol></div>
    <h3>This month</h3><div class="card">${L.map(l => `<div class="line billline"><span class="d">${esc(l.date)}</span><span class="nm">${esc(l.what)}<small>${esc(l.from)}</small></span><b class="${l.amt < 0 ? 'green' : ''}">${l.amt < 0 ? '−' + rupees(-l.amt) : rupees(l.amt)}</b></div>`).join('') || '<p class="policy">Nothing yet.</p>'}<div class="bill"><div class="row total"><span>Total so far</span><span>${rupees(t)}</span></div></div></div>
    <p class="policy">Only Mess tab orders can go on the mess bill: Swiggy's Picks, the mess's own food and Rescue Shelf meals. Food delivery and Instamart are paid by UPI. Cancel before ${C.orderBy}, or sell your meal on the Rescue Shelf, and the money comes off this bill.</p></section>${foot()}</main>${cartBar()}${nav('orders')}`;
}
function rescue() {
  const L = shelfOpen();
  return `${top({ title: 'Rescue Shelf', back: '#/mess' })}<main class="screen"><section class="sec"><p class="lead">Someone can't collect their dinner. Take it at ${Math.round(C.rescueDiscount * 100)}% off, still sealed.</p>
    ${L.map(r => { const p = pick(r.pickId); return `<div class="dish"><div class="info">${vn(p.veg)}<b>${esc(p.name)}</b><div class="price"><span class="now">${rupees(rescuePrice(p))}</span><s>${rupees(pickPrice(p))}</s></div><div class="rest">${esc(p.restaurant)}. ${S.phase >= 2 ? 'At the mess now' : "Comes with tonight's food"}</div></div><div class="pic"><div class="thumb">${pic(p.img)}</div><button class="add" data-claim="${r.id}">GRAB</button></div></div>`; }).join('') || `<div class="empty">${icn('ic-rescue-shelf', 70, 'mid')}<p>${open() ? `Nothing here yet. Meals land here when someone cancels after ${C.orderBy}.` : 'Nothing on the shelf right now.'}</p></div>`}
    <div class="card note-card"><b>How it works</b><ol><li>Until ${C.orderBy}, cancelling is free.</li><li>After that, the food is already bought. It goes on this shelf at ${Math.round(C.rescueDiscount * 100)}% off.</li><li>If it sells, ${C.rescueRefundShare === 1 ? 'the price paid' : Math.round(C.rescueRefundShare * 100) + '% of the price paid'} goes to the student who cancelled. If not, there's no refund.</li><li>You can't buy back your own order. ${C.rescueMaxPerMonth} late cancellations a month.</li></ol></div>${demoBar()}</section>${foot()}</main>${cartBar()}${nav('')}`;
}
function vote() {
  const V = S.data.vote || [], n = v => v.votes + (S.voted === v.id ? 1 : 0), tot = V.reduce((s, v) => s + n(v), 0);
  return `${top({ title: "What's cooking next week?", back: '#/mess' })}<main class="screen"><section class="sec"><p class="lead">The top two dishes become next week's Picks. Restaurants see the votes before they agree a bulk price.</p>
    ${V.map(v => `<button class="opt ${S.voted === v.id ? 'on' : ''}" data-vote="${v.id}" ${S.voted ? 'disabled' : ''}><span class="radio"></span><span class="vimg">${pic(`img/${v.id}.jpg`)}</span><span class="grow"><b>${esc(v.name)}</b>${S.voted ? `<div class="bar"><i style="width:${n(v) / tot * 100}%"></i></div>` : ''}</span>${S.voted ? `<span class="right">${Math.round(n(v) / tot * 100)}%</span>` : ''}</button>`).join('')}
    ${S.suggested.map(v => `<div class="opt sugg"><span class="vimg">${icn('ic-home-dish', 34)}</span><span class="grow"><b>${esc(v)}</b><small>Your suggestion for next week's ballot</small></span></div>`).join('')}
    <p class="policy">${S.voted ? `Your vote is in. ${tot} votes so far.` : 'One vote per student. Results show after you vote.'}</p><h3>Missing a dish from home?</h3><div class="suggest"><input id="sugg" maxlength="40" aria-label="Suggest a dish" placeholder="e.g. Chhena poda"><button id="sugbtn">Suggest</button></div></section>${foot()}</main>${cartBar()}${nav('')}`;
}

/* ============ Swiggy Mess OS: what the mess staff see ============ */
function staff() {
  const tab = route().q.get('tab') || 'batches', act = S.orders.filter(o => o.group === 'mess' && isLive(o));
  const picks = tonight(), total = picks.reduce((s, p) => s + joined(p), 0);
  const T = [['batches', 'Batches'], ['counter', 'Counter'], ['menu', 'Menu'], ['bill', 'Mess bill']];
  let body = '';
  if (tab === 'batches') body = `${mcpTag('food.update_food_cart', 'food.get_food_cart', 'food.place_food_order (pilot)', 'food.track_food_order (pilot)')}${picks.map(p => { const j = joined(p), my = myPicks(p.id), ck = S.checks[p.id] || {};
      return `<div class="card batch"><div class="b-h"><span class="vimg">${pic(p.img)}</span><span class="grow"><b>${esc(p.restaurant)}</b><small>${esc(p.name)}</small></span><span class="badge ${S.phase ? 'green' : 'orange'}">${['Collecting orders', 'Order placed', 'At the mess', 'Handing over'][S.phase]}</span></div>${meter(p)}
      <table class="t"><tr><td>Orders</td><td>${j}</td></tr><tr><td>${S.phase ? 'Bill' : 'Bill for 20'}</td><td>${rupees(p.bulkBill)}</td></tr><tr><td>Riders</td><td>2, not ${C.batchSize}</td></tr><tr><td>Reaches the mess</td><td>${S.phase >= 2 ? 'Arrived' : C.arriveWindow}</td></tr></table>
      ${S.phase >= 2 ? `<div class="checks">${[['bags', `${C.batchSize} bags counted`], ['seals', 'All seals intact']].map(([k, l]) => `<label><input type="checkbox" data-check="${p.id}:${k}" ${ck[k] ? 'checked' : ''}> ${l}</label>`).join('')}</div>` : ''}</div>`; }).join('')}
      ${open() ? `<button class="cta orange" data-bulk>Close orders and order from ${picks.length} restaurants</button><p class="policy">This happens by itself at ${C.orderBy}. If a dish has fewer than ${C.minBatch} orders, everyone gets their money back.</p>` : ''}`;
  if (tab === 'counter') { const wait = act.filter(o => o.status === 'active' && !o.lines.every(l => l.shelved)), done = act.filter(o => o.status === 'collected');
    body = `<div class="card"><b class="card-h">Hand over a bag</b><p class="policy">Type the student's 4-digit code.</p><div class="suggest"><input id="otp" inputmode="numeric" maxlength="4" aria-label="OTP" placeholder="0000" ${S.phase < 3 ? 'disabled' : ''}><button id="otpbtn" ${S.phase < 3 ? 'disabled' : ''}>Hand over</button></div>${S.phase < 3 ? `<p class="policy">Pickup opens at ${C.collectAt}.</p>` : ''}</div>
      <h3>Waiting (${wait.length})</h3>${wait.map(o => `<div class="card rowcard">${icn('ic-sealed-bag', 38)}<span><b>#${o.id} · ${o.hostel}</b><small>${o.lines.filter(l => !l.shelved).map(l => `${l.qty} × ${esc(l.name)}`).join(', ')}</small></span></div>`).join('') || '<p class="policy">Orders you place in the app appear here.</p>'}
      ${done.length ? `<h3>Handed over (${done.length})</h3>${done.map(o => `<div class="card rowcard"><span><b>#${o.id}</b><small>${o.lines.filter(l => !l.shelved).map(l => `${l.qty} × ${esc(l.name)}`).join(', ')}</small></span><b class="green">Done</b></div>`).join('')}` : ''}
      <h3>Rescue Shelf</h3>${S.shelf.length ? `<table class="t">${S.shelf.map(r => `<tr><td>${esc(pick(r.pickId).name)}</td><td>${rupees(rescuePrice(pick(r.pickId)))}</td><td>${r.status === 'sold' ? '<b class="green">Rescued</b>' : 'Waiting'}</td></tr>`).join('')}</table>` : '<p class="policy">No late cancellations tonight.</p>'}`; }
  if (tab === 'menu') body = `<p class="policy">Changes show up in the student's Mess tab straight away.</p>${S.messMenu.map(m => { const x = messItem(m.id), on = S.stock[m.id] !== false; return `<div class="mrow ${on ? '' : 'off'}"><span class="vimg">${pic(`img/${m.id}.jpg`)}</span><span class="grow"><b>${esc(m.name)}</b><small>${esc(m.cat)}</small></span><label class="pr">₹<input type="number" min="1" step="0.25" value="${x.price}" data-price="${m.id}" aria-label="Price of ${esc(m.name)}"></label><button class="sw ${on ? 'on' : ''}" data-stock="${m.id}" role="switch" aria-checked="${on}" aria-label="${esc(m.name)} available"><i></i></button></div>`; }).join('')}`;
  if (tab === 'bill') { const B = S.mess.bill || {}, R = statementRows(), tot = R.reduce((a, r) => a + r.amt, 0);
    body = `<div class="card"><b class="card-h">${esc(B.month || '')} bills</b><p class="policy">Students who chose pay later. On ${esc(B.closes || 'month-end')}, Swiggy Mess OS sends each student this bill in their Swiggy app, and they pay Swiggy. Swiggy has already paid the restaurants, so the mess never pays upfront.</p>
      <table class="t"><tr><th>Student</th><th>Hostel</th><th>Amount</th></tr>${R.map(r => `<tr class="${r.you ? 'you' : ''}"><td>${esc(r.name)}</td><td>${esc(r.hostel)}</td><td>${rupees(r.amt)}</td></tr>`).join('')}<tr class="tot"><td>Total</td><td></td><td>${rupees(tot)}</td></tr></table>
      <button class="cta orange" data-bill-csv>Download this list</button></div>
      <div class="card note-card"><b>How the money moves</b><ol><li>Students add Mess tab orders to their mess bill.</li><li>Swiggy pays the restaurants straight away.</li><li>On the last day of the month, students pay their bill in the Swiggy app.</li><li>Swiggy pays the mess its share, once a month.</li></ol></div>`; }
  return `${top({ title: 'Swiggy Mess OS' })}<main class="screen"><section class="sec"><div class="staffhead">${icn('ic-mess-staff', 58)}<div><b>Annapoorna mess, dinner</b><small>${fmt12(clockNow().now)}. ${open() && clockNow().now >= parseClock(C.orderBy) ? 'Time to close orders' : PHASES[S.phase].label}.</small></div></div>
    <div class="kpis"><div class="kpi"><small>Picks tonight</small><b>${total}</b></div><div class="kpi">${icn('ic-mess-earns', 34, 'kicn')}<small>The mess earns</small><b>${rupees(total * messGainPerPick)}</b></div></div><p class="policy">${rupees(messGainPerPick)} for every dish: ${rupees(C.messMargin)} added to the price + ${rupees(C.counterFee)} counter fee − ${rupees(C.messHandling)} to hand it out. No cooking needed.</p></section>
    <div class="tabs">${T.map(([k, l]) => `<a class="tab ${k === tab ? 'on' : ''}" href="#/staff?tab=${k}">${l}</a>`).join('')}</div><section class="sec">${body}${demoBar()}</section>${foot()}</main>${nav('staff')}`;
}
// The monthly pay-later list Swiggy sends the mess (other students are examples)
const statementRows = () => { const t = billTotal(); return [...(S.mess.bill?.statement || []), ...(t > 0 ? [{ name: 'Muskaan', hostel: S.hostel, amt: t, you: true }] : [])]; };
function downloadStatement() {
  const R = statementRows(), csv = 'Student,Hostel,Amount (INR)\n' + R.map(r => `"${r.name.replace(/"/g, '""')}",${r.hostel},${r.amt}`).join('\n') + '\n';
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `swiggy-mess-bill-${(S.mess.bill?.month || 'month').toLowerCase().replace(/\s+/g, '-')}.csv`;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); toast('List downloaded.');
}
// Shows how one evening's solo orders turn into Swiggy MCP calls. Nothing is sent to Swiggy.
function bulkSheet() {
  const calls = [['food.get_addresses', 'IIM Lucknow, Prabandh Nagar'], ...tonight().flatMap(p => [
    ['food.search_restaurants', `"${p.restaurant}" → id ${p.restaurantId}`],
    ['food.update_food_cart', `${C.batchSize} × ${p.name}`],
    ['food.get_food_cart', `to pay ${rupees(p.bulkBill)}, ${rupees(p.bulkBill / C.batchSize | 0)} a portion`],
    ['food.place_food_order', 'ready to send', 1]])];
  const bg = sheetEl(`<h3>${tonight().length * C.batchSize} orders become ${tonight().length}</h3><p class="sheet-p">At ${C.orderBy}, the mess's screen sends one big order to each restaurant on Swiggy.</p><div class="calls big"></div><button class="cta" data-done disabled>Working…</button>`);
  const box = bg.querySelector('.calls'), btn = bg.querySelector('[data-done]'); let i = 0;
  const step = () => { if (!bg.isConnected) return; if (i < calls.length) { const [t, r, held] = calls[i++]; box.insertAdjacentHTML('beforeend', `<div><span class="${held ? 'held' : 'ok'}">${held ? '⏸' : '✓'}</span> ${t}<small>${esc(r)}</small></div>`); box.scrollTop = box.scrollHeight; setTimeout(step, 420); } else { btn.disabled = false; btn.textContent = 'See the batches'; } };
  step(); btn.onclick = () => { bg.remove(); setPhase(1); };
}

/* ============ sheets ============ */
function sheetEl(html) {
  document.querySelectorAll('.sheet-bg').forEach(x => x.remove());
  const bg = document.createElement('div'); bg.className = 'sheet-bg';
  bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><button class="x" aria-label="Close">×</button>${html}</div>`;
  bg.onclick = e => { if (e.target === bg || e.target.classList.contains('x')) bg.remove(); };
  document.body.appendChild(bg); return bg;
}
function confirmSheet(title, text, yes, onYes, no = 'Cancel') {
  const bg = sheetEl(`<h3>${esc(title)}</h3><p class="sheet-p">${esc(text)}</p><div class="two-b"><button class="cta ghost" data-no>${esc(no)}</button><button class="cta" data-yes>${esc(yes)}</button></div>`);
  bg.querySelector('[data-no]').onclick = () => bg.remove(); bg.querySelector('[data-yes]').onclick = () => { bg.remove(); onYes(); };
}
function sheet(kind) {
  if (kind === 'why') {
    const p = tonight()[0], each = Math.round(p.bulkBill / C.batchSize);
    sheetEl(`<h3>Why is it cheaper?</h3><div class="whyrow">${icn('ic-group-orders', 52)}<span><b>One order, not ${C.batchSize}</b><small>The delivery fee is paid once and split between ${C.batchSize} students.</small></span></div><div class="whyrow">${icn('ic-rider-to-mess', 52)}<span><b>Two riders, not ${C.batchSize}</b><small>They stop once, at the mess.</small></span></div>
      <div class="cmp"><div><b>On your own</b><div class="r"><span>${esc(p.name)}</span></div><div class="r t"><span>You pay</span><span>${rupees(p.aloneBill)}</span></div></div><div class="win"><b>With ${C.batchSize - 1} others</b><div class="r"><span>Your share of the bill</span><span>${rupees(each)}</span></div><div class="r"><span>For the mess</span><span>${rupees(C.messMargin)}</span></div><div class="r t"><span>You pay</span><span>${rupees(pickPrice(p))}</span></div></div></div><p class="policy">Real Swiggy prices from ${esc(p.restaurant)}, without coupons.</p>`);
  }
  if (kind === 'pay') {
    const g = S.cart.length ? groupOf(S.cart[0].kind) : 'mess', ok = g === 'mess', cur = payOf(g);
    const bg = sheetEl(`<h3>Pay using</h3><button class="popt ${cur === 'bill' ? 'on' : ''}" data-pay="bill" ${ok ? '' : 'disabled'}>${icn('ic-mess-bill', 40)}<span><b>Mess bill · pay later</b><small>${ok ? 'Pay nothing now. Pay one mess bill in the Swiggy app at the end of the month.' : 'Only for Mess tab orders'}</small></span></button><button class="popt ${cur === 'upi' ? 'on' : ''}" data-pay="upi">${ic(5, 36)}<span><b>UPI</b><small>GPay, PhonePe, Paytm</small></span></button>`);
    bg.querySelectorAll('[data-pay]').forEach(b => b.onclick = () => { if (b.disabled) return; S.pay = b.dataset.pay; save(); bg.remove(); render(); });
  }
  if (kind === 'hostel') {
    const bg = sheetEl(`<h3>Your hostel</h3><p class="sheet-p">Pick your hostel.</p><div class="hgrid">${HOSTELS.map(h => `<button class="${h === S.hostel ? 'on' : ''}" data-hostel="${h}">${h}</button>`).join('')}</div>`);
    bg.querySelectorAll('[data-hostel]').forEach(b => b.onclick = () => { S.hostel = b.dataset.hostel; save(); bg.remove(); render(); });
  }
  if (kind === 'mcp') {
    const rows = [['Dishes near campus', 'food.search_menu'], ['Partner restaurants', 'food.search_restaurants'], ['Campus address', 'food.get_addresses'], ['Bulk cart and bill', 'food.update_food_cart → get_food_cart'], ['Urgent snacks', 'instamart.search_products'], ['Bulk order at 6:30', 'food.place_food_order (pilot)'], ['Batch tracking', 'food.track_food_order (pilot)']];
    const bg = sheetEl(`<h3>${{ live: 'Live from Swiggy MCP', cached: 'Cached Swiggy MCP data' }[S.origin] || (S.origin === 'sample' ? 'Demo with sample data' : 'Demo with saved Swiggy data')}</h3><p class="sheet-p">${esc(originText())} Pick prices come from real Swiggy bills (21 Dec 2026). The demo clock, batch counts and the bulk order run are simulated. No order is ever placed.</p><table class="t"><tr><th>Feature</th><th>MCP tool</th></tr>${rows.map(r => `<tr><td>${r[0]}</td><td><span class="mcp">${r[1]}</span></td></tr>`).join('')}</table><label class="mcpl"><input type="checkbox" id="showmcp" ${S.showMcp ? 'checked' : ''}> Show MCP tags on screens</label>${S.mode === 'live' ? '<b>Recent calls</b><div class="calls" id="calls">Loading…</div>' : ''}`);
    bg.querySelector('#showmcp').onchange = e => { S.showMcp = e.target.checked; save(); bg.remove(); render(); };
    const calls = bg.querySelector('#calls');
    if (calls) fetch(api('/api/mcp-log')).then(r => r.json()).then(l => { calls.innerHTML = l.slice(-30).reverse().map(c => `<div><span class="${c.ok ? 'ok' : 'bad'}">${c.ok ? '✓' : '✗'}</span> ${esc(c.server)}.${esc(c.tool)} ${c.ms} ms</div>`).join('') || 'No calls yet.'; }).catch(() => calls.textContent = 'Could not load.');
  }
}

/* ============ router ============ */
const VIEWS = { mess, food, instamart, dineout, cart, orders, messbill, rescue, vote, staff, classsync };
function render() {
  const { parts: [p0, p1] } = route();
  const same = render._last === location.hash, y = scrollY, row = $app.querySelector('.hscroll')?.scrollLeft || 0;
  $app.innerHTML = p0 === 'order' ? order(p1) : (VIEWS[p0] || home)();
  if (same) { $app.firstElementChild.nextElementSibling?.classList.add('still'); const h = $app.querySelector('.hscroll'); if (h) h.scrollLeft = row; }
  window.scrollTo(0, same ? y : 0); render._last = location.hash;
  const on = (sel, fn) => $app.querySelectorAll(sel).forEach(b => b.onclick = e => { if (b.disabled) return; fn(b, e); });
  const o = p0 === 'order' ? S.orders.find(x => x.id === p1) : null;
  on('[data-add]', (b, e) => { e.preventDefault(); const [k, id] = b.dataset.add.split(':'); add(k, id); });
  on('[data-dec]', (b, e) => { e.preventDefault(); dec(b.dataset.dec); });
  if (p0 === 'classsync') ClassSync.wire($app, csEnv());
  on('[data-fy-hide]', () => { S.fyHidden = true; save(); render(); toast('Hidden. You can turn it back on from My classes & food.'); });
  on('[data-fy-show]', () => { S.fyHidden = false; save(); render(); });
  on('[data-fy-nudge]', () => { S.fyNudgeHidden = true; save(); render(); });
  on('[data-sheet]', b => sheet(b.dataset.sheet));
  on('[data-veg]', () => { S.vegOnly = !S.vegOnly; S.diet = S.vegOnly ? 'veg' : S.diet === 'veg' ? 'any' : S.diet; S.recKey = null; save(); render(); });
  on('[data-next]', () => setPhase(S.phase + 1));
  on('[data-reset]', resetDemo);
  on('[data-claim]', b => claimRescue(b.dataset.claim));
  on('[data-split]', b => { S.split = b.dataset.split === 'on' ? (S.split || [...S.mess.friends]) : null; save(); render(); });
  on('[data-friend]', b => { const f = b.dataset.friend; S.split = S.split.includes(f) ? S.split.filter(x => x !== f) : [...S.split, f]; save(); render(); });
  on('#place', b => { b.disabled = true; placeOrder(); });
  on('[data-see]', b => friendSheet(o, +b.dataset.see));
  on('[data-cover]', () => payShare(o, o.split.findIndex(s => !s.paid), true));
  on('[data-remind]', () => toast(`Reminder sent to ${o.split.filter(s => !s.paid).map(s => s.name).join(', ')}`));
  on('[data-cancel]', () => confirmSheet('Cancel this order?', `It's before ${C.orderBy}, so ${o.split ? 'everyone who paid gets' : 'you get'} a full refund${onBill(o) && !o.split ? ', off your mess bill' : ''}.`, 'Cancel order', () => { o.status = 'cancelled'; o.why = `Cancelled before ${C.orderBy}. ${o.split ? `Everyone who paid is refunded.${onBill(o) ? ' Your share is off your mess bill.' : ''}` : onBill(o) ? "It's taken off your mess bill." : 'The money goes back to your UPI.'}`; save(); render(); }, 'Keep it'));
  on('[data-shelve]', b => sendToShelf(o, o.lines.find(l => l.key === b.dataset.shelve)));
  on('[data-preview]', b => rescuePopup(S.shelf.find(r => r.id === b.dataset.preview), true));
  on('[data-collect]', () => collect(o));
  on('[data-stage]', () => { o.stage++; if (o.stage >= STAGES[o.group].length - 1) o.status = 'collected'; save(); render(); });
  on('[data-auto]', () => { S.autoplay = !S.autoplay; render(); });
  on('[data-vote]', b => { S.voted = b.dataset.vote; save(); render(); });
  on('[data-restvote]', b => { S.restVote = b.dataset.restvote; save(); render(); });
  on('[data-popin]', () => { S.popupIn = !S.popupIn; save(); render(); });
  on('[data-bulk]', bulkSheet);
  on('[data-bill-csv]', downloadStatement);
  on('[data-stock]', b => { const id = b.dataset.stock; S.stock[id] = S.stock[id] === false; if (S.stock[id] === false) S.cart = S.cart.filter(l => l.key !== 'mess:' + id); save(); render(); });
  $app.querySelectorAll('[data-price]').forEach(i => i.onchange = () => { const v = +i.value; if (!(v > 0)) { render(); return toast('Enter a price above ₹0'); } S.prices[i.dataset.price] = v; const l = S.cart.find(x => x.key === 'mess:' + i.dataset.price); if (l) l.price = v; save(); toast('Price updated'); });
  $app.querySelectorAll('[data-check]').forEach(i => i.onchange = () => { const [p, k] = i.dataset.check.split(':'); (S.checks[p] ||= {})[k] = i.checked; save(); });
  on('#otpbtn', () => { const v = document.getElementById('otp').value.trim(), m = S.orders.find(x => x.group === 'mess' && x.status === 'active' && x.otp === v && !x.lines.every(l => l.shelved)); m ? collect(m) : toast('No waiting order has that OTP'); });
  on('#sugbtn', () => { const v = document.getElementById('sugg').value.trim(); if (v.length < 3) return toast('Type a dish name'); S.suggested = [...S.suggested, v].slice(-5); save(); render(); });
  on('#addcampus', async b => { b.disabled = true; try { const j = await (await fetch(api('/api/campus-address'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userName: document.getElementById('cname').value.trim(), userPhone: document.getElementById('cphone').value.replace(/\D/g, '') }) })).json(); toast(j.message); if (j.ok) setTimeout(() => location.reload(), 900); else b.disabled = false; } catch (e) { toast('Could not reach the local server'); b.disabled = false; } });
  clearTimeout(render._auto);
  // Food and Instamart deliveries move along by themselves while you watch
  clearTimeout(render._stage);
  if (o && o.group !== 'mess' && o.status === 'active') render._stage = setTimeout(() => { if (location.hash !== '#/order/' + o.id) return; o.stage++; if (o.stage >= STAGES[o.group].length - 1) o.status = 'collected'; save(); render(); }, 4000);
  if (S.autoplay && o?.group === 'mess' && o.status === 'active') render._auto = setTimeout(() => S.phase < 3 ? setPhase(S.phase + 1) : (S.autoplay = false, collect(o)), 2800); else S.autoplay = false;
  maybePopup(p0);
}
boot();
