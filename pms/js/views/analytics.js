import { getState, byId, visibleUnitIds, visibleProperties } from '../store.js';
import { computeKPIs, monthlySeries, channelMix, unitPerformance, marketBenchmark, reviewStats, calendarGaps } from '../engine/metrics.js';
import { card, table, kpi, badge, donut, sparkline, barChart, toast } from '../ui.js';
import { esc, fmtMoney, fmtPct, fmtNum, fmtDate, toISO, addDays, monthStart, monthEnd, addMonths, sum, download, toCSV, round2 } from '../util.js';

let period = '90';
let propFilter = '';

export function render(mount) {
  const s = getState();
  const t = toISO(new Date());
  const props = visibleProperties();
  let units = visibleUnitIds();
  if (propFilter) units = s.units.filter((u) => u.propertyId === propFilter).map((u) => u.id);

  const ranges = {
    '30': [addDays(t, -30), addDays(t, 1), 'ultimi 30 giorni'],
    '90': [addDays(t, -90), addDays(t, 1), 'ultimi 90 giorni'],
    'mtd': [monthStart(t), addDays(t, 1), 'mese corrente'],
    'ytd': [t.slice(0, 4) + '-01-01', addDays(t, 1), 'anno corrente'],
    '365': [addDays(t, -365), addDays(t, 1), 'ultimi 12 mesi'],
  };
  const [from, to, label] = ranges[period];
  const k = computeKPIs(from, to, units);
  const prev = computeKPIs(addDays(from, -(new Date(to) - new Date(from)) / 86400000), from, units);
  const mix = channelMix(from, to, units);
  const perf = unitPerformance(from, to, units);
  const series = monthlySeries(12, units);
  const rev = reviewStats(units);
  const gaps = calendarGaps(t, addDays(t, 60), units);

  const d = (a, b) => (b ? round2((a / b - 1) * 100) : 0);

  mount.innerHTML = `
  <div class="pageHead">
    <div><h1>Analytics e reporting</h1><p class="muted">Dashboard in tempo reale su occupazione, ricavi, ADR, RevPAR, performance per canale e benchmark.</p></div>
    <div class="pageActions">
      <select class="inp slim" id="prop"><option value="">Tutte le strutture</option>${props.map((p) => `<option value="${p.id}" ${propFilter === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
      <select class="inp slim" id="range">${Object.entries(ranges).map(([v, r]) => `<option value="${v}" ${period === v ? 'selected' : ''}>${r[2]}</option>`).join('')}</select>
      <button class="btn ghost" id="export">⭳ Export</button>
    </div>
  </div>

  <div class="kpiRow">
    ${kpi('Ricavi', fmtMoney(k.revenue), `netto ${fmtMoney(k.netRevenue)}`, d(k.revenue, prev.revenue))}
    ${kpi('Occupazione', fmtPct(k.occupancy), `${fmtNum(k.soldNights)} notti`, d(k.occupancy, prev.occupancy))}
    ${kpi('ADR', fmtMoney(k.adr), '', d(k.adr, prev.adr))}
    ${kpi('RevPAR', fmtMoney(k.revpar), '', d(k.revpar, prev.revpar))}
    ${kpi('Prenotazioni', fmtNum(k.bookings), `soggiorno medio ${k.avgStay} notti`, d(k.bookings, prev.bookings))}
    ${kpi('Rating', rev.avg ? rev.avg + '★' : '—', `${rev.count} recensioni`)}
  </div>

  <div class="grid2">
    ${card('Ricavi per mese', `<div class="chartRow">${sparkline(series.map((m) => m.revenue), 620, 100, '#5b8cff')}</div>
      ${barChart(series.slice(-8).map((m) => ({ label: m.month.slice(5, 7) + '/' + m.month.slice(2, 4), value: m.revenue, display: fmtMoney(m.revenue) })))}`)}
    ${card('Performance per canale', `
      <div class="mixWrap">${donut(mix.map((m) => ({ value: m.revenue, color: m.color })), 130)}
        <div class="mixLegend">${mix.map((m) => `<div class="legendRow"><span class="dot" style="background:${m.color}"></span><span class="legendName">${esc(m.name)}</span><b>${fmtPct(m.share)}</b></div>`).join('')}</div>
      </div>
      ${table([
        { label: 'Canale', render: (m) => esc(m.name) },
        { label: 'Ricavi', align: 'right', render: (m) => fmtMoney(m.revenue) },
        { label: 'Notti', align: 'right', render: (m) => m.nights },
        { label: 'ADR', align: 'right', render: (m) => fmtMoney(m.adr) },
        { label: 'Commissioni', align: 'right', render: (m) => fmtMoney(m.commission) },
        { label: 'Netto', align: 'right', render: (m) => `<b>${fmtMoney(m.revenue - m.commission)}</b>` },
      ], mix)}`)}
  </div>

  ${card('Performance per unità', table([
    { label: 'Unità', render: (u) => `<b>${esc(u.unit.name)}</b><br><span class="muted small">${esc(u.property.name)} · ${esc(u.property.city)}</span>` },
    { label: 'Ricavi', align: 'right', render: (u) => fmtMoney(u.revenue) },
    { label: 'Notti', align: 'right', render: (u) => u.soldNights },
    { label: 'Occupazione', align: 'right', render: (u) => fmtPct(u.occupancy) },
    { label: 'ADR', align: 'right', render: (u) => fmtMoney(u.adr) },
    { label: 'RevPAR', align: 'right', render: (u) => fmtMoney(u.revpar) },
    { label: 'Rating', align: 'right', render: (u) => u.rating ? `${u.rating}★ <span class="muted small">(${u.reviews})</span>` : '—' },
  ], perf))}

  <div class="grid2">
    ${card('Benchmark di mercato', table([
      { label: 'Città', render: (b) => esc(b.city) },
      { label: 'Occup. tu', align: 'right', render: (b) => fmtPct(b.mine.occupancy) },
      { label: 'Occup. mercato', align: 'right', render: (b) => fmtPct(b.market.occupancy) },
      { label: 'ADR tu', align: 'right', render: (b) => fmtMoney(b.mine.adr) },
      { label: 'ADR mercato', align: 'right', render: (b) => fmtMoney(b.market.adr) },
    ], [...new Set(props.map((p) => p.city))].map((c) => marketBenchmark(c))))}

    ${card('Qualità e rischi', `
      ${table([
        { label: 'Indicatore', render: (r) => esc(r.k) },
        { label: 'Valore', align: 'right', render: (r) => r.v },
      ], [
        { k: 'Recensioni in attesa di risposta', v: rev.noResponse },
        { k: 'Recensioni da pubblicare', v: rev.pending },
        { k: 'Buchi di calendario (60gg)', v: gaps.length },
        { k: 'Notti orfane', v: gaps.filter((g) => g.orphan).length },
        { k: 'Ricavo potenziale nei buchi', v: fmtMoney(sum(gaps, (g) => g.lostRevenue)) },
        { k: 'Lead time medio', v: k.leadTime + ' giorni' },
      ])}
      <div class="catBars">${rev.categories.map((c) => `<div class="barRow"><div class="barLabel">${esc(c.label)}</div><div class="barTrack"><span style="width:${c.avg / 5 * 100}%"></span></div><div class="barVal">${c.avg}★</div></div>`).join('')}</div>
    `)}
  </div>
  `;

  mount.querySelector('#range').onchange = (e) => { period = e.target.value; render(mount); };
  mount.querySelector('#prop').onchange = (e) => { propFilter = e.target.value; render(mount); };
  mount.querySelector('#export').onclick = () => {
    download(`analytics_${period}.csv`, toCSV(perf.map((u) => ({
      struttura: u.property.name, unita: u.unit.name, ricavi: u.revenue, notti: u.soldNights,
      occupazione: u.occupancy, adr: u.adr, revpar: u.revpar, rating: u.rating || '',
    }))));
    toast('Report esportato');
  };
}
