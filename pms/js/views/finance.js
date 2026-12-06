import { getState, byId, update, visibleProperties, visibleUnitIds, can, log } from '../store.js';
import { computeKPIs } from '../engine/metrics.js';
import { card, table, badge, kpi, toast, modal, field, input, select, textarea, formData, statusBadge, confirmDialog } from '../ui.js';
import { esc, fmtMoney, fmtDate, fmtDateTime, toISO, addDays, monthStart, monthEnd, addMonths, sum, uid, download, toCSV, round2 } from '../util.js';

let tab = 'pagamenti';
let month = monthStart(toISO(new Date()));

export function render(mount) {
  const s = getState();
  const units = visibleUnitIds();
  const props = visibleProperties().map((p) => p.id);
  const from = month, to = addDays(monthEnd(month), 1);
  const k = computeKPIs(from, to, units);
  const bks = s.bookings.filter((b) => units.includes(b.unitId) && b.status !== 'cancelled' && b.checkIn >= from && b.checkIn < to);
  const pays = s.payments.filter((p) => bks.some((b) => b.id === p.bookingId));
  const exps = s.expenses.filter((e) => props.includes(e.propertyId) && e.date >= from && e.date < to);
  const unpaid = s.bookings.filter((b) => units.includes(b.unitId) && b.status !== 'cancelled' && b.paymentStatus !== 'paid' && b.checkOut >= toISO(new Date()));

  mount.innerHTML = `
  <div class="pageHead">
    <div><h1>Amministrazione</h1><p class="muted">Pagamenti, cauzioni, fatture ospiti, contratti firmati, spese e adempimenti verso le autorità.</p></div>
    <div class="pageActions">
      <button class="btn ghost" id="prevM">←</button>
      <b class="monthLabel">${esc(month.slice(0, 7))}</b>
      <button class="btn ghost" id="nextM">→</button>
      ${can('finance.edit') ? '<button class="btn primary" id="newExp">+ Spesa</button>' : ''}
    </div>
  </div>

  <div class="kpiRow">
    ${kpi('Incassato nel mese', fmtMoney(sum(pays.filter((p) => p.type === 'charge' && p.status === 'succeeded'), (p) => p.amount)))}
    ${kpi('Commissioni OTA', fmtMoney(k.commissions), 'sul periodo')}
    ${kpi('Spese', fmtMoney(sum(exps, (e) => e.amount)), `${exps.length} voci`)}
    ${kpi('Da incassare', fmtMoney(sum(unpaid, (b) => b.total)), `${unpaid.length} prenotazioni`)}
    ${kpi('Cauzioni in hold', fmtMoney(sum(s.payments.filter((p) => p.type === 'deposit_hold' && p.status === 'held'), (p) => p.amount)))}
  </div>

  <div class="tabs" id="tabs">
    ${[['pagamenti', 'Pagamenti & cauzioni'], ['fatture', 'Fatture ospiti'], ['contratti', 'Contratti firmati'], ['spese', 'Spese'], ['autorita', 'Documenti autorità'], ['contabilita', 'Export contabile']].map(([v, l]) =>
      `<button class="tab ${tab === v ? 'active' : ''}" data-tab="${v}">${l}</button>`).join('')}
  </div>
  <div id="tabBody"></div>
  `;

  mount.querySelector('#tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; render(mount); } };
  mount.querySelector('#prevM').onclick = () => { month = monthStart(addMonths(month, -1)); render(mount); };
  mount.querySelector('#nextM').onclick = () => { month = monthStart(addMonths(month, 1)); render(mount); };
  mount.querySelector('#newExp')?.addEventListener('click', () => expenseModal(null, () => render(mount)));

  const body = mount.querySelector('#tabBody');
  if (tab === 'pagamenti') payments(body, mount, pays, unpaid);
  else if (tab === 'fatture') invoices(body, mount, from, to);
  else if (tab === 'contratti') contracts(body, mount);
  else if (tab === 'spese') expenses(body, mount, exps);
  else if (tab === 'autorita') authority(body, mount, from, to);
  else accounting(body, mount, from, to);
}

function payments(body, mount, pays, unpaid) {
  const s = getState();
  body.innerHTML = card('Movimenti del mese', `
    <p class="muted small">Gli incassi passano da un partner PCI compliant: addebiti automatici alle date corrette, cauzioni messe in hold e rilasciate dopo il check-out.</p>
    ${table([
      { label: 'Data', render: (p) => fmtDateTime(p.at) },
      { label: 'Prenotazione', render: (p) => esc(byId('bookings', p.bookingId)?.code || '—') },
      { label: 'Ospite', render: (p) => esc(byId('guests', byId('bookings', p.bookingId)?.guestId)?.name || '—') },
      { label: 'Tipo', render: (p) => badge({ charge: 'Addebito', deposit_hold: 'Cauzione (hold)', deposit_release: 'Rilascio cauzione', refund: 'Rimborso' }[p.type] || p.type, p.type === 'refund' ? 'warn' : 'neutral') },
      { label: 'Metodo', render: (p) => esc(p.method) },
      { label: 'Importo', align: 'right', render: (p) => (p.type === 'refund' ? '−' : '') + fmtMoney(p.amount) },
      { label: 'Stato', render: (p) => statusBadge(p.status) },
    ], [...pays].sort((a, b) => b.at - a.at).slice(0, 60), { empty: 'Nessun movimento nel mese' })}
  `) + card(`Da incassare (${unpaid.length})`, table([
    { label: 'Codice', render: (b) => esc(b.code) },
    { label: 'Ospite', render: (b) => esc(byId('guests', b.guestId)?.name) },
    { label: 'Check-in', render: (b) => fmtDate(b.checkIn) },
    { label: 'Importo', align: 'right', render: (b) => fmtMoney(b.total) },
    { label: 'Stato', render: (b) => statusBadge(b.paymentStatus) },
    { label: '', render: (b) => can('finance.edit') ? `<button class="btn tiny primary" data-charge="${b.id}">Addebita</button>` : '' },
  ], unpaid.slice(0, 30), { empty: 'Tutto incassato' }));

  body.addEventListener('click', (e) => {
    const c = e.target.closest('[data-charge]');
    if (!c) return;
    update((st) => {
      const b = st.bookings.find((x) => x.id === c.dataset.charge);
      b.paymentStatus = 'paid';
      st.payments.push({ id: uid('pay'), bookingId: b.id, type: 'charge', amount: b.total, at: Date.now(), method: 'Carta (Stripe)', status: 'succeeded' });
    }, 'charge');
    toast('Addebito eseguito');
    render(mount);
  });
}

function invoices(body, mount, from, to) {
  const s = getState();
  const rows = s.invoices.filter((i) => i.date >= from && i.date < to);
  body.innerHTML = card('Fatture ospiti', `
    <p class="muted small">Fatture personalizzabili con nome, date, voci di costo e dettaglio dei pagamenti.</p>
    ${table([
      { label: 'Numero', render: (i) => `<b>${esc(i.number)}</b>` },
      { label: 'Data', render: (i) => fmtDate(i.date) },
      { label: 'Ospite', render: (i) => esc(byId('guests', i.guestId)?.name) },
      { label: 'Prenotazione', render: (i) => esc(byId('bookings', i.bookingId)?.code || '—') },
      { label: 'Voci', align: 'right', render: (i) => i.lines.length },
      { label: 'Totale', align: 'right', render: (i) => fmtMoney(i.total) },
      { label: 'Stato', render: (i) => statusBadge(i.status) },
      { label: '', render: (i) => `<button class="btn tiny ghost" data-inv="${i.id}">Anteprima</button>` },
    ], rows, { empty: 'Nessuna fattura nel mese' })}
  `);
  body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-inv]');
    if (!b) return;
    const i = s.invoices.find((x) => x.id === b.dataset.inv);
    const bk = byId('bookings', i.bookingId);
    const g = byId('guests', i.guestId);
    modal({
      title: `Fattura ${i.number}`,
      size: 'lg',
      body: `<div class="invoice">
        <div class="invHead">
          <div><b>${esc(s.settings.company)}</b><br><span class="muted small">${esc(byId('properties', bk?.propertyId)?.address || '')}</span></div>
          <div class="right"><b>${esc(i.number)}</b><br><span class="muted small">${fmtDate(i.date)}</span></div>
        </div>
        <div class="muted small">Intestata a <b>${esc(g?.name)}</b> · ${esc(g?.email)}</div>
        ${bk ? `<div class="muted small">Soggiorno ${fmtDate(bk.checkIn)} → ${fmtDate(bk.checkOut)} · ${esc(byId('units', bk.unitId)?.name)}</div>` : ''}
        ${table([
          { label: 'Voce', render: (l) => esc(l.desc) },
          { label: 'Q.tà', align: 'right', render: (l) => l.qty },
          { label: 'Unitario', align: 'right', render: (l) => fmtMoney(l.unit) },
          { label: 'Totale', align: 'right', render: (l) => fmtMoney(l.total) },
        ], i.lines)}
        <div class="invTotals">
          <div><span>Imponibile</span><b>${fmtMoney(round2(i.total / (1 + i.vatRate / 100)))}</b></div>
          <div><span>IVA ${i.vatRate}%</span><b>${fmtMoney(round2(i.total - i.total / (1 + i.vatRate / 100)))}</b></div>
          <div class="big"><span>Totale</span><b>${fmtMoney(i.total)}</b></div>
        </div>
        <div class="muted small">Pagamenti: ${s.payments.filter((p) => p.bookingId === i.bookingId && p.type === 'charge').map((p) => `${fmtDate(toISO(new Date(p.at)))} ${fmtMoney(p.amount)} (${esc(p.method)})`).join(' · ') || '—'}</div>
      </div>`,
      actions: [
        { label: 'Scarica CSV', kind: 'ghost', onClick: () => download(`${i.number}.csv`, toCSV(i.lines, ['desc', 'qty', 'unit', 'total'])) },
        { label: 'Chiudi', kind: 'primary' },
      ],
    });
  });
}

