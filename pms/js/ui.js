// Componenti UI riutilizzabili: toast, modal, drawer, tabelle, KPI, form.
import { esc } from './util.js';

// ---------- toast ----------
export function toast(msg, type = 'ok', ms = 2600) {
  let host = document.getElementById('toasts');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toasts';
    document.body.appendChild(host);
  }
  const el = document.createElement('div');
  el.className = 'toast toast-' + type;
  el.innerHTML = `<span>${esc(msg)}</span>`;
  host.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, ms);
}

// ---------- modal ----------
let modalCloser = null;

export function modal({ title, body, actions = [], size = 'md', onMount }) {
  closeModal();
  const back = document.createElement('div');
  back.className = 'modalBack';
  back.innerHTML = `
    <div class="modal modal-${size}" role="dialog" aria-modal="true">
      <div class="modalHead">
        <h3>${esc(title)}</h3>
        <button class="iconBtn" data-close aria-label="Chiudi">✕</button>
      </div>
      <div class="modalBody">${body}</div>
      <div class="modalFoot"></div>
    </div>`;
  const foot = back.querySelector('.modalFoot');
  actions.forEach((a) => {
    const b = document.createElement('button');
    b.className = 'btn ' + (a.kind || 'ghost');
    b.textContent = a.label;
    b.onclick = () => {
      const res = a.onClick ? a.onClick(back.querySelector('.modalBody')) : true;
      if (res !== false) closeModal();
    };
    foot.appendChild(b);
  });
  if (!actions.length) foot.remove();
  back.addEventListener('click', (e) => {
    if (e.target === back || e.target.closest('[data-close]')) closeModal();
  });
  document.body.appendChild(back);
  document.body.classList.add('noscroll');
  modalCloser = () => { back.remove(); document.body.classList.remove('noscroll'); modalCloser = null; };
  if (onMount) onMount(back.querySelector('.modalBody'), closeModal);
  return back.querySelector('.modalBody');
}

export function closeModal() {
  if (modalCloser) modalCloser();
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (modalCloser) closeModal();
  else closeDrawer();
});

export function confirmDialog(title, message, onYes, yesLabel = 'Conferma') {
  modal({
    title,
    body: `<p class="muted">${esc(message)}</p>`,
    actions: [
      { label: 'Annulla', kind: 'ghost' },
      { label: yesLabel, kind: 'primary', onClick: () => { onYes(); } },
    ],
  });
}

// ---------- drawer laterale ----------
let drawerCloser = null;

export function drawer({ title, body, onMount, width = 520 }) {
  closeDrawer();
  const back = document.createElement('div');
  back.className = 'drawerBack';
  back.innerHTML = `
    <aside class="drawer" style="max-width:${width}px">
      <div class="drawerHead">
        <h3>${esc(title)}</h3>
        <button class="iconBtn" data-close aria-label="Chiudi">✕</button>
      </div>
      <div class="drawerBody">${body}</div>
    </aside>`;
  back.addEventListener('click', (e) => {
    if (e.target === back || e.target.closest('[data-close]')) closeDrawer();
  });
  document.body.appendChild(back);
  document.body.classList.add('noscroll');
  drawerCloser = () => { back.remove(); document.body.classList.remove('noscroll'); drawerCloser = null; };
  if (onMount) onMount(back.querySelector('.drawerBody'), closeDrawer);
  return back.querySelector('.drawerBody');
}

export function closeDrawer() { if (drawerCloser) drawerCloser(); }

// ---------- markup helpers ----------
export function kpi(label, value, sub = '', trend = null) {
  const t = trend == null ? '' :
    `<span class="trend ${trend >= 0 ? 'up' : 'down'}">${trend >= 0 ? '▲' : '▼'} ${Math.abs(trend).toFixed(1)}%</span>`;
  return `<div class="kpi">
    <div class="kpiLabel">${esc(label)}</div>
    <div class="kpiValue">${value} ${t}</div>
    ${sub ? `<div class="kpiSub">${sub}</div>` : ''}
  </div>`;
}

export function badge(text, kind = 'neutral') {
  return `<span class="badge b-${kind}">${esc(text)}</span>`;
}

export function chip(text, color) {
  return `<span class="chip" ${color ? `style="--c:${color}"` : ''}>${esc(text)}</span>`;
}

export function card(title, inner, actions = '') {
  return `<section class="card">
    <header class="cardHead"><h2>${esc(title)}</h2><div class="cardActions">${actions}</div></header>
    <div class="cardBody">${inner}</div>
  </section>`;
}

export function table(cols, rows, opts = {}) {
  const head = cols.map((c) => `<th${c.align ? ` style="text-align:${c.align}"` : ''}>${esc(c.label)}</th>`).join('');
  const body = rows.map((r, i) => {
    const tds = cols.map((c) => {
      const v = c.render ? c.render(r, i) : esc(r[c.key] ?? '');
      return `<td${c.align ? ` style="text-align:${c.align}"` : ''}>${v}</td>`;
    }).join('');
    return `<tr${opts.rowAttrs ? ' ' + opts.rowAttrs(r) : ''}>${tds}</tr>`;
  }).join('');
  return `<div class="tableWrap"><table class="tbl">
    <thead><tr>${head}</tr></thead>
    <tbody>${body || `<tr><td colspan="${cols.length}" class="empty">${esc(opts.empty || 'Nessun dato')}</td></tr>`}</tbody>
  </table></div>`;
}

