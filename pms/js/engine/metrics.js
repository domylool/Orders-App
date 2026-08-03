// Motore metriche: occupazione, ADR, RevPAR, channel mix, gap calendario, owner statement.
import { getState, byId } from '../store.js';
import { addDays, diffDays, monthStart, monthEnd, toISO, round2, sum, overlaps, addMonths } from '../util.js';

export function bookingsInRange(from, to, unitIds = null) {
  const s = getState();
  return s.bookings.filter((b) =>
    b.status !== 'cancelled' &&
    (!unitIds || unitIds.includes(b.unitId)) &&
    overlaps(b.checkIn, b.checkOut, from, to)
  );
}

/** Notti effettivamente cadute dentro [from,to). */
export function nightsInRange(b, from, to) {
  const s = b.checkIn > from ? b.checkIn : from;
  const e = b.checkOut < to ? b.checkOut : to;
  return Math.max(0, diffDays(s, e));
}

/** Ricavo proporzionale alle notti che cadono nel periodo (accommodation + extra, senza tasse). */
export function revenueInRange(b, from, to) {
  const n = nightsInRange(b, from, to);
  if (!n) return 0;
  const perNight = (b.accommodation + b.extrasTot + b.cleaningFee) / b.nights;
  return round2(perNight * n);
}

export function computeKPIs(from, to, unitIds = null) {
  const s = getState();
  const units = s.units.filter((u) => u.active && (!unitIds || unitIds.includes(u.id)));
  const days = Math.max(1, diffDays(from, to));
  const available = units.length * days;

  const bks = bookingsInRange(from, to, units.map((u) => u.id));
  const soldNights = sum(bks, (b) => nightsInRange(b, from, to));
  const revenue = round2(sum(bks, (b) => revenueInRange(b, from, to)));
  const commissions = round2(sum(bks, (b) => b.commission * (nightsInRange(b, from, to) / b.nights)));

  // notti bloccate (manutenzione/uso proprietario) escluse dalla disponibilità teorica
  const blocked = sum(s.blocks.filter((bl) => units.some((u) => u.id === bl.unitId)), (bl) => {
    const st = bl.from > from ? bl.from : from;
    const en = bl.to < to ? bl.to : to;
    return Math.max(0, diffDays(st, en));
  });

  const sellable = Math.max(1, available - blocked);
  const occupancy = (soldNights / sellable) * 100;
  const adr = soldNights ? revenue / soldNights : 0;
  const revpar = revenue / sellable;

  return {
    from, to, days, units: units.length, available, blocked, sellable,
    soldNights, revenue, commissions,
    netRevenue: round2(revenue - commissions),
    occupancy: round2(occupancy),
    adr: round2(adr),
    revpar: round2(revpar),
    bookings: bks.length,
    avgStay: bks.length ? round2(sum(bks, (b) => b.nights) / bks.length) : 0,
    leadTime: bks.length ? Math.round(sum(bks, (b) => Math.max(0, diffDays(toISO(new Date(b.createdAt)), b.checkIn))) / bks.length) : 0,
  };
}

export function monthlySeries(monthsBack = 12, unitIds = null, monthsFwd = 0) {
  const today = toISO(new Date());
  const out = [];
  for (let i = -monthsBack + 1; i <= monthsFwd; i++) {
    const m = monthStart(addMonths(today, i));
    const end = addDays(monthEnd(m), 1);
    out.push({ month: m, ...computeKPIs(m, end, unitIds) });
  }
  return out;
}

export function channelMix(from, to, unitIds = null) {
  const s = getState();
  const bks = bookingsInRange(from, to, unitIds);
  const map = new Map();
  for (const b of bks) {
    const cur = map.get(b.channelId) || { channelId: b.channelId, revenue: 0, nights: 0, bookings: 0, commission: 0 };
    cur.revenue += revenueInRange(b, from, to);
    cur.nights += nightsInRange(b, from, to);
    cur.commission += b.commission * (nightsInRange(b, from, to) / b.nights);
    cur.bookings++;
    map.set(b.channelId, cur);
  }
  const total = sum([...map.values()], (x) => x.revenue) || 1;
  return [...map.values()].map((x) => {
    const ch = byId('channels', x.channelId) || { name: 'Diretto', color: '#2be4a7' };
    return {
      ...x, name: ch.name, color: ch.color,
      revenue: round2(x.revenue), commission: round2(x.commission),
      share: round2(x.revenue / total * 100),
      adr: x.nights ? round2(x.revenue / x.nights) : 0,
    };
  }).sort((a, b) => b.revenue - a.revenue);
}

export function unitPerformance(from, to, unitIds = null) {
  const s = getState();
  const units = s.units.filter((u) => !unitIds || unitIds.includes(u.id));
  return units.map((u) => {
    const k = computeKPIs(from, to, [u.id]);
    const revs = s.reviews.filter((r) => r.unitId === u.id);
    const rating = revs.length ? round2(sum(revs, (r) => r.rating) / revs.length) : null;
    return { unit: u, property: byId('properties', u.propertyId), ...k, rating, reviews: revs.length };
  }).sort((a, b) => b.revenue - a.revenue);
}

