import { getState, byId, update, visibleUnitIds, can, log } from '../store.js';
import { validateAll, validateListing, enqueue, enqueueAll, queueStats, retryFailed, pump, ingestBooking, simulateRace, pullICal, exportICal } from '../engine/sync.js';
import { channelMix } from '../engine/metrics.js';
import { card, table, badge, kpi, toast, modal, drawer, statusBadge, field, input, select, checkbox, formData, progress } from '../ui.js';
import { esc, fmtMoney, fmtPct, fmtNum, timeAgo, toISO, addDays, download } from '../util.js';

let tab = 'mapping';

export function render(mount) {
  const s = getState();
  validateAll();
  const units = visibleUnitIds();
  const q = queueStats();
  const mix = channelMix(addDays(toISO(new Date()), -90), addDays(toISO(new Date()), 1), units);

  const errors = [];
  for (const u of s.units.filter((x) => units.includes(x.id))) {
    for (const [cid, l] of Object.entries(u.listings)) {
      if ((l.errors || []).length) errors.push({ unit: u, channelId: cid, errors: l.errors });
    }
  }

  mount.innerHTML = `
  <div class="pageHead">
    <div><h1>Channel manager</h1><p class="muted">Pubblica una volta, sincronizza ovunque: tariffe, disponibilità, restrizioni, contenuti, foto ed extra.</p></div>
    <div class="pageActions">
      <button class="btn ghost" id="simIn">↓ Simula prenotazione in arrivo</button>
      <button class="btn ghost" id="raceTest">🛡 Test anti-overbooking</button>
      ${can('channels.edit') ? '<button class="btn primary" id="pushAll">⟳ Sincronizza tutto</button>' : ''}
    </div>
  </div>

  <div class="kpiRow">
    ${kpi('Canali connessi', s.channels.filter((c) => c.connected).length + '/' + s.channels.length, s.channels.filter((c) => c.type === 'api' && c.connected).length + ' API dirette bidirezionali')}
    ${kpi('Annunci live', fmtNum(countStatus(s, units, 'live')), countStatus(s, units, 'draft') + ' bozze · ' + countStatus(s, units, 'error') + ' in errore')}
    ${kpi('Coda di sync', fmtNum(q.queued + q.retry), `${q.done} completati · ${q.failed} falliti`)}
    ${kpi('Errori di mapping', fmtNum(errors.length), 'campi obbligatori mancanti')}
    ${kpi('Ricavi 90gg per canale', fmtMoney(mix.reduce((a, b) => a + b.revenue, 0)), mix.slice(0, 2).map((m) => m.name).join(' · '))}
  </div>

  <div class="tabs" id="tabs">
    ${['mapping', 'canali', 'coda', 'log', 'ical'].map((t) => `<button class="tab ${tab === t ? 'active' : ''}" data-tab="${t}">${tabLabel(t)}</button>`).join('')}
  </div>
  <div id="tabBody"></div>
  `;

  mount.querySelector('#tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    tab = b.dataset.tab;
    render(mount);
  });

  mount.querySelector('#pushAll')?.addEventListener('click', () => {
    const n = ['rates', 'availability', 'restrictions', 'content'].reduce((a, k) => a + enqueueAll(k, units), 0);
    toast(`${n} job accodati verso i canali connessi`);
    log('sync', `Push completo accodato: ${n} job`);
    tab = 'coda'; render(mount);
  });
  mount.querySelector('#simIn')?.addEventListener('click', () => {
    const r = ingestBooking();
    toast(r.ok ? `Prenotazione ${r.booking.code} da ${byId('channels', r.booking.channelId).name}` : r.message, r.ok ? 'ok' : 'warn');
    render(mount);
  });
  mount.querySelector('#raceTest')?.addEventListener('click', () => {
    const r = simulateRace();
    modal({
      title: 'Test anti-overbooking',
      body: `<p>Unità <b>${esc(r.unit.name)}</b>, periodo <b>${r.checkIn} → ${r.checkOut}</b>.</p>
        <p>${r.first ? `Prima prenotazione accettata: <b>${esc(r.first.code)}</b> (Airbnb).` : 'Periodo già occupato.'}</p>
        <p class="${r.blocked ? 'pos' : 'neg'}"><b>${r.blocked ? 'Seconda richiesta bloccata' : 'Nessun blocco'}</b> — ${esc(r.reason)}</p>
        <p class="muted small">Il blocco viene propagato a tutti i canali collegati appena la disponibilità cambia.</p>`,
      actions: [{ label: 'Chiudi', kind: 'primary' }],
    });
    render(mount);
  });

  const body = mount.querySelector('#tabBody');
  if (tab === 'mapping') renderMapping(body, mount, units, errors);
  else if (tab === 'canali') renderChannels(body, mount, mix);
  else if (tab === 'coda') renderQueue(body, mount);
  else if (tab === 'log') renderLog(body);
  else renderICal(body, mount, units);
}

