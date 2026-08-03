import { getState, byId, update, resetDemo, exportState, importState, currentUser, switchUser, can } from '../store.js';
import { PERMISSIONS, ROLE_PRESETS } from '../seed.js';
import { card, table, badge, toast, modal, drawer, field, input, select, checkbox, textarea, formData, statusBadge, confirmDialog, avatar } from '../ui.js';
import { esc, fmtDate, fmtDateTime, timeAgo, uid, download } from '../util.js';

let tab = 'utenti';

export function render(mount) {
  const s = getState();
  mount.innerHTML = `
  <div class="pageHead">
    <div><h1>Impostazioni</h1><p class="muted">Utenti e permessi granulari, azienda, API pubblica, webhook e integrazioni.</p></div>
  </div>
  <div class="tabs" id="tabs">
    ${[['utenti', 'Utenti e permessi'], ['azienda', 'Azienda'], ['automazioni', 'Automazioni e template'], ['api', 'API e webhook'], ['integrazioni', 'Integrazioni'], ['dati', 'Dati e demo']].map(([v, l]) =>
      `<button class="tab ${tab === v ? 'active' : ''}" data-tab="${v}">${l}</button>`).join('')}
  </div>
  <div id="tabBody"></div>`;

  mount.querySelector('#tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; render(mount); } };
  const body = mount.querySelector('#tabBody');
  if (tab === 'utenti') users(body, mount);
  else if (tab === 'azienda') company(body, mount);
  else if (tab === 'automazioni') automations(body, mount);
  else if (tab === 'api') api(body, mount);
  else if (tab === 'integrazioni') integrations(body, mount);
  else data(body, mount);
}

function users(body, mount) {
  const s = getState();
  const me = currentUser();
  body.innerHTML = card('Utenti e team', `
    <p class="muted small">Permessi differenziati per proprietario, addetto pulizie, property manager e contabile. Il ruolo assegna un preset, poi puoi rifinire i singoli permessi.</p>
    ${table([
      { label: 'Utente', render: (u) => `<div class="cellUser">${avatar(u.name)}<span><b>${esc(u.name)}</b><br><span class="muted small">${esc(u.email)}</span></span></div>` },
      { label: 'Ruolo', render: (u) => badge(u.role, u.role === 'admin' ? 'ok' : 'neutral') },
      { label: 'Permessi', render: (u) => u.role === 'admin' ? badge('tutti', 'ok') : `<span class="muted small">${(u.permissions || []).length} attivi</span>` },
      { label: 'Ambito', render: (u) => u.ownerId ? esc(byId('owners', u.ownerId)?.name) : 'Tutte le strutture' },
      { label: 'Stato', render: (u) => u.active ? badge('Attivo', 'ok') : badge('Sospeso', 'neutral') },
      { label: '', render: (u) => `${u.id === me.id ? badge('tu', 'info') : `<button class="btn tiny ghost" data-imp="${u.id}">Impersona</button>`}
        ${can('settings.edit') ? `<button class="btn tiny ghost" data-edit="${u.id}">Permessi</button>` : ''}` },
    ], s.users)}
    ${can('settings.edit') ? '<div class="btnRow"><button class="btn primary" id="newUser">+ Nuovo utente</button></div>' : ''}
  `);

  body.querySelectorAll('[data-imp]').forEach((el) => el.onclick = () => {
    switchUser(el.dataset.imp);
    toast(`Ora stai usando l'app come ${byId('users', el.dataset.imp).name}`);
    location.hash = '#/';
  });
  body.querySelectorAll('[data-edit]').forEach((el) => el.onclick = () => userDrawer(byId('users', el.dataset.edit), () => render(mount)));
  body.querySelector('#newUser')?.addEventListener('click', () => userDrawer(null, () => render(mount)));
}

function userDrawer(user, onDone) {
  const s = getState();
  drawer({
    title: user ? `Permessi — ${user.name}` : 'Nuovo utente',
    width: 560,
    body: `
      <form id="uf" class="formGrid">
        ${field('Nome', input('name', user?.name || ''))}
        ${field('Email', input('email', user?.email || ''))}
        ${field('Ruolo', select('role', Object.keys(ROLE_PRESETS), user?.role || 'manager'))}
        ${field('Proprietario collegato', select('ownerId', [{ value: '', label: '—' }, ...s.owners.map((o) => ({ value: o.id, label: o.name }))], user?.ownerId || ''))}
      </form>
      <div class="checkRow"><label class="check"><input type="checkbox" name="active" id="uActive" ${user ? (user.active ? 'checked' : '') : 'checked'}><span>Utente attivo</span></label></div>
      <h4>Permessi granulari</h4>
      <p class="muted small">Cambiando ruolo si applica il preset; qui puoi togliere o aggiungere singoli permessi.</p>
      <div class="permGrid" id="perms">
        ${PERMISSIONS.map((p) => `<label class="check"><input type="checkbox" data-perm="${p}" ${(user?.permissions || []).includes(p) ? 'checked' : ''}><span>${esc(p)}</span></label>`).join('')}
      </div>
      <div class="drawerFoot">
        <button class="btn ghost" id="uCancel">Annulla</button>
        <button class="btn primary" id="uSave">Salva</button>
      </div>`,
    onMount: (root, close) => {
      root.querySelector('[name=role]').onchange = (e) => {
        const preset = ROLE_PRESETS[e.target.value] || [];
        root.querySelectorAll('[data-perm]').forEach((c) => { c.checked = preset.includes(c.dataset.perm); });
      };
      root.querySelector('#uCancel').onclick = close;
      root.querySelector('#uSave').onclick = () => {
        const d = formData(root.querySelector('#uf'));
        const perms = [...root.querySelectorAll('[data-perm]')].filter((c) => c.checked).map((c) => c.dataset.perm);
        const active = root.querySelector('#uActive').checked;
        update((st) => {
          if (user) Object.assign(st.users.find((x) => x.id === user.id), { ...d, ownerId: d.ownerId || null, permissions: perms, active });
          else st.users.push({ id: uid('usr'), ...d, ownerId: d.ownerId || null, permissions: perms, active });
        }, 'user');
        toast('Utente salvato');
        close(); onDone();
      };
    },
  });
}

function company(body, mount) {
  const s = getState();
  body.innerHTML = card('Dati azienda e preferenze', `
    <form id="cf" class="formGrid">
      ${field('Ragione sociale', input('company', s.settings.company))}
      ${field('Valuta', select('currency', ['EUR', 'USD', 'GBP', 'CHF'], s.settings.currency))}
      ${field('Fuso orario', select('timezone', ['Europe/Rome', 'Europe/Madrid', 'Europe/London', 'UTC'], s.settings.timezone))}
      ${field('Lingua', select('locale', ['it-IT', 'en-GB', 'es-ES', 'de-DE'], s.settings.locale))}
      ${field('IVA %', input('vatRate', s.settings.vatRate, 'number'))}
      ${field('Piano di supporto', select('supportPlan', ['24/7 telefonico', 'Email 9-18', 'Priority manager dedicato'], s.settings.supportPlan))}
    </form>
    <div class="checkRow">
      ${checkbox('autoReplies', s.settings.autoReplies, 'Messaggistica automatica attiva')}
      ${checkbox('autoTasks', s.settings.autoTasks, 'Task automatici dalle prenotazioni')}
      ${checkbox('antiOverbooking', s.settings.antiOverbooking, 'Blocco anti-overbooking su tutti i canali')}
      ${checkbox('dynamicPricing', s.settings.dynamicPricing, 'Dynamic pricing')}
      ${checkbox('aiCohost', s.settings.aiCohost, 'AI CoHost abilitato')}
    </div>
    <div class="btnRow"><button class="btn primary" id="save">Salva</button></div>
  `);
  body.querySelector('#save').onclick = () => {
    const d = formData(body);
    update((st) => { Object.assign(st.settings, d, { vatRate: Number(d.vatRate) }); }, 'settings');
    toast('Impostazioni salvate');
    render(mount);
  };
}

function automations(body, mount) {
  const s = getState();
  const TRIGGERS = { booking_confirmed: 'Alla conferma', before_checkin: 'Prima del check-in', during_stay: 'Durante il soggiorno', before_checkout: 'Prima del check-out', after_checkout: 'Dopo il check-out' };
  body.innerHTML = card('Automazioni di messaggistica', table([
    { label: 'Nome', render: (a) => `<b>${esc(a.name)}</b>` },
    { label: 'Trigger', render: (a) => `${TRIGGERS[a.trigger]}${a.offsetDays ? ` · ${a.offsetDays} gg` : ''}` },
    { label: 'Template', render: (a) => esc(s.templates.find((t) => t.id === a.templateId)?.name || '—') },
    { label: 'Inviati', align: 'right', render: (a) => a.sent || 0 },
    { label: 'Stato', render: (a) => `<button class="btn tiny ${a.active ? 'ghost' : 'primary'}" data-atm="${a.id}">${a.active ? 'Attiva' : 'Off'}</button>` },
  ], s.automations)) + card('Template e traduzioni', table([
    { label: 'Nome', render: (t) => `<b>${esc(t.name)}</b>` },
    { label: 'Canale', render: (t) => badge(t.channelPref, 'neutral') + (t.whatsapp ? ' ' + badge('WhatsApp', 'ok') : '') },
    { label: 'Lingue', render: (t) => t.translations.map((l) => `<span class="chip small">${esc(l)}</span>`).join(' ') },
    { label: 'Anteprima', render: (t) => `<span class="muted small">${esc(t.body.slice(0, 80))}…</span>` },
    { label: '', render: (t) => `<button class="btn tiny ghost" data-tpl="${t.id}">Modifica</button>` },
  ], s.templates));

  body.querySelectorAll('[data-atm]').forEach((el) => el.onclick = () => {
    update((st) => { const a = st.automations.find((x) => x.id === el.dataset.atm); a.active = !a.active; }, 'automation');
    render(mount);
  });
  body.querySelectorAll('[data-tpl]').forEach((el) => el.onclick = () => {
    const t = s.templates.find((x) => x.id === el.dataset.tpl);
    modal({
      title: t.name,
      size: 'lg',
      body: `<form id="tf">
        ${field('Nome', input('name', t.name))}
        ${field('Oggetto', input('subject', t.subject))}
        ${field('Testo', textarea('body', t.body, 6))}
        ${field('Canale preferito', select('channelPref', ['auto', 'whatsapp', 'sms', 'email'], t.channelPref))}
      </form>
      <p class="muted small">Variabili: {{ospite}} {{struttura}} {{checkin}} {{checkout}} {{codice}} {{codice_serratura}} {{wifi}} {{indirizzo}} {{link_recensione}}</p>`,
      actions: [{ label: 'Annulla', kind: 'ghost' }, { label: 'Salva', kind: 'primary', onClick: (r) => {
        const d = formData(r.querySelector('#tf'));
        update((st) => { Object.assign(st.templates.find((x) => x.id === t.id), d); }, 'template');
        toast('Template salvato');
        render(mount);
      } }],
    });
  });
}

function api(body, mount) {
  const s = getState();
  body.innerHTML = card('API pubblica', `
    <p class="muted small">Open API REST + webhook per integrazioni custom. Autenticazione a chiave con scope per risorsa.</p>
    <pre class="code">GET  /v1/listings            → elenco unità e mapping canali
GET  /v1/calendar?unit=…     → disponibilità e tariffe per data
POST /v1/bookings            → crea prenotazione (valida anti-overbooking)
PATCH /v1/bookings/{id}      → modifica date, extra, stato
GET  /v1/owner-statements    → estratti conto per proprietario e mese
POST /v1/messages            → invia messaggio su canale ospite</pre>
    ${table([
      { label: 'Nome', render: (k) => esc(k.name) },
      { label: 'Chiave', render: (k) => `<span class="mono small">${esc(k.key.slice(0, 14))}…</span>` },
      { label: 'Scope', render: (k) => k.scopes.map((x) => `<span class="chip small">${esc(x)}</span>`).join(' ') },
      { label: 'Creata', render: (k) => fmtDate(new Date(k.createdAt).toISOString().slice(0, 10)) },
      { label: 'Ultimo uso', render: (k) => k.lastUsed ? timeAgo(k.lastUsed) : '—' },
      { label: '', render: (k) => `<button class="btn tiny ghost" data-revoke="${k.id}">Revoca</button>` },
    ], s.apiKeys)}
    <div class="btnRow"><button class="btn primary" id="newKey">+ Nuova chiave</button></div>
  `) + card('Webhook', table([
    { label: 'URL', render: (w) => `<span class="mono small">${esc(w.url)}</span>` },
    { label: 'Eventi', render: (w) => w.events.map((e) => `<span class="chip small">${esc(e)}</span>`).join(' ') },
    { label: 'Consegne', align: 'right', render: (w) => w.deliveries },
    { label: 'Ultimo stato', render: (w) => badge(w.lastStatus, w.lastStatus === 200 ? 'ok' : 'danger') },
    { label: 'Stato', render: (w) => `<button class="btn tiny ${w.active ? 'ghost' : 'primary'}" data-wh="${w.id}">${w.active ? 'Attivo' : 'Off'}</button>` },
    { label: '', render: (w) => `<button class="btn tiny ghost" data-test="${w.id}">Test</button>` },
  ], s.webhooks) + '<div class="btnRow"><button class="btn primary" id="newHook">+ Nuovo webhook</button></div>');

  body.querySelector('#newKey').onclick = () => {
    update((st) => { st.apiKeys.push({ id: uid('key'), name: 'Nuova integrazione', key: 'pk_live_' + Math.random().toString(36).slice(2, 18), scopes: ['bookings:read'], createdAt: Date.now(), lastUsed: null }); }, 'apikey');
    toast('Chiave creata');
    render(mount);
  };
  body.querySelectorAll('[data-revoke]').forEach((el) => el.onclick = () => {
    update((st) => { st.apiKeys = st.apiKeys.filter((k) => k.id !== el.dataset.revoke); }, 'apikey-del');
    toast('Chiave revocata');
    render(mount);
  });
  body.querySelector('#newHook').onclick = () => {
    modal({
      title: 'Nuovo webhook',
      body: `<form id="wf">${field('URL', input('url', 'https://'))}
        ${field('Eventi (separati da virgola)', input('events', 'booking.created,booking.updated'))}</form>`,
      actions: [{ label: 'Annulla', kind: 'ghost' }, { label: 'Crea', kind: 'primary', onClick: (r) => {
        const d = formData(r.querySelector('#wf'));
        update((st) => { st.webhooks.push({ id: uid('whk'), url: d.url, events: d.events.split(',').map((x) => x.trim()), active: true, lastStatus: null, deliveries: 0 }); }, 'webhook');
        toast('Webhook creato');
        render(mount);
      } }],
    });
  };
  body.querySelectorAll('[data-wh]').forEach((el) => el.onclick = () => {
    update((st) => { const w = st.webhooks.find((x) => x.id === el.dataset.wh); w.active = !w.active; }, 'webhook');
    render(mount);
  });
  body.querySelectorAll('[data-test]').forEach((el) => el.onclick = () => {
    update((st) => { const w = st.webhooks.find((x) => x.id === el.dataset.test); w.deliveries++; w.lastStatus = 200; }, 'webhook-test');
    toast('Evento di test consegnato (200)');
    render(mount);
  });
}

function integrations(body, mount) {
  const s = getState();
  const cats = [...new Set(s.integrations.map((i) => i.category))];
  body.innerHTML = cats.map((c) => card(c, `<div class="cardsGrid">
    ${s.integrations.filter((i) => i.category === c).map((i) => `
      <div class="miniCard ${i.connected ? 'sel' : ''}">
        <b>${esc(i.name)}</b><span class="muted small">${esc(i.desc)}</span>
        <button class="btn tiny ${i.connected ? 'ghost' : 'primary'}" data-int="${i.id}">${i.connected ? 'Disconnetti' : 'Connetti'}</button>
      </div>`).join('')}
  </div>`)).join('') + card('Ecosistema', `
    <p class="muted small">Oltre 200 tool di terze parti: serrature smart, pricing, assicurazioni, processori di pagamento, contabilità, più Zapier, Turno, Breezeway e Operto.</p>
    <div class="chipRow">${['Nuki', 'August', 'Yale', 'TTLock', 'Igloohome', 'Salto', 'PriceLabs', 'Wheelhouse', 'Beyond', 'Stripe', 'Adyen', 'QuickBooks', 'Xero', 'Zapier', 'Turno', 'Breezeway', 'Operto', 'Superhog', 'Chekin', 'Duve', 'Enso Connect'].map((x) => `<span class="chip">${esc(x)}</span>`).join('')}</div>
  `);

  body.querySelectorAll('[data-int]').forEach((el) => el.onclick = () => {
    update((st) => { const i = st.integrations.find((x) => x.id === el.dataset.int); i.connected = !i.connected; }, 'integration');
    toast('Integrazione aggiornata');
    render(mount);
  });
}

function data(body, mount) {
  const s = getState();
  body.innerHTML = card('Dati dell\'account', `
    <div class="metaGrid">
      <div><span class="muted small">Strutture</span><br><b>${s.properties.length}</b></div>
      <div><span class="muted small">Unità</span><br><b>${s.units.length}</b></div>
      <div><span class="muted small">Prenotazioni</span><br><b>${s.bookings.length}</b></div>
      <div><span class="muted small">Ospiti</span><br><b>${s.guests.length}</b></div>
      <div><span class="muted small">Conversazioni</span><br><b>${s.conversations.length}</b></div>
      <div><span class="muted small">Task</span><br><b>${s.tasks.length}</b></div>
    </div>
    <p class="muted small">Lo stato è salvato in locale nel browser (localStorage). Puoi esportarlo, reimportarlo o rigenerare il dataset demo.</p>
    <div class="btnRow">
      <button class="btn ghost" id="export">⭳ Esporta stato JSON</button>
      <button class="btn ghost" id="import">⭱ Importa stato</button>
      <button class="btn danger" id="reset">Rigenera dati demo</button>
    </div>
    <input type="file" id="file" accept="application/json" hidden>
  `);
  body.querySelector('#export').onclick = () => { download('pms-state.json', exportState(), 'application/json'); toast('Stato esportato'); };
  body.querySelector('#import').onclick = () => body.querySelector('#file').click();
  body.querySelector('#file').onchange = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => { try { importState(rd.result); toast('Stato importato'); render(mount); } catch (err) { toast('File non valido', 'danger'); } };
    rd.readAsText(f);
  };
  body.querySelector('#reset').onclick = () => {
    confirmDialog('Rigenerare i dati demo?', 'Tutte le modifiche locali verranno perse.', () => {
      resetDemo();
      toast('Dataset demo rigenerato');
      location.hash = '#/';
      location.reload();
    }, 'Rigenera');
  };
}
