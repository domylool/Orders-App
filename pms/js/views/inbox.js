import { getState, byId, update, visibleUnitIds, can, currentUser } from '../store.js';
import { aiReplySuggestions, smartRoute, sendMessage, renderTemplate, skipAutomation } from '../engine/automation.js';
import { card, table, badge, toast, modal, avatar, field, select, input, formData, statusBadge } from '../ui.js';
import { esc, fmtDate, timeAgo, toISO, addDays, fmtDateTime } from '../util.js';
import { navigate } from '../router.js';
import { openBooking } from './bookings.js';

let sel = null;
let filter = 'open';
let search = '';

const CH_ICON = { airbnb: '🅰️', booking: '🅱️', vrbo: '🌴', expedia: '✈️', email: '✉️', sms: '📱', whatsapp: '🟢', direct: '🌐', google: '🔵', marriott: '🏨' };

export function render(mount, params = {}) {
  const s = getState();
  const units = visibleUnitIds();
  let convs = s.conversations.filter((c) => !c.unitId || units.includes(c.unitId));

  const t = Date.now();
  if (filter === 'open') convs = convs.filter((c) => c.status === 'open' && (!c.snoozeUntil || c.snoozeUntil < t));
  else if (filter === 'unread') convs = convs.filter((c) => c.unread && c.status === 'open');
  else if (filter === 'mine') convs = convs.filter((c) => c.assignee === currentUser().id && c.status === 'open');
  else if (filter === 'snoozed') convs = convs.filter((c) => c.snoozeUntil && c.snoozeUntil > t);
  else if (filter === 'archived') convs = convs.filter((c) => c.status === 'archived');
  if (search) {
    const q = search.toLowerCase();
    convs = convs.filter((c) => (byId('guests', c.guestId)?.name || '').toLowerCase().includes(q) || c.messages.some((m) => m.text.toLowerCase().includes(q)));
  }
  convs.sort((a, b) => b.lastAt - a.lastAt);

  if (params.c) sel = params.c;
  if (!sel || !convs.some((c) => c.id === sel)) sel = convs[0]?.id || null;
  const conv = s.conversations.find((c) => c.id === sel);

  const counts = {
    open: s.conversations.filter((c) => c.status === 'open' && (!c.snoozeUntil || c.snoozeUntil < t)).length,
    unread: s.conversations.filter((c) => c.unread && c.status === 'open').length,
    mine: s.conversations.filter((c) => c.assignee === currentUser().id && c.status === 'open').length,
    snoozed: s.conversations.filter((c) => c.snoozeUntil && c.snoozeUntil > t).length,
    archived: s.conversations.filter((c) => c.status === 'archived').length,
  };

  mount.innerHTML = `
  <div class="pageHead">
    <div><h1>Inbox unificata</h1><p class="muted">Airbnb, Vrbo, Booking.com, email, SMS e WhatsApp in un unico posto, con automazioni, template e smart routing.</p></div>
    <div class="pageActions">
      <button class="btn ghost" id="tplBtn">📋 Template</button>
      <button class="btn ghost" id="autoBtn">⚡ Automazioni</button>
    </div>
  </div>

  <div class="inboxLayout">
    <aside class="convList">
      <div class="convFilters">
        ${[['open', 'Aperte'], ['unread', 'Non lette'], ['mine', 'Mie'], ['snoozed', 'Snooze'], ['archived', 'Archivio']].map(([v, l]) =>
          `<button class="pill ${filter === v ? 'active' : ''}" data-f="${v}">${l} <span class="pillCount">${counts[v]}</span></button>`).join('')}
      </div>
      <input class="inp slim" id="cSearch" placeholder="Cerca conversazioni" value="${esc(search)}">
      <div class="convScroll">
        ${convs.map((c) => {
          const g = byId('guests', c.guestId);
          const last = c.messages[c.messages.length - 1];
          const b = s.bookings.find((x) => x.id === c.bookingId);
          return `<button class="convItem ${c.id === sel ? 'active' : ''} ${c.unread ? 'unread' : ''}" data-c="${c.id}">
            ${avatar(g?.name)}
            <div class="convMeta">
              <div class="convTop"><b>${esc(g?.name || 'Ospite')}</b><span class="muted small">${timeAgo(c.lastAt)}</span></div>
              <div class="convSub">${CH_ICON[c.channel] || '💬'} ${esc(byId('units', c.unitId)?.name || '')}${b ? ` · ${fmtDate(b.checkIn)}` : ''}</div>
              <div class="convPrev">${esc((last?.text || '').slice(0, 70))}</div>
            </div>
            ${c.unread ? '<span class="unreadDot"></span>' : ''}
          </button>`;
        }).join('') || '<p class="muted pad">Nessuna conversazione.</p>'}
      </div>
    </aside>

    <section class="thread">${conv ? renderThread(conv) : '<div class="pad muted">Seleziona una conversazione</div>'}</section>
  </div>
  `;

  mount.querySelectorAll('[data-f]').forEach((el) => el.onclick = () => { filter = el.dataset.f; sel = null; render(mount); });
  mount.querySelector('#cSearch').oninput = (e) => { search = e.target.value; render(mount); mount.querySelector('#cSearch').focus(); };
  mount.querySelectorAll('[data-c]').forEach((el) => el.onclick = () => {
    sel = el.dataset.c;
    update((st) => { const c = st.conversations.find((x) => x.id === sel); if (c) c.unread = false; }, 'read');
    render(mount);
  });
  mount.querySelector('#tplBtn').onclick = () => templatesModal(mount);
  mount.querySelector('#autoBtn').onclick = () => automationsModal(mount);

  if (conv) wireThread(mount, conv);
  const sc = mount.querySelector('.msgScroll');
  if (sc) sc.scrollTop = sc.scrollHeight;
}

