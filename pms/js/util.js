// Utility condivise: date, formattazione, id, dom helpers.

export const DAY = 86400000;

export function uid(prefix = 'id') {
  return prefix + '_' + Math.random().toString(36).slice(2, 9);
}

export function todayISO() {
  return toISO(new Date());
}

export function toISO(d) {
  const x = d instanceof Date ? d : new Date(d);
  const y = x.getFullYear();
  const m = String(x.getMonth() + 1).padStart(2, '0');
  const g = String(x.getDate()).padStart(2, '0');
  return `${y}-${m}-${g}`;
}

export function parseISO(s) {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDays(iso, n) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}

export function diffDays(a, b) {
  return Math.round((parseISO(b) - parseISO(a)) / DAY);
}

export function rangeDays(from, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(addDays(from, i));
  return out;
}

export function monthStart(iso) {
  const d = parseISO(iso);
  d.setDate(1);
  return toISO(d);
}

export function monthEnd(iso) {
  const d = parseISO(iso);
  d.setMonth(d.getMonth() + 1, 0);
  return toISO(d);
}

export function addMonths(iso, n) {
  const d = parseISO(iso);
  d.setMonth(d.getMonth() + n);
  return toISO(d);
}

export function overlaps(aIn, aOut, bIn, bOut) {
  // Soggiorni: check-out e check-in nello stesso giorno non collidono.
  return aIn < bOut && bIn < aOut;
}

const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const MESI_LUNGHI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const GIORNI = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];

export function fmtDate(iso) {
  if (!iso) return '—';
  const d = parseISO(iso);
  return `${d.getDate()} ${MESI[d.getMonth()]} ${d.getFullYear()}`;
}

export function fmtDateShort(iso) {
  const d = parseISO(iso);
  return `${d.getDate()}/${d.getMonth() + 1}`;
}

export function fmtMonth(iso) {
  const d = parseISO(iso);
  return `${MESI_LUNGHI[d.getMonth()]} ${d.getFullYear()}`;
}

export function dow(iso) {
  return GIORNI[parseISO(iso).getDay()];
}

export function isWeekend(iso) {
  const g = parseISO(iso).getDay();
  return g === 5 || g === 6;
}

export function fmtMoney(n, currency = 'EUR') {
  const v = Number(n || 0);
  return new Intl.NumberFormat('it-IT', { style: 'currency', currency, maximumFractionDigits: v % 1 === 0 ? 0 : 2 }).format(v);
}

export function fmtNum(n, dec = 0) {
  return new Intl.NumberFormat('it-IT', { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(Number(n || 0));
}

export function fmtPct(n, dec = 1) {
  return fmtNum(n, dec) + '%';
}

export function fmtDateTime(ts) {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getDate()} ${MESI[d.getMonth()]} ${hh}:${mm}`;
}

export function timeAgo(ts) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'adesso';
  if (s < 3600) return Math.round(s / 60) + ' min fa';
  if (s < 86400) return Math.round(s / 3600) + ' h fa';
  const g = Math.round(s / 86400);
  if (g < 30) return g + ' g fa';
  return fmtDate(toISO(new Date(ts)));
}

export function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function sum(arr, fn = (x) => x) {
  return arr.reduce((a, b) => a + (Number(fn(b)) || 0), 0);
}

export function groupBy(arr, fn) {
  const m = new Map();
  for (const x of arr) {
    const k = fn(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
}

export function sortBy(arr, fn, dir = 1) {
  return [...arr].sort((a, b) => {
    const x = fn(a), y = fn(b);
    return x > y ? dir : x < y ? -dir : 0;
  });
}

export function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

export function round2(n) {
  return Math.round(n * 100) / 100;
}

// PRNG deterministico: i dati demo devono essere stabili tra i reload.
export function mulberry(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick(rnd, arr) {
  return arr[Math.floor(rnd() * arr.length)];
}

export function initials(name) {
  return String(name || '?').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

export function slug(s) {
  return String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

export function download(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function toCSV(rows, headers) {
  const cols = headers || Object.keys(rows[0] || {});
  const q = (v) => {
    const s = String(v == null ? '' : v);
    return /[",;\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return [cols.join(';'), ...rows.map((r) => cols.map((c) => q(r[c])).join(';'))].join('\n');
}

export function debounce(fn, ms = 250) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