export function progress(pct, color) {
  const p = Math.max(0, Math.min(100, pct));
  return `<div class="bar"><span style="width:${p}%${color ? `;background:${color}` : ''}"></span></div>`;
}

export function emptyState(icon, title, text, action = '') {
  return `<div class="emptyState"><div class="esIcon">${icon}</div><h3>${esc(title)}</h3><p>${esc(text)}</p>${action}</div>`;
}

export function statusBadge(status) {
  const map = {
    confirmed: ['Confermata', 'ok'], in_stay: ['In soggiorno', 'info'], checked_out: ['Completata', 'neutral'],
    cancelled: ['Cancellata', 'danger'], pending: ['In attesa', 'warn'], paid: ['Pagata', 'ok'],
    partial: ['Parziale', 'warn'], live: ['Live', 'ok'], draft: ['Bozza', 'warn'], error: ['Errore', 'danger'],
    open: ['Aperta', 'info'], done: ['Fatto', 'ok'], todo: ['Da fare', 'warn'], in_progress: ['In corso', 'info'],
    published: ['Pubblicata', 'ok'], held: ['In hold', 'info'], released: ['Rilasciata', 'neutral'],
    scheduled: ['Programmata', 'neutral'], signed: ['Firmato', 'ok'], sent: ['Inviato', 'warn'],
  };
  const [label, kind] = map[status] || [status, 'neutral'];
  return badge(label, kind);
}

// ---------- form ----------
export function field(label, inner, hint = '') {
  return `<label class="field"><span class="fieldLabel">${esc(label)}</span>${inner}${hint ? `<span class="hint">${esc(hint)}</span>` : ''}</label>`;
}

export function input(name, value = '', type = 'text', attrs = '') {
  return `<input class="inp" name="${esc(name)}" type="${type}" value="${esc(value)}" ${attrs}>`;
}

export function textarea(name, value = '', rows = 4) {
  return `<textarea class="inp" name="${esc(name)}" rows="${rows}">${esc(value)}</textarea>`;
}

export function select(name, options, value, attrs = '') {
  const opts = options.map((o) => {
    const v = typeof o === 'string' ? o : o.value;
    const l = typeof o === 'string' ? o : o.label;
    return `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(l)}</option>`;
  }).join('');
  return `<select class="inp" name="${esc(name)}" ${attrs}>${opts}</select>`;
}

export function checkbox(name, checked, label) {
  return `<label class="check"><input type="checkbox" name="${esc(name)}" ${checked ? 'checked' : ''}><span>${esc(label)}</span></label>`;
}

export function formData(root) {
  const out = {};
  root.querySelectorAll('input,select,textarea').forEach((el) => {
    if (!el.name) return;
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else if (el.type === 'number') out[el.name] = el.value === '' ? null : Number(el.value);
    else out[el.name] = el.value;
  });
  return out;
}

export function toolbar(inner) {
  return `<div class="toolbar">${inner}</div>`;
}

export function segmented(name, options, active) {
  return `<div class="segmented" data-seg="${esc(name)}">` + options.map((o) =>
    `<button class="segBtn ${o.value === active ? 'active' : ''}" data-value="${esc(o.value)}">${esc(o.label)}</button>`
  ).join('') + '</div>';
}

export function avatar(name, color) {
  const ini = String(name || '?').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return `<span class="avatar" ${color ? `style="background:${color}"` : ''}>${esc(ini)}</span>`;
}

export function sparkline(values, w = 120, h = 32, color = '#5b8cff') {
  if (!values.length) return '';
  const max = Math.max(...values, 1), min = Math.min(...values, 0);
  const span = max - min || 1;
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1 || 1)) * w;
    const y = h - ((v - min) / span) * (h - 4) - 2;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="none">
    <polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
  </svg>`;
}

export function donut(segments, size = 120) {
  const total = segments.reduce((a, b) => a + b.value, 0) || 1;
  let acc = 0;
  const r = size / 2 - 10, cx = size / 2, cy = size / 2, C = 2 * Math.PI * r;
  const circles = segments.map((s) => {
    const frac = s.value / total;
    const dash = `${(frac * C).toFixed(2)} ${(C - frac * C).toFixed(2)}`;
    const off = -acc * C;
    acc += frac;
    return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${s.color}" stroke-width="14"
      stroke-dasharray="${dash}" stroke-dashoffset="${off.toFixed(2)}" transform="rotate(-90 ${cx} ${cy})"/>`;
  }).join('');
  return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" class="donut">${circles}</svg>`;
}

export function barChart(items, opts = {}) {
  const max = Math.max(...items.map((i) => i.value), 1);
  return `<div class="barChart">` + items.map((i) => `
    <div class="barRow">
      <div class="barLabel">${esc(i.label)}</div>
      <div class="barTrack"><span style="width:${(i.value / max * 100).toFixed(1)}%;background:${i.color || 'var(--primary)'}"></span></div>
      <div class="barVal">${i.display != null ? i.display : i.value}</div>
    </div>`).join('') + `</div>${opts.footer ? `<div class="muted small">${opts.footer}</div>` : ''}`;
}
