import { getState, byId, update, visibleProperties, visibleUnitIds, can } from '../store.js';
import { enqueue, validateListing } from '../engine/sync.js';
import { computeKPIs } from '../engine/metrics.js';
import { card, table, badge, kpi, toast, drawer, modal, field, input, select, textarea, checkbox, formData, statusBadge, confirmDialog } from '../ui.js';
import { esc, fmtMoney, fmtPct, toISO, addDays, uid } from '../util.js';

export function render(mount, params = {}) {
  const s = getState();
  const props = visibleProperties();
  const units = visibleUnitIds();
  const t = toISO(new Date());
  const k = computeKPIs(addDays(t, -30), addDays(t, 1), units);

  mount.innerHTML = `
  <div class="pageHead">
    <div><h1>Strutture e unità</h1><p class="muted">Anagrafica, listini, politiche di cancellazione, extra e supplementi.</p></div>
    <div class="pageActions">
      <button class="btn ghost" id="policies">Politiche & extra</button>
      ${can('properties.edit') ? '<button class="btn ghost" id="newUnit">+ Unità</button>' : ''}
      ${can('properties.edit') ? '<button class="btn primary" id="newProp">+ Struttura</button>' : ''}
    </div>
  </div>

  <div class="kpiRow">
    ${kpi('Strutture', props.length)}
    ${kpi('Unità', s.units.filter((u) => units.includes(u.id)).length, s.units.filter((u) => units.includes(u.id) && u.active).length + ' attive')}
    ${kpi('Occupazione 30gg', fmtPct(k.occupancy))}
    ${kpi('ADR 30gg', fmtMoney(k.adr))}
  </div>

  ${props.map((p) => {
    const us = s.units.filter((u) => u.propertyId === p.id);
    const owner = byId('owners', p.ownerId);
    return card(`${p.name}`, `
      <div class="propMeta">
        <div><span class="muted small">Indirizzo</span><br>${esc(p.address)}</div>
        <div><span class="muted small">Proprietario</span><br>${esc(owner?.name)} · fee ${owner?.commissionPct}%</div>
        <div><span class="muted small">CIN / licenza</span><br>${esc(p.licenseNumber)}</div>
        <div><span class="muted small">Tassa soggiorno</span><br>${fmtMoney(p.cityTax)} / persona / notte</div>
        <div><span class="muted small">Check-in / out</span><br>${esc(p.checkInTime)} — ${esc(p.checkOutTime)}</div>
        <div><span class="muted small">Wi-Fi</span><br>${esc(p.wifi.ssid)}</div>
      </div>
      ${table([
        { label: 'Unità', render: (u) => `<b>${esc(u.name)}</b><br><span class="muted small">${u.bedrooms} camere · ${u.maxGuests} ospiti · ${u.sizeSqm} m²</span>` },
        { label: 'Prezzo base', align: 'right', render: (u) => fmtMoney(u.basePrice) },
        { label: 'Pulizie', align: 'right', render: (u) => fmtMoney(u.cleaningFee) },
        { label: 'Min stay', align: 'right', render: (u) => u.minStay },
        { label: 'Canali', render: (u) => Object.entries(u.listings).filter(([, l]) => l.status === 'live').map(([cid]) => `<span class="chDot" title="${esc(byId('channels', cid)?.name)}" style="background:${byId('channels', cid)?.color}"></span>`).join('') },
        { label: 'Foto', align: 'right', render: (u) => u.photos },
        { label: 'Stato', render: (u) => u.active ? badge('Attiva', 'ok') : badge('Disattivata', 'neutral') },
        { label: '', render: (u) => `<button class="btn tiny ghost" data-unit="${u.id}">Apri</button>` },
      ], us)}
    `, `${can('properties.edit') ? `<button class="btn tiny ghost" data-prop="${p.id}">Modifica struttura</button>` : ''}`);
  }).join('')}
  `;

  mount.querySelectorAll('[data-unit]').forEach((el) => el.onclick = () => openUnit(el.dataset.unit, () => render(mount)));
  mount.querySelectorAll('[data-prop]').forEach((el) => el.onclick = () => editProperty(el.dataset.prop, () => render(mount)));
  mount.querySelector('#policies')?.addEventListener('click', () => policiesModal());
  mount.querySelector('#newProp')?.addEventListener('click', () => editProperty(null, () => render(mount)));
  mount.querySelector('#newUnit')?.addEventListener('click', () => openUnit(null, () => render(mount)));

  if (params.unit) openUnit(params.unit, () => render(mount));
}

