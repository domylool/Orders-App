import { getState, byId, update, visibleUnitIds, can, log, currentUser } from '../store.js';
import { checkAvailability, blockAcrossChannels } from '../engine/sync.js';
import { suggestPrice } from '../engine/pricing.js';
import { card, table, badge, kpi, toast, drawer, modal, statusBadge, field, input, select, textarea, formData, confirmDialog, avatar } from '../ui.js';
import { esc, fmtMoney, fmtDate, fmtDateTime, toISO, addDays, diffDays, sum, download, toCSV, timeAgo } from '../util.js';
import { navigate } from '../router.js';

let filters = { q: '', status: '', channel: '', when: 'upcoming' };

export function render(mount, params = {}) {
  const s = getState();
  const units = visibleUnitIds();
  const t = toISO(new Date());
  let rows = s.bookings.filter((b) => units.includes(b.unitId));

  if (filters.when === 'upcoming') rows = rows.filter((b) => b.checkOut >= t);
  else if (filters.when === 'past') rows = rows.filter((b) => b.checkOut < t);
  else if (filters.when === 'today') rows = rows.filter((b) => b.checkIn === t || b.checkOut === t);
  if (filters.status) rows = rows.filter((b) => b.status === filters.status);
  if (filters.channel) rows = rows.filter((b) => b.channelId === filters.channel);
  if (filters.q) {
    const q = filters.q.toLowerCase();
    rows = rows.filter((b) => (b.code + ' ' + (byId('guests', b.guestId)?.name || '') + ' ' + (byId('units', b.unitId)?.name || '') + ' ' + (b.externalRef || '')).toLowerCase().includes(q));
  }
  rows.sort((a, b) => filters.when === 'past' ? b.checkIn.localeCompare(a.checkIn) : a.checkIn.localeCompare(b.checkIn));

  const upcoming = s.bookings.filter((b) => units.includes(b.unitId) && b.status === 'confirmed' && b.checkIn >= t);

  mount.innerHTML = `
  <div class="pageHead">
    <div><h1>Prenotazioni</h1><p class="muted">Dirette, OTA e manuali — modifiche, cancellazioni e note interne in un unico flusso.</p></div>
    <div class="pageActions">
      <button class="btn ghost" id="exportCsv">⭳ Export CSV</button>
      ${can('bookings.edit') ? '<button class="btn primary" id="newB">+ Nuova prenotazione</button>' : ''}
    </div>
  </div>

  <div class="kpiRow">
    ${kpi('In arrivo', upcoming.length, `${fmtMoney(sum(upcoming, (b) => b.total))} di valore`)}
    ${kpi('In casa oggi', s.bookings.filter((b) => units.includes(b.unitId) && b.checkIn <= t && b.checkOut > t && b.status !== 'cancelled').length)}
    ${kpi('Pagamenti aperti', s.bookings.filter((b) => units.includes(b.unitId) && b.paymentStatus !== 'paid' && b.status !== 'cancelled' && b.checkOut >= t).length)}
    ${kpi('Documenti mancanti', s.bookings.filter((b) => units.includes(b.unitId) && !b.idCollected && b.status !== 'cancelled' && b.checkIn >= t && diffDays(t, b.checkIn) < 14).length, 'entro 14 giorni')}
  </div>

  <div class="toolbar">
    <input class="inp slim grow" id="q" placeholder="Cerca per codice, ospite, unità o riferimento OTA" value="${esc(filters.q)}">
    <select class="inp slim" id="when">
      ${[['upcoming', 'In arrivo e in corso'], ['today', 'Oggi'], ['past', 'Passate'], ['all', 'Tutte']].map(([v, l]) => `<option value="${v}" ${filters.when === v ? 'selected' : ''}>${l}</option>`).join('')}
    </select>
    <select class="inp slim" id="status">
      <option value="">Tutti gli stati</option>
      ${[['confirmed', 'Confermate'], ['in_stay', 'In soggiorno'], ['checked_out', 'Completate'], ['cancelled', 'Cancellate']].map(([v, l]) => `<option value="${v}" ${filters.status === v ? 'selected' : ''}>${l}</option>`).join('')}
    </select>
    <select class="inp slim" id="channel">
      <option value="">Tutti i canali</option>
      ${s.channels.map((c) => `<option value="${c.id}" ${filters.channel === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
    </select>
  </div>

  ${card(`${rows.length} prenotazioni`, table([
    { label: 'Codice', render: (b) => `<b>${esc(b.code)}</b><br><span class="muted small">${esc(b.externalRef || 'diretta')}</span>` },
    { label: 'Ospite', render: (b) => { const g = byId('guests', b.guestId); return `<div class="cellUser">${avatar(g?.name)}<span>${esc(g?.name)}<br><span class="muted small">${esc(g?.country)} · ${b.guests} ospiti</span></span></div>`; } },
    { label: 'Unità', render: (b) => `${esc(byId('units', b.unitId)?.name)}<br><span class="muted small">${esc(byId('properties', b.propertyId)?.name)}</span>` },
    { label: 'Soggiorno', render: (b) => `${fmtDate(b.checkIn)} → ${fmtDate(b.checkOut)}<br><span class="muted small">${b.nights} notti</span>` },
    { label: 'Canale', render: (b) => { const c = byId('channels', b.channelId); return `<span class="chDot" style="background:${c?.color}"></span> ${esc(c?.name || 'Diretto')}`; } },
    { label: 'Totale', align: 'right', render: (b) => `${fmtMoney(b.total)}<br><span class="muted small">comm. ${fmtMoney(b.commission)}</span>` },
    { label: 'Stato', render: (b) => statusBadge(b.status) + ' ' + statusBadge(b.paymentStatus) },
    { label: '', render: (b) => `<button class="btn tiny ghost" data-open="${b.id}">Apri</button>` },
  ], rows.slice(0, 100), { empty: 'Nessuna prenotazione con questi filtri' }))}
  `;

  mount.querySelector('#q').oninput = (e) => { filters.q = e.target.value; render(mount); mount.querySelector('#q').focus(); };
  mount.querySelector('#when').onchange = (e) => { filters.when = e.target.value; render(mount); };
  mount.querySelector('#status').onchange = (e) => { filters.status = e.target.value; render(mount); };
  mount.querySelector('#channel').onchange = (e) => { filters.channel = e.target.value; render(mount); };
  mount.querySelector('#exportCsv').onclick = () => {
    const data = rows.map((b) => ({
      codice: b.code, ospite: byId('guests', b.guestId)?.name, unita: byId('units', b.unitId)?.name,
      checkin: b.checkIn, checkout: b.checkOut, notti: b.nights, canale: byId('channels', b.channelId)?.name,
      totale: b.total, commissione: b.commission, stato: b.status, pagamento: b.paymentStatus,
    }));
    download('prenotazioni.csv', toCSV(data));
    toast('Export generato');
  };
  mount.querySelector('#newB')?.addEventListener('click', async () => {
    const m = await import('./calendar.js');
    m.newBookingDialog(mount);
  });
  mount.querySelectorAll('[data-open]').forEach((el) => {
    el.onclick = () => openBooking(el.dataset.open, () => render(mount));
  });

  if (params.id) openBooking(params.id, () => render(mount));
}

export function openBooking(bookingId, onChange = () => {}) {
  const s = getState();
  const b = s.bookings.find((x) => x.id === bookingId);
  if (!b) return toast('Prenotazione non trovata', 'danger');
  const g = byId('guests', b.guestId);
  const u = byId('units', b.unitId);
  const p = byId('properties', b.propertyId || u.propertyId);
  const ch = byId('channels', b.channelId);
  const pays = s.payments.filter((x) => x.bookingId === b.id);
  const inv = s.invoices.find((x) => x.bookingId === b.id);
  const ctr = s.contracts.find((x) => x.bookingId === b.id);
  const tasks = s.tasks.filter((x) => x.bookingId === b.id);
  const cnv = s.conversations.find((x) => x.bookingId === b.id);
  const rev = s.reviews.find((x) => x.bookingId === b.id);

  drawer({
    title: `${b.code} · ${g?.name}`,
    width: 640,
    body: `
      <div class="bkHead">
        <span class="chDot big" style="background:${ch?.color}"></span>
        <div class="grow">
          <b>${esc(u.name)}</b> <span class="muted">${esc(p.name)} · ${esc(p.city)}</span>
          <div class="muted small">${fmtDate(b.checkIn)} → ${fmtDate(b.checkOut)} · ${b.nights} notti · ${b.guests} ospiti</div>
        </div>
        <div>${statusBadge(b.status)} ${statusBadge(b.paymentStatus)}</div>
      </div>

      <div class="tabs sub" id="bkTabs">
        ${[['riepilogo', 'Riepilogo'], ['ospite', 'Ospite'], ['pagamenti', 'Pagamenti'], ['operazioni', 'Operazioni'], ['note', 'Note']].map(([v, l], i) =>
          `<button class="tab ${i === 0 ? 'active' : ''}" data-bt="${v}">${l}</button>`).join('')}
      </div>

      <div data-pane="riepilogo">
        <div class="lineItems">
          <div class="li"><span>Soggiorno ${b.nights} × ${fmtMoney(b.nightly)}</span><b>${fmtMoney(b.accommodation)}</b></div>
          <div class="li"><span>Pulizia finale</span><b>${fmtMoney(b.cleaningFee)}</b></div>
          ${b.extras.map((e) => `<div class="li"><span>${esc(e.name)}</span><b>${fmtMoney(e.price)}</b></div>`).join('')}
          <div class="li"><span>Tassa di soggiorno</span><b>${fmtMoney(b.cityTax)}</b></div>
          <div class="li total"><span>Totale ospite</span><b>${fmtMoney(b.total)}</b></div>
          <div class="li"><span>Commissione ${esc(ch?.name)} (${b.commissionPct}%)</span><b class="neg">−${fmtMoney(b.commission)}</b></div>
          <div class="li"><span>Netto al proprietario (pre fee gestione)</span><b class="pos">${fmtMoney(b.payoutOwner)}</b></div>
        </div>
        <div class="metaGrid">
          <div><span class="muted small">Politica</span><br>${esc(byId('cancellationPolicies', b.cancellationPolicy)?.name || b.cancellationPolicy)}</div>
          <div><span class="muted small">Creata</span><br>${fmtDateTime(b.createdAt)}</div>
          <div><span class="muted small">Fonte</span><br>${esc(b.source)}</div>
          <div><span class="muted small">Rif. canale</span><br>${esc(b.externalRef || '—')}</div>
        </div>
        <div class="btnRow">
          ${can('bookings.edit') ? '<button class="btn ghost" id="editDates">Modifica date</button>' : ''}
          ${can('bookings.edit') ? '<button class="btn ghost" id="addExtra">+ Extra / upsell</button>' : ''}
          ${can('bookings.edit') && b.status !== 'cancelled' ? '<button class="btn danger" id="cancelB">Cancella</button>' : ''}
        </div>
      </div>

      <div data-pane="ospite" hidden>
        <div class="metaGrid">
          <div><span class="muted small">Nome</span><br><b>${esc(g?.name)}</b></div>
          <div><span class="muted small">Paese / lingua</span><br>${esc(g?.country)} · ${esc(g?.language)}</div>
          <div><span class="muted small">Email</span><br>${can('guests.pii') ? esc(g?.email) : '•••'}</div>
          <div><span class="muted small">Telefono</span><br>${can('guests.pii') ? esc(g?.phone) : '•••'}</div>
          <div><span class="muted small">Documento</span><br>${can('guests.pii') ? esc(g?.docType) + ' ' + esc(g?.docNumber) : '•••'}</div>
          <div><span class="muted small">Documenti raccolti</span><br>${b.idCollected ? badge('Sì', 'ok') : badge('No', 'warn')}</div>
        </div>
        <p class="muted small">Soggiorni totali: ${s.bookings.filter((x) => x.guestId === b.guestId && x.status !== 'cancelled').length}</p>
        <div class="btnRow">
          <button class="btn ghost" id="collectId">Registra documenti</button>
          ${cnv ? `<button class="btn ghost" id="openChat">Apri conversazione</button>` : ''}
          <button class="btn ghost" id="guestPortal">Portale ospite</button>
        </div>
      </div>

      <div data-pane="pagamenti" hidden>
        ${table([
          { label: 'Data', render: (x) => fmtDateTime(x.at) },
          { label: 'Tipo', render: (x) => badge(x.type === 'charge' ? 'Addebito' : x.type === 'deposit_hold' ? 'Cauzione (hold)' : 'Rilascio cauzione', 'neutral') },
          { label: 'Metodo', render: (x) => esc(x.method) },
          { label: 'Importo', align: 'right', render: (x) => fmtMoney(x.amount) },
          { label: 'Stato', render: (x) => statusBadge(x.status) },
        ], pays, { empty: 'Nessun movimento registrato' })}
        <div class="metaGrid">
          <div><span class="muted small">Stato pagamento</span><br>${statusBadge(b.paymentStatus)}</div>
          <div><span class="muted small">Cauzione</span><br>${statusBadge(b.depositStatus)}</div>
          <div><span class="muted small">Fattura</span><br>${inv ? `${esc(inv.number)} ${statusBadge(inv.status)}` : '—'}</div>
          <div><span class="muted small">Contratto</span><br>${ctr ? statusBadge(ctr.status) : badge('Non inviato', 'neutral')}</div>
        </div>
        <div class="btnRow">
          ${can('finance.edit') ? '<button class="btn ghost" id="charge">Addebita saldo</button>' : ''}
          ${can('finance.edit') ? '<button class="btn ghost" id="invoice">Genera fattura</button>' : ''}
          ${can('bookings.edit') ? '<button class="btn ghost" id="contract">Invia contratto da firmare</button>' : ''}
        </div>
      </div>

      <div data-pane="operazioni" hidden>
        ${table([
          { label: 'Task', render: (t) => esc(t.title) },
          { label: 'Scadenza', render: (t) => fmtDate(t.due) + ' ' + (t.dueTime || '') },
          { label: 'Assegnato', render: (t) => esc(byId('users', t.assigneeId)?.name || byId('vendors', t.vendorId)?.name || '—') },
          { label: 'Stato', render: (t) => statusBadge(t.status) },
        ], tasks, { empty: 'Nessun task collegato' })}
        <div class="metaGrid">
          <div><span class="muted small">Check-in effettuato</span><br>${b.checkedIn ? badge('Sì', 'ok') : badge('No', 'neutral')}</div>
          <div><span class="muted small">Serratura</span><br>${(() => { const l = s.locks.find((x) => x.unitId === b.unitId); return l ? `${esc(l.brand)} · codice ${esc(l.currentCode)}` : 'Nessuna'; })()}</div>
          <div><span class="muted small">Recensione</span><br>${rev ? `${rev.rating}★ ${statusBadge(rev.status)}` : '—'}</div>
        </div>
        <div class="btnRow">
          ${can('bookings.edit') ? `<button class="btn ghost" id="toggleCheckin">${b.checkedIn ? 'Annulla check-in' : 'Segna check-in'}</button>` : ''}
          ${can('tasks.edit') ? '<button class="btn ghost" id="newTask">+ Task</button>' : ''}
        </div>
      </div>

      <div data-pane="note" hidden>
        <div class="noteList">
          ${(b.internalNotes || []).map((n) => `<div class="noteItem"><b>${esc(byId('users', n.by)?.name || 'Team')}</b> <span class="muted small">${timeAgo(n.at)}</span><p>${esc(n.text)}</p></div>`).join('') || '<p class="muted">Nessuna nota interna.</p>'}
        </div>
        ${b.notes ? `<div class="callout info"><b>Nota dell'ospite</b><br>${esc(b.notes)}</div>` : ''}
        <form id="noteForm">${field('Nuova nota interna', textarea('text', '', 3))}
          <button class="btn primary" type="submit">Aggiungi nota</button></form>
      </div>
    `,
    onMount: (root, close) => {
      root.querySelector('#bkTabs').addEventListener('click', (e) => {
        const t = e.target.closest('[data-bt]');
        if (!t) return;
        root.querySelectorAll('#bkTabs .tab').forEach((x) => x.classList.toggle('active', x === t));
        root.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== t.dataset.bt; });
      });

      const refresh = () => { close(); onChange(); openBooking(bookingId, onChange); };

      root.querySelector('#editDates')?.addEventListener('click', () => {
        modal({
          title: 'Modifica date',
          body: `<form id="edF" class="formGrid">
            ${field('Check-in', input('checkIn', b.checkIn, 'date'))}
            ${field('Check-out', input('checkOut', b.checkOut, 'date'))}
          </form><div id="edMsg" class="callout info">La modifica viene validata contro gli altri soggiorni e propagata ai canali; i task collegati si spostano da soli.</div>`,
          actions: [
            { label: 'Annulla', kind: 'ghost' },
            { label: 'Salva', kind: 'primary', onClick: (r) => {
              const d = formData(r.querySelector('#edF'));
              if (d.checkOut <= d.checkIn) { toast('Date non valide', 'danger'); return false; }
              const av = checkAvailability(b.unitId, d.checkIn, d.checkOut, b.id);
              if (!av.ok) {
                r.querySelector('#edMsg').className = 'callout danger';
                r.querySelector('#edMsg').innerHTML = `<b>Non disponibile</b><br>${esc(av.message)}`;
                return false;
              }
              update((st) => {
                const bb = st.bookings.find((x) => x.id === b.id);
                bb.checkIn = d.checkIn; bb.checkOut = d.checkOut;
                bb.nights = diffDays(d.checkIn, d.checkOut);
                bb.accommodation = Math.round(bb.nightly * bb.nights);
                bb.total = Math.round(bb.accommodation + bb.cleaningFee + bb.extrasTot + bb.cityTax);
                bb.commission = Math.round(bb.accommodation * bb.commissionPct / 100);
                bb.payoutOwner = Math.round(bb.accommodation + bb.extrasTot - bb.commission);
              }, 'booking-edit');
              blockAcrossChannels(b.unitId, 'modifica prenotazione');
              import('../engine/automation.js').then((m) => m.syncTasks());
              log('booking', `Date di ${b.code} modificate`);
              toast('Date aggiornate, task e canali sincronizzati');
              refresh();
            } },
          ],
        });
      });

      root.querySelector('#addExtra')?.addEventListener('click', () => {
        const cat = s.extrasCatalog;
        modal({
          title: 'Aggiungi extra / upsell',
          body: `<form id="exF">${field('Extra', select('id', cat.map((e) => ({ value: e.id, label: `${e.name} — ${fmtMoney(e.price)}` })), cat[0].id))}</form>`,
          actions: [{ label: 'Annulla', kind: 'ghost' }, { label: 'Aggiungi', kind: 'primary', onClick: (r) => {
            const d = formData(r.querySelector('#exF'));
            const e = cat.find((x) => x.id === d.id);
            update((st) => {
              const bb = st.bookings.find((x) => x.id === b.id);
              bb.extras.push({ id: e.id, name: e.name, price: e.price, qty: 1 });
              bb.extrasTot = sum(bb.extras, (x) => x.price);
              bb.total = Math.round(bb.accommodation + bb.cleaningFee + bb.extrasTot + bb.cityTax);
            }, 'extra');
            toast(`${e.name} aggiunto (+${fmtMoney(e.price)})`);
            refresh();
          } }],
        });
      });

      root.querySelector('#cancelB')?.addEventListener('click', () => {
        const pol = byId('cancellationPolicies', b.cancellationPolicy) || { refundDays: 0, refundPct: 0, name: b.cancellationPolicy };
        const daysTo = diffDays(toISO(new Date()), b.checkIn);
        const refund = daysTo >= pol.refundDays ? Math.round(b.total * pol.refundPct / 100) : 0;
        confirmDialog('Cancellare la prenotazione?',
          `Politica ${pol.name}: mancano ${daysTo} giorni al check-in, rimborso calcolato ${fmtMoney(refund)} su ${fmtMoney(b.total)}. Le date tornano disponibili su tutti i canali.`,
          () => {
            update((st) => {
              const bb = st.bookings.find((x) => x.id === b.id);
              bb.status = 'cancelled'; bb.cancelledAt = Date.now(); bb.refund = refund;
              if (refund > 0) st.payments.push({ id: 'pay_' + Math.random().toString(36).slice(2, 8), bookingId: bb.id, type: 'refund', amount: refund, at: Date.now(), method: 'Storno carta', status: 'succeeded' });
            }, 'booking-cancel');
            blockAcrossChannels(b.unitId, 'cancellazione');
            import('../engine/automation.js').then((m) => m.syncTasks());
            log('booking', `${b.code} cancellata, rimborso ${fmtMoney(refund)}`);
            toast('Prenotazione cancellata');
            close(); onChange();
          }, 'Cancella prenotazione');
      });

      root.querySelector('#collectId')?.addEventListener('click', () => {
        update((st) => { st.bookings.find((x) => x.id === b.id).idCollected = true; }, 'id');
        toast('Documenti registrati — pronti per l\'export alle autorità');
        refresh();
      });
      root.querySelector('#openChat')?.addEventListener('click', () => { close(); navigate('/inbox', { c: cnv.id }); });
      root.querySelector('#guestPortal')?.addEventListener('click', () => { close(); navigate('/guest', { code: b.code }); });

      root.querySelector('#charge')?.addEventListener('click', () => {
        update((st) => {
          const bb = st.bookings.find((x) => x.id === b.id);
          bb.paymentStatus = 'paid';
          st.payments.push({ id: 'pay_' + Math.random().toString(36).slice(2, 8), bookingId: bb.id, type: 'charge', amount: bb.total, at: Date.now(), method: 'Carta (Stripe)', status: 'succeeded' });
        }, 'charge');
        toast('Saldo addebitato');
        refresh();
      });
      root.querySelector('#invoice')?.addEventListener('click', () => {
        update((st) => {
          const bb = st.bookings.find((x) => x.id === b.id);
          if (st.invoices.some((i) => i.bookingId === bb.id)) return;
          st.invoices.push({
            id: 'inv_' + Math.random().toString(36).slice(2, 8), number: 'F-' + bb.code, bookingId: bb.id, guestId: bb.guestId,
            date: toISO(new Date()),
            lines: [
              { desc: `Soggiorno ${bb.nights} notti`, qty: bb.nights, unit: bb.nightly, total: bb.accommodation },
              { desc: 'Pulizia finale', qty: 1, unit: bb.cleaningFee, total: bb.cleaningFee },
              ...bb.extras.map((e) => ({ desc: e.name, qty: 1, unit: e.price, total: e.price })),
              { desc: 'Tassa di soggiorno', qty: 1, unit: bb.cityTax, total: bb.cityTax },
            ],
            total: bb.total, vatRate: st.settings.vatRate, status: 'issued',
          });
        }, 'invoice');
        toast('Fattura generata');
        refresh();
      });
      root.querySelector('#contract')?.addEventListener('click', () => {
        update((st) => {
          st.contracts.push({ id: 'ctr_' + Math.random().toString(36).slice(2, 8), bookingId: b.id, guestId: b.guestId, template: 'Locazione turistica breve', sentAt: Date.now(), signedAt: null, status: 'sent' });
        }, 'contract');
        toast('Contratto inviato per firma digitale');
        refresh();
      });
      root.querySelector('#toggleCheckin')?.addEventListener('click', () => {
        update((st) => { const bb = st.bookings.find((x) => x.id === b.id); bb.checkedIn = !bb.checkedIn; }, 'checkin');
        refresh();
      });
      root.querySelector('#newTask')?.addEventListener('click', () => {
        modal({
          title: 'Nuovo task',
          body: `<form id="tkF" class="formGrid">
            ${field('Titolo', input('title', 'Controllo straordinario'))}
            ${field('Tipo', select('type', ['Pulizie', 'Manutenzione', 'Check-in', 'Ispezione', 'Lavanderia'], 'Manutenzione'))}
            ${field('Scadenza', input('due', b.checkOut, 'date'))}
            ${field('Assegna a', select('assigneeId', [{ value: '', label: '—' }, ...s.users.map((u2) => ({ value: u2.id, label: u2.name }))], ''))}
          </form>`,
          actions: [{ label: 'Annulla', kind: 'ghost' }, { label: 'Crea', kind: 'primary', onClick: (r) => {
            const d = formData(r.querySelector('#tkF'));
            update((st) => {
              st.tasks.push({ id: 'tsk_' + Math.random().toString(36).slice(2, 8), title: d.title, type: d.type, unitId: b.unitId, propertyId: b.propertyId, bookingId: b.id, due: d.due, dueTime: '12:00', minutes: 60, status: 'todo', assigneeId: d.assigneeId || null, vendorId: null, auto: false, notes: '', cost: 0 });
            }, 'task-new');
            toast('Task creato');
            refresh();
          } }],
        });
      });

      root.querySelector('#noteForm')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const d = formData(e.target);
        if (!d.text.trim()) return;
        update((st) => {
          const bb = st.bookings.find((x) => x.id === b.id);
          bb.internalNotes = bb.internalNotes || [];
          bb.internalNotes.unshift({ at: Date.now(), by: currentUser().id, text: d.text.trim() });
        }, 'note');
        toast('Nota aggiunta');
        refresh();
      });
    },
  });
}
