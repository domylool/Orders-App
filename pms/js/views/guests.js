import { getState, byId, update, visibleUnitIds, can } from '../store.js';
import { card, table, badge, kpi, toast, drawer, modal, field, input, select, textarea, formData, statusBadge, avatar } from '../ui.js';
import { esc, fmtMoney, fmtDate, toISO, sum, download, toCSV } from '../util.js';
import { openBooking } from './bookings.js';
import { navigate } from '../router.js';

let q = '';

export function render(mount) {
  const s = getState();
  const units = visibleUnitIds();
  const stays = new Map();
  for (const b of s.bookings.filter((x) => x.status !== 'cancelled' && units.includes(x.unitId))) {
    const cur = stays.get(b.guestId) || { n: 0, spesa: 0, last: '' };
    cur.n++; cur.spesa += b.total;
    if (b.checkIn > cur.last) cur.last = b.checkIn;
    stays.set(b.guestId, cur);
  }
  let rows = s.guests.filter((g) => stays.has(g.id));
  if (q) rows = rows.filter((g) => (g.name + g.email + g.country).toLowerCase().includes(q.toLowerCase()));
  rows.sort((a, b) => (stays.get(b.id)?.spesa || 0) - (stays.get(a.id)?.spesa || 0));

  mount.innerHTML = `
  <div class="pageHead">
    <div><h1>Ospiti</h1><p class="muted">Anagrafica con storico soggiorni, documenti, preferenze e consensi marketing.</p></div>
    <div class="pageActions"><button class="btn ghost" id="exp">⭳ Export CSV</button></div>
  </div>

  <div class="kpiRow">
    ${kpi('Ospiti', rows.length)}
    ${kpi('Ricorrenti', [...stays.values()].filter((x) => x.n > 1).length)}
    ${kpi('Valore medio', fmtMoney(sum([...stays.values()], (x) => x.spesa) / (stays.size || 1)))}
    ${kpi('Consenso marketing', s.guests.filter((g) => g.marketingOptIn && stays.has(g.id)).length)}
  </div>

  <div class="toolbar"><input class="inp slim grow" id="q" placeholder="Cerca ospite" value="${esc(q)}"></div>

  ${card(`${rows.length} ospiti`, table([
    { label: 'Ospite', render: (g) => `<div class="cellUser">${avatar(g.name)}<span><b>${esc(g.name)}</b>${g.vip ? ' ' + badge('VIP', 'warn') : ''}<br><span class="muted small">${esc(g.email)}</span></span></div>` },
    { label: 'Paese', render: (g) => esc(g.country) },
    { label: 'Lingua', render: (g) => esc(g.language) },
    { label: 'Soggiorni', align: 'right', render: (g) => stays.get(g.id)?.n || 0 },
    { label: 'Speso', align: 'right', render: (g) => fmtMoney(stays.get(g.id)?.spesa || 0) },
    { label: 'Ultimo', render: (g) => fmtDate(stays.get(g.id)?.last) },
    { label: 'Marketing', render: (g) => g.marketingOptIn ? badge('Consenso', 'ok') : badge('No', 'neutral') },
    { label: '', render: (g) => `<button class="btn tiny ghost" data-g="${g.id}">Scheda</button>` },
  ], rows.slice(0, 60)))}
  `;

  mount.querySelector('#q').oninput = (e) => { q = e.target.value; render(mount); mount.querySelector('#q').focus(); };
  mount.querySelector('#exp').onclick = () => {
    download('ospiti.csv', toCSV(rows.map((g) => ({
      nome: g.name, email: g.email, telefono: g.phone, paese: g.country, lingua: g.language,
      soggiorni: stays.get(g.id)?.n || 0, speso: stays.get(g.id)?.spesa || 0, marketing: g.marketingOptIn,
    }))));
    toast('Export generato');
  };
  mount.querySelectorAll('[data-g]').forEach((el) => el.onclick = () => openGuest(el.dataset.g, () => render(mount)));
}

function openGuest(guestId, onDone) {
  const s = getState();
  const g = byId('guests', guestId);
  const bks = s.bookings.filter((b) => b.guestId === guestId).sort((a, b) => b.checkIn.localeCompare(a.checkIn));
  const revs = s.reviews.filter((r) => r.guestId === guestId);
  const cnvs = s.conversations.filter((c) => c.guestId === guestId);

  drawer({
    title: g.name,
    width: 600,
    body: `
      <div class="metaGrid">
        <div><span class="muted small">Email</span><br>${can('guests.pii') ? esc(g.email) : '•••'}</div>
        <div><span class="muted small">Telefono</span><br>${can('guests.pii') ? esc(g.phone) : '•••'}</div>
        <div><span class="muted small">Paese / lingua</span><br>${esc(g.country)} · ${esc(g.language)}</div>
        <div><span class="muted small">Documento</span><br>${can('guests.pii') ? esc(g.docType) + ' ' + esc(g.docNumber) : '•••'}</div>
        <div><span class="muted small">Data di nascita</span><br>${can('guests.pii') ? esc(g.birthDate) : '•••'}</div>
        <div><span class="muted small">Marketing</span><br>${g.marketingOptIn ? badge('Consenso', 'ok') : badge('No', 'neutral')}</div>
      </div>

      <h4>Storico soggiorni (${bks.length})</h4>
      ${table([
        { label: 'Codice', render: (b) => esc(b.code) },
        { label: 'Unità', render: (b) => esc(byId('units', b.unitId)?.name) },
        { label: 'Periodo', render: (b) => `${fmtDate(b.checkIn)} → ${fmtDate(b.checkOut)}` },
        { label: 'Totale', align: 'right', render: (b) => fmtMoney(b.total) },
        { label: 'Stato', render: (b) => statusBadge(b.status) },
        { label: '', render: (b) => `<button class="btn tiny ghost" data-b="${b.id}">Apri</button>` },
      ], bks)}

      ${revs.length ? `<h4>Recensioni lasciate</h4>${revs.map((r) => `<div class="revItem small"><b>${'★'.repeat(r.rating)}</b> <span class="muted small">${fmtDate(r.date)}</span><p>${esc(r.text)}</p></div>`).join('')}` : ''}

      <h4>Note</h4>
      <form id="gf">${field('Note interne', textarea('notes', g.notes || '', 3))}
        <div class="checkRow"><label class="check"><input type="checkbox" name="vip" ${g.vip ? 'checked' : ''}><span>Ospite VIP</span></label>
        <label class="check"><input type="checkbox" name="marketingOptIn" ${g.marketingOptIn ? 'checked' : ''}><span>Consenso marketing</span></label></div>
        <button class="btn primary" type="submit">Salva</button></form>

      ${cnvs.length ? `<div class="btnRow"><button class="btn ghost" id="toChat">Apri conversazione</button></div>` : ''}
    `,
    onMount: (root, close) => {
      root.querySelectorAll('[data-b]').forEach((el) => el.onclick = () => { close(); openBooking(el.dataset.b, onDone); });
      root.querySelector('#gf').onsubmit = (e) => {
        e.preventDefault();
        const d = formData(e.target);
        update((st) => { Object.assign(st.guests.find((x) => x.id === guestId), { notes: d.notes, vip: d.vip, marketingOptIn: d.marketingOptIn }); }, 'guest');
        toast('Scheda ospite aggiornata');
        close(); onDone();
      };
      root.querySelector('#toChat')?.addEventListener('click', () => { close(); navigate('/inbox', { c: cnvs[0].id }); });
    },
  });
}
