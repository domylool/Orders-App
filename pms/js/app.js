// Shell dell'applicazione: navigazione, permessi, job di avvio, routing.
import { initStore, getState, subscribe, currentUser, switchUser, can, byId, update, notifyUser } from './store.js';
import { route, startRouter, navigate, parseHash } from './router.js';
import { runAllJobs } from './engine/automation.js';
import { validateAll, startAutoPump, ingestBooking } from './engine/sync.js';
import { toast, modal, avatar, badge, closeModal, closeDrawer } from './ui.js';
import { esc, timeAgo, fmtDate, toISO } from './util.js';

import * as Dashboard from './views/dashboard.js';
import * as Calendar from './views/calendar.js';
import * as Bookings from './views/bookings.js';
import * as Inbox from './views/inbox.js';
import * as Channels from './views/channels.js';
import * as Properties from './views/properties.js';
import * as Revenue from './views/revenue.js';
import * as Operations from './views/operations.js';
import * as Finance from './views/finance.js';
import * as Owners from './views/owners.js';
import * as Analytics from './views/analytics.js';
import * as Reviews from './views/reviews.js';
import * as Direct from './views/direct.js';
import * as Guests from './views/guests.js';
import * as CoHost from './views/cohost.js';
import * as Settings from './views/settings.js';
import * as GuestPortal from './views/guestportal.js';

const NAV = [
  { group: 'Operatività', items: [
    { path: '/', label: 'Dashboard', icon: '📊', perm: 'dashboard.view', view: Dashboard },
    { path: '/calendar', label: 'Multi-calendario', icon: '📅', perm: 'calendar.view', view: Calendar },
    { path: '/bookings', label: 'Prenotazioni', icon: '🧾', perm: 'bookings.view', view: Bookings },
    { path: '/inbox', label: 'Inbox unificata', icon: '💬', perm: 'inbox.view', view: Inbox, badge: (s) => s.conversations.filter((c) => c.unread && c.status === 'open').length },
    { path: '/operations', label: 'Operations', icon: '🧹', perm: 'tasks.view', view: Operations, badge: (s) => s.tasks.filter((t) => t.status !== 'done' && t.due <= toISO(new Date())).length },
  ] },
  { group: 'Distribuzione', items: [
    { path: '/channels', label: 'Channel manager', icon: '🔗', perm: 'channels.view', view: Channels },
    { path: '/properties', label: 'Strutture e unità', icon: '🏠', perm: 'properties.view', view: Properties },
    { path: '/revenue', label: 'Revenue', icon: '💶', perm: 'revenue.view', view: Revenue },
    { path: '/direct', label: 'Dirette e marketing', icon: '🌐', perm: 'revenue.view', view: Direct },
  ] },
  { group: 'Relazione', items: [
    { path: '/guests', label: 'Ospiti', icon: '👥', perm: 'bookings.view', view: Guests },
    { path: '/reviews', label: 'Recensioni', icon: '⭐', perm: 'analytics.view', view: Reviews },
    { path: '/guest', label: 'Portale ospite', icon: '🔑', perm: null, view: GuestPortal },
  ] },
  { group: 'Amministrazione', items: [
    { path: '/finance', label: 'Amministrazione', icon: '🧮', perm: 'finance.view', view: Finance },
    { path: '/owners', label: 'Proprietari', icon: '🏛️', perm: 'owners.view', view: Owners },
    { path: '/analytics', label: 'Analytics', icon: '📈', perm: 'analytics.view', view: Analytics },
  ] },
  { group: 'Sistema', items: [
    { path: '/cohost', label: 'AI CoHost', icon: '🤖', perm: 'cohost.use', view: CoHost, tag: 'novità' },
    { path: '/settings', label: 'Impostazioni', icon: '⚙️', perm: null, view: Settings },
  ] },
];

const ALL_ITEMS = NAV.flatMap((g) => g.items);

function boot() {
  initStore();
  validateAll();
  runAllJobs();
  startAutoPump();

  document.getElementById('app').innerHTML = shell();
  const mount = document.getElementById('view');

  for (const item of ALL_ITEMS) {
    route(item.path, (m, params) => {
      if (item.perm && !can(item.perm)) return denied(m, item);
      document.title = `${item.label} · PMS`;
      item.view.render(m, params);
      highlight(item.path);
    });
  }
  route('/guest', (m, params) => { GuestPortal.render(m, params); highlight('/guest'); });

  // cambiando sezione si chiude qualunque overlay rimasto aperto
  window.addEventListener('hashchange', () => { closeModal(); closeDrawer(); });

  const rerun = startRouter(mount);
  wireShell(rerun);

  // ridisegna la chrome (badge, notifiche) quando lo stato cambia
  subscribe(() => { renderChrome(); });

  // arrivi simulati dalle OTA: mostrano il flusso in tempo quasi reale
  setInterval(() => {
    if (!document.hidden && Math.random() > 0.75) {
      const r = ingestBooking();
      if (r.ok) renderChrome();
    }
  }, 45000);
}

function shell() {
  return `
  <div class="shell">
    <aside class="sidebar" id="sidebar">
      <div class="brand">
        <span class="brandMark">◈</span>
        <div><b>Aurora PMS</b><span class="muted small">channel manager + PMS</span></div>
      </div>
      <nav id="nav"></nav>
      <div class="sideFoot">
        <div class="muted small">Supporto 24/7 · Open API · Webhook</div>
      </div>
    </aside>

    <div class="main">
      <header class="topbar">
        <button class="iconBtn only-mobile" id="burger">☰</button>
        <div class="searchBox">
          <input id="globalSearch" class="inp slim" placeholder="Cerca prenotazioni, ospiti, unità…" autocomplete="off">
          <div class="searchResults" id="searchResults" hidden></div>
        </div>
        <div class="grow"></div>
        <button class="btn tiny ghost" id="askAi">🤖 Chiedi al CoHost</button>
        <button class="iconBtn" id="notifBtn">🔔<span class="notifDot" id="notifDot" hidden></span></button>
        <button class="userBtn" id="userBtn"></button>
      </header>
      <main id="view" class="view"></main>
    </div>
  </div>`;
}