function contracts(body, mount) {
  const s = getState();
  body.innerHTML = card('Contratti con firma digitale', `
    <p class="muted small">Contratti di locazione turistica breve firmati digitalmente: utile contro danni e chargeback.</p>
    ${table([
      { label: 'Prenotazione', render: (c) => esc(byId('bookings', c.bookingId)?.code || '—') },
      { label: 'Ospite', render: (c) => esc(byId('guests', c.guestId)?.name) },
      { label: 'Modello', render: (c) => esc(c.template) },
      { label: 'Inviato', render: (c) => fmtDateTime(c.sentAt) },
      { label: 'Firmato', render: (c) => c.signedAt ? fmtDateTime(c.signedAt) : '—' },
      { label: 'IP firma', render: (c) => `<span class="mono small">${esc(c.ip || '—')}</span>` },
      { label: 'Stato', render: (c) => statusBadge(c.status) },
      { label: '', render: (c) => c.status !== 'signed' ? `<button class="btn tiny ghost" data-sign="${c.id}">Segna firmato</button>` : '' },
    ], [...s.contracts].sort((a, b) => b.sentAt - a.sentAt).slice(0, 50), { empty: 'Nessun contratto' })}
  `);
  body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sign]');
    if (!b) return;
    update((st) => {
      const c = st.contracts.find((x) => x.id === b.dataset.sign);
      c.status = 'signed'; c.signedAt = Date.now(); c.ip = '81.' + Math.floor(Math.random() * 250) + '.12.4';
      const bk = st.bookings.find((x) => x.id === c.bookingId);
      if (bk) bk.contractSigned = true;
    }, 'contract');
    toast('Contratto firmato registrato');
    render(mount);
  });
}

