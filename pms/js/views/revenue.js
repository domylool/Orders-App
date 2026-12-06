import { getState, byId, update, visibleUnitIds, can } from '../store.js';
import { suggestPrice, applySuggestions, pricingImpact, PRICING_ENGINES, setOverride } from '../engine/pricing.js';
import { computeKPIs, calendarGaps, monthlySeries, marketBenchmark } from '../engine/metrics.js';
import { enqueue } from '../engine/sync.js';
import { card, table, badge, kpi, toast, modal, field, input, select, checkbox, formData, barChart, progress, confirmDialog } from '../ui.js';
import { esc, fmtMoney, fmtPct, fmtNum, fmtDate, toISO, addDays, sum, uid, isWeekend, dow, parseISO } from '../util.js';

let tab = 'overview';
let gridFrom = toISO(new Date());

export function render(mount) {
  const s = getState();
  const units = visibleUnitIds();
  const t = toISO(new Date());
  const k = computeKPIs(addDays(t, -30), addDays(t, 1), units);
  const impact = pricingImpact(units.slice(0, 8), t, 90);
  const gaps = calendarGaps(t, addDays(t, 60), units);
  const orphans = gaps.filter((g) => g.orphan);

  mount.innerHTML = `
  <div class="pageHead">
    <div><h1>Revenue management</h1><p class="muted">Dynamic pricing nativo o motore esterno, con metriche ADR, RevPAR, occupazione e notti orfane.</p></div>
    <div class="pageActions">
      ${can('revenue.edit') ? '<button class="btn ghost" id="newRule">+ Regola</button>' : ''}
      ${can('revenue.edit') ? '<button class="btn primary" id="applyAll">Applica prezzi consigliati (90gg)</button>' : ''}
    </div>
  </div>

  <div class="kpiRow">
    ${kpi('Uplift stimato', '+' + fmtNum(impact.uplift, 1) + '%', `su ${fmtNum(impact.nights)} notti libere a 90 giorni`)}
    ${kpi('ADR 30gg', fmtMoney(k.adr), `RevPAR ${fmtMoney(k.revpar)}`)}
    ${kpi('Occupazione 30gg', fmtPct(k.occupancy))}
    ${kpi('Notti orfane', orphans.length, `${fmtMoney(sum(orphans, (g) => g.lostRevenue))} a rischio`)}
    ${kpi('Motore attivo', PRICING_ENGINES[s.settings.pricingEngine].label, s.settings.dynamicPricing ? 'dynamic pricing attivo' : 'disattivato')}
  </div>

  <div class="tabs" id="tabs">
    ${[['overview', 'Panoramica'], ['grid', 'Griglia prezzi'], ['rules', 'Regole'], ['gaps', 'Buchi e notti orfane'], ['engines', 'Motori esterni']].map(([v, l]) =>
      `<button class="tab ${tab === v ? 'active' : ''}" data-tab="${v}">${l}</button>`).join('')}
  </div>
  <div id="tabBody"></div>
  `;

  mount.querySelector('#tabs').onclick = (e) => {
    const b = e.target.closest('[data-tab]');
    if (b) { tab = b.dataset.tab; render(mount); }
  };
  mount.querySelector('#applyAll')?.addEventListener('click', () => {
    confirmDialog('Applicare i prezzi consigliati?', `Verranno aggiornate le tariffe delle prossime 90 notti su ${units.length} unità e inviate a tutti i canali collegati.`, () => {
      const n = applySuggestions(units, t, 90);
      update(() => {}, 'prices');
      for (const u of units) enqueue('rates', u);
      toast(`${n} tariffe aggiornate e sincronizzate`);
      render(mount);
    }, 'Applica');
  });
  mount.querySelector('#newRule')?.addEventListener('click', () => ruleModal(null, () => render(mount)));

  const body = mount.querySelector('#tabBody');
  if (tab === 'overview') overview(body, units);
  else if (tab === 'grid') grid(body, mount, units);
  else if (tab === 'rules') rules(body, mount);
  else if (tab === 'gaps') gapsView(body, mount, gaps);
  else engines(body, mount);
}

