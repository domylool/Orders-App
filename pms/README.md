# Aurora PMS — piattaforma di property management per affitti brevi

Applicazione web completa (channel manager + PMS + comunicazione + revenue + operations + analytics + AI CoHost),
scritta in JavaScript moderno senza framework né build step: si apre in un browser e funziona.

L'app vive in `pms/` e non tocca l'applicazione Stock Take già presente nella root del repository.

## Avvio

Serve un web server qualsiasi (i moduli ES non funzionano da `file://`):

```bash
python3 -m http.server 8000
# poi apri http://localhost:8000/pms/
```

Su GitHub Pages: `https://<utente>.github.io/<repo>/pms/`.

Al primo avvio viene generato un dataset demo deterministico (7 strutture, 15 unità, ~750 prenotazioni su
12 mesi, ospiti, conversazioni, task, spese, recensioni). Lo stato è persistito in `localStorage` e si può
esportare/reimportare o rigenerare da **Impostazioni → Dati e demo**.

## Cosa c'è dentro, modulo per modulo

### 1. Channel manager (distribuzione)
- Canali con connessione **API bidirezionale**: Airbnb, Booking.com, Vrbo, Expedia, Google Vacation Rentals,
  Marriott Homes & Villas, più OTA regionali/di nicchia da marketplace (HomeToGo, Holidu, Agoda) e **iCal**
  (solo calendario, pull ogni 15 minuti).
- **Mappatura guidata annuncio ↔ OTA** (`js/engine/sync.js` + `CHANNEL_REQUIRED` in `js/seed.js`): ogni canale
  dichiara i propri campi obbligatori (foto minime, licenza/CIN, P.IVA, politica, orari…), la matrice mostra
  lo stato per cella e il drawer elenca gli errori bloccanti finché non sono risolti.
- **Coda di sincronizzazione** con rate limit per canale, retry con backoff sugli errori temporanei
  (429/503), errori non ritentabili (422) e log completo delle chiamate.
- **Anti-overbooking**: ogni scrittura di calendario passa da `checkAvailability()`; quando la disponibilità
  cambia il blocco viene propagato a tutti i canali. Il pulsante *Test anti-overbooking* mostra la corsa
  simultanea di due prenotazioni sullo stesso periodo e il rifiuto della seconda.
- Import/export iCal per unità.

### 2. PMS (nucleo gestionale)
Strutture, unità, listini (rate plan), politiche di cancellazione, extra e supplementi; prenotazioni
end-to-end (dirette, OTA, manuali) con modifica date validata, cancellazione con calcolo del rimborso da
politica, extra/upsell, note interne; anagrafica ospiti con storico soggiorni; **portale ospite** pubblico
(`#/guest?code=…`) e **portale proprietario**; layout responsive e installabile come PWA.

### 3. Comunicazione
- **Inbox unificata**: Airbnb, Vrbo, Booking.com, email, SMS e WhatsApp in un'unica coda, con filtri
  (aperte, non lette, mie, snooze, archivio), assegnazione, note interne, snooze, segna-come-non-letta.
- **Automazioni a trigger**: alla conferma, X giorni prima del check-in, durante il soggiorno, prima del
  check-out, dopo il check-out. Idempotenti per prenotazione, bloccabili o riprogrammabili.
- **AI Replies**: suggerimenti generati sul contesto della prenotazione (riconoscimento intento su check-in,
  parcheggio, wi-fi, animali, transfer, documenti, cancellazione…), con livello di confidenza.
- **Smart routing** verso il ruolo giusto (manutenzione, pulizie, amministrazione).
- **Template WhatsApp/SMS/email** con traduzioni e variabili risolte sulla prenotazione.
- **Recensioni**: richiesta automatica dopo il soggiorno, approvazione, risposta suggerita e pubblicazione.

### 4. Prenotazioni dirette e marketing
Website builder (branding, SEO, lingue, sezioni, anteprima live), widget da incorporare nel sito esistente,
checkout con provider PCI, coupon e promozioni, upsell, connessione a Google Vacation Rentals, campagne con
attribuzione (spesa, click, conversione, ROAS, CPA) ed email/SMS di fidelizzazione sugli ospiti ricorrenti.

### 5. Revenue management
Motore di dynamic pricing nativo (`js/engine/pricing.js`): stagionalità, giorno della settimana, last minute,
domanda/occupazione della finestra, eventi per città, notti orfane; banda di sicurezza sul prezzo base,
override manuali, griglia prezzi editabile, applicazione massiva con push ai canali e **uplift stimato**.
Motori esterni selezionabili (PriceLabs, Wheelhouse, Beyond). Metriche ADR, RevPAR, occupazione e gap di
calendario con evidenza delle notti orfane.