function expenses(body, mount, exps) {
  const s = getState();
  const byCat = new Map();
  for (const e of exps) byCat.set(e.category, (byCat.get(e.category) || 0) + e.amount);
  body.innerHTML = card('Spese del mese', `
    <div class="chipRow">${[...byCat.entries()].sort((a, b) => b[1] - a[1]).map(([c, v]) => `<span class="chip">${esc(c)} · ${fmtMoney(v)}</span>`).join('')}</div>
    ${table([
      { label: 'Data', render: (e) => fmtDate(e.date) },
      { label: 'Struttura', render: (e) => esc(byId('properties', e.propertyId)?.name) },
      { label: 'Categoria', render: (e) => badge(e.category, 'neutral') },
      { label: 'Fornitore', render: (e) => esc(byId('vendors', e.vendorId)?.name || '—') },
      { label: 'Nota', render: (e) => esc(e.note) },
      { label: 'Importo', align: 'right', render: (e) => fmtMoney(e.amount) },
      { label: 'Riaddebito', render: (e) => e.billable ? badge('Al proprietario', 'info') : badge('Interna', 'neutral') },
      { label: '', render: (e) => can('finance.edit') ? `<button class="btn tiny ghost" data-exp="${e.id}">Modifica</button>` : '' },
    ], [...exps].sort((a, b) => b.date.localeCompare(a.date)), { empty: 'Nessuna spesa' })}
  `);
  body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-exp]');
    if (b) expenseModal(byId('expenses', b.dataset.exp), () => render(mount));
  });
}