/** Notti libere in un'unità: usato per gap orfani e pricing. */
export function freeNights(unitId, from, to) {
  const s = getState();
  const busy = new Set();
  for (const b of s.bookings) {
    if (b.unitId !== unitId || b.status === 'cancelled') continue;
    for (let d = b.checkIn; d < b.checkOut; d = addDays(d, 1)) busy.add(d);
  }
  for (const bl of s.blocks) {
    if (bl.unitId !== unitId) continue;
    for (let d = bl.from; d < bl.to; d = addDays(d, 1)) busy.add(d);
  }
  const out = [];
  for (let d = from; d < to; d = addDays(d, 1)) if (!busy.has(d)) out.push(d);
  return out;
}

/** Gap di calendario, con evidenza delle "notti orfane" (gap < minStay). */
export function calendarGaps(from, to, unitIds = null) {
  const s = getState();
  const units = s.units.filter((u) => u.active && (!unitIds || unitIds.includes(u.id)));
  const gaps = [];
  for (const u of units) {
    const free = freeNights(u.id, from, to);
    let run = [];
    const flush = () => {
      if (!run.length) return;
      gaps.push({
        unitId: u.id, unit: u, from: run[0], to: addDays(run[run.length - 1], 1),
        nights: run.length, orphan: run.length < u.minStay,
        lostRevenue: round2(run.length * u.basePrice),
      });
      run = [];
    };
    for (const d of free) {
      if (!run.length || diffDays(run[run.length - 1], d) === 1) run.push(d);
      else { flush(); run = [d]; }
    }
    flush();
  }
  return gaps.sort((a, b) => (a.orphan === b.orphan ? a.from.localeCompare(b.from) : a.orphan ? -1 : 1));
}

/** Estratto conto proprietario per un mese. */
export function buildOwnerStatement(ownerId, monthISO) {
  const s = getState();
  const owner = byId('owners', ownerId);
  const from = monthStart(monthISO);
  const to = addDays(monthEnd(monthISO), 1);
  const props = s.properties.filter((p) => p.ownerId === ownerId);
  const unitIds = s.units.filter((u) => props.some((p) => p.id === u.propertyId)).map((u) => u.id);

  const bks = bookingsInRange(from, to, unitIds);
  const lines = bks.map((b) => {
    const share = nightsInRange(b, from, to) / b.nights;
    const gross = round2((b.accommodation + b.extrasTot) * share);
    const cleaning = round2(b.cleaningFee * share);
    const commission = round2(b.commission * share);
    const mgmt = round2((gross - commission) * owner.commissionPct / 100);
    return {
      bookingId: b.id, code: b.code, unitId: b.unitId, channelId: b.channelId,
      checkIn: b.checkIn, checkOut: b.checkOut, nights: round2(b.nights * share),
      gross, cleaning, otaCommission: commission, mgmtFee: mgmt,
      cityTax: round2(b.cityTax * share),
      net: round2(gross - commission - mgmt),
    };
  });

  const expenses = s.expenses.filter((e) => props.some((p) => p.id === e.propertyId) && e.date >= from && e.date < to);

  const grossTot = round2(sum(lines, (l) => l.gross));
  const cleaningTot = round2(sum(lines, (l) => l.cleaning));
  const otaTot = round2(sum(lines, (l) => l.otaCommission));
  const mgmtTot = round2(sum(lines, (l) => l.mgmtFee));
  const cityTaxTot = round2(sum(lines, (l) => l.cityTax));
  const expTot = round2(sum(expenses, (e) => e.amount));
  const payout = round2(grossTot - otaTot - mgmtTot - expTot);

  return {
    id: `stm_${ownerId}_${from.slice(0, 7)}`,
    ownerId, owner, month: from, monthLabel: from.slice(0, 7),
    properties: props, lines, expenses,
    totals: { gross: grossTot, cleaning: cleaningTot, otaCommission: otaTot, mgmtFee: mgmtTot, cityTax: cityTaxTot, expenses: expTot, payout },
    kpi: computeKPIs(from, to, unitIds),
    generatedAt: Date.now(),
  };
}

/** Benchmark di mercato simulato (comparables della stessa città). */
export function marketBenchmark(city) {
  const s = getState();
  const today = toISO(new Date());
  const from = addDays(today, -90), to = today;
  const unitIds = s.units.filter((u) => byId('properties', u.propertyId)?.city === city).map((u) => u.id);
  const mine = computeKPIs(from, to, unitIds);
  // Il mercato è derivato dai propri dati con uno scostamento stabile per città.
  const seed = city.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  const dev = ((seed % 17) - 8) / 100;
  return {
    city,
    mine,
    market: {
      occupancy: round2(mine.occupancy * (1 - dev)),
      adr: round2(mine.adr * (1 + dev / 2)),
      revpar: round2(mine.revpar * (1 - dev / 3)),
    },
  };
}

export function reviewStats(unitIds = null) {
  const s = getState();
  const revs = s.reviews.filter((r) => !unitIds || unitIds.includes(r.unitId));
  const avg = revs.length ? round2(sum(revs, (r) => r.rating) / revs.length) : 0;
  const cats = {};
  for (const r of revs) {
    for (const [k, v] of Object.entries(r.categories || {})) {
      cats[k] = cats[k] || { sum: 0, n: 0 };
      cats[k].sum += v; cats[k].n++;
    }
  }
  const categories = Object.entries(cats).map(([k, v]) => ({ key: k, label: k.replace(/_/g, ' '), avg: round2(v.sum / v.n) }));
  return { count: revs.length, avg, categories, pending: revs.filter((r) => r.status === 'pending').length, noResponse: revs.filter((r) => !r.response).length };
}
