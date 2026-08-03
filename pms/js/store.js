// Store centrale: stato in memoria, persistenza localStorage, pub/sub.
import { uid } from './util.js';
import { buildSeed, SEED_VERSION } from './seed.js';

const KEY = 'pms.state.v1';

const listeners = new Set();
let state = null;
let saveTimer = null;

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed.seedVersion !== SEED_VERSION) return null; // schema demo cambiato → rigenera
    return parsed;
  } catch (e) {
    console.warn('Stato corrotto, rigenero', e);
    return null;
  }
}

export function initStore() {
  state = load() || buildSeed();
  return state;
}

export function getState() {
  if (!state) initStore();
  return state;
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function notify(reason) {
  for (const fn of listeners) {
    try { fn(state, reason); } catch (e) { console.error(e); }
  }
}

export function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      console.warn('Salvataggio fallito (quota?)', e);
    }
  }, 120);
}

/** Muta lo stato e propaga a viste + persistenza. */
export function update(mutator, reason = 'update') {
  const res = mutator(state);
  save();
  notify(reason);
  return res;
}

export function resetDemo() {
  state = buildSeed();
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (e) {
    console.warn('Persistenza non disponibile, stato solo in memoria', e);
  }
  notify('reset');
}

export function exportState() {
  return JSON.stringify(state, null, 2);
}

export function importState(json) {
  const parsed = JSON.parse(json);
  state = parsed;
  save();
  notify('import');
}

// ---------- selettori base ----------
export const byId = (coll, id) => getState()[coll].find((x) => x.id === id);
export const all = (coll) => getState()[coll];

export function unitsOf(propertyId) {
  return getState().units.filter((u) => u.propertyId === propertyId);
}

export function unitLabel(unitId) {
  const u = byId('units', unitId);
  if (!u) return '—';
  const p = byId('properties', u.propertyId);
  return p ? `${p.name} · ${u.name}` : u.name;
}

export function guestName(guestId) {
  const g = byId('guests', guestId);
  return g ? g.name : 'Ospite';
}

export function channelOf(id) {
  return byId('channels', id) || { id, name: 'Diretto', color: '#5b8cff', commission: 0 };
}

export function ownerOf(propertyId) {
  const p = byId('properties', propertyId);
  return p ? byId('owners', p.ownerId) : null;
}

export function activeBookings() {
  return getState().bookings.filter((b) => b.status !== 'cancelled');
}

export function bookingsOfUnit(unitId) {
  return activeBookings().filter((b) => b.unitId === unitId);
}

// ---------- log attività ----------
export function log(type, message, meta = {}) {
  update((s) => {
    s.activity.unshift({ id: uid('act'), type, message, meta, at: Date.now() });
    if (s.activity.length > 500) s.activity.length = 500;
  }, 'log');
}

// ---------- notifiche in-app ----------
export function notifyUser(title, body, level = 'info') {
  update((s) => {
    s.notifications.unshift({ id: uid('ntf'), title, body, level, at: Date.now(), read: false });
    if (s.notifications.length > 100) s.notifications.length = 100;
  }, 'notification');
}

// ---------- permessi ----------
export function currentUser() {
  const s = getState();
  return s.users.find((u) => u.id === s.session.userId) || s.users[0];
}

export function switchUser(userId) {
  update((s) => { s.session.userId = userId; }, 'session');
}

/**
 * Controllo permessi granulare (Impostazioni → Utenti).
 * L'admin ha sempre accesso; gli altri ruoli dipendono dal set salvato sull'utente.
 */
export function can(perm) {
  const u = currentUser();
  if (!u) return false;
  if (u.role === 'admin') return true;
  return (u.permissions || []).includes(perm);
}

/** Le proprietà visibili all'utente corrente (i proprietari vedono solo le proprie). */
export function visibleProperties() {
  const u = currentUser();
  const s = getState();
  if (u.role === 'owner' && u.ownerId) return s.properties.filter((p) => p.ownerId === u.ownerId);
  if (u.propertyIds && u.propertyIds.length) return s.properties.filter((p) => u.propertyIds.includes(p.id));
  return s.properties;
}

export function visibleUnitIds() {
  const props = new Set(visibleProperties().map((p) => p.id));
  return getState().units.filter((u) => props.has(u.propertyId)).map((u) => u.id);
}