function overview(body, units) {
  const s = getState();
  const t = toISO(new Date());
  const series = monthlySeries(9, units, 3);
  const cities = [...new Set(s.properties.map((p) => p.city))];
  const bench = cities.map((c) => marketBenchmark(c));

  body.innerHTML = card('ADR, RevPAR e occupazione', table([
    { label: 'Mese', render: (m) => esc(m.month.slice(0, 7)) + (m.month > t ? ' <span class="chip small">forecast</span>' : '') },
    { label: 'Notti vendute', align: 'right', render: (m) => fmtNum(m.soldNights) },
    { label: 'Occupazione', align: 'right', render: (m) => fmtPct(m.occupancy) },
    { label: 'ADR', align: 'right', render: (m) => fmtMoney(m.adr) },
    { label: 'RevPAR', align: 'right', render: (m) => fmtMoney(m.revpar) },
    { label: 'Ricavi', align: 'right', render: (m) => fmtMoney(m.revenue) },
  ], series)) + card('Benchmark di mercato', `
    <p class="muted small">Confronto con i comparables della stessa città sugli ultimi 90 giorni.</p>
    ${table([
      { label: 'Città', render: (b) => `<b>${esc(b.city)}</b>` },
      { label: 'Occupazione (tu)', align: 'right', render: (b) => fmtPct(b.mine.occupancy) },
      { label: 'Occupazione (mercato)', align: 'right', render: (b) => fmtPct(b.market.occupancy) },
      { label: 'ADR (tu)', align: 'right', render: (b) => fmtMoney(b.mine.adr) },
      { label: 'ADR (mercato)', align: 'right', render: (b) => fmtMoney(b.market.adr) },
      { label: 'RevPAR (tu)', align: 'right', render: (b) => fmtMoney(b.mine.revpar) },
      { label: 'Gap', render: (b) => { const d = b.mine.revpar - b.market.revpar; return `<b class="${d >= 0 ? 'pos' : 'neg'}">${d >= 0 ? '+' : ''}${fmtMoney(d)}</b>`; } },
    ], bench)}
  `);
}

function grid(body, mount, units) {
  const s = getState();
  const us = s.units.filter((u) => units.includes(u.id)).slice(0, 12);
  const dates = [];
  for (let i = 0; i < 21; i++) dates.push(addDays(gridFrom, i));

  body.innerHTML = card('Griglia prezzi consigliati', `
    <div class="toolbar">
      <button class="btn tiny ghost" id="gPrev">←</button>
      <button class="btn tiny ghost" id="gToday">Oggi</button>
      <button class="btn tiny ghost" id="gNext">→</button>
      <span class="muted small">${fmtDate(dates[0])} → ${fmtDate(dates[dates.length - 1])}</span>
    </div>
    <div class="tableWrap">
      <table class="tbl priceGrid">
        <thead><tr><th>Unità</th>${dates.map((d) => `<th class="${isWeekend(d) ? 'we' : ''}"><span class="muted small">${dow(d)}</span><br>${parseISO(d).getDate()}</th>`).join('')}</tr></thead>
        <tbody>
          ${us.map((u) => `<tr>
            <td><b>${esc(u.name)}</b><br><span class="muted small">base ${fmtMoney(u.basePrice)}</span></td>
            ${dates.map((d) => {
              const sg = suggestPrice(u.id, d);
              const cls = sg.override != null ? 'ovr' : sg.delta > 12 ? 'up' : sg.delta < -12 ? 'down' : '';
              return `<td class="pcell ${cls}"><button data-p="${u.id}|${d}" title="${esc(sg.factors.map((f) => f.name + ' ' + f.pct + '%').join(' · '))}">${Math.round(sg.price)}</button></td>`;
            }).join('')}
          </tr>`).join('')}
        </tbody>
      </table>
    </div>
    <div class="legendInline"><span class="chip up">rialzo</span><span class="chip down">ribasso</span><span class="chip ovr">override manuale</span></div>
  `);

  body.querySelector('#gPrev').onclick = () => { gridFrom = addDays(gridFrom, -21); render(mount); };
  body.querySelector('#gNext').onclick = () => { gridFrom = addDays(gridFrom, 21); render(mount); };
  body.querySelector('#gToday').onclick = () => { gridFrom = toISO(new Date()); render(mount); };
  body.querySelectorAll('[data-p]').forEach((el) => el.onclick = () => {
    const [uid2, d] = el.dataset.p.split('|');
    const sg = suggestPrice(uid2, d);
    modal({
      title: `${byId('units', uid2).name} · ${fmtDate(d)}`,
      body: `<div class="priceBox">
          <div><span class="muted small">Applicato</span><div class="big">${fmtMoney(sg.price)}</div></div>
          <div><span class="muted small">Consigliato</span><div class="big">${fmtMoney(sg.suggested)}</div></div>
          <div><span class="muted small">Base</span><div class="big muted">${fmtMoney(sg.base)}</div></div>
        </div>
        <div class="factors">${sg.factors.map((f) => `<div class="factorRow"><span>${esc(f.name)}</span><b class="${f.pct >= 0 ? 'pos' : 'neg'}">${f.pct >= 0 ? '+' : ''}${f.pct}%</b></div>`).join('') || '<span class="muted">Nessuna regola</span>'}</div>
        <form id="pf">${field('Override manuale', input('price', sg.override ?? '', 'number', `placeholder="${sg.suggested}"`))}</form>`,
      actions: [
        { label: 'Rimuovi override', kind: 'ghost', onClick: () => { update(() => setOverride(uid2, d, null), 'price'); enqueue('rates', uid2); render(mount); } },
        { label: 'Salva', kind: 'primary', onClick: (r) => {
          const v = formData(r.querySelector('#pf')).price;
          update(() => setOverride(uid2, d, v === null || v === '' ? null : Number(v)), 'price');
          enqueue('rates', uid2);
          toast('Tariffa aggiornata e inviata ai canali');
          render(mount);
        } },
      ],
    });
  });
}

