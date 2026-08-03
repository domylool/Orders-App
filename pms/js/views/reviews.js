import { getState, byId, update, visibleUnitIds, can } from '../store.js';
import { reviewStats } from '../engine/metrics.js';
import { requestReviews, publishReview } from '../engine/automation.js';
import { card, table, badge, kpi, toast, modal, field, textarea, formData, statusBadge, avatar } from '../ui.js';
import { esc, fmtDate, toISO, addDays, sum, round2 } from '../util.js';

let filter = '';

export function render(mount) {
  const s = getState();
  const units = visibleUnitIds();
  let rows = s.reviews.filter((r) => units.includes(r.unitId));
  if (filter === 'pending') rows = rows.filter((r) => r.status === 'pending');
  else if (filter === 'noresp') rows = rows.filter((r) => !r.response);
  else if (filter === 'neg') rows = rows.filter((r) => r.rating <= 3);
  rows.sort((a, b) => b.date.localeCompare(a.date));
  const st = reviewStats(units);

  mount.innerHTML = `
  <div class="pageHead">
    <div><h1>Recensioni</h1><p class="muted">Richieste automatiche dopo il soggiorno, approvazione, risposta e pubblicazione su Airbnb, Booking.com e sito dell'agenzia.</p></div>
    <div class="pageActions">
      <button class="btn primary" id="askAll">✉️ Invia richieste recensione</button>
    </div>
  </div>

  <div class="kpiRow">
    ${kpi('Media', st.avg ? st.avg + '★' : '—', `${st.count} recensioni`)}
    ${kpi('Da approvare', st.pending)}
    ${kpi('Senza risposta', st.noResponse)}
    ${kpi('Negative (≤3★)', s.reviews.filter((r) => units.includes(r.unitId) && r.rating <= 3).length)}
  </div>

  ${card('Punteggi per categoria', `<div class="catBars">${st.categories.map((c) => `
    <div class="barRow"><div class="barLabel">${esc(c.label)}</div><div class="barTrack"><span style="width:${c.avg / 5 * 100}%"></span></div><div class="barVal">${c.avg}★</div></div>`).join('')}</div>`)}

  <div class="toolbar">
    ${[['', 'Tutte'], ['pending', 'Da approvare'], ['noresp', 'Senza risposta'], ['neg', 'Negative']].map(([v, l]) =>
      `<button class="pill ${filter === v ? 'active' : ''}" data-f="${v}">${l}</button>`).join('')}
  </div>

  ${card(`${rows.length} recensioni`, `<div class="revList">
    ${rows.slice(0, 40).map((r) => {
      const g = byId('guests', r.guestId);
      const u = byId('units', r.unitId);
      const ch = byId('channels', r.channelId);
      return `<div class="revItem">
        <div class="revHead">
          ${avatar(g?.name)}
          <div class="grow"><b>${esc(g?.name)}</b> <span class="muted small">${fmtDate(r.date)} · ${esc(u?.name)}</span>
            <div><span class="chDot" style="background:${ch?.color}"></span> <span class="muted small">${esc(ch?.name || 'Diretto')}</span></div></div>
          <div class="stars">${'★'.repeat(r.rating)}<span class="muted">${'★'.repeat(5 - r.rating)}</span></div>
          ${statusBadge(r.status)}
        </div>
        <p class="revText">${esc(r.text)}</p>
        ${r.response ? `<div class="revResp"><b>La tua risposta</b><p>${esc(r.response)}</p></div>` : ''}
        <div class="btnRow">
          <button class="btn tiny ghost" data-resp="${r.id}">${r.response ? 'Modifica risposta' : 'Rispondi'}</button>
          ${r.status !== 'published' ? `<button class="btn tiny primary" data-pub="${r.id}">Approva e pubblica</button>` : ''}
        </div>
      </div>`;
    }).join('') || '<p class="muted">Nessuna recensione.</p>'}
  </div>`)}
  `;

  mount.querySelectorAll('[data-f]').forEach((el) => el.onclick = () => { filter = el.dataset.f; render(mount); });
  mount.querySelector('#askAll').onclick = () => {
    const n = requestReviews();
    toast(n ? `${n} richieste inviate agli ospiti` : 'Nessun soggiorno da contattare in questo momento');
    render(mount);
  };
  mount.querySelectorAll('[data-pub]').forEach((el) => el.onclick = () => {
    publishReview(el.dataset.pub, null);
    toast('Recensione pubblicata sui canali collegati');
    render(mount);
  });
  mount.querySelectorAll('[data-resp]').forEach((el) => el.onclick = () => {
    const r = s.reviews.find((x) => x.id === el.dataset.resp);
    const g = byId('guests', r.guestId);
    const suggested = r.rating >= 4
      ? `Grazie mille ${g.name.split(' ')[0]}! Siamo felici che il soggiorno sia andato bene, ti aspettiamo di nuovo.`
      : `Grazie del feedback ${g.name.split(' ')[0]}. Ci dispiace per il disagio: abbiamo già preso provvedimenti sul punto che segnali e speriamo di riaverti presto.`;
    modal({
      title: 'Rispondi alla recensione',
      body: `<p class="muted small">${esc(r.text)}</p>
        <form id="rf">${field('Risposta pubblica', textarea('response', r.response || suggested, 5))}</form>
        <p class="muted small">Suggerimento generato sul contenuto e sul punteggio della recensione.</p>`,
      actions: [{ label: 'Annulla', kind: 'ghost' }, { label: 'Salva e pubblica', kind: 'primary', onClick: (root) => {
        const d = formData(root.querySelector('#rf'));
        publishReview(r.id, d.response);
        toast('Risposta pubblicata');
        render(mount);
      } }],
    });
  });
}
