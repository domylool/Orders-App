# Orders App — Stock Take & Orders

PWA per fare lo stock take del ristorante e generare gli ordini ai fornitori
(testo pronto per WhatsApp / email).

## Usare Copilot o Claude sull'app

I dati stanno in [`data/orders.json`](data/orders.json). Copilot e Claude li
leggono e li modificano con la CLI `scripts/orders.mjs` (istruzioni per gli
agenti in [`AGENTS.md`](AGENTS.md)). Esempi di richieste:

- «Metti lo stock del Soave a 3 e del Planeta a 2»
- «Cosa devo ordinare da Arquilla? Dammi il testo per WhatsApp»
- «Aggiungi Peroni Nastro Azzurro da Arquilla, cartone da 24, A$38, par 4»
- «Azzera lo stock per iniziare un nuovo stock take»
- «Aggiungi all'app un campo per il codice prodotto del fornitore»

Dove scriverle:
- **Copilot su github.com**: apri una issue e assegnala a *Copilot*, oppure usa la chat di Copilot sul repository.
- **Copilot in VS Code**: apri il repository e usa la chat in modalità *Agent*.
- **Claude Code** (terminale, desktop o claude.ai/code) su questo repository.

## Collegare l'app sul telefono a GitHub

Così quello che fai sul telefono finisce in `data/orders.json` (e lo vede l'AI),
e quello che cambia l'AI arriva sul telefono.

1. Crea un token: GitHub → Settings → Developer settings → *Fine-grained tokens*
   → Generate new token. *Repository access*: solo `Orders-App`.
   *Permissions → Contents*: **Read and write**. Scadenza a piacere.
2. Nell'app: pulsante **Gestisci** → `7` (Sync GitHub) → incolla il token.
3. Alla prima sincronizzazione scegli `1` per caricare su GitHub i dati che hai
   già sul telefono.

Da lì la sincronizzazione è automatica: invia le modifiche dopo ~2 secondi (o
subito quando chiudi l'app) e scarica gli aggiornamenti quando riapri l'app.
Se nel frattempo hai cambiato qualcosa sul telefono e l'AI ha cambiato
qualcos'altro su GitHub, le modifiche vengono unite item per item; solo se è
cambiato lo stesso campo dello stesso item in entrambi i posti vince la
versione più recente.

## CLI

```bash
node scripts/orders.mjs help
node scripts/orders.mjs list --to-order
node scripts/orders.mjs order
```
