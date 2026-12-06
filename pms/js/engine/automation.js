// Automazioni: messaggi a trigger, task automatici dalle prenotazioni, richieste recensione,
// addebiti programmati, suggerimenti di risposta AI.
import { getState, byId, update, log, notifyUser, currentUser } from '../store.js';
import { uid, addDays, toISO, diffDays, round2, fmtDate, fmtMoney } from '../util.js';

// ---------- rendering template ----------
export function renderTemplate(tpl, booking) {
  const s = getState();
  const u = byId('units', booking.unitId);
  const p = byId('properties', booking.propertyId || u.propertyId);
  const g = byId('guests', booking.guestId);
  const lock = s.locks.find((l) => l.unitId === booking.unitId);
  const vars = {
    ospite: (g?.name || '').split(' ')[0],
    ospite_completo: g?.name || '',
    struttura: `${p.name} · ${u.name}`,
    citta: p.city,
    indirizzo: p.address,
    checkin: fmtDate(booking.checkIn),
    checkout: fmtDate(booking.checkOut),
    notti: booking.nights,
    codice: booking.code,
    totale: fmtMoney(booking.total),
    orario_checkin: p.checkInTime,
    orario_checkout: p.checkOutTime,
    codice_serratura: lock?.currentCode || 'verrà inviato a breve',
    wifi: `${p.wifi.ssid} / ${p.wifi.password}`,
    link_recensione: `https://${s.site.domain}/recensione/${booking.code}`,
    prezzo_late: fmtMoney(45),
  };
  return String(tpl).replace(/\{\{(\w+)\}\}/g, (_, k) => (vars[k] != null ? vars[k] : `{{${k}}}`));
}

function conversationFor(booking) {
  const s = getState();
  let cnv = s.conversations.find((c) => c.bookingId === booking.id);
  if (!cnv) {
    cnv = {
      id: uid('cnv'), guestId: booking.guestId, bookingId: booking.id, unitId: booking.unitId,
      channel: booking.channelId === 'direct' ? 'email' : booking.channelId,
      messages: [], status: 'open', assignee: null, unread: false, snoozeUntil: null,
      internalNotes: [], lastAt: Date.now(), language: byId('guests', booking.guestId)?.language || 'it', tags: [],
    };
    s.conversations.unshift(cnv);
  }
  return cnv;
}

export function sendMessage(conversationId, text, { auto = false, templateId = null, channel = null } = {}) {
  update((s) => {
    const c = s.conversations.find((x) => x.id === conversationId);
    if (!c) return;
    c.messages.push({ id: uid('msg'), from: 'host', text, at: Date.now(), auto, templateId, channel: channel || c.channel, by: currentUser().id });
    c.lastAt = Date.now();
    c.unread = false;
  }, 'message');
}

/**
 * Esegue le automazioni dovute. Idempotente: ogni (booking, automation) parte una volta sola.
 * Ritorna il numero di messaggi inviati.
 */
export function runAutomations({ dryRun = false } = {}) {
  const s = getState();
  if (!s.settings.autoReplies) return { sent: 0, planned: [] };
  const today = toISO(new Date());
  const planned = [];

  for (const a of s.automations.filter((x) => x.active)) {
    const tpl = s.templates.find((t) => t.id === a.templateId);
    if (!tpl) continue;
    for (const b of s.bookings) {
      if (b.status === 'cancelled') continue;
      const sentKey = `${a.id}`;
      b.autoSent = b.autoSent || [];
      if (b.autoSent.includes(sentKey)) continue;

      let due = null;
      if (a.trigger === 'booking_confirmed') due = toISO(new Date(b.createdAt));
      else if (a.trigger === 'before_checkin') due = addDays(b.checkIn, -a.offsetDays);
      else if (a.trigger === 'during_stay') due = addDays(b.checkIn, a.offsetDays);
      else if (a.trigger === 'before_checkout') due = addDays(b.checkOut, -a.offsetDays);
      else if (a.trigger === 'after_checkout') due = addDays(b.checkOut, a.offsetDays);
      if (!due || due > today) continue;
      // niente invii retroattivi oltre 3 giorni: evita di svuotare tutto lo storico all'apertura
      if (diffDays(due, today) > 3) { b.autoSent.push(sentKey); continue; }

      planned.push({ automation: a, booking: b, template: tpl, due });
    }
  }

  if (dryRun) return { sent: 0, planned };

  let sent = 0;
  update((st) => {
    for (const p of planned) {
      const cnv = conversationFor(p.booking);
      const text = renderTemplate(p.template.body, p.booking);
      cnv.messages.push({
        id: uid('msg'), from: 'host', text, at: Date.now(), auto: true,
        templateId: p.template.id, channel: p.template.channelPref === 'auto' ? cnv.channel : p.template.channelPref,
      });
      cnv.lastAt = Date.now();
      p.booking.autoSent = p.booking.autoSent || [];
      p.booking.autoSent.push(p.automation.id);
      p.automation.sent = (p.automation.sent || 0) + 1;
      sent++;
    }
  }, 'automations');

  if (sent) log('automation', `${sent} messaggi automatici inviati`);
  return { sent, planned };
}