function renderThread(c) {
  const s = getState();
  const g = byId('guests', c.guestId);
  const b = s.bookings.find((x) => x.id === c.bookingId);
  const u = byId('units', c.unitId);
  const sugg = aiReplySuggestions(c.id);

  return `
    <header class="threadHead">
      ${avatar(g?.name)}
      <div class="grow">
        <b>${esc(g?.name)}</b> <span class="muted small">${CH_ICON[c.channel] || ''} ${esc(c.channel)} · ${esc(g?.language || 'it')}</span>
        <div class="muted small">${u ? esc(u.name) : ''}${b ? ` · ${b.code} · ${fmtDate(b.checkIn)} → ${fmtDate(b.checkOut)} · ${statusBadge(b.status)}` : ''}</div>
      </div>
      <div class="threadActions">
        ${b ? `<button class="btn tiny ghost" id="openBk">Prenotazione</button>` : ''}
        <button class="btn tiny ghost" id="assign">Assegna</button>
        <button class="btn tiny ghost" id="route">🤖 Smart routing</button>
        <button class="btn tiny ghost" id="snooze">😴 Snooze</button>
        <button class="btn tiny ghost" id="unread">Non letta</button>
        <button class="btn tiny ghost" id="archive">${c.status === 'archived' ? 'Ripristina' : 'Archivia'}</button>
      </div>
    </header>

    ${c.assignee ? `<div class="assignBar">Assegnata a <b>${esc(byId('users', c.assignee)?.name)}</b>${c.snoozeUntil && c.snoozeUntil > Date.now() ? ` · in snooze fino a ${fmtDateTime(c.snoozeUntil)}` : ''}</div>` : ''}

    <div class="msgScroll">
      ${c.messages.map((m) => `
        <div class="msg ${m.from === 'host' ? 'out' : 'in'}">
          <div class="bubble">
            ${esc(m.text)}
            <div class="msgMeta">${timeAgo(m.at)}${m.auto ? ' · <span class="autoTag">automatico</span>' : ''}${m.channel ? ` · ${esc(m.channel)}` : ''}</div>
          </div>
        </div>`).join('')}
      ${(c.internalNotes || []).map((n) => `<div class="msg note"><div class="bubble">🔒 <b>${esc(byId('users', n.by)?.name || 'Team')}</b>: ${esc(n.text)}<div class="msgMeta">nota interna · ${timeAgo(n.at)}</div></div></div>`).join('')}
    </div>

    <div class="aiRow">
      <span class="muted small">AI Replies</span>
      ${sugg.map((sg, i) => `<button class="aiChip" data-ai="${i}" title="${esc(sg.text)}">${esc(sg.label)} · ${Math.round(sg.confidence * 100)}%</button>`).join('')}
    </div>

    <form class="composer" id="composer">
      <select class="inp slim chSel" name="channel">
        ${['auto', 'whatsapp', 'sms', 'email', c.channel].filter((v, i, a) => a.indexOf(v) === i).map((v) => `<option value="${v}">${v === 'auto' ? 'Canale automatico' : v}</option>`).join('')}
      </select>
      <textarea class="inp" name="text" rows="3" placeholder="Scrivi una risposta… (⌘/Ctrl+Invio per inviare)"></textarea>
      <div class="composerActions">
        <button type="button" class="btn tiny ghost" id="useTpl">Template</button>
        <button type="button" class="btn tiny ghost" id="addNote">Nota interna</button>
        <span class="grow"></span>
        <button class="btn primary" type="submit" ${can('inbox.send') ? '' : 'disabled'}>Invia</button>
      </div>
    </form>
  `;
}

