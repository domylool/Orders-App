# Orders App — istruzioni per agenti AI (GitHub Copilot, Claude, ecc.)

Web app (PWA) per lo **stock take e gli ordini ai fornitori** di un ristorante
in Australia (valuta A$). Il proprietario (Mimmo) parla **italiano**: rispondi
in italiano e scrivi i messaggi di commit in italiano.

## Come è fatta

| File | Cosa contiene |
|---|---|
| `index.html` | Tutta l'interfaccia (HTML + CSS + JS, nessun build step) |
| `orders-core.js` | Logica condivisa da app e CLI: formato dati, validazione, calcolo "da ordinare", testo dell'ordine |
| `data/orders.json` | **I dati reali**: supplier e item (stock, par, prezzo, note). L'app lo sincronizza con GitHub |
| `scripts/orders.mjs` | CLI per leggere/modificare `data/orders.json` (Node ≥ 18, zero dipendenze) |
| `service-worker.js` | Cache offline (network-first). Se aggiungi file statici, mettili in `ASSETS` e alza `CACHE` |
| `manifest.json` | Manifest PWA |

Regola di calcolo: **da ordinare = max(0, par − stock)**. L'ordine è raggruppato
per supplier, con totale per supplier e totale generale.

## Due tipi di richieste

### 1. Operazioni sui dati ("metti lo stock del Soave a 3", "aggiungi un vino", "fammi l'ordine per Arquilla")

**Usa sempre la CLI**, non modificare `data/orders.json` a mano: la CLI valida i
dati, evita duplicati e aggiorna `updatedAt` (indispensabile perché l'app sul
telefono capisca che deve scaricare la nuova versione).

```bash
node scripts/orders.mjs help                       # tutti i comandi
node scripts/orders.mjs list --to-order            # cosa c'è da ordinare
node scripts/orders.mjs list --supplier arquilla
node scripts/orders.mjs order                      # testo ordine (WhatsApp/email)
node scripts/orders.mjs order --supplier winestock
node scripts/orders.mjs set "soave" stock=3 par=6
node scripts/orders.mjs set "etna rosso" --supplier "twelve" price=24.5
node scripts/orders.mjs set "peroni" stock=+12     # +N / -N = relativo
node scripts/orders.mjs add-item "Arquilla" "Peroni Nastro Azzurro" --category Beer --unit ctn --price 38 --par 4
node scripts/orders.mjs remove-item "peroni"
node scripts/orders.mjs add-supplier "Nuovo Fornitore"
node scripts/orders.mjs rename-supplier "Vecchio" "Nuovo"
node scripts/orders.mjs remove-supplier "Nome" --yes   # elimina anche i suoi item!
node scripts/orders.mjs reset-stock                # nuovo stock take: stock=0 ovunque
node scripts/orders.mjs set-many --file modifiche.json # tante modifiche in un colpo
node scripts/orders.mjs validate
```

- I nomi si cercano senza maiuscole e anche parziali; se la CLI dice "ambiguo",
  aggiungi `--supplier`. Non indovinare: se la richiesta è ambigua, chiedi.
- Per conteggi lunghi (es. un intero stock take dettato) usa `set-many` con un
  file temporaneo, poi cancellalo prima del commit.
- Usa `--dry-run` per mostrare cosa cambieresti quando la richiesta è rischiosa
  (eliminazioni, reset, modifiche a molti item).
- Dopo le modifiche: `node scripts/orders.mjs validate`, poi commit con un
  messaggio che dica cosa è cambiato (es. `Stock: Soave 3, Planeta Etna Rosso 2`).
- Se ti chiedono "l'ordine", rispondi incollando l'output di `order` così com'è.
- I dati arrivano sul telefono solo quando la modifica è sul branch `main`
  (l'app legge `main`). Se lavori su un branch/PR, dillo all'utente: deve fare
  merge perché l'app veda le modifiche.

### 2. Modifiche al codice ("aggiungi un campo", "cambia la grafica")

- Niente framework né build: resta HTML/CSS/JS vanilla in `index.html`.
- Le regole di business (calcoli, formato ordine, validazione) vanno in
  `orders-core.js`, così valgono sia per l'app sia per la CLI.
- Se aggiungi un campo agli item: aggiornalo in `normalizeItem`, `validateData`,
  nella CLI (`applyChanges` + help) e in questo file.
- Non rompere i dati salvati sui telefoni: la chiave `localStorage`
  `restaurant_orders_pro_v2_prices` e il formato devono restare compatibili
  (usa `normalizeData` per migrare).
- La sincronizzazione GitHub (oggetto `Sync` in `index.html`) usa la Contents
  API su `data/orders.json`; il token sta solo nel `localStorage` del telefono.
  Non scrivere mai token o segreti nel repository.
- Se telefono e GitHub sono cambiati entrambi, l'app unisce le due versioni con
  `merge3` (in `orders-core.js`) partendo dall'ultima versione sincronizzata:
  gli item si riconoscono da supplier + nome, quindi rinominare un item o
  spostarlo di supplier equivale a eliminarlo e crearne uno nuovo.
- Dopo una modifica al codice alza `CACHE` in `service-worker.js`.
- Verifica: `node --check scripts/orders.mjs`, `node scripts/orders.mjs validate`.

## Cosa NON fare

- Non cambiare prezzi, par o supplier se l'utente non l'ha chiesto.
- Non cancellare supplier o item senza conferma esplicita.
- Non aggiungere dipendenze npm o servizi esterni senza chiedere.
