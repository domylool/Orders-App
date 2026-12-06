/*
 * orders-core.js — logica condivisa tra l'app (browser) e la CLI (Node).
 *
 * Unica fonte di verità per: formato dati, normalizzazione, calcolo
 * "da ordinare" e testo dell'ordine. Se cambi una regola, cambiala qui:
 * app e agenti AI (Copilot / Claude) useranno automaticamente la stessa.
 *
 * Formato file dati (data/orders.json):
 * {
 *   "version": 1,
 *   "updatedAt": "2026-12-06T02:00:00.000Z",   // ISO, aggiornato a ogni modifica
 *   "currency": "A$",
 *   "suppliers": ["Arquilla", ...],
 *   "items": [
 *     { "supplier": "Arquilla", "category": "Wine", "item": "Soave",
 *       "unit": "bt", "price": 0, "stock": 0, "par": 0, "note": "" }
 *   ]
 * }
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.OrdersCore = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const DATA_VERSION = 1;
  const DEFAULT_CURRENCY = "A$";

  function clean(s) { return String(s ?? "").trim().replace(/\s+/g, " "); }
  function uniq(arr) { return Array.from(new Set(arr)); }
  function sortAlpha(arr) { return arr.slice().sort((a, b) => a.localeCompare(b)); }

  function nonNeg(v) {
    const n = Number(String(v ?? "").replace(",", "."));
    return Number.isFinite(n) && n >= 0 ? n : 0;
  }

  function normalizeItem(it) {
    return {
      supplier: clean(it.supplier),
      category: clean(it.category || "Wine") || "Wine",
      item: clean(it.item),
      unit: clean(it.unit || "bt") || "bt",
      price: Math.round(nonNeg(it.price) * 100) / 100,
      stock: nonNeg(it.stock),
      par: nonNeg(it.par),
      note: String(it.note ?? "")
    };
  }

  /** Normalizza qualsiasi oggetto dati (vecchio o nuovo formato). */
  function normalizeData(raw) {
    const items = (Array.isArray(raw?.items) ? raw.items : [])
      .map(normalizeItem)
      .filter(it => it.supplier && it.item);

    let suppliers = (Array.isArray(raw?.suppliers) ? raw.suppliers : []).map(clean).filter(Boolean);
    suppliers = uniq([...suppliers, ...items.map(x => x.supplier)]);

    return {
      version: DATA_VERSION,
      updatedAt: typeof raw?.updatedAt === "string" ? raw.updatedAt : null,
      currency: clean(raw?.currency) || DEFAULT_CURRENCY,
      suppliers: sortAlpha(suppliers),
      items
    };
  }

  /** Controlla la coerenza dei dati. Ritorna un array di errori (vuoto = ok). */
  function validateData(data) {
    const errors = [];
    if (!data || typeof data !== "object") return ["Dati mancanti o non validi"];
    if (!Array.isArray(data.items)) errors.push("'items' deve essere un array");
    if (!Array.isArray(data.suppliers)) errors.push("'suppliers' deve essere un array");
    if (errors.length) return errors;

    const seen = new Set();
    data.items.forEach((it, i) => {
      const where = `items[${i}] (${it.item || "?"})`;
      if (!clean(it.supplier)) errors.push(`${where}: supplier mancante`);
      if (!clean(it.item)) errors.push(`${where}: nome item mancante`);
      for (const f of ["price", "stock", "par"]) {
        if (typeof it[f] !== "number" || !Number.isFinite(it[f]) || it[f] < 0)
          errors.push(`${where}: '${f}' deve essere un numero >= 0`);
      }
      if (it.supplier && !data.suppliers.includes(it.supplier))
        errors.push(`${where}: supplier "${it.supplier}" non presente in 'suppliers'`);
      const key = `${clean(it.supplier).toLowerCase()}|${clean(it.item).toLowerCase()}`;
      if (seen.has(key)) errors.push(`${where}: duplicato (stesso supplier + nome)`);
      seen.add(key);
    });
    return errors;
  }

  function calcToOrder(it) {
    return Math.max(0, (Number(it.par) || 0) - (Number(it.stock) || 0));
  }

  /** Righe d'ordine raggruppate per supplier, con totali. */
  function buildOrder(data) {
    const rows = data.items
      .map(it => {
        const qty = calcToOrder(it);
        if (qty <= 0) return null;
        const price = nonNeg(it.price);
        return { ...it, qty, price, lineTotal: qty * price };
      })
      .filter(Boolean)
      .sort((a, b) => (a.supplier + a.item).localeCompare(b.supplier + b.item));

    const groups = new Map();
    for (const r of rows) {
      if (!groups.has(r.supplier)) groups.set(r.supplier, []);
      groups.get(r.supplier).push(r);
    }
    const suppliers = [...groups.entries()].map(([supplier, lines]) => ({
      supplier,
      lines,
      total: lines.reduce((s, l) => s + l.lineTotal, 0)
    }));
    return { suppliers, grandTotal: suppliers.reduce((s, g) => s + g.total, 0) };
  }

  /** Testo pronto per WhatsApp / email (stesso formato di sempre). */
  function orderText(data, opts = {}) {
    const cur = data.currency || DEFAULT_CURRENCY;
    let { suppliers, grandTotal } = buildOrder(data);
    if (opts.supplier) {
      const s = opts.supplier.toLowerCase();
      suppliers = suppliers.filter(g => g.supplier.toLowerCase() === s);
      grandTotal = suppliers.reduce((t, g) => t + g.total, 0);
    }
    if (!suppliers.length) return "Niente da ordinare ✅";

    let out = "";
    for (const g of suppliers) {
      out += `${g.supplier}\n`;
      for (const r of g.lines) {
        const priceTxt = `${cur}${r.price.toFixed(2)}`;
        const lineTxt = r.price > 0 ? ` = ${cur}${r.lineTotal.toFixed(2)}` : "";
        out += `- ${r.item}: ${r.qty} ${r.unit} x ${priceTxt}${lineTxt}${r.note ? ` (${r.note})` : ""}\n`;
      }
      out += `Totale ${g.supplier}: ${cur}${g.total.toFixed(2)}\n\n`;
    }
    if (suppliers.length > 1 || !opts.supplier) out += `TOTALE GENERALE: ${cur}${grandTotal.toFixed(2)}`;
    return out.trim();
  }

  /** Solo la parte dei dati da salvare/sincronizzare (senza stato UI). */
  function dataOnly(state) {
    return {
      version: DATA_VERSION,
      updatedAt: state.updatedAt || null,
      currency: state.currency || DEFAULT_CURRENCY,
      suppliers: state.suppliers,
      items: state.items
    };
  }

  /** Impronta del contenuto (ignora updatedAt) per capire se qualcosa è cambiato. */
  function fingerprint(data) {
    return JSON.stringify({ c: data.currency, s: data.suppliers, i: data.items });
  }

  function serialize(data) {
    return JSON.stringify(dataOnly(data), null, 2) + "\n";
  }

  const ITEM_FIELDS = ["supplier", "category", "item", "unit", "price", "stock", "par", "note"];
  function itemKey(it) { return `${clean(it.supplier).toLowerCase()}|${clean(it.item).toLowerCase()}`; }
  function sameItem(a, b) { return ITEM_FIELDS.every(f => a[f] === b[f]); }

  /**
   * Unione a tre vie tra due versioni modificate in parallelo
   * (es. telefono e Copilot/Claude tra una sincronizzazione e l'altra).
   *   base   = ultima versione sincronizzata (punto di partenza comune, può mancare)
   *   local  = versione del telefono
   *   remote = versione su GitHub
   * Le modifiche di entrambi i lati vengono tenute, item per item e campo per
   * campo. Solo se lo STESSO campo dello STESSO item è cambiato da entrambe le
   * parti vince `remoteWins ? remote : local`. Un item eliminato da una parte e
   * modificato dall'altra viene tenuto (meglio un item in più che un dato perso).
   */
  function merge3(base, local, remote, remoteWins) {
    const o = normalizeData(base || {}), l = normalizeData(local), r = normalizeData(remote);
    const oMap = new Map(o.items.map(it => [itemKey(it), it]));
    const lMap = new Map(l.items.map(it => [itemKey(it), it]));
    const rMap = new Map(r.items.map(it => [itemKey(it), it]));
    const hasBase = !!base;

    const pick = (lv, rv, ov, known) => {
      if (lv === rv) return lv;
      if (known && lv === ov) return rv;   // cambiato solo su GitHub
      if (known && rv === ov) return lv;   // cambiato solo sul telefono
      return remoteWins ? rv : lv;         // cambiato da entrambi
    };

    const items = [];
    const keys = uniq([...lMap.keys(), ...rMap.keys()]);
    for (const k of keys) {
      const li = lMap.get(k), ri = rMap.get(k), oi = oMap.get(k);
      if (li && ri) {
        const m = {};
        for (const f of ITEM_FIELDS) m[f] = pick(li[f], ri[f], oi && oi[f], !!oi);
        items.push(m);
      } else {
        const only = li || ri;
        // presente da una parte sola: se c'era nella base e non è stato toccato,
        // vuol dire che l'altra parte l'ha eliminato → lo elimino.
        if (oi && sameItem(only, oi)) continue;
        items.push(only);
      }
    }

    const oSup = new Set(o.suppliers), lSup = new Set(l.suppliers), rSup = new Set(r.suppliers);
    const suppliers = uniq([...l.suppliers, ...r.suppliers]).filter(s => {
      if (lSup.has(s) && rSup.has(s)) return true;
      return !(hasBase && oSup.has(s)); // aggiunto da una parte → tengo; eliminato dall'altra → tolgo
    });

    const currency = hasBase && l.currency === o.currency ? r.currency
      : hasBase && r.currency === o.currency ? l.currency
      : (remoteWins ? r.currency : l.currency);

    // normalizeData rimette i supplier ancora usati da qualche item
    return normalizeData({ currency, suppliers, items, updatedAt: null });
  }

  return {
    DATA_VERSION, DEFAULT_CURRENCY,
    clean, nonNeg, normalizeItem, normalizeData, validateData,
    calcToOrder, buildOrder, orderText, dataOnly, fingerprint, serialize,
    itemKey, merge3
  };
});
