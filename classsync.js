// ClassSync: the student's class timetable, from a screenshot (read on the server) or the sample.
// The confirmed timetable is kept only on this device (localStorage). Screenshots are never stored.
import { DAYS, validateSchedule, confirmedClasses, toMin, hhmm, fmt12 } from './lib/schedule.js';

const KEY = 'swiggy_mess_classsync_v1';
const MAX_UPLOAD = 15 * 1024 * 1024;   // before resizing in the browser
const CS = { step: null, draft: [], errors: [], warnings: [], notes: '', from: null };

export function load() { try { const j = JSON.parse(localStorage.getItem(KEY) || 'null'); return j && Array.isArray(j.classes) ? j : null; } catch { return null; } }
function store(classes, from) { try { localStorage.setItem(KEY, JSON.stringify({ classes, from, confirmedAt: new Date().toISOString() })); } catch {} }
export function clear() { try { localStorage.removeItem(KEY); } catch {} }

const toRows = classes => classes.map((c, i) => ({ id: c.id || 'c' + (i + 1), day: c.day || '', start: c.start != null ? hhmm(c.start) : '', end: c.end != null ? hhmm(c.end) : '', course: c.course || '', room: c.room || '' }));
function revalidate() { const v = validateSchedule(CS.draft); CS.errors = v.errors; CS.warnings = v.warnings; }
function startReview(classes, from, notes = '') { CS.draft = toRows(classes); CS.from = from; CS.notes = notes; CS.step = 'review'; revalidate(); }

// Resize in the browser before upload: smaller, faster, and strips photo metadata
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('decode')); i.src = url; });
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.85));
  } finally { URL.revokeObjectURL(url); }
}

const dayOpts = sel => `<option value="">Day</option>${DAYS.slice(1).concat('Sun').map(d => `<option ${d === sel ? 'selected' : ''}>${d}</option>`).join('')}`;
function week(classes, esc) {
  const by = DAYS.slice(1).concat('Sun').map(d => [d, classes.filter(c => c.day === d)]).filter(([, l]) => l.length);
  return by.map(([d, l]) => `<div class="tt-day"><b>${d}</b><div>${l.map(c => `<span><i>${fmt12(c.start).replace(' ', '\u00a0')}–${fmt12(c.end).replace(' ', '\u00a0')}</i>${esc(c.course || 'Class')}${c.room ? ` <small>${esc(c.room)}</small>` : ''}</span>`).join('')}</div></div>`).join('');
}

// env: { top, foot, nav, esc, asset, api, toast, render, confirm, aiEnabled, prefs: {diet, budget}, setPref, changed }
export function view(env) {
  const { esc } = env, saved = load();
  if (!CS.step) CS.step = saved ? 'saved' : 'start';
  let body = '';
  if (CS.step === 'start') body = `<p class="lead">Add your class timetable. Then we can show you food that fits between your classes.</p>
    <div class="card cs-opts">
      ${env.aiEnabled ? `<label class="cta orange cs-up">Upload a photo of your timetable<input type="file" accept="image/png,image/jpeg,image/webp" id="cs-file" hidden></label>` : `<button class="cta orange" data-cs="noai">Upload a photo of your timetable</button>`}
      <button class="cta ghost" data-cs="sample">See an example</button>
      <button class="link" data-cs="manual">Type my classes instead</button></div>
    <p class="policy">We read the photo once and then delete it. Only your list of classes is saved, and only on this phone. You can delete it any time.</p>`;
  if (CS.step === 'reading') body = `<div class="card cs-reading"><span class="spin"></span><b>Reading your timetable…</b><small>This takes a few seconds.</small></div>`;
  if (CS.step === 'review') {
    const errRows = new Set(CS.errors.map(e => e.row));
    body = `<p class="lead">${CS.from === 'manual' ? 'Add your classes.' : 'Here are the classes we found.'} Fix anything that's wrong, then tap Confirm.</p>
      ${CS.notes ? `<div class="hint nomar">${esc(CS.notes)}</div>` : ''}
      ${CS.errors.length ? `<div class="banner warn cs-msgs"><span><b>Fix ${CS.errors.length === 1 ? 'this' : 'these'} first</b>${CS.errors.slice(0, 5).map(e => `<br>${esc(e.msg)}`).join('')}</span></div>` : ''}
      ${CS.warnings.length ? `<div class="banner info cs-msgs"><span><b>Please check</b>${CS.warnings.slice(0, 4).map(w => `<br>${esc(w)}`).join('')}</span></div>` : ''}
      <div class="card tt-edit">${CS.draft.map((r, i) => `<div class="tt-row ${errRows.has(i) ? 'bad' : ''}" data-row="${i}">
        <select data-f="day" aria-label="Day">${dayOpts(r.day)}</select><input type="time" data-f="start" value="${esc(r.start)}" aria-label="Start"><input type="time" data-f="end" value="${esc(r.end)}" aria-label="End">
        <input data-f="course" value="${esc(r.course)}" maxlength="60" placeholder="Course" aria-label="Course"><input data-f="room" value="${esc(r.room)}" maxlength="30" placeholder="Room" aria-label="Room"><button class="x-row" data-del="${i}" aria-label="Remove class">×</button></div>`).join('') || '<p class="policy">No classes yet.</p>'}
        <button class="ghostchip" data-cs="addrow">+ Add a class</button></div>
      <div class="two-b"><button class="cta ghost" data-cs="restart">Start again</button><button class="cta" data-cs="confirm" ${CS.errors.length || !CS.draft.length ? 'disabled' : ''}>Confirm timetable</button></div>`;
  }
  if (CS.step === 'saved' && saved) body = `<div class="card"><div class="h-row"><b class="card-h">Your week</b><small class="mute">${saved.classes.length} classes</small></div>${week(saved.classes, esc)}
      <div class="two-b"><button class="cta ghost" data-cs="edit">Edit</button><button class="cta ghost" data-cs="delete">Delete timetable</button></div></div>
      <p class="policy">Saved only on this phone. The home screen now shows food that fits around your classes.</p>`;
  const p = env.prefs, seg = (k, opts) => `<div class="seg cs-seg">${opts.map(([v, l]) => `<button class="${String(p[k] ?? '') === String(v) ? 'on' : ''}" data-pref="${k}" data-val="${v}">${l}</button>`).join('')}</div>`;
  const prefs = `<div class="card"><b class="card-h">What do you eat?</b>${seg('diet', [['any', 'Anything'], ['egg', 'Veg + egg'], ['veg', 'Veg only']])}
    <small class="mute">Most you want to spend on a meal</small>${seg('budget', [['', 'Any amount'], [200, '₹200'], [300, '₹300'], [400, '₹400']])}</div>`;
  return `${env.top({ title: 'My classes & food', back: '#/' })}<main class="screen cs"><section class="sec">${body}</section>${CS.step === 'reading' ? '' : `<section class="sec">${prefs}</section>`}${env.foot()}</main>${env.nav('')}`;
}