/** Riprogramma o blocca un messaggio automatico su una prenotazione. */
export function skipAutomation(bookingId, automationId) {
  update((s) => {
    const b = s.bookings.find((x) => x.id === bookingId);
    if (!b) return;
    b.autoSent = b.autoSent || [];
    if (!b.autoSent.includes(automationId)) b.autoSent.push(automationId);
  }, 'automation-skip');
}

// ---------- task automatici ----------
const TASK_RULES = [
  { key: 'cleaning', title: 'Pulizia dopo check-out', type: 'Pulizie', anchor: 'checkOut', offset: 0, minutes: 120, vendorType: 'Pulizie' },
  { key: 'checkin_prep', title: 'Preparazione arrivo (kit + codice serratura)', type: 'Check-in', anchor: 'checkIn', offset: -1, minutes: 30, vendorType: null },
  { key: 'linen', title: 'Consegna biancheria', type: 'Lavanderia', anchor: 'checkIn', offset: -1, minutes: 20, vendorType: 'Lavanderia' },
];

/** Crea/aggiorna i task derivati dalle prenotazioni. Se la prenotazione cambia, i task si spostano. */
export function syncTasks() {
  const s = getState();
  if (!s.settings.autoTasks) return { created: 0, moved: 0, removed: 0 };
  const today = toISO(new Date());
  let created = 0, moved = 0, removed = 0;

  update((st) => {
    const validKeys = new Set();
    for (const b of st.bookings) {
      if (b.status === 'cancelled') continue;
      if (b.checkOut < addDays(today, -7) || b.checkIn > addDays(today, 60)) continue;
      for (const r of TASK_RULES) {
        const due = addDays(b[r.anchor], r.offset);
        const key = `${b.id}|${r.key}`;
        validKeys.add(key);
        const existing = st.tasks.find((t) => t.autoKey === key);
        if (!existing) {
          const prop = st.properties.find((p) => p.id === b.propertyId);
          const vendor = r.vendorType ? st.vendors.find((v) => v.type === r.vendorType && v.cities.includes(prop.city)) : null;
          st.tasks.push({
            id: uid('tsk'), autoKey: key, title: r.title, type: r.type,
            unitId: b.unitId, propertyId: b.propertyId, bookingId: b.id,
            due, dueTime: r.anchor === 'checkOut' ? prop.checkOutTime : '12:00',
            minutes: r.minutes, status: due < today ? 'done' : 'todo',
            assigneeId: r.type === 'Pulizie' ? 'usr_clean' : null,
            vendorId: vendor?.id || null, auto: true, notes: '', cost: r.type === 'Pulizie' ? 45 : 0,
          });
          created++;
        } else if (existing.due !== due && existing.status !== 'done') {
          existing.due = due;
          existing.movedAt = Date.now();
          moved++;
        }
      }
    }
    // task automatici orfani (prenotazione cancellata o spostata fuori finestra)
    const before = st.tasks.length;
    st.tasks = st.tasks.filter((t) => {
      if (!t.auto) return true;
      if (validKeys.has(t.autoKey)) return true;
      const b = st.bookings.find((x) => x.id === t.bookingId);
      return !(b && b.status === 'cancelled') && t.status === 'done';
    });
    removed = before - st.tasks.length;
  }, 'tasks-sync');

  if (created || moved || removed) log('task', `Task automatici: ${created} creati, ${moved} riprogrammati, ${removed} rimossi`);
  return { created, moved, removed };
}

// ---------- recensioni ----------
export function requestReviews() {
  const s = getState();
  const today = toISO(new Date());
  let n = 0;
  update((st) => {
    for (const b of st.bookings) {
      if (n >= 6) break; // niente raffiche: al massimo una manciata per esecuzione
      if (b.status !== 'checked_out') continue;
      if (b.reviewRequested) continue;
      if (diffDays(b.checkOut, today) < 1 || diffDays(b.checkOut, today) > 4) continue;
      b.reviewRequested = true;
      const cnv = conversationFor(b);
      const tpl = st.templates.find((t) => t.id === 'tpl_review');
      cnv.messages.push({ id: uid('msg'), from: 'host', text: renderTemplate(tpl.body, b), at: Date.now(), auto: true, templateId: tpl.id, channel: cnv.channel });
      cnv.lastAt = Date.now();
      n++;
    }
  }, 'reviews-request');
  if (n) log('review', `${n} richieste di recensione inviate`);
  return n;
}

