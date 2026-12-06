import { getState, byId, visibleUnitIds, currentUser, can } from '../store.js';
import { computeKPIs, monthlySeries, channelMix, calendarGaps, reviewStats } from '../engine/metrics.js';
import { queueStats, ingestBooking, validateAll } from '../engine/sync.js';
import { runAllJobs } from '../engine/automation.js';
import { pricingImpact } from '../engine/pricing.js';
import { kpi, card, table, badge, donut, sparkline, barChart, toast, statusBadge, progress } from '../ui.js';
import { toISO, addDays, monthStart, monthEnd, fmtMoney, fmtPct, fmtNum, fmtDate, esc, sum, round2, timeAgo } from '../util.js';
import { navigate } from '../router.js';

export function render(mount) {
  const s = getState();
  const t = toISO(new Date());
  const units = visibleUnitIds();
  const mStart = monthStart(t), mEnd = addDays(monthEnd(t), 1);
  const k = computeKPIs(mStart, mEnd, units);
  const prevK = computeKPIs(monthStart(addDays(mStart, -1)), mStart, units);
  const series = monthlySeries(12, units);
  const mix = channelMix(addDays(t, -90), addDays(t, 1), units);
  const q = queueStats();
  const rev = reviewStats(units);

  const arrivals = s.bookings.filter((b) => b.status !== 'cancelled' && units.includes(b.unitId) && b.checkIn === t);
  const departures = s.bookings.filter((b) => b.status !== 'cancelled' && units.includes(b.unitId) && b.checkOut === t);
  const inStay = s.bookings.filter((b) => b.status !== 'cancelled' && units.includes(b.unitId) && b.checkIn <= t && b.checkOut > t);
  const unread = s.conversations.filter((c) => c.unread && c.status === 'open').length;
  const openTasks = s.tasks.filter((x) => x.status !== 'done' && units.includes(x.unitId) && x.due <= addDays(t, 2));
  const gaps = calendarGaps(t, addDays(t, 45), units);
  const orphans = gaps.filter((g) => g.orphan);
  const mappingErr = [];
  for (const u of s.units.filter((x) => units.includes(x.id))) {
    for (const [cid, l] of Object.entries(u.listings)) if (l.status === 'error') mappingErr.push({ u, cid });
  }
  const impact = s.settings.dynamicPricing ? pricingImpact(units.slice(0, 6), t, 60) : null;

  const trend = prevK.revenue ? round2((k.revenue / prevK.revenue - 1) * 100) : 0;

  mount.innerHTML = `
  <div class="pageHead">
    <div>
      <h1>Ciao, ${esc(currentUser().name.split(' ')[0])} 👋</h1>
      <p class="muted">${esc(s.settings.company)} · ${s.properties.length} strutture · ${s.units.length} unità · ${fmtDate(t)}</p>
    </div>
    <div class="pageActions">
      <button class="btn ghost" id="runJobs">▶︎ Esegui automazioni</button>
      ${can('bookings.edit') ? '<button class="btn primary" id="simBooking">+ Simula prenotazione OTA</button>' : ''}
    </div>
  </div>

  <div class="kpiRow">
    ${kpi('Ricavi mese corrente', fmtMoney(k.revenue), `netto commissioni ${fmtMoney(k.netRevenue)}`, trend)}
    ${kpi('Occupazione', fmtPct(k.occupancy), `${fmtNum(k.soldNights)} notti su ${fmtNum(k.sellable)}`)}
    ${kpi('ADR', fmtMoney(k.adr), `RevPAR ${fmtMoney(k.revpar)}`)}
    ${kpi('Prenotazioni', fmtNum(k.bookings), `lead time medio ${k.leadTime} gg`)}
    ${kpi('Rating medio', rev.avg ? rev.avg + '★' : '—', `${rev.count} recensioni · ${rev.noResponse} senza risposta`)}
  </div>

  <div class="grid2">
    ${card('Andamento 12 mesi', `
      <div class="chartRow">${sparkline(series.map((m) => m.revenue), 640, 90)}</div>
      ${table(
        [
          { label: 'Mese', render: (r) => esc(r.month.slice(0, 7)) },
          { label: 'Ricavi', align: 'right', render: (r) => fmtMoney(r.revenue) },
          { label: 'Occup.', align: 'right', render: (r) => fmtPct(r.occupancy) },
          { label: 'ADR', align: 'right', render: (r) => fmtMoney(r.adr) },
          { label: 'RevPAR', align: 'right', render: (r) => fmtMoney(r.revpar) },
        ], series.slice(-6))}
    `, '<a class="btn tiny ghost" href="#/analytics">Analytics →</a>')}

    ${card('Channel mix (90 giorni)', `
      <div class="mixWrap">
        ${donut(mix.map((m) => ({ value: m.revenue, color: m.color })), 140)}
        <div class="mixLegend">
          ${mix.map((m) => `<div class="legendRow"><span class="dot" style="background:${m.color}"></span>
            <span class="legendName">${esc(m.name)}</span>
            <b>${fmtPct(m.share)}</b><span class="muted small">${fmtMoney(m.revenue)}</span></div>`).join('')}
        </div>
      </div>`, '<a class="btn tiny ghost" href="#/channels">Canali →</a>')}
  </div>

  <div class="grid3">
    ${card(`Oggi · ${arrivals.length} arrivi`, arrivals.length ? table([
      { label: 'Ospite', render: (b) => esc(byId('guests', b.guestId)?.name) },
      { label: 'Unità', render: (b) => esc(byId('units', b.unitId)?.name) },
      { label: 'Notti', align: 'right', render: (b) => b.nights },
      { label: '', render: (b) => statusBadge(b.paymentStatus) },
    ], arrivals) : '<p class="muted">Nessun arrivo oggi.</p>')}

    ${card(`Oggi · ${departures.length} partenze`, departures.length ? table([
      { label: 'Ospite', render: (b) => esc(byId('guests', b.guestId)?.name) },
      { label: 'Unità', render: (b) => esc(byId('units', b.unitId)?.name) },
      { label: 'Pulizia', render: (b) => { const tk = s.tasks.find((x) => x.bookingId === b.id && x.type === 'Pulizie'); return tk ? statusBadge(tk.status) : '—'; } },
    ], departures) : '<p class="muted">Nessuna partenza oggi.</p>')}

    ${card(`In casa · ${inStay.length} soggiorni`, inStay.length ? table([
      { label: 'Ospite', render: (b) => esc(byId('guests', b.guestId)?.name) },
      { label: 'Unità', render: (b) => esc(byId('units', b.unitId)?.name) },
      { label: 'Fino al', render: (b) => fmtDate(b.checkOut) },
    ], inStay.slice(0, 8)) : '<p class="muted">Nessun ospite in casa.</p>')}
  </div>

  <div class="grid2">
    ${card('Cosa richiede attenzione', `
      <div class="alertList">
        ${alertRow('💬', `${unread} conversazioni non lette`, 'Inbox unificata', '#/inbox', unread ? 'warn' : 'ok')}
        ${alertRow('🧹', `${openTasks.length} task aperti entro 48h`, 'Operations', '#/operations', openTasks.length > 4 ? 'warn' : 'ok')}
        ${alertRow('🔗', `${q.failed} job di sync falliti · ${q.queued + q.retry} in coda`, 'Channel manager', '#/channels', q.failed ? 'danger' : 'ok')}
        ${alertRow('⚠️', `${mappingErr.length} annunci con errori di mapping`, 'Validazione campi obbligatori', '#/channels', mappingErr.length ? 'danger' : 'ok')}
        ${alertRow('🕳️', `${orphans.length} notti orfane nei prossimi 45 giorni`, `Potenziale perso ${fmtMoney(sum(gaps, (g) => g.lostRevenue))}`, '#/revenue', orphans.length ? 'warn' : 'ok')}
        ${alertRow('⭐', `${rev.pending} recensioni da approvare`, 'Gestione recensioni', '#/reviews', rev.pending ? 'warn' : 'ok')}
      </div>`)}

    ${card('Revenue management', `
      ${impact ? `
        <div class="upliftBox">
          <div class="upliftVal">+${fmtNum(impact.uplift, 1)}%</div>
          <div class="muted">uplift stimato del dynamic pricing sulle ${fmtNum(impact.nights)} notti ancora libere nei prossimi 60 giorni</div>
        </div>
        <div class="split">
          <div><span class="muted small">A prezzo base</span><br><b>${fmtMoney(impact.baseRevenue)}</b></div>
          <div><span class="muted small">Con pricing dinamico</span><br><b class="pos">${fmtMoney(impact.dynamicRevenue)}</b></div>
        </div>` : '<p class="muted">Dynamic pricing disattivato nelle impostazioni.</p>'}
      ${barChart(series.slice(-6).map((m) => ({ label: m.month.slice(5, 7) + '/' + m.month.slice(2, 4), value: m.occupancy, display: fmtPct(m.occupancy), color: 'var(--primary)' })), { footer: 'Occupazione mensile' })}
    `, '<a class="btn tiny ghost" href="#/revenue">Revenue →</a>')}
  </div>

  ${card('Attività recente', table([
    { label: 'Quando', render: (a) => `<span class="muted">${timeAgo(a.at)}</span>` },
    { label: 'Tipo', render: (a) => badge(a.type, 'neutral') },
    { label: 'Evento', render: (a) => esc(a.message) },
  ], s.activity.slice(0, 8), { empty: 'Nessuna attività registrata' }))}
  `;

  mount.querySelector('#simBooking')?.addEventListener('click', () => {
    const res = ingestBooking();
    toast(res.ok ? `Prenotazione ${res.booking.code} ricevuta da ${byId('channels', res.booking.channelId).name}` : res.message, res.ok ? 'ok' : 'warn');
    if (res.ok) render(mount);
  });
  mount.querySelector('#runJobs')?.addEventListener('click', () => {
    validateAll();
    const r = runAllJobs();
    toast(`${r.automations.sent} messaggi · ${r.tasks.created} task creati · ${r.reviews} richieste recensione · ${r.payments.charged} addebiti`);
    render(mount);
  });
}

function alertRow(icon, title, sub, href, level) {
  return `<a class="alertRow lvl-${level}" href="${href}">
    <span class="alertIcon">${icon}</span>
    <span class="alertText"><b>${esc(title)}</b><span class="muted small">${esc(sub)}</span></span>
    <span class="alertGo">→</span>
  </a>`;
}
