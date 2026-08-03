import { getState, byId, update, visibleUnitIds, can, log } from '../store.js';
import { checkAvailability, blockAcrossChannels, enqueue } from '../engine/sync.js';
import { suggestPrice, setOverride, applySuggestions } from '../engine/pricing.js';
import { card, toast, modal, drawer, badge, field, input, select, formData, statusBadge, confirmDialog } from '../ui.js';
import { esc, toISO, addDays, diffDays, fmtDate, fmtDateShort, dow, isWeekend, fmtMoney, monthStart, parseISO } from '../util.js';
import { openBooking } from './bookings.js';

const CELL = 46;
let state = { from: toISO(new Date()), days: 35, propertyFilter: '', showPrices: true };

export function render(mount) {
  const s = getState();
  const units = visibleUnitIds();
  const props = s.properties.filter((p) => s.units.some((u) => u.propertyId === p.id && units.includes(u.id)));
  const shown = s.units.filter((u) => units.includes(u.id) && (!state.propertyFilter || u.propertyId === state.propertyFilter));
  const dates = [];
  for (let i = 0; i < state.days; i++) dates.push(addDays(state.from, i));

  mount.innerHTML = `
  <div class="pageHead">
    <div><h1>Multi-calendario</h1><p class="muted">Tutte le unità insieme, con blocco automatico anti-overbooking su tutti i canali.</p></div>
    <div class="pageActions">
      <button class="btn ghost" id="prev">←</button>
      <button class="btn ghost" id="today">Oggi</button>
      <button class="btn ghost" id="next">→</button>
      ${can('calendar.edit') ? '<button class="btn ghost" id="applyPrices">💶 Applica prezzi consigliati</button>' : ''}
      ${can('bookings.edit') ? '<button class="btn primary" id="newBooking">+ Prenotazione</button>' : ''}
    </div>
  </div>

  <div class="toolbar">
    <select class="inp slim" id="propFilter">
      <option value="">Tutte le strutture (${props.length})</option>
      ${props.map((p) => `<option value="${p.id}" ${state.propertyFilter === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
    </select>
    <select class="inp slim" id="daysSel">
      ${[14, 21, 35, 60, 90].map((d) => `<option value="${d}" ${state.days === d ? 'selected' : ''}>${d} giorni</option>`).join('')}
    </select>
    <label class="check"><input type="checkbox" id="showPrices" ${state.showPrices ? 'checked' : ''}><span>Mostra prezzi</span></label>
    <span class="grow"></span>
    <span class="muted small">${fmtDate(state.from)} → ${fmtDate(addDays(state.from, state.days - 1))}</span>
  </div>

  <div class="calWrap">
    <div class="calSide">
      <div class="calSideHead">Unità</div>
      ${shown.map((u) => `<div class="calSideRow" title="${esc(byId('properties', u.propertyId).name)}">
        <b>${esc(u.name)}</b><span class="muted small">${esc(byId('properties', u.propertyId).name)}</span>
      </div>`).join('')}
    </div>
    <div class="calScroll" id="calScroll">
      <div class="calInner" style="width:${dates.length * CELL}px">
        <div class="calHead">
          ${dates.map((d) => `<div class="calHeadCell ${isWeekend(d) ? 'we' : ''} ${d === toISO(new Date()) ? 'today' : ''}">
            <span class="dw">${dow(d)}</span><span class="dn">${parseISO(d).getDate()}</span>
            ${parseISO(d).getDate() === 1 || d === dates[0] ? `<span class="mo">${d.slice(5, 7)}</span>` : ''}
          </div>`).join('')}
        </div>
        ${shown.map((u) => renderRow(u, dates)).join('')}
      </div>
    </div>
  </div>

  <div class="calLegend">
    ${s.channels.filter((c) => c.connected).map((c) => `<span class="legendRow small"><span class="dot" style="background:${c.color}"></span>${esc(c.name)}</span>`).join('')}
    <span class="legendRow small"><span class="dot blocked"></span>Bloccato / manutenzione</span>
  </div>
  `;

  const scroll = mount.querySelector('#calScroll');
  mount.querySelector('#prev').onclick = () => { state.from = addDays(state.from, -state.days); render(mount); };
  mount.querySelector('#next').onclick = () => { state.from = addDays(state.from, state.days); render(mount); };
  mount.querySelector('#today').onclick = () => { state.from = toISO(new Date()); render(mount); };
  mount.querySelector('#propFilter').onchange = (e) => { state.propertyFilter = e.target.value; render(mount); };
  mount.querySelector('#daysSel').onchange = (e) => { state.days = Number(e.target.value); render(mount); };
  mount.querySelector('#showPrices').onchange = (e) => { state.showPrices = e.target.checked; render(mount); };
  mount.querySelector('#newBooking')?.addEventListener('click', () => newBookingDialog(mount));
  mount.querySelector('#applyPrices')?.addEventListener('click', () => {
    const n = applySuggestions(shown.map((u) => u.id), state.from, state.days);
    update(() => {}, 'prices');
    for (const u of shown) enqueue('rates', u.id);
    toast(`${n} tariffe aggiornate e inviate ai canali`);
    render(mount);
  });

  mount.querySelectorAll('.calBar').forEach((el) => {
    el.addEventListener('click', () => openBooking(el.dataset.booking, () => render(mount)));
  });
  mount.querySelectorAll('.calBlock').forEach((el) => {
    el.addEventListener('click', () => {
      const blk = getState().blocks.find((b) => b.id === el.dataset.block);
      confirmDialog('Rimuovere il blocco?', `${blk.reason} · ${fmtDate(blk.from)} → ${fmtDate(blk.to)}`, () => {
        update((st) => { st.blocks = st.blocks.filter((b) => b.id !== blk.id); }, 'block-del');
        blockAcrossChannels(blk.unitId, 'blocco rimosso');
        toast('Blocco rimosso, disponibilità propagata ai canali');
        render(mount);
      }, 'Rimuovi');
    });
  });
  mount.querySelectorAll('.calCell').forEach((el) => {
    el.addEventListener('click', () => cellMenu(el.dataset.unit, el.dataset.date, mount));
  });
}

function renderRow(u, dates) {
  const s = getState();
  const today = toISO(new Date());
  const cells = dates.map((d) => {
    const sug = state.showPrices ? suggestPrice(u.id, d) : null;
    const isOverride = sug && sug.override != null;
    return `<div class="calCell ${isWeekend(d) ? 'we' : ''} ${d === today ? 'today' : ''}" data-unit="${u.id}" data-date="${d}">
      ${sug ? `<span class="cellPrice ${isOverride ? 'ovr' : ''}">${Math.round(sug.price)}</span>` : ''}
    </div>`;
  }).join('');

  const first = dates[0], last = addDays(dates[dates.length - 1], 1);
  const bars = s.bookings.filter((b) => b.unitId === u.id && b.status !== 'cancelled' && b.checkIn < last && b.checkOut > first)
    .map((b) => {
      const startIdx = Math.max(0, diffDays(first, b.checkIn));
      const endIdx = Math.min(dates.length, diffDays(first, b.checkOut));
      const ch = byId('channels', b.channelId) || { color: '#2be4a7', name: 'Diretto' };
      const g = byId('guests', b.guestId);
      const w = (endIdx - startIdx) * CELL - 8;
      return `<div class="calBar" data-booking="${b.id}" title="${esc(b.code)} · ${esc(g?.name)} · ${b.checkIn} → ${b.checkOut}"
        style="left:${startIdx * CELL + 4}px;width:${Math.max(w, 26)}px;background:${ch.color}">
        <span>${esc((g?.name || '').split(' ')[0])} · ${b.nights}n</span>
      </div>`;
    }).join('');

  const blocks = s.blocks.filter((b) => b.unitId === u.id && b.from < last && b.to > first).map((b) => {
    const startIdx = Math.max(0, diffDays(first, b.from));
    const endIdx = Math.min(dates.length, diffDays(first, b.to));
    return `<div class="calBlock" data-block="${b.id}" title="${esc(b.reason)}"
      style="left:${startIdx * CELL + 4}px;width:${Math.max((endIdx - startIdx) * CELL - 8, 26)}px"><span>${esc(b.reason)}</span></div>`;
  }).join('');

  return `<div class="calRow" style="grid-template-columns:repeat(${dates.length}, ${CELL}px)">${cells}${bars}${blocks}</div>`;
}

function cellMenu(unitId, date, mount) {
  const u = byId('units', unitId);
  const sug = suggestPrice(unitId, date);
  modal({
    title: `${u.name} · ${fmtDate(date)}`,
    body: `
      <div class="priceBox">
        <div><span class="muted small">Prezzo applicato</span><div class="big">${fmtMoney(sug.price)}</div></div>
        <div><span class="muted small">Consigliato dal motore ${esc(sug.engine)}</span><div class="big">${fmtMoney(sug.suggested)}</div></div>
        <div><span class="muted small">Base</span><div class="big muted">${fmtMoney(sug.base)}</div></div>
      </div>
      <div class="factors">
        ${sug.factors.length ? sug.factors.map((f) => `<div class="factorRow"><span>${esc(f.name)}</span><b class="${f.pct >= 0 ? 'pos' : 'neg'}">${f.pct >= 0 ? '+' : ''}${f.pct}%</b></div>`).join('') : '<span class="muted">Nessuna regola applicata</span>'}
        <div class="factorRow"><span>Occupazione finestra 30gg</span><b>${sug.occupancyPace}%</b></div>
      </div>
      <form id="cellForm" class="formGrid">
        ${field('Prezzo manuale (override)', input('price', sug.override ?? '', 'number', 'min="0" step="1" placeholder="' + sug.suggested + '"'))}
        ${field('Blocca da', input('from', date, 'date'))}
        ${field('Blocca a', input('to', addDays(date, 1), 'date'))}
        ${field('Motivo blocco', select('reason', ['Manutenzione', 'Uso proprietario', 'Pulizia straordinaria', 'Altro'], 'Manutenzione'))}
      </form>`,
    actions: [
      { label: 'Chiudi', kind: 'ghost' },
      { label: 'Blocca periodo', kind: 'ghost', onClick: (root) => {
        const d = formData(root.querySelector('#cellForm'));
        const av = checkAvailability(unitId, d.from, d.to);
        if (!av.ok && av.type === 'booking') { toast(av.message, 'danger'); return false; }
        update((st) => { st.blocks.push({ id: 'blk_' + Math.random().toString(36).slice(2, 8), unitId, from: d.from, to: d.to, reason: d.reason }); }, 'block');
        blockAcrossChannels(unitId, 'blocco manuale');
        toast('Periodo bloccato e propagato ai canali');
        render(mount);
      } },
      { label: 'Salva prezzo', kind: 'primary', onClick: (root) => {
        const d = formData(root.querySelector('#cellForm'));
        update(() => setOverride(unitId, date, d.price === null || d.price === '' ? null : Number(d.price)), 'price');
        enqueue('rates', unitId);
        toast('Tariffa aggiornata e inviata ai canali');
        render(mount);
      } },
    ],
  });
}

export function newBookingDialog(mount, prefill = {}) {
  const s = getState();
  const units = visibleUnitIds();
  modal({
    title: 'Nuova prenotazione',
    size: 'lg',
    body: `<form id="nbForm" class="formGrid">
      ${field('Unità', select('unitId', s.units.filter((u) => units.includes(u.id)).map((u) => ({ value: u.id, label: `${byId('properties', u.propertyId).name} · ${u.name}` })), prefill.unitId))}
      ${field('Canale', select('channelId', s.channels.filter((c) => c.connected).map((c) => ({ value: c.id, label: c.name })), 'direct'))}
      ${field('Check-in', input('checkIn', prefill.checkIn || addDays(toISO(new Date()), 7), 'date'))}
      ${field('Check-out', input('checkOut', prefill.checkOut || addDays(toISO(new Date()), 10), 'date'))}
      ${field('Ospite', select('guestId', s.guests.map((g) => ({ value: g.id, label: g.name })), s.guests[0].id))}
      ${field('N. ospiti', input('guests', 2, 'number', 'min="1"'))}
      ${field('Note interne', input('notes', ''))}
    </form>
    <div id="nbCheck" class="callout info">Le date vengono validate contro prenotazioni, blocchi e soggiorno minimo.</div>`,
    actions: [
      { label: 'Annulla', kind: 'ghost' },
      { label: 'Crea prenotazione', kind: 'primary', onClick: (root) => {
        const d = formData(root.querySelector('#nbForm'));
        const av = checkAvailability(d.unitId, d.checkIn, d.checkOut);
        if (!av.ok) {
          root.querySelector('#nbCheck').className = 'callout danger';
          root.querySelector('#nbCheck').innerHTML = `<b>Bloccato dall'anti-overbooking</b><br>${esc(av.message)}`;
          return false;
        }
        const u = byId('units', d.unitId);
        const ch = byId('channels', d.channelId);
        const prop = byId('properties', u.propertyId);
        const nights = diffDays(d.checkIn, d.checkOut);
        let accommodation = 0;
        for (let i = 0; i < nights; i++) accommodation += suggestPrice(u.id, addDays(d.checkIn, i)).price;
        const cityTax = prop.cityTax * d.guests * Math.min(nights, 5);
        const total = accommodation + u.cleaningFee + cityTax;
        const commission = accommodation * ch.commission / 100;
        const b = {
          id: 'bkg_' + Math.random().toString(36).slice(2, 9),
          code: 'AS' + Math.floor(Math.random() * 9000 + 1000),
          unitId: u.id, propertyId: u.propertyId, channelId: ch.id,
          externalRef: ch.id === 'direct' ? null : `${ch.short}${Math.floor(Math.random() * 900000)}`,
          guestId: d.guestId, guests: d.guests, adults: d.guests, children: 0,
          checkIn: d.checkIn, checkOut: d.checkOut, nights, status: 'confirmed',
          nightly: Math.round(accommodation / nights), accommodation: Math.round(accommodation),
          cleaningFee: u.cleaningFee, extras: [], extrasTot: 0, cityTax: Math.round(cityTax),
          total: Math.round(total), commissionPct: ch.commission, commission: Math.round(commission),
          payoutOwner: Math.round(accommodation - commission), paymentStatus: 'pending', depositStatus: 'scheduled',
          createdAt: Date.now(), source: ch.id === 'direct' ? 'Manuale' : ch.name, notes: d.notes,
          internalNotes: [], checkedIn: false, contractSigned: false, idCollected: false,
          cancellationPolicy: u.cancellationPolicy,
        };
        update((st) => { st.bookings.push(b); }, 'booking-new');
        blockAcrossChannels(u.id, 'prenotazione manuale');
        log('booking', `Prenotazione manuale ${b.code} creata su ${u.name}`);
        toast(`Prenotazione ${b.code} creata`);
        render(mount);
      } },
    ],
  });
}