function expenseModal(exp, onDone) {
  const s = getState();
  modal({
    title: exp ? 'Modifica spesa' : 'Nuova spesa',
    body: `<form id="ef" class="formGrid">
      ${field('Struttura', select('propertyId', s.properties.map((p) => ({ value: p.id, label: p.name })), exp?.propertyId))}
      ${field('Categoria', select('category', ['Pulizie', 'Manutenzione', 'Utenze', 'Riparazioni', 'Biancheria', 'Commissioni gestione', 'Altro'], exp?.category || 'Manutenzione'))}
      ${field('Importo', input('amount', exp?.amount ?? 0, 'number', 'step="0.01"'))}
      ${field('Data', input('date', exp?.date || toISO(new Date()), 'date'))}
      ${field('Fornitore', select('vendorId', [{ value: '', label: '—' }, ...s.vendors.map((v) => ({ value: v.id, label: v.name }))], exp?.vendorId || ''))}
      ${field('Nota', input('note', exp?.note || ''))}
    </form>
    <div class="checkRow">
      <label class="check"><input type="checkbox" name="billable" ${exp?.billable !== false ? 'checked' : ''}><span>Riaddebitabile al proprietario</span></label>
      <label class="check"><input type="checkbox" name="paid" ${exp?.paid ? 'checked' : ''}><span>Già pagata</span></label>
    </div>`,
    actions: [
      ...(exp ? [{ label: 'Elimina', kind: 'danger', onClick: () => { update((st) => { st.expenses = st.expenses.filter((x) => x.id !== exp.id); }, 'exp-del'); onDone(); } }] : []),
      { label: 'Annulla', kind: 'ghost' },
      { label: 'Salva', kind: 'primary', onClick: (r) => {
        const d = formData(r);
        update((st) => {
          if (exp) Object.assign(st.expenses.find((x) => x.id === exp.id), { ...d, amount: Number(d.amount), vendorId: d.vendorId || null });
          else st.expenses.push({ id: uid('exp'), ...d, amount: Number(d.amount), vendorId: d.vendorId || null, unitId: null });
        }, 'exp-save');
        toast('Spesa salvata');
        onDone();
      } },
    ],
  });
}

