Segui le istruzioni complete in [`AGENTS.md`](../AGENTS.md) nella radice del repository.

In breve:
- Rispondi in italiano; commit in italiano.
- Per le operazioni sui dati (stock, par, prezzi, item, supplier, ordini) usa
  sempre la CLI `node scripts/orders.mjs …` — mai modificare `data/orders.json` a mano.
- Le regole di calcolo stanno in `orders-core.js`, condiviso da app e CLI.
- Prima di finire: `node scripts/orders.mjs validate`.
- Le modifiche ai dati arrivano sul telefono solo quando sono su `main`.