function renderNav() {
  const s = getState();
  const path = parseHash().path;
  document.getElementById('nav').innerHTML = NAV.map((g) => {
    const items = g.items.filter((i) => !i.perm || can(i.perm));
    if (!items.length) return '';
    return `<div class="navGroup"><div class="navGroupLabel">${esc(g.group)}</div>
      ${items.map((i) => {
        const b = i.badge ? i.badge(s) : 0;
        return `<a class="navItem ${path === i.path ? 'active' : ''}" href="#${i.path}">
          <span class="navIcon">${i.icon}</span><span class="navLabel">${esc(i.label)}</span>
          ${i.tag ? `<span class="navTag">${esc(i.tag)}</span>` : ''}
          ${b ? `<span class="navBadge">${b}</span>` : ''}</a>`;
      }).join('')}</div>`;
  }).join('');
}

function renderChrome() {
  renderNav();
  const s = getState();
  const u = currentUser();
  const btn = document.getElementById('userBtn');
  if (btn) btn.innerHTML = `${avatar(u.name)}<span class="userMeta"><b>${esc(u.name.split(' ')[0])}</b><span class="muted small">${esc(u.role)}</span></span>`;
  const dot = document.getElementById('notifDot');
  if (dot) dot.hidden = !s.notifications.some((n) => !n.read);
}

function highlight(path) {
  document.querySelectorAll('.navItem').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === '#' + path));
  document.getElementById('sidebar')?.classList.remove('open');
}

function denied(mount, item) {
  mount.innerHTML = `<div class="pageHead"><div><h1>${esc(item.label)}</h1></div></div>
    <div class="emptyState"><div class="esIcon">🔒</div><h3>Accesso non consentito</h3>
    <p>Il ruolo <b>${esc(currentUser().role)}</b> non ha il permesso <code>${esc(item.perm)}</code>.
    Un amministratore può abilitarlo da Impostazioni → Utenti.</p></div>`;
}

function wireShell(rerun) {
  renderChrome();

  document.getElementById('burger').onclick = () => document.getElementById('sidebar').classList.toggle('open');

  document.getElementById('userBtn').onclick = () => {
    const s = getState();
    modal({
      title: 'Cambia utente (permessi differenziati)',
      body: `<p class="muted small">Ogni ruolo vede solo ciò che gli compete: i proprietari accedono ai dati delle proprie strutture, le pulizie solo ai task.</p>
        <div class="userList">${s.users.map((u) => `<button class="userRow ${u.id === currentUser().id ? 'active' : ''}" data-u="${u.id}">
          ${avatar(u.name)}<span><b>${esc(u.name)}</b><br><span class="muted small">${esc(u.role)} · ${u.role === 'admin' ? 'tutti i permessi' : (u.permissions || []).length + ' permessi'}</span></span>
        </button>`).join('')}</div>`,
      actions: [{ label: 'Chiudi', kind: 'ghost' }],
      onMount: (root, close) => {
        root.querySelectorAll('[data-u]').forEach((el) => el.onclick = () => {
          switchUser(el.dataset.u);
          close();
          renderChrome();
          navigate('/');
          rerun();
          toast(`Ora sei ${byId('users', el.dataset.u).name}`);
        });
      },
    });
  };

  document.getElementById('notifBtn').onclick = () => {
    const s = getState();
    modal({
      title: 'Notifiche',
      body: s.notifications.length ? `<div class="notifList">${s.notifications.slice(0, 20).map((n) => `
        <div class="notifItem lvl-${n.level}"><b>${esc(n.title)}</b><span class="muted small">${timeAgo(n.at)}</span><p>${esc(n.body)}</p></div>`).join('')}</div>`
        : '<p class="muted">Nessuna notifica.</p>',
      actions: [{ label: 'Segna tutte lette', kind: 'primary', onClick: () => {
        update((st) => { st.notifications.forEach((n) => { n.read = true; }); }, 'notif');
        renderChrome();
      } }],
    });
  };

  document.getElementById('askAi').onclick = () => navigate('/cohost');

  const search = document.getElementById('globalSearch');
  const results = document.getElementById('searchResults');
  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    if (q.length < 2) { results.hidden = true; return; }
    const s = getState();
    const out = [];
    for (const b of s.bookings) {
      if (out.length > 7) break;
      const g = byId('guests', b.guestId);
      if ((b.code + ' ' + (g?.name || '')).toLowerCase().includes(q)) {
        out.push({ label: `${b.code} · ${g?.name}`, sub: `${fmtDate(b.checkIn)} · ${byId('units', b.unitId)?.name}`, href: `#/bookings?id=${b.id}` });
      }
    }
    for (const u of s.units) {
      if (out.length > 10) break;
      if (u.name.toLowerCase().includes(q)) out.push({ label: u.name, sub: byId('properties', u.propertyId)?.name, href: `#/properties?unit=${u.id}` });
    }
    results.innerHTML = out.map((r) => `<a class="searchRow" href="${r.href}"><b>${esc(r.label)}</b><span class="muted small">${esc(r.sub || '')}</span></a>`).join('') || '<div class="searchRow muted">Nessun risultato</div>';
    results.hidden = false;
  });
  search.addEventListener('blur', () => setTimeout(() => { results.hidden = true; }, 200));

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); search.focus(); }
  });
}

boot();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
