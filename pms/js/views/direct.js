import { getState, byId, update, visibleUnitIds, can } from '../store.js';
import { computeKPIs, channelMix } from '../engine/metrics.js';
import { suggestPrice } from '../engine/pricing.js';
import { card, table, badge, kpi, toast, modal, field, input, select, textarea, checkbox, formData, statusBadge } from '../ui.js';
import { esc, fmtMoney, fmtPct, fmtNum, fmtDate, toISO, addDays, sum, uid, round2, download } from '../util.js';

let tab = 'sito';

export function render(mount) {
  const s = getState();
  const units = visibleUnitIds();
  const t = toISO(new Date());
  const mix = channelMix(addDays(t, -90), addDays(t, 1), units);
  const direct = mix.find((m) => m.channelId === 'direct') || { revenue: 0, share: 0, bookings: 0 };
  const camp = s.site.campaigns;
  const spend = sum(camp, (c) => c.cost);
  const campRev = sum(camp, (c) => c.revenue);

  mount.innerHTML = `
  <div class="pageHead">
    <div><h1>Prenotazioni dirette e marketing</h1><p class="muted">Sito mobile-friendly e SEO, checkout integrato, coupon e upsell, Google Vacation Rentals, analytics e attribuzione.</p></div>
    <div class="pageActions">
      <button class="btn ghost" id="preview">👁 Anteprima sito</button>
      <button class="btn ghost" id="widget">&lt;/&gt; Widget da incorporare</button>
    </div>
  </div>

  <div class="kpiRow">
    ${kpi('Ricavi diretti 90gg', fmtMoney(direct.revenue), `${fmtPct(direct.share)} del totale`)}
    ${kpi('Commissioni risparmiate', fmtMoney(round2(direct.revenue * 0.15)), 'vs 15% OTA')}
    ${kpi('Spesa marketing', fmtMoney(spend), `ROAS ${spend ? (campRev / spend).toFixed(1) : '—'}×`)}
    ${kpi('Prenotazioni da campagne', sum(camp, (c) => c.bookings))}
    ${kpi('Coupon attivi', s.promotions.filter((p) => p.active).length)}
  </div>

  <div class="tabs" id="tabs">
    ${[['sito', 'Website builder'], ['promo', 'Promozioni e coupon'], ['upsell', 'Upsell'], ['campagne', 'Campagne e attribuzione'], ['email', 'Email / SMS']].map(([v, l]) =>
      `<button class="tab ${tab === v ? 'active' : ''}" data-tab="${v}">${l}</button>`).join('')}
  </div>
  <div id="tabBody"></div>
  `;

  mount.querySelector('#tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; render(mount); } };
  mount.querySelector('#preview').onclick = () => sitePreview();
  mount.querySelector('#widget').onclick = () => widgetModal();

  const body = mount.querySelector('#tabBody');
  if (tab === 'sito') siteTab(body, mount);
  else if (tab === 'promo') promoTab(body, mount);
  else if (tab === 'upsell') upsellTab(body, mount);
  else if (tab === 'campagne') campaignTab(body, mount);
  else emailTab(body, mount);
}

function siteTab(body, mount) {
  const s = getState();
  body.innerHTML = card('Configurazione sito', `
    <form id="sf" class="formGrid">
      ${field('Nome / logo testuale', input('logoText', s.site.logoText))}
      ${field('Dominio', input('domain', s.site.domain))}
      ${field('Tagline', input('tagline', s.site.tagline))}
      ${field('Colore primario', input('primaryColor', s.site.primaryColor, 'color'))}
      ${field('Titolo SEO', input('seoTitle', s.site.seo.title))}
      ${field('Meta description', input('seoDesc', s.site.seo.description))}
      ${field('GA4 Measurement ID', input('ga4', s.site.analytics.ga4))}
      ${field('Meta Pixel', input('pixel', s.site.analytics.metaPixel))}
    </form>
    <div class="checkRow">
      ${checkbox('enabled', s.site.enabled, 'Sito pubblicato')}
      ${checkbox('gvr', s.site.googleVacationRentals, 'Connesso a Google Vacation Rentals')}
      ${checkbox('instant', s.site.checkout.instantBook, 'Prenotazione immediata')}
      ${checkbox('coupons', s.site.checkout.coupons, 'Coupon al checkout')}
      ${checkbox('upsell', s.site.checkout.upsell, 'Upsell al checkout')}
      ${checkbox('indexable', s.site.seo.indexable, 'Indicizzabile dai motori')}
    </div>
    <div class="muted small">Lingue attive: ${s.site.languages.map((l) => `<span class="chip small">${esc(l)}</span>`).join(' ')} · Checkout: ${esc(s.site.checkout.provider)}</div>
    <div class="btnRow"><button class="btn primary" id="saveSite">Salva e pubblica</button></div>
  `) + card('Sezioni della homepage', `
    <div class="chipRow">${s.site.sections.map((x) => `<span class="chip">${esc(x)}</span>`).join('')}</div>
    <p class="muted small">Layout mobile-first: ricerca disponibilità, griglia annunci sincronizzata dal PMS, recensioni reali, FAQ e contatti. Nessuno sviluppatore richiesto.</p>
  `);

  body.querySelector('#saveSite').onclick = () => {
    const d = formData(body);
    update((st) => {
      Object.assign(st.site, { logoText: d.logoText, domain: d.domain, tagline: d.tagline, primaryColor: d.primaryColor, enabled: d.enabled, googleVacationRentals: d.gvr });
      st.site.seo = { ...st.site.seo, title: d.seoTitle, description: d.seoDesc, indexable: d.indexable };
      st.site.analytics = { ...st.site.analytics, ga4: d.ga4, metaPixel: d.pixel };
      st.site.checkout = { ...st.site.checkout, instantBook: d.instant, coupons: d.coupons, upsell: d.upsell };
    }, 'site');
    toast('Sito aggiornato e pubblicato');
    render(mount);
  };
}

function sitePreview() {
  const s = getState();
  const units = s.units.filter((u) => u.active && u.listings.direct?.status === 'live').slice(0, 6);
  const t = toISO(new Date());
  modal({
    title: `Anteprima — ${s.site.domain}`,
    size: 'lg',
    body: `<div class="sitePrev" style="--brand:${s.site.primaryColor}">
      <header class="spHead"><b>${esc(s.site.logoText)}</b><nav>${['Case', 'Esperienze', 'Contatti'].map((x) => `<span>${x}</span>`).join('')}</nav></header>
      <div class="spHero"><h2>${esc(s.site.tagline)}</h2>
        <div class="spSearch"><span>Dove</span><span>Check-in</span><span>Ospiti</span><button>Cerca</button></div></div>
      <div class="spGrid">
        ${units.map((u) => {
          const p = byId('properties', u.propertyId);
          const price = suggestPrice(u.id, addDays(t, 14))?.price || u.basePrice;
          const rv = s.reviews.filter((r) => r.unitId === u.id);
          const avg = rv.length ? (sum(rv, (r) => r.rating) / rv.length).toFixed(1) : '—';
          return `<div class="spCard"><div class="spImg"></div>
            <b>${esc(u.name)}</b><span class="muted small">${esc(p.city)} · ${u.maxGuests} ospiti</span>
            <div class="spPrice">${fmtMoney(price)} <span class="muted small">/ notte</span> <span class="spStar">${avg}★</span></div></div>`;
        }).join('')}
      </div>
      <div class="spFoot muted small">Prenota direttamente e risparmia le commissioni · ${esc(s.site.languages.join(' · '))} · ${esc(s.site.checkout.provider)}</div>
    </div>`,
    actions: [{ label: 'Chiudi', kind: 'primary' }],
  });
}

function widgetModal() {
  const s = getState();
  const code = `<!-- Widget di prenotazione ${s.settings.company} -->
<div id="pms-booking-widget"
     data-property="all"
     data-lang="it"
     data-currency="EUR"
     data-color="${s.site.primaryColor}"></div>
<script async src="https://${s.site.domain}/widget/v1.js"></script>`;
  modal({
    title: 'Widget di prenotazione',
    body: `<p class="muted small">Incolla questo snippet nel tuo sito esistente: disponibilità, prezzi e checkout arrivano dallo stesso motore del PMS.</p>
      <pre class="code">${esc(code)}</pre>`,
    actions: [
      { label: 'Copia', kind: 'ghost', onClick: () => { navigator.clipboard?.writeText(code); toast('Snippet copiato'); } },
      { label: 'Chiudi', kind: 'primary' },
    ],
  });
}

function promoTab(body, mount) {
  const s = getState();
  body.innerHTML = card('Promozioni e codici sconto', table([
    { label: 'Nome', render: (p) => `<b>${esc(p.name)}</b>` },
    { label: 'Codice', render: (p) => `<span class="mono">${esc(p.code)}</span>` },
    { label: 'Sconto', align: 'right', render: (p) => p.type === 'percent' ? p.value + '%' : fmtMoney(p.value) },
    { label: 'Validità', render: (p) => `${fmtDate(p.from)} → ${fmtDate(p.to)}` },
    { label: 'Min notti', align: 'right', render: (p) => p.minNights },
    { label: 'Utilizzi', align: 'right', render: (p) => `${p.uses}/${p.maxUses}` },
    { label: 'Stato', render: (p) => `<button class="btn tiny ${p.active ? 'ghost' : 'primary'}" data-toggle="${p.id}">${p.active ? 'Attiva' : 'Off'}</button>` },
  ], s.promotions) + '<div class="btnRow"><button class="btn primary" id="newPromo">+ Nuova promozione</button></div>');

  body.querySelectorAll('[data-toggle]').forEach((el) => el.onclick = () => {
    update((st) => { const p = st.promotions.find((x) => x.id === el.dataset.toggle); p.active = !p.active; }, 'promo');
    render(mount);
  });
  body.querySelector('#newPromo').onclick = () => {
    modal({
      title: 'Nuova promozione',
      body: `<form id="pf" class="formGrid">
        ${field('Nome', input('name', ''))}
        ${field('Codice', input('code', 'PROMO10'))}
        ${field('Tipo', select('type', [{ value: 'percent', label: 'Percentuale' }, { value: 'fixed', label: 'Importo fisso' }], 'percent'))}
        ${field('Valore', input('value', 10, 'number'))}
        ${field('Da', input('from', toISO(new Date()), 'date'))}
        ${field('A', input('to', addDays(toISO(new Date()), 90), 'date'))}
        ${field('Notti minime', input('minNights', 2, 'number'))}
        ${field('Utilizzi massimi', input('maxUses', 100, 'number'))}
      </form>`,
      actions: [{ label: 'Annulla', kind: 'ghost' }, { label: 'Crea', kind: 'primary', onClick: (r) => {
        const d = formData(r.querySelector('#pf'));
        update((st) => { st.promotions.push({ id: uid('prm'), ...d, value: Number(d.value), minNights: Number(d.minNights), maxUses: Number(d.maxUses), uses: 0, unitIds: [], active: true }); }, 'promo-new');
        toast('Promozione creata');
        render(mount);
      } }],
    });
  };
}

function upsellTab(body, mount) {
  const s = getState();
  const t = toISO(new Date());
  const upcoming = s.bookings.filter((b) => b.status !== 'cancelled' && b.checkIn >= t && b.checkIn <= addDays(t, 30));
  const sold = s.bookings.filter((b) => b.extras.length && b.checkIn >= addDays(t, -90));
  const revenue = sum(sold, (b) => b.extrasTot);

  body.innerHTML = card('Upsell e servizi extra', `
    <div class="kpiRow inline">
      ${kpi('Ricavi extra 90gg', fmtMoney(revenue))}
      ${kpi('Prenotazioni con extra', sold.length)}
      ${kpi('Opportunità aperte', upcoming.length, 'arrivi nei prossimi 30 giorni')}
    </div>
    ${table([
      { label: 'Extra', render: (e) => `<b>${esc(e.name)}</b>` },
      { label: 'Prezzo', align: 'right', render: (e) => fmtMoney(e.price) },
      { label: 'Modalità', render: (e) => badge(e.type === 'once' ? 'una tantum' : e.type === 'night' ? 'a notte' : 'a soggiorno', 'neutral') },
      { label: 'Venduti 90gg', align: 'right', render: (e) => sold.filter((b) => b.extras.some((x) => x.id === e.id)).length },
      { label: 'Ricavo', align: 'right', render: (e) => fmtMoney(sum(sold.flatMap((b) => b.extras.filter((x) => x.id === e.id)), (x) => x.price)) },
      { label: 'Al checkout', render: (e) => e.upsell ? badge('Proposto', 'ok') : badge('Solo su richiesta', 'neutral') },
    ], s.extrasCatalog)}
  `);
}

function campaignTab(body, mount) {
  const s = getState();
  body.innerHTML = card('Campagne e attribuzione', table([
    { label: 'Campagna', render: (c) => `<b>${esc(c.name)}</b>` },
    { label: 'Sorgente', render: (c) => badge(c.source, 'neutral') },
    { label: 'Spesa', align: 'right', render: (c) => fmtMoney(c.cost) },
    { label: 'Click', align: 'right', render: (c) => fmtNum(c.clicks) },
    { label: 'Prenotazioni', align: 'right', render: (c) => c.bookings },
    { label: 'Conversione', align: 'right', render: (c) => fmtPct(c.clicks ? c.bookings / c.clicks * 100 : 0, 2) },
    { label: 'Ricavi', align: 'right', render: (c) => fmtMoney(c.revenue) },
    { label: 'ROAS', align: 'right', render: (c) => c.cost ? `<b class="${c.revenue / c.cost > 3 ? 'pos' : ''}">${(c.revenue / c.cost).toFixed(1)}×</b>` : '∞' },
    { label: 'CPA', align: 'right', render: (c) => c.bookings ? fmtMoney(c.cost / c.bookings) : '—' },
  ], s.site.campaigns)) + card('Google Vacation Rentals', `
    <p class="muted small">Gli annunci vengono inviati a Google con prezzi e disponibilità aggiornati; il traffico atterra sul checkout diretto senza commissione.</p>
    <div class="metaGrid">
      <div><span class="muted small">Stato</span><br>${s.site.googleVacationRentals ? badge('Connesso', 'ok') : badge('Non connesso', 'neutral')}</div>
      <div><span class="muted small">Annunci inviati</span><br>${s.units.filter((u) => u.listings.google?.status === 'live').length}</div>
      <div><span class="muted small">Click 90gg</span><br>${fmtNum(s.site.campaigns.find((c) => c.source === 'gvr')?.clicks || 0)}</div>
      <div><span class="muted small">Prenotazioni</span><br>${s.site.campaigns.find((c) => c.source === 'gvr')?.bookings || 0}</div>
    </div>
  `);
}

function emailTab(body, mount) {
  const s = getState();
  const optIn = s.guests.filter((g) => g.marketingOptIn);
  const repeat = new Map();
  for (const b of s.bookings.filter((x) => x.status !== 'cancelled')) repeat.set(b.guestId, (repeat.get(b.guestId) || 0) + 1);
  const loyal = [...repeat.entries()].filter(([, n]) => n > 1).map(([g]) => byId('guests', g)).filter(Boolean);

  body.innerHTML = card('Email e SMS di fidelizzazione', `
    <div class="kpiRow inline">
      ${kpi('Contatti con consenso', optIn.length, `su ${s.guests.length} ospiti`)}
      ${kpi('Ospiti ricorrenti', loyal.length)}
      ${kpi('Coupon di ritorno', s.promotions.filter((p) => p.code === 'WELCOME30')[0]?.uses || 0, 'riscattati')}
    </div>
    ${table([
      { label: 'Ospite', render: (g) => `<b>${esc(g.name)}</b>` },
      { label: 'Paese', render: (g) => esc(g.country) },
      { label: 'Lingua', render: (g) => esc(g.language) },
      { label: 'Soggiorni', align: 'right', render: (g) => repeat.get(g.id) || 0 },
      { label: 'Email', render: (g) => esc(g.email) },
    ], loyal.slice(0, 20), { empty: 'Nessun ospite ricorrente' })}
    <div class="btnRow">
      <button class="btn primary" id="sendCampaign">Invia campagna agli ospiti ricorrenti</button>
      <button class="btn ghost" id="exportList">⭳ Esporta lista</button>
    </div>
  `);

  body.querySelector('#sendCampaign').onclick = () => {
    toast(`Campagna accodata verso ${loyal.filter((g) => g.marketingOptIn).length} contatti con consenso`);
  };
  body.querySelector('#exportList').onclick = () => {
    download('contatti_marketing.csv', loyal.map((g) => [g.name, g.email, g.country, g.language, g.marketingOptIn].join(';')).join('\n'));
    toast('Lista esportata');
  };
}