function editProperty(id, onDone) {
  const s = getState();
  const p = id ? byId('properties', id) : null;
  modal({
    title: p ? `Modifica ${p.name}` : 'Nuova struttura',
    size: 'lg',
    body: `<form id="pf" class="formGrid">
      ${field('Nome', input('name', p?.name || ''))}
      ${field('Città', input('city', p?.city || ''))}
      ${field('Indirizzo', input('address', p?.address || ''))}
      ${field('Paese', select('country', ['IT', 'ES', 'FR', 'DE', 'PT'], p?.country || 'IT'))}
      ${field('Proprietario', select('ownerId', s.owners.map((o) => ({ value: o.id, label: o.name })), p?.ownerId))}
      ${field('CIN / licenza', input('licenseNumber', p?.licenseNumber || ''))}
      ${field('Partita IVA', input('vatNumber', p?.vatNumber || ''))}
      ${field('Tassa di soggiorno (€/pers/notte)', input('cityTax', p?.cityTax ?? 3.5, 'number', 'step="0.5"'))}
      ${field('Check-in', input('checkInTime', p?.checkInTime || '15:00'))}
      ${field('Check-out', input('checkOutTime', p?.checkOutTime || '10:00'))}
      ${field('Wi-Fi SSID', input('ssid', p?.wifi?.ssid || ''))}
      ${field('Wi-Fi password', input('wifipass', p?.wifi?.password || ''))}
    </form>`,
    actions: [{ label: 'Annulla', kind: 'ghost' }, { label: 'Salva', kind: 'primary', onClick: (r) => {
      const d = formData(r.querySelector('#pf'));
      update((st) => {
        if (p) {
          const pp = st.properties.find((x) => x.id === p.id);
          Object.assign(pp, { name: d.name, city: d.city, address: d.address, country: d.country, ownerId: d.ownerId, licenseNumber: d.licenseNumber, vatNumber: d.vatNumber, cityTax: Number(d.cityTax), checkInTime: d.checkInTime, checkOutTime: d.checkOutTime, wifi: { ssid: d.ssid, password: d.wifipass } });
        } else {
          st.properties.push({ id: uid('prp'), name: d.name, city: d.city, address: d.address, country: d.country, ownerId: d.ownerId, type: 'intera', licenseNumber: d.licenseNumber, vatNumber: d.vatNumber, cityTax: Number(d.cityTax), checkInTime: d.checkInTime, checkOutTime: d.checkOutTime, wifi: { ssid: d.ssid, password: d.wifipass }, notes: '' });
        }
      }, 'property');
      toast('Struttura salvata');
      onDone();
    } }],
  });
}

