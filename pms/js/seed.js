// Generazione dati demo deterministici (PRNG con seed fisso).
import { uid, toISO, addDays, addMonths, monthStart, diffDays, mulberry, pick, round2, overlaps, isWeekend } from './util.js';

export const SEED_VERSION = 8;

export const CHANNELS = [
  { id: 'direct', name: 'Diretto', short: 'DIR', type: 'direct', color: '#2be4a7', commission: 0, rateLimitMs: 0, capabilities: ['rates', 'availability', 'restrictions', 'content', 'photos', 'extras', 'messaging', 'reviews'] },
  { id: 'airbnb', name: 'Airbnb', short: 'ABB', type: 'api', color: '#ff5a5f', commission: 3, rateLimitMs: 1200, capabilities: ['rates', 'availability', 'restrictions', 'content', 'photos', 'extras', 'messaging', 'reviews'] },
  { id: 'booking', name: 'Booking.com', short: 'BDC', type: 'api', color: '#3b6ef2', commission: 15, rateLimitMs: 1500, capabilities: ['rates', 'availability', 'restrictions', 'content', 'photos', 'extras', 'messaging', 'reviews'] },
  { id: 'vrbo', name: 'Vrbo', short: 'VRB', type: 'api', color: '#0f6fd6', commission: 8, rateLimitMs: 1800, capabilities: ['rates', 'availability', 'restrictions', 'content', 'photos', 'messaging', 'reviews'] },
  { id: 'expedia', name: 'Expedia', short: 'EXP', type: 'api', color: '#ffc82c', commission: 15, rateLimitMs: 2200, capabilities: ['rates', 'availability', 'restrictions', 'content', 'photos'] },
  { id: 'google', name: 'Google Vacation Rentals', short: 'GVR', type: 'api', color: '#34a853', commission: 0, rateLimitMs: 2500, capabilities: ['rates', 'availability', 'content', 'photos'] },
  { id: 'marriott', name: 'Marriott Homes & Villas', short: 'MHV', type: 'api', color: '#a3123a', commission: 12, rateLimitMs: 3000, capabilities: ['rates', 'availability', 'restrictions', 'content', 'photos'] },
  { id: 'hometogo', name: 'HomeToGo (marketplace)', short: 'HTG', type: 'api', color: '#7c5cff', commission: 12, rateLimitMs: 3000, capabilities: ['rates', 'availability', 'content'] },
  { id: 'holidu', name: 'Holidu (regionale)', short: 'HOL', type: 'api', color: '#00a6a6', commission: 13, rateLimitMs: 3200, capabilities: ['rates', 'availability', 'content'] },
  { id: 'agoda', name: 'Agoda (APAC)', short: 'AGD', type: 'api', color: '#ff6b2c', commission: 16, rateLimitMs: 3200, capabilities: ['rates', 'availability', 'content'] },
  { id: 'ical-generic', name: 'iCal generico', short: 'ICS', type: 'ical', color: '#8892b0', commission: 0, rateLimitMs: 900000, capabilities: ['availability'] },
];

// Campi obbligatori per pubblicare su ciascun canale: guidano la validazione del mapping.
export const CHANNEL_REQUIRED = {
  airbnb: ['title', 'description', 'photos>=5', 'address', 'maxGuests', 'bedrooms', 'bathrooms', 'basePrice', 'cancellationPolicy', 'checkInTime', 'amenities>=3'],
  booking: ['title', 'description', 'photos>=6', 'address', 'maxGuests', 'bedrooms', 'bathrooms', 'basePrice', 'cancellationPolicy', 'vatNumber', 'licenseNumber', 'checkInTime'],
  vrbo: ['title', 'description', 'photos>=6', 'address', 'maxGuests', 'bedrooms', 'bathrooms', 'basePrice', 'cancellationPolicy', 'cleaningFee'],
  expedia: ['title', 'description', 'photos>=8', 'address', 'maxGuests', 'bedrooms', 'bathrooms', 'basePrice', 'cancellationPolicy', 'vatNumber'],
  google: ['title', 'description', 'photos>=4', 'address', 'basePrice', 'maxGuests', 'licenseNumber'],
  marriott: ['title', 'description', 'photos>=12', 'address', 'maxGuests', 'bedrooms', 'bathrooms', 'basePrice', 'cancellationPolicy', 'amenities>=8', 'licenseNumber'],
  hometogo: ['title', 'description', 'photos>=4', 'address', 'basePrice', 'maxGuests'],
  holidu: ['title', 'description', 'photos>=4', 'address', 'basePrice', 'maxGuests'],
  agoda: ['title', 'description', 'photos>=5', 'address', 'basePrice', 'maxGuests', 'vatNumber'],
  direct: ['title', 'description', 'photos>=1', 'basePrice'],
  'ical-generic': [],
};

export const CANCELLATION_POLICIES = [
  { id: 'flex', name: 'Flessibile', desc: 'Rimborso 100% fino a 24h prima del check-in.', refundDays: 1, refundPct: 100 },
  { id: 'moderate', name: 'Moderata', desc: 'Rimborso 100% fino a 5 giorni prima, poi 50%.', refundDays: 5, refundPct: 100 },
  { id: 'strict', name: 'Rigida', desc: 'Rimborso 50% fino a 14 giorni prima, poi nessun rimborso.', refundDays: 14, refundPct: 50 },
  { id: 'nonref', name: 'Non rimborsabile', desc: 'Nessun rimborso, tariffa scontata del 10%.', refundDays: 0, refundPct: 0 },
];

