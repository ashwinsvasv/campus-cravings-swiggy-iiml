// Timetable helpers shared by the browser (ClassSync review screen) and the server (after the vision API).
// Pure functions only: no DOM, no network.

export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_WORDS = { sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, weds: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6 };
export const MAX_CLASSES = 80;

export function normDay(v) {
  if (typeof v === 'number' && v >= 0 && v <= 6) return DAYS[v];
  const k = String(v || '').trim().toLowerCase().replace(/[^a-z]/g, '');
  return k in DAY_WORDS ? DAYS[DAY_WORDS[k]] : null;
}

// "9:00", "09:00", "9.00 am", "0900", "2:30 PM", "14:30" → minutes after midnight, or null
export function toMin(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v >= 0 && v < 1440 ? Math.round(v) : null;
  const s = String(v || '').trim().toLowerCase().replace(/\s+/g, '');
  const m = s.match(/^(\d{1,2})(?:[:.](\d{2}))?(am|pm|a|p)?$/) || s.match(/^(\d{2})(\d{2})$/);
  if (!m) return null;
  let h = +m[1]; const mi = +(m[2] || 0); const ap = m[3];
  if (mi > 59 || h > 23) return null;
  if (ap) { if (h < 1 || h > 12) return null; h = h % 12 + (ap[0] === 'p' ? 12 : 0); }
  return h * 60 + mi;
}
export const hhmm = min => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
export function fmt12(min) { const h = Math.floor(min / 60) % 24, m = min % 60; return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; }
// "6:30 PM" or "8 PM" → minutes
export function parseClock(t) { return toMin(String(t).replace(/\s/g, '')); }

const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

// Turns whatever the vision API (or the student's edits) produced into a clean schedule.
// Returns { classes, errors, warnings }. Rows with errors are kept so the student can fix them.
export function validateSchedule(input) {
  const rows = Array.isArray(input) ? input : Array.isArray(input?.classes) ? input.classes : [];
  const errors = [], warnings = [], classes = [];
  if (rows.length > MAX_CLASSES) warnings.push(`Only the first ${MAX_CLASSES} classes were kept.`);
  rows.slice(0, MAX_CLASSES).forEach((r, i) => {
    const row = { id: clean(r?.id, 20) || 'c' + (i + 1), day: normDay(r?.day), start: toMin(r?.start), end: toMin(r?.end), course: clean(r?.course ?? r?.title ?? r?.subject, 60), room: clean(r?.room ?? r?.venue, 30) };
    const n = `Row ${i + 1}`;
    if (!row.day) errors.push({ row: i, field: 'day', msg: `${n}: pick a day.` });
    if (row.start == null) errors.push({ row: i, field: 'start', msg: `${n}: the start time isn't a time.` });
    if (row.end == null) errors.push({ row: i, field: 'end', msg: `${n}: the end time isn't a time.` });
    if (row.start != null && row.end != null) {
      if (row.end <= row.start) errors.push({ row: i, field: 'end', msg: `${n}: the class ends before it starts.` });
      else if (row.end - row.start > 240) warnings.push(`${n}: ${row.end - row.start} minutes is unusually long. Check the times.`);
      else if (row.end - row.start < 15) warnings.push(`${n}: under 15 minutes. Check the times.`);
      if (row.start < 360 || row.end > 1380) warnings.push(`${n}: outside 6 AM–11 PM. Check AM/PM.`);
    }
    if (!row.course) warnings.push(`${n}: no course name.`);
    classes.push(row);
  });
  // Overlaps on the same day
  for (const d of DAYS) {
    const day = classes.filter(c => c.day === d && c.start != null && c.end != null && c.end > c.start).sort((a, b) => a.start - b.start);
    for (let i = 1; i < day.length; i++) if (day[i].start < day[i - 1].end) warnings.push(`${d}: "${day[i - 1].course || 'class'}" and "${day[i].course || 'class'}" overlap.`);
  }
  // Exact duplicates
  const seen = new Set();
  for (const c of classes) { const k = [c.day, c.start, c.end, c.course.toLowerCase()].join('|'); if (seen.has(k)) warnings.push(`${c.day} ${c.start != null ? fmt12(c.start) : ''}: "${c.course}" appears twice.`); seen.add(k); }
  return { classes, errors, warnings };
}

// Stored form: valid rows only, sorted
export function confirmedClasses(classes) {
  return classes.filter(c => c.day && c.start != null && c.end != null && c.end > c.start)
    .sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || a.start - b.start);
}

// Where the student is in their day: in a class now, the next class, and how long they are free
export function dayContext(classes, day, now) {
  const today = confirmedClasses(classes).filter(c => c.day === day);
  const inClass = today.find(c => c.start <= now && now < c.end) || null;
  const next = today.find(c => c.start > now) || null;
  const freeFrom = inClass ? inClass.end : now;
  const after = inClass ? today.find(c => c.start >= inClass.end) || null : next;
  return { today, inClass, next: inClass ? after : next, freeFrom, freeUntil: (inClass ? after : next)?.start ?? 24 * 60 };
}
// The class (if any) that overlaps a time range
export const clashWith = (today, from, to) => today.find(c => c.start < to && from < c.end) || null;
