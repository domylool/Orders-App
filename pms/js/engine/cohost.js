// AI CoHost: interrogazione in linguaggio naturale sui dati reali dell'account.
// Rispetta i permessi: un proprietario vede solo le proprie strutture.
import { getState, byId, visibleUnitIds, visibleProperties, currentUser } from '../store.js';
import { computeKPIs, channelMix, unitPerformance, calendarGaps, buildOwnerStatement, reviewStats, monthlySeries } from './metrics.js';
import { addDays, addMonths, monthStart, monthEnd, toISO, diffDays, fmtMoney, fmtPct, fmtNum, fmtDate, round2, sum, esc } from '../util.js';

const today = () => toISO(new Date());

// ---------- parsing del periodo ----------
export function parsePeriod(q) {
  const t = today();
  const s = q.toLowerCase();
  if (/mese scorso|scorso mese|ultimo mese/.test(s)) {
    const m = monthStart(addMonths(t, -1));
    return { from: m, to: addDays(monthEnd(m), 1), label: 'mese scorso' };
  }
  if (/questo mese|mese corrente|nel mese/.test(s)) {
    const m = monthStart(t);
    return { from: m, to: addDays(monthEnd(m), 1), label: 'questo mese' };
  }
  if (/prossimo mese|mese prossimo/.test(s)) {
    const m = monthStart(addMonths(t, 1));
    return { from: m, to: addDays(monthEnd(m), 1), label: 'prossimo mese' };
  }
  if (/quest'anno|questo anno|anno corrente|ytd/.test(s)) {
    return { from: t.slice(0, 4) + '-01-01', to: addDays(t, 1), label: "quest'anno" };
  }
  if (/anno scorso|scorso anno/.test(s)) {
    const y = Number(t.slice(0, 4)) - 1;
    return { from: `${y}-01-01`, to: `${y + 1}-01-01`, label: 'anno scorso' };
  }
  const gg = s.match(/ultim[ie]\s+(\d+)\s*giorni/);
  if (gg) return { from: addDays(t, -Number(gg[1])), to: addDays(t, 1), label: `ultimi ${gg[1]} giorni` };
  const mm = s.match(/ultim[ie]\s+(\d+)\s*mesi/);
  if (mm) return { from: monthStart(addMonths(t, -Number(mm[1]) + 1)), to: addDays(t, 1), label: `ultimi ${mm[1]} mesi` };
  if (/estate/.test(s)) return { from: `${t.slice(0, 4)}-06-01`, to: `${t.slice(0, 4)}-09-01`, label: 'estate' };
  if (/oggi/.test(s)) return { from: t, to: addDays(t, 1), label: 'oggi' };
  if (/domani/.test(s)) return { from: addDays(t, 1), to: addDays(t, 2), label: 'domani' };
  if (/weekend|fine settimana/.test(s)) {
    const d = new Date();
    const dow = d.getDay();
    const ven = addDays(t, (5 - dow + 7) % 7);
    return { from: ven, to: addDays(ven, 3), label: 'questo weekend' };
  }
  if (/settimana prossima|prossima settimana/.test(s)) return { from: addDays(t, 7), to: addDays(t, 14), label: 'settimana prossima' };
  if (/questa settimana|settimana/.test(s)) return { from: t, to: addDays(t, 7), label: 'questa settimana' };
  return { from: monthStart(t), to: addDays(monthEnd(monthStart(t)), 1), label: 'questo mese' };
}

function scopeUnits() {
  return visibleUnitIds();
}

function findProperty(q) {
  const s = q.toLowerCase();
  return visibleProperties().find((p) => s.includes(p.name.toLowerCase()) || s.includes(p.city.toLowerCase()));
}