export const EXTRAS_CATALOG = [
  { id: 'ex_late', name: 'Late check-out (fino alle 18)', price: 45, type: 'once', upsell: true },
  { id: 'ex_early', name: 'Early check-in (dalle 11)', price: 40, type: 'once', upsell: true },
  { id: 'ex_transfer', name: 'Transfer aeroporto', price: 70, type: 'once', upsell: true },
  { id: 'ex_crib', name: 'Culla', price: 15, type: 'stay', upsell: false },
  { id: 'ex_parking', name: 'Posto auto', price: 18, type: 'night', upsell: true },
  { id: 'ex_breakfast', name: 'Cesto colazione', price: 22, type: 'once', upsell: true },
  { id: 'ex_midclean', name: 'Pulizia intermedia', price: 55, type: 'once', upsell: true },
  { id: 'ex_pet', name: 'Animale domestico', price: 30, type: 'stay', upsell: false },
];

const AMENITIES = ['Wi-Fi', 'Aria condizionata', 'Lavatrice', 'Lavastoviglie', 'Cucina attrezzata', 'TV', 'Parcheggio', 'Ascensore', 'Balcone', 'Vista mare', 'Piscina', 'Riscaldamento', 'Culla', 'Asciugacapelli', 'Smart lock'];

const PROPERTY_DEFS = [
  { name: 'Residenza Navigli', city: 'Milano', country: 'IT', owner: 0, units: [['Loft 1A', 2, 120], ['Loft 1B', 2, 115], ['Attico 3C', 4, 210]] },
  { name: 'Palazzo Trastevere', city: 'Roma', country: 'IT', owner: 0, units: [['App. Rosso', 4, 165], ['App. Verde', 3, 140]] },
  { name: 'Villa Belvedere', city: 'Como', country: 'IT', owner: 1, units: [['Villa intera', 8, 480]] },
  { name: 'Casa Marina', city: 'Amalfi', country: 'IT', owner: 1, units: [['Suite Mare', 2, 260], ['Suite Giardino', 3, 220]] },
  { name: 'Borgo San Frediano', city: 'Firenze', country: 'IT', owner: 2, units: [['Bilocale 12', 3, 135], ['Monolocale 7', 2, 95], ['Trilocale 21', 5, 190]] },
  { name: 'Alpine Lodge', city: 'Bormio', country: 'IT', owner: 2, units: [['Chalet Nord', 6, 300], ['Chalet Sud', 6, 290]] },
  { name: 'Barcelona Gòtic', city: 'Barcellona', country: 'ES', owner: 3, units: [['Àtic Rambla', 4, 175], ['Estudi Born', 2, 110]] },
];

const OWNERS = [
  { id: 'own_rossi', name: 'Marco Rossi', email: 'marco.rossi@example.com', phone: '+39 335 1122334', commissionPct: 18, iban: 'IT60X0542811101000000123456', vat: 'IT01234567890' },
  { id: 'own_bianchi', name: 'Giulia Bianchi', email: 'g.bianchi@example.com', phone: '+39 348 9988776', commissionPct: 20, iban: 'IT60X0542811101000000998877', vat: 'IT09876543210' },
  { id: 'own_conti', name: 'Famiglia Conti', email: 'conti.family@example.com', phone: '+39 320 4455667', commissionPct: 15, iban: 'IT60X0542811101000000445566', vat: 'IT05566778899' },
  { id: 'own_marti', name: 'Laura Martí', email: 'laura.marti@example.es', phone: '+34 611 223344', commissionPct: 22, iban: 'ES9121000418450200051332', vat: 'ESB12345678' },
];

const NOMI = ['Luca Ferrari', 'Anna Schmidt', 'James Miller', 'Sophie Dubois', 'Marco Neri', 'Elena Popova', 'Tom Jansen', 'Marta Sánchez', 'Chris Evans', 'Yuki Tanaka', 'Paul Meyer', 'Claire Bernard', 'Ahmed Haddad', 'Nora Larsen', 'Diego Costa', 'Ingrid Olsen', 'Sara Bianco', 'Peter Novak', 'Alice Moreau', 'Rob Wilson', 'Hanna Koch', 'Ivan Petrov', 'Chiara Galli', 'Nick Brown', 'Emma Rossi', 'Karl Weber', 'Julia Fischer', 'Sam Taylor', 'Lucia Moro', 'Ben Clark'];
const PAESI = ['IT', 'DE', 'US', 'FR', 'ES', 'NL', 'UK', 'SE', 'CH', 'AT'];

const PERM_ALL = [
  'dashboard.view', 'bookings.view', 'bookings.edit', 'calendar.view', 'calendar.edit',
  'properties.view', 'properties.edit', 'channels.view', 'channels.edit', 'inbox.view', 'inbox.send',
  'revenue.view', 'revenue.edit', 'tasks.view', 'tasks.edit', 'finance.view', 'finance.edit',
  'owners.view', 'analytics.view', 'cohost.use', 'settings.edit', 'guests.pii',
];

export const PERMISSIONS = PERM_ALL;

export const ROLE_PRESETS = {
  admin: PERM_ALL,
  manager: ['dashboard.view', 'bookings.view', 'bookings.edit', 'calendar.view', 'calendar.edit', 'properties.view', 'properties.edit', 'channels.view', 'channels.edit', 'inbox.view', 'inbox.send', 'revenue.view', 'revenue.edit', 'tasks.view', 'tasks.edit', 'analytics.view', 'cohost.use', 'guests.pii'],
  owner: ['dashboard.view', 'bookings.view', 'calendar.view', 'analytics.view', 'owners.view', 'cohost.use'],
  cleaner: ['tasks.view', 'tasks.edit', 'calendar.view'],
  accountant: ['finance.view', 'finance.edit', 'analytics.view', 'owners.view', 'bookings.view', 'cohost.use'],
};