const RULE_TYPES = {
  season: 'Stagione (MM-DD)', dow: 'Giorno della settimana', lastminute: 'Last minute',
  demand: 'Domanda / occupazione', event: 'Evento', orphan: 'Notti orfane',
};

function rules(body, mount) {
  const s = getState();
  body.innerHTML = card('Regole di pricing', table([
    { label: 'Regola', render: (r) => `<b>${esc(r.name)}</b>` },
    { label: 'Tipo', render: (r) => badge(RULE_TYPES[r.type] || r.type, 'neutral') },
    { label: 'Condizione', render: (r) => esc(ruleCondition(r)) },
    { label: 'Aggiustamento', align: 'right', render: (r) => `<b class="${r.adjustPct >= 0 ? 'pos' : 'neg'}">${r.adjustPct >= 0 ? '+' : ''}${r.adjustPct}%</b>` },
    { label: 'Stato', render: (r) => `<button class="btn tiny ${r.active ? 'ghost' : 'primary'}" data-toggle="${r.id}">${r.active ? 'Attiva' : 'Off'}</button>` },
    { label: '', render: (r) => `<button class="btn tiny ghost" data-edit="${r.id}">Modifica</button> <button class="btn tiny ghost" data-del="${r.id}">✕</button>` },
  ], s.pricingRules));

  body.addEventListener('click', (e) => {
    const tg = e.target.closest('[data-toggle]');
    if (tg) { update((st) => { const r = st.pricingRules.find((x) => x.id === tg.dataset.toggle); r.active = !r.active; }, 'rule'); return render(mount); }
    const ed = e.target.closest('[data-edit]');
    if (ed) return ruleModal(byId('pricingRules', ed.dataset.edit), () => render(mount));
    const dl = e.target.closest('[data-del]');
    if (dl) {
      update((st) => { st.pricingRules = st.pricingRules.filter((x) => x.id !== dl.dataset.del); }, 'rule-del');
      toast('Regola eliminata');
      render(mount);
    }
  });
}

