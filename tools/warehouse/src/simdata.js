/* Warehouse Simulator data: the built-in sample (a generic consumer-goods distributor), the Excel/CSV template,
   and the reader that checks an uploaded copy and explains every problem. Needs UPLOAD_CHECK (tools/shared/validate.js). */
const WHS_SIMDATA = (() => {
  const U = (typeof UPLOAD_CHECK !== 'undefined') ? UPLOAD_CHECK : require('../../shared/validate.js'), C = (typeof WHS_COLUMNS !== 'undefined') ? WHS_COLUMNS : require('./columns.js');
  const pad = n => String(n).padStart(2, '0');
  const hhmm = m => pad(Math.floor(m / 60) % 24) + ':' + pad(Math.round(m) % 60);
  const R32 = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

  /* ---------- the levers, as they appear in the Settings sheet and on the page ---------- */
  // key, label, unit, min, max, default, kind ('num' | 'pct' | 'time' | 'bool' | 'choice'), choices
  const SETTINGS = [
    ['scenario', 'Storage layout', '', null, null, 'single', 'choice', ['single', 'double', 'rows', 'dense']],
    ['rowsS', 'Single-deep rack rows (your own mix)', 'rows', 0, 120, 0, 'num'],
    ['rowsD', 'Double-deep rack rows (your own mix)', 'rows', 0, 120, 0, 'num'],
    ['deepShare', 'Push-back 3-4 deep share (high-density layout)', '%', 10, 60, 30, 'pct'],
    ['width', 'Building width', 'ft', 220, 800, 380, 'num'],
    ['depth', 'Building depth', 'ft', 180, 480, 280, 'num'],
    ['clear', 'Clear height', 'ft', 20, 40, 32, 'num'],
    ['pitch', 'Level height (beam to beam)', 'in', 48, 84, 58, 'num'],
    ['nIn', 'Inbound doors', 'doors', 1, 14, 3, 'num'],
    ['nOut', 'Outbound doors', 'doors', 1, 20, 4, 'num'],
    ['stalls', 'Yard stalls', 'stalls', 0, 20, 6, 'num'],
    ['wrappers', 'Stretch wrappers', 'wrappers', 1, 4, 2, 'num'],
    ['receivers', 'Receivers', 'people', 1, 14, 3, 'num'],
    ['forklifts', 'Reach-truck drivers', 'people', 1, 24, 4, 'num'],
    ['pickers', 'Pickers', 'people', 1, 80, 13, 'num'],
    ['shippers', 'Shippers / loaders', 'people', 1, 16, 4, 'num'],
    ['shiftStart', 'Shift start', 'HH:MM', 240, 720, 360, 'time'],
    ['shiftEnd', 'Shift end', 'HH:MM', 600, 1439, 870, 'time'],
    ['early', 'Overtime before the shift', 'min', 0, 120, 0, 'num'],
    ['later', 'Outbound trucks leave later by', 'min', 0, 60, 0, 'num'],
    ['breaks', 'Breaks and lunch', 'yes/no', null, null, true, 'bool'],
    ['lpo', 'Lines per order', 'lines', 1, 60, 30, 'num'],
    ['mult', 'Volume vs your data', 'x', 0.5, 3, 1, 'num'],
    ['pickMethod', 'Picking method', '', null, null, 'batch', 'choice', ['single', 'batch', 'zone', 'wave']],
    ['tripMax', 'Most orders on one picked pallet', 'orders', 1, 40, 4, 'num'],
    ['palTrip', 'Pallets per pick trip', 'pallets', 1, 2, 1, 'num'],
    ['zones', 'Pick zones (zone picking)', 'zones', 2, 8, 3, 'num'],
    ['waveMin', 'Time between waves (wave picking)', 'min', 15, 240, 90, 'num'],
    ['route', 'Walking route', '', null, null, 'sshape', 'choice', ['sshape', 'return', 'gap', 'best']],
    ['placement', 'Product placement', '', null, null, 'today', 'choice', ['today', 'velocity', 'family', 'smart', 'random']],
    ['putRule', 'Putaway starts after', '', null, null, 'receipt', 'choice', ['receipt', 'pallet']],
    ['battery', 'Reach-truck batteries', '', null, null, 'lead', 'choice', ['lead', 'lithium']],
    ['absentP', 'Crew calling in sick', '%', 0, 40, 0, 'pct'],
    ['newP', 'New hires and temps', '%', 0, 60, 0, 'pct'],
    ['paceP', 'Picker pace vs the standard times', '%', 50, 150, 100, 'pct'],
    ['paceF', 'Reach-truck pace vs the standard times', '%', 50, 150, 100, 'pct'],
    ['paceD', 'Dock crew pace vs the standard times', '%', 50, 150, 100, 'pct'],
    ['trouble', 'Surprises during the day', '', null, null, 'none', 'choice', ['none', 'some', 'rough']],
    ['season', 'Day to simulate', '', null, null, 'avg', 'choice', ['avg', 'peak', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']],
    ['peakDay', 'Peak day vs the peak month\'s average day', 'x', 1, 1.6, 1.15, 'num'],
    ['backlog', 'Orders waiting at shift start', '%', 0, 100, 40, 'pct'],
    ['arrSd', 'Truck arrival spread', 'min', 0, 45, 12, 'num'],
    ['lateP', 'Trucks more than 30 min late', '%', 0, 40, 8, 'pct'],
    ['maxPal', 'Max pallets per inbound trailer', 'pallets', 6, 30, 26, 'num'],
    ['maxOut', 'Max pallets per outbound trailer', 'pallets', 6, 30, 26, 'num'],
  ];
  const DEFAULTS = { ...Object.fromEntries(SETTINGS.map(s => [s[0], s[5]])), orderDay: null };   // orderDay: a ship date from the Orders sheet to replay; null = a day made from the averages
  // outbound trailers, one row per departure (store routes on the own fleet, LTL pickups); cut-offs in minutes after midnight
  const CARRIERS = [
    ['Store route N1', 'Own fleet', 510, 0.074], ['Store route E1', 'Own fleet', 535, 0.074], ['LTL Express AM', 'LTL carrier', 560, 0.062], ['Store route S1', 'Own fleet', 585, 0.074],
    ['Store route W1', 'Own fleet', 615, 0.074], ['Store route N2', 'Own fleet', 640, 0.074], ['Store route E2', 'Own fleet', 665, 0.074], ['LTL Regional', 'LTL carrier', 690, 0.062],
    ['Store route S2', 'Own fleet', 720, 0.074], ['Store route W2', 'Own fleet', 745, 0.074], ['Store route N3', 'Own fleet', 770, 0.074], ['Store route E3', 'Own fleet', 795, 0.074],
    ['Store route S3', 'Own fleet', 825, 0.074], ['LTL Express PM', 'LTL carrier', 855, 0.062],
  ].map(([name, type, cutoff, share]) => ({ name, type, cutoff, share, arrive: 75 }));
  // inbound appointments on the average day: suppliers book the morning, so trucks bunch between 06:00 and 09:30
  const INBOUND = [[360, 'Coastal Beverage Co.', 26, 'live'], [375, 'Prairie Foods', 24, 'drop'], [405, 'Brightway Household', 22, 'live'], [420, 'Harbor Snacks', 26, 'live'],
    [450, 'Northern Paper Mills', 18, 'live'], [480, 'Evergreen Personal Care', 12, 'live'], [510, 'Coastal Beverage Co.', 26, 'drop'], [540, 'Summit Pet Supply', 20, 'live'],
    [570, 'Prairie Foods', 24, 'live'], [630, 'Brightway Household', 14, 'live'], [690, 'Harbor Snacks', 22, 'live'], [750, 'Northern Paper Mills', 16, 'live']];

  /* ---------- the sample: ~600 SKUs, Pareto demand ---------- */
  const PH = { BEV: 42, SNK: 44, GRO: 43, HHC: 44, PAP: 44, PRC: 40, PET: 44 };   // typical full-pallet height by category, inches
  const WT = { BEV: [18, 40], SNK: [4, 12], GRO: [14, 46], HHC: [12, 44], PAP: [6, 16], PRC: [5, 18], PET: [12, 70] };   // case weight range by category, lb
  const CATS = [
    ['BEV', 'Beverages', 0.18, [60, 96], ['Sparkling water 12 × 355 mL', 'Orange juice 6 × 1.75 L', 'Cola 24 × 355 mL', 'Iced tea 12 × 500 mL', 'Sports drink 24 × 591 mL', 'Spring water 24 × 500 mL', 'Ginger ale 12 × 355 mL', 'Cold brew coffee 12 × 325 mL', 'Kombucha 12 × 414 mL', 'Lemonade 6 × 1.5 L']],
    ['SNK', 'Snacks', 0.16, [40, 72], ['Potato chips 12 × 220 g', 'Tortilla chips 12 × 300 g', 'Pretzels 12 × 454 g', 'Granola bars 12 × 6 ct', 'Mixed nuts 12 × 300 g', 'Popcorn 12 × 3 ct', 'Crackers 12 × 200 g', 'Trail mix 12 × 400 g', 'Rice cakes 12 × 130 g', 'Fruit snacks 12 × 10 ct']],
    ['GRO', 'Dry grocery', 0.2, [48, 90], ['Spaghetti 20 × 900 g', 'Long-grain rice 12 × 2 kg', 'Diced tomatoes 24 × 796 mL', 'Oat cereal 12 × 500 g', 'Peanut butter 12 × 1 kg', 'Black beans 24 × 540 mL', 'Chicken broth 12 × 900 mL', 'Pancake mix 12 × 905 g', 'Canned tuna 48 × 170 g', 'Olive oil 12 × 1 L', 'Ketchup 12 × 1 L', 'Flour 10 × 2.5 kg']],
    ['HHC', 'Household cleaning', 0.14, [30, 60], ['Dish soap 12 × 740 mL', 'Laundry detergent 4 × 4.4 L', 'All-purpose cleaner 12 × 950 mL', 'Glass cleaner 12 × 950 mL', 'Bleach 6 × 3.6 L', 'Dishwasher pods 4 × 62 ct', 'Sponges 24 × 6 ct', 'Trash bags 6 × 40 ct', 'Fabric softener 6 × 2 L', 'Floor cleaner 6 × 1.8 L']],
    ['PAP', 'Paper goods', 0.1, [16, 32], ['Paper towels 6 × 6 rolls', 'Bath tissue 4 × 24 rolls', 'Facial tissue 24 × 160 ct', 'Napkins 12 × 250 ct', 'Paper plates 12 × 50 ct', 'Aluminum foil 24 × 25 ft', 'Plastic wrap 24 × 100 ft', 'Freezer bags 12 × 30 ct']],
    ['PRC', 'Personal care', 0.14, [50, 100], ['Shampoo 12 × 750 mL', 'Toothpaste 24 × 130 mL', 'Body wash 12 × 650 mL', 'Deodorant 24 × 85 g', 'Hand soap 12 × 354 mL', 'Razors 24 × 4 ct', 'Sunscreen 12 × 240 mL', 'Lotion 12 × 400 mL', 'Mouthwash 12 × 1 L', 'Cotton swabs 24 × 500 ct']],
    ['PET', 'Pet supplies', 0.08, [24, 48], ['Dry dog food 4 × 8 kg', 'Cat litter 3 × 12 kg', 'Wet cat food 24 × 156 g', 'Dog treats 12 × 500 g', 'Dry cat food 6 × 3 kg', 'Pet wipes 12 × 80 ct']],
  ];
  function sample() {
    const R = R32(20260214), N = 900, skus = [];
    let k = 0;
    for (const [code, name, share, [c0, c1], items] of CATS) {
      const n = Math.round(N * share);
      for (let i = 0; i < n; i++) {
        const base = items[i % items.length], v = Math.floor(i / items.length);
        const m = /^(.*?)(\s\d+ × .*)$/.exec(base) || [base, base, ''];
        const desc = v ? `${m[1]} ${['Family size', 'Value pack', 'Organic', 'Premium', 'Club pack', 'Light', 'Store brand', 'Select', 'Bulk', 'Original'][(v - 1) % 10]}${m[2]}` : base;
        const cpp = Math.round((c0 + R() * (c1 - c0)) / 2) * 2;
        skus.push({ id: `${code}-${1000 + i * 7 + Math.floor(R() * 7)}`, desc, cat: name, cpp, r: R(), code });
        k++;
      }
    }
    // demand: shuffle into a velocity rank, Pareto lines per day, cases per line around the category's norm
    skus.sort((a, b) => a.r - b.r);
    const lines = skus.map((_, i) => Math.pow(i + 2.5, -0.92)), lsum = lines.reduce((a, b) => a + b, 0), LINES = 3400;
    skus.forEach((s, i) => {
      s.l = +(LINES * lines[i] / lsum).toFixed(3);
      const cpl = Math.max(1, Math.exp(Math.log(s.code === 'PAP' || s.code === 'PET' ? 2.3 : 3.4) + (R() - 0.5) * 0.9));
      s.d = +(s.l * cpl).toFixed(2);
      if (i > 40 && i % 71 === 5) s.d = +(s.l * s.cpp * (0.95 + R() * 0.2)).toFixed(2);   // a few SKUs ordered by the full pallet
      const dos = 18 + R() * 18; s.stock = Math.max(2 + Math.floor(R() * 3), Math.round(s.d * dos / s.cpp));
      s.ptype = s.d / Math.max(s.l, 1e-6) >= 0.75 * s.cpp ? 'Full pallet' : 'Case';
      const upc = /^(\d+) ×/.exec((s.desc.match(/\d+ × .*$/) || [''])[0]);
      if (s.code === 'PRC' && i > 260 && upc) { s.ptype = 'Each'; s.upc = +upc[1]; s.d = +(s.l * (0.25 + R() * 0.35)).toFixed(2); }   // slow personal care: store orders take a few units, not a case
    });
    skus.sort((a, b) => b.l - a.l || a.id.localeCompare(b.id));
    const R2 = R32(20261124); for (const s of skus) s.ph = Math.round(PH[s.code] + (R2() - 0.5) * 12);   // own stream, so heights leave the rest of the sample unchanged
    const R3 = R32(20261125); for (const s of skus) { const [w0, w1] = WT[s.code]; s.wt = Math.round(w0 + R3() * (w1 - w0)); }   // and weights
    // where each one is picked today: sorted by speed a while ago, and demand has moved on since
    const R4 = R32(20261126), F = []; for (let a = 1; a <= 20; a++) for (let b = 1; b <= 48; b++) for (let p = 1; p <= 2; p++) F.push([`${String(a).padStart(2, '0')}-${String(b).padStart(2, '0')}-A${p}`, Math.abs(a - 9.3) * 10 + Math.ceil(b / 2) * 8.5 - (p === 1 ? 4 : 0)]); F.sort((x, y) => x[1] - y[1]);
    skus.map((s, i) => [s, Math.log(i + 2) + 1.1 * (R4() + R4() + R4() - 1.5) + (R4() < 0.12 ? 2 * R4() : 0)]).sort((x, y) => x[1] - y[1]).forEach(([s], i) => { s.loc = F[Math.floor(i * 1.7)][0]; });
    return skus.map(({ id, desc, cat, d, l, cpp, stock, ptype, upc, ph, wt }) => ({ id, desc, cat, d, l, cpp, stock, ptype, upc: upc || null, ph, wt }));
  }

  /* ---------- seasonality: 12 months of flow ---------- */
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const MONL = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONF = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const weekdays = (y, mi) => { let n = 0; const d = new Date(Date.UTC(y, mi, 1)); while (d.getUTCMonth() === mi) { const w = d.getUTCDay(); if (w && w < 6) n++; d.setUTCDate(d.getUTCDate() + 1); } return n; };
  const monLabel = m => m.y ? `${MONL[m.mi]} ${m.y}` : MONL[m.mi];
  // the sample distributor's year: a spring lift, a back-to-school bump and a holiday peak; stock builds ahead of it
  const S_OUT = [0.84, 0.86, 0.95, 0.98, 1.04, 1.08, 1.02, 1.00, 1.03, 1.08, 1.18, 0.94];
  const S_IN = [0.80, 0.90, 0.98, 1.02, 1.07, 1.04, 1.00, 1.02, 1.10, 1.18, 1.03, 0.86];
  const S_INV = [0.90, 0.93, 0.96, 0.99, 1.01, 0.99, 0.98, 1.00, 1.07, 1.17, 1.06, 0.94];
  function sampleMonthly(skus) {
    const D = skus.reduce((a, s) => a + s.d, 0), L = skus.reduce((a, s) => a + s.l, 0), P = skus.reduce((a, s) => a + s.d / s.cpp, 0), S = skus.reduce((a, s) => a + s.stock, 0);
    const out = [];
    for (let k = 0; k < 12; k++) {
      const mi = (11 + k) % 12, y = mi === 11 ? 2025 : 2026, days = weekdays(y, mi);
      out.push({ y, mi, days, out: Math.round(D * S_OUT[mi] * days), lines: Math.round(L * Math.pow(S_OUT[mi], 0.85) * days), inb: Math.round(P * S_IN[mi] * days), inv: Math.round(S * S_INV[mi]) });
    }
    return out;
  }
  // Index every month against the year: flows per working day, stock as the month-end snapshot.
  function season(monthly, key) {
    if (!monthly || monthly.length < 3) return null;
    const days = m => m.days || 21;
    const rate = f => { const ms = monthly.filter(m => m[f] != null); const d = ms.reduce((a, m) => a + days(m), 0); return ms.length && d ? ms.reduce((a, m) => a + m[f], 0) / d : null; };
    const aOut = rate('out'), aLines = rate('lines'), aIn = rate('inb');
    const invs = monthly.filter(m => m.inv != null), aInv = invs.length ? invs.reduce((a, m) => a + m.inv, 0) / invs.length : null;
    const months = monthly.map(m => {
      const iOut = aOut ? m.out / days(m) / aOut : 1;
      return { ...m, key: MON[m.mi], label: monLabel(m), short: MONL[m.mi], rOut: m.out / days(m), rLines: m.lines != null ? m.lines / days(m) : null, rIn: m.inb != null ? m.inb / days(m) : null,
        iOut, iLines: m.lines != null && aLines ? m.lines / days(m) / aLines : iOut, iIn: m.inb != null && aIn ? m.inb / days(m) / aIn : iOut, iInv: m.inv != null && aInv ? m.inv / aInv : 1 };
    });
    const top = f => months.reduce((b, m) => m[f] > b[f] ? m : b, months[0]);
    const peakOut = top('iOut'), peakIn = top('iIn'), peakInv = aInv ? top('iInv') : null;
    const sel = key === 'peak' ? peakOut : months.find(m => m.key === key) || null;
    return { months, peakOut, peakIn, peakInv, sel, avg: { out: aOut, lines: aLines, inb: aIn, inv: aInv }, has: { lines: aLines != null, inb: aIn != null, inv: aInv != null } };
  }
  // The day to simulate, 'avg', 'peak' (the peak month's average day
  // times peakDay, a busy day inside that month) or a month key. Days after the first in a multi-day run vary by about 7%.
  const SAMPLE_SEED = 20260214;
  function dayFactors(monthly, key, peakDay = 1.15) {
    const f = factors(monthly, key === 'peak' ? 'peak' : key);
    if (key !== 'peak') return f;
    return { ...f, out: f.out * peakDay, lines: f.lines * peakDay, in: f.in * peakDay, label: `Peak day · ${f.label}`, key: 'peak' };
  }
  function dayVar(k, seed = SAMPLE_SEED) { if (!k) return 1; const R = R32((seed ^ (k * 0x9e3779b1)) >>> 0); let s = 0; for (let i = 0; i < 6; i++) s += R(); return Math.max(0.8, Math.min(1.2, 1 + (s - 3) * 0.07 * Math.SQRT2)); }
  // Multipliers for the simulated day (1 = the average day in Products).
  function factors(monthly, key) {
    const S = season(monthly, key), m = S && S.sel;
    return m ? { out: m.iOut, lines: m.iLines, in: m.iIn, inv: m.iInv, label: m.label, key: m.key } : { out: 1, lines: 1, in: 1, inv: 1, label: 'Average day', key: 'avg' };
  }
  // Month cells: 2025-12, 12/2025, Dec 2025, December, Dec-25, an Excel date, or 1-12.
  function readMonth(v) {
    if (v instanceof Date && !isNaN(v)) return { y: v.getUTCFullYear(), mi: v.getUTCMonth() };
    if (typeof v === 'number' && isFinite(v)) {
      if (v >= 1 && v <= 12 && Number.isInteger(v)) return { y: null, mi: v - 1 };
      if (v > 20000 && v < 80000) { const d = new Date(Math.round((v - 25569) * 86400000)); return { y: d.getUTCFullYear(), mi: d.getUTCMonth() }; }
      return null;
    }
    const t = String(v ?? '').trim().toLowerCase(); if (!t) return null;
    let m;
    if ((m = /^(\d{4})[-\/. ](\d{1,2})(?:[-\/. ]\d{1,2})?$/.exec(t))) return +m[2] >= 1 && +m[2] <= 12 ? { y: +m[1], mi: +m[2] - 1 } : null;
    if ((m = /^(\d{1,2})[-\/. ](\d{4})$/.exec(t))) return +m[1] >= 1 && +m[1] <= 12 ? { y: +m[2], mi: +m[1] - 1 } : null;
    if ((m = /^(\d{1,2})$/.exec(t))) return +m[1] >= 1 && +m[1] <= 12 ? { y: null, mi: +m[1] - 1 } : null;
    if ((m = /^([a-z]+)\.?[-\/ ,']*(\d{2}|\d{4})?$/.exec(t)) || (m = /^(\d{4})[-\/ ]([a-z]+)$/.exec(t)) && (m = [m[0], m[2], m[1]])) {
      const w = m[1], k = MON.findIndex((a, i) => w === a || w === MONF[i] || (w.length >= 3 && MONF[i].startsWith(w)) || (a === 'sep' && w === 'sept'));
      if (k < 0) return null;
      const y = m[2] ? (m[2].length === 2 ? 2000 + +m[2] : +m[2]) : null;
      return { y, mi: k };
    }
    return null;
  }

  /* ---------- the template ---------- */
  const PRODUCT_COLS = [
    { key: 'id', label: 'SKU', required: true, what: 'your item code', aliases: ['item', 'item number', 'item code', 'item no', 'product code', 'sku code', 'part number', 'material', 'article'] },
    { key: 'desc', label: 'Description', aliases: ['item description', 'product description', 'product name', 'item name', 'name'] },
    { key: 'cat', label: 'Category', aliases: ['category code', 'category name', 'family', 'department', 'product group'] },
    { key: 'd', label: 'Cases per day', required: true, what: 'average cases shipped per working day', aliases: ['cases day', 'daily cases', 'avg cases per day', 'average cases per day', 'cases per working day', /^(avg |average )?cases? (shipped )?(per )?day$/] },
    { key: 'l', label: 'Order lines per day', required: true, what: 'average order lines per working day', aliases: ['lines per day', 'order lines day', 'daily lines', 'picks per day', 'lines day', /^(avg |average )?(order )?lines? (per )?day$/] },
    { key: 'cpp', label: 'Cases per pallet', required: true, what: 'full pallet quantity in cases', aliases: ['case per pallet', 'cases pallet', 'pallet quantity', 'pallet qty', 'cases per plt', 'ti x hi', /^cases? (per |\/ )?pallet$/] },
    { key: 'stock', label: 'Pallets in stock', what: 'average pallets on hand', aliases: ['pallets on hand', 'inventory pallets', 'reserve pallets', 'average pallets on hand', 'avg pallets on hand', 'on hand pallets', 'pallets'] },
    { key: 'loc', label: 'Pick location', what: 'where it is picked today, such as 04-12-A1; shows what better slotting would save', aliases: ['location', 'pick slot', 'slot', 'pick bin', 'bin', 'bin location', 'home location', 'primary location', 'pick face', 'location code', 'pick loc', 'storage location'] },
    { key: 'ptype', label: 'Pick type', what: 'Case, Each or Full pallet', aliases: ['pick location type', 'pick from', 'pick unit', 'pick uom', 'unit of measure', 'uom'] },
    { key: 'upc', label: 'Units per case', what: 'units in a case, for items picked by the each', aliases: ['units per case', 'eaches per case', 'each per case', 'inner pack', 'pack size', 'case pack', 'units case', 'qty per case'] },
    { key: 'wt', label: 'Case weight (lb)', what: 'weight of one case, pounds', aliases: ['case weight', 'weight', 'case weight lb', 'weight lb', 'gross weight', 'case wt', 'unit weight'] },
    { key: 'val', label: 'Value per case ($)', what: 'what a case sells for; turns late orders into money in the business case', aliases: ['value per case', 'case value', 'case price', 'price per case', 'sales price per case', 'selling price per case', 'case cost', 'cost per case', 'value case'] },
    { key: 'ph', label: 'Pallet height (in)', what: 'full pallet height including the pallet, inches', aliases: ['pallet height', 'load height', 'pallet height in', 'full pallet height', 'unit load height', 'height of full pallet', 'load height in', 'pallet load height'] },
  ];
  const CARRIER_COLS = [
    { key: 'name', label: 'Carrier', required: true, aliases: ['carrier name', 'route', 'route name'] },
    { key: 'type', label: 'Type', aliases: ['carrier type', 'mode'] },
    { key: 'cutoff', label: 'Cut-off (HH:MM)', required: true, what: 'when the trailer leaves', aliases: ['cut off', 'cutoff', 'departure', 'departure time', 'cut-off', 'cut off time', 'cutoff hh mm'] },
    { key: 'share', label: 'Share of orders', aliases: ['share', 'order share', 'share of cases', '% of orders', 'percent of orders'] },
    { key: 'arrive', label: 'Trailer arrives before cut-off (min)', aliases: ['arrives before cut off', 'arrival before cut off', 'arrive before', 'minutes before cut off'] },
  ];
  const INBOUND_COLS = [
    { key: 'time', label: 'Appointment (HH:MM)', required: true, aliases: ['appointment', 'appointment time', 'appointment time hh mm', 'time', 'slot', 'arrival'] },
    { key: 'vendor', label: 'Supplier', aliases: ['vendor', 'supplier name', 'carrier', 'label'] },
    { key: 'pallets', label: 'Pallets', what: 'pallets on the truck on an average day', aliases: ['pallet count', 'pallets on trailer', 'qty', 'quantity', 'plts'] },
    { key: 'mode', label: 'Live / drop', what: 'live or drop', aliases: ['mode', 'live drop', 'live or drop', 'mode live drop', 'unload type'] },
  ];
  // the order history: one row per order line. Every ship date in it is a day the simulator can replay. columns.js knows more names for these.
  const ORDER_COLS = [
    { key: 'no', label: 'Order number', required: true, what: 'the same number on every line of an order', aliases: ['order', 'order no', 'order id', 'order num', 'order nbr', 'sales order', 'sales order number', 'so number', 'delivery', 'delivery number', 'pick ticket'] },
    { key: 'sku', label: 'SKU', required: true, what: 'the item code, as in Products', aliases: ['item', 'item number', 'item code', 'item no', 'product', 'product code', 'sku code', 'part number', 'material', 'article'] },
    { key: 'qty', label: 'Quantity', required: true, what: 'how many were ordered on the line, in cases unless Unit says otherwise', aliases: ['qty', 'cases', 'cases ordered', 'order qty', 'order quantity', 'ordered qty', 'qty ordered', 'quantity ordered'] },
    { key: 'uom', label: 'Unit', what: 'case, each or pallet; blank means case', aliases: ['uom', 'unit of measure', 'qty uom', 'order uom'] },
    { key: 'date', label: 'Ship date', what: 'each date becomes a day you can replay', aliases: ['shipped date', 'date shipped', 'ship day', 'planned ship date', 'requested ship date'] },
    { key: 'time', label: 'Released (HH:MM)', what: 'when the order reached the floor; blank = spread over the shift', aliases: ['released', 'release time', 'released at', 'order time', 'time', 'drop time', 'created'] },
    { key: 'route', label: 'Carrier', what: 'the departure it leaves on, named as in Carriers', aliases: ['route', 'departure', 'carrier name', 'route name', 'ship via', 'load', 'trailer'] },
    // extra: not in the template, where Products has them, but read when an export of orders carries them along
    { key: 'desc', label: 'Description', extra: true, what: 'the name of the item, for the list of moves and the labels on the floor', aliases: ['item description', 'product description', 'material description', 'article description', 'sku description', 'item desc', 'product desc', 'item name', 'product name', 'lineitem name', 'item title', 'product title', 'desc', 'short text', 'arktx', 'maktx'] },
    { key: 'cat', label: 'Category', extra: true, what: 'the product type', aliases: ['category name', 'product category', 'product type', 'product group', 'item group', 'material group', 'product family', 'family', 'department', 'commodity', 'matkl'] },
  ], ORDER_SHEET = ORDER_COLS.filter(c => !c.extra);
  const MONTHLY_COLS = [
    { key: 'month', label: 'Month', required: true, what: 'the month, for example 2025-12 or Dec 2025', aliases: ['period', 'month year', 'month ending', 'month end', 'date', 'fiscal month', 'year month', 'yyyy mm'] },
    { key: 'days', label: 'Working days', what: 'shipping days in the month; blank = weekdays', aliases: ['days', 'work days', 'shipping days', 'operating days', 'business days', 'working days in month'] },
    { key: 'out', label: 'Outbound cases', required: true, what: 'cases shipped in the month', aliases: ['cases shipped', 'outbound', 'shipped cases', 'cases out', 'outbound volume', 'outbound cases shipped', 'shipments cases', 'cases'] },
    { key: 'lines', label: 'Order lines', what: 'order lines shipped in the month', aliases: ['lines', 'lines shipped', 'outbound lines', 'picks', 'order lines shipped', 'pick lines'] },
    { key: 'inb', label: 'Inbound pallets', what: 'pallets received in the month', aliases: ['pallets received', 'receipts', 'inbound', 'received pallets', 'pallets in', 'inbound pallets received', 'receipts pallets'] },
    { key: 'inv', label: 'Inventory pallets', what: 'pallets on hand at month end', aliases: ['pallets on hand', 'inventory', 'stock pallets', 'month end inventory', 'on hand pallets', 'pallets in stock', 'inventory pallets month end', 'month end pallets', 'ending inventory pallets'] },
  ];
  const monthlyRows = data => (data.monthly || []).map(m => [m.y ? `${m.y}-${pad(m.mi + 1)}` : MONL[m.mi], m.days ?? '', m.out, m.lines ?? '', m.inb ?? '', m.inv ?? '']);
  const ptLabel = p => { const t = String(p || '').toLowerCase(); return /pallet/.test(t) ? 'Full pallet' : /^(each|ea|unit)/.test(t) ? 'Each' : 'Case'; };
  const setVal = (s, v) => s[6] === 'time' ? hhmm(v) : s[6] === 'bool' ? (v ? 'Yes' : 'No') : s[6] === 'pct' ? v / 100 : v;
  // the orders of an upload, or of a simulated plan, as rows of the Orders sheet
  function orderRows(data, plan) {
    const out = [], q = (i, c, u) => data.skus[i].ptype === 'each' || data.skus[i].ptype === 'Each' ? [u ?? Math.max(1, Math.round(c * (data.skus[i].upc || 12))), 'each'] : [Math.round(c * 100) / 100, 'case'];
    if (data.orders) for (const d of data.orders.days) for (const o of d.orders) for (const [i, c] of o.lines) out.push([o.id, data.skus[i].id, ...q(i, c), d.date === 'one' ? '' : d.date, o.rel == null ? '' : hhmm(o.rel), o.car || '']);
    else if (plan) for (const o of plan.orders) for (const l of o.lines) out.push([o.no, data.skus[l.sku].id, ...q(l.sku, l.cases, l.units), plan.date || '2026-11-16', hhmm(plan.shift.start / 60 + o.release / 60), plan.carriers[o.carrier].name.replace(/ · trailer \d+$/, '')]);
    return out;
  }
  function sheets(data, set, orders = []) {
    const S = { ...DEFAULTS, ...(set || {}) };
    return [
      { name: 'Products', headers: PRODUCT_COLS.map(c => c.label), widths: [14, 38, 20, 14, 18, 15, 15, 14, 13, 14, 15, 17, 16], formats: { 3: 'dec', 4: 'dec2', 5: 'int', 6: 'int', 9: 'int', 10: 'int', 11: 'dec2', 12: 'int' },
        rows: data.skus.map(s => [s.id, s.desc || '', s.cat || '', s.d, s.l, s.cpp, s.stock ?? '', s.loc || '', ptLabel(s.ptype), s.upc ?? '', s.wt ?? '', s.val ?? '', s.ph ?? '']) },
      { name: 'Orders', headers: ORDER_SHEET.map(c => c.label), widths: [16, 14, 11, 9, 13, 17, 22], formats: {}, rows: orders },
      { name: 'Carriers', headers: CARRIER_COLS.map(c => c.label), widths: [22, 14, 16, 16, 30], formats: { 3: 'pct' },
        rows: data.carriers.map(c => [c.name, c.type || '', hhmm(c.cutoff), c.share, c.arrive ?? 75]) },
      { name: 'Inbound', headers: INBOUND_COLS.map(c => c.label), widths: [20, 30, 10, 12], formats: { 2: 'int' }, rows: data.inbound.map(x => [hhmm(x.time), x.vendor || '', x.pallets ?? '', x.mode || '']) },
      { name: 'Monthly', headers: MONTHLY_COLS.map(c => c.label), widths: [12, 14, 16, 14, 16, 18], formats: { 2: 'int', 3: 'int', 4: 'int', 5: 'int' }, rows: monthlyRows(data) },
      { name: 'Settings', headers: ['Setting', 'Value', 'Unit', 'Allowed', 'Note'], widths: [44, 12, 10, 22, 60], formats: {},
        rows: SETTINGS.map(s => [s[1], setVal(s, S[s[0]]), s[2], s[6] === 'choice' ? s[7].join(' / ') : s[6] === 'bool' ? 'Yes / No' : s[6] === 'time' ? `${hhmm(s[3])} to ${hhmm(s[4])}` : s[6] === 'pct' ? `${s[3]}% to ${s[4]}%` : `${s[3]} to ${s[4]}`,
          { rowsS: 'With rows as the storage layout: how many rows are single-deep. 0 and 0 = half and half, as many as fit', scenario: 'single = all single-deep · double = all double-deep · rows = your own number of each, in the next two rows · dense = singles, doubles and 3-4 deep push-back', mult: '1 = the cases and lines in Products; 1.5 = 50% more', backlog: 'Share of the day\'s orders already released when the shift starts', season: 'avg = the average day in Products · peak = the busiest outbound month on the Monthly sheet · or a month such as nov' }[s[0]] || '']) },
      { name: 'Read_me', headers: ['Sheet / column', 'What to enter'], widths: [30, 100], rows: [
        ['How to use', 'Replace the sample rows with your own data, keep the sheet names and the headers in row 1, save as .xlsx and upload it on the Warehouse Simulator. You need Products, or Orders, or best of all both. The other sheets are optional.'],
        ['Products', 'One row per SKU you store and ship.'],
        ['SKU', 'Required. Your item code; each one once.'],
        ['Description, Category', 'Optional. Shown when you click a pick face.'],
        ['Cases per day', 'Average cases shipped per working day (a number, 0 or more). Required, unless you fill in Orders: then leave it blank and it is worked out from them.'],
        ['Order lines per day', 'Average order lines per working day. Cannot be more than cases per day. Blank = worked out from Orders.'],
        ['Cases per pallet', 'Required. Full pallet quantity in cases (TI × HI), at least 1.'],
        ['Pallets in stock', 'Optional. Average pallets on hand. Blank = about 10 days of supply.'],
        ['Pick location', 'Optional. Where the SKU is picked today, for example 04-12-A1. Any code works: the locations are laid out in the order of their codes. It shows what better slotting would save.'],
        ['Pick type', 'Optional. "Case" (cases picked from a pick face), "Each" (units picked out of a case) or "Full pallet" (shipped as whole pallets). Blank = decided from the order size.'],
        ['Units per case', 'For Each items: how many units a case holds (12 for 12 × 750 mL). Cases per day stays in cases, so 0.5 means half a case of units a day. Picking time follows the units: about 5 s a unit against 12 s a case.'],
        ['Case weight (lb)', 'Optional. The weight of one case. A case of 35 lb or more takes a few seconds longer to lift and place.'],
        ['Value per case ($)', 'Optional. What a case sells for. The business case uses the average of the cases you ship to work out what late orders cost. Blank = you can type one average there.'],
        ['Pallet height (in)', 'Optional. Height of a full pallet of the SKU, wooden pallet included, in inches. Used to warn about pallets too tall for a rack level. Blank = 48 in.'],
        ['Orders', 'Optional but the most telling: your order lines, one row per line. Each ship date becomes a real day you can replay, order by order. Two to eight weeks is plenty; the latest 60 days are kept.'],
        ['Order number, SKU, Quantity', 'Required on Orders. Repeat the order number on every line of an order. A SKU that is not in Products is added with the typical cases per pallet.'],
        ['Unit', 'Optional. case, each or pallet. Blank = case. Eaches use Units per case, pallets use Cases per pallet.'],
        ['Ship date', 'Optional. For example 2026-11-16 or an Excel date. Blank = every order belongs to one day.'],
        ['Released', 'Optional. The time the order reached the floor. Orders released before the shift are waiting when it starts. Blank = spread over the shift.'],
        ['Carrier', 'Optional. The departure the order leaves on, spelled as in Carriers. Blank = shared out by the carrier shares.'],
        ['Carriers', 'Optional. Your outbound departures, one row per trailer: name, cut-off time (24-hour HH:MM), share of orders (shares are scaled to 100%), and how early the trailer arrives. Up to 40; they share up to 6 staging lanes in departure order. A departure with more pallets than a trailer holds gets a second trailer.'],
        ['Inbound', 'Optional. Your inbound appointments on an average day: time (HH:MM), supplier, pallets on the truck and live or drop. Pallets are scaled to the day being run (a peak day brings more); a truck over the trailer limit is split into two.'],
        ['Monthly', 'Optional but recommended: your last 12 months, one row per month. The simulator uses it to see the peak, size storage for the highest stock and simulate any month. Products stays your average day and SKU mix; Monthly gives the shape of the year.'],
        ['Month', 'Required on Monthly. For example 2025-12, Dec 2025 or an Excel date. Each month once.'],
        ['Working days', 'Optional. Shipping days in the month. Blank = the weekdays in that month (21 if no year is given). Flows are compared per working day, so a short month is not mistaken for a slow one.'],
        ['Outbound cases', 'Required on Monthly. Cases shipped in the month.'],
        ['Order lines', 'Optional. Order lines shipped in the month. Blank = lines follow the cases.'],
        ['Inbound pallets', 'Optional. Pallets received in the month. Blank = inbound follows outbound.'],
        ['Inventory pallets', 'Optional. Pallets on hand at the month end (one snapshot per month). Used to size storage for the peak; blank = stock stays at the Products level all year.'],
        ['Settings', 'Optional. The levers on the left of the simulator. Leave a value blank to keep the default; out-of-range values are clamped.'],
        ['CSV', 'Products, Orders and Monthly can also be uploaded one at a time as .csv files with the same headers. Orders and Monthly are added to the data already loaded.'],
      ] },
    ];
  }
  // one cell of a CSV file. Text that a spreadsheet would run as a formula gets an apostrophe, because names come from files other people wrote
  const cell = v => { const s = (typeof v === 'string' && /^(?:[=+@\t\r]|-(?!\d))/.test(v) ? "'" : '') + String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  function csv(data) {
    return [PRODUCT_COLS.map(c => c.label).join(','), ...data.skus.map(s => [s.id, s.desc || '', s.cat || '', s.d, s.l, s.cpp, s.stock ?? '', s.loc || '', ptLabel(s.ptype), s.upc ?? '', s.wt ?? '', s.val ?? '', s.ph ?? ''].map(cell).join(','))].join('\n');
  }
  function ordersCsv(data, plan) { return [ORDER_SHEET.map(c => c.label).join(','), ...orderRows(data, plan).map(r => r.map(cell).join(','))].join('\n'); }
  function monthlyCsv(data) { return [MONTHLY_COLS.map(c => c.label).join(','), ...monthlyRows(data).map(r => r.join(','))].join('\n'); }
  function sampleData() {
    const skus = sample();
    return { name: 'Sample distributor', skus, carriers: CARRIERS.map(c => ({ ...c })), inbound: INBOUND.map(([time, vendor, pallets, mode]) => ({ time, vendor, pallets, mode })), monthly: sampleMonthly(skus), settings: {} };
  }

  /* ---------- reading an upload ---------- */
  // hasOrders: demand left blank (d, l) is worked out from the order history afterwards, see addOrders
  function readProducts(R, sh, sheetName, hasOrders, pick) {
    const spec = hasOrders ? PRODUCT_COLS.map(c => c.key === 'd' || c.key === 'l' ? { ...c, required: false } : c) : PRODUCT_COLS;
    const { col, missing } = U.columns(R, sheetName, sh.headers, spec, { extraOk: sheetName === 'Slotting_Plan' || !!pick, map: pick ? pick.cols : null });
    if (missing.length === spec.filter(c => c.required).length) return null;   // nothing to check row by row
    const bad = { d: [], l: [], cpp: [], stock: [], neg: [] }, noId = [], dup = [], linesHigh = [], zeroL = [], ptypeOdd = [], phOdd = [], upcOdd = [], eachNoUpc = [], wtOdd = [], valOdd = [], seen = new Map(), skus = [];
    sh.rows.forEach((r, i) => {
      const row = i + 2 + (sh.above || 0), id = U.blank(r[col.id]) ? '' : String(r[col.id]).trim();
      if (!id) { if (Object.values(r).some(v => !U.blank(v))) noId.push(row); return; }
      if (seen.has(id)) { dup.push(`${row} (${id}, first on row ${seen.get(id)})`); return; }
      seen.set(id, row);
      const val = k => !col[k] || U.blank(r[col[k]]) ? null : U.num(r[col[k]]);
      let d = val('d'), l = val('l'), cpp = val('cpp'), stock = col.stock ? val('stock') : null; const open = hasOrders && d === null;
      let ok = true;
      for (const [k, v] of [['d', d], ['l', l]]) { if (v === null) { if (k === 'd') d = 0; else l = 0; } else if (!Number.isFinite(v)) { bad[k].push(row); ok = false; } else if (v < 0) { bad.neg.push(`${row} (${k === 'd' ? 'Cases per day' : 'Order lines per day'})`); ok = false; } }
      if (col.cpp && (cpp === null || !Number.isFinite(cpp) || cpp < 1)) { bad.cpp.push(row); ok = false; }
      if (stock !== null && (!Number.isFinite(stock) || stock < 0)) { bad.stock.push(row); ok = false; }
      if (!ok) return;
      if (l > d && d > 0) { linesHigh.push(row); l = d; }
      if (d > 0 && l === 0) { zeroL.push(row); l = Math.max(0.01, d / 4); }
      if (d === 0) l = 0;
      cpp = Math.round(cpp);
      const pt = col.ptype ? U.norm(r[col.ptype]) : '';
      let ptype = null;
      if (/^(each|ea|eaches|unit|units|piece|pieces|pc|pcs)$/.test(pt)) ptype = 'each'; else if (/^(case|cases|cs|carton|layer|fp|ft)$/.test(pt) || /^case/.test(pt)) ptype = 'case'; else if (/pallet|^plt$/.test(pt)) ptype = 'pallet'; else if (pt) ptypeOdd.push(row);
      let upc = col.upc && !U.blank(r[col.upc]) ? U.num(r[col.upc]) : null; if (upc !== null && (!Number.isFinite(upc) || upc < 1)) { upcOdd.push(row); upc = null; }
      if (ptype === 'each' && upc === null) eachNoUpc.push(row);
      let wt = col.wt && !U.blank(r[col.wt]) ? U.num(r[col.wt]) : null; if (wt !== null && (!Number.isFinite(wt) || wt <= 0 || wt > 2500)) { wtOdd.push(row); wt = null; }
      let worth = col.val && !U.blank(r[col.val]) ? U.num(r[col.val]) : null; if (worth !== null && (!Number.isFinite(worth) || worth <= 0 || worth > 100000)) { valOdd.push(row); worth = null; }
      const guess = !ptype; if (!ptype) ptype = l > 0 && d / l >= 0.75 * cpp ? 'pallet' : 'case';
      let ph = col.ph && !U.blank(r[col.ph]) ? U.num(r[col.ph]) : null;
      if (ph !== null && (!Number.isFinite(ph) || ph < 6 || ph > 120)) { phOdd.push(row); ph = null; }
      skus.push({ id, desc: col.desc && !U.blank(r[col.desc]) ? String(r[col.desc]).trim() : '', cat: col.cat && !U.blank(r[col.cat]) ? String(r[col.cat]).trim() : '', d, l, cpp, stock: stock === null ? null : Math.round(stock), loc: col.loc && !U.blank(r[col.loc]) ? String(r[col.loc]).trim().slice(0, 24) : null, ptype, upc: ptype === 'each' ? Math.round(upc ?? 12) : null, wt: wt === null ? null : +wt.toFixed(1), ...(worth === null ? {} : { val: +worth.toFixed(2) }), ph: ph === null ? null : Math.round(ph), ...(open ? { open, guess } : {}) });
    });
    R.rows('error', 'num', sheetName, col.d, bad.d, 'not a number', 'Enter a number such as 12 or 3.5, or leave the cell blank for 0.');
    R.rows('error', 'num', sheetName, col.l, bad.l, 'not a number', 'Enter a number such as 4 or 0.25, or leave the cell blank for 0.');
    R.rows('error', 'cpp', sheetName, col.cpp, bad.cpp, 'missing, not a number, or below 1', 'Enter the full pallet quantity in cases (TI × HI), for example 48.');
    R.rows('error', 'num', sheetName, col.stock, bad.stock, 'not a number or negative', 'Enter average pallets on hand, or leave it blank to use about 10 days of supply.');
    if (bad.neg.length) R.error('neg', `${sheetName}: negative values on row${bad.neg.length > 1 ? 's' : ''} ${bad.neg.slice(0, 6).join(', ')}${bad.neg.length > 6 ? ` and ${bad.neg.length - 6} more` : ''}.`, 'Demand cannot be negative. Remove returns or credits, or enter 0.', sheetName);
    R.rows('warn', 'no-id', sheetName, col.id, noId, 'blank SKU (the row was skipped)', 'Fill in the SKU, or delete the row if it is a total or a note.');
    if (dup.length) R.warn('dup', `${sheetName}: ${dup.length} duplicate SKU${dup.length > 1 ? 's' : ''} skipped: row ${dup.slice(0, 5).join('; row ')}${dup.length > 5 ? ` and ${dup.length - 5} more` : ''}.`, 'Keep one row per SKU; add the demand of the duplicates together if they are the same item.', sheetName);
    R.rows('warn', 'lines', sheetName, col.l, linesHigh, 'more lines than cases (each line is at least one case, so lines were lowered to the cases)', 'Check that the two columns are not swapped.');
    R.rows('warn', 'lines0', sheetName, col.l, zeroL, 'cases but no order lines (assumed 4 cases per line)', 'Enter the order lines per day for these SKUs.');
    R.rows('warn', 'ptype', sheetName, col.ptype, ptypeOdd, 'not "Case", "Each" or "Full pallet" (decided from the order size instead)', 'Use Case, Each or Full pallet.');
    R.rows('warn', 'upc', sheetName, col.upc, upcOdd, 'not a number of 1 or more (ignored)', 'Enter the units in one case, for example 12.');
    R.rows('warn', 'wt', sheetName, col.wt, wtOdd, 'not a weight in pounds (ignored)', 'Enter the case weight in lb, for example 24.');
    R.rows('warn', 'val', sheetName, col.val, valOdd, 'not a value in dollars (ignored)', 'Enter what one case sells for, for example 24.50.');
    R.rows('warn', 'each-upc', sheetName, col.ptype, eachNoUpc, 'picked by the each with no Units per case (12 assumed)', 'Add the Units per case column for each-picked items.');
    R.rows('warn', 'ph', sheetName, col.ph, phOdd, 'not a pallet height from 6 to 120 in (48 in assumed)', 'Enter the full pallet height in inches, pallet included, for example 52.');
    if (!R.ok) return null;
    if (!skus.length) { R.error('empty', `${sheetName} has no product rows.`, 'Add one row per SKU under the headers, starting in row 2.', sheetName); return null; }
    if (!hasOrders && !finishProducts(R, skus, sheetName, !!col.stock)) return null;
    if (!col.ph) R.note(`${sheetName}: no "Pallet height (in)" column, so pallets are taken as 48 in tall.`);
    else { const n = skus.filter(s => s.ph == null).length; if (n && n < skus.length) R.note(`${sheetName}: ${n} SKU${n > 1 ? 's have' : ' has'} no pallet height; 48 in was used.`); }
    return skus;
  }
  // checks that need every product's demand: something to pick, not too many, and a stock level for each
  function finishProducts(R, skus, sheetName, hasStock) {
    if (!skus.some(s => s.d > 0)) { R.error('no-demand', `No SKU in ${sheetName} has any cases per day, so there is nothing to pick.`, 'Fill in Cases per day and Order lines per day, or add an Orders sheet.', sheetName); return null; }
    if (skus.length > 6000) { R.warn('too-many', `${sheetName} has ${skus.length.toLocaleString('en-US')} SKUs; the simulator keeps the 6,000 with the most order lines.`, 'Remove inactive SKUs to model them all.', sheetName); skus.sort((a, b) => b.l - a.l); skus.length = 6000; }
    const est = skus.filter(s => s.stock === null);
    for (const s of est) s.stock = Math.max(1, Math.round(s.d * 10 / s.cpp), s.most ? Math.ceil(s.most / s.cpp - 1e-6) + 2 : 0);   // what left on one day was there that morning, next to the pallets at the pick faces
    if (est.length && hasStock && est.length < skus.length) R.warn('stock', `${sheetName}: ${est.length} SKU${est.length > 1 ? 's have' : ' has'} no Pallets in stock; about 10 days of supply was used.`, 'Fill in average pallets on hand for a truer storage picture.', sheetName);
    else if (est.length) R.note(`${sheetName}: no "Pallets in stock" column, so stock is about 10 days of supply per SKU.`);
    return skus;
  }
  /* The order history. Dirty rows are common in exports, so a bad row is skipped and counted; the file only fails when most of it cannot be read. */
  const KEEP_DAYS = 60, KEEP_LINES = 250000;
  // pick: the columns a person pointed at, { cols: { no: header, … }, unit: 'case' | 'each' | 'pallet', dmy }
  function readOrders(R, sh, name, pick) {
    const { col, missing } = U.columns(R, name, sh.headers, ORDER_COLS, { extraOk: true, map: pick ? pick.cols : C.guess(sh, ORDER_COLS) }); if (missing.length) return null;
    const all = k => col[k] ? sh.rows.map(r => r[col[k]]) : [], text = (r, k) => col[k] && !U.blank(r[col[k]]) ? String(r[col[k]]).trim() : '';
    const unit = col.uom ? 'case' : (pick && pick.unit) || C.unitOf(col), dates = all('date'), dated = dates.some(v => !U.blank(v)), dmy = pick && pick.dmy != null ? pick.dmy : C.dayFirst(dates), comma = C.commas(all('qty'));
    const skip = { blank: [], qty: [], neg: [], date: [], uom: [], open: [] }, rows = [], head = new Map(), names = rows.names = new Map(); let last = '', down = 0;
    sh.rows.forEach((r, i) => {
      const row = i + 2 + (sh.above || 0), sku = text(r, 'sku'), when = dated && text(r, 'date') ? r[col.date] : null, q = U.num(r[col.qty], comma); let no = text(r, 'no');
      if (!no && sku && last && when === null && Number.isFinite(q)) { no = last; down++; }   // only the first line of an order carries the order's own fields
      if (!no || !sku) { skip.blank.push(row); return; } last = no;
      if (!Number.isFinite(q)) { skip.qty.push(row); return; } if (q <= 0) { skip.neg.push(row); return; }
      let h = head.get(no); const date = when !== null ? U.date(when, dmy) : h ? h.date : dated ? '' : 'one'; if (date === null) { skip.date.push(row); return; } if (!date) { skip.open.push(row); return; }
      const un = text(r, 'uom') ? U.norm(r[col.uom]) : unit; let uom = /^(ea|each|eaches|un|uni|unit|units|pc|pce|pcs|piece|pieces|st|stk)$/.test(un) ? 'each' : /pallet|^(plt|pl|pal|pll)$/.test(un) ? 'pallet' : 'case'; if (uom === 'case' && !/^(cs|ca|cse|case|cases|car|carton|cartons|crt|ctn|kar|box|boxes|bx)$/.test(un)) skip.uom.push(row);
      const t = col.time ? U.time(typeof r[col.time] === 'number' ? r[col.time] % 1 : r[col.time]) : null, car = text(r, 'route') || (h ? h.car : null); if (!h || h.date !== date) head.set(no, h = { date, car }); else if (!h.car) h.car = car;
      rows.push({ no, sku, q, uom, date, rel: t, car });
      if (col.desc || col.cat) { const k = sku.toLowerCase(), was = names.get(k); if (!was || (!was.desc && !was.cat)) names.set(k, { desc: text(r, 'desc').slice(0, 90), cat: text(r, 'cat').slice(0, 40) }); }
    });
    const lost = skip.blank.length + skip.qty.length + skip.date.length, n = sh.rows.length;
    if (!rows.length || lost > n * 0.3) { R.error('orders', `${name}: ${lost.toLocaleString('en-US')} of ${n.toLocaleString('en-US')} rows could not be read (${[[skip.blank, 'no order number or SKU'], [skip.qty, 'quantity is not a number'], [skip.date, 'ship date is not a date']].filter(x => x[0].length).map(x => `${x[1]} on row ${x[0].slice(0, 3).join(', ')}`).join('; ') || 'no usable rows'}).`, 'Export one row per order line, with an order number, a SKU, a quantity and a date such as 2026-11-16.', name); return null; }
    R.rows('warn', 'o-blank', name, `${col.no} / ${col.sku}`, skip.blank, 'blank, so the line was skipped', 'Fill in both, or delete total rows.'); R.rows('warn', 'o-qty', name, col.qty, skip.qty, 'not a number, so the line was skipped', 'Numbers only, for example 12.');
    R.rows('warn', 'o-neg', name, col.qty, skip.neg, 'zero or negative (a return or a cancelled line), so it was left out', 'Nothing to do if these are returns.'); R.rows('warn', 'o-date', name, col.date, skip.date, 'not a date, so the line was skipped', 'Use 2026-11-16 or an Excel date.'); R.rows('warn', 'o-open', name, col.date, skip.open, 'blank, so the order has not shipped and was left out', 'Fill in the planned ship date to include it.'); R.rows('warn', 'o-uom', name, col.uom, skip.uom, 'not case, each or pallet (read as cases)', 'Use case, each or pallet.');
    if (!dated) R.note(`${name}: no ship dates, so all orders are taken as one day.`);
    else if (/^(date)?(order|ordered|created|creation|purchase|entered|entry)(date|on|at|dt)?$/.test(C.key(col.date))) R.warn('o-ordered', `${name}: there is no ship date, so every order ships on the day in "${col.date}".`, 'Add the ship date if orders wait a day or more.', name);
    if (dmy) R.note(`${name}: the dates in "${col.date}" are read day first, so 03/11 is 3 November.`); if (comma) R.note(`${name}: the comma in "${col.qty}" is read as a decimal comma, so 12,000 is twelve.`);
    if (down) R.note(`${name}: ${down.toLocaleString('en-US')} line${down > 1 ? 's' : ''} without an order number belong${down > 1 ? '' : 's'} to the order above.`);
    if (!col.uom) { if (unit === 'each') R.warn('o-each', `${name}: "${col.qty}" counts single units, and 12 of them were taken as a case.`, 'Add a Products sheet with Units per case to use your own case sizes.', name); else R.note(`${name}: no unit column, so "${col.qty}" is taken as ${unit === 'pallet' ? 'full pallets' : 'cases'}.`); }
    return rows;
  }
  // puts the order lines onto the products and departures: { days: [{ date, orders: [{ id, rel, car, lines: [[product, cases]] }], cases, lines }] }
  function addOrders(R, rows, skus, carriers, name) {
    const at = new Map(skus.map((s, i) => [s.id.toLowerCase(), i])), added = [], cpps = skus.map(s => s.cpp).sort((a, b) => a - b), typical = cpps.length ? cpps[cpps.length >> 1] : 60, cars = new Map((carriers || []).map(c => [U.norm(c.name), c.name])), lostCar = new Map(), days = new Map();
    for (const r of rows) {
      let i = at.get(r.sku.toLowerCase()); if (i == null) { i = skus.length; at.set(r.sku.toLowerCase(), i); skus.push({ id: r.sku, desc: '', cat: '', d: 0, l: 0, cpp: typical, stock: null, ptype: 'case', upc: null, wt: null, ph: null, open: true, guess: true }); added.push(r.sku); }
      const s = skus[i]; if (r.uom === 'each' && s.ptype !== 'each' && s.open && s.guess && !s.upc) { s.ptype = 'each'; s.upc = 12; s.guess = false; }
      const c = r.uom === 'pallet' ? r.q * s.cpp : r.uom === 'each' ? r.q / (s.upc || 12) : r.q;
      let car = null; if (r.car) { car = cars.get(U.norm(r.car)) || null; if (!car) lostCar.set(r.car, (lostCar.get(r.car) || 0) + 1); }
      let D = days.get(r.date); if (!D) days.set(r.date, D = { date: r.date, m: new Map(), cases: 0, lines: 0 });
      let o = D.m.get(r.no); if (!o) D.m.set(r.no, o = { id: r.no, rel: r.rel, car, l: new Map() }); if (o.rel == null) o.rel = r.rel; if (!o.car) o.car = car;
      if (!o.l.has(i)) D.lines++; o.l.set(i, (o.l.get(i) || 0) + c); D.cases += c;
    }
    for (const [k, x] of rows.names || []) { const s = skus[at.get(k)]; if (s) { s.desc = s.desc || x.desc; s.cat = s.cat || x.cat; } }
    let list = [...days.values()].sort((a, b) => a.date < b.date ? -1 : 1), total = list.reduce((a, d) => a + d.lines, 0); const had = list.length;
    while (list.length > 1 && (list.length > KEEP_DAYS || total > KEEP_LINES)) total -= list.shift().lines;
    if (list.length < had) R.warn('o-days', `${name} covers ${had} days; the latest ${list.length} were kept.`, 'Two to eight weeks is plenty.', name);
    if (added.length && added.length < skus.length) R.warn('o-sku', `${name}: ${added.length.toLocaleString('en-US')} SKU${added.length > 1 ? 's' : ''} not in Products ${added.length > 1 ? 'were' : 'was'} added at ${typical} cases per pallet (${added.slice(0, 4).join(', ')}${added.length > 4 ? '…' : ''}).`, 'Add them to Products with their own cases per pallet.', name);
    if (lostCar.size) R.warn('o-car', `${name}: ${lostCar.size} carrier name${lostCar.size > 1 ? 's' : ''} not in Carriers (${[...lostCar.keys()].slice(0, 4).join(', ')}${lostCar.size > 4 ? '…' : ''}); those orders were shared out over the departures.`, 'Spell them as in the Carriers sheet.', name);
    for (const D of list) { const out = new Map(); for (const o of D.m.values()) for (const [i, c] of o.l) out.set(i, (out.get(i) || 0) + c); for (const [i, c] of out) skus[i].most = Math.max(skus[i].most || 0, c); }
    // products with no demand of their own get it from the days kept
    const D = new Float64Array(skus.length), L = new Float64Array(skus.length); for (const d of list) for (const o of d.m.values()) for (const [i, c] of o.l) { D[i] += c; L[i]++; }
    const nO = list.reduce((a, d) => a + d.m.size, 0), size = list.reduce((a, d) => a + d.cases, 0) / Math.max(1, nO);
    if (size < 2 && nO / list.length >= 40) R.warn('o-small', `${name}: these look like parcels, ${size < 0.1 ? 'under 0.1' : size.toFixed(1)} cases an order. Parcels for the same carrier share a pallet, up to 60 on one.`, 'Packing stations and labels are not simulated, so plan the packers on top.', name);
    const n = list.length; let filled = 0; skus.forEach((s, i) => { if (!s.open) return; s.d = +(D[i] / n).toFixed(4); s.l = +(L[i] / n).toFixed(4); if (s.guess && s.l > 0 && s.d / s.l >= 0.75 * s.cpp) s.ptype = 'pallet'; filled++; delete s.open; delete s.guess; });
    if (filled) R.note(`Cases and lines per day of ${filled.toLocaleString('en-US')} product${filled > 1 ? 's' : ''} were worked out from ${n} day${n > 1 ? 's' : ''} of orders.`);
    return { skus: skus.slice(), days: list.map(d => ({ date: d.date, cases: Math.round(d.cases), lines: d.lines, orders: [...d.m.values()].map(o => ({ id: o.id, rel: o.rel, car: o.car, lines: [...o.l] })) })) };
  }
  // trucks in, when the file has no appointments: as many pallets come in as go out, on trucks of up to 22 pallets, evenly over the first five hours
  function trucksIn(skus, set = {}) {
    const pallets = skus.reduce((a, s) => a + (s.d || 0) / Math.max(1, s.cpp), 0), n = Math.max(1, Math.min(40, Math.ceil(pallets / 22))), t0 = (set.shiftStart ?? DEFAULTS.shiftStart) + 15;
    return Array.from({ length: n }, (_, i) => ({ time: Math.round((t0 + (n > 1 ? 285 * i / (n - 1) : 45)) / 5) * 5, vendor: `Supplier ${i + 1}`, pallets: null, mode: 'live' }));
  }
  const inNote = L => `No Inbound sheet: ${L.length} truck${L.length > 1 ? 's' : ''} a day bring in as many pallets as go out.`;
  // departures from the carrier names on the orders, when there is no Carriers sheet: the cut-offs are spread over the shift
  function carriersFrom(R, rows, set, name) {
    const n = new Map(); for (const r of rows) if (r.car) n.set(r.car, (n.get(r.car) || 0) + r.q); if (!n.size) return null;
    const top = [...n].sort((a, b) => b[1] - a[1]).slice(0, 40), sum = top.reduce((a, x) => a + x[1], 0), t0 = (set.shiftStart ?? DEFAULTS.shiftStart) + 150, t1 = (set.shiftEnd ?? DEFAULTS.shiftEnd) - 15;
    R.warn('o-cutoff', `No Carriers sheet: ${top.length} departure${top.length > 1 ? 's were' : ' was'} made from the carrier names on the orders, with cut-offs spread from ${hhmm(t0)} to ${hhmm(t1)}.`, 'Set your real cut-off times here, or add a Carriers sheet.', name);
    return top.sort((a, b) => a[0] < b[0] ? -1 : 1).map(([c, q], i) => ({ name: c, type: '', cutoff: Math.round((t0 + (t1 - t0) * (top.length > 1 ? i / (top.length - 1) : 1)) / 5) * 5, share: q / sum, arrive: 75 }));
  }
  function readCarriers(R, sh) {
    const { col } = U.columns(R, 'Carriers', sh.headers, CARRIER_COLS);
    if (!col.name || !col.cutoff) return null;
    const out = [], badT = [], badS = [];
    sh.rows.forEach((r, i) => {
      if (U.blank(r[col.name])) return;
      const t = U.time(r[col.cutoff]); if (t === null) { badT.push(i + 2); return; }
      const sh0 = col.share && !U.blank(r[col.share]) ? U.num(r[col.share]) : null;
      if (sh0 !== null && (!Number.isFinite(sh0) || sh0 < 0)) { badS.push(i + 2); return; }
      const arr = col.arrive && !U.blank(r[col.arrive]) ? U.num(r[col.arrive]) : 75;
      out.push({ name: String(r[col.name]).trim(), type: col.type && !U.blank(r[col.type]) ? String(r[col.type]).trim() : '', cutoff: t, share: sh0 === null ? null : (sh0 > 1 ? sh0 / 100 : sh0), arrive: Number.isFinite(arr) ? Math.max(20, Math.min(240, arr)) : 75 });
    });
    R.rows('error', 'time', 'Carriers', col.cutoff, badT, 'not a time', 'Use 24-hour HH:MM, for example 13:45.');
    R.rows('error', 'num', 'Carriers', col.share, badS, 'not a number', 'Enter a share such as 25% or 0.25, or leave it blank to split evenly.');
    if (!R.ok) return null;
    if (!out.length) { R.warn('carriers-empty', 'Carriers has no rows; the sample carriers were used.', 'Add your outbound trailers, or delete the sheet.'); return null; }
    out.sort((a, b) => a.cutoff - b.cutoff);
    if (out.length > 40) { R.warn('carriers-max', `Carriers lists ${out.length} departures; the 40 earliest cut-offs were kept (${out.slice(40).map(c => c.name).join(', ')} left out).`, 'Combine small carriers on the same route into one departure.'); out.length = 40; }
    const given = out.filter(c => c.share !== null), sum = given.reduce((a, c) => a + c.share, 0);
    if (given.length < out.length) { const rest = Math.max(0, 1 - sum), n = out.length - given.length; for (const c of out) if (c.share === null) c.share = sum < 1 ? rest / n : 1 / out.length; }
    const tot = out.reduce((a, c) => a + c.share, 0);
    if (tot <= 0) out.forEach(c => c.share = 1 / out.length);
    else { if (Math.abs(tot - 1) > 0.02) R.warn('share', `Carrier shares add up to ${Math.round(tot * 100)}%; they were scaled to 100%.`, 'Make the Share of orders column add up to 100%.'); out.forEach(c => c.share /= tot); }
    return out;
  }
  function readInbound(R, sh) {
    const { col } = U.columns(R, 'Inbound', sh.headers, INBOUND_COLS);
    if (!col.time) return null;
    const out = [], bad = [];
    const badP = [], badM = [];
    sh.rows.forEach((r, i) => {
      if (U.blank(r[col.time])) return; const t = U.time(r[col.time]); if (t === null) { bad.push(i + 2); return; }
      let pallets = col.pallets && !U.blank(r[col.pallets]) ? U.num(r[col.pallets]) : null; if (pallets !== null && (!Number.isFinite(pallets) || pallets <= 0)) { badP.push(i + 2); pallets = null; }
      const md = col.mode ? U.norm(r[col.mode]) : ''; let mode = 'live'; if (/^drop/.test(md)) mode = 'drop'; else if (md && !/^live/.test(md)) badM.push(i + 2);
      out.push({ time: t, vendor: col.vendor && !U.blank(r[col.vendor]) ? String(r[col.vendor]).trim() : '', pallets: pallets === null ? null : Math.round(pallets), mode });
    });
    R.rows('error', 'time', 'Inbound', col.time, bad, 'not a time', 'Use 24-hour HH:MM, for example 07:30.');
    R.rows('warn', 'pallets', 'Inbound', col.pallets, badP, 'not a number of pallets (the day\'s pallets were split evenly instead)', 'Enter the pallets on the truck, for example 24.');
    R.rows('warn', 'mode', 'Inbound', col.mode, badM, 'not "live" or "drop" (live assumed)', 'Write live or drop.');
    if (!R.ok) return null;
    return out.length ? out.sort((a, b) => a.time - b.time) : null;
  }
  function readMonthly(R, sh, sheetName, skus, pick) {
    const { col, missing } = U.columns(R, sheetName, sh.headers, MONTHLY_COLS, { extraOk: !!pick, map: pick ? pick.cols : null });
    if (missing.length) return null;
    const badM = [], badN = { days: [], out: [], lines: [], inb: [], inv: [] }, neg = [], dupRows = [], seen = new Map(), rows = [];
    const label = { days: 'Working days', out: 'Outbound cases', lines: 'Order lines', inb: 'Inbound pallets', inv: 'Inventory pallets' };
    sh.rows.forEach((r, i) => {
      const row = i + 2;
      if (U.blank(r[col.month])) { if (['out', 'inb', 'inv'].some(k => col[k] && !U.blank(r[col[k]]))) badM.push(row); return; }
      const m = readMonth(r[col.month]); let ok = true;
      if (!m) { badM.push(row); ok = false; }
      else { const key = `${m.y || ''}-${m.mi}`; if (seen.has(key)) { dupRows.push(`${row} (${monLabel(m)}, first on row ${seen.get(key)})`); ok = false; } else seen.set(key, row); }
      const v = { row, y: m && m.y, mi: m && m.mi };   // values are checked even on a bad month row, so every problem shows at once
      for (const k of ['days', 'out', 'lines', 'inb', 'inv']) {
        if (!col[k] || U.blank(r[col[k]])) { v[k] = null; continue; }
        const x = U.num(r[col[k]]);
        if (!Number.isFinite(x)) { badN[k].push(row); ok = false; continue; }
        if (x < 0) { neg.push(`${row} (${label[k]})`); ok = false; continue; }
        v[k] = x;
      }
      if (ok && v.out === null) { badN.out.push(row); ok = false; }
      if (ok && v.days !== null && (v.days < 1 || v.days > 31)) { badN.days.push(row); ok = false; }
      if (ok) rows.push(v);
    });
    R.rows('error', 'month', sheetName, col.month, badM, 'not a month', 'Use 2025-12, Dec 2025 or an Excel date; one row per month.');
    if (dupRows.length) R.error('month-dup', `${sheetName}: the same month appears twice on row ${dupRows.slice(0, 4).join('; row ')}${dupRows.length > 4 ? ` and ${dupRows.length - 4} more` : ''}.`, 'Keep one row per month; add the two rows together if they are parts of the same month.', sheetName);
    for (const k of ['out', 'lines', 'inb', 'inv']) R.rows('error', 'num', sheetName, col[k], badN[k], k === 'out' ? 'missing or not a number' : 'not a number', 'Enter a whole number such as 72000, or leave optional columns blank.');
    R.rows('error', 'days', sheetName, col.days, badN.days, 'not a number from 1 to 31', 'Enter the shipping days in the month, or leave it blank for the weekdays.');
    if (neg.length) R.error('neg', `${sheetName}: negative values on row${neg.length > 1 ? 's' : ''} ${neg.slice(0, 6).join(', ')}.`, 'Flows and stock cannot be negative. Net out returns separately.', sheetName);
    if (!R.ok) return null;
    if (!rows.length) { R.warn('monthly-empty', `${sheetName} has no month rows, so every month runs the average day.`, 'Add your last 12 months, or delete the sheet.', sheetName); return null; }
    // order: by date when years are given, else as listed; keep the latest 12
    if (rows.every(m => m.y)) rows.sort((a, b) => a.y - b.y || a.mi - b.mi);
    if (rows.length > 12) { const drop = rows.length - 12; R.warn('monthly-13', `${sheetName} has ${rows.length} months; the latest 12 were used (${rows.slice(0, drop).map(monLabel).join(', ')} left out).`, 'Keep the last 12 months so each calendar month appears once.', sheetName); rows.splice(0, drop); }
    const cal = new Map(); for (const m of rows) { if (cal.has(m.mi)) { R.error('month-cal', `${sheetName}: ${MONL[m.mi]} appears twice (${monLabel(cal.get(m.mi))} and ${monLabel(m)}) within the 12 months used.`, 'List 12 consecutive months so each calendar month appears once.', sheetName); return null; } cal.set(m.mi, m); }
    if (rows.length < 3) { R.warn('monthly-short', `${sheetName} has only ${rows.length} month${rows.length > 1 ? 's' : ''}; at least 3 are needed to see a season, so every month runs the average day.`, 'Add your last 12 months.', sheetName); return null; }
    if (rows.length < 12) R.warn('monthly-few', `${sheetName} covers ${rows.length} months; only those months can be simulated and the peak is the highest of them.`, 'Add the missing months for a full year.', sheetName);
    if (rows.every(m => m.y)) { const gaps = []; for (let i = 1; i < rows.length; i++) { const a = rows[i - 1], b = rows[i]; if ((b.y - a.y) * 12 + b.mi - a.mi !== 1) gaps.push(`${monLabel(a)} → ${monLabel(b)}`); } if (gaps.length) R.note(`${sheetName}: months are not consecutive (${gaps.slice(0, 3).join(', ')}).`); }
    for (const m of rows) if (m.days === null) m.days = m.y ? weekdays(m.y, m.mi) : 21;
    if (!rows.some(m => m.out > 0)) { R.error('monthly-zero', `${sheetName}: Outbound cases is 0 in every month.`, 'Enter the cases shipped each month.', sheetName); return null; }
    const zero = rows.filter(m => m.out === 0); if (zero.length) R.warn('monthly-zero-month', `${sheetName}: no outbound cases in ${zero.map(monLabel).join(', ')}.`, 'If the building was closed, that is fine; otherwise fill in the month.', sheetName);
    for (const [k, txt] of [['inb', 'inbound follows the outbound shape'], ['inv', 'those months use the average stock'], ['lines', 'lines follow the cases']]) {
      const n = rows.filter(m => m[k] === null).length;
      if (n === rows.length) R.note(`${sheetName}: no ${label[k]} column or values, so ${k === 'inv' ? 'stock stays at the Products level all year and storage is not sized for a peak' : txt}.`);
      else if (n) R.warn('monthly-blank', `${sheetName}: ${label[k]} is blank for ${n} month${n > 1 ? 's' : ''}; ${txt}.`, `Fill in ${label[k]} for every month.`, sheetName);
    }
    // the year against the average day in Products
    if (skus && skus.length) {
      const S = season(rows, 'avg'), pd = skus.reduce((a, s) => a + s.d, 0), ps = skus.reduce((a, s) => a + (s.stock || 0), 0);
      const off = (a, b) => a && b && (a / b > 1.25 || a / b < 0.8);
      const f = n => Math.round(n).toLocaleString('en-US');
      if (off(S.avg.out, pd)) R.note(`Products add up to ${f(pd)} cases a day; the Monthly sheet averages ${f(S.avg.out)} a working day. The simulated day takes its size and SKU mix from Products and the shape of the year from Monthly; use the Volume lever to match the two.`);
      if (S.avg.inv && off(S.avg.inv, ps)) R.note(`Products hold ${f(ps)} pallets in stock; the Monthly sheet averages ${f(S.avg.inv)} pallets on hand. Storage sizing scales the Products stock by the Monthly shape.`);
    }
    return rows.map(({ row, ...m }) => m);
  }
  function readSettings(R, sh) {
    const { col } = U.columns(R, 'Settings', sh.headers, [{ key: 'k', label: 'Setting', required: true, aliases: ['name', 'parameter', 'lever'] }, { key: 'v', label: 'Value', required: true, aliases: ['setting value', 'your value'] }], { extraOk: true });
    if (!col.k || !col.v) return {};
    const out = {}, unknown = [], clamped = [], badV = [];
    sh.rows.forEach((r, i) => {
      if (U.blank(r[col.k])) return;
      const name = String(r[col.k]).trim(), s = SETTINGS.find(x => U.norm(x[1]) === U.norm(name) || U.norm(x[0]) === U.norm(name));
      if (!s && /^(ddshare|double ?deep share)/.test(U.norm(name))) return;   // files from before the rows could be counted
      if (!s) { unknown.push(`"${name}"`); return; }
      const raw = r[col.v]; if (U.blank(raw)) return;
      const [key, label, unit, lo, hi, , kind, choices] = s;
      let v;
      if (kind === 'choice' && key === 'season') { const t = U.norm(raw); const mm = /^(avg|average|average day|annual average)$/.test(t) ? 'avg' : /^peak/.test(t) ? 'peak' : (readMonth(raw) ? MON[readMonth(raw).mi] : null); if (!mm) { badV.push(`${label} = "${raw}" (use average, peak or a month such as nov)`); return; } v = mm; }
      else if (kind === 'choice') { v = String(raw).trim().toLowerCase().replace(/[^a-z]/g, ''); v = { singledeep: 'single', selective: 'single', doubledeep: 'double', highdensity: 'dense', mix: 'rows', mixed: 'rows', own: 'rows', ownmix: 'rows', yourownmix: 'rows' }[v] || v; if (!choices.includes(v)) { badV.push(`${label} = "${raw}" (use ${choices.join(', ')})`); return; } }
      else if (kind === 'bool') { const t = U.norm(raw); if (/^(yes|y|true|1|on)$/.test(t)) v = true; else if (/^(no|n|false|0|off)$/.test(t)) v = false; else { badV.push(`${label} = "${raw}" (use Yes or No)`); return; } }
      else if (kind === 'time') { v = U.time(raw); if (v === null) { badV.push(`${label} = "${raw}" (use HH:MM)`); return; } }
      else { v = U.num(raw); if (!Number.isFinite(v)) { badV.push(`${label} = "${raw}" (not a number)`); return; } if (kind === 'pct' && v <= 1 && !/%/.test(String(raw)) && hi > 1) v *= 100; else if (kind === 'pct' && /%/.test(String(raw))) v *= 100; }
      if (lo !== null && typeof v === 'number' && (v < lo || v > hi)) { const c = Math.max(lo, Math.min(hi, v)); clamped.push(`${label} ${kind === 'time' ? hhmm(v) : +v.toFixed(2)} → ${kind === 'time' ? hhmm(c) : c}`); v = c; }
      out[key] = v;
    });
    if (out.scenario == null && (out.rowsS || out.rowsD)) out.scenario = 'rows';
    if (unknown.length) R.warn('set-unknown', `Settings: ${unknown.length} name${unknown.length > 1 ? 's' : ''} not recognized and ignored: ${unknown.slice(0, 6).join(', ')}${unknown.length > 6 ? '…' : ''}.`, 'Use the setting names from the template exactly.');
    if (badV.length) R.warn('set-value', `Settings: ${badV.length} value${badV.length > 1 ? 's' : ''} could not be read and kept the default: ${badV.slice(0, 4).join('; ')}${badV.length > 4 ? '…' : ''}.`, 'Fix the value or leave it blank.');
    if (clamped.length) R.warn('set-range', `Settings outside the allowed range were clamped: ${clamped.slice(0, 5).join('; ')}${clamped.length > 5 ? '…' : ''}.`, 'See the Allowed column of the Settings sheet.');
    if (out.shiftEnd != null && out.shiftStart != null && out.shiftEnd - out.shiftStart < 240) { R.warn('shift', 'Shift end is less than 4 hours after shift start; an 8-hour shift was used.', 'Check the two times (24-hour clock).'); out.shiftEnd = out.shiftStart + 480; }
    return out;
  }
  // the product list may have been cut or re-ordered: point the order lines at the products that are left
  function trim(orders, skus) { const at = new Map(skus.map((s, i) => [s, i])), was = orders.skus; if (!was) return orders; for (const d of orders.days) for (const o of d.orders) o.lines = o.lines.map(([i, c]) => [at.get(was[i]), c]).filter(x => x[0] != null); for (const d of orders.days) d.orders = d.orders.filter(o => o.lines.length); delete orders.skus; return orders; }
  /* What a table holds is decided by its columns, whatever the sheet or the file is called. */
  const COLS = { products: PRODUCT_COLS, orders: ORDER_COLS, monthly: MONTHLY_COLS }, KINDS = Object.values(COLS), NAMES = { products: 'Products', orders: 'Orders', monthly: 'Monthly' };
  const KNOWN = new Set(['products', 'carriers', 'inbound', 'settings', 'monthly', 'orders', 'read me', 'readme', 'slotting plan']);
  const tableOf = sh => C.table(sh, KINDS), colsFor = (t, kind, known) => { const cols = known || C.guess(t, COLS[kind]); return { kind, cols, unit: kind === 'orders' ? C.unitOf(cols) : null, dmy: kind === 'orders' && !!cols.date && C.dayFirst(t.rows.map(r => r[cols.date])) }; };
  function kindOf(t) {
    const P = C.guess(t, PRODUCT_COLS); if (P.id && (P.cpp || P.d)) return 'products'; const O = C.guess(t, ORDER_COLS); if (O.no && O.sku && O.qty) return 'orders';
    const M = C.guess(t, MONTHLY_COLS); return M.month && M.out && !O.sku && /month|period/.test(U.norm(M.month)) ? 'monthly' : null;
  }
  // the kind a table comes closest to, for the message on what is missing and for the form
  const nearest = t => { const k = kindOf(t); if (k) return k; const n = kind => Object.keys(C.guess(t, COLS[kind])).length, d = n('orders') - n('products'); return d > 0 || (d === 0 && C.lines(t)) ? 'orders' : 'products'; };
  const above = (R, sh, n) => { if (sh && sh.above) R.note(`${n}: the table starts under ${sh.above} other line${sh.above > 1 ? 's' : ''}, which ${sh.above > 1 ? 'were' : 'was'} left out.`); };
  // sheets: { name: { headers, rows: [{header: value}] } } from XLSX_MIN.read. opts.pick: a sheet and its columns as a person pointed at them.
  function parse(sheets, name, opts) {
    const R = U.report(name), pick = (opts && opts.pick) || null;
    const names = Object.keys(sheets || {}), full = names.filter(n => sheets[n].rows.length);
    if (!sheets.Products && !names.some(n => U.norm(n) === 'products') && names.includes('Item_Master') && names.includes('Outbound_Lines'))
      { R.error('wrong-workbook', 'This workbook is laid out for another tool (Item_Master, Outbound_Lines…).', 'Download the template and copy one row per SKU into its Products sheet.'); return { report: R }; }
    if (full.length === 1 && !KNOWN.has(U.norm(full[0]))) return parseTable(R, tableOf(sheets[full[0]]), name, full[0], opts);   // an export: one sheet, called whatever the system calls it
    sheets = Object.fromEntries(names.map(n => [n, /^(settings|carriers|inbound|read ?me)$/.test(U.norm(n)) ? sheets[n] : tableOf(sheets[n])]));
    const nameOf = sh => names.find(n => sheets[n] === sh), picked = k => pick && pick.kind === k && sheets[pick.sheet] ? sheets[pick.sheet] : null, taken = [picked('products'), picked('orders'), picked('monthly')].filter(Boolean);
    // by its name first; then a sheet nobody named that has the columns
    const find = (kind, o) => { const own = picked(kind); if (own) return own; const left = Object.fromEntries(names.filter(n => !taken.includes(sheets[n])).map(n => [n, sheets[n]])), sh = U.sheet(R, left, NAMES[kind], { ...o, required: false }); if (sh) return sh;
      const n = Object.keys(left).filter(n => !KNOWN.has(U.norm(n)) && kindOf(left[n]) === kind).sort((a, b) => left[b].rows.length - left[a].rows.length)[0]; if (n) R.warn('sheet-renamed', `Read the sheet "${n}" as "${NAMES[kind]}".`, `Rename it to "${NAMES[kind]}" to silence this note.`, n); return n ? left[n] : null; };
    let ordSh = find('orders', { aliases: ['order', 'order lines', 'order history', 'orderlines', 'sales orders', 'shipments', 'outbound lines'] }); if (ordSh && !ordSh.rows.length) ordSh = null; if (ordSh) taken.push(ordSh);
    const slotting = !picked('products') && !names.some(n => U.norm(n) === 'products') && sheets.Slotting_Plan; if (slotting) R.note('Read the Slotting_Plan sheet as Products.');
    const ordName = ordSh ? nameOf(ordSh) : ''; let raw = ordSh ? readOrders(R, ordSh, ordName, picked('orders') && pick) : null; above(R, ordSh, ordName);
    const sh = slotting || find('products', { aliases: ['product', 'items', 'item master', 'sku list', 'skus', 'sheet1'] });
    if (!sh && !ordSh) { U.sheet(R, sheets, 'Products', { required: true, purpose: 'one row per SKU' }); return { report: R }; } if (sh) taken.push(sh);
    const shName = sh ? nameOf(sh) : 'Products'; above(R, sh, shName);
    let skus = sh ? readProducts(R, sh, shName, !!ordSh, picked('products') && pick) : []; if (!sh) R.warn('no-products', 'No Products sheet: the products were taken from the orders, at 60 cases per pallet and about 10 days of stock.', 'Add a Products sheet with your cases per pallet; it decides how many pallets move.');
    const carSh = U.sheet(R, sheets, 'Carriers', { required: false, aliases: ['carrier', 'outbound', 'routes'] });
    const inSh = U.sheet(R, sheets, 'Inbound', { required: false, aliases: ['inbound plan', 'inbound appointments', 'receiving'] });
    const setSh = U.sheet(R, sheets, 'Settings', { required: false, aliases: ['setting', 'levers', 'parameters'] });
    const monSh = find('monthly', { aliases: ['monthly flow', 'seasonality', 'months', 'history', '12 months', 'last 12 months', 'monthly history', 'monthly volumes'] });
    const monthly = monSh ? readMonthly(R, monSh, nameOf(monSh), skus, picked('monthly') && pick) : null;
    let carriers = carSh ? readCarriers(R, carSh) : null;
    const inbound = inSh ? readInbound(R, inSh) : null;
    const settings = setSh ? readSettings(R, setSh) : {}, S = sampleData();
    if (!R.ok || !skus) return { report: R };
    // rows left over from the template's sample must not mix with someone's own products
    if (raw && sh) { const ids = new Set(skus.map(s => s.id.toLowerCase())), hit = raw.filter(r => ids.has(r.sku.toLowerCase())).length; if (hit < raw.length * 0.1) { R.warn('o-other', `${ordName}: almost none of its SKUs are in ${shName}, so the sheet was left out.`, 'If these are the template\'s sample orders, delete them. If they are yours, check that both sheets use the same item codes.', ordName); raw = null; for (const s of skus) { delete s.open; delete s.guess; } if (!finishProducts(R, skus, shName, skus.some(s => s.stock !== null))) return { report: R }; } }
    const kept = raw && { rows: raw, name: ordName }; let orders = null; if (raw) { if (!carriers) carriers = carriersFrom(R, raw, settings, ordName); orders = addOrders(R, raw, skus, carriers || S.carriers, ordName); if (!finishProducts(R, skus, shName, skus.some(s => s.stock !== null))) return { report: R }; orders = trim(orders, skus); }
    const used = [sh, carSh, inSh, setSh, monSh, ordSh], other = names.filter(n => !KNOWN.has(U.norm(n)) && !used.includes(sheets[n]));
    if (other.length && !slotting) R.note(`Other sheets ignored: ${other.join(', ')}.`);
    const data = { name, skus, carriers: carriers || S.carriers, inbound: inbound || trucksIn(skus, settings), monthly, orders, settings, own: { products: !!sh, orders: orders ? orders.days.length : 0, carriers: !!carSh && !!carriers, routes: !carSh && !!carriers, inbound: !!inbound, monthly: !!monthly, settings: Object.keys(settings).length } };
    if (!monSh) R.note('No Monthly sheet: every month runs the average day and storage is sized for the average stock. Add your last 12 months to see the peak.');
    if (!carriers) R.note('No Carriers sheet: the sample\'s departures and cut-off times were used.');
    if (!inbound) R.note(inNote(data.inbound));
    return { report: R, data, raw: kept };
  }
  function parseCsvText(text, name, opts) {
    const R = U.report(name), t = tableOf(U.csv(text));
    if (!t.headers.length) { R.error('empty', `"${name}" has no rows.`, 'Export Products with the header row, then upload it.'); return { report: R }; }
    return parseTable(R, t, name, 'CSV', opts);
  }
  // one table on its own, from a CSV or a workbook with one sheet: orders, products or months, on top of the data already loaded where they belong to it
  function parseTable(R, t, name, sheet, opts) {
    const pick = (opts && opts.pick) || null, hn = t.headers.map(U.norm), kind = pick ? pick.kind : kindOf(t) || (hn.includes('month') && !hn.some(h => h === 'sku' || h === 'item' || h === 'cases per day') ? 'monthly' : nearest(t)); above(R, t, sheet);
    if (kind === 'orders') {   // real days for the products already loaded, or a data set of its own
      const rows = readOrders(R, t, sheet, pick), cur = opts && opts.data; if (!R.ok || !rows) return { report: R };
      const known = new Set(cur ? cur.skus.map(s => s.id.toLowerCase()) : []), S0 = sampleData(), fit = cur && cur.name !== S0.name && rows.filter(r => known.has(r.sku.toLowerCase())).length > rows.length / 2;
      const skus = fit || rows.filter(r => known.has(r.sku.toLowerCase())).length > rows.length * 0.9 ? cur.skus.map(s => ({ ...s })) : [], mine = skus.length > 0; const own = mine ? null : carriersFrom(R, rows, {}, sheet), carriers = mine ? cur.carriers : own || S0.carriers;
      if (!mine) R.warn('no-products', 'The products were taken from the orders, at 60 cases per pallet and about 10 days of stock.', 'Upload your item list next, with the cases per pallet, and it is put together with these orders.');
      let orders = addOrders(R, rows, skus, carriers, sheet); if (!finishProducts(R, skus, sheet, true)) return { report: R }; orders = trim(orders, skus); const inbound = mine ? cur.inbound : trucksIn(skus); if (!mine) R.note(inNote(inbound));
      return { report: R, data: { ...(mine ? cur : { monthly: null }), inbound, name: mine && cur.name !== S0.name ? cur.name : name, skus, carriers, orders, settings: {}, own: { ...(mine ? cur.own || {} : { routes: !!own }), orders: orders.days.length } }, raw: { rows, name: sheet } };
    }
    if (kind === 'monthly') {   // seasonality for the data already loaded
      const monthly = readMonthly(R, t, sheet, opts && opts.skus, pick);
      if (R.ok && !monthly) R.error('monthly-none', `"${name}" looks like a Monthly file but has no usable months to add.`, 'List your last 12 months, one row per month, with Month and Outbound cases filled in.');
      return R.ok && monthly ? { report: R, monthly } : { report: R, monthly: null, isMonthly: true };
    }
    // an item list without demand, for orders that were loaded before it: the same as one workbook with both sheets
    const raw = opts && opts.raw, cols = pick ? pick.cols : C.guess(t, PRODUCT_COLS), onto = raw && !(cols.d && cols.l), skus = readProducts(R, t, sheet, onto, pick); if (!skus) return { report: R };
    if (onto) {
      const cur = opts.data, ids = new Set(skus.map(s => s.id.toLowerCase())); if (raw.rows.filter(r => ids.has(r.sku.toLowerCase())).length < raw.rows.length * 0.1) { R.error('o-other', `${sheet}: almost none of its SKUs are on the orders loaded before.`, 'Check that both files use the same item codes.', sheet); return { report: R }; }
      let orders = addOrders(R, raw.rows, skus, cur.carriers, 'Orders'); if (!finishProducts(R, skus, sheet, skus.some(s => s.stock !== null))) return { report: R }; orders = trim(orders, skus);
      return { report: R, data: { ...cur, skus, orders, settings: {}, own: { ...(cur.own || {}), products: true, orders: orders.days.length } }, raw };
    }
    const S = sampleData();
    R.note(`${sheet === 'CSV' ? 'A CSV holds' : 'This file holds'} Products only: the sample's departures and settings were kept, and every month runs the average day. Upload a Monthly CSV (or the .xlsx template) to add the last 12 months.`);
    const inbound = trucksIn(skus); R.note(inNote(inbound));
    return { report: R, data: { name, skus, carriers: S.carriers, inbound, monthly: null, settings: {}, own: {} } };
  }
  return { cell, SETTINGS, DEFAULTS, PRODUCT_COLS, ORDER_COLS, CARRIER_COLS, INBOUND_COLS, MONTHLY_COLS, orderRows, ordersCsv, MON, MONL, SAMPLE_SEED, sampleData, sheets, csv, monthlyCsv, parse, parseCsvText, trucksIn, COLS, tableOf, colsFor, nearest, season, factors, dayFactors, dayVar, readMonth, weekdays, hhmm };
})();
if (typeof module !== 'undefined') module.exports = WHS_SIMDATA;