function wireThread(mount, c) {
  const s = getState();
  const sugg = aiReplySuggestions(c.id);
  const ta = mount.querySelector('.composer textarea');

  mount.querySelectorAll('[data-ai]').forEach((el) => el.onclick = () => {
    ta.value = sugg[Number(el.dataset.ai)].text;
    ta.focus();
  });

  mount.querySelector('#composer').onsubmit = (e) => {
    e.preventDefault();
    const d = formData(e.target);
    if (!d.text.trim()) return;
    sendMessage(c.id, d.text.trim(), { channel: d.channel === 'auto' ? null : d.channel });
    toast('Messaggio inviato');
    render(mount);
  };
  ta.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') mount.querySelector('#composer').requestSubmit();
  });

  mount.querySelector('#addNote').onclick = () => {
    const text = ta.value.trim();
    if (!text) return toast('Scrivi prima il testo della nota', 'warn');
    update((st) => {
      const cc = st.conversations.find((x) => x.id === c.id);
      cc.internalNotes = cc.internalNotes || [];
      cc.internalNotes.push({ at: Date.now(), by: currentUser().id, text });
    }, 'note');
    toast('Nota interna aggiunta');
    render(mount);
  };

  mount.querySelector('#useTpl').onclick = () => {
    const b = s.bookings.find((x) => x.id === c.bookingId);
    modal({
      title: 'Inserisci template',
      body: `<form id="tf">${field('Template', select('id', s.templates.map((t) => ({ value: t.id, label: t.name + (t.whatsapp ? ' · WhatsApp' : '') })), s.templates[0].id))}
        ${field('Lingua', select('lang', ['it', 'en', 'de', 'fr', 'es'], byId('guests', c.guestId)?.language || 'it'))}</form>
        <p class="muted small">I template WhatsApp includono le traduzioni approvate; le variabili vengono risolte sulla prenotazione.</p>`,
      actions: [{ label: 'Annulla', kind: 'ghost' }, { label: 'Inserisci', kind: 'primary', onClick: (r) => {
        const d = formData(r.querySelector('#tf'));
        const tpl = s.templates.find((t) => t.id === d.id);
        ta.value = b ? renderTemplate(tpl.body, b) : tpl.body;
      } }],
    });
  };

  mount.querySelector('#assign').onclick = () => {
    modal({
      title: 'Assegna conversazione',
      body: `<form id="af">${field('Assegna a', select('u', [{ value: '', label: 'Nessuno' }, ...s.users.filter((u) => u.active).map((u) => ({ value: u.id, label: `${u.name} (${u.role})` }))], c.assignee || ''))}</form>`,
      actions: [{ label: 'Annulla', kind: 'ghost' }, { label: 'Assegna', kind: 'primary', onClick: (r) => {
        const d = formData(r.querySelector('#af'));
        update((st) => { st.conversations.find((x) => x.id === c.id).assignee = d.u || null; }, 'assign');
        toast('Conversazione assegnata');
        render(mount);
      } }],
    });
  };

  mount.querySelector('#route').onclick = () => {
    const r = smartRoute(c.id);
    toast(r?.user ? `Instradata a ${r.user.name} — ${r.reason}` : 'Nessuna regola applicabile');
    render(mount);
  };

  mount.querySelector('#snooze').onclick = () => {
    modal({
      title: 'Snooze conversazione',
      body: `<form id="sf">${field('Riprendi tra', select('h', [
        { value: '3', label: '3 ore' }, { value: '24', label: 'Domani' }, { value: '72', label: '3 giorni' }, { value: '168', label: '1 settimana' },
      ], '24'))}</form>`,
      actions: [{ label: 'Annulla', kind: 'ghost' }, { label: 'Snooze', kind: 'primary', onClick: (r) => {
        const d = formData(r.querySelector('#sf'));
        update((st) => { st.conversations.find((x) => x.id === c.id).snoozeUntil = Date.now() + Number(d.h) * 3600000; }, 'snooze');
        toast('Conversazione in snooze');
        sel = null; render(mount);
      } }],
    });
  };

  mount.querySelector('#unread').onclick = () => {
    update((st) => { st.conversations.find((x) => x.id === c.id).unread = true; }, 'unread');
    toast('Segnata come non letta');
    render(mount);
  };

  mount.querySelector('#archive').onclick = () => {
    update((st) => {
      const cc = st.conversations.find((x) => x.id === c.id);
      cc.status = cc.status === 'archived' ? 'open' : 'archived';
    }, 'archive');
    sel = null; render(mount);
  };

  mount.querySelector('#openBk')?.addEventListener('click', () => openBooking(c.bookingId, () => render(mount)));
}

