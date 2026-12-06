#!/usr/bin/env node
/**
 * CLI di Orders App — pensata per agenti AI (GitHub Copilot, Claude Code)
 * e per uso manuale. Legge e scrive data/orders.json, lo stesso file che
 * l'app sincronizza con GitHub. Nessuna dipendenza: basta Node >= 18.
 *
 *   node scripts/orders.mjs help
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const Core = require(resolve(ROOT, "orders-core.js"));
const DATA_FILE = process.env.ORDERS_DATA || resolve(ROOT, "data/orders.json");

const HELP = `Orders App CLI — gestisce data/orders.json

USO: node scripts/orders.mjs <comando> [argomenti] [--opzioni]

LETTURA
  list [--supplier S] [--category C] [--to-order] [--search Q] [--json]
                                   Elenca gli item
  show <item> [--supplier S]       Dettagli di un item
  suppliers                        Elenca i supplier con numero di item
  order [--supplier S] [--json]    Testo dell'ordine (par - stock), come nell'app
  validate                         Controlla che il file dati sia valido

MODIFICA (salvano subito il file e aggiornano updatedAt)
  set <item> campo=valore ... [--supplier S]
        campi: stock, par, price, note, unit, category, item (rinomina), supplier (sposta)
        stock/par accettano anche +N / -N (es. stock=+2)
  set-many --file modifiche.json   Applica più modifiche: [{"item":"Soave","stock":4}, ...]
  add-item <supplier> <nome> [--category Wine] [--unit bt] [--price 0] [--par 0] [--stock 0] [--note ""]
  remove-item <item> [--supplier S]
  add-supplier <nome>
  rename-supplier <vecchio> <nuovo>
  remove-supplier <nome> --yes     Elimina il supplier E tutti i suoi item
  reset-stock [--supplier S]       Mette stock=0 (inizio nuovo stock take)
  set-currency <simbolo>

L'item si identifica per nome (senza maiuscole/minuscole); se il nome è
parziale e unico va bene lo stesso. Se è ambiguo usa --supplier.
Opzione globale: --dry-run (mostra cosa cambierebbe senza salvare).`;

// ---------------- argomenti ----------------
function parseArgs(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const [k, v] = a.slice(2).split(/=(.*)/s);
      if (v !== undefined) opt[k] = v;
      else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith("--")) opt[k] = argv[++i];
      else opt[k] = true;
    } else pos.push(a);
  }
  return { pos, opt };
}

function fail(msg) { console.error("Errore: " + msg); process.exit(1); }

// ---------------- I/O ----------------
function load() {
  let raw;
  try { raw = JSON.parse(readFileSync(DATA_FILE, "utf8")); }
  catch (e) { fail(`impossibile leggere ${DATA_FILE}: ${e.message}`); }
  return Core.normalizeData(raw);
}

function save(data, opt, summary) {
  data.updatedAt = new Date().toISOString();
  const errors = Core.validateData(data);
  if (errors.length) fail("i dati risultanti non sono validi:\n  " + errors.join("\n  "));
  if (opt["dry-run"]) { console.log("[dry-run] " + summary + " (non salvato)"); return; }
  writeFileSync(DATA_FILE, Core.serialize(data));
  console.log(summary);
}

// ---------------- ricerca ----------------
const lc = s => Core.clean(s).toLowerCase();

function findSupplier(data, name) {
  const n = lc(name);
  const exact = data.suppliers.filter(s => s.toLowerCase() === n);
  if (exact.length) return exact[0];
  const partial = data.suppliers.filter(s => s.toLowerCase().includes(n));
  if (partial.length === 1) return partial[0];
  if (!partial.length) fail(`supplier "${name}" non trovato. Supplier: ${data.suppliers.join(", ")}`);
  fail(`supplier "${name}" ambiguo: ${partial.join(", ")}`);
}

function findItemIndex(data, name, supplierOpt) {
  if (!name) fail("specifica il nome dell'item");
  const sup = supplierOpt ? findSupplier(data, supplierOpt) : null;
  const pool = data.items.map((it, i) => ({ it, i })).filter(x => !sup || x.it.supplier === sup);
  const n = lc(name);
  let hits = pool.filter(x => x.it.item.toLowerCase() === n);
  if (!hits.length) hits = pool.filter(x => x.it.item.toLowerCase().includes(n));
  if (!hits.length) {
    const words = n.split(" ").filter(Boolean);
    hits = pool.filter(x => words.every(w => x.it.item.toLowerCase().includes(w)));
  }
  if (hits.length === 1) return hits[0].i;
  if (!hits.length) fail(`item "${name}" non trovato${sup ? ` per ${sup}` : ""}. Usa "list --search" per cercarlo.`);
  fail(`item "${name}" ambiguo, usa --supplier:\n  ` + hits.map(x => `${x.it.item} (${x.it.supplier})`).join("\n  "));
}

function describe(it) {
  const toOrder = Core.calcToOrder(it);
  return `${it.item} [${it.supplier} · ${it.category}] stock ${it.stock}/${it.par} ${it.unit}` +
    ` · prezzo ${it.price.toFixed(2)}` + (toOrder ? ` · DA ORDINARE ${toOrder}` : " · ok") +
    (it.note ? ` · nota: ${it.note}` : "");
}

// ---------------- modifiche ----------------
function applyChanges(data, idx, changes) {
  const it = data.items[idx];
  const before = describe(it);
  for (const [field, rawVal] of Object.entries(changes)) {
    const val = String(rawVal);
    switch (field) {
      case "stock": case "par": {
        const rel = /^[+-]\d/.test(val);
        const n = Number(val.replace(",", "."));
        if (!Number.isFinite(n)) fail(`${field}: "${val}" non è un numero`);
        it[field] = Math.max(0, rel ? it[field] + n : n);
        break;
      }
      case "price": {
        const n = Number(val.replace(",", "."));
        if (!Number.isFinite(n) || n < 0) fail(`price: "${val}" non valido`);
        it.price = Math.round(n * 100) / 100;
        break;
      }
      case "note": it.note = val; break;
      case "unit": case "category": it[field] = Core.clean(val) || it[field]; break;
      case "item": case "name": {
        const nn = Core.clean(val);
        if (!nn) fail("il nome non può essere vuoto");
        it.item = nn; break;
      }
      case "supplier": {
        const s = Core.clean(val);
        if (!s) fail("supplier vuoto");
        const existing = data.suppliers.find(x => x.toLowerCase() === s.toLowerCase());
        it.supplier = existing || s;
        if (!existing) data.suppliers = [...data.suppliers, s].sort((a, b) => a.localeCompare(b));
        break;
      }
      default: fail(`campo sconosciuto "${field}" (validi: stock, par, price, note, unit, category, item, supplier)`);
    }
  }
  return `${before}\n  → ${describe(it)}`;
}

function parseAssignments(list) {
  const changes = {};
  for (const a of list) {
    const m = a.match(/^([a-zA-Z]+)=(.*)$/s);
    if (!m) fail(`"${a}" non è nel formato campo=valore`);
    changes[m[1].toLowerCase()] = m[2];
  }
  if (!Object.keys(changes).length) fail("nessuna modifica (es. stock=3 par=6)");
  return changes;
}

// ---------------- comandi ----------------
const { pos, opt } = parseArgs(process.argv.slice(2));
const cmd = pos.shift();

switch (cmd) {
  case undefined: case "help": case "-h": case "--help":
    console.log(HELP); break;

  case "list": {
    const data = load();
    const sup = opt.supplier ? findSupplier(data, opt.supplier) : null;
    const q = opt.search ? lc(opt.search) : "";
    const items = data.items
      .filter(it => !sup || it.supplier === sup)
      .filter(it => !opt.category || it.category.toLowerCase() === lc(opt.category))
      .filter(it => !opt["to-order"] || Core.calcToOrder(it) > 0)
      .filter(it => !q || `${it.item} ${it.category} ${it.supplier}`.toLowerCase().includes(q))
      .sort((a, b) => (a.supplier + a.item).localeCompare(b.supplier + b.item));
    if (opt.json) { console.log(JSON.stringify(items.map(it => ({ ...it, toOrder: Core.calcToOrder(it) })), null, 2)); break; }
    if (!items.length) { console.log("Nessun item."); break; }
    items.forEach(it => console.log("- " + describe(it)));
    console.log(`\n${items.length} item · ${items.filter(it => Core.calcToOrder(it) > 0).length} da ordinare`);
    break;
  }

  case "show": {
    const data = load();
    const it = data.items[findItemIndex(data, pos.join(" "), opt.supplier)];
    console.log(JSON.stringify({ ...it, toOrder: Core.calcToOrder(it) }, null, 2));
    break;
  }

  case "suppliers": {
    const data = load();
    for (const s of data.suppliers) {
      const its = data.items.filter(it => it.supplier === s);
      console.log(`- ${s}: ${its.length} item, ${its.filter(it => Core.calcToOrder(it) > 0).length} da ordinare`);
    }
    break;
  }

  case "order": {
    const data = load();
    const sup = opt.supplier ? findSupplier(data, opt.supplier) : null;
    if (opt.json) {
      const o = Core.buildOrder(data);
      if (sup) o.suppliers = o.suppliers.filter(g => g.supplier === sup);
      console.log(JSON.stringify(o, null, 2));
    } else console.log(Core.orderText(data, { supplier: sup }));
    break;
  }

  case "validate": {
    let raw;
    try { raw = JSON.parse(readFileSync(DATA_FILE, "utf8")); }
    catch (e) { fail(`JSON non valido: ${e.message}`); }
    const errors = Core.validateData(raw);
    if (errors.length) { console.error("Dati NON validi:\n  " + errors.join("\n  ")); process.exit(1); }
    console.log(`OK — ${raw.items.length} item, ${raw.suppliers.length} supplier`);
    break;
  }

  case "set": {
    const data = load();
    const assign = pos.filter(p => /^[a-zA-Z]+=/.test(p));
    const name = pos.filter(p => !/^[a-zA-Z]+=/.test(p)).join(" ");
    const idx = findItemIndex(data, name, opt.supplier);
    const summary = applyChanges(data, idx, parseAssignments(assign));
    const it = data.items[idx];
    if (data.items.some((x, i) => i !== idx && x.supplier === it.supplier && lc(x.item) === lc(it.item)))
      fail(`esiste già "${it.item}" per ${it.supplier}`);
    save(data, opt, "Aggiornato: " + summary);
    break;
  }

  case "set-many": {
    if (!opt.file) fail("usa --file percorso.json");
    let list;
    try { list = JSON.parse(readFileSync(resolve(process.cwd(), opt.file), "utf8")); }
    catch (e) { fail(`file modifiche non leggibile: ${e.message}`); }
    if (!Array.isArray(list)) fail("il file deve contenere un array");
    const data = load();
    const out = list.map(entry => {
      const { item, supplier, ...changes } = entry;
      const idx = findItemIndex(data, item, supplier);
      return applyChanges(data, idx, changes);
    });
    save(data, opt, `Aggiornati ${out.length} item:\n` + out.map(s => "- " + s).join("\n"));
    break;
  }

  case "add-item": {
    const data = load();
    const [supName, ...rest] = pos;
    const name = Core.clean(rest.join(" "));
    if (!supName || !name) fail('uso: add-item <supplier> <nome> [--category Wine] [--unit bt] [--price 0] [--par 0]');
    const existing = data.suppliers.find(s => s.toLowerCase() === lc(supName));
    if (!existing && !opt["new-supplier"])
      fail(`supplier "${supName}" non esiste. Crealo con add-supplier, oppure aggiungi --new-supplier`);
    const supplier = existing || Core.clean(supName);
    if (!existing) data.suppliers = [...data.suppliers, supplier].sort((a, b) => a.localeCompare(b));
    if (data.items.some(x => x.supplier === supplier && lc(x.item) === lc(name)))
      fail(`"${name}" esiste già per ${supplier}`);
    const it = Core.normalizeItem({
      supplier, item: name, category: opt.category, unit: opt.unit,
      price: opt.price, par: opt.par, stock: opt.stock, note: opt.note
    });
    data.items.push(it);
    save(data, opt, "Aggiunto: " + describe(it));
    break;
  }

  case "remove-item": {
    const data = load();
    const idx = findItemIndex(data, pos.join(" "), opt.supplier);
    const [it] = data.items.splice(idx, 1);
    save(data, opt, "Eliminato: " + describe(it));
    break;
  }

  case "add-supplier": {
    const data = load();
    const name = Core.clean(pos.join(" "));
    if (!name) fail("specifica il nome");
    if (data.suppliers.some(s => s.toLowerCase() === name.toLowerCase())) fail(`"${name}" esiste già`);
    data.suppliers = [...data.suppliers, name].sort((a, b) => a.localeCompare(b));
    save(data, opt, `Supplier aggiunto: ${name}`);
    break;
  }

  case "rename-supplier": {
    const data = load();
    if (pos.length !== 2) fail('uso: rename-supplier "Vecchio" "Nuovo" (metti i nomi tra virgolette)');
    const oldName = findSupplier(data, pos[0]);
    const newName = Core.clean(pos[1]);
    if (data.suppliers.some(s => s !== oldName && s.toLowerCase() === newName.toLowerCase())) fail(`"${newName}" esiste già`);
    data.suppliers = data.suppliers.map(s => s === oldName ? newName : s).sort((a, b) => a.localeCompare(b));
    data.items.forEach(it => { if (it.supplier === oldName) it.supplier = newName; });
    save(data, opt, `Supplier rinominato: ${oldName} → ${newName}`);
    break;
  }

  case "remove-supplier": {
    const data = load();
    const name = findSupplier(data, pos.join(" "));
    const count = data.items.filter(it => it.supplier === name).length;
    if (!opt.yes) fail(`eliminerebbe "${name}" e ${count} item. Ripeti con --yes per confermare.`);
    data.items = data.items.filter(it => it.supplier !== name);
    data.suppliers = data.suppliers.filter(s => s !== name);
    save(data, opt, `Supplier eliminato: ${name} (${count} item rimossi)`);
    break;
  }

  case "reset-stock": {
    const data = load();
    const sup = opt.supplier ? findSupplier(data, opt.supplier) : null;
    let n = 0;
    data.items.forEach(it => { if (!sup || it.supplier === sup) { it.stock = 0; n++; } });
    save(data, opt, `Stock azzerato per ${n} item${sup ? ` di ${sup}` : ""}`);
    break;
  }

  case "set-currency": {
    const data = load();
    const c = Core.clean(pos[0]);
    if (!c) fail("specifica il simbolo, es. A$");
    data.currency = c;
    save(data, opt, `Valuta: ${c}`);
    break;
  }

  default:
    fail(`comando sconosciuto "${cmd}". Usa: node scripts/orders.mjs help`);
}