export function wire(root, env) {
  const rerender = () => env.render();
  const on = (sel, fn) => root.querySelectorAll(sel).forEach(b => b.addEventListener('click', e => { if (b.disabled) return; e.preventDefault(); fn(b); }));
  on('[data-cs]', async b => {
    const a = b.dataset.cs;
    if (a === 'sample') { try { const j = await (await fetch(env.asset('data/sample-timetable.json'), { cache: 'no-store' })).json(); startReview(validateSchedule(j.classes).classes, 'sample'); } catch { env.toast('Could not load the sample'); } }
    if (a === 'noai') return env.toast("Photo reading isn't switched on yet. Tap \"See an example\" or type your classes.", 3600);
    if (a === 'manual') startReview([{ day: '', start: null, end: null, course: '', room: '' }], 'manual');
    if (a === 'addrow') { const last = CS.draft[CS.draft.length - 1]; CS.draft.push({ id: 'n' + Date.now(), day: last?.day || '', start: '', end: '', course: '', room: '' }); revalidate(); }
    if (a === 'restart') { CS.step = 'start'; CS.draft = []; }
    if (a === 'confirm') { revalidate(); if (CS.errors.length) return rerender(); store(confirmedClasses(validateSchedule(CS.draft).classes), CS.from); CS.step = 'saved'; env.toast('Timetable saved on this phone'); env.changed(); }
    if (a === 'edit') { const s = load(); startReview(s?.classes || [], s?.from || 'manual'); }
    if (a === 'delete') return env.confirm('Delete your timetable?', 'It is removed from this phone. Suggestions go back to price and timing only.', 'Delete', () => { clear(); CS.step = 'start'; env.changed(); rerender(); env.toast('Timetable deleted'); });
    rerender();
  });
  on('[data-del]', b => { CS.draft.splice(+b.dataset.del, 1); revalidate(); rerender(); });
  root.querySelectorAll('.tt-row [data-f]').forEach(inp => inp.addEventListener('change', () => {
    const r = CS.draft[+inp.closest('.tt-row').dataset.row]; r[inp.dataset.f] = inp.value; revalidate(); rerender();
  }));
  on('[data-pref]', b => { env.setPref(b.dataset.pref, b.dataset.val); rerender(); });
  const file = root.querySelector('#cs-file');
  if (file) file.addEventListener('change', async () => {
    const f = file.files?.[0]; file.value = '';
    if (!f) return;
    if (!/^image\//.test(f.type) || f.size > MAX_UPLOAD) return env.toast('Choose a PNG or JPEG screenshot under 15 MB');
    CS.step = 'reading'; rerender();
    try {
      const blob = await shrink(f);
      const r = await fetch(env.api('/api/timetable/extract'), { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: blob, credentials: 'same-origin' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `The server said HTTP ${r.status}`);
      if (!j.classes?.length) { CS.step = 'start'; env.toast(j.notes === 'not a timetable' ? "That doesn't look like a timetable" : 'No classes found. Try a clearer screenshot.', 3400); return rerender(); }
      startReview(j.classes.map(c => ({ ...c, start: c.start, end: c.end })), 'screenshot', j.notes);
    } catch (e) { CS.step = 'start'; env.toast(e.message === 'decode' ? "Couldn't open that image. Take a screenshot (PNG or JPEG) and try again." : e.message, 4200); }
    rerender();
  });
}
// For the guided story: "reading" the example timetable, then confirming it
export async function storyRead(env) {
  CS.step = 'reading'; env.render();
  const j = await (await fetch(env.asset('data/sample-timetable.json'), { cache: 'no-store' })).json();
  await new Promise(r => setTimeout(r, 1600));
  startReview(validateSchedule(j.classes).classes, 'screenshot'); env.render();
}
export async function storyConfirm(env, extra) {
  if (CS.step !== 'review' || !CS.draft.length) { const j = await (await fetch(env.asset('data/sample-timetable.json'), { cache: 'no-store' })).json(); startReview(validateSchedule(j.classes).classes, 'screenshot'); }
  if (extra && !CS.draft.some(r => r.course === extra.course)) CS.draft.push(toRows([extra])[0]);
  store(confirmedClasses(validateSchedule(CS.draft).classes), 'screenshot'); CS.step = 'saved'; env.changed(); env.render();
}
export function storyReset() { clear(); CS.step = null; CS.draft = []; }
export const summaryFor = cls => cls?.length ? `${cls.length} classes a week` : '';
export { toMin };