export function buildSeed() {
  const rnd = mulberry(20260803);
  const today = toISO(new Date());
  const s = {
    seedVersion: SEED_VERSION,
    createdAt: Date.now(),
    session: { userId: 'usr_admin' },
    settings: {
      company: 'Aurora Stays',
      currency: 'EUR',
      timezone: 'Europe/Rome',
      locale: 'it-IT',
      cityTaxDefault: 3.5,
      vatRate: 10,
      autoReplies: true,
      autoTasks: true,
      antiOverbooking: true,
      dynamicPricing: true,
      pricingEngine: 'native', // native | pricelabs | wheelhouse | beyond
      aiCohost: true,
      supportPlan: '24/7 telefonico',
    },
    channels: CHANNELS.map((c) => ({ ...c, connected: c.id !== 'agoda', lastSync: Date.now() - Math.floor(rnd() * 600000), health: 'ok' })),
    cancellationPolicies: CANCELLATION_POLICIES,
    extrasCatalog: EXTRAS_CATALOG,
    owners: OWNERS.map((o) => ({ ...o })),
    users: [],
    properties: [],
    units: [],
    ratePlans: [],
    guests: [],
    bookings: [],
    blocks: [],
    conversations: [],
    templates: [],
    automations: [],
    tasks: [],
    vendors: [],
    locks: [],
    payments: [],
    invoices: [],
    contracts: [],
    expenses: [],
    reviews: [],
    promotions: [],
    ownerStatements: [],
    pricingRules: [],
    priceOverrides: {},   // `${unitId}|${date}` -> prezzo
    syncQueue: [],
    syncLog: [],
    webhooks: [],
    apiKeys: [],
    integrations: [],
    activity: [],
    notifications: [],
    site: {},
    authorityExports: [],
    cohostHistory: [],
  };

  // ---- utenti ----
  s.users = [
    { id: 'usr_admin', name: 'Domenico (Admin)', email: 'admin@aurorastays.com', role: 'admin', permissions: PERM_ALL, active: true },
    { id: 'usr_pm', name: 'Sara Property Manager', email: 'sara@aurorastays.com', role: 'manager', permissions: ROLE_PRESETS.manager, active: true },
    { id: 'usr_clean', name: 'Ana Pulizie', email: 'ana@cleanteam.com', role: 'cleaner', permissions: ROLE_PRESETS.cleaner, active: true },
    { id: 'usr_acct', name: 'Paolo Contabile', email: 'paolo@studiofisc.it', role: 'accountant', permissions: ROLE_PRESETS.accountant, active: true },
    { id: 'usr_own1', name: 'Marco Rossi (Proprietario)', email: OWNERS[0].email, role: 'owner', ownerId: 'own_rossi', permissions: ROLE_PRESETS.owner, active: true },
    { id: 'usr_own2', name: 'Giulia Bianchi (Proprietaria)', email: OWNERS[1].email, role: 'owner', ownerId: 'own_bianchi', permissions: ROLE_PRESETS.owner, active: true },
  ];

  // ---- strutture e unità ----
  PROPERTY_DEFS.forEach((pd, pi) => {
    const pid = 'prp_' + (pi + 1);
    s.properties.push({
      id: pid,
      name: pd.name,
      address: `Via Esempio ${10 + pi}, ${pd.city}`,
      city: pd.city,
      country: pd.country,
      ownerId: OWNERS[pd.owner].id,
      type: pd.units.length > 1 ? 'multi-unit' : 'intera',
      licenseNumber: pd.country === 'IT' ? `CIN-IT${String(1000 + pi)}` : `ES-${String(2000 + pi)}`,
      vatNumber: OWNERS[pd.owner].vat,
      cityTax: pd.city === 'Roma' ? 6 : pd.city === 'Milano' ? 5 : 3.5,
      checkInTime: '15:00',
      checkOutTime: '10:00',
      wifi: { ssid: `Aurora_${pd.city}`, password: 'guest' + (1000 + pi) },
      notes: '',
    });

    pd.units.forEach((ud, ui) => {
      const [name, maxGuests, basePrice] = ud;
      const uidv = `unt_${pi + 1}_${ui + 1}`;
      const bedrooms = Math.max(1, Math.ceil(maxGuests / 2));
      const photos = 4 + Math.floor(rnd() * 10);
      const amen = [];
      for (const a of AMENITIES) if (rnd() > 0.42) amen.push(a);
      s.units.push({
        id: uidv,
        propertyId: pid,
        name,
        title: `${name} · ${pd.name} — ${pd.city}`,
        description: `Appartamento luminoso a ${pd.city}, ideale per ${maxGuests} ospiti. Ristrutturato di recente, a pochi minuti dai principali punti di interesse. Check-in autonomo con smart lock.`,
        maxGuests, bedrooms, beds: bedrooms + 1, bathrooms: Math.max(1, bedrooms - 1),
        sizeSqm: 35 + bedrooms * 22,
        basePrice, cleaningFee: 40 + bedrooms * 10, extraGuestFee: 15, securityDeposit: 250,
        minStay: pd.city === 'Bormio' ? 3 : 2, maxStay: 30,
        photos,
        amenities: amen,
        cancellationPolicy: pick(rnd, ['flex', 'moderate', 'strict']),
        extras: EXTRAS_CATALOG.filter(() => rnd() > 0.45).map((e) => e.id),
        active: true,
        listings: {},
      });
    });
  });

  // ---- mapping annunci ↔ canali (con qualche errore reale da risolvere) ----
  for (const u of s.units) {
    for (const ch of s.channels) {
      if (ch.id === 'agoda') continue;
      const r = rnd();
      let status = 'live';
      if (ch.id === 'marriott') status = r > 0.55 ? 'live' : r > 0.3 ? 'draft' : 'error';
      else if (r > 0.93) status = 'error';
      else if (r > 0.86) status = 'draft';
      u.listings[ch.id] = {
        status,
        externalId: status === 'live' ? `${ch.short}-${u.id.replace(/\D/g, '')}${Math.floor(rnd() * 900 + 100)}` : null,
        lastSync: status === 'live' ? Date.now() - Math.floor(rnd() * 3600000) : null,
        rateMultiplier: ch.id === 'booking' ? 1.12 : ch.id === 'expedia' ? 1.1 : 1,
        pushContent: true, pushRates: true, pushAvailability: true, pushRestrictions: ch.capabilities.includes('restrictions'),
        errors: [],
      };
    }
  }

  // ---- rate plans ----
  for (const u of s.units) {
    s.ratePlans.push({ id: uid('rp'), unitId: u.id, name: 'Standard', policy: u.cancellationPolicy, adjustPct: 0, active: true });
    s.ratePlans.push({ id: uid('rp'), unitId: u.id, name: 'Non rimborsabile -10%', policy: 'nonref', adjustPct: -10, active: true });
    if (rnd() > 0.6) s.ratePlans.push({ id: uid('rp'), unitId: u.id, name: 'Long stay -15% (7+ notti)', policy: u.cancellationPolicy, adjustPct: -15, minNights: 7, active: true });
  }

  // ---- ospiti ----
  NOMI.forEach((n, i) => {
    s.guests.push({
      id: 'gst_' + (i + 1),
      name: n,
      email: n.toLowerCase().replace(/\s+/g, '.') + '@example.com',
      phone: '+39 3' + String(10000000 + Math.floor(rnd() * 89999999)),
      country: pick(rnd, PAESI),
      language: pick(rnd, ['it', 'en', 'de', 'fr', 'es']),
      docType: pick(rnd, ['Carta identità', 'Passaporto', 'Patente']),
      docNumber: 'DOC' + Math.floor(rnd() * 9000000 + 1000000),
      birthDate: `19${60 + Math.floor(rnd() * 40)}-0${1 + Math.floor(rnd() * 9)}-1${Math.floor(rnd() * 9)}`,
      vip: rnd() > 0.9,
      notes: '',
      marketingOptIn: rnd() > 0.4,
    });
  });

  // ---- prenotazioni: 8 mesi indietro, 4 avanti ----
  const start = addDays(monthStart(today), -240);
  const horizon = 240 + 120;
  // Mix di canali realistico: Airbnb e Booking dominano, il diretto vale circa il 15%.
  const CHANNEL_WEIGHTS = { airbnb: 30, booking: 26, direct: 15, vrbo: 8, expedia: 6, google: 5, marriott: 3, hometogo: 3, holidu: 3, 'ical-generic': 1 };
  const weighted = [];
  for (const c of s.channels.filter((c) => c.connected)) {
    for (let i = 0; i < (CHANNEL_WEIGHTS[c.id] || 1); i++) weighted.push(c);
  }
  let codeSeq = 1000;

  for (const u of s.units) {
    let cursor = addDays(start, Math.floor(rnd() * 6));
    while (diffDays(cursor, addDays(start, horizon)) > 2) {
      const gapBefore = Math.floor(rnd() * 6);
      const checkIn = addDays(cursor, gapBefore);
      const nights = Math.max(u.minStay, 1 + Math.floor(rnd() * 7));
      const checkOut = addDays(checkIn, nights);
      if (diffDays(checkOut, addDays(start, horizon)) < 0) break;

      const eligible = weighted.filter((c) => u.listings[c.id]?.status === 'live' || c.id === 'direct');
      const ch = pick(rnd, eligible.length ? eligible : [s.channels[0]]);
      const guests = 1 + Math.floor(rnd() * u.maxGuests);
      const seasonal = seasonFactor(checkIn) * (isWeekend(checkIn) ? 1.12 : 1);
      const nightly = round2(u.basePrice * seasonal * (0.9 + rnd() * 0.3) * (u.listings[ch.id]?.rateMultiplier || 1));
      const accommodation = round2(nightly * nights);
      const extras = [];
      for (const eid of u.extras) if (rnd() > 0.82) {
        const cat = EXTRAS_CATALOG.find((e) => e.id === eid);
        extras.push({ id: cat.id, name: cat.name, price: cat.type === 'night' ? cat.price * nights : cat.price, qty: 1 });
      }
      const extrasTot = extras.reduce((a, b) => a + b.price, 0);
      const cityTax = round2((s.properties.find((p) => p.id === u.propertyId).cityTax) * guests * Math.min(nights, 5));
      const total = round2(accommodation + u.cleaningFee + extrasTot + cityTax);
      const commissionPct = ch.commission;
      const commission = round2((accommodation + extrasTot) * commissionPct / 100);

      const isPast = checkOut < today;
      const isCurrent = checkIn <= today && checkOut > today;
      let status = isPast ? 'checked_out' : isCurrent ? 'in_stay' : 'confirmed';
      if (!isPast && rnd() > 0.94) status = 'cancelled';
      if (isPast && rnd() > 0.96) status = 'cancelled';

      const g = pick(rnd, s.guests);
      const b = {
        id: uid('bkg'),
        code: 'AS' + (++codeSeq),
        unitId: u.id,
        propertyId: u.propertyId,
        channelId: ch.id,
        externalRef: ch.id === 'direct' ? null : `${ch.short}${Math.floor(rnd() * 900000 + 100000)}`,
        guestId: g.id,
        guests,
        adults: Math.max(1, guests - (rnd() > 0.7 ? 1 : 0)),
        children: guests > 2 && rnd() > 0.7 ? 1 : 0,
        checkIn, checkOut, nights,
        status,
        nightly, accommodation,
        cleaningFee: u.cleaningFee,
        extras, extrasTot, cityTax,
        total,
        commissionPct, commission,
        payoutOwner: 0,
        paymentStatus: isPast || isCurrent ? 'paid' : rnd() > 0.35 ? 'paid' : rnd() > 0.5 ? 'partial' : 'pending',
        depositStatus: isPast ? 'released' : isCurrent ? 'held' : 'scheduled',
        createdAt: Date.now() - (diffDays(checkIn, today) + 20 + Math.floor(rnd() * 60)) * 86400000,
        source: ch.id === 'direct' ? pick(rnd, ['Sito web', 'Widget', 'Telefono', 'Ripetuto']) : ch.name,
        notes: '',
        internalNotes: [],
        checkedIn: isPast || isCurrent,
        contractSigned: ch.id === 'direct' ? rnd() > 0.4 : rnd() > 0.75,
        idCollected: isPast || isCurrent ? rnd() > 0.15 : false,
        cancellationPolicy: u.cancellationPolicy,
      };
      b.payoutOwner = round2(b.accommodation + b.extrasTot - b.commission);
      s.bookings.push(b);
      cursor = addDays(checkOut, 0);
    }
  }

  // ---- blocchi manutenzione ----
  for (const u of s.units) {
    if (rnd() > 0.6) {
      const from = addDays(today, Math.floor(rnd() * 90) - 20);
      const nights = 1 + Math.floor(rnd() * 4);
      const clash = s.bookings.some((b) => b.unitId === u.id && b.status !== 'cancelled' && overlaps(from, addDays(from, nights), b.checkIn, b.checkOut));
      if (!clash) s.blocks.push({ id: uid('blk'), unitId: u.id, from, to: addDays(from, nights), reason: pick(rnd, ['Manutenzione', 'Uso proprietario', 'Ristrutturazione bagno', 'Blocco iCal esterno']) });
    }
  }

  // ---- template messaggi ----
  s.templates = [
    { id: 'tpl_conf', name: 'Conferma prenotazione', channelPref: 'auto', subject: 'Prenotazione confermata — {{struttura}}', body: 'Ciao {{ospite}}, la tua prenotazione a {{struttura}} dal {{checkin}} al {{checkout}} è confermata. Codice: {{codice}}. A presto!', translations: ['it', 'en', 'de', 'fr', 'es'], whatsapp: true },
    { id: 'tpl_pre', name: 'Pre check-in (3 giorni prima)', channelPref: 'whatsapp', subject: 'Il tuo check-in tra 3 giorni', body: 'Ciao {{ospite}}! Tra 3 giorni ti aspettiamo a {{struttura}}. Check-in dalle {{orario_checkin}}. Il codice della serratura arriverà il giorno stesso. Serve un transfer dall\'aeroporto?', translations: ['it', 'en', 'de'], whatsapp: true },
    { id: 'tpl_code', name: 'Codice smart lock (giorno del check-in)', channelPref: 'whatsapp', subject: 'Il tuo codice di accesso', body: 'Ciao {{ospite}}, il codice per la serratura è {{codice_serratura}}, attivo dalle {{orario_checkin}} di oggi. Indirizzo: {{indirizzo}}. Wi-Fi: {{wifi}}.', translations: ['it', 'en', 'de', 'fr'], whatsapp: true },
    { id: 'tpl_mid', name: 'Check di metà soggiorno', channelPref: 'auto', subject: 'Tutto bene?', body: 'Ciao {{ospite}}, va tutto bene con l\'appartamento? Se ti serve qualcosa scrivimi qui.', translations: ['it', 'en'], whatsapp: false },
    { id: 'tpl_out', name: 'Istruzioni check-out', channelPref: 'auto', subject: 'Check-out domani', body: 'Ciao {{ospite}}, domani il check-out è entro le {{orario_checkout}}. Lascia le chiavi sul tavolo e chiudi la porta. Grazie!', translations: ['it', 'en', 'de'], whatsapp: true },
    { id: 'tpl_review', name: 'Richiesta recensione', channelPref: 'auto', subject: 'Com\'è andata?', body: 'Ciao {{ospite}}, grazie per aver soggiornato a {{struttura}}! Se ti è piaciuto, lasciare una recensione ci aiuta moltissimo: {{link_recensione}}', translations: ['it', 'en', 'de', 'fr', 'es'], whatsapp: true },
    { id: 'tpl_upsell', name: 'Upsell late check-out', channelPref: 'auto', subject: 'Vuoi restare qualche ora in più?', body: 'Ciao {{ospite}}, per il tuo soggiorno posso offrirti il late check-out fino alle 18 a {{prezzo_late}}. Ti interessa?', translations: ['it', 'en'], whatsapp: true },
  ];

  s.automations = [
    { id: uid('atm'), name: 'Conferma immediata', trigger: 'booking_confirmed', offsetDays: 0, templateId: 'tpl_conf', active: true, sent: 0 },
    { id: uid('atm'), name: 'Pre check-in', trigger: 'before_checkin', offsetDays: 3, templateId: 'tpl_pre', active: true, sent: 0 },
    { id: uid('atm'), name: 'Codice serratura', trigger: 'before_checkin', offsetDays: 0, templateId: 'tpl_code', active: true, sent: 0 },
    { id: uid('atm'), name: 'Metà soggiorno', trigger: 'during_stay', offsetDays: 1, templateId: 'tpl_mid', active: true, sent: 0 },
    { id: uid('atm'), name: 'Istruzioni check-out', trigger: 'before_checkout', offsetDays: 1, templateId: 'tpl_out', active: true, sent: 0 },
    { id: uid('atm'), name: 'Richiesta recensione', trigger: 'after_checkout', offsetDays: 1, templateId: 'tpl_review', active: true, sent: 0 },
    { id: uid('atm'), name: 'Upsell late check-out', trigger: 'before_checkin', offsetDays: 2, templateId: 'tpl_upsell', active: true, sent: 0 },
  ];

  // ---- conversazioni ----
  const domande = [
    'Buongiorno, a che ora posso fare il check-in?',
    'Hi! Is there parking nearby?',
    'Ciao, l\'appartamento ha l\'aria condizionata?',
    'Hallo, gibt es einen Aufzug im Gebäude?',
    'Possiamo lasciare i bagagli dopo il check-out?',
    'Il wifi è veloce? Devo lavorare da remoto.',
    'Hello, can we have an early check-in at 11?',
    'Serve la carta d\'identità di tutti gli ospiti?',
    'Bonjour, acceptez-vous les animaux ?',
    'Come arrivo dall\'aeroporto?',
  ];
  const recentBookings = s.bookings.filter((b) => b.status !== 'cancelled' && diffDays(b.checkIn, today) > -25 && diffDays(today, b.checkIn) < 40);
  for (const b of recentBookings.slice(0, 26)) {
    const g = s.guests.find((x) => x.id === b.guestId);
    const chn = b.channelId === 'direct' ? pick(rnd, ['email', 'whatsapp', 'sms']) : b.channelId;
    const msgs = [];
    const t0 = Date.now() - Math.floor(rnd() * 6 * 86400000);
    msgs.push({ id: uid('msg'), from: 'guest', text: pick(rnd, domande), at: t0, auto: false });
    if (rnd() > 0.35) msgs.push({ id: uid('msg'), from: 'host', text: 'Ciao! Certo, il check-in è dalle 15:00 e ti mando il codice della serratura il giorno stesso. Se ti serve prima posso proporti l\'early check-in.', at: t0 + 900000, auto: rnd() > 0.5, templateId: 'tpl_pre' });
    if (rnd() > 0.7) msgs.push({ id: uid('msg'), from: 'guest', text: 'Perfetto, grazie mille!', at: t0 + 1800000, auto: false });
    const unread = msgs[msgs.length - 1].from === 'guest';
    s.conversations.push({
      id: uid('cnv'), guestId: g.id, bookingId: b.id, unitId: b.unitId, channel: chn,
      messages: msgs, status: 'open', assignee: rnd() > 0.6 ? 'usr_pm' : null,
      unread, snoozeUntil: null, internalNotes: rnd() > 0.8 ? [{ at: t0, by: 'usr_pm', text: 'Ospite ripetuto, trattare bene.' }] : [],
      lastAt: msgs[msgs.length - 1].at, language: g.language, tags: [],
    });
  }

  // ---- fornitori e task ----
  s.vendors = [
    { id: 'vnd_clean', name: 'CleanTeam Milano', type: 'Pulizie', phone: '+39 02 1122334', email: 'ops@cleanteam.com', cities: ['Milano', 'Como'] },
    { id: 'vnd_clean2', name: 'Brillo Roma', type: 'Pulizie', phone: '+39 06 5566778', email: 'info@brillo.it', cities: ['Roma', 'Firenze'] },
    { id: 'vnd_maint', name: 'Idraulica Veloce', type: 'Manutenzione', phone: '+39 333 9988112', email: 'assistenza@idraulicaveloce.it', cities: ['Milano', 'Roma', 'Firenze'] },
    { id: 'vnd_laundry', name: 'Lavanderia Nord', type: 'Lavanderia', phone: '+39 031 445566', email: 'ordini@lavanderianord.it', cities: ['Como', 'Bormio'] },
  ];

  // ---- serrature smart ----
  const brands = ['Nuki', 'August', 'Yale', 'TTLock', 'Igloohome', 'Salto'];
  for (const u of s.units) {
    if (rnd() > 0.2) {
      s.locks.push({
        id: uid('lck'), unitId: u.id, brand: pick(rnd, brands),
        battery: 40 + Math.floor(rnd() * 60), online: rnd() > 0.08,
        state: 'locked', currentCode: String(Math.floor(rnd() * 900000 + 100000)),
        codeValidFrom: today, codeValidTo: addDays(today, 3), lastEvent: Date.now() - Math.floor(rnd() * 86400000),
      });
    }
  }

  // ---- spese ----
  const catSpese = [['Pulizie', 60, 140], ['Manutenzione', 80, 600], ['Utenze', 90, 320], ['Riparazioni', 50, 900], ['Biancheria', 40, 180], ['Commissioni gestione', 0, 0]];
  for (let m = -8; m <= 0; m++) {
    const base = monthStart(addMonths(today, m));
    for (const p of s.properties) {
      const n = 2 + Math.floor(rnd() * 4);
      for (let i = 0; i < n; i++) {
        const c = pick(rnd, catSpese.filter((x) => x[2] > 0));
        s.expenses.push({
          id: uid('exp'), propertyId: p.id, unitId: null, category: c[0],
          amount: round2(c[1] + rnd() * (c[2] - c[1])),
          date: addDays(base, Math.floor(rnd() * 27)),
          vendorId: pick(rnd, s.vendors).id,
          note: `${c[0]} — ${p.name}`, billable: rnd() > 0.2, paid: rnd() > 0.15,
        });
      }
    }
  }

  // ---- recensioni ----
  const testiPos = [
    'Appartamento pulitissimo e posizione perfetta. Host super disponibile!',
    'Great flat, exactly as described. Smooth self check-in.',
    'Sehr schöne Wohnung, sehr sauber. Gerne wieder!',
    'Ottima esperienza, comunicazione impeccabile.',
    'Espectacular, volveremos seguro.',
  ];
  const testiNeg = [
    'Bello ma il rumore dalla strada di notte è forte.',
    'Wifi a tratti lento, per il resto tutto bene.',
    'La pulizia poteva essere migliore in bagno.',
  ];
  for (const b of s.bookings.filter((x) => x.status === 'checked_out')) {
    if (rnd() > 0.45) continue;
    const good = rnd() > 0.22;
    const rating = good ? 4 + Math.round(rnd()) : 2 + Math.round(rnd());
    s.reviews.push({
      id: uid('rev'), bookingId: b.id, unitId: b.unitId, channelId: b.channelId, guestId: b.guestId,
      rating, text: good ? pick(rnd, testiPos) : pick(rnd, testiNeg),
      categories: { pulizia: rating, comunicazione: Math.min(5, rating + 1), posizione: Math.min(5, rating + 1), rapporto_qualita_prezzo: rating, accuratezza: rating, check_in: Math.min(5, rating + 1) },
      date: addDays(b.checkOut, 1 + Math.floor(rnd() * 5)),
      response: rating >= 4 && rnd() > 0.5 ? 'Grazie mille, ti aspettiamo di nuovo!' : null,
      status: rnd() > 0.25 ? 'published' : 'pending',
      hostReviewSent: rnd() > 0.5,
    });
  }

  // ---- promozioni / coupon ----
  s.promotions = [
    { id: uid('prm'), name: 'Early bird -12%', code: 'EARLY12', type: 'percent', value: 12, from: today, to: addDays(today, 120), unitIds: [], minNights: 3, uses: 14, maxUses: 200, active: true },
    { id: uid('prm'), name: 'Last minute -18%', code: 'LAST18', type: 'percent', value: 18, from: today, to: addDays(today, 30), unitIds: [], minNights: 1, uses: 31, maxUses: 100, active: true },
    { id: uid('prm'), name: 'Ospite di ritorno 30€', code: 'WELCOME30', type: 'fixed', value: 30, from: addDays(today, -60), to: addDays(today, 300), unitIds: [], minNights: 2, uses: 9, maxUses: 500, active: true },
  ];

  // ---- regole pricing ----
  s.pricingRules = [
    { id: uid('prc'), name: 'Alta stagione estiva', type: 'season', from: '06-15', to: '09-10', adjustPct: 35, active: true },
    { id: uid('prc'), name: 'Bassa stagione invernale', type: 'season', from: '11-05', to: '12-15', adjustPct: -22, active: true },
    { id: uid('prc'), name: 'Weekend', type: 'dow', days: [5, 6], adjustPct: 14, active: true },
    { id: uid('prc'), name: 'Last minute (<7 giorni, occupazione bassa)', type: 'lastminute', windowDays: 7, adjustPct: -15, active: true },
    { id: uid('prc'), name: 'Alta domanda (occupazione > 80%)', type: 'demand', threshold: 80, adjustPct: 18, active: true },
    { id: uid('prc'), name: 'Notti orfane (gap 1-2 notti)', type: 'orphan', maxGap: 2, adjustPct: -25, active: true },
    { id: uid('prc'), name: 'Evento: Salone del Mobile (Milano)', type: 'event', city: 'Milano', from: addDays(today, 40), to: addDays(today, 46), adjustPct: 85, active: true },
    { id: uid('prc'), name: 'Evento: Capodanno', type: 'event', city: '*', from: `${new Date().getFullYear()}-12-28`, to: `${new Date().getFullYear() + 1}-01-02`, adjustPct: 60, active: true },
  ];

  // ---- sito diretto ----
  s.site = {
    enabled: true,
    domain: 'aurorastays.com',
    theme: 'aurora',
    primaryColor: '#5b8cff',
    logoText: 'Aurora Stays',
    tagline: 'Case selezionate in Italia e Spagna',
    languages: ['it', 'en', 'de', 'es'],
    seo: { title: 'Aurora Stays — Case vacanza selezionate', description: 'Prenota direttamente e risparmia le commissioni delle OTA.', indexable: true },
    sections: ['hero', 'ricerca', 'annunci', 'recensioni', 'faq', 'contatti'],
    googleVacationRentals: true,
    checkout: { provider: 'Stripe (PCI-DSS L1)', deposit: true, instantBook: true, coupons: true, upsell: true },
    analytics: { ga4: 'G-XXXXXXX', metaPixel: '', gads: '' },
    campaigns: [
      { id: uid('cmp'), name: 'Google Ads — Brand', source: 'google', cost: 420, clicks: 1830, bookings: 22, revenue: 9840 },
      { id: uid('cmp'), name: 'Meta — Retargeting', source: 'meta', cost: 260, clicks: 940, bookings: 9, revenue: 3720 },
      { id: uid('cmp'), name: 'Newsletter ospiti', source: 'email', cost: 40, clicks: 610, bookings: 14, revenue: 6180 },
      { id: uid('cmp'), name: 'Google Vacation Rentals', source: 'gvr', cost: 0, clicks: 2210, bookings: 18, revenue: 8460 },
    ],
  };

  // ---- integrazioni / api ----
  s.integrations = [
    { id: 'int_pricelabs', name: 'PriceLabs', category: 'Revenue', connected: false, desc: 'Motore di dynamic pricing esterno.' },
    { id: 'int_wheelhouse', name: 'Wheelhouse', category: 'Revenue', connected: false, desc: 'Pricing basato su comparables di mercato.' },
    { id: 'int_beyond', name: 'Beyond', category: 'Revenue', connected: false, desc: 'Revenue management per short-term rental.' },
    { id: 'int_stripe', name: 'Stripe', category: 'Pagamenti', connected: true, desc: 'Incassi, cauzioni in hold, payout. PCI-DSS L1.' },
    { id: 'int_quickbooks', name: 'QuickBooks', category: 'Contabilità', connected: false, desc: 'Export scritture contabili e owner statement.' },
    { id: 'int_xero', name: 'Xero', category: 'Contabilità', connected: false, desc: 'Sincronizzazione fatture e spese.' },
    { id: 'int_turno', name: 'Turno', category: 'Operations', connected: true, desc: 'Marketplace addetti pulizie.' },
    { id: 'int_breezeway', name: 'Breezeway', category: 'Operations', connected: false, desc: 'Ispezioni e manutenzione programmata.' },
    { id: 'int_operto', name: 'Operto', category: 'Smart home', connected: true, desc: 'Serrature, termostati, rumore.' },
    { id: 'int_nuki', name: 'Nuki', category: 'Smart lock', connected: true, desc: 'Serrature smart.' },
    { id: 'int_zapier', name: 'Zapier', category: 'Automazioni', connected: true, desc: '6000+ app via trigger/action.' },
    { id: 'int_alloggiati', name: 'Alloggiati Web (IT)', category: 'Adempimenti', connected: true, desc: 'Invio schedine alloggiati alla Polizia di Stato.' },
    { id: 'int_istat', name: 'ISTAT / Turismo regionale', category: 'Adempimenti', connected: true, desc: 'Report presenze regionali.' },
    { id: 'int_citytax', name: 'Tassa di soggiorno', category: 'Adempimenti', connected: true, desc: 'Calcolo e dichiarazione imposta di soggiorno.' },
    { id: 'int_insurance', name: 'Superhog / Assicurazione', category: 'Assicurazioni', connected: false, desc: 'Screening ospiti e copertura danni.' },
  ];

  s.apiKeys = [
    { id: uid('key'), name: 'Integrazione contabilità', key: 'pk_live_' + Math.random().toString(36).slice(2, 18), scopes: ['bookings:read', 'finance:read'], createdAt: Date.now() - 86400000 * 30, lastUsed: Date.now() - 3600000 },
  ];
  s.webhooks = [
    { id: uid('whk'), url: 'https://hooks.example.com/pms/bookings', events: ['booking.created', 'booking.updated', 'booking.cancelled'], active: true, lastStatus: 200, deliveries: 148 },
    { id: uid('whk'), url: 'https://hooks.zapier.com/hooks/catch/123456/abcdef', events: ['task.created', 'message.received'], active: true, lastStatus: 200, deliveries: 62 },
  ];

  // ---- pagamenti / fatture / contratti derivati dalle prenotazioni recenti ----
  for (const b of s.bookings) {
    if (b.status === 'cancelled') continue;
    if (diffDays(b.checkIn, today) > 120) continue;
    if (b.paymentStatus === 'paid') {
      s.payments.push({ id: uid('pay'), bookingId: b.id, type: 'charge', amount: b.total, at: b.createdAt + 3600000, method: b.channelId === 'direct' ? 'Carta (Stripe)' : `Payout ${CHANNELS.find((c) => c.id === b.channelId)?.name}`, status: 'succeeded' });
      if (b.depositStatus !== 'scheduled') {
        s.payments.push({ id: uid('pay'), bookingId: b.id, type: 'deposit_hold', amount: 250, at: b.createdAt + 7200000, method: 'Carta (hold)', status: b.depositStatus === 'released' ? 'released' : 'held' });
      }
      s.invoices.push({
        id: uid('inv'), number: 'F-' + b.code, bookingId: b.id, guestId: b.guestId, date: b.checkOut,
        lines: [
          { desc: `Soggiorno ${b.nights} notti`, qty: b.nights, unit: b.nightly, total: b.accommodation },
          { desc: 'Pulizia finale', qty: 1, unit: b.cleaningFee, total: b.cleaningFee },
          ...b.extras.map((e) => ({ desc: e.name, qty: 1, unit: e.price, total: e.price })),
          { desc: 'Tassa di soggiorno', qty: 1, unit: b.cityTax, total: b.cityTax },
        ],
        total: b.total, vatRate: 10, status: 'issued',
      });
    }
    if (b.contractSigned) {
      s.contracts.push({ id: uid('ctr'), bookingId: b.id, guestId: b.guestId, template: 'Locazione turistica breve', sentAt: b.createdAt + 1800000, signedAt: b.createdAt + 5400000, status: 'signed', ip: '81.' + Math.floor(rnd() * 250) + '.12.4' });
    }
  }

  return s;
}

/** Stagionalità semplificata su base mese (usata dal seed e dal motore di pricing). */
export function seasonFactor(iso) {
  const m = Number(String(iso).slice(5, 7));
  const table = { 1: 0.78, 2: 0.82, 3: 0.9, 4: 1.05, 5: 1.12, 6: 1.25, 7: 1.4, 8: 1.45, 9: 1.18, 10: 1.0, 11: 0.75, 12: 0.95 };
  return table[m] || 1;
}
