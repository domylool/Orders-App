// Portale ospite: pagina pubblica accessibile con il codice prenotazione.
import { getState, byId, update } from '../store.js';
import { sendMessage, renderTemplate } from '../engine/automation.js';
import { card, table, badge, toast, field, input, select, formData, statusBadge } from '../ui.js';
import { esc, fmtMoney, fmtDate, toISO, addDays, diffDays, sum, uid } from '../util.js';

export function render(mount, params = {}) {
  const s = getState();
  const code = params.code || '';
  const b = s.bookings.find((x) => x.code.toLowerCase() === code.toLowerCase());

  if (!b) {
    mount.innerHTML = `
      <div class="pageHead"><div><h1>Portale ospite</h1><p class="muted">Accedi con il codice della tua prenotazione.</p></div></div>
      ${card('Trova la tua prenotazione', `<form id="find" class="toolbar">
        <input class="inp slim grow" name="code" placeholder="Es. ${esc(s.bookings[0]?.code || 'AS1001')}">
        <button class="btn primary" type="submit">Accedi</button></form>
        <p class="muted small">Prova con uno di questi codici: ${s.bookings.filter((x) => x.status !== 'cancelled').slice(0, 6).map((x) => `<a href="#/guest?code=${x.code}"><span class="chip">${esc(x.code)}</span></a>`).join(' ')}</p>`)}`;
    mount.querySelector('#find').onsubmit = (e) => {
      e.preventDefault();
      location.hash = `#/guest?code=${encodeURIComponent(formData(e.target).code)}`;
    };
    return;
  }

  const g = byId('guests', b.guestId);
  const u = byId('units', b.unitId);
  const p = byId('properties', b.propertyId || u.propertyId);
  const lock = s.locks.find((l) => l.unitId === b.unitId);
  const inv = s.invoices.find((i) => i.bookingId === b.id);
  const ctr = s.contracts.find((c) => c.bookingId === b.id);
  const t = toISO(new Date());
  const daysTo = diffDays(t, b.checkIn);
  const available = s.extrasCatalog.filter((e) => u.extras.includes(e.id) && !b.extras.some((x) => x.id === e.id));

  mount.innerHTML = `
  <div class="pageHead">
    <div><h1>Ciao ${esc(g.name.split(' ')[0])} 👋</h1>
      <p class="muted">${esc(p.name)} · ${esc(u.name)} — ${fmtDate(b.checkIn)} → ${fmtDate(b.checkOut)}</p></div>
    <div class="pageActions">${statusBadge(b.status)}</div>
  </div>

  <div class="grid2">
    ${card('Il tuo soggiorno', `
      <div class="metaGrid">
        <div><span class="muted small">Check-in</span><br><b>${fmtDate(b.checkIn)} dalle ${esc(p.checkInTime)}</b></div>
        <div><span class="muted small">Check-out</span><br><b>${fmtDate(b.checkOut)} entro le ${esc(p.checkOutTime)}</b></div>
        <div><span class="muted small">Ospiti</span><br>${b.guests}</div>
        <div><span class="muted small">Indirizzo</span><br>${esc(p.address)}</div>
        <div><span class="muted small">Wi-Fi</span><br>${esc(p.wifi.ssid)} · ${esc(p.wifi.password)}</div>
        <div><span class="muted small">Codice prenotazione</span><br><span class="mono">${esc(b.code)}</span></div>
      </div>
      ${daysTo <= 1 && daysTo >= -b.nights && lock ? `<div class="callout ok"><b>Self check-in</b><br>Codice serratura <span class="mono big">${esc(lock.currentCode)}</span> (${esc(lock.brand)}), valido dalle ${esc(p.checkInTime)} del giorno di arrivo.</div>`
        : `<div class="callout info">Il codice della serratura ti arriverà il giorno del check-in.</div>`}
    `)}

    ${card('Riepilogo e pagamenti', `
      <div class="lineItems">
        <div class="li"><span>Soggiorno ${b.nights} notti</span><b>${fmtMoney(b.accommodation)}</b></div>
        <div class="li"><span>Pulizia finale</span><b>${fmtMoney(b.cleaningFee)}</b></div>
        ${b.extras.map((e) => `<div class="li"><span>${esc(e.name)}</span><b>${fmtMoney(e.price)}</b></div>`).join('')}
        <div class="li"><span>Tassa di soggiorno</span><b>${fmtMoney(b.cityTax)}</b></div>
        <div class="li total"><span>Totale</span><b>${fmtMoney(b.total)}</b></div>
      </div>
      <div class="metaGrid">
        <div><span class="muted small">Pagamento</span><br>${statusBadge(b.paymentStatus)}</div>
        <div><span class="muted small">Cauzione</span><br>${statusBadge(b.depositStatus)}</div>
        <div><span class="muted small">Fattura</span><br>${inv ? esc(inv.number) : '—'}</div>
        <div><span class="muted small">Contratto</span><br>${ctr ? statusBadge(ctr.status) : badge('Non richiesto', 'neutral')}</div>
      </div>
      ${ctr && ctr.status !== 'signed' ? '<div class="btnRow"><button class="btn primary" id="sign">Firma il contratto</button></div>' : ''}
    `)}
  </div>

  ${card('Registrazione documenti', b.idCollected ? '<div class="callout ok">Documenti già registrati, grazie! Il check-in sarà autonomo.</div>' : `
    <p class="muted small">Per legge dobbiamo registrare i documenti di tutti gli ospiti prima dell'arrivo.</p>
    <form id="docForm" class="formGrid">
      ${field('Tipo documento', select('docType', ['Carta identità', 'Passaporto', 'Patente'], g.docType))}
      ${field('Numero documento', input('docNumber', g.docNumber))}
      ${field('Data di nascita', input('birthDate', g.birthDate, 'date'))}
      ${field('Paese', input('country', g.country))}
    </form>
    <div class="btnRow"><button class="btn primary" id="saveDoc">Invia documenti</button></div>`)}

  ${available.length ? card('Rendi il soggiorno migliore', `
    <div class="cardsGrid">
      ${available.map((e) => `<div class="miniCard"><b>${esc(e.name)}</b><span class="muted small">${fmtMoney(e.price)} ${e.type === 'night' ? '/ notte' : ''}</span>
        <button class="btn tiny primary" data-add="${e.id}">Aggiungi</button></div>`).join('')}
    </div>`) : ''}

  ${card('Scrivi all\'host', `
    <form id="msgForm"><textarea class="inp" name="text" rows="3" placeholder="Hai una domanda? Scrivici qui."></textarea>
      <div class="btnRow"><button class="btn primary" type="submit">Invia messaggio</button></div></form>`)}
  `;

  mount.querySelector('#saveDoc')?.addEventListener('click', () => {
    const d = formData(mount.querySelector('#docForm'));
    update((st) => {
      Object.assign(st.guests.find((x) => x.id === g.id), d);
      st.bookings.find((x) => x.id === b.id).idCollected = true;
    }, 'guest-docs');
    toast('Documenti registrati, grazie!');
    render(mount, params);
  });

  mount.querySelector('#sign')?.addEventListener('click', () => {
    update((st) => {
      const c = st.contracts.find((x) => x.id === ctr.id);
      c.status = 'signed'; c.signedAt = Date.now(); c.ip = '81.10.12.4';
      st.bookings.find((x) => x.id === b.id).contractSigned = true;
    }, 'contract-sign');
    toast('Contratto firmato');
    render(mount, params);
  });

  mount.querySelectorAll('[data-add]').forEach((el) => el.onclick = () => {
    const e = s.extrasCatalog.find((x) => x.id === el.dataset.add);
    update((st) => {
      const bb = st.bookings.find((x) => x.id === b.id);
      const price = e.type === 'night' ? e.price * bb.nights : e.price;
      bb.extras.push({ id: e.id, name: e.name, price, qty: 1 });
      bb.extrasTot = sum(bb.extras, (x) => x.price);
      bb.total = Math.round(bb.accommodation + bb.cleaningFee + bb.extrasTot + bb.cityTax);
    }, 'upsell');
    toast(`${e.name} aggiunto al soggiorno`);
    render(mount, params);
  });

  mount.querySelector('#msgForm').onsubmit = (ev) => {
    ev.preventDefault();
    const d = formData(ev.target);
    if (!d.text.trim()) return;
    update((st) => {
      let c = st.conversations.find((x) => x.bookingId === b.id);
      if (!c) {
        c = { id: uid('cnv'), guestId: b.guestId, bookingId: b.id, unitId: b.unitId, channel: 'email', messages: [], status: 'open', assignee: null, unread: true, snoozeUntil: null, internalNotes: [], lastAt: Date.now(), language: g.language, tags: [] };
        st.conversations.unshift(c);
      }
      c.messages.push({ id: uid('msg'), from: 'guest', text: d.text.trim(), at: Date.now(), auto: false });
      c.lastAt = Date.now();
      c.unread = true;
      c.status = 'open';
    }, 'guest-message');
    toast('Messaggio inviato all\'host');
    render(mount, params);
  };
}
