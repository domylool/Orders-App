import { getState, byId, update, currentUser, can, visibleProperties } from '../store.js';
import { buildOwnerStatement, computeKPIs } from '../engine/metrics.js';
import { card, table, badge, kpi, toast, modal, field, input, select, formData, statusBadge } from '../ui.js';
import { esc, fmtMoney, fmtPct, fmtDate, toISO, addDays, monthStart, monthEnd, addMonths, sum, download, toCSV, fmtMonth } from '../util.js';

let month = monthStart(addMonths(toISO(new Date()), -1));
let selOwner = null;

export function render(mount) {
  const s = getState();
  const me = currentUser();
  const owners = me.role === 'owner' ? s.owners.filter((o) => o.id === me.ownerId) : s.owners;
  if (!selOwner || !owners.some((o) => o.id === selOwner)) selOwner = owners[0]?.id;
  const statements = owners.map((o) => buildOwnerStatement(o.id, month));
  const st = statements.find((x) => x.ownerId === selOwner);

  mount.innerHTML = `
  <div class="pageHead">
    <div><h1>${me.role === 'owner' ? 'Portale proprietario' : 'Proprietari e owner statement'}</h1>
      <p class="muted">Ricavi, commissioni OTA, fee di gestione, pulizie, manutenzioni, tasse e netto da liquidare.</p></div>
    <div class="pageActions">
      <button class="btn ghost" id="prevM">←</button><b class="monthLabel">${esc(fmtMonth(month))}</b><button class="btn ghost" id="nextM">→</button>
      <button class="btn primary" id="exportAll">⭳ Export mese</button>
    </div>
  </div>

  ${me.role === 'owner' ? '' : card('Riepilogo proprietari', table([
    { label: 'Proprietario', render: (x) => `<b>${esc(x.owner.name)}</b><br><span class="muted small">${x.properties.length} strutture · fee ${x.owner.commissionPct}%</span>` },
    { label: 'Lordo', align: 'right', render: (x) => fmtMoney(x.totals.gross) },
    { label: 'Commissioni OTA', align: 'right', render: (x) => `<span class="neg">−${fmtMoney(x.totals.otaCommission)}</span>` },
    { label: 'Fee gestione', align: 'right', render: (x) => `<span class="neg">−${fmtMoney(x.totals.mgmtFee)}</span>` },
    { label: 'Spese', align: 'right', render: (x) => `<span class="neg">−${fmtMoney(x.totals.expenses)}</span>` },
    { label: 'Netto', align: 'right', render: (x) => `<b class="pos">${fmtMoney(x.totals.payout)}</b>` },
    { label: 'Occupazione', align: 'right', render: (x) => fmtPct(x.kpi.occupancy) },
    { label: '', render: (x) => `<button class="btn tiny ${x.ownerId === selOwner ? 'primary' : 'ghost'}" data-own="${x.ownerId}">Estratto conto</button>` },
  ], statements))}

  ${st ? statementCard(st) : '<p class="muted">Nessun proprietario.</p>'}
  `;

  mount.querySelector('#prevM').onclick = () => { month = monthStart(addMonths(month, -1)); render(mount); };
  mount.querySelector('#nextM').onclick = () => { month = monthStart(addMonths(month, 1)); render(mount); };
  mount.querySelectorAll('[data-own]').forEach((el) => el.onclick = () => { selOwner = el.dataset.own; render(mount); });
  mount.querySelector('#exportAll').onclick = () => {
    const rows = statements.map((x) => ({
      proprietario: x.owner.name, mese: x.monthLabel, lordo: x.totals.gross,
      commissioni_ota: x.totals.otaCommission, fee_gestione: x.totals.mgmtFee,
      pulizie: x.totals.cleaning, spese: x.totals.expenses, tassa_soggiorno: x.totals.cityTax, netto: x.totals.payout,
    }));
    download(`owner_statements_${month.slice(0, 7)}.csv`, toCSV(rows));
    toast('Owner statement esportati');
  };
  mount.querySelector('#exportOne')?.addEventListener('click', () => {
    download(`statement_${st.owner.name.replace(/\s/g, '_')}_${st.monthLabel}.csv`, toCSV(st.lines));
    toast('Estratto conto esportato');
  });
  mount.querySelector('#markPaid')?.addEventListener('click', () => {
    update((s2) => {
      s2.ownerStatements = s2.ownerStatements.filter((x) => x.id !== st.id);
      s2.ownerStatements.push({ id: st.id, ownerId: st.ownerId, month: st.month, payout: st.totals.payout, paidAt: Date.now() });
    }, 'statement');
    toast('Liquidazione registrata');
    render(mount);
  });
  mount.querySelector('#editOwner')?.addEventListener('click', () => ownerModal(st.owner, () => render(mount)));
}