export function publishReview(reviewId, response) {
  update((s) => {
    const r = s.reviews.find((x) => x.id === reviewId);
    if (!r) return;
    if (response != null) r.response = response;
    r.status = 'published';
    r.publishedAt = Date.now();
  }, 'review');
}

// ---------- pagamenti programmati ----------
export function runPaymentSchedule() {
  const s = getState();
  const today = toISO(new Date());
  let charged = 0, held = 0, released = 0;
  update((st) => {
    for (const b of st.bookings) {
      if (b.status === 'cancelled') continue;
      // saldo 7 giorni prima del check-in
      if (b.paymentStatus !== 'paid' && diffDays(today, b.checkIn) <= 7 && b.checkIn >= today) {
        b.paymentStatus = 'paid';
        st.payments.push({ id: uid('pay'), bookingId: b.id, type: 'charge', amount: b.total, at: Date.now(), method: 'Carta (Stripe)', status: 'succeeded' });
        charged++;
      }
      // cauzione in hold il giorno del check-in
      if (b.depositStatus === 'scheduled' && b.checkIn <= today && b.checkOut > today) {
        b.depositStatus = 'held';
        st.payments.push({ id: uid('pay'), bookingId: b.id, type: 'deposit_hold', amount: 250, at: Date.now(), method: 'Carta (hold)', status: 'held' });
        held++;
      }
      // rilascio cauzione dopo il check-out
      if (b.depositStatus === 'held' && b.checkOut <= today) {
        b.depositStatus = 'released';
        st.payments.push({ id: uid('pay'), bookingId: b.id, type: 'deposit_release', amount: 250, at: Date.now(), method: 'Carta (hold)', status: 'released' });
        released++;
      }
    }
  }, 'payments');
  if (charged || held || released) log('payment', `Pagamenti: ${charged} addebiti, ${held} cauzioni in hold, ${released} rilasciate`);
  return { charged, held, released };
}

// ---------- AI Replies ----------
const INTENTS = [
  { re: /(check.?in|arriv|orario.*arrivo|what time)/i, key: 'checkin' },
  { re: /(check.?out|partenza|lasciare.*bagagli|luggage)/i, key: 'checkout' },
  { re: /(parcheg|parking|auto|garage)/i, key: 'parking' },
  { re: /(wifi|wi-fi|internet|connession)/i, key: 'wifi' },
  { re: /(aria condizion|air con|clima|riscaldamento|heating)/i, key: 'climate' },
  { re: /(cane|gatto|animal|pet|hund)/i, key: 'pet' },
  { re: /(aeroport|airport|transfer|stazione|come arriv|how.*get)/i, key: 'transfer' },
  { re: /(document|carta.*identità|passaport|id card)/i, key: 'docs' },
  { re: /(aufzug|ascensore|elevator|lift)/i, key: 'lift' },
  { re: /(cancell|rimbors|refund|annull)/i, key: 'cancel' },
];

function replyFor(key, ctx) {
  const { unit, prop, booking, lock, guest } = ctx;
  const map = {
    checkin: `Ciao ${guest.name.split(' ')[0]}! Il check-in è dalle ${prop.checkInTime}. È autonomo con smart lock: il giorno dell'arrivo ti mando il codice${lock ? '' : ' e le istruzioni'}. Se ti serve entrare prima, posso proporti l'early check-in dalle 11:00 a 40 €.`,
    checkout: `Il check-out è entro le ${prop.checkOutTime}. Se ti serve più tempo posso offrirti il late check-out fino alle 18:00 a 45 €. Il deposito bagagli in zona è disponibile, ti mando il link se vuoi.`,
    parking: `${unit.amenities.includes('Parcheggio') ? 'Sì, la struttura ha un posto auto riservato' : 'Non c\'è un posto auto privato, ma ci sono parcheggi a pagamento a circa 200 m'}. Posso aggiungere il posto auto alla prenotazione a 18 €/notte.`,
    wifi: `Sì, c'è Wi-Fi in fibra incluso (rete ${prop.wifi.ssid}). Va benissimo anche per lavorare in videocall: la password te la mando insieme al codice di accesso.`,
    climate: `${unit.amenities.includes('Aria condizionata') ? 'Sì, l\'appartamento ha aria condizionata in tutte le stanze' : 'L\'appartamento ha ventilatori e riscaldamento; l\'aria condizionata non è presente'}. Trovi le istruzioni nella guida digitale.`,
    pet: `Gli animali sono i benvenuti con un supplemento di 30 € a soggiorno. Ti aggiungo l'extra alla prenotazione?`,
    transfer: `Dall'aeroporto puoi arrivare in taxi (circa 30 minuti) oppure posso organizzare il transfer privato a 70 €. Ti interessa? L'indirizzo è ${prop.address}.`,
    docs: `Sì, per legge dobbiamo registrare i documenti di tutti gli ospiti. Puoi caricarli in un minuto dal portale ospite, così il check-in resta autonomo.`,
    lift: `${unit.amenities.includes('Ascensore') ? 'Sì, il palazzo ha l\'ascensore' : 'Il palazzo non ha ascensore, l\'appartamento è al piano rialzato'}. Se hai bagagli pesanti, avvisami e organizzo una mano all'arrivo.`,
    cancel: `La tua tariffa ha la politica "${booking ? booking.cancellationPolicy : unit.cancellationPolicy}". Dimmi le date che vorresti e verifico subito le alternative senza costi.`,
  };
  return map[key];
}