function templatesModal(mount) {
  const s = getState();
  modal({
    title: 'Libreria template',
    size: 'lg',
    body: table([
      { label: 'Nome', render: (t) => `<b>${esc(t.name)}</b>` },
      { label: 'Canale', render: (t) => badge(t.channelPref, 'neutral') + (t.whatsapp ? ' ' + badge('WhatsApp', 'ok') : '') },
      { label: 'Traduzioni', render: (t) => t.translations.map((l) => `<span class="chip small">${l}</span>`).join(' ') },
      { label: 'Testo', render: (t) => `<span class="muted small">${esc(t.body.slice(0, 90))}…</span>` },
    ], s.templates),
    actions: [{ label: 'Chiudi', kind: 'primary' }],
  });
}

function automationsModal(mount) {
  const s = getState();
  const TRIGGERS = {
    booking_confirmed: 'Alla conferma', before_checkin: 'Prima del check-in', during_stay: 'Durante il soggiorno',
    before_checkout: 'Prima del check-out', after_checkout: 'Dopo il check-out',
  };
  modal({
    title: 'Messaggistica automatica',
    size: 'lg',
    body: table([
      { label: 'Automazione', render: (a) => `<b>${esc(a.name)}</b>` },
      { label: 'Trigger', render: (a) => `${TRIGGERS[a.trigger]}${a.offsetDays ? ` · ${a.offsetDays} gg` : ''}` },
      { label: 'Template', render: (a) => esc(s.templates.find((t) => t.id === a.templateId)?.name || '—') },
      { label: 'Inviati', align: 'right', render: (a) => a.sent || 0 },
      { label: 'Stato', render: (a) => `<button class="btn tiny ${a.active ? 'ghost' : 'primary'}" data-atm="${a.id}">${a.active ? 'Attiva' : 'Disattivata'}</button>` },
    ], s.automations) + '<p class="muted small">Le automazioni coprono i messaggi di routine; puoi bloccarle o riprogrammarle sulla singola prenotazione.</p>',
    actions: [{ label: 'Chiudi', kind: 'primary' }],
    onMount: (root) => {
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-atm]');
        if (!b) return;
        update((st) => { const a = st.automations.find((x) => x.id === b.dataset.atm); a.active = !a.active; }, 'automation');
        toast('Automazione aggiornata');
        automationsModal(mount);
      });
    },
  });
}
