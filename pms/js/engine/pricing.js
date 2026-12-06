// Revenue management: prezzo consigliato per unità/data, applicazione regole, impatto stimato.
import { getState, byId } from '../store.js';
import { addDays, diffDays, toISO, round2, clamp, parseISO } from '../util.js';
import { seasonFactor } from '../seed.js';
import { freeNights } from './metrics.js';

const MOTORI = {
  native: { label: 'Nativo', aggressiveness: 1 },
  pricelabs: { label: 'PriceLabs', aggressiveness: 1.15 },
  wheelhouse: { label: 'Wheelhouse', aggressiveness: 0.9 },
  beyond: { label: 'Beyond', aggressiveness: 1.05 },
};

/** Occupazione già venduta nella finestra di 30 giorni attorno alla data (pace). */
function pace(unitId, date) {
  const from = addDays(date, -7), to = addDays(date, 23);
  const free = freeNights(unitId, from, to).length;
  return round2((1 - free / 30) * 100);
}

function inMonthDayRange(date, from, to) {
  // from/to in formato MM-DD, gestisce range a cavallo d'anno
  const md = date.slice(5);
  return from <= to ? md >= from && md <= to : md >= from || md <= to;
}

/**
 * Prezzo consigliato con breakdown delle regole applicate.
 * Le regole attive sono quelle in state.pricingRules (Revenue → Regole).
 */
export function suggestPrice(unitId, date) {
  const s = getState();
  const u = byId('units', unitId);
  if (!u) return null;
  const prop = byId('properties', u.propertyId);
  const engine = MOTORI[s.settings.pricingEngine] || MOTORI.native;

  const factors = [];
  let price = u.basePrice;

  const sf = seasonFactor(date);
  if (Math.abs(sf - 1) > 0.01) factors.push({ name: 'Stagionalità', pct: round2((sf - 1) * 100) });
  price *= sf;

  const dowN = parseISO(date).getDay();
  const occ = pace(unitId, date);
  const lead = diffDays(toISO(new Date()), date);

  for (const r of s.pricingRules.filter((x) => x.active)) {
    let apply = false;
    if (r.type === 'season') apply = inMonthDayRange(date, r.from, r.to);
    else if (r.type === 'dow') apply = r.days.includes(dowN);
    else if (r.type === 'lastminute') apply = lead >= 0 && lead <= r.windowDays && occ < 65;
    else if (r.type === 'demand') apply = occ > r.threshold;
    else if (r.type === 'event') apply = (r.city === '*' || r.city === prop.city) && date >= r.from && date <= r.to;
    else if (r.type === 'orphan') apply = isOrphanNight(unitId, date, r.maxGap);
    if (!apply) continue;
    const pct = r.adjustPct * engine.aggressiveness;
    factors.push({ name: r.name, pct: round2(pct) });
    price *= 1 + pct / 100;
  }

  // Il prezzo resta dentro una banda ragionevole rispetto alla base.
  const min = u.basePrice * 0.55, max = u.basePrice * 3.2;
  const final = round2(clamp(price, min, max));
  const override = s.priceOverrides[`${unitId}|${date}`];

  return {
    unitId, date, base: u.basePrice,
    suggested: final,
    price: override != null ? override : final,
    override: override != null ? override : null,
    factors, occupancyPace: occ, leadTime: lead, engine: engine.label,
    delta: round2(((final / u.basePrice) - 1) * 100),
  };
}

export function isOrphanNight(unitId, date, maxGap = 2) {
  const s = getState();
  const u = byId('units', unitId);
  const win = freeNights(unitId, addDays(date, -6), addDays(date, 7));
  if (!win.includes(date)) return false;
  // trova la corsa contigua che contiene `date`
  let start = date, end = date;
  while (win.includes(addDays(start, -1))) start = addDays(start, -1);
  while (win.includes(addDays(end, 1))) end = addDays(end, 1);
  const len = diffDays(start, end) + 1;
  return len <= Math.max(maxGap, (u?.minStay || 1) - 1);
}

export function setOverride(unitId, date, price) {
  const s = getState();
  const key = `${unitId}|${date}`;
  if (price == null) delete s.priceOverrides[key];
  else s.priceOverrides[key] = round2(price);
}

/** Applica i prezzi consigliati su un intervallo e restituisce il numero di date aggiornate. */
export function applySuggestions(unitIds, from, days) {
  const s = getState();
  let n = 0;
  for (const uid of unitIds) {
    for (let i = 0; i < days; i++) {
      const d = addDays(from, i);
      const sug = suggestPrice(uid, d);
      if (!sug) continue;
      if (s.priceOverrides[`${uid}|${d}`] !== sug.suggested) {
        s.priceOverrides[`${uid}|${d}`] = sug.suggested;
        n++;
      }
    }
  }
  return n;
}

/** Stima l'impatto del dynamic pricing sui prossimi `days` giorni. */
export function pricingImpact(unitIds, from, days = 90) {
  let baseSum = 0, dynSum = 0, nights = 0;
  for (const uid of unitIds) {
    const u = byId('units', uid);
    const free = new Set(freeNights(uid, from, addDays(from, days)));
    for (let i = 0; i < days; i++) {
      const d = addDays(from, i);
      if (!free.has(d)) continue;
      const sug = suggestPrice(uid, d);
      baseSum += u.basePrice;
      dynSum += sug.price;
      nights++;
    }
  }
  const uplift = baseSum ? round2((dynSum / baseSum - 1) * 100) : 0;
  return { nights, baseRevenue: round2(baseSum), dynamicRevenue: round2(dynSum), uplift };
}

export const PRICING_ENGINES = MOTORI;
