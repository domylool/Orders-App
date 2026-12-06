// Channel manager: validazione mapping, coda di sincronizzazione con rate limit per OTA,
// blocco anti-overbooking e ingestione prenotazioni in arrivo.
//
// Gli adapter qui sotto simulano il transport verso ogni OTA. Per passare alle API reali
// basta sostituire `transport()` con le chiamate HTTP firmate del singolo canale:
// la coda, il rate limit, il retry e il logging restano identici.
import { getState, byId, update, log, notifyUser } from '../store.js';
import { uid, addDays, toISO, overlaps, round2, pick, mulberry } from '../util.js';
import { CHANNEL_REQUIRED } from '../seed.js';

const rnd = mulberry(4242);
let pumpTimer = null;
const lastPush = {}; // channelId -> timestamp ultima chiamata (rate limit)

// ---------- validazione mapping ----------
export function validateListing(unitId, channelId) {
  const u = byId('units', unitId);
  const p = byId('properties', u.propertyId);
  const req = CHANNEL_REQUIRED[channelId] || [];
  const errors = [];

  const has = {
    title: !!u.title && u.title.length >= 12,
    description: !!u.description && u.description.length >= 80,
    address: !!p.address,
    maxGuests: u.maxGuests > 0,
    bedrooms: u.bedrooms > 0,
    bathrooms: u.bathrooms > 0,
    basePrice: u.basePrice > 0,
    cleaningFee: u.cleaningFee >= 0,
    cancellationPolicy: !!u.cancellationPolicy,
    checkInTime: !!p.checkInTime,
    vatNumber: !!p.vatNumber,
    licenseNumber: !!p.licenseNumber,
  };

  for (const r of req) {
    const m = r.match(/^(\w+)>=(\d+)$/);
    if (m) {
      const [, key, minS] = m;
      const min = Number(minS);
      const val = key === 'photos' ? u.photos : (u[key] || []).length;
      if (val < min) errors.push({ field: key, message: `${label(key)}: ne servono almeno ${min} (attuali ${val}).`, fix: key });
    } else if (!has[r]) {
      errors.push({ field: r, message: `${label(r)} mancante o troppo corto.`, fix: r });
    }
  }
  return errors;
}

function label(k) {
  const m = {
    title: 'Titolo', description: 'Descrizione', photos: 'Foto', address: 'Indirizzo',
    maxGuests: 'Ospiti max', bedrooms: 'Camere', bathrooms: 'Bagni', basePrice: 'Prezzo base',
    cancellationPolicy: 'Politica di cancellazione', checkInTime: 'Orario check-in',
    vatNumber: 'Partita IVA', licenseNumber: 'Codice identificativo (CIN/licenza)',
    amenities: 'Servizi', cleaningFee: 'Costo pulizie',
  };
  return m[k] || k;
}

export function validateAll() {
  const s = getState();
  const out = [];
  for (const u of s.units) {
    for (const [cid, l] of Object.entries(u.listings)) {
      if (!byId('channels', cid)?.connected) continue;
      const errs = validateListing(u.id, cid);
      l.errors = errs;
      if (l.status === 'live' && errs.length) l.status = 'error';
      if (l.status === 'error' && !errs.length) l.status = 'live';
      if (errs.length) out.push({ unitId: u.id, channelId: cid, errors: errs });
    }
  }
  return out;
}

// ---------- coda di sincronizzazione ----------
export function enqueue(kind, unitId, channelIds = null, payload = {}) {
  const s = getState();
  const u = byId('units', unitId);
  const targets = (channelIds || Object.keys(u.listings)).filter((cid) => {
    const ch = byId('channels', cid);
    const l = u.listings[cid];
    if (!ch || !ch.connected || !l) return false;
    if (l.status === 'draft') return false;
    if (kind === 'rates' && !ch.capabilities.includes('rates')) return false;
    if (kind === 'restrictions' && !ch.capabilities.includes('restrictions')) return false;
    if (kind === 'content' && !ch.capabilities.includes('content')) return false;
    return true;
  });

  update((st) => {
    for (const cid of targets) {
      st.syncQueue.push({
        id: uid('syn'), kind, unitId, channelId: cid, payload,
        status: 'queued', attempts: 0, queuedAt: Date.now(), sentAt: null, error: null,
      });
    }
  }, 'sync-enqueue');
  pump();
  return targets.length;
}