// ---------- intents ----------
const HANDLERS = [
  {
    key: 'revenue',
    match: (q) => /(fatturat|ricav|incass|revenue|guadagn|quanto ho fatto)/i.test(q),
    run: (q) => {
      const p = parsePeriod(q);
      const prop = findProperty(q);
      const units = prop ? getState().units.filter((u) => u.propertyId === prop.id).map((u) => u.id) : scopeUnits();
      const k = computeKPIs(p.from, p.to, units);
      const prev = computeKPIs(addDays(p.from, -diffDays(p.from, p.to)), p.from, units);
      const delta = prev.revenue ? round2((k.revenue / prev.revenue - 1) * 100) : 0;
      const mix = channelMix(p.from, p.to, units).slice(0, 4);
      return {
        headline: `${fmtMoney(k.revenue)} di ricavi ${p.label}${prop ? ` su ${prop.name}` : ''}`,
        body: `Netto commissioni OTA: <b>${fmtMoney(k.netRevenue)}</b> (${fmtMoney(k.commissions)} di commissioni). ${k.bookings} prenotazioni, ${fmtNum(k.soldNights)} notti vendute, ADR ${fmtMoney(k.adr)}, occupazione ${fmtPct(k.occupancy)}. Variazione sul periodo precedente: <b class="${delta >= 0 ? 'pos' : 'neg'}">${delta >= 0 ? '+' : ''}${fmtNum(delta, 1)}%</b>.`,
        table: { cols: ['Canale', 'Ricavi', 'Quota', 'Commissioni'], rows: mix.map((m) => [m.name, fmtMoney(m.revenue), fmtPct(m.share), fmtMoney(m.commission)]) },
        link: '#/analytics',
      };
    },
  },
  {
    key: 'checkins',
    match: (q) => /(check.?in|arriv|chi entra|chi arriva)/i.test(q),
    run: (q) => {
      const p = parsePeriod(q);
      const units = scopeUnits();
      const s = getState();
      const rows = s.bookings.filter((b) => b.status !== 'cancelled' && units.includes(b.unitId) && b.checkIn >= p.from && b.checkIn < p.to)
        .sort((a, b) => a.checkIn.localeCompare(b.checkIn));
      return {
        headline: `${rows.length} check-in ${p.label}`,
        body: rows.length ? 'Ecco chi arriva, con unità, canale e stato del pagamento.' : 'Nessun arrivo in questo periodo.',
        table: {
          cols: ['Data', 'Ospite', 'Unità', 'Notti', 'Canale', 'Pagamento'],
          rows: rows.map((b) => [fmtDate(b.checkIn), byId('guests', b.guestId)?.name, byId('units', b.unitId)?.name, b.nights, byId('channels', b.channelId)?.name || 'Diretto', b.paymentStatus]),
        },
        link: '#/bookings',
      };
    },
  },
  {
    key: 'checkouts',
    match: (q) => /(check.?out|partenz|chi esce)/i.test(q),
    run: (q) => {
      const p = parsePeriod(q);
      const units = scopeUnits();
      const s = getState();
      const rows = s.bookings.filter((b) => b.status !== 'cancelled' && units.includes(b.unitId) && b.checkOut >= p.from && b.checkOut < p.to)
        .sort((a, b) => a.checkOut.localeCompare(b.checkOut));
      return {
        headline: `${rows.length} check-out ${p.label}`,
        body: 'Ogni partenza genera automaticamente il task di pulizia.',
        table: { cols: ['Data', 'Ospite', 'Unità', 'Pulizia'], rows: rows.map((b) => [fmtDate(b.checkOut), byId('guests', b.guestId)?.name, byId('units', b.unitId)?.name, s.tasks.find((t) => t.bookingId === b.id && t.type === 'Pulizie')?.status || '—']) },
        link: '#/operations',
      };
    },
  },
  {
    key: 'occupancy',
    match: (q) => /(occupazion|occupanc|quanto sono pien|riempiment)/i.test(q),
    run: (q) => {
      const p = parsePeriod(q);
      const units = scopeUnits();
      const k = computeKPIs(p.from, p.to, units);
      const perf = unitPerformance(p.from, p.to, units).sort((a, b) => b.occupancy - a.occupancy);
      return {
        headline: `Occupazione ${fmtPct(k.occupancy)} ${p.label}`,
        body: `${fmtNum(k.soldNights)} notti vendute su ${fmtNum(k.sellable)} disponibili (${fmtNum(k.blocked)} notti bloccate escluse). RevPAR ${fmtMoney(k.revpar)}, ADR ${fmtMoney(k.adr)}.`,
        table: { cols: ['Unità', 'Occupazione', 'ADR', 'RevPAR'], rows: perf.slice(0, 8).map((u) => [`${u.property.name} · ${u.unit.name}`, fmtPct(u.occupancy), fmtMoney(u.adr), fmtMoney(u.revpar)]) },
        link: '#/analytics',
      };
    },
  },
  {
    key: 'adr',
    match: (q) => /\b(adr|revpar|tariffa media|prezzo medio)\b/i.test(q),
    run: (q) => {
      const p = parsePeriod(q);
      const units = scopeUnits();
      const k = computeKPIs(p.from, p.to, units);
      const series = monthlySeries(6, units);
      return {
        headline: `ADR ${fmtMoney(k.adr)} · RevPAR ${fmtMoney(k.revpar)} (${p.label})`,
        body: `Calcolati su ${fmtNum(k.soldNights)} notti vendute e ${fmtNum(k.sellable)} notti disponibili.`,
        table: { cols: ['Mese', 'ADR', 'RevPAR', 'Occupazione'], rows: series.map((m) => [m.month.slice(0, 7), fmtMoney(m.adr), fmtMoney(m.revpar), fmtPct(m.occupancy)]) },
        link: '#/revenue',
      };
    },
  },
  {
    key: 'reviews',
    match: (q) => /(recension|review|rating|valutazion|stelle)/i.test(q),
    run: (q) => {
      const units = scopeUnits();
      const st = reviewStats(units);
      const s = getState();
      const perUnit = s.units.filter((u) => units.includes(u.id)).map((u) => {
        const rv = s.reviews.filter((r) => r.unitId === u.id);
        return { unit: u, n: rv.length, avg: rv.length ? round2(sum(rv, (r) => r.rating) / rv.length) : 0 };
      }).filter((x) => x.n).sort((a, b) => b.avg - a.avg);
      const best = perUnit[0];
      return {
        headline: best ? `Il meglio recensito è ${byId('properties', best.unit.propertyId).name} · ${best.unit.name} (${best.avg}★ su ${best.n} recensioni)` : 'Nessuna recensione',
        body: `Media generale <b>${st.avg}★</b> su ${st.count} recensioni. ${st.pending} in attesa di pubblicazione, ${st.noResponse} senza risposta. Categorie: ${st.categories.map((c) => `${c.label} ${c.avg}★`).join(' · ')}.`,
        table: { cols: ['Unità', 'Media', 'Recensioni'], rows: perUnit.slice(0, 8).map((x) => [`${byId('properties', x.unit.propertyId).name} · ${x.unit.name}`, x.avg + '★', x.n]) },
        link: '#/reviews',
      };
    },
  },
  {
    key: 'mix',
    match: (q) => /(canal|channel|ota|mix|da dove.*prenotaz|airbnb|booking\.com)/i.test(q),
    run: (q) => {
      const p = parsePeriod(q);
      const units = scopeUnits();
      const mix = channelMix(p.from, p.to, units);
      const direct = mix.find((m) => m.channelId === 'direct');
      return {
        headline: `Channel mix ${p.label}`,
        body: `${mix.length} canali attivi. Le dirette valgono <b>${direct ? fmtPct(direct.share) : '0%'}</b> del fatturato: ogni punto in più sono commissioni risparmiate.`,
        table: { cols: ['Canale', 'Ricavi', 'Quota', 'Notti', 'ADR', 'Commissioni'], rows: mix.map((m) => [m.name, fmtMoney(m.revenue), fmtPct(m.share), m.nights, fmtMoney(m.adr), fmtMoney(m.commission)]) },
        link: '#/channels',
      };
    },
  },
  {
    key: 'gaps',
    match: (q) => /(buch|gap|orfan|notti libere|gi[oò]rni liberi|gior?ni vuoti|disponibil)/i.test(q),
    run: (q) => {
      const t = today();
      const units = scopeUnits();
      const gaps = calendarGaps(t, addDays(t, 60), units);
      const orphan = gaps.filter((g) => g.orphan);
      return {
        headline: `${gaps.length} buchi di calendario nei prossimi 60 giorni, di cui ${orphan.length} notti orfane`,
        body: `Ricavo potenzialmente perso: <b>${fmtMoney(sum(gaps, (g) => g.lostRevenue))}</b>. Le notti orfane sono più corte del soggiorno minimo: la regola di pricing dedicata le sconta automaticamente.`,
        table: { cols: ['Unità', 'Dal', 'Al', 'Notti', 'Tipo'], rows: gaps.slice(0, 12).map((g) => [g.unit.name, fmtDate(g.from), fmtDate(g.to), g.nights, g.orphan ? 'Orfana' : 'Gap']) },
        link: '#/revenue',
      };
    },
  },
  {
    key: 'statement',
    match: (q) => /(owner statement|estratto conto|rendicont|quanto devo.*proprietar|payout)/i.test(q),
    run: (q) => {
      const p = parsePeriod(q);
      const s = getState();
      const u = currentUser();
      const owners = u.role === 'owner' ? s.owners.filter((o) => o.id === u.ownerId) : s.owners;
      const rows = owners.map((o) => {
        const st = buildOwnerStatement(o.id, p.from);
        return [o.name, fmtMoney(st.totals.gross), fmtMoney(st.totals.otaCommission), fmtMoney(st.totals.mgmtFee), fmtMoney(st.totals.expenses), fmtMoney(st.totals.payout)];
      });
      const tot = owners.reduce((a, o) => a + buildOwnerStatement(o.id, p.from).totals.payout, 0);
      return {
        headline: `Netto da liquidare ai proprietari ${p.label}: ${fmtMoney(tot)}`,
        body: 'Gli estratti conto sono generabili in PDF/CSV dal portale proprietario.',
        table: { cols: ['Proprietario', 'Lordo', 'Commissioni OTA', 'Fee gestione', 'Spese', 'Netto'], rows },
        link: '#/owners',
      };
    },
  },
  {
    key: 'tasks',
    match: (q) => /(task|pulizi|manutenz|da fare|attivit)/i.test(q),
    run: (q) => {
      const p = parsePeriod(q);
      const s = getState();
      const units = scopeUnits();
      const rows = s.tasks.filter((t) => units.includes(t.unitId) && t.due >= p.from && t.due < p.to)
        .sort((a, b) => a.due.localeCompare(b.due));
      const aperti = rows.filter((t) => t.status !== 'done');
      return {
        headline: `${rows.length} task ${p.label} (${aperti.length} ancora aperti)`,
        body: 'I task di pulizia e preparazione nascono automaticamente dalle prenotazioni e si spostano se le date cambiano.',
        table: { cols: ['Data', 'Task', 'Unità', 'Assegnato a', 'Stato'], rows: rows.slice(0, 15).map((t) => [fmtDate(t.due), t.title, byId('units', t.unitId)?.name, byId('users', t.assigneeId)?.name || byId('vendors', t.vendorId)?.name || '—', t.status]) },
        link: '#/operations',
      };
    },
  },
  {
    key: 'expenses',
    match: (q) => /(spes|cost|uscite|expense|manutenzion.*cost)/i.test(q),
    run: (q) => {
      const p = parsePeriod(q);
      const s = getState();
      const props = visibleProperties().map((x) => x.id);
      const rows = s.expenses.filter((e) => props.includes(e.propertyId) && e.date >= p.from && e.date < p.to);
      const byCat = new Map();
      for (const e of rows) byCat.set(e.category, (byCat.get(e.category) || 0) + e.amount);
      return {
        headline: `${fmtMoney(sum(rows, (e) => e.amount))} di spese ${p.label}`,
        body: `${rows.length} voci registrate su ${props.length} strutture.`,
        table: { cols: ['Categoria', 'Importo'], rows: [...byCat.entries()].sort((a, b) => b[1] - a[1]).map(([c, v]) => [c, fmtMoney(v)]) },
        link: '#/finance',
      };
    },
  },
  {
    key: 'pending',
    match: (q) => /(non pagat|da incassar|insolut|pagament.*sospes|pending)/i.test(q),
    run: () => {
      const s = getState();
      const units = scopeUnits();
      const rows = s.bookings.filter((b) => b.status !== 'cancelled' && units.includes(b.unitId) && b.paymentStatus !== 'paid' && b.checkOut >= today());
      return {
        headline: `${rows.length} prenotazioni con pagamento aperto (${fmtMoney(sum(rows, (b) => b.total))})`,
        body: 'Gli addebiti programmati partono automaticamente 7 giorni prima del check-in.',
        table: { cols: ['Codice', 'Ospite', 'Check-in', 'Importo', 'Stato'], rows: rows.slice(0, 15).map((b) => [b.code, byId('guests', b.guestId)?.name, fmtDate(b.checkIn), fmtMoney(b.total), b.paymentStatus]) },
        link: '#/finance',
      };
    },
  },
  {
    key: 'best',
    match: (q) => /(miglior|top|peggior|rende di pi|rende di me)/i.test(q),
    run: (q) => {
      const p = parsePeriod(q);
      const units = scopeUnits();
      const perf = unitPerformance(p.from, p.to, units);
      const worst = /peggior/i.test(q);
      const list = worst ? [...perf].reverse() : perf;
      return {
        headline: `${worst ? 'Meno redditizia' : 'Più redditizia'} ${p.label}: ${list[0] ? `${list[0].property.name} · ${list[0].unit.name} (${fmtMoney(list[0].revenue)})` : '—'}`,
        body: 'Classifica per ricavi nel periodo, con occupazione, ADR e rating.',
        table: { cols: ['Unità', 'Ricavi', 'Occup.', 'ADR', 'RevPAR', 'Rating'], rows: list.slice(0, 10).map((u) => [`${u.property.name} · ${u.unit.name}`, fmtMoney(u.revenue), fmtPct(u.occupancy), fmtMoney(u.adr), fmtMoney(u.revpar), u.rating ? u.rating + '★' : '—']) },
        link: '#/analytics',
      };
    },
  },
  {
    key: 'guests',
    match: (q) => /(ospiti ricorrent|ospite abitual|clienti fedel|top ospiti)/i.test(q),
    run: () => {
      const s = getState();
      const units = scopeUnits();
      const map = new Map();
      for (const b of s.bookings.filter((x) => x.status !== 'cancelled' && units.includes(x.unitId))) {
        const cur = map.get(b.guestId) || { n: 0, spesa: 0 };
        cur.n++; cur.spesa += b.total;
        map.set(b.guestId, cur);
      }
      const rows = [...map.entries()].map(([gid, v]) => ({ g: byId('guests', gid), ...v })).sort((a, b) => b.spesa - a.spesa);
      return {
        headline: `${rows.filter((r) => r.n > 1).length} ospiti con più di un soggiorno`,
        body: 'Sono i candidati naturali per campagne dirette e codici sconto di ritorno.',
        table: { cols: ['Ospite', 'Soggiorni', 'Speso', 'Paese'], rows: rows.slice(0, 10).map((r) => [r.g?.name, r.n, fmtMoney(r.spesa), r.g?.country]) },
        link: '#/guests',
      };
    },
  },
  {
    key: 'sync',
    match: (q) => /(sincronizz|sync|errori.*canal|mapping|annunci.*errore)/i.test(q),
    run: () => {
      const s = getState();
      const problems = [];
      for (const u of s.units) {
        for (const [cid, l] of Object.entries(u.listings)) {
          if (l.status === 'error' || (l.errors || []).length) problems.push({ u, cid, l });
        }
      }
      return {
        headline: `${problems.length} annunci con problemi di mapping`,
        body: `Coda di sincronizzazione: ${s.syncQueue.filter((j) => j.status === 'queued' || j.status === 'retry').length} job in attesa, ${s.syncQueue.filter((j) => j.status === 'failed').length} falliti.`,
        table: { cols: ['Unità', 'Canale', 'Problema'], rows: problems.slice(0, 12).map((p) => [p.u.name, byId('channels', p.cid)?.name, (p.l.errors || []).map((e) => e.message).join(' · ') || 'Stato errore']) },
        link: '#/channels',
      };
    },
  },
];

