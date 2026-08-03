import { getState, byId, update, visibleUnitIds, can, log, currentUser } from '../store.js';
import { syncTasks } from '../engine/automation.js';
import { card, table, badge, kpi, toast, modal, field, input, select, textarea, formData, statusBadge, avatar, confirmDialog } from '../ui.js';
import { esc, fmtMoney, fmtDate, toISO, addDays, diffDays, uid, timeAgo, sum } from '../util.js';

let tab = 'tasks';
let tFilter = { when: 'week', status: '', assignee: '' };

export function render(mount) {
  const s = getState();
  const units = visibleUnitIds();
  const t = toISO(new Date());
  const tasks = s.tasks.filter((x) => units.includes(x.unitId));
  const open = tasks.filter((x) => x.status !== 'done');
  const late = open.filter((x) => x.due < t);

  mount.innerHTML = `
  <div class="pageHead">
    <div><h1>Operations</h1><p class="muted">Task automatici dalle prenotazioni, fornitori, serrature smart e self check-in.</p></div>
    <div class="pageActions">
      <button class="btn ghost" id="resync">⟳ Rigenera task</button>
      ${can('tasks.edit') ? '<button class="btn primary" id="newTask">+ Task</button>' : ''}
    </div>
  </div>

  <div class="kpiRow">
    ${kpi('Task aperti', open.length, `${late.length} in ritardo`)}
    ${kpi('Oggi', tasks.filter((x) => x.due === t).length, 'in programma')}
    ${kpi('Costo pulizie 30gg', fmtMoney(sum(tasks.filter((x) => x.type === 'Pulizie' && x.due >= addDays(t, -30) && x.due <= t), (x) => x.cost || 0)))}
    ${kpi('Serrature online', s.locks.filter((l) => l.online).length + '/' + s.locks.length, s.locks.filter((l) => l.battery < 25).length + ' con batteria bassa')}
  </div>

  <div class="tabs" id="tabs">
    ${[['tasks', 'Task'], ['board', 'Board per giorno'], ['vendors', 'Fornitori'], ['locks', 'Smart lock & self check-in']].map(([v, l]) =>
      `<button class="tab ${tab === v ? 'active' : ''}" data-tab="${v}">${l}</button>`).join('')}
  </div>
  <div id="tabBody"></div>
  `;

  mount.querySelector('#tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; render(mount); } };
  mount.querySelector('#resync').onclick = () => {
    const r = syncTasks();
    toast(`${r.created} creati · ${r.moved} riprogrammati · ${r.removed} rimossi`);
    render(mount);
  };
  mount.querySelector('#newTask')?.addEventListener('click', () => taskModal(null, () => render(mount)));

  const body = mount.querySelector('#tabBody');
  if (tab === 'tasks') tasksView(body, mount, tasks);
  else if (tab === 'board') boardView(body, mount, tasks);
  else if (tab === 'vendors') vendorsView(body, mount);
  else locksView(body, mount);
}

function tasksView(body, mount, tasks) {
  const s = getState();
  const t = toISO(new Date());
  let rows = [...tasks];
  if (tFilter.when === 'week') rows = rows.filter((x) => x.due >= addDays(t, -3) && x.due <= addDays(t, 7));
  else if (tFilter.when === 'today') rows = rows.filter((x) => x.due === t);
  else if (tFilter.when === 'late') rows = rows.filter((x) => x.due < t && x.status !== 'done');
  if (tFilter.status) rows = rows.filter((x) => x.status === tFilter.status);
  if (tFilter.assignee) rows = rows.filter((x) => x.assigneeId === tFilter.assignee || x.vendorId === tFilter.assignee);
  rows.sort((a, b) => a.due.localeCompare(b.due));

  body.innerHTML = `
  <div class="toolbar">
    <select class="inp slim" id="fWhen">${[['week', 'Settimana'], ['today', 'Oggi'], ['late', 'In ritardo'], ['all', 'Tutti']].map(([v, l]) => `<option value="${v}" ${tFilter.when === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <select class="inp slim" id="fStatus"><option value="">Tutti gli stati</option>${[['todo', 'Da fare'], ['in_progress', 'In corso'], ['done', 'Fatti']].map(([v, l]) => `<option value="${v}" ${tFilter.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <select class="inp slim" id="fAss"><option value="">Tutti gli assegnatari</option>
      ${s.users.map((u) => `<option value="${u.id}" ${tFilter.assignee === u.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}
      ${s.vendors.map((v) => `<option value="${v.id}" ${tFilter.assignee === v.id ? 'selected' : ''}>${esc(v.name)} (fornitore)</option>`).join('')}
    </select>
  </div>
  ${card(`${rows.length} task`, table([
    { label: 'Scadenza', render: (x) => `${fmtDate(x.due)} <span class="muted small">${esc(x.dueTime || '')}</span>${x.due < t && x.status !== 'done' ? ' ' + badge('in ritardo', 'danger') : ''}` },
    { label: 'Task', render: (x) => `<b>${esc(x.title)}</b>${x.auto ? ' ' + badge('auto', 'info') : ''}${x.movedAt ? ' ' + badge('riprogrammato', 'warn') : ''}` },
    { label: 'Unità', render: (x) => `${esc(byId('units', x.unitId)?.name || '—')}<br><span class="muted small">${esc(byId('properties', x.propertyId)?.name || '')}</span>` },
    { label: 'Prenotazione', render: (x) => x.bookingId ? esc(byId('bookings', x.bookingId)?.code || '—') : '—' },
    { label: 'Assegnato', render: (x) => { const u = byId('users', x.assigneeId), v = byId('vendors', x.vendorId); return u ? `${avatar(u.name)} ${esc(u.name)}` : v ? `🏢 ${esc(v.name)}` : '<span class="muted">non assegnato</span>'; } },
    { label: 'Stato', render: (x) => statusBadge(x.status) },
    { label: '', render: (x) => can('tasks.edit') ? `<button class="btn tiny ghost" data-edit="${x.id}">Apri</button> ${x.status !== 'done' ? `<button class="btn tiny primary" data-done="${x.id}">✓</button>` : ''}` : '' },
  ], rows.slice(0, 80), { empty: 'Nessun task' }))}
  `;

  body.querySelector('#fWhen').onchange = (e) => { tFilter.when = e.target.value; render(mount); };
  body.querySelector('#fStatus').onchange = (e) => { tFilter.status = e.target.value; render(mount); };
  body.querySelector('#fAss').onchange = (e) => { tFilter.assignee = e.target.value; render(mount); };
  body.addEventListener('click', (e) => {
    const d = e.target.closest('[data-done]');
    if (d) {
      update((st) => { const x = st.tasks.find((y) => y.id === d.dataset.done); x.status = 'done'; x.doneAt = Date.now(); x.doneBy = currentUser().id; }, 'task-done');
      toast('Task completato');
      return render(mount);
    }
    const ed = e.target.closest('[data-edit]');
    if (ed) taskModal(byId('tasks', ed.dataset.edit), () => render(mount));
  });
}

function boardView(body, mount, tasks) {
  const t = toISO(new Date());
  const days = [];
  for (let i = -1; i < 6; i++) days.push(addDays(t, i));
  body.innerHTML = `<div class="board">
    ${days.map((d) => {
      const list = tasks.filter((x) => x.due === d).sort((a, b) => (a.dueTime || '').localeCompare(b.dueTime || ''));
      return `<div class="boardCol">
        <div class="boardHead ${d === t ? 'today' : ''}">${fmtDate(d)}<span class="muted small">${list.length} task</span></div>
        ${list.map((x) => `<div class="boardCard ${x.status}" data-edit="${x.id}">
          <b>${esc(x.title)}</b>
          <span class="muted small">${esc(byId('units', x.unitId)?.name || '')}</span>
          <span class="muted small">${esc(x.dueTime || '')} · ${esc(byId('users', x.assigneeId)?.name || byId('vendors', x.vendorId)?.name || 'non assegnato')}</span>
          ${statusBadge(x.status)}
        </div>`).join('') || '<div class="muted small pad">—</div>'}
      </div>`;
    }).join('')}
  </div>`;
  body.addEventListener('click', (e) => {
    const c = e.target.closest('[data-edit]');
    if (c) taskModal(byId('tasks', c.dataset.edit), () => render(mount));
  });
}

function taskModal(task, onDone) {
  const s = getState();
  modal({
    title: task ? task.title : 'Nuovo task',
    body: `<form id="tf" class="formGrid">
      ${field('Titolo', input('title', task?.title || ''))}
      ${field('Tipo', select('type', ['Pulizie', 'Manutenzione', 'Check-in', 'Ispezione', 'Lavanderia', 'Altro'], task?.type || 'Pulizie'))}
      ${field('Unità', select('unitId', s.units.map((u) => ({ value: u.id, label: `${byId('properties', u.propertyId).name} · ${u.name}` })), task?.unitId))}
      ${field('Scadenza', input('due', task?.due || toISO(new Date()), 'date'))}
      ${field('Orario', input('dueTime', task?.dueTime || '10:00', 'time'))}
      ${field('Durata (min)', input('minutes', task?.minutes ?? 60, 'number'))}
      ${field('Assegna a', select('assigneeId', [{ value: '', label: '—' }, ...s.users.map((u) => ({ value: u.id, label: u.name }))], task?.assigneeId || ''))}
      ${field('Fornitore esterno', select('vendorId', [{ value: '', label: '—' }, ...s.vendors.map((v) => ({ value: v.id, label: `${v.name} (${v.type})` }))], task?.vendorId || ''))}
      ${field('Stato', select('status', [['todo', 'Da fare'], ['in_progress', 'In corso'], ['done', 'Fatto']].map(([v, l]) => ({ value: v, label: l })), task?.status || 'todo'))}
      ${field('Costo', input('cost', task?.cost ?? 0, 'number'))}
    </form>
    ${field('Note', textarea('notes', task?.notes || '', 3))}`,
    actions: [
      ...(task ? [{ label: 'Elimina', kind: 'danger', onClick: () => { update((st) => { st.tasks = st.tasks.filter((x) => x.id !== task.id); }, 'task-del'); toast('Task eliminato'); onDone(); } }] : []),
      { label: 'Annulla', kind: 'ghost' },
      { label: 'Salva', kind: 'primary', onClick: (r) => {
        const d = formData(r);
        const u = byId('units', d.unitId);
        update((st) => {
          if (task) Object.assign(st.tasks.find((x) => x.id === task.id), { ...d, minutes: +d.minutes, cost: +d.cost, propertyId: u.propertyId, assigneeId: d.assigneeId || null, vendorId: d.vendorId || null });
          else st.tasks.push({ id: uid('tsk'), ...d, minutes: +d.minutes, cost: +d.cost, propertyId: u.propertyId, assigneeId: d.assigneeId || null, vendorId: d.vendorId || null, auto: false, bookingId: null });
        }, 'task-save');
        toast('Task salvato');
        onDone();
      } },
    ],
  });
}

function vendorsView(body, mount) {
  const s = getState();
  const t = toISO(new Date());
  body.innerHTML = card('Fornitori esterni', table([
    { label: 'Fornitore', render: (v) => `<b>${esc(v.name)}</b><br><span class="muted small">${esc(v.email)} · ${esc(v.phone)}</span>` },
    { label: 'Tipo', render: (v) => badge(v.type, 'neutral') },
    { label: 'Città', render: (v) => v.cities.map((c) => `<span class="chip small">${esc(c)}</span>`).join(' ') },
    { label: 'Task 30gg', align: 'right', render: (v) => s.tasks.filter((x) => x.vendorId === v.id && x.due >= addDays(t, -30)).length },
    { label: 'Costo 30gg', align: 'right', render: (v) => fmtMoney(sum(s.tasks.filter((x) => x.vendorId === v.id && x.due >= addDays(t, -30)), (x) => x.cost || 0)) },
  ], s.vendors)) + card('Integrazioni operative', `
    <div class="cardsGrid">
      ${s.integrations.filter((i) => ['Operations', 'Smart home', 'Smart lock'].includes(i.category)).map((i) => `
        <div class="miniCard"><b>${esc(i.name)}</b><span class="muted small">${esc(i.desc)}</span>${i.connected ? badge('Connesso', 'ok') : badge('Non connesso', 'neutral')}</div>`).join('')}
    </div>`);
}

function locksView(body, mount) {
  const s = getState();
  const t = toISO(new Date());
  body.innerHTML = card('Serrature smart', `
    <p class="muted small">Le serrature dei principali brand sono gestite dalla dashboard: apertura da remoto e codici temporanei generati sulla prenotazione, base del self check-in.</p>
    ${table([
      { label: 'Unità', render: (l) => `<b>${esc(byId('units', l.unitId)?.name)}</b><br><span class="muted small">${esc(byId('properties', byId('units', l.unitId).propertyId).name)}</span>` },
      { label: 'Brand', render: (l) => badge(l.brand, 'neutral') },
      { label: 'Stato', render: (l) => l.online ? badge('Online', 'ok') : badge('Offline', 'danger') },
      { label: 'Batteria', render: (l) => `<div class="battery"><span style="width:${l.battery}%;background:${l.battery < 25 ? 'var(--danger)' : 'var(--ok)'}"></span></div> ${l.battery}%` },
      { label: 'Serratura', render: (l) => badge(l.state === 'locked' ? 'Chiusa' : 'Aperta', l.state === 'locked' ? 'neutral' : 'warn') },
      { label: 'Codice attivo', render: (l) => `<span class="mono">${esc(l.currentCode)}</span><br><span class="muted small">${fmtDate(l.codeValidFrom)} → ${fmtDate(l.codeValidTo)}</span>` },
      { label: 'Ultimo evento', render: (l) => `<span class="muted small">${timeAgo(l.lastEvent)}</span>` },
      { label: '', render: (l) => `<button class="btn tiny ghost" data-toggle="${l.id}">${l.state === 'locked' ? 'Apri' : 'Chiudi'}</button> <button class="btn tiny ghost" data-code="${l.id}">Nuovo codice</button>` },
    ], s.locks)}
  `) + card('Self check-in', `
    <p class="muted small">Per ogni arrivo dei prossimi 7 giorni il sistema genera il codice, lo invia via WhatsApp/email il giorno stesso e lo revoca al check-out.</p>
    ${table([
      { label: 'Arrivo', render: (b) => fmtDate(b.checkIn) },
      { label: 'Ospite', render: (b) => esc(byId('guests', b.guestId)?.name) },
      { label: 'Unità', render: (b) => esc(byId('units', b.unitId)?.name) },
      { label: 'Serratura', render: (b) => { const l = s.locks.find((x) => x.unitId === b.unitId); return l ? esc(l.brand) : badge('Nessuna', 'warn'); } },
      { label: 'Documenti', render: (b) => b.idCollected ? badge('Raccolti', 'ok') : badge('Mancanti', 'warn') },
      { label: 'Contratto', render: (b) => s.contracts.some((c) => c.bookingId === b.id && c.status === 'signed') ? badge('Firmato', 'ok') : badge('No', 'neutral') },
      { label: '', render: (b) => `<button class="btn tiny ghost" data-send="${b.id}">Invia istruzioni</button>` },
    ], s.bookings.filter((b) => b.status !== 'cancelled' && b.checkIn >= t && b.checkIn <= addDays(t, 7)).sort((a, b) => a.checkIn.localeCompare(b.checkIn)))}
  `);

  body.addEventListener('click', (e) => {
    const tg = e.target.closest('[data-toggle]');
    if (tg) {
      update((st) => { const l = st.locks.find((x) => x.id === tg.dataset.toggle); l.state = l.state === 'locked' ? 'unlocked' : 'locked'; l.lastEvent = Date.now(); }, 'lock');
      toast('Comando inviato alla serratura');
      return render(mount);
    }
    const cd = e.target.closest('[data-code]');
    if (cd) {
      update((st) => {
        const l = st.locks.find((x) => x.id === cd.dataset.code);
        l.currentCode = String(Math.floor(Math.random() * 900000 + 100000));
        l.codeValidFrom = toISO(new Date()); l.codeValidTo = addDays(toISO(new Date()), 3);
        l.lastEvent = Date.now();
      }, 'lock-code');
      toast('Nuovo codice generato');
      return render(mount);
    }
    const sd = e.target.closest('[data-send]');
    if (sd) {
      const b = byId('bookings', sd.dataset.send);
      import('../engine/automation.js').then(async (m) => {
        const st = getState();
        let cnv = st.conversations.find((c) => c.bookingId === b.id);
        if (!cnv) {
          update((s2) => {
            s2.conversations.unshift({ id: uid('cnv'), guestId: b.guestId, bookingId: b.id, unitId: b.unitId, channel: 'whatsapp', messages: [], status: 'open', assignee: null, unread: false, snoozeUntil: null, internalNotes: [], lastAt: Date.now(), language: 'it', tags: [] });
          }, 'cnv');
          cnv = getState().conversations[0];
        }
        const tpl = st.templates.find((x) => x.id === 'tpl_code');
        m.sendMessage(cnv.id, m.renderTemplate(tpl.body, b), { auto: true, templateId: tpl.id, channel: 'whatsapp' });
        toast('Istruzioni di self check-in inviate via WhatsApp');
      });
    }
  });
}