export function enqueueAll(kind, unitIds, channelIds = null) {
  let n = 0;
  for (const uidv of unitIds) n += enqueue(kind, uidv, channelIds);
  return n;
}

/** Un giro di coda: rispetta il rate limit per canale, ritenta gli errori temporanei. */
export function pump() {
  clearTimeout(pumpTimer);
  const s = getState();
  const now = Date.now();
  const pending = s.syncQueue.filter((j) => j.status === 'queued' || j.status === 'retry');
  if (!pending.length) return;

  let changed = false;
  const byChannel = new Map();
  for (const j of pending) {
    if (!byChannel.has(j.channelId)) byChannel.set(j.channelId, []);
    byChannel.get(j.channelId).push(j);
  }

  for (const [cid, jobs] of byChannel) {
    const ch = byId('channels', cid);
    const wait = ch.type === 'ical' ? 900000 : ch.rateLimitMs; // iCal: pull lento, solo calendario
    if (now - (lastPush[cid] || 0) < wait) continue;
    const job = jobs[0];
    lastPush[cid] = now;
    changed = true;
    processJob(job, ch);
  }

  if (changed) update(() => {}, 'sync-progress');
  pumpTimer = setTimeout(pump, 700);
}

function transport(job, ch) {
  // Simulazione del transport OTA: latenza + errori sporadici tipici (429 / 5xx / campo rifiutato).
  const r = rnd();
  if (r > 0.965) return { ok: false, retryable: true, code: 429, message: 'Rate limit del canale superato' };
  if (r > 0.95) return { ok: false, retryable: true, code: 503, message: 'Canale temporaneamente non disponibile' };
  if (r > 0.94 && job.kind === 'content') return { ok: false, retryable: false, code: 422, message: 'Contenuto rifiutato: descrizione con contatti non ammessi' };
  return { ok: true, code: 200 };
}

function processJob(job, ch) {
  const res = transport(job, ch);
  const s = getState();
  job.attempts++;
  job.sentAt = Date.now();

  if (res.ok) {
    job.status = 'done';
    job.error = null;
    const u = byId('units', job.unitId);
    if (u?.listings[ch.id]) u.listings[ch.id].lastSync = Date.now();
    ch.lastSync = Date.now();
    ch.health = 'ok';
  } else if (res.retryable && job.attempts < 4) {
    job.status = 'retry';
    job.error = `${res.code} ${res.message} — nuovo tentativo`;
    ch.health = 'degraded';
  } else {
    job.status = 'failed';
    job.error = `${res.code} ${res.message}`;
    ch.health = res.retryable ? 'degraded' : 'error';
    notifyUser('Sincronizzazione fallita', `${ch.name} · ${byId('units', job.unitId)?.name}: ${job.error}`, 'danger');
  }

  s.syncLog.unshift({
    id: uid('slg'), at: Date.now(), channelId: ch.id, unitId: job.unitId,
    kind: job.kind, status: job.status, code: res.code, message: res.message || 'OK', attempts: job.attempts,
  });
  if (s.syncLog.length > 400) s.syncLog.length = 400;
  if (s.syncQueue.length > 300) s.syncQueue = s.syncQueue.filter((j) => j.status !== 'done').concat(s.syncQueue.filter((j) => j.status === 'done').slice(0, 100));
}

export function queueStats() {
  const s = getState();
  const q = s.syncQueue;
  return {
    queued: q.filter((j) => j.status === 'queued').length,
    retry: q.filter((j) => j.status === 'retry').length,
    failed: q.filter((j) => j.status === 'failed').length,
    done: q.filter((j) => j.status === 'done').length,
  };
}

export function retryFailed() {
  let n = 0;
  update((s) => {
    for (const j of s.syncQueue) if (j.status === 'failed') { j.status = 'queued'; j.attempts = 0; j.error = null; n++; }
  }, 'sync-retry');
  pump();
  return n;
}

