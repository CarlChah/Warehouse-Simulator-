/* Which column is which? Every system names the columns of its exports in its own way: "Order - Number", "ordnum", "Lineitem sku",
   "Pl. Gds Mvmnt Date". This finds the order number, item, quantity, ship date, unit and carrier in an export of orders, and the row
   the table starts on when a report has a title above it. Names come first; the values then have to look the part.
   Pure functions, also used by the page to fill in the form where a person can point at the columns. */
const WHS_COLUMNS = (() => {
  const U = (typeof UPLOAD_CHECK !== 'undefined') ? UPLOAD_CHECK : require('../../shared/validate.js');
  const key = h => U.norm(h).replace(/ /g, '');   // "Order - Number", "order_number" and "OrderNumber" are the same name
  const NUM = '(number|numbers|no|nbr|num|nr|id|code|cod|key|name|ref|reference)', QTY = '(qty|quantity|qnty|cases|cartons|units|eaches|pieces|pcs)', DAY = '(date|on|at|dttm|dt|dte|datetime|day|time|timestamp)', WHEN = '(actual|act|planned|plan|pl|scheduled|sched|requested|req|promised|promise|expected|estimated|est|latest|late|earliest|early|target|confirmed)';
  const re = s => new RegExp('^' + s + '$');
  // best first. Tested on key(header).
  const WORDS = {
    no: [re(`(sales|customer|web|outbound|warehouse|shop)?(order|ord|so)(number|no|nbr|num|nr|id|code|key|name)?`), re(`(distribution|transfer|shipping|outbound)?(order|delivery|do|to|dn)${NUM}?`), re(`(pick)?(ticket|list|slip)${NUM}?`), re(`shipment${NUM}?`),
      re(`(document|doc|reference|ref|transaction|trans|invoice)${NUM}?`), re(`(customer)?(purchaseorder|po)${NUM}?`), /^(vbeln|n?o?(numero)?(de)?(la)?commande|(numero)?(de)?pedido|(numero)?(de)?orden|(auftrags?|bestell|liefer)(nummer|nr)|auftrag|bestellung|lieferung|ordernummer)$/],
    sku: [/^(item|product|material|article|part|variant|lineitem|line|seller|merchant|inventory|stock)?sku(number|no|nbr|num|id|code)?$/, re(`(item|product|prod|material|matl|mat|article|art|part|prt|stock|style|inventory|goods)(number|no|nbr|num|nr|id|code|cod|key)`), /^(item|product|material|article|part|stockkeepingunit)$/,
      /^(matnr|codearticle|articulo|codigo|codigodearticulo|artikel|artikelnummer|artikelnr|produit|codeproduit|varenummer)$/, /^(item|product)name$/, /^(upc|ean|gtin|barcode|asin)(code|number|13|12)?$/],
    qty: [re(QTY), re(`(orig|original|total)?(order|ordered|ord|requested|req)${QTY}`), re(`${QTY}(ordered|requested|order)`), re(`(total|actual|act)?(ship|shipped|shp|delivered|delivery|fulfilled|picked|allocated|confirmed|invoiced)${QTY}`), re(`${QTY}(shipped|delivered|fulfilled|picked|allocated|purchased|sold|confirmed|invoiced)`),
      re(`(order)?(lineitem|item|line|sales|sold|purchased)${QTY}`), /^(quantite|qte|cantidad|(liefer|bestell|auftrags)?menge|anzahl|antal|kwmeng|lfimg)(commandee|expediee|pedida)?$/],
    uom: [/^(qty|quantity|order|ordered|sales|selling|sell|ship|base|item|stock|pick)?(uom|um|unit|unitofmeasure|unitofmeasurement|unitmeasure)(code|cod|name)?$/, /^(vrkme|meins|unite|unidad|einheit)$/],
    date: [re(`${WHEN}?(ship|shipping|shipped|shipment|shp|dispatch|dispatched|despatch|departure|goodsissue|gi|pgi|gdsmvmnt|goodsmovement|fulfilled|fulfillment)${DAY}`), re(`date(ship|shipped|scheduled|dispatched|fulfilled|issued)(date)?`), re(`${WHEN}?(delivery|deliver)${DAY}`), re(`${WHEN}(date|by)`), /^(mustreleaseby|releaseby|needby|needbydate|due|duedate|dateduet?|required|requireddate|requiredby|daterequired|datepromised|releasedate|pickdate|wavedate)$/,
      /^(datedexpedition|dateexpedition|datelivraison|fechadeenvio|fechaenvio|lieferdatum|versanddatum|wadat|wadatist|verzenddatum)$/, re(`(order|ordered|created|creation|purchase|document|doc|posting|transaction|trans|invoice|entered|entry)${DAY}`), re('date(order|ordered|created|entered)(date)?'), /^(date|day|datum|fecha)$/],
    route: [/^(shipped|ship)?via$/, /^(shipping|ship|freight)?(carrier|scac|car)(name|code|cod|id|scac)?$/, /^carrier(carrier|service)?(selected|requested)$/, /^route(name|code|id|no|number)?$/, /^(requested)?(ship|shipping|shipment|delivery|freight|transport)?(method|mode|service|servicelevel|type)$/, /^(modeofdelivery|servicelevel|transporteur|transportista|spediteur|versandart|(nameof)?forwardingagent(name)?|freightforwarder|hauler|haulier|truckingcompany|departure|loadnumber|loadid|load|trailer)$/],
  };
  // more like orders than like a list of items: some column holds calendar days, or no column has a value of its own on every row
  const lines = t => { const R = t.rows.slice(0, 300); return t.headers.some(h => LOOKS.date(R, h)) || (R.length > 5 && !t.headers.some(h => new Set(R.map(r => String(r[h]))).size === R.length)); };
  // online shops write the order number under "Name", next to columns such as "Lineitem sku"
  const shop = hs => hs.some(h => /^lineitem/.test(key(h))), wordsOf = (k, hs) => k === 'no' && shop(hs) ? [...WORDS.no, /^name$/] : WORDS[k] || [];
  const some = (rows, h, ok) => { let n = 0, y = 0; for (const r of rows) { const v = r[h]; if (U.blank(v)) continue; n++; if (ok(v)) y++; if (n >= 200) break; } return n > 0 && y >= 0.7 * n; };
  const LOOKS = {
    no: (rows, h) => some(rows, h, v => String(v).trim().length <= 60), sku: (rows, h) => some(rows, h, v => String(v).trim().length <= 60 && !(/[-\/:]/.test(String(v)) && U.date(v))), qty: (rows, h) => some(rows, h, v => Number.isFinite(U.num(v))),
    uom: (rows, h) => some(rows, h, v => !Number.isFinite(U.num(v)) && String(v).trim().length <= 20), date: (rows, h) => some(rows, h, v => !!U.date(v)), route: (rows, h) => some(rows, h, v => String(v).trim().length <= 60),
  };
  /* spec: the columns wanted, as in simdata.js. The template's own names and their aliases win; after that the words above, for the columns
     still open. Returns { key: header }. */
  function guess(t, spec) {
    const hs = t.headers.filter(h => U.norm(h)), map = {}, used = new Set(), take = (k, h) => { map[k] = h; used.add(h); }, hit = a => hs.find(h => !used.has(h) && (a instanceof RegExp ? a.test(U.norm(h)) : U.norm(h) === U.norm(a)));
    const byName = c => { let h = hit(c.label); if (!h) for (const a of c.aliases || []) { h = hit(a); if (h) break; } if (h) take(c.key, h); };
    for (const c of spec) if (!c.extra) byName(c);
    for (const c of spec) { if (map[c.key] || c.extra) continue; for (const w of wordsOf(c.key, hs)) { const h = hs.find(h => !used.has(h) && w.test(key(h)) && LOOKS[c.key](t.rows, h)); if (h) { take(c.key, h); break; } } }
    // no name says "ship date", but a column is full of dates: the one with the latest days, because an order ships after it is placed
    if (!map.date && spec.some(c => c.key === 'date')) {
      const late = h => { let n = 0, s = 0; for (const r of t.rows.slice(0, 200)) { const d = U.date(r[h]); if (d) { n++; s += Date.parse(d); } } return s / n; }, L = hs.filter(h => !used.has(h) && some(t.rows, h, v => typeof v === 'string' && /[-\/. ]/.test(v.trim()) && U.date(v))).sort((a, b) => late(b) - late(a));
      if (L.length) take('date', L[0]);
    }
    for (const c of spec) if (c.extra) byName(c);   // what is left over: names that could also have been the item's code
    return map;
  }
  /* A file in the European style writes 12,000 for twelve. Nobody orders whole thousands on nearly every line, so a column full of them is that. */
  const commas = values => { let n = 0, y = 0; for (const v of values) { if (typeof v !== 'string' || !v.trim()) continue; n++; if (/^\s*-?\d{1,6},\d{3}\s*$/.test(v)) y++; } return n > 0 && y >= 0.9 * n; };
  // shops sell single units: no unit column, and a quantity named the way their exports do
  const unitOf = map => map.uom || !map.qty ? null : /^(order)?(lineitem|item)(qty|quantity)$|purchased|sold|^(units|eaches|pieces|pcs)|(units|eaches|pieces|pcs)$/.test(key(map.qty)) ? 'each' : 'case';
  // how many of these columns a row of cells names
  const named = (cells, spec) => { const hs = cells.map(c => typeof c === 'string' ? c.trim() : '').filter(h => U.norm(h)); return spec.filter(c => hs.some(h => [c.label, ...(c.aliases || [])].some(a => a instanceof RegExp ? a.test(U.norm(h)) : U.norm(a) === U.norm(h)) || wordsOf(c.key, hs).some(w => w.test(key(h))))).length; };
  /* A report often has its title, the company and the dates above the table. grid: rows of cells as they are in the file. Gives back the table
     that starts at the row naming the most columns, when that is clearly not the first. */
  function table(t, specs) {
    const G = t.grid; if (!G || G.length < 2) return t; const score = r => Math.max(...specs.map(s => named([...(r || [])], s))), first = score(G[0]); if (first >= 3) return t;
    let at = 0, best = first; for (let i = 1; i < Math.min(30, G.length - 1); i++) { const n = score(G[i]); if (n > best) { best = n; at = i; } } if (!at || best < 2 || (best < 3 && G[0].filter(v => !U.blank(v)).length > 2)) return t;
    const headers = G[at].map(h => h == null ? '' : String(h).trim()); return { ...t, headers: headers.filter(Boolean), rows: G.slice(at + 1).filter(r => r && r.some(v => !U.blank(v))).map(r => { const o = {}; headers.forEach((h, j) => { if (h && !(h in o)) o[h] = r[j] === undefined ? null : r[j]; }); return o; }), above: at };
  }
  /* 03/11/2026 is March in one country and November in another. One value with a first number over 12 settles it for the whole column; when none has,
     the reading that keeps the days closer together wins, because an export covers weeks and not the third of every month. */
  function dayFirst(values) {
    const P = []; let a = 0, b = 0, dot = 0; for (const v of values) { const m = typeof v === 'string' && /^\s*(\d{1,2})([-\/.])(\d{1,2})[-\/.](\d{2,4})/.exec(v); if (!m) continue; if (+m[1] > 12) a++; if (+m[3] > 12) b++; if (m[2] === '.') dot++; P.push([+m[1], +m[3], +m[4]]); }
    if (!P.length || (a && b)) return false; if (a) return true; if (b) return false; if (dot) return true;
    const span = f => { const T = P.map(f); return Math.max(...T.slice(0, 5000)) - Math.min(...T.slice(0, 5000)); }; return span(([d, m, y]) => Date.UTC(y, m - 1, d)) < span(([m, d, y]) => Date.UTC(y, m - 1, d));
  }
  return { key, guess, unitOf, table, dayFirst, commas, lines };
})();
if (typeof module !== 'undefined') module.exports = WHS_COLUMNS;