### 6. Operations
Task generati automaticamente dalle prenotazioni (pulizia post check-out, preparazione arrivo, biancheria) che
si **riprogrammano da soli** se la prenotazione cambia e spariscono se viene cancellata; task manuali,
assegnazione a membri del team o fornitori esterni, board per giorno; **serrature smart** (apri/chiudi da
remoto, batteria, codici temporanei) e flusso di **self check-in**; pagamenti con addebiti programmati e
cauzioni in hold/rilascio; **contratti con firma digitale**; fatture ospiti personalizzabili;
**documenti autorità** con export Alloggiati Web, ISTAT e imposta di soggiorno.

### 7. Analytics e reporting
Dashboard in tempo reale, serie storica 12 mesi con forecast, performance per canale e per unità, benchmark di
mercato per città, qualità/rischi, **owner statement** automatici (lordo, commissioni OTA, fee di gestione,
pulizie, spese, tassa di soggiorno, netto da liquidare) con commissione personalizzata per proprietario,
tracciamento spese e export contabile per QuickBooks/Xero più journal CSV.

### 8. AI CoHost
Assistente in chat sui dati reali dell'account (`js/engine/cohost.js`): riconosce periodo ("mese scorso",
"ultimi 90 giorni", "questo weekend"…) e intento (ricavi, occupazione, ADR/RevPAR, check-in/check-out,
recensioni, channel mix, buchi di calendario, owner statement, task, spese, pagamenti aperti, unità migliori,
ospiti ricorrenti, errori di sincronizzazione) e risponde con testo + tabella + link alla sezione.
I proprietari possono interrogare **solo** i dati delle proprie strutture: lo scope è applicato dal motore,
non dall'interfaccia.

### 9. Piattaforma e servizi
Permessi granulari per ruolo (admin, property manager, proprietario, addetto pulizie, contabile) con preset e
override per singolo permesso; cambio utente per verificare cosa vede ciascun ruolo; API pubblica documentata
con chiavi e scope; webhook con eventi, consegne e test; catalogo integrazioni (serrature, pricing,
pagamenti, contabilità, adempimenti, Zapier, Turno, Breezeway, Operto); notifiche, ricerca globale (⌘/Ctrl+K),
PWA installabile con service worker.

## Architettura

```
pms/
├── index.html            shell + bootstrap del modulo
├── manifest.json, sw.js  PWA
├── css/app.css           tema e componenti
└── js/
    ├── app.js            navigazione, permessi, job di avvio, routing
    ├── store.js          stato centrale, persistenza, pub/sub, permessi
    ├── seed.js           dataset demo deterministico + campi obbligatori per canale
    ├── router.js         router hash con query
    ├── ui.js             componenti (modal, drawer, tabelle, KPI, grafici SVG, form)
    ├── util.js           date, formattazione, CSV, PRNG
    ├── engine/
    │   ├── sync.js       mapping, coda, rate limit, anti-overbooking, iCal
    │   ├── pricing.js    dynamic pricing e regole
    │   ├── metrics.js    occupazione, ADR, RevPAR, mix, gap, owner statement
    │   ├── automation.js messaggi a trigger, task, recensioni, pagamenti, AI replies
    │   └── cohost.js     interrogazione in linguaggio naturale
    └── views/            17 schermate (una per sezione)
```

Nessuna dipendenza esterna: i grafici sono SVG generati a mano, lo stato è un singolo oggetto serializzabile,
ogni vista è una funzione `render(mount, params)` che ridisegna a partire dallo stato.

## Cosa è reale e cosa è simulato

Tutto ciò che riguarda logica di prodotto è reale e funzionante: validazione mapping, coda con rate limit e
retry, anti-overbooking, pricing, automazioni, generazione task, owner statement, metriche, export, permessi.

Il **transport verso le OTA è simulato**: le connessioni API vere con Airbnb, Booking.com, Expedia e Marriott
richiedono accordi di partnership e credenziali che non esistono in questo contesto. La funzione `transport()`
in `js/engine/sync.js` è l'unico punto da sostituire con le chiamate HTTP firmate di ogni canale: coda, rate
limit, retry, log e propagazione delle disponibilità restano invariati. Lo stesso vale per pagamenti (Stripe),
firma digitale, invio WhatsApp e invio agli enti (Alloggiati Web/ISTAT): i formati e i flussi sono
implementati, l'invio effettivo passa dai rispettivi provider.

I dati sono locali al browser: non c'è backend, quindi la piattaforma è single-tenant e mono-dispositivo
finché non le si mette dietro un'API.