const SUGGESTIONS = [
  'Quanto ho fatturato il mese scorso?',
  'Chi fa check-in questo weekend?',
  'Quale annuncio ha le recensioni migliori?',
  "Qual è l'occupazione di questo mese?",
  'Mostrami il channel mix degli ultimi 3 mesi',
  'Quali buchi di calendario ho nei prossimi 60 giorni?',
  'Quanto devo liquidare ai proprietari il mese scorso?',
  'Quali pagamenti sono ancora aperti?',
  'Quali task ho questa settimana?',
  'Qual è ADR e RevPAR di quest’anno?',
];

export function cohostSuggestions() {
  return SUGGESTIONS;
}

export function askCohost(question) {
  const q = String(question || '').trim();
  if (!q) return null;
  const user = currentUser();
  const scopeNote = user.role === 'owner'
    ? `Risposta limitata alle tue strutture (${visibleProperties().map((p) => p.name).join(', ') || 'nessuna'}).`
    : null;

  for (const h of HANDLERS) {
    if (h.match(q)) {
      const res = h.run(q);
      return { ...res, intent: h.key, scopeNote, at: Date.now(), question: q };
    }
  }

  // Fallback: riepilogo generale del periodo richiesto.
  const p = parsePeriod(q);
  const k = computeKPIs(p.from, p.to, scopeUnits());
  return {
    intent: 'fallback',
    headline: `Riepilogo ${p.label}`,
    body: `Non ho riconosciuto la domanda con certezza, ecco il quadro generale: ricavi <b>${fmtMoney(k.revenue)}</b>, occupazione <b>${fmtPct(k.occupancy)}</b>, ADR <b>${fmtMoney(k.adr)}</b>, RevPAR <b>${fmtMoney(k.revpar)}</b> su ${k.bookings} prenotazioni. Prova a chiedere di ricavi, occupazione, check-in, recensioni, canali, buchi di calendario, task, spese o owner statement.`,
    table: null, scopeNote, at: Date.now(), question: q,
  };
}