function ruleCondition(r) {
  if (r.type === 'season') return `dal ${r.from} al ${r.to}`;
  if (r.type === 'dow') return r.days.map((d) => ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'][d]).join(', ');
  if (r.type === 'lastminute') return `entro ${r.windowDays} giorni e occupazione < 65%`;
  if (r.type === 'demand') return `occupazione > ${r.threshold}%`;
  if (r.type === 'event') return `${r.city === '*' ? 'tutte le città' : r.city} · ${r.from} → ${r.to}`;
  if (r.type === 'orphan') return `gap fino a ${r.maxGap} notti`;
  return '';
}

function ruleModal(rule, onDone) {
  const s = getState();
  modal({
    title: rule ? 'Modifica regola' : 'Nuova regola',
    body: `<form id="rf" class="formGrid">
      ${field('Nome', input('name', rule?.name || ''))}
      ${field('Tipo', select('type', Object.entries(RULE_TYPES).map(([v, l]) => ({ value: v, label: l })), rule?.type || 'season'))}
      ${field('Aggiustamento %', input('adjustPct', rule?.adjustPct ?? 10, 'number'))}
      ${field('Da (MM-DD o data)', input('from', rule?.from || '06-15'))}
      ${field('A (MM-DD o data)', input('to', rule?.to || '09-10'))}
      ${field('Città (solo eventi)', input('city', rule?.city || '*'))}
      ${field('Soglia occupazione %', input('threshold', rule?.threshold ?? 80, 'number'))}
      ${field('Finestra giorni (last minute)', input('windowDays', rule?.windowDays ?? 7, 'number'))}
      ${field('Gap max (orfane)', input('maxGap', rule?.maxGap ?? 2, 'number'))}
      ${field('Giorni (0=dom … 6=sab, separati da virgola)', input('days', (rule?.days || [5, 6]).join(',')))}
    </form>`,
    actions: [{ label: 'Annulla', kind: 'ghost' }, { label: 'Salva', kind: 'primary', onClick: (r) => {
      const d = formData(r.querySelector('#rf'));
      const obj = {
        id: rule?.id || uid('prc'), name: d.name, type: d.type, adjustPct: Number(d.adjustPct),
        from: d.from, to: d.to, city: d.city, threshold: Number(d.threshold),
        windowDays: Number(d.windowDays), maxGap: Number(d.maxGap),
        days: String(d.days).split(',').map((x) => Number(x.trim())).filter((x) => !isNaN(x)),
        active: rule ? rule.active : true,
      };
      update((st) => {
        if (rule) Object.assign(st.pricingRules.find((x) => x.id === rule.id), obj);
        else st.pricingRules.push(obj);
      }, 'rule-save');
      toast('Regola salvata');
      onDone();
    } }],
  });
}

function gapsView(body, mount, gaps) {
  body.innerHTML = card(`Buchi di calendario (60 giorni) — ${gaps.length}`, `
    <p class="muted small">Le notti orfane sono più corte del soggiorno minimo: la regola dedicata le sconta automaticamente per riempirle.</p>
    ${table([
      { label: 'Unità', render: (g) => `<b>${esc(g.unit.name)}</b><br><span class="muted small">${esc(byId('properties', g.unit.propertyId).name)}</span>` },
      { label: 'Periodo', render: (g) => `${fmtDate(g.from)} → ${fmtDate(g.to)}` },
      { label: 'Notti', align: 'right', render: (g) => g.nights },
      { label: 'Tipo', render: (g) => g.orphan ? badge('Notte orfana', 'warn') : badge('Gap', 'neutral') },
      { label: 'Potenziale', align: 'right', render: (g) => fmtMoney(g.lostRevenue) },
      { label: '', render: (g) => `<button class="btn tiny ghost" data-fill="${g.unitId}|${g.from}|${g.nights}">Sconta e sincronizza</button>` },
    ], gaps.slice(0, 40))}
  `);
  body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-fill]');
    if (!b) return;
    const [uid2, from, n] = b.dataset.fill.split('|');
    update((st) => {
      for (let i = 0; i < Number(n); i++) {
        const d = addDays(from, i);
        const sg = suggestPrice(uid2, d);
        setOverride(uid2, d, Math.round(sg.suggested * 0.82));
      }
    }, 'gap-fill');
    enqueue('rates', uid2);
    toast('Sconto del 18% applicato al gap e inviato ai canali');
    render(mount);
  });
}

function engines(body, mount) {
  const s = getState();
  body.innerHTML = card('Motore di pricing', `
    <p class="muted small">Puoi usare il motore nativo oppure delegare a un motore esterno mantenendo la stessa distribuzione.</p>
    <div class="cardsGrid">
      ${Object.entries(PRICING_ENGINES).map(([k, v]) => `
        <div class="miniCard ${s.settings.pricingEngine === k ? 'sel' : ''}">
          <b>${esc(v.label)}</b>
          <span class="muted small">Aggressività ${v.aggressiveness}×</span>
          <button class="btn tiny ${s.settings.pricingEngine === k ? 'primary' : 'ghost'}" data-eng="${k}">${s.settings.pricingEngine === k ? 'In uso' : 'Attiva'}</button>
        </div>`).join('')}
    </div>
    <div class="checkRow">
      <label class="check"><input type="checkbox" id="dpToggle" ${s.settings.dynamicPricing ? 'checked' : ''}><span>Dynamic pricing attivo</span></label>
    </div>
  `);
  body.querySelectorAll('[data-eng]').forEach((el) => el.onclick = () => {
    update((st) => { st.settings.pricingEngine = el.dataset.eng; }, 'engine');
    toast(`Motore ${PRICING_ENGINES[el.dataset.eng].label} attivato`);
    render(mount);
  });
  body.querySelector('#dpToggle').onchange = (e) => {
    update((st) => { st.settings.dynamicPricing = e.target.checked; }, 'dp');
    render(mount);
  };
}