// ---------- anti-overbooking ----------
/** Verifica se un soggiorno è prenotabile; ritorna il conflitto se esiste. */
export function checkAvailability(unitId, checkIn, checkOut, ignoreBookingId = null) {
  const s = getState();
  for (const b of s.bookings) {
    if (b.unitId !== unitId || b.status === 'cancelled' || b.id === ignoreBookingId) continue;
    if (overlaps(checkIn, checkOut, b.checkIn, b.checkOut)) {
      return { ok: false, type: 'booking', conflict: b, message: `Sovrapposizione con ${b.code} (${b.checkIn} → ${b.checkOut})` };
    }
  }
  for (const bl of s.blocks) {
    if (bl.unitId !== unitId) continue;
    if (overlaps(checkIn, checkOut, bl.from, bl.to)) {
      return { ok: false, type: 'block', conflict: bl, message: `Periodo bloccato: ${bl.reason} (${bl.from} → ${bl.to})` };
    }
  }
  const u = byId('units', unitId);
  const nights = Math.round((new Date(checkOut) - new Date(checkIn)) / 86400000);
  if (nights < u.minStay) return { ok: false, type: 'minstay', message: `Soggiorno minimo ${u.minStay} notti (richieste ${nights}).` };
  return { ok: true };
}

/** Dopo ogni modifica di calendario si propaga il blocco a tutti i canali. */
export function blockAcrossChannels(unitId, reason = 'availability') {
  if (!getState().settings.antiOverbooking) return 0;
  return enqueue('availability', unitId, null, { reason });
}

// ---------- ingestione prenotazioni dai canali ----------
const NOTE_IN = ['Arriviamo in tarda serata', 'Viaggio di lavoro', 'Anniversario', '', '', 'Serve culla'];

export function ingestBooking(channelId = null) {
  const s = getState();
  const chans = s.channels.filter((c) => c.connected && c.id !== 'ical-generic');
  const ch = channelId ? byId('channels', channelId) : pick(rnd, chans);
  const liveUnits = s.units.filter((u) => u.listings[ch.id]?.status === 'live');
  if (!liveUnits.length) return { ok: false, message: `Nessun annuncio live su ${ch.name}` };

  for (let attempt = 0; attempt < 25; attempt++) {
    const u = pick(rnd, liveUnits);
    const checkIn = addDays(toISO(new Date()), 2 + Math.floor(rnd() * 90));
    const nights = Math.max(u.minStay, 1 + Math.floor(rnd() * 6));
    const checkOut = addDays(checkIn, nights);
    const avail = checkAvailability(u.id, checkIn, checkOut);
    if (!avail.ok) continue;

    const g = pick(rnd, s.guests);
    const guests = 1 + Math.floor(rnd() * u.maxGuests);
    const nightly = round2(u.basePrice * (0.95 + rnd() * 0.4));
    const accommodation = round2(nightly * nights);
    const prop = byId('properties', u.propertyId);
    const cityTax = round2(prop.cityTax * guests * Math.min(nights, 5));
    const total = round2(accommodation + u.cleaningFee + cityTax);
    const commission = round2(accommodation * ch.commission / 100);

    const b = {
      id: uid('bkg'), code: 'AS' + Math.floor(rnd() * 9000 + 1000),
      unitId: u.id, propertyId: u.propertyId, channelId: ch.id,
      externalRef: ch.id === 'direct' ? null : `${ch.short}${Math.floor(rnd() * 900000 + 100000)}`,
      guestId: g.id, guests, adults: guests, children: 0,
      checkIn, checkOut, nights, status: 'confirmed',
      nightly, accommodation, cleaningFee: u.cleaningFee,
      extras: [], extrasTot: 0, cityTax, total,
      commissionPct: ch.commission, commission,
      payoutOwner: round2(accommodation - commission),
      paymentStatus: ch.id === 'direct' ? 'paid' : 'pending',
      depositStatus: 'scheduled',
      createdAt: Date.now(), source: ch.name, notes: pick(rnd, NOTE_IN),
      internalNotes: [], checkedIn: false, contractSigned: false, idCollected: false,
      cancellationPolicy: u.cancellationPolicy,
    };

    update((st) => { st.bookings.push(b); }, 'booking-in');
    blockAcrossChannels(u.id, 'nuova prenotazione');
    log('booking', `Nuova prenotazione ${b.code} da ${ch.name} — ${u.name}`, { bookingId: b.id });
    notifyUser('Nuova prenotazione', `${ch.name} · ${g.name} · ${b.checkIn} → ${b.checkOut}`, 'ok');
    return { ok: true, booking: b };
  }
  return { ok: false, message: 'Nessuna disponibilità libera trovata (anti-overbooking ha respinto i tentativi).' };
}