export function openUnit(unitId, onDone = () => {}) {
  const s = getState();
  const u = unitId ? byId('units', unitId) : null;
  const p = u ? byId('properties', u.propertyId) : null;
  const plans = u ? s.ratePlans.filter((r) => r.unitId === u.id) : [];

  drawer({
    title: u ? `${u.name} · ${p.name}` : 'Nuova unità',
    width: 640,
    body: `
      <form id="uf">
        <div class="formGrid">
          ${field('Struttura', select('propertyId', s.properties.map((x) => ({ value: x.id, label: x.name })), u?.propertyId))}
          ${field('Nome unità', input('name', u?.name || ''))}
          ${field('Ospiti max', input('maxGuests', u?.maxGuests ?? 2, 'number', 'min="1"'))}
          ${field('Camere', input('bedrooms', u?.bedrooms ?? 1, 'number', 'min="0"'))}
          ${field('Letti', input('beds', u?.beds ?? 2, 'number', 'min="1"'))}
          ${field('Bagni', input('bathrooms', u?.bathrooms ?? 1, 'number', 'min="1"'))}
          ${field('Metri quadri', input('sizeSqm', u?.sizeSqm ?? 50, 'number'))}
          ${field('Foto caricate', input('photos', u?.photos ?? 0, 'number'))}
          ${field('Prezzo base', input('basePrice', u?.basePrice ?? 100, 'number'))}
          ${field('Costo pulizie', input('cleaningFee', u?.cleaningFee ?? 50, 'number'))}
          ${field('Ospite extra', input('extraGuestFee', u?.extraGuestFee ?? 15, 'number'))}
          ${field('Cauzione', input('securityDeposit', u?.securityDeposit ?? 250, 'number'))}
          ${field('Soggiorno minimo', input('minStay', u?.minStay ?? 2, 'number', 'min="1"'))}
          ${field('Soggiorno massimo', input('maxStay', u?.maxStay ?? 30, 'number'))}
          ${field('Politica di cancellazione', select('cancellationPolicy', s.cancellationPolicies.map((c) => ({ value: c.id, label: c.name })), u?.cancellationPolicy))}
          ${field('Titolo annuncio', input('title', u?.title || ''))}
        </div>
        ${field('Descrizione', textarea('description', u?.description || '', 5))}
        ${field('Servizi (separati da virgola)', input('amenities', (u?.amenities || []).join(', ')))}
        <div class="checkRow">${checkbox('active', u ? u.active : true, 'Unità attiva')}</div>
      </form>

      ${u ? `
      <h4>Extra abbinati</h4>
      <div class="checkRow" id="extraBox">
        ${s.extrasCatalog.map((e) => `<label class="check"><input type="checkbox" data-extra="${e.id}" ${u.extras.includes(e.id) ? 'checked' : ''}><span>${esc(e.name)} · ${fmtMoney(e.price)}</span></label>`).join('')}
      </div>

      <h4>Listini</h4>
      ${table([
        { label: 'Piano', render: (r) => esc(r.name) },
        { label: 'Politica', render: (r) => esc(byId('cancellationPolicies', r.policy)?.name || r.policy) },
        { label: 'Aggiustamento', align: 'right', render: (r) => (r.adjustPct > 0 ? '+' : '') + r.adjustPct + '%' },
        { label: 'Min notti', align: 'right', render: (r) => r.minNights || '—' },
        { label: 'Stato', render: (r) => r.active ? badge('Attivo', 'ok') : badge('Off', 'neutral') },
      ], plans)}

      <h4>Pubblicazione sui canali</h4>
      ${table([
        { label: 'Canale', render: (c) => `<span class="chDot" style="background:${c.color}"></span> ${esc(c.name)}` },
        { label: 'Stato', render: (c) => statusBadge(u.listings[c.id]?.status || 'draft') },
        { label: 'Validazione', render: (c) => { const e = validateListing(u.id, c.id); return e.length ? badge(e.length + ' campi mancanti', 'danger') : badge('OK', 'ok'); } },
        { label: 'ID esterno', render: (c) => `<span class="mono small">${esc(u.listings[c.id]?.externalId || '—')}</span>` },
      ], s.channels.filter((c) => c.connected))}
      ` : ''}

      <div class="drawerFoot">
        <button class="btn ghost" id="uCancel">Annulla</button>
        ${u ? '<button class="btn ghost" id="uPush">⟳ Sincronizza</button>' : ''}
        <button class="btn primary" id="uSave">Salva</button>
      </div>
    `,
    onMount: (root, close) => {
      root.querySelector('#uCancel').onclick = close;
      root.querySelector('#uPush')?.addEventListener('click', () => {
        const n = ['content', 'rates', 'availability', 'restrictions'].reduce((a, k) => a + enqueue(k, u.id), 0);
        toast(`${n} job accodati`);
      });
      root.querySelector('#uSave').onclick = () => {
        const d = formData(root.querySelector('#uf'));
        const extras = [...root.querySelectorAll('[data-extra]')].filter((x) => x.checked).map((x) => x.dataset.extra);
        update((st) => {
          if (u) {
            const uu = st.units.find((x) => x.id === u.id);
            Object.assign(uu, {
              propertyId: d.propertyId, name: d.name, maxGuests: +d.maxGuests, bedrooms: +d.bedrooms, beds: +d.beds,
              bathrooms: +d.bathrooms, sizeSqm: +d.sizeSqm, photos: +d.photos, basePrice: +d.basePrice,
              cleaningFee: +d.cleaningFee, extraGuestFee: +d.extraGuestFee, securityDeposit: +d.securityDeposit,
              minStay: +d.minStay, maxStay: +d.maxStay, cancellationPolicy: d.cancellationPolicy,
              title: d.title, description: d.description, active: d.active,
              amenities: d.amenities.split(',').map((x) => x.trim()).filter(Boolean),
              extras,
            });
          } else {
            const id = uid('unt');
            const listings = {};
            for (const c of st.channels) listings[c.id] = { status: 'draft', externalId: null, lastSync: null, rateMultiplier: 1, pushContent: true, pushRates: true, pushAvailability: true, pushRestrictions: true, errors: [] };
            st.units.push({
              id, propertyId: d.propertyId, name: d.name, title: d.title || d.name,
              description: d.description, maxGuests: +d.maxGuests, bedrooms: +d.bedrooms, beds: +d.beds,
              bathrooms: +d.bathrooms, sizeSqm: +d.sizeSqm, basePrice: +d.basePrice, cleaningFee: +d.cleaningFee,
              extraGuestFee: +d.extraGuestFee, securityDeposit: +d.securityDeposit, minStay: +d.minStay, maxStay: +d.maxStay,
              photos: +d.photos, amenities: d.amenities.split(',').map((x) => x.trim()).filter(Boolean),
              cancellationPolicy: d.cancellationPolicy, extras: [], active: d.active, listings,
            });
            st.ratePlans.push({ id: uid('rp'), unitId: id, name: 'Standard', policy: d.cancellationPolicy, adjustPct: 0, active: true });
          }
        }, 'unit');
        toast('Unità salvata');
        close(); onDone();
      };
    },
  });
}