function tabLabel(t) {
  return { mapping: 'Mappatura annunci', canali: 'Canali & marketplace', coda: 'Coda di sincronizzazione', log: 'Log', ical: 'iCal' }[t];
}

function countStatus(s, units, st) {
  let n = 0;
  for (const u of s.units.filter((x) => units.includes(x.id))) {
    for (const l of Object.values(u.listings)) if (l.status === st) n++;
  }
  return n;
}

// ---------- matrice di mappatura ----------
function renderMapping(body, mount, units, errors) {
  const s = getState();
  const chans = s.channels.filter((c) => c.connected && c.id !== 'ical-generic');
  const us = s.units.filter((u) => units.includes(u.id));

  body.innerHTML = card('Matrice annunci ↔ canali', `
    <p class="muted small">Ogni cella è la pubblicazione di un'unità su un canale. Clicca per aprire il mapping, correggere i campi obbligatori e forzare un push.</p>
    <div class="tableWrap">
      <table class="tbl matrix">
        <thead><tr><th>Unità</th>${chans.map((c) => `<th title="${esc(c.name)}"><span class="chDot" style="background:${c.color}"></span>${esc(c.short)}</th>`).join('')}<th>Azioni</th></tr></thead>
        <tbody>
          ${us.map((u) => `<tr>
            <td><b>${esc(u.name)}</b><br><span class="muted small">${esc(byId('properties', u.propertyId).name)} · ${esc(byId('properties', u.propertyId).city)}</span></td>
            ${chans.map((c) => {
              const l = u.listings[c.id] || { status: 'off' };
              const cls = l.status === 'live' ? 'ok' : l.status === 'draft' ? 'warn' : l.status === 'error' ? 'err' : 'off';
              const title = l.status === 'error' ? (l.errors || []).map((e) => e.message).join('\n') : l.externalId || l.status;
              return `<td class="cell"><button class="mapCell ${cls}" data-unit="${u.id}" data-ch="${c.id}" title="${esc(title)}">${l.status === 'live' ? '●' : l.status === 'draft' ? '◐' : l.status === 'error' ? '!' : '○'}</button></td>`;
            }).join('')}
            <td><button class="btn tiny ghost" data-push="${u.id}">⟳ Push</button></td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>
    <div class="legendInline">
      <span><b class="dotOk">●</b> live</span><span><b class="dotWarn">◐</b> bozza</span>
      <span><b class="dotErr">!</b> errore mapping</span><span><b class="dotOff">○</b> non pubblicato</span>
    </div>
  `) + (errors.length ? card(`Errori di validazione (${errors.length})`, table([
    { label: 'Unità', render: (e) => esc(e.unit.name) },
    { label: 'Canale', render: (e) => esc(byId('channels', e.channelId)?.name) },
    { label: 'Campi mancanti', render: (e) => e.errors.map((x) => `<span class="badge b-danger">${esc(x.message)}</span>`).join(' ') },
    { label: '', render: (e) => `<button class="btn tiny primary" data-fix="${e.unit.id}|${e.channelId}">Correggi</button>` },
  ], errors)) : '');

  body.addEventListener('click', (e) => {
    const cell = e.target.closest('[data-unit][data-ch]');
    if (cell) return openMapping(cell.dataset.unit, cell.dataset.ch, mount);
    const push = e.target.closest('[data-push]');
    if (push) {
      const n = ['rates', 'availability', 'restrictions', 'content'].reduce((a, k) => a + enqueue(k, push.dataset.push), 0);
      toast(`${n} job accodati per ${byId('units', push.dataset.push).name}`);
      return;
    }
    const fix = e.target.closest('[data-fix]');
    if (fix) {
      const [uid, cid] = fix.dataset.fix.split('|');
      openMapping(uid, cid, mount);
    }
  });
}

function openMapping(unitId, channelId, mount) {
  const s = getState();
  const u = byId('units', unitId);
  const p = byId('properties', u.propertyId);
  const ch = byId('channels', channelId);
  const l = u.listings[channelId] || {};
  const errs = validateListing(unitId, channelId);

  drawer({
    title: `${u.name} → ${ch.name}`,
    width: 620,
    body: `
      <div class="mapHead">
        <span class="chDot big" style="background:${ch.color}"></span>
        <div><b>${esc(ch.name)}</b><div class="muted small">${ch.type === 'api' ? 'API bidirezionale' : ch.type === 'ical' ? 'iCal (solo calendario)' : 'Canale diretto'} · commissione ${ch.commission}% · rate limit ${Math.round(ch.rateLimitMs / 100) / 10}s</div></div>
        <div class="grow"></div>${statusBadge(l.status || 'draft')}
      </div>

      ${errs.length ? `<div class="callout danger">
        <b>${errs.length} campi obbligatori da sistemare prima di pubblicare</b>
        <ul>${errs.map((e) => `<li>${esc(e.message)}</li>`).join('')}</ul>
      </div>` : '<div class="callout ok">Tutti i campi obbligatori del canale sono validi.</div>'}

      <form id="mapForm">
        <div class="formGrid">
          ${field('Titolo annuncio', input('title', u.title))}
          ${field('ID esterno', input('externalId', l.externalId || '', 'text', 'placeholder="assegnato dal canale"'))}
          ${field('Moltiplicatore tariffa', input('rateMultiplier', l.rateMultiplier ?? 1, 'number', 'step="0.01" min="0.5" max="2"'), 'Ricarico per assorbire la commissione del canale')}
          ${field('Stato pubblicazione', select('status', [
            { value: 'live', label: 'Live' }, { value: 'draft', label: 'Bozza' }, { value: 'paused', label: 'In pausa' },
          ], l.status))}
        </div>
        ${field('Descrizione', `<textarea class="inp" name="description" rows="5">${esc(u.description)}</textarea>`)}
        <div class="formGrid">
          ${field('Foto caricate', input('photos', u.photos, 'number', 'min="0"'))}
          ${field('Ospiti max', input('maxGuests', u.maxGuests, 'number', 'min="1"'))}
          ${field('Camere', input('bedrooms', u.bedrooms, 'number', 'min="0"'))}
          ${field('Bagni', input('bathrooms', u.bathrooms, 'number', 'min="0"'))}
          ${field('Prezzo base', input('basePrice', u.basePrice, 'number', 'min="0"'))}
          ${field('Pulizie', input('cleaningFee', u.cleaningFee, 'number', 'min="0"'))}
          ${field('P. IVA (struttura)', input('vatNumber', p.vatNumber))}
          ${field('CIN / licenza', input('licenseNumber', p.licenseNumber))}
        </div>
        <div class="checkRow">
          ${checkbox('pushRates', l.pushRates !== false, 'Sincronizza tariffe')}
          ${checkbox('pushAvailability', l.pushAvailability !== false, 'Sincronizza disponibilità')}
          ${checkbox('pushRestrictions', l.pushRestrictions !== false, 'Sincronizza restrizioni')}
          ${checkbox('pushContent', l.pushContent !== false, 'Sincronizza contenuti e foto')}
        </div>
        <div class="muted small">Capacità del canale: ${ch.capabilities.map((c) => `<span class="chip">${esc(c)}</span>`).join(' ')}</div>
      </form>

      <div class="drawerFoot">
        <button class="btn ghost" id="mapCancel">Annulla</button>
        <button class="btn primary" id="mapSave">Salva e sincronizza</button>
      </div>
    `,
    onMount: (root, close) => {
      root.querySelector('#mapCancel').onclick = close;
      root.querySelector('#mapSave').onclick = () => {
        const d = formData(root.querySelector('#mapForm'));
        update((st) => {
          const uu = st.units.find((x) => x.id === unitId);
          const pp = st.properties.find((x) => x.id === uu.propertyId);
          uu.title = d.title; uu.description = d.description;
          uu.photos = Number(d.photos); uu.maxGuests = Number(d.maxGuests);
          uu.bedrooms = Number(d.bedrooms); uu.bathrooms = Number(d.bathrooms);
          uu.basePrice = Number(d.basePrice); uu.cleaningFee = Number(d.cleaningFee);
          pp.vatNumber = d.vatNumber; pp.licenseNumber = d.licenseNumber;
          uu.listings[channelId] = {
            ...(uu.listings[channelId] || {}),
            externalId: d.externalId || null, rateMultiplier: Number(d.rateMultiplier) || 1,
            status: d.status, pushRates: d.pushRates, pushAvailability: d.pushAvailability,
            pushRestrictions: d.pushRestrictions, pushContent: d.pushContent,
          };
        }, 'mapping');
        const remaining = validateListing(unitId, channelId);
        if (remaining.length) {
          toast(`Salvato, ma restano ${remaining.length} campi obbligatori`, 'warn');
        } else {
          const n = ['content', 'rates', 'availability', 'restrictions'].reduce((a, k) => a + enqueue(k, unitId, [channelId]), 0);
          toast(`Mapping valido — ${n} job inviati a ${ch.name}`);
        }
        close();
        render(mount);
      };
    },
  });
}

// ---------- canali ----------
function renderChannels(body, mount, mix) {
  const s = getState();
  body.innerHTML = card('Canali connessi', table([
    { label: 'Canale', render: (c) => `<span class="chDot" style="background:${c.color}"></span> <b>${esc(c.name)}</b>` },
    { label: 'Tipo', render: (c) => badge(c.type === 'api' ? 'API bidirezionale' : c.type === 'ical' ? 'iCal (solo calendario)' : 'Diretto', c.type === 'api' ? 'ok' : 'neutral') },
    { label: 'Capacità', render: (c) => c.capabilities.map((x) => `<span class="chip small">${esc(x)}</span>`).join(' ') },
    { label: 'Comm.', align: 'right', render: (c) => c.commission + '%' },
    { label: 'Rate limit', align: 'right', render: (c) => c.type === 'ical' ? '15 min (pull)' : (c.rateLimitMs / 1000).toFixed(1) + 's' },
    { label: 'Ricavi 90gg', align: 'right', render: (c) => { const m = mix.find((x) => x.channelId === c.id); return m ? fmtMoney(m.revenue) : '—'; } },
    { label: 'Stato', render: (c) => c.connected ? badge(c.health === 'ok' ? 'Connesso' : c.health === 'degraded' ? 'Degradato' : 'Errore', c.health === 'ok' ? 'ok' : c.health === 'degraded' ? 'warn' : 'danger') : badge('Non connesso', 'neutral') },
    { label: 'Ultimo sync', render: (c) => c.lastSync ? `<span class="muted">${timeAgo(c.lastSync)}</span>` : '—' },
    { label: '', render: (c) => can('channels.edit') ? `<button class="btn tiny ${c.connected ? 'ghost' : 'primary'}" data-toggle="${c.id}">${c.connected ? 'Disconnetti' : 'Connetti'}</button>` : '' },
  ], s.channels)) + card('Marketplace OTA regionali e di nicchia', `
    <p class="muted small">Oltre alle connessioni dirette, il marketplace espone canali regionali che passano dallo stesso motore di mapping e dalla stessa coda.</p>
    <div class="cardsGrid">
      ${['HomeToGo', 'Holidu', 'Agoda', 'Hotelbeds', 'Despegar', 'Rakuten Travel', 'Ctrip / Trip.com', 'Booking Suite regionale'].map((n) => `
        <div class="miniCard"><b>${esc(n)}</b><span class="muted small">Distribuzione via marketplace</span>
        <button class="btn tiny ghost" data-market="${esc(n)}">Richiedi attivazione</button></div>`).join('')}
    </div>
  `);

  body.addEventListener('click', (e) => {
    const t = e.target.closest('[data-toggle]');
    if (t) {
      update((st) => {
        const c = st.channels.find((x) => x.id === t.dataset.toggle);
        c.connected = !c.connected;
        c.health = 'ok';
        if (c.connected) c.lastSync = Date.now();
      }, 'channel-toggle');
      toast('Stato canale aggiornato');
      return render(mount);
    }
    const m = e.target.closest('[data-market]');
    if (m) toast(`Richiesta di attivazione inviata per ${m.dataset.market}`);
  });
}

// ---------- coda ----------
function renderQueue(body, mount) {
  const s = getState();
  const jobs = [...s.syncQueue].sort((a, b) => b.queuedAt - a.queuedAt).slice(0, 60);
  const q = queueStats();
  body.innerHTML = card('Coda di sincronizzazione', `
    <div class="queueBar">
      <span>${badge(q.queued + ' in coda', 'info')} ${badge(q.retry + ' in retry', 'warn')} ${badge(q.failed + ' falliti', 'danger')} ${badge(q.done + ' completati', 'ok')}</span>
      <span class="grow"></span>
      <button class="btn tiny ghost" id="retry">Riprova falliti</button>
      <button class="btn tiny ghost" id="pumpNow">Forza invio</button>
    </div>
    <p class="muted small">Ogni canale ha il suo rate limit: i job partono a scaglioni e vengono ritentati fino a 4 volte sugli errori temporanei (429/503).</p>
    ${table([
      { label: 'Quando', render: (j) => `<span class="muted">${timeAgo(j.queuedAt)}</span>` },
      { label: 'Canale', render: (j) => { const c = byId('channels', j.channelId); return `<span class="chDot" style="background:${c.color}"></span> ${esc(c.name)}`; } },
      { label: 'Unità', render: (j) => esc(byId('units', j.unitId)?.name || '—') },
      { label: 'Tipo', render: (j) => badge(j.kind, 'neutral') },
      { label: 'Tentativi', align: 'right', render: (j) => j.attempts },
      { label: 'Stato', render: (j) => badge(j.status, j.status === 'done' ? 'ok' : j.status === 'failed' ? 'danger' : j.status === 'retry' ? 'warn' : 'info') },
      { label: 'Dettaglio', render: (j) => `<span class="muted small">${esc(j.error || '')}</span>` },
    ], jobs, { empty: 'Coda vuota' })}
  `);
  body.querySelector('#retry').onclick = () => { const n = retryFailed(); toast(`${n} job rimessi in coda`); render(mount); };
  body.querySelector('#pumpNow').onclick = () => { pump(); setTimeout(() => render(mount), 400); };
}

function renderLog(body) {
  const s = getState();
  body.innerHTML = card('Log di sincronizzazione', table([
    { label: 'Quando', render: (l) => `<span class="muted">${timeAgo(l.at)}</span>` },
    { label: 'Canale', render: (l) => esc(byId('channels', l.channelId)?.name) },
    { label: 'Unità', render: (l) => esc(byId('units', l.unitId)?.name || '—') },
    { label: 'Tipo', render: (l) => badge(l.kind, 'neutral') },
    { label: 'Esito', render: (l) => badge(l.code, l.status === 'done' ? 'ok' : l.status === 'failed' ? 'danger' : 'warn') },
    { label: 'Messaggio', render: (l) => esc(l.message) },
  ], s.syncLog.slice(0, 80), { empty: 'Nessuna chiamata registrata' }));
}

function renderICal(body, mount, units) {
  const s = getState();
  const us = s.units.filter((u) => units.includes(u.id));
  body.innerHTML = card('Import / export iCal', `
    <p class="muted small">L'iCal è solo-calendario e più lento delle API: nessuna tariffa, nessuna restrizione, aggiornamento in pull ogni 15 minuti. Usalo per i canali senza connessione diretta.</p>
    ${table([
      { label: 'Unità', render: (u) => `<b>${esc(u.name)}</b> <span class="muted small">${esc(byId('properties', u.propertyId).name)}</span>` },
      { label: 'Feed in uscita', render: (u) => `<code class="mono small">https://api.pms.app/ical/${u.id}.ics</code>` },
      { label: 'Blocchi importati', align: 'right', render: (u) => s.blocks.filter((b) => b.unitId === u.id && b.source).length },
      { label: '', render: (u) => `<button class="btn tiny ghost" data-pull="${u.id}">Importa feed</button> <button class="btn tiny ghost" data-export="${u.id}">Scarica .ics</button>` },
    ], us)}
  `);
  body.addEventListener('click', (e) => {
    const p = e.target.closest('[data-pull]');
    if (p) {
      const added = pullICal(p.dataset.pull, 'https://calendar.example.com/feed.ics');
      toast(`${added.length} blocchi importati da iCal`);
      return render(mount);
    }
    const x = e.target.closest('[data-export]');
    if (x) {
      download(`${x.dataset.export}.ics`, exportICal(x.dataset.export), 'text/calendar');
      toast('File .ics generato');
    }
  });
}