/** Doppia prenotazione simultanea: mostra il blocco anti-overbooking in azione. */
export function simulateRace() {
  const s = getState();
  const today = toISO(new Date());
  const u = pick(rnd, s.units.filter((x) => x.active));
  const checkIn = addDays(today, 10 + Math.floor(rnd() * 20));
  const checkOut = addDays(checkIn, Math.max(u.minStay, 3));
  const a = checkAvailability(u.id, checkIn, checkOut);
  if (!a.ok) return { blocked: true, unit: u, checkIn, checkOut, reason: a.message };

  const first = ingestBookingAt(u, checkIn, checkOut, 'airbnb');
  const second = checkAvailability(u.id, checkIn, checkOut);
  return {
    blocked: !second.ok, unit: u, checkIn, checkOut,
    first, reason: second.ok ? 'Nessun conflitto' : second.message,
  };
}

function ingestBookingAt(u, checkIn, checkOut, channelId) {
  const s = getState();
  const ch = byId('channels', channelId);
  const g = pick(rnd, s.guests);
  const nights = Math.round((new Date(checkOut) - new Date(checkIn)) / 86400000);
  const accommodation = round2(u.basePrice * nights);
  const b = {
    id: uid('bkg'), code: 'AS' + Math.floor(rnd() * 9000 + 1000), unitId: u.id, propertyId: u.propertyId,
    channelId: ch.id, externalRef: `${ch.short}${Math.floor(rnd() * 900000)}`, guestId: g.id,
    guests: 2, adults: 2, children: 0, checkIn, checkOut, nights, status: 'confirmed',
    nightly: u.basePrice, accommodation, cleaningFee: u.cleaningFee, extras: [], extrasTot: 0,
    cityTax: 0, total: round2(accommodation + u.cleaningFee), commissionPct: ch.commission,
    commission: round2(accommodation * ch.commission / 100), payoutOwner: 0,
    paymentStatus: 'pending', depositStatus: 'scheduled', createdAt: Date.now(),
    source: ch.name, notes: '', internalNotes: [], checkedIn: false, contractSigned: false,
    idCollected: false, cancellationPolicy: u.cancellationPolicy,
  };
  update((st) => { st.bookings.push(b); }, 'booking-in');
  blockAcrossChannels(u.id, 'race test');
  return b;
}

/** Pull iCal: importa blocchi da un feed esterno (solo calendario, nessuna tariffa). */
export function pullICal(unitId, url) {
  const s = getState();
  const today = toISO(new Date());
  const added = [];
  for (let i = 0; i < 2; i++) {
    const from = addDays(today, 5 + Math.floor(rnd() * 120));
    const to = addDays(from, 1 + Math.floor(rnd() * 4));
    if (checkAvailability(unitId, from, to).ok) {
      const blk = { id: uid('blk'), unitId, from, to, reason: 'Import iCal esterno', source: url || 'ical' };
      update((st) => { st.blocks.push(blk); }, 'ical');
      added.push(blk);
    }
  }
  log('sync', `Import iCal: ${added.length} blocchi importati su ${byId('units', unitId)?.name}`);
  return added;
}

export function exportICal(unitId) {
  const s = getState();
  const u = byId('units', unitId);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PMS//IT', 'CALSCALE:GREGORIAN'];
  const stamp = (d) => d.replace(/-/g, '');
  for (const b of s.bookings.filter((x) => x.unitId === unitId && x.status !== 'cancelled')) {
    lines.push('BEGIN:VEVENT', `UID:${b.id}@pms`, `DTSTART;VALUE=DATE:${stamp(b.checkIn)}`,
      `DTEND;VALUE=DATE:${stamp(b.checkOut)}`, `SUMMARY:${b.code} — ${byId('channels', b.channelId)?.name || 'Diretto'}`, 'END:VEVENT');
  }
  for (const bl of s.blocks.filter((x) => x.unitId === unitId)) {
    lines.push('BEGIN:VEVENT', `UID:${bl.id}@pms`, `DTSTART;VALUE=DATE:${stamp(bl.from)}`,
      `DTEND;VALUE=DATE:${stamp(bl.to)}`, `SUMMARY:Bloccato — ${bl.reason}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function startAutoPump() {
  pump();
}