function policiesModal() {
  const s = getState();
  modal({
    title: 'Politiche di cancellazione ed extra',
    size: 'lg',
    body: `
      <h4>Politiche</h4>
      ${table([
        { label: 'Nome', render: (c) => `<b>${esc(c.name)}</b>` },
        { label: 'Descrizione', render: (c) => esc(c.desc) },
        { label: 'Unità collegate', align: 'right', render: (c) => s.units.filter((u) => u.cancellationPolicy === c.id).length },
      ], s.cancellationPolicies)}
      <h4>Catalogo extra e supplementi</h4>
      ${table([
        { label: 'Extra', render: (e) => `<b>${esc(e.name)}</b>` },
        { label: 'Prezzo', align: 'right', render: (e) => fmtMoney(e.price) },
        { label: 'Modalità', render: (e) => badge(e.type === 'once' ? 'una tantum' : e.type === 'night' ? 'a notte' : 'a soggiorno', 'neutral') },
        { label: 'Upsell', render: (e) => e.upsell ? badge('Sì', 'ok') : '—' },
        { label: 'Unità', align: 'right', render: (e) => s.units.filter((u) => u.extras.includes(e.id)).length },
      ], s.extrasCatalog)}
    `,
    actions: [{ label: 'Chiudi', kind: 'primary' }],
  });
}