/** Suggerimenti di risposta generati sul contesto della prenotazione. */
export function aiReplySuggestions(conversationId) {
  const s = getState();
  const c = s.conversations.find((x) => x.id === conversationId);
  if (!c) return [];
  const guest = byId('guests', c.guestId) || { name: 'Ospite' };
  const booking = s.bookings.find((b) => b.id === c.bookingId);
  const unit = byId('units', c.unitId || booking?.unitId);
  const prop = unit ? byId('properties', unit.propertyId) : null;
  const lock = s.locks.find((l) => l.unitId === unit?.id);
  const lastGuest = [...c.messages].reverse().find((m) => m.from === 'guest');
  const ctx = { guest, booking, unit, prop, lock };
  const out = [];

  if (lastGuest && unit && prop) {
    for (const i of INTENTS) {
      if (i.re.test(lastGuest.text)) {
        const r = replyFor(i.key, ctx);
        if (r) out.push({ label: 'Risposta contestuale', text: r, confidence: 0.92 });
        break;
      }
    }
  }

  if (booking && prop) {
    const days = diffDays(toISO(new Date()), booking.checkIn);
    if (days >= 0 && days <= 3) {
      out.push({ label: 'Info pre-arrivo', text: renderTemplate(s.templates.find((t) => t.id === 'tpl_pre').body, booking), confidence: 0.8 });
    }
    if (booking.status === 'checked_out') {
      out.push({ label: 'Richiesta recensione', text: renderTemplate(s.templates.find((t) => t.id === 'tpl_review').body, booking), confidence: 0.78 });
    }
    if (days > 3) {
      out.push({ label: 'Upsell', text: renderTemplate(s.templates.find((t) => t.id === 'tpl_upsell').body, booking), confidence: 0.66 });
    }
  }

  out.push({ label: 'Risposta generica', text: `Ciao ${guest.name.split(' ')[0]}, grazie del messaggio! Ci penso io e ti aggiorno entro poco. Se hai bisogno di qualcosa nel frattempo scrivimi pure qui.`, confidence: 0.5 });
  return out.slice(0, 4);
}

/** Routing intelligente: assegna la conversazione al ruolo giusto. */
export function smartRoute(conversationId) {
  const s = getState();
  const c = s.conversations.find((x) => x.id === conversationId);
  if (!c) return null;
  const last = [...c.messages].reverse().find((m) => m.from === 'guest');
  const txt = last?.text || '';
  let role = 'manager', reason = 'Richiesta generica';
  if (/(rotto|non funziona|perdita|guasto|broken|leak|caldaia)/i.test(txt)) { role = 'manager'; reason = 'Guasto → manutenzione'; }
  else if (/(pulizia|sporco|dirty|asciugamani|towels)/i.test(txt)) { role = 'cleaner'; reason = 'Pulizie'; }
  else if (/(fattura|invoice|pagamento|rimborso|refund|ricevuta)/i.test(txt)) { role = 'accountant'; reason = 'Amministrazione'; }
  const user = s.users.find((u) => u.role === role && u.active);
  if (user) update((st) => { st.conversations.find((x) => x.id === conversationId).assignee = user.id; }, 'route');
  return { user, reason };
}

/** Esegue tutti i job periodici (all'avvio e su richiesta). */
export function runAllJobs() {
  const res = {
    automations: runAutomations(),
    tasks: syncTasks(),
    reviews: requestReviews(),
    payments: runPaymentSchedule(),
  };
  return res;
}