function statementCard(st) {
  const s = getState();
  const paid = s.ownerStatements.find((x) => x.id === st.id);
  return card(`Estratto conto — ${st.owner.name} · ${fmtMonth(st.month)}`, `
    <div class="stmtGrid">
      <div class="stmtBox"><span class="muted small">Ricavi lordi</span><b>${fmtMoney(st.totals.gross)}</b></div>
      <div class="stmtBox"><span class="muted small">Pulizie incassate</span><b>${fmtMoney(st.totals.cleaning)}</b></div>
      <div class="stmtBox neg"><span class="muted small">Commissioni OTA</span><b>−${fmtMoney(st.totals.otaCommission)}</b></div>
      <div class="stmtBox neg"><span class="muted small">Fee di gestione (${st.owner.commissionPct}%)</span><b>−${fmtMoney(st.totals.mgmtFee)}</b></div>
      <div class="stmtBox neg"><span class="muted small">Spese riaddebitate</span><b>−${fmtMoney(st.totals.expenses)}</b></div>
      <div class="stmtBox big"><span class="muted small">Netto da liquidare</span><b class="pos">${fmtMoney(st.totals.payout)}</b></div>
    </div>
    <div class="metaGrid">
      <div><span class="muted small">Occupazione</span><br>${fmtPct(st.kpi.occupancy)}</div>
      <div><span class="muted small">ADR</span><br>${fmtMoney(st.kpi.adr)}</div>
      <div><span class="muted small">RevPAR</span><br>${fmtMoney(st.kpi.revpar)}</div>
      <div><span class="muted small">Notti vendute</span><br>${st.kpi.soldNights}</div>
      <div><span class="muted small">IBAN</span><br><span class="mono small">${esc(st.owner.iban)}</span></div>
      <div><span class="muted small">Stato</span><br>${paid ? badge('Liquidato', 'ok') : badge('Da liquidare', 'warn')}</div>
    </div>

    <h4>Dettaglio prenotazioni</h4>
    ${table([
      { label: 'Codice', render: (l) => esc(l.code) },
      { label: 'Unità', render: (l) => esc(byId('units', l.unitId)?.name) },
      { label: 'Soggiorno', render: (l) => `${fmtDate(l.checkIn)} → ${fmtDate(l.checkOut)}` },
      { label: 'Canale', render: (l) => esc(byId('channels', l.channelId)?.name || 'Diretto') },
      { label: 'Lordo', align: 'right', render: (l) => fmtMoney(l.gross) },
      { label: 'Comm. OTA', align: 'right', render: (l) => fmtMoney(l.otaCommission) },
      { label: 'Fee gestione', align: 'right', render: (l) => fmtMoney(l.mgmtFee) },
      { label: 'Netto', align: 'right', render: (l) => `<b>${fmtMoney(l.net)}</b>` },
    ], st.lines, { empty: 'Nessuna prenotazione nel mese' })}

    <h4>Spese</h4>
    ${table([
      { label: 'Data', render: (e) => fmtDate(e.date) },
      { label: 'Struttura', render: (e) => esc(byId('properties', e.propertyId)?.name) },
      { label: 'Categoria', render: (e) => badge(e.category, 'neutral') },
      { label: 'Nota', render: (e) => esc(e.note) },
      { label: 'Importo', align: 'right', render: (e) => fmtMoney(e.amount) },
    ], st.expenses, { empty: 'Nessuna spesa' })}

    <div class="btnRow">
      <button class="btn ghost" id="exportOne">⭳ Esporta CSV</button>
      ${can('finance.edit') ? `<button class="btn ghost" id="markPaid">Segna come liquidato</button>` : ''}
      ${can('settings.edit') ? `<button class="btn ghost" id="editOwner">Contratto e commissione</button>` : ''}
    </div>
  `);
}

function ownerModal(owner, onDone) {
  modal({
    title: `Contratto — ${owner.name}`,
    body: `<form id="of" class="formGrid">
      ${field('Nome', input('name', owner.name))}
      ${field('Email', input('email', owner.email))}
      ${field('Telefono', input('phone', owner.phone))}
      ${field('Commissione di gestione %', input('commissionPct', owner.commissionPct, 'number', 'step="0.5"'))}
      ${field('IBAN', input('iban', owner.iban))}
      ${field('Partita IVA', input('vat', owner.vat))}
    </form>
    <p class="muted small">La commissione personalizzata viene applicata automaticamente al calcolo dei compensi negli owner statement.</p>`,
    actions: [{ label: 'Annulla', kind: 'ghost' }, { label: 'Salva', kind: 'primary', onClick: (r) => {
      const d = formData(r.querySelector('#of'));
      update((st) => { Object.assign(st.owners.find((x) => x.id === owner.id), { ...d, commissionPct: Number(d.commissionPct) }); }, 'owner');
      toast('Contratto proprietario aggiornato');
      onDone();
    } }],
  });
}