function authority(body, mount, from, to) {
  const s = getState();
  const units = visibleUnitIds();
  const stays = s.bookings.filter((b) => units.includes(b.unitId) && b.status !== 'cancelled' && b.checkIn >= from && b.checkIn < to);
  const missing = stays.filter((b) => !b.idCollected);
  const cityTaxTot = sum(stays, (b) => b.cityTax);

  body.innerHTML = card('Adempimenti verso le autorità', `
    <p class="muted small">Esportazione documenti ospiti e report per gli enti ufficiali. Per l'Italia: Alloggiati Web (Polizia di Stato), ISTAT/turismo regionale e imposta di soggiorno comunale. I formati sono generati qui; l'invio passa dai partner del marketplace.</p>
    <div class="cardsGrid">
      <div class="miniCard"><b>Alloggiati Web</b><span class="muted small">${stays.length} schedine nel mese · ${missing.length} senza documento</span>
        <button class="btn tiny primary" id="expAlloggiati">Genera file .txt</button></div>
      <div class="miniCard"><b>ISTAT / Turismo regionale</b><span class="muted small">Movimento clienti mensile</span>
        <button class="btn tiny primary" id="expIstat">Genera CSV</button></div>
      <div class="miniCard"><b>Imposta di soggiorno</b><span class="muted small">Dovuto stimato ${fmtMoney(cityTaxTot)}</span>
        <button class="btn tiny primary" id="expCityTax">Genera dichiarazione</button></div>
    </div>
    ${missing.length ? `<div class="callout danger"><b>${missing.length} soggiorni senza documenti raccolti</b> — vanno completati prima dell'invio.</div>` : '<div class="callout ok">Tutti i soggiorni del mese hanno i documenti registrati.</div>'}
    ${table([
      { label: 'Check-in', render: (b) => fmtDate(b.checkIn) },
      { label: 'Ospite', render: (b) => esc(byId('guests', b.guestId)?.name) },
      { label: 'Documento', render: (b) => can('guests.pii') ? `${esc(byId('guests', b.guestId)?.docType)} ${esc(byId('guests', b.guestId)?.docNumber)}` : '•••' },
      { label: 'Paese', render: (b) => esc(byId('guests', b.guestId)?.country) },
      { label: 'Ospiti', align: 'right', render: (b) => b.guests },
      { label: 'Notti', align: 'right', render: (b) => b.nights },
      { label: 'Tassa soggiorno', align: 'right', render: (b) => fmtMoney(b.cityTax) },
      { label: 'Stato', render: (b) => b.idCollected ? badge('Completo', 'ok') : badge('Documenti mancanti', 'danger') },
    ], stays, { empty: 'Nessun soggiorno nel mese' })}
    ${s.authorityExports.length ? `<h4>Export generati</h4>${table([
      { label: 'Quando', render: (x) => fmtDateTime(x.at) },
      { label: 'Ente', render: (x) => esc(x.kind) },
      { label: 'Periodo', render: (x) => esc(x.period) },
      { label: 'Righe', align: 'right', render: (x) => x.rows },
    ], s.authorityExports.slice(0, 10))}` : ''}
  `);

  const record = (kind, rows) => {
    update((st) => { st.authorityExports.unshift({ id: uid('exp'), at: Date.now(), kind, period: from.slice(0, 7), rows }); }, 'authority');
    log('authority', `Export ${kind} generato (${rows} righe)`);
  };

  body.querySelector('#expAlloggiati').onclick = () => {
    const lines = stays.map((b) => {
      const g = byId('guests', b.guestId);
      return [b.checkIn.replace(/-/g, ''), b.nights, g.name.toUpperCase(), g.birthDate.replace(/-/g, ''), g.country, g.docType, g.docNumber].join('|');
    });
    download(`alloggiati_${from.slice(0, 7)}.txt`, lines.join('\n'));
    record('Alloggiati Web', lines.length);
    toast('File Alloggiati Web generato');
    render(mount);
  };
  body.querySelector('#expIstat').onclick = () => {
    const rows = stays.map((b) => ({
      struttura: byId('properties', b.propertyId)?.name, mese: from.slice(0, 7),
      arrivi: 1, presenze: b.nights * b.guests, paese: byId('guests', b.guestId)?.country,
    }));
    download(`istat_${from.slice(0, 7)}.csv`, toCSV(rows));
    record('ISTAT', rows.length);
    toast('Report ISTAT generato');
    render(mount);
  };
  body.querySelector('#expCityTax').onclick = () => {
    const rows = stays.map((b) => ({
      comune: byId('properties', b.propertyId)?.city, prenotazione: b.code,
      checkin: b.checkIn, notti: b.nights, ospiti: b.guests, imposta: b.cityTax,
    }));
    download(`imposta_soggiorno_${from.slice(0, 7)}.csv`, toCSV(rows));
    record('Imposta di soggiorno', rows.length);
    toast(`Dichiarazione generata — dovuto ${fmtMoney(cityTaxTot)}`);
    render(mount);
  };
}

function accounting(body, mount, from, to) {
  const s = getState();
  const units = visibleUnitIds();
  const bks = s.bookings.filter((b) => units.includes(b.unitId) && b.status !== 'cancelled' && b.checkOut >= from && b.checkOut < to);
  const props = visibleProperties().map((p) => p.id);
  const exps = s.expenses.filter((e) => props.includes(e.propertyId) && e.date >= from && e.date < to);

  body.innerHTML = card('Export contabile', `
    <p class="muted small">Scritture pronte per QuickBooks e Xero: ricavi per struttura, commissioni OTA, fee di gestione e spese.</p>
    <div class="cardsGrid">
      ${s.integrations.filter((i) => i.category === 'Contabilità').map((i) => `
        <div class="miniCard"><b>${esc(i.name)}</b><span class="muted small">${esc(i.desc)}</span>
          <button class="btn tiny ${i.connected ? 'ghost' : 'primary'}" data-int="${i.id}">${i.connected ? 'Connesso' : 'Connetti'}</button>
          <button class="btn tiny ghost" data-exp="${i.id}">Esporta ${esc(i.name)}</button>
        </div>`).join('')}
      <div class="miniCard"><b>Journal CSV generico</b><span class="muted small">Partita doppia semplificata</span>
        <button class="btn tiny primary" id="expJournal">Esporta</button></div>
    </div>
    ${table([
      { label: 'Conto', render: (r) => esc(r.conto) },
      { label: 'Descrizione', render: (r) => esc(r.desc) },
      { label: 'Dare', align: 'right', render: (r) => r.dare ? fmtMoney(r.dare) : '' },
      { label: 'Avere', align: 'right', render: (r) => r.avere ? fmtMoney(r.avere) : '' },
    ], journal(bks, exps))}
  `);

  const rows = journal(bks, exps);
  body.querySelector('#expJournal').onclick = () => { download(`journal_${from.slice(0, 7)}.csv`, toCSV(rows)); toast('Journal esportato'); };
  body.querySelectorAll('[data-exp]').forEach((el) => el.onclick = () => {
    download(`${el.dataset.exp}_${from.slice(0, 7)}.csv`, toCSV(rows));
    toast('Export generato');
  });
  body.querySelectorAll('[data-int]').forEach((el) => el.onclick = () => {
    update((st) => { const i = st.integrations.find((x) => x.id === el.dataset.int); i.connected = !i.connected; }, 'integration');
    toast('Integrazione aggiornata');
    render(mount);
  });
}

function journal(bks, exps) {
  const rows = [];
  const rev = sum(bks, (b) => b.accommodation + b.extrasTot);
  const clean = sum(bks, (b) => b.cleaningFee);
  const comm = sum(bks, (b) => b.commission);
  const tax = sum(bks, (b) => b.cityTax);
  rows.push({ conto: '400 Ricavi soggiorni', desc: `${bks.length} prenotazioni`, dare: 0, avere: round2(rev) });
  rows.push({ conto: '401 Ricavi pulizie', desc: 'Fee pulizia', dare: 0, avere: round2(clean) });
  rows.push({ conto: '600 Commissioni OTA', desc: 'Commissioni canali', dare: round2(comm), avere: 0 });
  rows.push({ conto: '210 Debiti imposta soggiorno', desc: 'Da versare al Comune', dare: 0, avere: round2(tax) });
  const byCat = new Map();
  for (const e of exps) byCat.set(e.category, (byCat.get(e.category) || 0) + e.amount);
  let n = 610;
  for (const [c, v] of byCat) rows.push({ conto: `${n++} ${c}`, desc: 'Spese operative', dare: round2(v), avere: 0 });
  return rows;
}
