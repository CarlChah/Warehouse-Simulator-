/* Warehouse Simulator engine: one working shift, agent by agent, on a WHS_SITE layout.
   Sim = racks, reach trucks, pickers with pallet jacks (plus optional autonomous forklifts, AMRs, pick-to-light,
   pallet shuttles). AutoSim = unit-load AS/RS with robot or goods-to-person cells.
   No DOM: the page draws sim state; node runs it headless for tests. */
const WHS_ENGINE = (() => {
  const SITE = typeof WHS_SITE !== 'undefined' ? WHS_SITE : require('./site.js');
  const EVENTS = typeof WHS_EVENTS !== 'undefined' ? WHS_EVENTS : require('./events.js');
  const SLOT = typeof WHS_SLOT !== 'undefined' ? WHS_SLOT : typeof module !== 'undefined' ? require('./slot.js') : null;
  /* ---------- helpers ---------- */
  const R32 = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const gauss = R => { let u = 0, v = 0; while (!u) u = R(); while (!v) v = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  // Orders of less than 8 cases on average travel like parcels: they share a pallet for their carrier, up to 40 cases or 60 parcels, and it is only wrapped once it is full or has to go
  const SMALL = 8, FULL_CASES = 40, FULL_PARCELS = 60;
  const pad2 = n => String(n).padStart(2, '0');
  const cumW = arr => { const c = new Float64Array(arr.length); let s = 0; arr.forEach((w, i) => { s += w; c[i] = s; }); return c; };
  const pickCum = (R, c) => { const r = R() * c[c.length - 1]; let lo = 0, hi = c.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (c[m] < r) lo = m + 1; else hi = m; } return lo; };
  const poisson = (R, l) => { const L = Math.exp(-l); let k = 0, p = 1; do { k++; p *= R(); } while (p > L); return k - 1; };
  const shuffle = (a, R) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const ease = u => u * u * (3 - 2 * u);
  const LV = 'ABCDEFGHIJ';
  const plen = (a, p) => { let s = 0, x = a.x, y = a.y; for (const q of p) { s += Math.hypot(q.x - x, q.y - y); x = q.x; y = q.y; } return s; };

  /* ---------- labor standards (seconds unless noted) ---------- */
  const STD0 = { gate: 180, back: 70, pull: 35, unload: 20, set: 7, qa: 28, qaDet: 85, qaShare: .12, lpn: 14, sealIn: 60, receipt: 900, sealOut: 75, pickLine: 18, pickCase: 10, pickHeavy: 3, pickEach: 5, emptyPal: 10, wrap: 120, load: 20, handle: 7, honey: 58, push: 6, vFork: 6, liftUp: 1.1, liftDown: 1.4, pitch: 4.3, vPick: 5, vRecv: 4.4, vShip: 4.6, vWalk: 4.2 };
  const STD_META = [
    ['Trucks', 'gate', 'Gate check-in', 's'], ['Trucks', 'back', 'Back trailer into a door', 's'], ['Trucks', 'pull', 'Pull trailer out', 's'],
    ['Receiving', 'unload', 'Unload a pallet', 's'], ['Receiving', 'set', 'Set a pallet down', 's'], ['Receiving', 'qa', 'QA check, standard', 's'], ['Receiving', 'qaDet', 'QA check, detailed', 's'], ['Receiving', 'qaShare', 'Pallets that get the detailed check', '%'], ['Receiving', 'lpn', 'Print and apply LPN label', 's'],
    ['Dock office', 'sealIn', 'Verify seal, BOL and POs (inbound)', 's'], ['Dock office', 'receipt', 'Close a receipt: reconcile counts with the PO and ASN, per truck with one PO', 's'], ['Dock office', 'sealOut', 'Seal trailer, hand BOL (outbound)', 's'],
    ['Picking', 'pickLine', 'Pick time per line', 's'], ['Picking', 'pickCase', 'Pick time per case', 's'], ['Picking', 'pickHeavy', 'Extra time per case of 35 lb or more', 's'], ['Picking', 'pickEach', 'Pick time per unit (each-picked items)', 's'], ['Picking', 'emptyPal', 'Take empty pallet, print labels', 's'],
    ['Shipping', 'wrap', 'Stretch-wrap a pallet: film on, cycle, cut', 's'], ['Shipping', 'load', 'Scan and load a pallet', 's'], ['Shipping', 'handle', 'Pick up or stage a pallet', 's'],
    ['Reach trucks', 'honey', 'Honeycomb move (double-deep)', 's'], ['Reach trucks', 'push', 'Push a pallet back (push-back lane)', 's'], ['Reach trucks', 'vFork', 'Reach-truck travel speed', 'ft/s'], ['Reach trucks', 'liftUp', 'Mast raise speed', 'ft/s'], ['Reach trucks', 'liftDown', 'Mast lower speed', 'ft/s'],
    ['Walking', 'vPick', 'Picker speed with pallet jack', 'ft/s'], ['Walking', 'vRecv', 'Receiver speed', 'ft/s'], ['Walking', 'vShip', 'Shipper speed', 'ft/s'], ['Walking', 'vWalk', 'Office staff walking speed', 'ft/s'],
  ];
  /* ---------- automation performance (industry figures; the page shows the sources) ---------- */
  const TECH0 = {
    asrsCycles: 25,       // unit-load crane dual cycles per hour (Conveyco rule of thumb, loads under 2,000 lb)
    robotCpm: 8,          // robotic palletizing cell, cases per minute (MMH)
    afRatio: 1.5,         // autonomous lift trucks needed per manual truck replaced (Crown via MMH)
    amrSpeed: 4.6,        // pallet AMR travel, ft/s
    ptlCut: 35,           // % less time per pick line with pick-to-light (RF pick ~3 s vs light ~1.5 s, Honeywell; up to 50% vs paper)
    shuttleSec: 8,        // extra seconds for the shuttle to run a deep lane, in place of honeycomb moves
    manualCount: 60,      // locations a cycle counter checks per hour (Gather AI customer estimate)
  };

  /* ---------- how the floor is run: the choices a site makes today ---------- */
  const OPS0 = {
    pickMethod: 'batch',   // single: one order a trip; batch: small orders for the same truck share a trip; zone: pick and pass between zones; wave: work is released in blocks
    tripMax: 4,            // most orders on one picked pallet
    palTrip: 1,            // pallets on the jack: 1, or 2 with a double-length rider jack
    zones: 3, waveMin: 90,
    route: 'sshape',       // sshape, return, gap (largest gap) or best (shortest path found)
    placement: 'velocity', // today: as the data says; velocity: fastest movers closest; family: by category; smart: worked out from past orders; random
    battery: 'lead',       // lead: swap at 20%; lithium: tops up at breaks and when parked
    absentP: 0, newP: 0,   // sick calls and new hires, % of the floor crew
    paceP: 100, paceF: 100, paceD: 100,   // pace of pickers, reach-truck drivers and the dock crew, % of the standard times
    trouble: 'none',       // surprises during the day: none, some or rough
    putRule: 'receipt',    // receipt: putaway waits until the receipt closes; pallet: each pallet is free once labeled
  };
  const NEW_PACE = 0.75;                                   // a new hire's pace against the standard
  const BATT = { run: 5.5 * 3600, low: 0.2, swap: 12 * 60, fast: 1.25 * 3600 };   // 80% of a charge lasts about 5.5 h of driving and lifting; a lead-acid swap takes about 12 min; lithium refills in about 75 min

  /* ---------- the day: orders and trucks ---------- */
  const CAR_COLORS = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#9085e9'];
  // pick unit from the data: 'pallet' (ships whole), 'each' (units out of a case) or 'case'
  const pickUnit = p => { const t = String(p || '').toLowerCase(); return /pallet|^plt$/.test(t) ? 'pallet' : /^(each|ea|unit|units|piece|pc|pcs|eaches)$/.test(t) ? 'each' : 'case'; };
  const VENDORS = ['Coastal Beverage Co.', 'Prairie Foods', 'Brightway Household', 'Northern Paper Mills', 'Evergreen Personal Care', 'Harbor Snacks', 'Summit Pet Supply'];
  function classes(skus) {   // ABC by order lines: A = top 10% of SKUs, B next 20%, C next 30%, D the rest
    const ord = skus.map((s, i) => i).sort((a, b) => skus[b].l - skus[a].l || a - b), n = ord.length;
    ord.forEach((i, r) => { skus[i].cls = r < n * 0.1 ? 'A' : r < n * 0.3 ? 'B' : r < n * 0.6 ? 'C' : 'D'; });
  }
  function shiftFrom(set) {
    // overtime: the first crew starts this much before the shift. Trucks and new orders keep their own times
    const over = clamp(Math.round(set.early || 0), 0, 120) * 60, start = set.shiftStart * 60 - over, base = Math.max(4 * 3600, (set.shiftEnd - set.shiftStart) * 60), len = base + over;
    // a window over 10 h runs as two shifts with the same crew size; each shift has its breaks and an unpaid 30-min lunch
    const n = base > 10 * 3600 ? 2 : 1, wins = [], from = k => k ? over + k * base / n : 0;
    if (set.breaks) for (let k = 0; k < n; k++) wins.push(...[
      { id: k ? 'b3' : 'b1', name: k ? 'Evening break' : 'Morning break', start: from(k) + 2.5 * 3600, len: 15 * 60 },
      { id: k ? 'l2' : 'l', name: k ? 'Supper' : 'Lunch', start: from(k) + 4.5 * 3600, len: 30 * 60, wave: 30 * 60 },
      { id: k ? 'b4' : 'b2', name: k ? 'Late break' : 'Afternoon break', start: from(k) + 7 * 3600, len: 15 * 60 },
    ].filter(w => w.start + w.len + (w.wave || 0) < from(k + 1) - 15 * 60));
    const paid = len / 3600 - (set.breaks ? 0.5 * n : 0);
    return { start, len, wins, shifts: n, paid, over };
  }
  // data: { skus: [{id, desc, cat, d, l, cpp, stock, ptype}], carriers, inbound }, set: the levers
  // a day's pallets to pick, truck by truck in the order they are released: small ones will share a trip, so the slotting can work out which
  const pools = plan => { const by = new Map(); for (const u of plan.units.slice().sort((a, b) => a.release - b.release || a.i - b.i)) { if (!by.has(u.carrier)) by.set(u.carrier, []); by.get(u.carrier).push({ s: u.lines.map(l => l.sku), c: u.cases }); } return [...by.values()]; };
  // what past orders tell the slotting: the pallets of other days, real ones when the data has them. Few days would fit the layout to chance, so it takes up to twelve, as long as that stays quick
  const learned = new WeakMap();
  function learnFrom(data, set) {
    let M = learned.get(data); if (!M) learned.set(data, M = new Map());
    const D = data.orders && data.orders.days, past = D && (D.length > 1 ? D.filter(d => d.date !== set.orderDay) : D), days = D ? past.slice(-clamp(Math.floor(24000 / Math.max(1, past.reduce((a, d) => a + d.lines, 0) / past.length)), 2, 12)).map(d => d.date) : [null, null, null], max = set.pickMethod === 'single' || set.tripMax < 2 ? 1 : 4, key = `${D ? days.join() : 'made up'}|${max}`; let r = M.get(key);
    if (!r) { r = { key: `${data.name}|${data.skus.length}|${key}`, days: days.length, max, pools: days.flatMap((d, k) => pools(makePlan(52001 + 104729 * k, data, { ...set, placement: 'velocity', orderDay: d, sf: null, mult: 1 }))) }; M.set(key, r); }
    return r;
  }
  function makePlan(seed, data, set) {
    // sf: the simulated month against the average day (1 = average): outbound cases, order lines, inbound pallets, stock
    const R = R32(seed), mult = set.mult || 1, sf = { out: 1, lines: 1, in: 1, inv: 1, label: 'Average day', ...(set.sf || {}) }, sh = shiftFrom(set), LEN = sh.len, T0 = sh.start / 60;
    const nL = clamp(set.nLanes || Math.min(6, data.carriers.length), 1, 6), later = clamp(Math.round(set.later || 0), 0, 120), shortName = n => n.replace(/^store route /i, 'Route ').toUpperCase().slice(0, 14);
    const carriers = data.carriers.slice(0, 40).slice().sort((a, b) => a.cutoff - b.cutoff).map((c, i) => ({ id: i, name: c.name, type: c.type, short: shortName(c.name), color: CAR_COLORS[i % CAR_COLORS.length], lane: i % nL, w: c.share, arriveMin: c.arrive || 75, cutoff: c.cutoff + later,
      due: clamp((c.cutoff - T0) * 60, 75 * 60, LEN - 5 * 60), depart: clamp((c.cutoff + later - T0) * 60, 75 * 60, LEN - 5 * 60) }));   // later: minutes the carriers agreed to come later. Customers do not order later for it, so orders still come in by the old time (due)
    const skus = data.skus.map((s, i) => {
      const v = s.d * mult * sf.out, l = s.l * mult * sf.lines, cpp = Math.max(1, s.cpp);
      const pu = pickUnit(s.ptype);
      return { i, id: s.id, desc: s.desc, cat: s.cat, loc: s.loc || null, v, l, cpl: l > 0 ? v / l : 1, cpp, stock: Math.max(s.d > 0 ? 1 : 0, Math.round((s.stock ?? Math.max(1, s.d * 10 / cpp)) * mult * sf.inv)), heavy: (s.wt || 0) >= 35, type: pu === 'pallet' ? 'pallet' : 'carton', each: pu === 'each', upc: pu === 'each' ? Math.max(2, Math.round(s.upc || 12)) : 1, fill: 0.25 + 0.75 * R() };
    });
    classes(skus);
    // a day from the uploaded order history runs as it was: its orders, lines, departures and release times
    const real = data.orders && set.orderDay ? data.orders.days.find(d => d.date === set.orderDay) : null;
    let day = skus.reduce((a, s) => a + s.v, 0), lines = skus.reduce((a, s) => a + s.l, 0);
    const lpo = Math.max(1, set.lpo || 3.8);
    const act = skus.filter(s => s.l > 0), lineCum = cumW(act.map(s => s.l)), carCum = cumW(carriers.map(c => c.w));
    const orders = []; let totCases = 0;
    // route planning balances the loads: each order goes to the departure furthest below its share of the day
    const wSum = carriers.reduce((a, c) => a + (c.w > 0 ? c.w : 0), 0) || 1, got = carriers.map(() => 0);
    const add = (ls, o) => {
      const cases = ls.reduce((a, b) => a + b.cases, 0);
      let car = carriers[0], gap = -Infinity;
      for (const c of carriers) { const g = (c.w > 0 ? c.w : 0) / wSum * (totCases + cases) - got[c.id] + R() * 1e-6; if (g > gap) { gap = g; car = c; } }
      if (o && o.car) car = carriers.find(c => c.name === o.car) || car;
      got[car.id] += cases; totCases += cases;
      const latest = Math.min(0.65 * (LEN - sh.over), car.due - sh.over - 110 * 60);
      let release = R() < (set.backlog ?? 40) / 100 ? 0 : sh.over + Math.floor(R() * Math.max(0, latest));   // starting earlier does not make customers order earlier
      if (o && o.rel != null) release = clamp((o.rel - T0) * 60, 0, Math.max(0, car.due - 60 * 60));
      orders.push({ no: 0, ref: o ? o.id : null, carrier: car.id, release, lines: ls, cases });
    };
    if (real) {
      const N = real.orders.length, n = clamp(Math.round(N * mult), 1, 6000);   // more or less volume repeats or leaves out orders evenly
      for (let k = 0; k < n; k++) {
        const o = real.orders[n <= N ? Math.floor(k * N / n) : k % N];
        const ls = o.lines.map(([s, c]) => { if (!skus[s].each) return { sku: s, cases: Math.max(1, Math.ceil(c - 1e-6)) }; const un = Math.max(1, Math.round(c * skus[s].upc)); return { sku: s, cases: un / skus[s].upc, units: un }; });
        add(ls, k < N ? o : { ...o, id: `${o.id}·${1 + Math.floor(k / N)}` });
      }
      day = totCases; lines = orders.reduce((a, o) => a + o.lines.length, 0);
    } else while (totCases < day && orders.length < 6000) {
      const nl = Math.min(Math.max(14, Math.round(lpo * 2.5)), 1 + poisson(R, Math.max(0, lpo - 1))); const ls = [], seen = new Set();
      for (let l = 0; l < nl; l++) {
        let s, g = 0; do { s = act[pickCum(R, lineCum)].i; g++; } while (seen.has(s) && g < 12);
        if (seen.has(s)) continue; seen.add(s);
        const sk = skus[s], q = sk.cpl * Math.exp(gauss(R) * 0.45 - 0.1);
        if (sk.each) { const un = Math.max(1, Math.round(q * sk.upc)); ls.push({ sku: s, cases: un / sk.upc, units: un }); }
        else ls.push({ sku: s, cases: Math.max(1, Math.round(q)) });
      }
      if (ls.length) add(ls, null);
    }
    orders.sort((a, b) => a.release - b.release);
    orders.forEach((o, i) => { o.i = i; o.no = o.ref ?? 58100 + i; });
    // units: picked pallets of at most 45 cases; full-pallet lines ship as whole reserve pallets
    const units = [];
    for (const o of orders) {
      o.units = []; let cur = null;
      for (const ln of o.lines) {
        const s = skus[ln.sku]; let left = ln.cases;
        if (s.type === 'pallet') while (left >= s.cpp) { const u = { i: units.length, order: o.i, carrier: o.carrier, release: o.release, lines: [{ sku: ln.sku, cases: s.cpp }], cases: s.cpp, full: true }; units.push(u); o.units.push(u.i); left -= s.cpp; }
        while (left > 1e-9) {
          if (!cur || cur.cases >= 45 - 1e-9) { cur = { i: units.length, order: o.i, carrier: o.carrier, release: o.release, lines: [], cases: 0 }; units.push(cur); o.units.push(cur.i); }
          const take = s.each ? left : Math.min(left, 45 - cur.cases); cur.lines.push(s.each ? { sku: ln.sku, cases: take, units: ln.units } : { sku: ln.sku, cases: take }); cur.cases += take; left -= take;
        }
      }
    }
    // the pallets an order takes on a trailer: one for each of its units, or its share of one when parcels travel together
    const small = units.length > 0 && units.reduce((a, u) => a + u.cases, 0) / units.length < SMALL, w = small ? o => o.units.reduce((a, i) => a + (units[i].cases > 24 ? 1 : Math.max(units[i].cases / FULL_CASES, 1 / FULL_PARCELS)), 0) : o => o.units.length;
    // outbound: one trailer holds maxOut pallets; a departure with more gets another trailer on the same cut-off
    const cap = clamp(set.maxOut || 26, 6, 30), byCar = carriers.map(() => []);
    for (const o of orders) byCar[o.carrier].push(o);
    for (const c of carriers.slice()) {
      const os = byCar[c.id], n = Math.ceil(os.reduce((a, o) => a + w(o), 0) - 1e-6); if (n <= cap) continue;
      let k = Math.ceil(n / cap); const per = n / k, fill = Array(k).fill(0), at = []; let acc = 0;
      for (const o of os) { const j = Math.min(k - 1, Math.floor(acc / per)); acc += w(o); fill[j] += w(o); for (const ui of o.units) at[ui] = j; }
      // orders of many pallets do not share out that evenly: the largest go first, each where it leaves the least room, and only one that is larger than a trailer is split
      if (fill.some(f => f === 0 || Math.ceil(f - 1e-6) > cap)) {
        fill.length = 0; const put = (list, x) => { let b = -1; fill.forEach((f, j) => { if (f + x <= cap + 1e-6 && (b < 0 || f > fill[b])) b = j; }); if (b < 0) b = fill.push(0) - 1; fill[b] += x; for (const ui of list) at[ui] = b; };
        for (const o of os.slice().sort((a, b) => w(b) - w(a) || a.i - b.i)) { let list = o.units, x = w(o); while (x > cap) { put(list.slice(0, cap), cap); list = list.slice(cap); x = list.length; } if (list.length) put(list, x); }
        k = fill.length;
      }
      const extra = []; for (let j = 1; j < k; j++) { const x = { ...c, id: carriers.length, name: `${c.name} · trailer ${j + 1}`, short: `${c.short.slice(0, 9)} #${j + 1}`, color: c.color, lane: (c.lane + j) % nL, w: 0, extraOf: c.id }; carriers.push(x); extra.push(x); }
      for (const o of os) { for (const ui of o.units) if (at[ui] > 0) units[ui].carrier = extra[at[ui] - 1].id; if (o.units.length) o.carrier = units[o.units[0]].carrier; }
    }
    // inbound: the appointments, plus extra trucks when the day's pallets do not fit
    const palletsIn = Math.max(1, Math.round(skus.reduce((a, s) => a + s.v / s.cpp, 0) * sf.in / Math.max(0.05, sf.out)));
    const maxPal = clamp(set.maxPal || 26, 4, 30);
    const appts = (data.inbound && data.inbound.length ? data.inbound : [{ time: set.shiftStart + 30 }]).map(x => ({ t: (x.time - T0) * 60, vendor: x.vendor, pallets: x.pallets > 0 ? x.pallets : null, mode: x.mode === 'drop' ? 'drop' : 'live' }));
    // pallets on each truck: the appointment's own count when given, scaled so the day adds up to the pallets received
    const given = appts.reduce((a, x) => a + (x.pallets || palletsIn / appts.length), 0), scale = palletsIn / Math.max(1, given);
    const loads = []; appts.forEach((a, k) => { let n = Math.max(1, Math.round((a.pallets || palletsIn / appts.length) * scale)); let j = 0; while (n > 0) { const take = Math.min(maxPal, n); loads.push({ a, j, n: take }); n -= take; j++; } });
    const nIn = loads.length;
    const palCum = cumW(skus.map(s => s.v / s.cpp)), vend = shuffle(VENDORS.slice(), R), inT = [];
    loads.sort((x, y) => x.a.t + x.j * 45 * 60 - (y.a.t + y.j * 45 * 60));
    for (let k = 0; k < nIn; k++) {
      const L = loads[k], a = L.a;
      const appt = clamp(a.t + L.j * 45 * 60, 0, LEN - 2 * 3600);
      let arrive = appt + gauss(R) * (set.arrSd ?? 12) * 60;
      if (R() < (set.lateP ?? 8) / 100) arrive += (35 + R() * 35) * 60;
      arrive = clamp(Math.round(arrive), 60, LEN - 2 * 3600);
      const pallets = []; for (let q = 0; q < L.n; q++) pallets.push(pickCum(R, palCum));
      inT.push({ id: `IN-${pad2(k + 1)}`, vendor: a.vendor || vend[k % vend.length], po: 1 + Math.floor(R() * 3), appt, arrive, pallets, mode: a.mode });
    }
    const load = carriers.map(() => 0); for (const o of orders) for (const ui of o.units) load[units[ui].carrier] += w(o) / o.units.length;
    const outT = carriers.map((c, k) => { const appt = Math.max(60, c.depart - c.arriveMin * 60); return { id: `OUT-${pad2(k + 1)}`, pallets: Math.ceil(load[k] - 1e-6), carrier: c.id, appt, arrive: clamp(Math.round(appt + gauss(R) * (set.arrSd ?? 12) * 30), 120, c.depart - 30 * 60), depart: c.depart }; });
    return { seed, date: real ? real.date : null, learn: set.placement === 'smart' ? learnFrom(data, set) : null, set: { ...set }, shift: sh, carriers, mult, sf, d: { day, lines, palletsIn, nIn, orders: orders.length, pickLines: units.reduce((a, u) => a + u.lines.length, 0) }, skus, orders, units, small, full: units.filter(u => u.full).length > units.length / 2, inT, outT, cases: totCases };
  }

  /* ---------- grid + A* ---------- */
  const DX = [1, -1, 0, 0, 1, 1, -1, -1], DY = [0, 0, 1, -1, 1, -1, 1, -1], DW = [1, 1, 1, 1, 1.4142, 1.4142, 1.4142, 1.4142], CELL = SITE.CELL;
  class Grid {
    constructor(G) {
      const b = SITE.grid(G); this.cols = b.cols; this.rows = b.rows; this.block = b.block; const n = this.cols * this.rows;
      this.dyn = new Uint8Array(n); this.g = new Float32Array(n); this.seen = new Uint32Array(n); this.done = new Uint32Array(n); this.from = new Int32Array(n); this.gen = 0; this.hi = new Int32Array(8 * n); this.hf = new Float64Array(8 * n);
    }
    ci(x, y) { const c = clamp(Math.floor(x / CELL), 0, this.cols - 1), r = clamp(Math.floor(y / CELL), 0, this.rows - 1); return r * this.cols + c; }
    ok(i, tmp) { return !this.block[i] && !this.dyn[i] && !(tmp && tmp.has(i)); }
    nearest(i0, tmp) {
      const c0 = i0 % this.cols, r0 = (i0 / this.cols) | 0;
      for (let rad = 1; rad < 8; rad++) {
        let best = -1, bd = 1e9;
        for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== rad) continue;
          const c = c0 + dx, r = r0 + dy; if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) continue;
          const j = r * this.cols + c; if (!this.ok(j, tmp)) continue; const d = dx * dx + dy * dy; if (d < bd) { bd = d; best = j; }
        }
        if (best >= 0) return best;
      }
      return -1;
    }
    // straight line between two points with no blocked cell on it
    los(p, q, tmp) {
      const px = p.x, py = p.y, vx = q.x - px, vy = q.y - py, n = Math.ceil(Math.sqrt(vx * vx + vy * vy) / (CELL * 0.4)), cols = this.cols, C = cols - 1, R = this.rows - 1, B = this.block, D = this.dyn;
      for (let k = 1; k < n; k++) {
        let c = Math.floor((px + vx * k / n) / CELL), r = Math.floor((py + vy * k / n) / CELL); c = c < 0 ? 0 : c > C ? C : c; r = r < 0 ? 0 : r > R ? R : r;
        const i = r * cols + c; if (B[i] || D[i] || (tmp && tmp.has(i))) return false;
      }
      return true;
    }
    find(sx, sy, tx, ty, tmp) {
      let s = this.ci(sx, sy), t = this.ci(tx, ty);
      if (!this.ok(s, tmp)) s = this.nearest(s, tmp);
      if (!this.ok(t, tmp)) t = this.nearest(t, tmp);
      if (s < 0 || t < 0) return null;
      if (s === t || this.los({ x: sx, y: sy }, { x: tx, y: ty }, tmp)) return [{ x: tx, y: ty }];   // nothing in between
      const gen = ++this.gen, cols = this.cols, rows = this.rows, G = this.g, F = this.from, seen = this.seen, done = this.done, B = this.block, D = this.dyn;
      const tc = t % cols, tr = (t / cols) | 0;
      // the distance left, straight and diagonal steps; the small extra breaks ties towards the target, so far fewer cells are looked at
      const h = (c, r) => { const dx = c > tc ? c - tc : tc - c, dy = r > tr ? r - tr : tr - r; return (dx + dy - 0.5858 * (dx < dy ? dx : dy)) * 1.002; };
      const hi = this.hi, hf = this.hf; let hn = 0;
      const push = (i, f) => { let k = hn++; while (k > 0) { const p = (k - 1) >> 1; if (hf[p] <= f) break; hi[k] = hi[p]; hf[k] = hf[p]; k = p; } hi[k] = i; hf[k] = f; };
      const pop = () => { const top = hi[0], i = hi[--hn], f = hf[hn]; let k = 0; for (;;) { let m = 2 * k + 1; if (m >= hn) break; if (m + 1 < hn && hf[m + 1] < hf[m]) m++; if (hf[m] >= f) break; hi[k] = hi[m]; hf[k] = hf[m]; k = m; } hi[k] = i; hf[k] = f; return top; };
      G[s] = 0; seen[s] = gen; F[s] = -1; push(s, h(s % cols, (s / cols) | 0));
      let found = false;
      while (hn) {
        const i = pop(); if (done[i] === gen) continue; done[i] = gen; if (i === t) { found = true; break; }
        const c = i % cols, r = (i / cols) | 0, gi = G[i];
        for (let d = 0; d < 8; d++) {
          const nc = c + DX[d], nr = r + DY[d];
          if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
          const j = nr * cols + nc; if (done[j] === gen || B[j] || D[j] || (tmp && tmp.has(j))) continue;
          if (d > 3) { const u = r * cols + nc, v = nr * cols + c; if (B[u] || D[u] || B[v] || D[v] || (tmp && (tmp.has(u) || tmp.has(v)))) continue; }
          const ng = gi + DW[d];
          if (seen[j] !== gen || ng < G[j]) { seen[j] = gen; G[j] = ng; F[j] = i; push(j, ng + h(nc, nr)); }
        }
      }
      if (!found) return null;
      const cells = []; for (let i = t; i !== -1; i = F[i]) cells.push(i); cells.reverse();
      const pts = cells.filter((i, k) => !k || k === cells.length - 1 || cells[k + 1] - i !== i - cells[k - 1]).map(i => ({ x: (i % cols + .5) * CELL, y: (((i / cols) | 0) + .5) * CELL }));   // only where it turns
      pts[0] = { x: sx, y: sy }; pts[pts.length - 1] = { x: tx, y: ty };
      const out = []; let a = 0;
      while (a < pts.length - 1) { let b = a + 1; while (b + 1 < pts.length && this.los(pts[a], pts[b + 1], tmp)) b++; out.push(pts[b]); a = b; }
      return out;
    }
  }

  /* ---------- people and machines ---------- */
  const ROLE_NAME = { receiver: 'Receiver / QA', forklift: 'Reach-truck driver', autofork: 'Autonomous reach truck', picker: 'Picker', shipper: 'Shipper / loader', clerk: 'Dock clerk', supervisor: 'Ops supervisor', amr: 'AMR · pallet mover', agv: 'Autonomous forklift', driver: 'Forklift driver', mover: 'Pallet mover', tech: 'Controls technician', station: 'Station picker' };
  const FLOOR_ROLES = new Set(['receiver', 'forklift', 'picker', 'shipper', 'driver', 'mover', 'station']);
  const ASIDE = 99;   // waiting beside the wrap lanes with the next pallet, not in the numbered line
  // of the outbound trailers at a door, the one that leaves first among those with something to load
  function soonest(trucks, ok) { let best = null; for (const T of trucks) if (T.kind === 'out' && T.ph === 'docked' && !T.closing && (!best || T.depart < best.depart) && ok(T)) best = T; return best; }
  const PEDS = new Set(['clerk', 'supervisor', 'tech', 'station']);
  const ROBOTS = new Set(['autofork', 'amr', 'agv']);
  class Agent {
    constructor(role, name, home, wave = 0) {
      this.role = role; this.name = name; this.home = home; this.x = home.x; this.y = home.y; this.h = -Math.PI / 2; this.hd = this.h; this.wave = wave;
      this.job = null; this.si = -1; this.path = null; this.pi = 0; this.exitLen = 0; this.carry = null; this.mode = 'idle'; this.label = 'Starting shift';
      this.stepT = 0; this.blockT = 0; this.rer = false; this.cong = false; this.idleCheck = 0;
      this.inOffice = false; this.exitVia = null; this.onFoot = PEDS.has(role); this.parkAt = null; this.took = new Set(); this.nextWalk = 20 * 60;
      this.stats = { travel: 0, btravel: 0, busy: 0, walk: 0, hands: 0, wait: 0, brk: 0, jobs: 0 };
      this.bat = null; this.skill = null; this.isNew = false; this.zone = null; this.qAt = null; this.held = null; this.down = 0; this.was = null; this.leaving = false; this.flex = null; this.gone = false; this.since = 0; this.pathVer = 0; this.handWrap = false; this.plan = null;
    }
  }
  const slotPt = (G, s) => ({ x: s.bay.ax, y: G.posY(s.bay, s.pos) });
  const slotCode = s => `${s.bay.code}-${LV[s.lvl]}${s.lane ? s.pos + (s.k ? `·${s.k + 1}` : '') : s.rear ? s.pos + 2 : s.pos}`;

  /* ---------- walking routes ---------- */
  // Orders the stops of one trip and adds the turn points that make the picker follow the policy.
  // f, r: y of the front and rear cross-aisles; from, to: where the trip starts and ends (both in front).
  function routeStops(stops, policy, G, from, to) {
    const f = G.RACK_Y1 + 5, r = Math.max(3, G.RACK_Y0 - 5), by = new Map(), out = [];
    for (const s of stops) { if (!by.has(s.aisle)) by.set(s.aisle, []); by.get(s.aisle).push(s); }
    const X = n => G.aisles[n - 1].cx; let A = [...by.keys()].sort((a, b) => a - b); if (!A.length) return out;
    // sweep in the direction that keeps the walk to the first aisle and back from the last one short
    if (Math.abs(from.x - X(A[0])) + Math.abs(X(A[A.length - 1]) - to.x) > Math.abs(from.x - X(A[A.length - 1])) + Math.abs(X(A[0]) - to.x) + 1) A.reverse();
    const up = n => by.get(n).slice().sort((p, q) => q.pt.y - p.pt.y || p.pt.x - q.pt.x);   // front to rear
    const turn = (n, rear) => out.push({ turn: true, aisle: n, pt: { x: X(n), y: rear ? r : f } });
    const sshape = () => A.forEach((n, i) => { const rear = i % 2 === 0, last = i === A.length - 1; out.push(...(rear ? up(n) : up(n).reverse())); if (rear && !last) turn(n, true); else turn(n, false); });
    if (policy === 'return') A.forEach(n => { out.push(...up(n)); turn(n, false); });
    else if (policy === 'gap' && A.length > 2) {
      const split = n => {   // the stops before and after the widest stretch without a pick
        const L = up(n), y = [f, ...L.map(s => s.pt.y), r]; let g = 0, k = 0; for (let i = 0; i < y.length - 1; i++) if (y[i] - y[i + 1] > g) { g = y[i] - y[i + 1]; k = i; }
        return [L.slice(0, k), L.slice(k).reverse()];
      };
      const mid = A.slice(1, -1), last = A[A.length - 1]; out.push(...up(A[0])); turn(A[0], true);
      for (const n of mid) { const b = split(n)[1]; if (b.length) { out.push(...b); turn(n, true); } }
      out.push(...up(last).reverse()); turn(last, false);
      for (const n of mid.slice().reverse()) { const a = split(n)[0]; if (a.length) { out.push(...a); turn(n, false); } }
    } else if (policy === 'best') return ['sshape', 'return', 'gap'].map(p => shortest(routeStops(stops, p, G, from, to).filter(s => !s.turn), f, r, from, to)).sort((a, b) => a.ft - b.ft)[0].seq;
    else sshape();
    return out;
  }
  // walking distance between two points through the nearer cross-aisle
  const walk = (p, q, f, r) => p.aisle && p.aisle === q.aisle ? Math.abs(p.y - q.y) : Math.abs(p.x - q.x) + Math.min(Math.max(0, f - p.y) + Math.max(0, f - q.y), p.aisle && q.aisle ? (p.y - r) + (q.y - r) : Infinity);
  // shortest path found: from each of the other policies, keep reversing and moving stretches while the walk gets shorter
  function shortest(seq, f, r, from, to) {
    const n = seq.length;
    const P = [{ x: from.x, y: from.y }, ...seq.map(s => ({ x: s.pt.x, y: s.pt.y, aisle: s.aisle })), { x: to.x, y: to.y }], N = n + 2, D = Array.from({ length: N }, (_, i) => Float64Array.from({ length: N }, (_, j) => walk(P[i], P[j], f, r)));
    let T = Array.from({ length: N }, (_, i) => i), better = true, guard = 0;
    while (better && guard++ < 40) {
      better = false;
      for (let i = 1; i < N - 2; i++) for (let j = i + 1; j < N - 1; j++) if (D[T[i - 1]][T[j]] + D[T[i]][T[j + 1]] < D[T[i - 1]][T[i]] + D[T[j]][T[j + 1]] - 0.01) { let a = i, b = j; while (a < b) { const t = T[a]; T[a++] = T[b]; T[b--] = t; } better = true; }
      for (let L = 1; L <= 3; L++) for (let i = 1; i + L < N; i++) {
        const a = T[i - 1], b = T[i], c = T[i + L - 1], d = T[i + L], gain = D[a][b] + D[c][d] - D[a][d]; if (gain < 0.01) continue;
        let bk = -1, bg = 0.01;
        for (let k = 0; k < N - 1; k++) { if (k >= i - 1 && k < i + L) continue; const u = T[k], v = T[k + 1], g = gain - (D[u][b] + D[c][v] - D[u][v]); if (g > bg) { bg = g; bk = k; } }
        if (bk >= 0) { const seg = T.splice(i, L); T.splice(bk < i ? bk + 1 : bk + 1 - L, 0, ...seg); better = true; }
      }
    }
    let ft = 0; for (let i = 1; i < N; i++) ft += D[T[i - 1]][T[i]];
    return { ft, seq: T.slice(1, -1).map(i => seq[i - 1]) };
  }

  /* ================= manual warehouse ================= */
  class Sim {
    constructor(G, plan, cfg) {
      this.G = G; this.L = G; this.plan = plan; this.cfg = cfg; this.P = plan.set;
      this.tech = { ...(cfg.tech || {}) }; this.T = { ...TECH0, ...(cfg.perf || {}) };
      this.std = { ...STD0, ...(cfg.std || {}) }; if (G.pitch && !G.auto) this.std.pitch = G.pitch;   // lift heights follow the layout's level height
      if (this.tech.ptl) this.std.pickLine *= 1 - this.T.ptlCut / 100;
      this.LEN = plan.shift.len; this.carriers = plan.carriers.map(c => ({ ...c }));
      this.ops = Object.fromEntries(Object.keys(OPS0).map(k => [k, (cfg.ops && cfg.ops[k]) ?? plan.set[k] ?? OPS0[k]]));
      this.pace = { picker: this.ops.paceP / 100, forklift: this.ops.paceF / 100, driver: this.ops.paceF / 100, receiver: this.ops.paceD / 100, shipper: this.ops.paceD / 100, mover: this.ops.paceD / 100 };   // machines keep their own speed
      this.speed = { receiver: this.std.vRecv, forklift: this.std.vFork, autofork: this.std.vFork / this.T.afRatio, picker: this.std.vPick, shipper: this.std.vShip, clerk: this.std.vWalk, supervisor: this.std.vWalk, amr: this.T.amrSpeed, agv: 5.0, driver: this.std.vFork, mover: 4.6, tech: this.std.vWalk, station: this.std.vWalk };
      this.grid = new Grid(G); this.gridVer = 0;
      this.R = R32(plan.seed ^ 0x51ed27);
      this.t = 0; this.ended = false; this.log = []; this.logSeq = 0; this.tasks = []; this.drops = []; this.wrapQ = []; this.clerkQ = []; this.amrQ = [];
      this.seq = { lpn: 4100200, batch: 0 };
      this.k = { lines: 0, cases: 0, loadedOrders: 0, late: 0, short: 0, drops: 0, putbacks: 0, honey: 0, replen: 0, putaway: 0, received: 0, fullPal: 0, fullCases: 0, handWraps: 0,
        waitDrop: 0, waitRep: 0, aisleBlk: 0, cong: 0, pickTime: 0, pickLines: 0, wrapped: 0, loaded: 0, d2s: 0, d2sN: 0, lateDep: 0, scanned: 0, shuttle: 0, xfer: 0, trips: 0, handoffs: 0, swaps: 0, waitWrap: 0 };
      this.wrappers = (G.WRAPPERS || [{ ...G.WRAPPER, pt: G.WRAP_PT }]).map(w => ({ x: w.x, y: w.y, r: w.r, pt: w.pt, res: false, p: null, spin: false })); this.wrapper = this.wrappers[0];
      this.seats = G.SEATS.map(s => ({ ...s, taken: false }));
      this.breakWins = plan.shift.wins;
      this.dirtyRes = true;
      this.slotting(); this.initSpots(); this.initDemand(); this.initAgents(); this.callOuts(); if (!G.auto) this.initZones();
      this.R2 = R32(plan.seed ^ 0x3c6ef3); this.issues = []; this.happened = []; this.addLines = 0; this.addCases = 0; this.surprises = EVENTS.draw(this);
    }
    ev(text, kind = 'info') { this.log.unshift({ t: this.t, text, kind, id: ++this.logSeq }); if (this.log.length > 80) this.log.length = 80; }
    role(a) { return a.role; }

    /* --- product placement: faces by pick frequency near shipping, deep pick lanes to the fastest pallet movers, reserve near the face --- */
    slotting() {
      const P = this.plan, G = this.G, S = P.skus;
      this.ss = S.map(() => ({ locs: [], resOnly: false, slots: [], replen: null, drop: null, dropTask: null, need: 0, home: null }));
      const ox = G.EMPTY_STACK.x, cost = l => Math.abs(l.x - ox) * 0.55 + (G.RACK_Y1 - l.y) * 1.0;
      const pol = this.ops.placement, R2 = R32(P.seed ^ 0x2f6b1d);
      const locs = G.pickLocs.slice().sort((a, b) => cost(a) - cost(b) || a.i - b.i);
      if (pol === 'random') shuffle(locs, R2);
      if (pol === 'family') { const near = l => Math.abs(G.aisles[l.aisle - 1].cx - ox); locs.sort((a, b) => near(a) - near(b) || a.aisle - b.aisle || b.y - a.y || a.i - b.i); }   // fill aisle by aisle so each category sits together
      const deep = locs.filter(l => l.deep > 1), flat = locs.filter(l => l.deep === 1);
      const want = S.filter(s => s.l > 0 && s.v > 0).sort((a, b) => b.l - a.l || a.i - b.i);
      // faces chosen product by product: today's, or the ones worked out from past orders
      const own = pol === 'today' ? new Map(SLOT.today(G, want).map(([i, l]) => [i, l.i])) : pol === 'smart' && P.learn ? new Map((this.slotFit = SLOT.smartFaces(G, want, P.learn, this.ops.route)).faces) : null, used = own && new Set(own.values());
      if (pol === 'family') { const w = {}; for (const s of want) w[s.cat] = (w[s.cat] || 0) + s.l; want.sort((a, b) => w[b.cat] - w[a.cat] || (a.cat < b.cat ? -1 : a.cat > b.cat ? 1 : 0) || b.l - a.l || a.i - b.i); }
      const pv = s => s.v / s.cpp;
      const fastPal = new Set(want.slice().sort((a, b) => pv(b) - pv(a)).slice(0, deep.length).filter(s => pv(s) >= 0.35).map(s => s.i));
      let di = 0, fi = 0;
      const take = s => { if (fastPal.has(s.i) && di < deep.length) return deep[di++]; if (fi < flat.length) return flat[fi++]; if (di < deep.length) return deep[di++]; return null; };
      for (const s of want) {
        const n = pv(s) > 1.2 && (fi + di) < locs.length - want.length * 0.2 ? 2 : 1;
        for (let k = 0; k < n; k++) {
          let loc = own && !k && own.has(s.i) ? G.pickLocs[own.get(s.i)] : null; if (!loc) do loc = take(s); while (loc && used && used.has(loc.i)); if (!loc) break;
          loc.sku = s.i; loc.cap = Math.max(1, Math.round(s.cpp * loc.deep)); loc.qty = Math.max(1, Math.round(loc.cap * s.fill)); this.ss[s.i].locs.push(loc);
        }
      }
      for (const s of S) if (!this.ss[s.i].locs.length) this.ss[s.i].resOnly = true;
      this.nResOnly = S.filter(s => s.l > 0 && this.ss[s.i].resOnly).length;
      this.nFaced = S.filter(s => this.ss[s.i].locs.length).length;
      const nA = G.aisles.length; this.unplaced = 0; this.resNeed = 0;
      for (const s of S.slice().sort((a, b) => b.v - a.v || a.i - b.i)) {
        const st = this.ss[s.i];
        const inFaces = st.locs.reduce((a, l) => a + Math.ceil(l.qty / s.cpp), 0), res = Math.max(0, s.stock - inFaces); this.resNeed += res;
        const ref = st.locs.length ? { aisle: st.locs[0].aisle, b: st.locs[0].b } : { aisle: 1 + ((s.i * 7) % nA), b: 3 + (s.i % Math.max(1, G.NB - 4)) };
        for (let k = 0; k < res; k++) { const sl = this.bestFree(ref, s.i); if (!sl) { this.unplaced += res - k; break; } this.place(sl, s.i); }
        if (st.resOnly && st.slots.length) this.setHome(s.i);
      }
    }
    setHome(sku) {
      const G = this.G, st = this.ss[sku], s0 = st.slots[0], bay = s0.bay, a = G.aisles[bay.line.aisle - 1], dy = G.posY(bay, s0.pos);
      st.home = { aisle: bay.line.aisle, b: bay.b, code: bay.code, aisleObj: a, dx: a.cx, dy, fork: { x: a.cx, y: dy + 5.4 }, pick: { x: a.cx + 2.8, y: dy + 6.5 } };
    }
    place(s, sku) { this.sv = (this.sv || 0) + 1; s.sku = sku; s.res = false; if (s.lane) { s.lane.n++; s.lane.sku = sku; s.lane.res = false; } this.ss[sku].slots.push(s); this.dirtyRes = true; }
    refFor(sku) { const st = this.ss[sku]; if (st.locs.length) return { aisle: st.locs[0].aisle, b: st.locs[0].b }; return st.home || { aisle: 1, b: 8 }; }
    freeSlot(s, sku) {
      if (s.lane) { const ln = s.lane; return !ln.res && ln.n < ln.depth && s === ln.slots[ln.n] && (ln.n === 0 || ln.sku === sku); }
      if (s.sku >= 0 || s.res) return false;
      if (s.rear) return s.front.sku < 0 && !s.front.res;
      return !(s.back && s.back.res);
    }
    bestFree(ref, sku) {
      // racks full: remember the miss until a position frees up, so idle forklifts do not rescan every tick
      if (this.nfV !== (this.sv || 0)) { this.nfV = this.sv || 0; this.nf = new Set(); }
      const key = sku == null ? -1 : sku; if (this.nf.has(key)) return null;
      const G = this.G, nA = G.aisles.length, S = this.plan.skus; let best = null, bs = 1e9;
      const left = sku != null && sku >= 0 ? this.ss[sku].slots.length : 0, few = sku != null && sku >= 0 && S[sku].stock < 3;
      for (let d = 0; d < nA; d++) {
        if (best && d * 20 > bs) break;
        for (const an of (d === 0 ? [ref.aisle] : [ref.aisle - d, ref.aisle + d])) {
          if (an < 1 || an > nA) continue;
          for (const s of G.byAisle[an]) {
            if (!this.freeSlot(s, sku)) continue;
            let sc = d * 20 + Math.abs(s.bay.b - ref.b) * 8.5 + s.lvl * 2.2 + (s.rear ? -0.5 : 0);
            if (s.lane) sc += s.lane.n > 0 ? -14 : few ? 26 : left > 0 ? 6 : 2;   // top up a lane of the same SKU; slow SKUs keep out of deep lanes
            if (sc < bs) { bs = sc; best = s; }
          }
        }
      }
      if (!best) this.nf.add(key);
      return best;
    }
    bestSrc(sku, ref) {
      let best = null, bs = 1e9;
      for (const s of this.ss[sku].slots) {
        if (s.lane) { const ln = s.lane; if (ln.res || s !== ln.slots[ln.n - 1]) continue; }
        else { if (s.res || (s.rear && s.front.res)) continue; }
        let sc = s.lvl * 2.5 + Math.abs(s.bay.line.aisle - ref.aisle) * 20 + Math.abs(s.bay.b - ref.b) * 8.5;
        if (s.rear && !s.lane) sc += (s.front.sku >= 0 && s.front.sku !== sku && !this.tech.shuttle) ? 45 : 3;
        if (sc < bs) { bs = sc; best = s; }
      }
      return best;
    }
    reserve(s) { if (s.lane) s.lane.res = true; else s.res = true; }
    takeSlot(s) {
      const st = this.ss[s.sku]; const k = st.slots.indexOf(s); if (k >= 0) st.slots.splice(k, 1);
      this.sv = (this.sv || 0) + 1; s.sku = -1; s.res = false; if (s.lane) { const ln = s.lane; ln.n = Math.max(0, ln.n - 1); if (!ln.n) ln.sku = -1; ln.res = false; } this.dirtyRes = true;
    }

    initSpots() {
      const G = this.G;
      this.inSpots = G.inSpots.map(s => ({ ...s, p: null, res: false }));
      this.wrapSpots = G.wrapSpots.map(s => ({ ...s, p: null, res: false }));
      const nLane = Math.min(G.LANES.length, this.carriers.length); this.laneSpots = G.laneSpots.filter(s => s.lane < nLane).map(s => ({ ...s, p: null, res: false, lres: false }));
      this.pdSpots = G.pd.map((arr, ai) => arr.map(s => ({ ...s, aisle: ai + 1, p: null, res: false })));
      this.outBuf = [0, 1, 2].map(k => ({ x: G.WRAP_PT.x + 6.5, y: G.WRAP_PT.y - 4.4 + k * 4.4, p: null, res: false }));
    }
    initDemand() {
      const P = this.plan, G = this.G;
      this.ordersS = P.orders.map(o => ({ ...o, loaded: 0, nUnits: o.units.length, done: false, late: false }));
      this.units = P.units.map(u => ({ ...u, status: 'wait' }));
      // waves: orders wait for the next release; one that would then be too late for its truck goes straight to the floor
      this.waves = [];
      if (this.ops.pickMethod === 'wave' && !G.auto) {
        const W = clamp(this.ops.waveMin, 15, 240) * 60;
        for (const u of this.units) { const w = Math.ceil(u.release / W) * W; if (w <= this.carriers[u.carrier].depart - 80 * 60) u.release = w; }
        this.units.sort((a, b) => a.release - b.release || a.i - b.i);
        this.waves = [...new Set(this.units.map(u => u.release))].filter(t => t % W === 0).map((t, i) => ({ n: i + 1, t, units: this.units.filter(u => u.release === t).length }));
      }
      this.relIdx = 0; this.carDeparted = this.carriers.map(() => false); this.rcv = [];
      this.doors = G.DOORS.map(d => ({ ...d, truck: null, log: [] }));
      this.stalls = G.STALLS.map((x, i) => ({ id: 'Y' + (i + 1), x, truck: null, log: [] }));
      this.trucks = [];
      const base = { ph: 'sched', rx: 0, ry: G.ROAD_Y, phi: Math.PI, door: null, stall: null, mv: null, active: 0, tl: {} };
      for (const t of P.inT) this.trucks.push({ ...base, tl: {}, kind: 'in', id: t.id, label: t.id, partner: t.vendor, po: t.po, appt: t.appt, arrive: t.arrive, pallets: t.pallets.slice(), total: t.pallets.length, remaining: t.pallets.length });
      for (const t of P.outT) { const c = this.carriers[t.carrier]; this.trucks.push({ ...base, tl: {}, kind: 'out', id: t.id, label: c.short, partner: c.name, carrier: c.id, appt: t.appt, arrive: t.arrive, depart: t.depart, loaded: [], closing: false, sealReq: false, sealed: false }); }
    }
    initAgents() {
      const c = this.cfg, G = this.G, H = G.homes; this.agents = [];
      const add = (role, n, pre, spot) => { for (let i = 0; i < n; i++) this.agents.push(new Agent(role, `${pre}${i + 1}`, spot(i), i % 2)); };
      add('receiver', c.receivers, 'R', H.receiver);
      add(this.tech.af ? 'autofork' : 'forklift', c.forklifts, this.tech.af ? 'AF' : 'F', H.forklift);
      add('picker', c.pickers, 'P', H.picker);
      add('shipper', c.shippers, 'S', H.shipper);
      if (this.tech.amr) add('amr', clamp(c.amrs || 2, 1, 8), 'M', H.amr);
      this.officeCrew();
    }

    // sick calls and new hires, drawn once per day; every role keeps at least one person
    callOuts() {
      const R = R32(this.plan.seed ^ 0x77aa31), o = this.ops, people = () => this.agents.filter(a => FLOOR_ROLES.has(a.role) && a.role !== 'station');
      let n = Math.round(people().length * o.absentP / 100); const out = {};
      for (const a of shuffle(people(), R)) { if (n <= 0) break; if (this.agents.filter(b => b.role === a.role).length < 2) continue; this.agents.splice(this.agents.indexOf(a), 1); out[a.role] = (out[a.role] || 0) + 1; n--; }
      this.absent = out; const w = { receiver: 'receiver', forklift: 'driver', driver: 'driver', picker: 'picker', shipper: 'shipper', mover: 'mover' };
      const txt = Object.entries(out).map(([r, c]) => `${c} ${w[r] || r}${c > 1 ? 's' : ''}`).join(', '); if (txt) this.ev(`Called in sick today: ${txt}`, 'alert');
      const crew = shuffle(people(), R), k = Math.round(crew.length * o.newP / 100); crew.slice(0, k).forEach(a => { a.skill = NEW_PACE; a.isNew = true; });
      if (!this.G.auto) for (const a of this.agents) if (a.role === 'forklift' || a.role === 'autofork') a.bat = 0.9 + 0.1 * R();
    }
    /* --- pick zones: aisles split so each zone holds an even share of the day's lines; pallets pass at the rack ends --- */
    initZones() {
      this.zones = []; this.handSpots = []; if (this.ops.pickMethod !== 'zone') return;
      const G = this.G, S = this.plan.skus, pk = this.agents.filter(a => a.role === 'picker'), nA = G.aisles.length, w = new Float64Array(nA + 1);
      for (const s of S) { if (!(s.l > 0)) continue; const st = this.ss[s.i], at = st.locs.length ? st.locs[0].aisle : st.home ? st.home.aisle : 0; if (at) w[at] += s.l; }
      const n = clamp(Math.round(this.ops.zones), 1, Math.min(8, nA, pk.length)), tot = w.reduce((a, b) => a + b, 0) || 1; let acc = 0, z = 0;
      this.zoneAt = new Int8Array(nA + 1); const Z = Array.from({ length: n }, (_, k) => ({ k, name: 'ABCDEFGH'[k], aisles: [], spots: [], w: 0 }));
      for (let a = 1; a <= nA; a++) {   // move to the next zone at an even share, and always leave one aisle for each zone to come
        if (Z[z].aisles.length && z < n - 1 && (acc + w[a] / 2 >= tot * (z + 1) / n || nA - a + 1 <= n - 1 - z)) z++;
        Z[z].aisles.push(a); Z[z].w += w[a]; this.zoneAt[a] = z; acc += w[a];
      }
      for (const q of Z) {
        const y = G.RACK_Y1 + 3.4;
        for (const n0 of q.aisles) { const a = G.aisles[n0 - 1], b = G.aisles[n0], mid = b ? (a.x1 + b.x0) / 2 : a.x1 + 4; q.spots.push({ x: mid - 2.2, y, p: null, res: false, zone: q.k }, { x: mid + 2.2, y, p: null, res: false, zone: q.k }); }
        q.x0 = G.aisles[q.aisles[0] - 1].x0; q.x1 = G.aisles[q.aisles[q.aisles.length - 1] - 1].x1; q.cx = (q.x0 + q.x1) / 2;
        this.handSpots.push(...q.spots);
      }
      // pallets start at the end of the building farther from the wrapper and finish nearest to it
      const wx = G.WRAP_Q.x; this.zoneDir = Math.abs(Z[0].cx - wx) >= Math.abs(Z[n - 1].cx - wx) ? 1 : -1;
      pk.forEach((a, i) => { a.zone = i % n; const q = Z[a.zone], f = (Math.floor(i / n) + 0.5) / Math.ceil(pk.length / n); a.home = { x: q.x0 + (q.x1 - q.x0) * f, y: G.RACK_Y1 + 8 }; a.x = a.home.x; a.y = a.home.y; });
      this.zones = Z;
    }

    /* --- office routes --- */
    officeVia(room, D) { const R = this.G.ROOMS[room], O = this.G.OFF; return [D.in, { x: R.door.x, y: O.corrY }, { x: R.door.x, y: R.door.y }, { x: R.door.x, y: R.door.y - 3.5 }, { x: R.seat.x, y: R.seat.y }]; }
    // one dock clerk checks trucks in and seals them out; past about 40 trucks a day a second or third one shares the desk work
    officeCrew() {
      const G = this.G, P = this.plan, trucks = P.inT.length + P.outT.filter(t => t.pallets).length, n = clamp(Math.ceil(trucks / 42), 1, 3);
      for (const [role, name, room, k] of [...Array.from({ length: n }, (_, i) => ['clerk', `C${i + 1}`, 'ship', i]), ['supervisor', 'SV', 'mgr', 0]]) {
        const s = G.ROOMS[room].seat, a = new Agent(role, name, { x: s.x + [0, 8, -4][k], y: s.y }); a.seat = { x: a.x, y: a.y }; a.inOffice = true; a.exitVia = this.officeExit(room); this.agents.push(a);
      }
    }
    officeExit(room) { const G = this.G, R = G.ROOMS[room], D = room === 'mgr' ? G.ODE : G.ODW; return [{ x: R.door.x, y: R.door.y - 3.5 }, { x: R.door.x, y: R.door.y }, { x: R.door.x, y: G.OFF.corrY }, { ...D.in }, { ...D.out }]; }
    toSeat(a, room) {
      if (a.inOffice) return [];
      const D = room === 'mgr' ? this.G.ODE : this.G.ODW;
      return [
        { t: 'go', to: D.out, label: 'Back to the office' },
        { t: 'go', direct: true, pts: this.officeVia(room, D), to: a.seat || this.G.ROOMS[room].seat, label: 'Back to the office' },
        { t: 'call', fn: () => { a.inOffice = true; a.exitVia = this.officeExit(room); } },
      ];
    }

    /* --- task requests --- */
    rmTask(t) { const k = this.tasks.indexOf(t); if (k >= 0) this.tasks.splice(k, 1); }
    reqReplen(sku, loc, urgent) {
      const st = this.ss[sku];
      if (st.replen) { if (urgent) st.replen.urgent = true; return; }
      if (!st.slots.length && !urgent) return;
      const t = { type: 'replen', sku, loc, urgent, created: this.t, assigned: null, pt: { x: loc.x, y: loc.y } };
      st.replen = t; this.tasks.push(t);
    }
    checkReplen(sku, loc) { const s = this.plan.skus[sku], cpl = s.cpl || 0, room = loc.cap - loc.qty; if (room >= Math.min(s.cpp, loc.cap * 0.6) && loc.qty <= Math.max(2, Math.round(loc.cap * 0.2), Math.min(Math.ceil(1.5 * cpl), Math.floor(loc.cap * 0.6)))) this.reqReplen(sku, loc, false); }
    reqDrop(sku) {
      const st = this.ss[sku]; const t = { type: 'drop', sku, created: this.t, assigned: null, pt: st.home.fork }; st.dropTask = t; this.tasks.push(t);
      this.ev(`No pick face for ${this.plan.skus[sku].id} · reserve drop requested at ${st.home.code}`, 'alert');
    }
    maybePutback(sku) {
      const st = this.ss[sku], d = st.drop; if (!d || d.leaving || d.putTask || st.need > 0) return;
      const t = { type: 'putback', sku, drop: d, created: this.t, assigned: null, pt: d.fork }; d.putTask = t; this.tasks.push(t);
    }
    blockDrop(d, sign) {
      const a = d.aisleObj, g = this.grid;
      for (let r = Math.floor((d.y - 2.6) / CELL); r <= Math.floor((d.y + 2.6) / CELL); r++)
        for (let c = Math.floor(a.x0 / CELL); c <= Math.floor(a.x1 / CELL); c++) {
          const x = (c + .5) * CELL, y = (r + .5) * CELL; if (x < a.x0 - .2 || x > a.x1 + .2 || y < d.y - 2.9 || y > d.y + 2.9) continue;
          const i = r * g.cols + c; g.dyn[i] = Math.max(0, g.dyn[i] + sign);
        }
      this.gridVer++;
    }

    /* --- main step --- */
    // receipts: release a truck's pallets for putaway once its receipt closes, or early when inbound staging is nearly full
    receipts() {
      if (this.inSpots && this.inSpots.length && (this.t % 30) < 0.5) {
        const free = this.inSpots.filter(s => !s.p && !s.res).length;
        if (free < Math.max(3, this.inSpots.length * 0.12)) { const T = this.trucks.filter(x => x.held && x.held.length).sort((x, y) => (x.tl.gate ?? 0) - (y.tl.gate ?? 0))[0]; if (T) this.releaseHeld(T, 'Inbound staging nearly full · receiving by pallet'); }
      }
    }
    toPutaway(spot, pal) {
      if (this.tech.amr) this.amrQ.push({ type: 'xfer', spot, pal, created: this.t, assigned: null });
      else this.tasks.push({ type: 'putaway', spot, pal, created: this.t, assigned: null, pt: { x: spot.x, y: spot.y } });
    }
    releaseHeld(T, why) {
      for (const { spot, pal } of T.held) { pal.stage = 'ready'; this.toPutaway(spot, pal); }
      this.ev(`${why} · ${T.id}: ${T.held.length} pallet${T.held.length > 1 ? 's' : ''} released for putaway`, 'in'); T.held = [];
    }
    step(dt) {
      if (this.ended) return;
      this.t += dt;
      for (const T of this.trucks) this.truckStep(T, dt);
      this.receipts(); EVENTS.step(this);
      this.release();
      for (const a of this.agents) this.tick(a, dt);
      if (this.leavers) { this.agents = this.agents.filter(a => !a.gone); this.leavers = false; }
      for (const d of this.drops) if (!d.gone) this.k.aisleBlk += dt;
      this.k.wrapBusy = (this.k.wrapBusy || 0) + dt * this.wrappers.filter(w => w.res).length / this.wrappers.length;   // the wrappers' busy time
      if (this.t >= this.LEN) { this.t = this.LEN; this.ended = true; this.ev('Shift ended', 'info'); }
    }
    runTo(t) { while (!this.ended && this.t < t) this.step(0.5); }
    release() {
      const U = this.units;
      while (this.relIdx < U.length && U[this.relIdx].release <= this.t) {
        const u = U[this.relIdx++]; u.status = this.carDeparted[u.carrier] ? 'late' : 'ready';
        if (u.full && u.status === 'ready') this.reqFull(u);
      }
      if (this.waves.length && !this.waves[0].done) { const w = this.waves[0]; if (this.t >= w.t) { this.waves.shift(); this.ev(`Wave ${w.n} released · ${w.units} pallet${w.units === 1 ? '' : 's'} to pick`, 'pick'); } }
    }
    reqFull(u) {
      const st = this.ss[u.lines[0].sku];
      if (!st.slots.length) { u.status = 'loaded'; this.k.short++; const o = this.ordersS[u.order]; o.loaded++; if (o.loaded === o.nUnits && !o.done) { o.done = true; this.k.loadedOrders++; } this.ev(`Stock-out: no reserve pallet of ${this.plan.skus[u.lines[0].sku].id} for a full-pallet order`, 'alert'); return; }
      u.status = 'picking'; this.tasks.push({ type: 'full', unit: u, sku: u.lines[0].sku, created: this.t, assigned: null, pt: this.ss[u.lines[0].sku].slots[0] ? slotPt(this.G, this.ss[u.lines[0].sku].slots[0]) : this.G.EMPTY_STACK }); }

    /* --- trucks: road, gate, yard, door, road --- */
    freeDoor(kind) { return this.doors.find(d => d.kind === kind && !d.truck && !d.down); }
    backMv(x0, tx, ty) { const RY = this.G.ROAD_Y; return { u: 0, dur: this.std.back, p0: { x: x0, y: RY }, p1: { x: tx + 3, y: RY - 2 }, p2: { x: tx, y: ty }, a0: Math.PI, a1: Math.PI / 2 }; }
    pullMv(x0, y0, ex) { const RY = this.G.ROAD_Y; return { u: 0, dur: this.std.pull, p0: { x: x0, y: y0 }, p1: { x: x0, y: RY - 2 }, p2: { x: ex, y: RY }, a0: Math.PI / 2, a1: Math.PI }; }
    mvStep(T, dt) { const m = T.mv; m.u = Math.min(1, m.u + dt / m.dur); const e = ease(m.u), q = 1 - e; T.rx = q * q * m.p0.x + 2 * q * e * m.p1.x + e * e * m.p2.x; T.ry = q * q * m.p0.y + 2 * q * e * m.p1.y + e * e * m.p2.y; T.phi = m.a0 + (m.a1 - m.a0) * e; return m.u >= 1; }
    truckStep(T, dt) {
      const t = this.t, G = this.G, H = G.H, TRK_V = 14;
      switch (T.ph) {
        case 'sched': if (t >= T.arrive) { T.ph = 'in'; T.rx = G.GATE_X + G.RIG + 110; T.ry = G.ROAD_Y; T.phi = Math.PI; } break;
        case 'in':
          T.rx -= TRK_V * dt;
          if (T.rx <= G.GATE_X + G.RIG) {
            T.rx = G.GATE_X + G.RIG; T.ph = 'gate'; T.gt = 0; T.tl.gate = t;
            const dv = Math.round((t - T.appt) / 60);
            this.ev(`${T.id} at the gate · ${T.partner} · ${Math.abs(dv) <= 15 ? 'on time' : dv > 0 ? `${dv} min late` : `${-dv} min early`}`, Math.abs(dv) > 15 ? 'warn' : (T.kind === 'in' ? 'in' : 'out'));
          }
          break;
        case 'gate':
          T.gt += dt;
          if (T.gt >= this.std.gate) {
            const queued = this.trucks.some(o => o !== T && o.kind === T.kind && o.ph === 'yard');
            const d = queued ? null : this.freeDoor(T.kind);
            if (d) { d.truck = T; T.door = d; T.target = { x: d.x, y: H + 0.5, dock: true }; T.ph = 'drive'; }
            else { const s = this.stalls.find(s => !s.truck); if (s) { s.truck = T; T.stall = s; T.target = { x: s.x, y: H + 3, dock: false }; T.ph = 'drive'; } else T.tl.gateWait = (T.tl.gateWait || 0) + dt; }
          }
          break;
        case 'drive': {
          const goal = T.target.x + 25; T.rx = Math.max(goal, T.rx - TRK_V * dt);
          if (T.rx <= goal) { T.ph = 'back'; T.mv = this.backMv(T.rx, T.target.x, T.target.y); (T.target.dock ? T.door : T.stall).log.push({ T, t0: t, t1: null }); }
          break;
        }
        case 'back':
          if (this.mvStep(T, dt)) {
            if (T.target.dock) { T.ph = 'docked'; T.tl.dock = t; this.onDocked(T); }
            else { T.ph = 'yard'; T.tl.yardIn = t; this.ev(`${T.id} parked in yard stall ${T.stall.id} · all ${T.kind === 'in' ? 'receiving' : 'shipping'} doors busy`, 'warn'); }
          }
          break;
        case 'yard': {
          const first = this.trucks.reduce((b, o) => o.kind === T.kind && o.ph === 'yard' && (!b || (o.kind === 'out' && o.depart < b.depart)) ? o : b, null);   // the next door goes to the one that leaves first
          const d = first === T ? this.freeDoor(T.kind) : null;
          if (d) { d.truck = T; T.door = d; T.tl.yardOut = t; const sx = T.stall.x; T.mv = this.pullMv(sx, H + 3, Math.max(sx - 12, d.x + 25)); T.after = 'toDoor'; T.ph = 'pull'; }
          break;
        }
        case 'docked': this.dockedStep(T); break;
        case 'pull':
          if (this.mvStep(T, dt)) {
            if (T.after === 'toDoor') { const s = T.stall, lg = s.log[s.log.length - 1]; if (lg) lg.t1 = t; s.truck = null; T.stall = null; T.target = { x: T.door.x, y: H + 0.5, dock: true }; T.ph = 'drive'; }
            else { const lg = T.door.log[T.door.log.length - 1]; if (lg) lg.t1 = t; T.door.truck = null; T.tl.out = t; T.ph = 'out'; }
          }
          break;
        case 'out': T.rx -= TRK_V * dt; if (T.rx - G.RIG < -90) T.ph = 'gone'; break;
      }
    }
    onDocked(T) {
      if (T.kind === 'in') { this.ev(`${T.id} docked at ${T.door.id} · ${T.total} pallets from ${T.partner}`, 'in'); this.clerkQ.push({ type: 'verify', T }); }
      else this.ev(`${T.partner} trailer docked at ${T.door.id} · cut-off ${this.clock(T.depart)}`, 'out');
    }
    clock(t) { const m = Math.floor((this.plan.shift.start + t) / 60); return pad2(Math.floor(m / 60) % 24) + ':' + pad2(((m % 60) + 60) % 60); }
    outstanding(ci) { return this.units.some(u => u.carrier === ci && ['wait', 'ready', 'picking', 'wrapq'].includes(u.status)); }
    dockedStep(T) {
      if (T.kind === 'in') { if (T.remaining === 0 && T.active === 0) this.pullOut(T); return; }
      const t = this.t;
      if (t >= T.depart) T.closing = true;
      else if (!T.closing && t >= T.depart - 20 * 60 && T.active === 0 && !this.laneSpots.some(s => s.p && s.p.carrier === T.carrier) && !this.outBuf.some(s => s.p && s.p.carrier === T.carrier) && !this.outstanding(T.carrier)) T.closing = true;
      if (T.closing && T.active === 0) {
        if (!T.sealReq) { T.sealReq = true; this.clerkQ.push({ type: 'seal', T }); }
        if (T.sealed && t >= T.depart - 10 * 60) this.pullOut(T);
      }
    }
    pullOut(T) {
      T.tl.undock = this.t;
      if (T.kind === 'out') { this.departOut(T); if (this.t > T.depart + 60) this.k.lateDep++; }
      else this.ev(`${T.id} unloaded · pulling out of ${T.door.id}`, 'in');
      T.mv = this.pullMv(T.door.x, this.G.H + 0.5, T.door.x - 12); T.after = 'exit'; T.ph = 'pull';
    }
    departOut(T) {
      this.carDeparted[T.carrier] = true; let late = 0;
      for (const o of this.ordersS) if (o.carrier === T.carrier && !o.done) { o.late = true; late++; }
      this.k.late += late;
      for (const u of this.units) if (u.carrier === T.carrier && (u.status === 'wait' || u.status === 'ready')) u.status = 'late';
      let held = 0; for (const s of this.laneSpots) if (s.p && !s.lres && s.p.carrier === T.carrier) { this.holdPal(s.p); s.p = null; held++; }
      this.ev(`${T.partner} departed ${T.door.id} · ${T.loaded.length} pallets${late ? ` · ${late} order${late > 1 ? 's' : ''} missed the truck` : ''}${held ? ` · ${held} staged pallet${held > 1 ? 's' : ''} moved to the next-day hold` : ''}`, late ? 'alert' : 'out');
    }


    /* --- agents --- */
    breakStart(a, w) { return w.start + (w.wave ? a.wave * w.wave : a.role === 'station' ? a.wave * w.len : 0); }   // lunch runs in two waves; pick stations relieve each other so half keep running
    dueBreak(a) {
      for (const w of this.breakWins) { const s = this.breakStart(a, w); if (this.t >= s && this.t < s + 3600 && !a.took.has(w.id)) return w; }
      return null;
    }
    // extra pickers for the rest of the shift, through the staff door
    addPickers(n) {
      const names = [], G = this.G; let top = Math.max(0, ...this.agents.filter(a => /^P\d+$/.test(a.name)).map(a => +a.name.slice(1)));
      for (let i = 0; i < n; i++) {
        const a = new Agent('picker', `P${++top}`, G.homes.picker(this.agents.filter(b => b.role === 'picker').length), i % 2); a.x = (G.STAFF_DOOR.x0 + G.STAFF_DOOR.x1) / 2; a.y = G.H - 2.5; a.since = this.t; a.skill = NEW_PACE; a.isNew = true;
        for (const w of this.breakWins) if (this.t > w.start) a.took.add(w.id);
        this.toZone(a); this.agents.push(a); names.push(a.name);
      }
      return names;
    }
    toZone(a) { if (!this.zones.length) return; const n = z => this.agents.filter(b => b.role === 'picker' && b.zone === z.k).length, z = this.zones.slice().sort((x, y) => n(x) - n(y))[0]; a.zone = z.k; a.home = { x: z.cx, y: this.G.RACK_Y1 + 8 }; }
    goHome(a) { const D = this.G.STAFF_DOOR; return { name: 'Going home', busy: false, lock: true, steps: [{ t: 'go', to: a.home, label: 'Parking the pallet jack' }, { t: 'call', fn: () => { a.onFoot = true; } }, { t: 'go', to: { x: (D.x0 + D.x1) / 2, y: this.G.H - 2.5 }, label: 'Going home sick' }, { t: 'call', fn: () => { a.gone = true; this.leavers = true; } }] }; }
    tick(a, dt) {
      if (a.gone) return;
      if (a.down) { if (this.t < a.down) { a.stats.down = (a.stats.down || 0) + dt; return; } a.down = 0; a.mode = a.was.mode; a.label = a.was.label; }
      if ((a.leaving || a.flex) && !a.held && (!a.job || (!a.job.busy && !a.job.lock))) {
        if (a.leaving) { a.leaving = false; a.job = this.goHome(a); a.si = -1; this.advance(a); }
        else { a.role = a.flex; a.flex = null; a.job = null; a.home = this.G.homes.picker(this.agents.filter(b => b.role === 'picker').length); this.toZone(a); }
      }
      if (FLOOR_ROLES.has(a.role) && this.breakWins.length && (!a.job || (!a.job.busy && !a.job.lock))) {
        const w = this.dueBreak(a); if (w) { a.took.add(w.id); a.job = this.breakJob(a, w); a.si = -1; this.advance(a); }
      }
      // a pick trip runs 20 to 40 min, so a picker parks the jack and takes the break on time, then carries on with the same trip
      else if (a.role === 'picker' && this.breakWins.length && a.job && a.job.busy && !a.held && !a.job.steps[a.si]?.direct && a.mode !== 'work') {
        const w = this.dueBreak(a), s0 = w && this.breakStart(a, w);
        if (w && (this.t > s0 + 240 || (a.mode === 'wait' && a.stepT > 5))) { a.took.add(w.id); a.held = { job: a.job, si: a.si, carry: a.carry, t: this.t }; a.job = this.breakJob(a, w, true); a.si = -1; this.advance(a); }
      }
      if (!a.job && a.held) { const h = a.held; a.held = null; a.job = h.job; a.si = h.si - 1; if (h.job.start != null) h.job.start += this.t - h.t; this.advance(a); if (!a.job) return; }
      if (!a.job && a.bat != null && a.bat < BATT.low + (this.ops.battery === 'lithium' ? 0.05 : 0)) { a.job = this.chargeJob(a); a.si = -1; this.advance(a); }
      if (!a.job) { a.job = this.nextJob(a); a.si = -1; this.advance(a); if (!a.job) return; }
      if (a.bat != null) { if (a.job.busy) a.bat = Math.max(0.02, a.bat - dt * 0.8 / BATT.run); else if (this.ops.battery === 'lithium' && (a.parkAt || (a.mode === 'idle' && dist(a, a.home) < 1.5))) a.bat = Math.min(1, a.bat + dt / BATT.fast); }
      if (!a.job.busy && !a.job.lock) {
        a.idleCheck += dt;
        if (a.idleCheck > 3) { a.idleCheck = 0; const j = this.realJob(a); if (j) { a.job = j; a.si = -1; this.advance(a); if (!a.job) return; } }
      }
      const st = a.job.steps[a.si]; if (!st) { a.job = null; return; }
      if (a.job.busy) { a.stats.busy += dt; if (st.t === 'go') a.stats.walk += dt; else if (st.t === 'work') a.stats.hands += dt; }
      a.cong = false;
      if (st.t === 'go') this.move(a, st, dt);
      else if (st.t === 'work') { a.stepT += dt; if (a.stepT >= st.d) { if (st.done) st.done(); this.advance(a); } }
      else if (st.t === 'wait') {
        if (st.until()) this.advance(a);
        else {
          a.stepT += dt; a.stats.wait += dt;
          if (st.kind === 'drop') this.k.waitDrop += dt; else if (st.kind === 'replen') this.k.waitRep += dt; else if (st.kind === 'queue' && a.role === 'picker') this.k.waitWrap += dt;
          if (st.timeout && a.stepT > st.timeout) { this.ev(`${a.name} stopped waiting at ${st.code || 'the pick location'} · short pick`, 'alert'); if (st.onTimeout) st.onTimeout(); this.advance(a); }
        }
      }
      let dh = a.h - a.hd; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
      a.hd += dh * Math.min(1, dt * 5);
    }
    advance(a) {
      for (;;) {
        a.si++;
        const job = a.job; if (!job) return;
        if (a.si >= job.steps.length) { if (job.onEnd) job.onEnd(); if (job.busy) a.stats.jobs++; a.job = null; a.mode = 'idle'; a.path = null; return; }
        const st = job.steps[a.si]; a.stepT = 0; a.label = st.label || job.name;
        if (st.t === 'call') { st.fn(); continue; }
        if (st.t === 'go') {
          const to = typeof st.to === 'function' ? st.to() : st.to; st.target = { x: to.x, y: to.y };
          if (st.direct) { a.path = (st.pts || [st.target]).map(p => ({ x: p.x, y: p.y })); a.exitLen = a.path.length; }
          else if (a.inOffice && a.exitVia) {
            const ex = a.exitVia.map(p => ({ x: p.x, y: p.y })), o = ex[ex.length - 1];
            a.path = ex.concat(this.grid.find(o.x, o.y, to.x, to.y) || [st.target]); a.exitLen = ex.length; a.inOffice = false;
          } else {
            if (Math.hypot(to.x - a.x, to.y - a.y) < 0.3) continue;
            a.path = this.grid.find(a.x, a.y, to.x, to.y) || [st.target]; a.exitLen = 0;
          }
          a.pi = 0; a.pathVer = this.gridVer; a.mode = 'move'; a.blockT = 0; a.rer = false; return;
        }
        if (st.t === 'work') { st.d = typeof st.dur === 'function' ? st.dur() : st.dur; if (a.job.busy && !st.machine) st.d /= (a.skill || 1) * (this.pace[a.role] || 1); if (st.onStart) st.onStart(); a.mode = (st.kind === 'idle' || st.kind === 'break') ? 'idle' : 'work'; a.path = null; return; }
        if (st.t === 'wait') { if (st.onStart) st.onStart(); if (st.until()) continue; a.mode = 'wait'; a.path = null; return; }
      }
    }
    inOfficeArea(b) { const O = this.G.OFF; return b.x > O.x0 && b.x < O.x1 && b.y > O.y0 && b.y < O.y1; }
    congest(a) {
      const p = a.path[a.pi], H = this.G.H; if (!p || a.y > H - 1) return { f: 1 };
      let dx = p.x - a.x, dy = p.y - a.y; const d = Math.hypot(dx, dy); if (d < 1e-6) return { f: 1 }; dx /= d; dy /= d;
      let f = 1, o = null;
      for (const b of this.agents) {
        const rx = b.x - a.x, ry = b.y - a.y; if (rx > 6 || rx < -6 || ry > 6 || ry < -6) continue;
        if (b === a || b.mode === 'idle' || b.y > H - 1 || this.inOfficeArea(b)) continue;
        const fw = rx * dx + ry * dy; if (fw < 0.5 || fw > 5.2) continue;
        if (Math.abs(rx * dy - ry * dx) > 2.1) continue;
        if (b.mode === 'wait' && b.qAt != null) continue;   // waiting in line, out of the way
        if (b.mode !== 'move') return { f: 0, o: b };
        f = Math.min(f, 0.45); o = b;
      }
      return { f, o };
    }
    move(a, st, dt) {
      const free = st.direct || a.pi < a.exitLen;
      if (!free && a.pathVer !== this.gridVer) { const p = this.grid.find(a.x, a.y, st.target.x, st.target.y); if (p) { a.path = p; a.pi = 0; a.exitLen = 0; } a.pathVer = this.gridVer; }
      let f = 1;
      if (!free && !PEDS.has(a.role)) {
        const c = this.congest(a); f = c.f;
        if (f < 1) { a.cong = true; this.k.cong += dt; }
        if (f === 0) {
          a.blockT += dt;
          if (a.blockT > 4 && !a.rer) {
            a.rer = true; const tmp = new Set(), bc = this.grid.ci(c.o.x, c.o.y), cols = this.grid.cols;
            for (let yy = -1; yy <= 1; yy++) for (let xx = -1; xx <= 1; xx++) tmp.add(bc + yy * cols + xx);
            const p = this.grid.find(a.x, a.y, st.target.x, st.target.y, tmp);
            if (p && plen(a, p) < plen(a, a.path.slice(a.pi)) + 140) { a.path = p; a.pi = 0; a.exitLen = 0; }
          }
          if (a.blockT > 18) f = 0.5;
        } else if (f === 1 && a.blockT > 0) { a.blockT = Math.max(0, a.blockT - 2 * dt); if (!a.blockT) a.rer = false; }   // one free step is not a way out: two people turning around each other must still get past
      }
      const v = (a.onFoot && !PEDS.has(a.role) ? 4.2 : this.speed[a.role] || 4.2) * (a.skill ? 0.92 : 1) * (this.pace[a.role] || 1);
      let rem = v * dt * f * (a.carry && a.role !== 'forklift' && a.role !== 'autofork' ? 0.9 : 1);
      while (rem > 0 && a.pi < a.path.length) {
        const p = a.path[a.pi]; const dx = p.x - a.x, dy = p.y - a.y; const d = Math.hypot(dx, dy);
        if (d > 0.05) a.h = Math.atan2(dy, dx);
        if (d <= rem) { a.x = p.x; a.y = p.y; a.pi++; rem -= d; a.stats.travel += d; if (a.job && a.job.busy) a.stats.btravel += d; } else { a.x += dx / d * rem; a.y += dy / d * rem; a.stats.travel += rem; if (a.job && a.job.busy) a.stats.btravel += rem; rem = 0; }
      }
      if (a.pi >= a.path.length) this.advance(a);
    }

    nextJob(a) {
      const j = this.realJob(a); if (j) return j;
      if (a.role === 'clerk' || a.role === 'supervisor') {
        const room = a.role === 'clerk' ? 'ship' : 'mgr', label = a.role === 'clerk' ? 'Dock office · appointments and BOLs' : 'Office · planning and KPI review';
        return { name: label, busy: false, steps: [...this.toSeat(a, room), { t: 'work', dur: 12, kind: 'idle', label }] };
      }
      const label = { receiver: 'Waiting for an inbound truck', forklift: 'Parked at the charger · no open tasks', autofork: 'Charging · no open tasks', picker: 'Waiting for released orders', shipper: 'Waiting for pallets to wrap or load', amr: 'Charging · no open moves' }[a.role] || 'Idle';
      const atHome = dist(a, a.home) < 1.2 && !a.inOffice;
      return { name: label, busy: false, steps: atHome ? [{ t: 'work', dur: 6, kind: 'idle', label }] : [{ t: 'go', to: a.home, label: a.role === 'forklift' || a.role === 'autofork' ? 'Returning to MHE parking' : a.role === 'amr' ? 'Back to the charger' : 'Returning to standby' }, { t: 'work', dur: 4, kind: 'idle', label }] };
    }
    realJob(a) {
      switch (a.role) {
        case 'receiver': return this.jobReceiver(a);
        case 'forklift': case 'autofork': return this.jobForklift(a);
        case 'picker': return this.jobPicker(a);
        case 'shipper': return this.jobShipper(a);
        case 'amr': return this.jobAMRm(a);
        case 'clerk': return this.jobClerk(a);
        case 'supervisor': return this.jobSup(a);
      }
      return null;
    }
    // lead-acid: swap the battery at the charger; lithium: a quick top-up
    chargeJob(a) {
      const li = this.ops.battery === 'lithium' || a.role === 'autofork', d = li ? BATT.fast * 0.45 : BATT.swap;
      return { name: li ? 'Charging' : 'Battery swap', busy: false, lock: true, steps: [
        { t: 'go', to: a.home, label: `To the charger · battery at ${Math.round(a.bat * 100)}%` },
        { t: 'work', dur: d, label: li ? 'Topping up the battery' : 'Swapping the battery', done: () => { a.bat = li ? Math.min(1, a.bat + 0.45) : 1; this.k.swaps++; this.ev(`${a.name} ${li ? 'topped up' : 'swapped batteries'} and is back on the floor`, 'fork'); } },
      ] };
    }
    breakJob(a, w, here = false) {
      const G = this.G, seat = this.seats.find(s => !s.taken) || this.seats[Math.floor(this.R() * this.seats.length)]; seat.taken = true;
      const D = dist(a.home, G.ODW.out) <= dist(a.home, G.ODE.out) ? G.ODW : G.ODE;
      const bx = G.ROOMS.brk.door.x;
      const via = [D.in, { x: bx, y: G.OFF.corrY }, { x: bx, y: G.BRK.door }, { x: bx, y: G.BRK.seat }, { x: seat.x, y: seat.y }];
      const exit = [{ x: bx, y: G.BRK.seat }, { x: bx, y: G.BRK.door }, { x: bx, y: G.OFF.corrY }, { ...D.in }, { ...D.out }];
      const park = here ? { x: a.x, y: a.y } : { x: a.home.x, y: a.home.y }, veh = a.role === 'forklift' || a.role === 'driver' ? 'forklift' : 'pallet jack', walk = PEDS.has(a.role);
      return { name: w.name, busy: false, lock: true, steps: [
        ...(walk ? [] : [{ t: 'go', to: park, label: `Parking the ${veh} for ${w.name.toLowerCase()}` }, { t: 'call', fn: () => { a.onFoot = true; a.parkAt = { x: a.x, y: a.y, h: a.hd, carry: a.carry }; a.carry = null; } }]),
        { t: 'go', to: D.out, label: `Walking to ${w.name.toLowerCase()}` },
        { t: 'go', direct: true, pts: via, to: seat, label: 'Into the break room' },
        { t: 'call', fn: () => { a.inOffice = true; a.exitVia = exit; } },
        { t: 'work', dur: w.len, kind: 'break', label: `${w.name} · ${w.len / 60} min`, done: () => { seat.taken = false; a.stats.brk += w.len; } },
        { t: 'go', to: walk ? a.home : park, label: walk ? 'Back to the station' : `Back to the ${veh}` },
        ...(walk ? [] : [{ t: 'call', fn: () => { a.onFoot = false; a.carry = a.parkAt ? a.parkAt.carry : null; a.parkAt = null; } }]),
      ] };
    }
    jobClerk(a) {
      while (this.clerkQ.length && this.clerkQ[0].type === 'verify' && this.clerkQ[0].T.ph !== 'docked') this.clerkQ.shift();
      // the dock office: seal departing trailers first, then check trucks in, then close receipts
      let i = this.clerkQ.findIndex(q => q.type === 'seal'); if (i < 0) i = this.clerkQ.findIndex(q => q.type === 'verify'); if (i < 0) i = 0;
      const q = this.clerkQ[i]; if (!q) return null; this.clerkQ.splice(i, 1);
      const T = q.T, d = T.door, seal = q.type === 'seal';
      if (q.type === 'receipt') return { name: `Close receipt ${T.id} · ${T.partner}`, busy: true, steps: [
        ...this.toSeat(a, 'ship'),
        { t: 'work', dur: this.std.receipt * (0.6 + 0.4 * (T.po || 1)), label: `Reconcile ${T.id}: ${T.total} pallets against ${T.po || 1} PO${(T.po || 1) > 1 ? 's' : ''} and the ASN`, done: () => { if (T.held && T.held.length) this.releaseHeld(T, 'Receipt closed'); else this.ev(`Receipt closed · ${T.id}`, 'in'); } },
      ] };
      if (!d) return null;
      return { name: seal ? `Seal and release ${T.partner}` : `Check in ${T.id} · ${T.partner}`, busy: true, steps: [
        { t: 'go', to: { x: d.x + 3.2, y: this.G.H - 4.5 }, label: `To dock ${d.id}` },
        { t: 'work', dur: seal ? this.std.sealOut : this.std.sealIn, label: seal ? 'Seal trailer · hand BOL to driver' : `Verify seal, BOL and ${T.po} PO${T.po > 1 ? 's' : ''}`, done: () => { if (seal) { T.sealed = true; this.ev(`${T.partner} sealed at ${d.id} · BOL signed`, 'out'); } } },
        ...this.toSeat(a, 'ship'),
      ] };
    }
    jobSup(a) {
      if (this.t < a.nextWalk) return null;
      a.nextWalk = this.t + (40 + this.R() * 25) * 60;
      const G = this.G, A = G.aisles;
      if (G.auto || A.length < 2) return { name: 'Floor walk', busy: false, lock: true, steps: [{ t: 'go', to: G.SUP_SPOT, label: 'Checking wrap and outbound staging' }, { t: 'work', dur: 60, label: 'Checking wrap and outbound staging' }, ...this.toSeat(a, 'mgr')] };
      const i = Math.floor(this.R() * (A.length - 1)), a1 = A[i], a2 = A[i + 1];
      return { name: `Floor walk · aisles ${pad2(a1.n)}–${pad2(a2.n)}`, busy: false, lock: true, steps: [
        { t: 'go', to: { x: a1.cx, y: G.RACK_Y1 + 5 }, label: `Walking to aisle ${pad2(a1.n)}` },
        { t: 'go', to: { x: a1.cx, y: G.RACK_Y0 + 3 }, label: `Floor walk · aisle ${pad2(a1.n)}` },
        { t: 'go', to: { x: a2.cx, y: G.RACK_Y0 + 3 }, label: 'Rear cross-aisle' },
        { t: 'go', to: { x: a2.cx, y: G.RACK_Y1 + 5 }, label: `Floor walk · aisle ${pad2(a2.n)}` },
        { t: 'go', to: G.SUP_SPOT, label: 'Checking wrap and outbound staging' },
        { t: 'work', dur: 45, label: 'Checking wrap and outbound staging' },
        ...this.toSeat(a, 'mgr'),
      ] };
    }
    jobReceiver(a) {
      const T = this.trucks.find(T => T.kind === 'in' && T.ph === 'docked' && T.remaining > 0);
      if (!T) return null;
      const spot = this.inSpots.find(s => !s.p && !s.res); if (!spot) return null;
      spot.res = true; T.remaining--; T.active++;
      const H = this.G.H, d = T.door, inside = { x: d.x, y: H - 4 }, trailer = { x: d.x, y: H + 9 };
      let pal = null; const S = this.plan.skus, std = this.std;
      return { name: `Receive ${T.id}`, busy: true, steps: [
        { t: 'go', to: inside, label: `To dock ${d.id}` },
        { t: 'go', to: trailer, label: `Into trailer ${T.id}` },
        { t: 'work', dur: std.unload, label: 'Unload pallet', done: () => { const sku = T.pallets.pop(); pal = { kind: 'in', sku, cases: S[sku].cpp, lpn: null, stage: 'unload', t0: T.tl.gate ?? this.t }; a.carry = pal; this.rcv.push(pal); } },
        { t: 'go', to: inside, label: 'Out of the trailer' },
        { t: 'go', to: { x: spot.x, y: spot.y }, label: 'To inbound staging' },
        { t: 'work', dur: std.set, label: 'Set pallet down', done: () => { spot.p = pal; spot.res = false; a.carry = null; T.active--; pal.stage = 'qa'; } },
        { t: 'work', dur: () => this.R() < std.qaShare ? std.qaDet : std.qa, label: 'QA check · count and damage' },
        { t: 'work', dur: std.lpn, label: 'Print and apply LPN label', done: () => {
          const now = this.ops.putRule === 'pallet';
          pal.lpn = ++this.seq.lpn; pal.stage = now ? 'ready' : 'held'; this.k.received++;
          if (now) this.toPutaway(spot, pal); else (T.held = T.held || []).push({ spot, pal }); T.lpnN = (T.lpnN || 0) + 1;
          if (T.lpnN >= T.total && !T.rcptReq) { T.rcptReq = true; this.clerkQ.push({ type: 'receipt', T }); this.ev(`${T.id} fully counted · receipt goes to the dock office to close against the PO`, 'in'); }
          this.ev(`LPN ${pal.lpn} received · ${S[pal.sku].id} · ${pal.cases} cs · ${now ? 'free for putaway' : 'held until the receipt closes'}`, 'in');
        } },
      ] };
    }
    jobForklift(a) {
      // where most of what ships is full pallets, reach trucks work by departure: the next truck first, and pallets for a later one wait while the wrap queue is filling up, or they block it for the trucks that leave first
      const left = t => this.carriers[t.unit.carrier].depart - this.t, W = this.wrapSpots, by = this.plan.full, room = !by || W.filter(s => !s.p).length - this.tasks.filter(t => t.type === 'full' && t.assigned).length > W.length / 3;
      const cand = this.tasks.filter(t => !t.assigned && (room || t.type !== 'full' || left(t) < 5400)); if (!cand.length) return null;
      const inFill = this.inSpots.filter(s => s.p || s.res).length / this.inSpots.length;
      const base = t => t.type === 'putback' ? 0 : t.type === 'drop' ? 0.5 : t.type === 'full' ? (left(t) < 3600 ? 0.6 : by ? 1.6 + Math.min(2, (left(t) - 3600) / 7200) : 1.6) : t.type === 'replen' ? (t.urgent ? 0.9 : 3) : (inFill > 0.55 ? 1.3 : t.pd ? 1.0 : 2.3);
      const sc = cand.map(t => ({ t, s: base(t) + Math.hypot(t.pt.x - a.x, t.pt.y - a.y) / 150 - Math.min(0.8, (this.t - t.created) / 1800) })).sort((x, y) => x.s - y.s);
      for (const { t } of sc) { const job = this.buildFork(a, t); if (job) { t.assigned = a; return job; } }
      return null;
    }
    deepExtra(s) { return (s.rear || (s.lane && s.k > 0)) && this.tech.shuttle ? this.T.shuttleSec : 0; }
    retrieveSteps(a, src) {
      const h = src.lvl * this.std.pitch, S = this.plan.skus, code = slotCode(src), std = this.std;
      const steps = [{ t: 'go', to: slotPt(this.G, src), label: `To ${code}` }, { t: 'work', dur: 4 + h / std.liftUp, kind: 'lift', lvl: src.lvl, label: `Raise forks to level ${LV[src.lvl]}` }];
      if (src.rear && !src.lane && src.front.sku >= 0 && src.front.sku !== src.sku) {
        if (this.tech.shuttle) steps.push({ t: 'work', dur: this.T.shuttleSec, kind: 'lift', lvl: src.lvl, label: 'Shuttle brings the rear pallet forward', done: () => { this.k.shuttle++; } });
        else steps.push({ t: 'work', dur: std.honey, kind: 'lift', lvl: src.lvl, label: 'Honeycomb move · shift the front pallet to reach the rear', done: () => { this.k.honey++; this.ev(`Honeycomb move at ${code} to reach a rear pallet`, 'warn'); } });
      }
      steps.push({ t: 'work', dur: (src.rear && !src.lane ? 13 : 9) + this.deepExtra(src), kind: 'lift', lvl: src.lvl, label: `Retrieve ${S[src.sku].id} from ${code}`, done: () => { const sku = src.sku; a.carry = { kind: 'res', sku, cases: S[sku].cpp }; this.takeSlot(src); } });
      steps.push({ t: 'work', dur: 3 + h / std.liftDown, kind: 'lift', lvl: src.lvl, label: 'Lower the load' });
      return steps;
    }
    storeSteps(a, dest, after) {
      const h = dest.lvl * this.std.pitch, code = slotCode(dest), std = this.std;
      return [
        { t: 'go', to: slotPt(this.G, dest), label: `To ${code}` },
        { t: 'work', dur: 5 + h / (std.liftUp * 0.86), kind: 'lift', lvl: dest.lvl, label: `Raise the load to level ${LV[dest.lvl]}` },
        { t: 'work', dur: (dest.rear && !dest.lane ? 12 : 9) + (dest.lane && dest.lane.n > 0 && !this.tech.shuttle ? std.push : 0) + this.deepExtra(dest), kind: 'lift', lvl: dest.lvl, label: dest.lane && dest.lane.n > 0 ? `Push back into lane ${code}` : `Store at ${code}`, done: () => {
          const c = a.carry;
          if (c && c.cases > 0) this.place(dest, c.sku); else { dest.res = false; if (dest.lane) dest.lane.res = false; this.sv = (this.sv || 0) + 1; }
          a.carry = null; if (after) after(code, c);
        } },
        { t: 'work', dur: 3 + h / (std.liftDown * 1.07), kind: 'lift', lvl: dest.lvl, label: 'Lower the forks' },
      ];
    }
    buildFork(a, t) {
      const S = this.plan.skus;
      if (t.type === 'putaway') {
        const dest = this.bestFree(this.refFor(t.pal.sku), t.pal.sku); if (!dest) { if (!t.full) { t.full = true; this.ev(`No free reserve position for LPN ${t.pal.lpn} · racks are full`, 'alert'); } return null; }
        this.reserve(dest);
        return { name: `Directed putaway · LPN ${t.pal.lpn}`, busy: true, steps: [
          { t: 'go', to: t.pt, label: t.pd ? `To the P&D point of aisle ${pad2(t.spot.aisle)}` : 'To inbound staging' },
          { t: 'work', dur: 9, label: `Scan and lift LPN ${t.pal.lpn}`, done: () => { t.spot.p = null; t.spot.res = false; a.carry = t.pal; } },
          ...this.storeSteps(a, dest, code => { this.k.putaway++; this.k.d2s += this.t - t.pal.t0; this.k.d2sN++; t.pal.tPut = this.t; this.rmTask(t); this.ev(`Putaway LPN ${t.pal.lpn} → ${code}`, 'fork'); }),
        ] };
      }
      if (t.type === 'replen') {
        const loc = t.loc, src = this.bestSrc(t.sku, loc); if (!src) return null; this.reserve(src);
        return { name: `Replenish ${S[t.sku].id}${t.urgent ? ' (urgent)' : ''}`, busy: true, steps: [
          ...this.retrieveSteps(a, src),
          { t: 'go', to: { x: loc.x, y: loc.y }, label: `To pick face ${loc.code}` },
          { t: 'work', dur: 13 + (loc.deep > 1 && !this.tech.shuttle ? this.std.push : 0), label: `Replenish pick face ${loc.code}`, done: () => {
            if (a.carry) loc.qty += t.urgent ? a.carry.cases : Math.min(a.carry.cases, Math.max(1, loc.cap - loc.qty)); a.carry = null; this.ss[t.sku].replen = null; this.rmTask(t); this.k.replen++;
            this.ev(`Replenished ${S[t.sku].id} → ${loc.code}${t.urgent ? ' (urgent)' : ''}`, 'fork');
          } },
        ] };
      }
      if (t.type === 'full') {
        const u = t.unit, src = this.bestSrc(t.sku, this.refFor(t.sku)); if (!src) { if (!t.warned) { t.warned = true; } return null; }
        this.reserve(src); let spot = null; const pal = { kind: 'out', carrier: u.carrier, units: [u], cases: S[t.sku].cpp, full: true };
        return { name: `Full pallet · ${S[t.sku].id} for ${this.carriers[u.carrier].name}`, busy: true, steps: [
          ...this.retrieveSteps(a, src),
          { t: 'call', fn: () => { a.carry = pal; } },
          { t: 'go', to: () => this.lineUp(a), label: 'To the wrap queue' },
          { t: 'wait', kind: 'queue', label: 'Waiting for wrap-queue space', onStart: () => { if (a.qAt == null) a.qAt = ASIDE; }, until: () => { if (spot) return true; const sp = this.wrapSpots.find(x => !x.p && !x.res); if (sp) { sp.res = true; spot = sp; a.qAt = null; return true; } return false; } },
          { t: 'go', to: () => spot, label: 'To the wrap queue' },
          { t: 'work', dur: this.std.set, label: 'Set the full pallet down for wrapping', done: () => { spot.p = pal; spot.res = false; a.carry = null; u.status = 'wrapq'; this.wrapQ.push(spot); this.rmTask(t); this.k.fullPal++; this.k.lines++; this.k.cases += pal.cases; this.k.fullCases += pal.cases; } },
        ] };
      }
      if (t.type === 'drop') {
        const st = this.ss[t.sku], src = this.bestSrc(t.sku, st.home); if (!src) return null; this.reserve(src);
        return { name: `Reserve drop · ${S[t.sku].id}`, busy: true, steps: [
          ...this.retrieveSteps(a, src),
          { t: 'go', to: t.pt, label: `To drop point ${st.home.code}` },
          { t: 'work', dur: 9, label: 'Set the pallet down in the aisle', done: () => {
            const d = { sku: t.sku, cases: a.carry ? a.carry.cases : 0, x: st.home.dx, y: st.home.dy, aisleObj: st.home.aisleObj, fork: st.home.fork, code: st.home.code, leaving: false, putTask: null, gone: false };
            a.carry = null; this.blockDrop(d, 1); this.drops.push(d); st.drop = d; st.dropTask = null; this.rmTask(t); this.k.drops++;
            this.ev(`Reserve pallet dropped at ${d.code} · aisle ${pad2(d.aisleObj.n)} blocked`, 'alert');
            if (st.need <= 0) this.maybePutback(t.sku);
          } },
        ] };
      }
      if (t.type === 'putback') {
        const d = t.drop, dest = this.bestFree(this.refFor(t.sku), t.sku); if (!dest) return null; this.reserve(dest); d.leaving = true;
        return { name: `Return drop · ${S[t.sku].id}`, busy: true, steps: [
          { t: 'go', to: d.fork, label: `To the dropped pallet at ${d.code}` },
          { t: 'work', dur: 9, label: 'Pick up the dropped pallet', done: () => {
            this.blockDrop(d, -1); d.gone = true; const k = this.drops.indexOf(d); if (k >= 0) this.drops.splice(k, 1);
            const st = this.ss[t.sku]; if (st.drop === d) st.drop = null; a.carry = { kind: 'res', sku: t.sku, cases: d.cases };
            this.ev(`Aisle ${pad2(d.aisleObj.n)} cleared · drop returned to reserve`, 'fork');
          } },
          ...this.storeSteps(a, dest, () => { this.k.putbacks++; this.rmTask(t); }),
        ] };
      }
      return null;
    }
    /* --- picking: what goes on a trip, in which order, and who carries it --- */
    unitAisles(u) {   // the aisles a pallet needs, from today's pick faces
      if (!u.ais) u.ais = new Set(u.lines.map(ln => { const st = this.ss[ln.sku]; return st.locs.length ? st.locs[0].aisle : st.home ? st.home.aisle : 0; }));
      return u.ais;
    }
    // pick up to `pals` pallets for the most urgent truck; small orders share a pallet, choosing those that add the fewest aisles
    makeTrip(pool, pals = 1) {
      if (!pool.length) return null;
      const C = this.carriers, o = this.ops, single = o.pickMethod === 'single', max = single ? 1 : clamp(o.tripMax, 1, 40), trip = [];
      pool.sort((x, y) => (y.rush ? 1 : 0) - (x.rush ? 1 : 0) || C[x.carrier].depart - C[y.carrier].depart || x.release - y.release || x.i - y.i);
      const near = pool.filter(u => u.carrier === pool[0].carrier), seen = new Set();
      const extra = (u, as) => { let n = 0; for (const x of this.unitAisles(u)) if (!as.has(x)) n++; return n; };
      while (trip.length < pals && near.length) {
        let k = 0; if (trip.length) { const same = near.findIndex(u => u.order === trip[0][0].order); if (same >= 0) k = same; else if (single) break; else { let b = 1e9; near.forEach((u, i) => { const e = extra(u, seen) / Math.max(1, u.ais.size); if (e < b - 1e-9) { b = e; k = i; } }); } }
        const f = near.splice(k, 1)[0], pal = [f]; let cs = f.cases; this.unitAisles(f).forEach(x => seen.add(x));
        while (f.cases <= 24 && pal.length < max) {
          let bi = -1, b = 1e9; near.forEach((u, i) => { if (u.cases > 24 || cs + u.cases > 40) return; const e = extra(u, seen); if (e < b) { b = e; bi = i; } });
          if (bi < 0) break; const u = near.splice(bi, 1)[0]; pal.push(u); cs += u.cases; u.ais.forEach(x => seen.add(x));
        }
        trip.push(pal);
      }
      trip.flat().forEach(u => { u.status = 'picking'; });
      return trip;
    }
    // one stop per item: how many cases go on each pallet of the trip
    items(pals) {
      const map = new Map();
      pals.forEach((pal, k) => { for (const u of pal.units) for (const ln of u.lines) { if (!map.has(ln.sku)) map.set(ln.sku, { sku: ln.sku, cases: 0, units: 0, lines: 0, by: pals.map(() => 0) }); const s = map.get(ln.sku); s.cases += ln.cases; s.units += ln.units || 0; s.lines++; s.by[k] += ln.cases; } });
      return [...map.values()];
    }
    // where each item is picked today: its face, or a reserve pallet dropped to the floor
    locate(list) {
      const S = this.plan.skus, stops = [];
      for (const s of list) {
        const st = this.ss[s.sku];
        if (!st.resOnly) {
          const loc = st.locs.length > 1 && st.locs[0].qty < s.cases && st.locs[1].qty >= s.cases ? st.locs[1] : st.locs[0];
          Object.assign(s, { loc, pt: { x: loc.x, y: loc.y }, code: loc.code, aisle: loc.aisle, b: loc.b });
          if (loc.qty < s.cases) this.reqReplen(s.sku, loc, true);
        } else {
          const live = st.drop && !st.drop.leaving;
          if (!live && !st.dropTask) { if (!st.slots.length || !st.home) { this.k.short += s.lines; this.ev(`Stock-out: ${S[s.sku].id} has no reserve pallet`, 'alert'); continue; } this.reqDrop(s.sku); }
          if (st.drop && st.drop.putTask && !st.drop.putTask.assigned) { this.rmTask(st.drop.putTask); st.drop.putTask = null; }
          st.need++;
          Object.assign(s, { drop: true, pt: st.home.pick, code: st.home.code, aisle: st.home.aisle, b: st.home.b });
        }
        stops.push(s);
      }
      return stops;
    }
    pickSteps(a, stops, pals, from, to) {
      const S = this.plan.skus, std = this.std, steps = [];
      for (const s of routeStops(stops, this.ops.route, this.G, from, to)) {
        if (s.turn) { steps.push({ t: 'go', to: s.pt, label: `Through aisle ${pad2(s.aisle)}` }); continue; }
        const st = this.ss[s.sku], sk = S[s.sku];
        steps.push({ t: 'go', to: s.pt, label: `To ${s.code}` });
        if (s.drop) steps.push({ t: 'wait', kind: 'drop', code: s.code, timeout: 1500, label: `Waiting for a reserve drop · ${sk.id}`, until: () => !!(st.drop && !st.drop.leaving), onTimeout: () => { st.need = Math.max(0, st.need - 1); } });
        else steps.push({ t: 'wait', kind: 'replen', code: s.code, timeout: 1500, label: `Waiting for replenishment at ${s.code}`,
          onStart: () => { if (s.loc.qty < s.cases) this.reqReplen(s.sku, s.loc, true); },
          until: () => s.loc.qty >= s.cases || (!st.slots.length && !(st.replen && st.replen.assigned)) });
        steps.push({ t: 'work', kind: 'pick', dur: () => std.pickLine + (sk.each ? s.units * std.pickEach : s.cases * (std.pickCase + (s.drop ? 1 : 0) + (sk.heavy ? std.pickHeavy : 0))), label: `Pick ${sk.each ? `${s.units} ea` : `${s.cases} cs`} ${sk.id} · ${s.code}${this.tech.ptl ? ' · light' : ''}`, done: () => this.doPick(s, pals) });
      }
      return steps;
    }
    // with no room to set down, jacks line up along the front cross-aisle, each in its own place, so they do not block the shippers
    // the rest of a pick trip for the map: the walk still to come and the picks left on it
    ahead(a) {
      const J = a.job; if (!J || !J.stops || a.onFoot) return null;
      const c = a.plan; if (c && c.job === J && c.si === a.si && c.ver === this.gridVer) return c;
      const pts = []; let p = a, len = 0;
      for (let k = a.si; k < J.steps.length; k++) {
        const s = J.steps[k]; if (s.t !== 'go' || s.direct) continue; if (typeof s.to === 'function') break;
        const leg = this.grid.find(p.x, p.y, s.to.x, s.to.y) || [s.to]; len += plen(p, leg); pts.push(...leg); p = s.to;
      }
      return a.plan = { job: J, si: a.si, ver: this.gridVer, pts, ft: len, left: J.stops.filter(s => !s.done).map(s => s.pt) };
    }
    lineUp(a) {
      if (this.wrapSpots.some(s => !s.p && !s.res)) return this.G.WRAP_Q;
      const O = this.G.OFF, used = new Set(this.agents.map(b => b.qAt).filter(k => k != null)); let k = 0; while (used.has(k) && k < 27) k++;
      a.qAt = k; return { x: O.x1 - 2 - (k % 9) * 6.4, y: this.G.DOCK_Y0 + 5 - Math.floor(k / 9) * 5 };
    }
    toWrap(a, pals) {   // set each picked pallet down in the wrap queue
      const steps = [{ t: 'go', to: () => this.lineUp(a), label: 'To the wrap queue' }];
      for (const [k, pal] of pals.entries()) {
        let spot = null;
        steps.push({ t: 'wait', kind: 'queue', label: 'Waiting for wrap-queue space', onStart: () => { if (a.qAt == null) a.qAt = ASIDE; }, until: () => { if (spot) return true; const op = this.openPal(pal); if (op) { op.join = (op.join || 0) + 1; op.p.cases += pal.cases; op.p.units.push(...pal.units); spot = op; a.qAt = null; return true; } const sp = this.wrapSpots.find(x => !x.p && !x.res); if (sp) { sp.res = true; spot = sp; a.qAt = null; return true; } return false; } },
          { t: 'go', to: () => spot, label: 'To the wrap queue' },
          { t: 'work', dur: this.std.set, label: 'Drop the pallet for wrapping', done: () => { if (spot.p) spot.join--; else { spot.p = pal; spot.res = false; pal.qt = this.t; pal.pair = null; this.wrapQ.push(spot); } a.carry = pals[k + 1] || null; pal.units.forEach(u => { u.status = 'wrapq'; }); this.k.lastPick = this.t; } });
      }
      return steps;
    }
    // parcels: the carrier's pallet in the wrap queue that still has room for these
    openPal(pal) { return this.plan.small && pal.cases <= 24 ? this.wrapQ.find(s => s.p.carrier === pal.carrier && !s.p.full && s.p.cases + pal.cases <= FULL_CASES && s.p.units.length + pal.units.length <= FULL_PARCELS) : null; }
    // and whether a pallet can be wrapped: nobody is putting parcels on it, and it is full, the last of its trailer, due soon, or in the way
    closed(s) {
      if (!this.plan.small) return true; if (s.join) return false; const p = s.p, c = this.carriers[p.carrier];
      return p.full || p.cases >= 0.8 * FULL_CASES || p.units.length >= 0.8 * FULL_PARCELS || c.depart - this.t < 45 * 60 || !this.wrapSpots.some(x => !x.p && !x.res) || !this.units.some(u => u.carrier === p.carrier && (u.status === 'wait' || u.status === 'ready' || u.status === 'picking'));
    }
    ready() { return this.units.filter(u => u.status === 'ready' && !u.full); }
    newPallets(trip) { const pals = trip.map(units => ({ kind: 'out', carrier: units[0].carrier, units, cases: 0, batch: ++this.seq.batch })); if (pals[1]) pals[0].pair = pals[1]; this.k.trips++; return pals; }
    jobPicker(a) {
      if (this.zones.length) return this.jobZone(a);
      const trip = this.makeTrip(this.ready(), clamp(this.ops.palTrip, 1, 2)); if (!trip) return null;
      const G = this.G, pals = this.newPallets(trip), stops = this.locate(this.items(pals)), units = trip.flat(), nLines = stops.reduce((x, s) => x + s.lines, 0), nO = new Set(units.map(u => u.order)).size;
      const what = `${nO} order${nO > 1 ? 's' : ''}${pals.length > 1 ? `, ${pals.length} pallets` : ''}`;
      const job = { name: `Trip #${pals[0].batch} · ${what} · ${stops.length} stops`, busy: true, start: this.t, stops, steps: [
        { t: 'go', to: G.EMPTY_STACK, label: 'To the empty pallet stack' },
        { t: 'work', dur: this.std.emptyPal * (pals.length > 1 ? 1.5 : 1), label: `Take ${pals.length > 1 ? 'two empty pallets' : 'an empty pallet'} · print case labels`, done: () => { a.carry = pals[0]; } },
        ...this.pickSteps(a, stops, pals, G.EMPTY_STACK, G.WRAP_Q), ...this.toWrap(a, pals)] };
      job.onEnd = () => { this.k.pickTime += this.t - job.start; this.k.pickLines += nLines; };
      this.ev(`${a.name} started trip #${pals[0].batch} · ${what}, ${stops.length} stops · ${this.carriers[units[0].carrier].name}`, 'pick');
      return job;
    }
    /* --- zone picking: a pallet passes from zone to zone, each picker works in their own aisles --- */
    zoneOfSku(sku) { const st = this.ss[sku], n = st.locs.length ? st.locs[0].aisle : st.home ? st.home.aisle : 1; return this.zoneAt[n] || 0; }
    legs(u) { if (!u.legs) u.legs = [...new Set(u.lines.map(ln => this.zoneOfSku(ln.sku)))].sort((x, y) => (x - y) * this.zoneDir); return u.legs; }
    jobZone(a) {
      const C = this.carriers, Z = this.zones, ready = this.ready(), wait = z => z.spots.filter(s => s.p && !s.res);
      // own zone first; with nothing to do there, help the zone with the most pallets waiting
      const order = [Z[a.zone], ...Z.filter(z => z.k !== a.zone && wait(z).length >= 2).sort((x, y) => wait(y).length - wait(x).length)];
      for (const z of order) {
        const sp = wait(z).sort((x, y) => C[x.p.carrier].depart - C[y.p.carrier].depart || x.p.qz - y.p.qz)[0]; if (sp) return this.zoneLeg(a, z, sp.p, sp);
        if (z.k !== a.zone) continue;
        const fresh = ready.filter(u => this.legs(u)[0] === z.k); if (!fresh.length) continue;
        const nx = this.legs(fresh[0])[1]; if (nx != null && !Z[nx].spots.some(s => !s.p && !s.res)) continue;   // the next zone is full: do not add to the pile
        const trip = this.makeTrip(fresh, 1), pal = this.newPallets(trip)[0];
        pal.todo = this.items([pal]); pal.zs = [...new Set(pal.units.flatMap(u => this.legs(u)))].sort((x, y) => (x - y) * this.zoneDir); pal.start = this.t;
        return this.zoneLeg(a, z, pal, null);
      }
      // no pallet waits anywhere and the own zone has nothing to start: start work for the zone with the most orders left
      const left = Z.map(z => ready.filter(u => this.legs(u)[0] === z.k)).sort((x, y) => y.length - x.length)[0];
      if (left && left.length > 3) { const z = Z[this.legs(left[0])[0]], pal = this.newPallets(this.makeTrip(left, 1))[0]; pal.todo = this.items([pal]); pal.zs = [...new Set(pal.units.flatMap(u => this.legs(u)))].sort((x, y) => (x - y) * this.zoneDir); pal.start = this.t; return this.zoneLeg(a, z, pal, null); }
      return null;
    }
    zoneLeg(a, z, pal, spot) {
      const std = this.std, G = this.G, mine = pal.todo.filter(s => this.zoneOfSku(s.sku) === z.k); pal.todo = pal.todo.filter(s => !mine.includes(s));
      pal.zs = pal.zs.filter(k => k !== z.k && pal.todo.some(s => this.zoneOfSku(s.sku) === k)); const next = pal.zs.length ? this.zones[pal.zs[0]] : null;
      const stops = this.locate(mine), nLines = stops.reduce((x, s) => x + s.lines, 0), from = spot || { x: clamp(a.x, z.x0, z.x1), y: G.RACK_Y1 + 6 }, to = next ? { x: next.cx, y: G.RACK_Y1 + 5 } : G.WRAP_Q;
      if (spot) spot.res = true;
      const job = { name: `Zone ${z.name} · pallet #${pal.batch} · ${stops.length} stops`, busy: true, start: this.t, stops, zone: z.k, steps: [
        { t: 'go', to: { x: from.x, y: from.y }, label: spot ? `To the pallet waiting in zone ${z.name}` : `To the front of zone ${z.name}` },
        spot ? { t: 'work', dur: std.handle, label: 'Take over the pallet', done: () => { spot.p = null; spot.res = false; a.carry = pal; } }
          : { t: 'work', dur: std.emptyPal, label: 'Take an empty pallet · print case labels', done: () => { a.carry = pal; } },
        ...this.pickSteps(a, stops, [pal], from, to)] };
      if (next) {
        let sp = null;
        job.steps.push({ t: 'go', to: () => { const f = next.spots.find(s => !s.p && !s.res); if (f) { f.res = true; sp = f; } return f || { x: next.cx, y: G.RACK_Y1 + 8 }; }, label: `Pass the pallet to zone ${next.name}` },
          { t: 'wait', kind: 'queue', label: `Waiting for space in zone ${next.name}`, until: () => { if (sp) return true; const f = next.spots.find(s => !s.p && !s.res); if (f) { f.res = true; sp = f; return true; } return false; } },
          { t: 'go', to: () => sp, label: `Pass the pallet to zone ${next.name}` },
          { t: 'work', dur: std.set, label: `Set it down for zone ${next.name}`, done: () => { sp.p = pal; sp.res = false; pal.qz = this.t; a.carry = null; this.k.handoffs++; } });
      } else job.steps.push(...this.toWrap(a, [pal]));
      job.onEnd = () => { this.k.pickTime += this.t - job.start; this.k.pickLines += nLines; };
      if (!spot) this.ev(`${a.name} started pallet #${pal.batch} in zone ${z.name} · ${this.carriers[pal.carrier].name}`, 'pick');
      return job;
    }
    doPick(s, pals) {
      const st = this.ss[s.sku]; let got = 0;
      if (s.drop) { const d = st.drop; if (d && !d.leaving) { got = Math.min(s.cases, d.cases); d.cases -= got; } st.need = Math.max(0, st.need - 1); if (st.need === 0) this.maybePutback(s.sku); }
      else { got = Math.min(s.cases, s.loc.qty); s.loc.qty -= got; this.checkReplen(s.sku, s.loc); }
      if (got < s.cases) this.k.short++;
      this.k.lines += s.lines; this.k.cases += got; s.done = true;
      let left = got; pals.forEach((p, k) => { const q = Math.min(left, s.by[k]); p.cases += q; left -= q; });
    }
    freeLaneSpot(c) { const L = this.carriers[c].lane; return this.laneSpots.find(s => s.lane === L && !s.p && !s.res) || this.laneSpots.find(s => !s.p && !s.res); }
    dockFor(c) { return this.trucks.find(T => T.kind === 'out' && T.carrier === c && T.ph === 'docked' && !T.closing); }
    jobShipper(a) {
      const T = soonest(this.trucks, T => this.laneSpots.some(s => s.p && !s.lres && s.p.carrier === T.carrier));
      // wrap the pallet with the earliest cut-off that has somewhere to go: its trailer, its lane or the next-day hold
      const hand = this.wrappers.every(w => w.down), free = this.wrapQ.length && (hand ? this.agents.filter(b => b.handWrap).length < 3 : this.wrappers.some(w => !w.res && !w.down)), buf = this.tech.amr ? this.outBuf.some(s => !s.p && !s.res) : this.laneSpots.some(s => !s.p && !s.res), C = this.carriers;
      const next = free ? this.wrapQ.filter(s => this.closed(s)).filter(s => buf || this.carDeparted[s.p.carrier] || (!this.tech.amr && this.dockFor(s.p.carrier))).sort((x, y) => C[x.p.carrier].depart - C[y.p.carrier].depart || (x.p.qt || 0) - (y.p.qt || 0))[0] : null;
      const wrapReady = !!next;
      if (T && (T.depart - this.t < 25 * 60 || !wrapReady)) return this.jobLoad(a, T);
      if (wrapReady) return this.jobWrap(a, next);
      if (T) return this.jobLoad(a, T);
      return null;
    }
    jobWrap(a, spot) {
      this.wrapQ.splice(this.wrapQ.indexOf(spot), 1);
      const pal = spot.p, G = this.G, std = this.std, W = this.wrappers.find(w => !w.res && !w.down), hand = !W; if (hand) a.handWrap = true; else W.res = true;
      const cn = this.carriers[pal.carrier].name;
      const job = { name: `Wrap and stage · ${cn}`, busy: true, steps: [
        { t: 'go', to: { x: spot.x, y: spot.y }, label: 'To the wrap queue' },
        ...(hand ? [{ t: 'work', dur: 210, label: 'Wrapping by hand', done: () => { spot.p = null; a.carry = pal; pal.wrapped = true; this.k.wrapped++; this.k.handWraps++; a.handWrap = false; } }] : [
        { t: 'work', dur: std.handle, label: 'Pick up the picked pallet', done: () => { spot.p = null; a.carry = pal; } },
        { t: 'go', to: W.pt, label: 'To the stretch wrapper' },
        { t: 'work', dur: std.handle + 1, label: 'Load the turntable', done: () => { W.p = pal; a.carry = null; } },
        { t: 'work', dur: std.wrap, machine: true, label: 'Stretch-wrapping', onStart: () => { W.spin = true; }, done: () => { W.spin = false; pal.wrapped = true; this.k.wrapped++; } },
        { t: 'work', dur: std.handle, label: 'Unload the turntable', done: () => { W.p = null; W.res = false; a.carry = pal; } }]),
      ] };
      if (this.tech.amr) {
        job.steps.push({ t: 'wait', kind: 'queue', label: 'Waiting for space on the AMR pickup', until: () => { if (job.spot || job.hold) return true; if (this.carDeparted[pal.carrier]) { job.hold = true; return true; } const sp = this.outBuf.find(s => !s.p && !s.res); if (sp) { sp.res = true; job.spot = sp; return true; } return false; } });
        job.steps.push({ t: 'call', fn: () => {
          const rest = job.hold ? this.holdSteps(a, pal) : [
            { t: 'go', to: () => job.spot, label: 'To the AMR pickup point' },
            { t: 'work', dur: std.handle, label: 'Set it down for an AMR', done: () => { job.spot.p = pal; job.spot.res = false; a.carry = null; this.amrQ.push({ type: 'stage', spot: job.spot, pal, created: this.t, assigned: null }); } }];
          job.steps.splice(a.si + 1, job.steps.length, ...rest);
        } });
      } else {
        // the trailer is at a door: load it straight away; otherwise stage the pallet in its carrier lane
        job.steps.push({ t: 'wait', kind: 'queue', label: 'Waiting for staging space or the trailer', until: () => { if (job.spot || job.direct || job.hold) return true; if (this.carDeparted[pal.carrier]) { job.hold = true; return true; } const T = this.dockFor(pal.carrier); if (T) { job.direct = T; T.active++; return true; } const sp = this.freeLaneSpot(pal.carrier); if (sp) { sp.res = true; job.spot = sp; return true; } return false; } });
        job.steps.push({ t: 'call', fn: () => {
          const rest = job.hold ? this.holdSteps(a, pal) : job.direct ? this.loadSteps(a, job.direct, pal) : [
            { t: 'go', to: () => job.spot, label: `To the ${cn} staging lane` },
            { t: 'work', dur: std.handle, label: `Stage for ${cn}`, done: () => { job.spot.p = pal; job.spot.res = false; a.carry = null; } }];
          job.steps.splice(a.si + 1, job.steps.length, ...rest);
        } });
      }
      return job;
    }
    // the carrier's truck has left: the pallet is tagged for tomorrow and set in the next-day hold beside its lane
    holdSteps(a, pal) {
      const cn = this.carriers[pal.carrier].name, sp = this.laneSpots.find(s => s.lane === this.carriers[pal.carrier].lane) || this.laneSpots[0] || this.G.WRAP_PT;
      return [
        { t: 'go', to: { x: sp.x, y: sp.y }, label: `To the next-day hold · ${cn}` },
        { t: 'work', dur: this.std.handle, label: `Tag for tomorrow's ${cn} truck`, done: () => { a.carry = null; this.holdPal(pal); } },
      ];
    }
    holdPal(pal) { this.k.held = (this.k.held || 0) + 1; for (const ui of pal.units || []) ui.status = 'held'; }
    loadSteps(a, T, pal) {   // carry pal into trailer T (T.active already counted)
      const d = T.door, H = this.G.H, std = this.std;
      return [
        { t: 'go', to: { x: d.x, y: H - 4 }, label: `To dock ${d.id}` },
        { t: 'go', to: { x: d.x, y: H + 9 }, label: 'Into the trailer' },
        { t: 'work', dur: std.load, label: 'Scan and load · shipment status updated', done: () => {
          T.loaded.push(pal); a.carry = null; T.active--; this.k.loaded++;
          for (const ui of pal.units) { const o = this.ordersS[ui.order]; ui.status = 'loaded'; o.loaded++; if (o.loaded === o.nUnits && !o.done) { o.done = true; this.k.loadedOrders++; } }
        } },
        { t: 'go', to: { x: d.x, y: H - 4 }, label: 'Out of the trailer' },
      ];
    }
    jobLoad(a, T) {
      const d = T.door, H = this.G.H, std = this.std;
      const spot = this.laneSpots.filter(s => s.p && !s.lres && s.p.carrier === T.carrier).sort((x, y) => (Math.abs(x.x - d.x) - x.y) - (Math.abs(y.x - d.x) - y.y))[0];
      spot.lres = true; T.active++; const pal = spot.p, cn = T.partner;
      return { name: `Load ${cn} · ${d.id}`, busy: true, steps: [
        { t: 'go', to: { x: spot.x, y: spot.y }, label: `To the ${cn} lane` },
        { t: 'work', dur: std.handle, label: 'Pick up a staged pallet', done: () => { spot.p = null; spot.lres = false; a.carry = pal; } },
        ...this.loadSteps(a, T, pal),
      ] };
    }
    // AMRs: wrapped pallets to the carrier lanes first (cut-offs), then received pallets to the aisle P&D points
    jobAMRm(a) {
      const q = this.amrQ.filter(x => !x.assigned).sort((x, y) => (x.type === 'stage' ? 0 : 1) - (y.type === 'stage' ? 0 : 1) || x.created - y.created);
      for (const x of q) {
        if (x.type === 'stage') {
          const pal = x.pal, cn = this.carriers[pal.carrier].name; let dest = null, hold = false;
          x.assigned = a;
          return { name: `Stage for ${cn}`, busy: true, steps: [
            { t: 'go', to: { x: x.spot.x, y: x.spot.y }, label: 'To the wrapper pickup' },
            { t: 'work', dur: 6, kind: 'lift', lvl: 0, label: 'Lift the wrapped pallet', done: () => { x.spot.p = null; a.carry = pal; this.amrQ.splice(this.amrQ.indexOf(x), 1); } },
            { t: 'wait', kind: 'queue', label: 'Waiting for lane space', until: () => { if (dest || hold) return true; if (this.carDeparted[pal.carrier]) { hold = true; return true; } const sp = this.freeLaneSpot(pal.carrier); if (sp) { sp.res = true; dest = sp; return true; } return false; } },
            { t: 'call', fn: () => {
              const job = a.job, rest = hold ? this.holdSteps(a, pal) : [
                { t: 'go', to: () => dest, label: `To the ${cn} lane` },
                { t: 'work', dur: 6, label: `Stage for ${cn}`, done: () => { dest.p = pal; dest.res = false; a.carry = null; this.k.xfer++; } }];
              job.steps.splice(a.si + 1, job.steps.length, ...rest);
            } },
          ] };
        }
        const aisle = this.refFor(x.pal.sku).aisle, pd = (this.pdSpots[aisle - 1] || []).find(s => !s.p && !s.res) || this.pdSpots.flat().find(s => !s.p && !s.res);
        if (!pd) continue;
        pd.res = true; x.assigned = a;
        return { name: `Move LPN ${x.pal.lpn} to aisle ${pad2(pd.aisle)}`, busy: true, steps: [
          { t: 'go', to: { x: x.spot.x, y: x.spot.y }, label: 'To inbound staging' },
          { t: 'work', dur: 6, kind: 'lift', lvl: 0, label: `Lift LPN ${x.pal.lpn}`, done: () => { x.spot.p = null; x.spot.res = false; a.carry = x.pal; this.amrQ.splice(this.amrQ.indexOf(x), 1); } },
          { t: 'go', to: { x: pd.x, y: pd.y }, label: `To the P&D point of aisle ${pad2(pd.aisle)}` },
          { t: 'work', dur: 6, label: 'Set it down for the reach truck', done: () => { pd.p = x.pal; a.carry = null; this.k.xfer++; this.tasks.push({ type: 'putaway', spot: pd, pal: x.pal, pd: true, created: this.t, assigned: null, pt: { x: pd.x, y: pd.y } }); } },
        ] };
      }
      return null;
    }
  }

  /* ================= AS/RS with robot or goods-to-person cells ================= */
  const AUTO_STD = { vH: 8, vV: 1.6, accel: 3, fork: 12, forkDeep: 20, qa: 35, wrap: 60, label: 10, robotLine: 8, convV: 1.0, gap: 4.8, afUnload: 20, afLoad: 25, lift: 8 };
  class AutoSim extends Sim {
    get A() { return this.G.A; }
    ctime(dy, dl) { return (AUTO_STD.accel + Math.max(Math.abs(dy) / AUTO_STD.vH, Math.abs(dl) * this.A.AS.pitch / AUTO_STD.vV)) * (25 / (this.T.asrsCycles || 25)); }
    slotting() {
      const P = this.plan, G = this.G, A = this.A; this.auto = true;
      this.ac = { cells: clamp(this.cfg.cells || 2, 1, A.nCellMax), afs: clamp(this.cfg.afs || 2, 1, 6), amrs: clamp(this.cfg.amrs || 2, 1, 8) };
      this.robotCase = 60 / this.T.robotCpm;
      // source pallets a cell may have on the way: enough to keep it fed over a long conveyor run (one every ~25 ft of route)
      this.srcCap = clamp(Math.round((G.W + (A.CELL_Y[0] - A.CV.ret)) / 25), 5, 16);
      this.ss = P.skus.map(() => ({ pals: [], locs: [], resOnly: false, slots: [] }));
      this.nResOnly = 0; this.nFaced = 0; this.unplaced = 0; this.seqP = 9000000; this.resNeed = 0;
      this.order = {}; for (const a of G.aisles) this.order[a.k] = G.slots.filter(s => s.a === a.k && !s.rear).sort((x, y) => this.ctime(x.j * A.AS.sp, x.lvl) - this.ctime(y.j * A.AS.sp, y.lvl) || x.i - y.i);
      const ptr = G.aisles.map(() => 0), n = G.aisles.length;
      const nextPair = a0 => { for (let d = 0; d < n; d++) { const a = (a0 + d) % n, arr = this.order[a]; while (ptr[a] < arr.length && (arr[ptr[a]].pal || arr[ptr[a]].back.pal)) ptr[a]++; if (ptr[a] < arr.length) return arr[ptr[a]++]; } return null; };
      let rr = 0;
      for (const s of P.skus.slice().sort((a, b) => b.v - a.v || a.i - b.i)) {
        const pals = []; for (let q = 0; q < s.stock; q++) pals.push({ id: ++this.seqP, sku: s.i, qty: q === 0 ? Math.max(1, Math.round(s.cpp * s.fill)) : s.cpp, kind: 'res', slot: null });
        this.resNeed += pals.length;
        const a0 = rr++ % n;
        for (let q = 0; q < pals.length; q += 2) {
          const f = nextPair(a0); if (!f) { this.unplaced += pals.length - q; break; }
          this.put(f, pals[q]); if (pals[q + 1]) this.put(f.back, pals[q + 1]);
        }
        this.ss[s.i].pals = pals.filter(p => p.slot);
      }
      this.dirtyRes = true;
    }
    put(slot, pal) { slot.pal = pal; slot.res = false; pal.slot = slot; pal.out = false; this.dirtyRes = true; }
    take(slot) { const p = slot.pal; slot.pal = null; if (p) p.slot = null; this.dirtyRes = true; return p; }
    initSpots() {
      this.inSpots = []; this.wrapSpots = []; this.laneSpots = []; this.drops = []; this.pdSpots = []; this.outBuf = [];
      this.items = []; this.qa = { pal: null, t: 0 }; this.wrapIn = []; this.buf = []; this.laneTo = this.carriers.map(() => 0); this.wrap3 = { pal: null, t: 0, phase: '' };
      this.lanes = this.carriers.map(() => []);
      this.cranes = this.G.aisles.map(a => ({ a, y: this.A.CV.pd, lvl: 0, q: [], ph: [], cur: null, carry: null, busyT: 0, cycles: 0, inQ: [] }));
      this.cells = this.A.CELL_Y.slice(0, this.ac.cells).map((y, k) => ({ k, y, src: [], inbound: 0, want: {}, b: [-9, -3, 3, 9].map((dy, i) => ({ i, y: y + dy, pal: { kind: 'out', carrier: 0, cases: 0, empty: true }, job: null, claim: false })), arm: null, busyT: 0, picks: 0 }));
      Object.assign(this.k, { buffered: 0, craneCycles: 0, robotLines: 0, robotBusy: 0, reloc: 0, convMax: 0, wrapBusy: 0 });
    }
    initAgents() {
      const G = this.G, Z = G.ZONES; this.agents = [];
      const t = this.tech;
      for (let i = 0; i < this.ac.afs; i++) this.agents.push(new Agent(t.af ? 'agv' : 'driver', `${t.af ? 'AF' : 'F'}${i + 1}`, G.homes.forklift(i), i % 2));
      for (let i = 0; i < this.ac.amrs; i++) this.agents.push(new Agent(t.amr ? 'amr' : 'mover', `${t.amr ? 'M' : 'J'}${i + 1}`, { x: this.A.CELL_X.acc + 6 + (i % 3) * 5.5, y: G.DOCK_Y0 - 3.4 - Math.floor(i / 3) * 4.2 }, i % 2));
      if (!t.arms) this.cells.forEach((c, k) => { const a = new Agent('station', `G${k + 1}`, { x: this.A.CELL_X.robot, y: c.y }, k % 2); a.cell = c; c.op = a; this.agents.push(a); });
      this.agents.push(new Agent('tech', 'T1', { x: G.WRAPPER.x + 10, y: G.DOCK_Y0 - 6 }));
      this.officeCrew();
    }
    step(dt) {
      if (this.ended) return;
      this.t += dt;
      for (const T of this.trucks) this.truckStep(T, dt);
      this.release(); EVENTS.step(this);
      this.assignUnits(); this.requestSources();
      for (const c of this.cranes) if (!c.down) this.craneStep(c, dt);
      this.bufStep(); this.convStep(dt); this.qaStep(dt); this.robotStep(dt); this.wrapStep(dt);
      for (const a of this.agents) this.tick(a, dt);
      if (this.t >= this.LEN) { this.t = this.LEN; this.ended = true; this.ev('Shift ended', 'info'); }
    }
    release() { const U = this.units; while (this.relIdx < U.length && U[this.relIdx].release <= this.t) { const u = U[this.relIdx++]; u.status = this.carDeparted[u.carrier] ? 'late' : 'ready'; } }
    dockedStep(T) {
      if (T.kind === 'in') { if (T.remaining === 0 && T.active === 0) this.pullOut(T); return; }
      const t = this.t;
      if (t >= T.depart) T.closing = true;
      else if (!T.closing && t >= T.depart - 20 * 60 && T.active === 0 && !this.lanes[T.carrier].length && !this.units.some(u => u.carrier === T.carrier && !['loaded', 'late'].includes(u.status))) T.closing = true;
      if (T.closing && T.active === 0) {
        if (!T.sealReq) { T.sealReq = true; this.clerkQ.push({ type: 'seal', T }); }
        if (T.sealed && t >= T.depart - 10 * 60) this.pullOut(T);
      }
    }
    route(pal, pts, key, onArrive) {
      let len = 0; const seg = []; for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); seg.push(l); len += l; }
      this.items.push({ pal, pts, seg, len, s: 0, key, onArrive, born: this.t });
    }
    itemPos(it) { let s = it.s; for (let i = 0; i < it.seg.length; i++) { if (s <= it.seg[i] || i === it.seg.length - 1) { const u = it.seg[i] ? clamp(s / it.seg[i], 0, 1) : 1; return { x: it.pts[i].x + (it.pts[i + 1].x - it.pts[i].x) * u, y: it.pts[i].y + (it.pts[i + 1].y - it.pts[i].y) * u }; } s -= it.seg[i]; } return it.pts[it.pts.length - 1]; }
    convStep(dt) {
      const byKey = {}; for (const it of this.items) (byKey[it.key] = byKey[it.key] || []).push(it);
      for (const arr of Object.values(byKey)) {
        arr.sort((a, b) => b.s - a.s); let lead = Infinity;
        for (const it of arr) { it.s = Math.min(it.s + AUTO_STD.convV * dt, it.len, lead - AUTO_STD.gap); if (it.s < 0) it.s = 0; lead = it.s; }
      }
      this.items = this.items.filter(it => !(it.s >= it.len - 1e-6 && it.onArrive()));
      this.k.convMax = Math.max(this.k.convMax, this.items.length);
    }
    qaStep(dt) {
      const q = this.qa; if (!q.pal) return;
      q.t += dt; if (q.t < AUTO_STD.qa) return;
      const pal = q.pal, A = this.A; q.pal = null; pal.lpn = ++this.seq.lpn; pal.kind = 'res'; this.k.received++;
      const slot = this.storeSlot(pal.sku, null); if (!slot) { this.unplaced++; this.ev(`No free AS/RS position for LPN ${pal.lpn}`, 'alert'); return; }
      slot.res = true; pal.target = slot;
      this.ev(`LPN ${pal.lpn} passed profile, weight and vision check · ${this.plan.skus[pal.sku].id} → aisle ${pad2(slot.a + 1)}`, 'in');
      const a = this.G.aisles[slot.a];
      this.route(pal, [A.QA3, { x: A.QA3.x, y: A.CV.sto }, { x: a.cx - 1.5, y: A.CV.sto }, { x: a.cx - 1.5, y: A.CV.pd }], 'sto' + slot.a, () => this.toInStation(pal, slot, true));
    }
    storeSlot(sku, prefA) {
      let best = null, bs = 1e9; const A = this.A;
      const loads = this.cranes.map(c => c.q.length + c.inQ.length);
      for (const a of this.G.aisles) {
        const pen = (prefA === a.k ? -6 : 0) + loads[a.k] * 25;
        for (const f of this.order[a.k]) {
          let s = null;
          if (!f.pal && !f.res) s = (!f.back.pal && !f.back.res) ? f.back : f;
          if (!s) continue;
          const sc = this.ctime(f.j * A.AS.sp, f.lvl) + pen; if (sc < bs) { bs = sc; best = s; } break;
        }
      }
      return best;
    }
    toInStation(pal, slot, inbound) { const c = this.cranes[slot.a]; if (c.inQ.length >= 2) return false; c.inQ.push(pal); c.q.push({ type: 'store', pal, slot, inbound }); return true; }
    craneStep(c, dt) {
      const A = this.A;
      if (c.cur) {
        c.busyT += dt; const ph = c.ph[0]; ph.t += dt;
        const u = clamp(ph.t / ph.dur, 0, 1); if (ph.to) { c.y = ph.from.y + (ph.to.y - ph.from.y) * ease(u); c.lvl = ph.from.l + (ph.to.l - ph.from.l) * ease(u); }
        if (ph.t >= ph.dur) { if (ph.done) ph.done(); c.ph.shift(); if (ph.to) { c.y = ph.to.y; c.lvl = ph.to.l; } if (!c.ph.length) { c.cur = null; c.cycles++; this.k.craneCycles++; } else c.ph[0].from = { y: c.y, l: c.lvl }; }
        return;
      }
      const st = c.q.find(x => x.type === 'store' && c.inQ[0] === x.pal), rt = c.q.find(x => x.type === 'ret');
      if (!st && !rt) return;
      const P = [], pd = { y: A.CV.pd, l: 0 }; let at = { y: c.y, l: c.lvl };
      const go = (to, label) => { P.push({ to, dur: this.ctime(to.y - at.y, to.l - at.l), t: 0, label }); at = to; };
      const cf = 25 / (this.T.asrsCycles || 25), fork = (deep, label, done) => P.push({ dur: (deep ? (this.tech.shuttle ? AUTO_STD.fork + this.T.shuttleSec : AUTO_STD.forkDeep) : AUTO_STD.fork) * cf, t: 0, label, done });
      if (c.y !== A.CV.pd || c.lvl !== 0) go(pd, 'To the P&D station');
      if (st) {
        c.q.splice(c.q.indexOf(st), 1);
        fork(false, 'Pick up at the in-station', () => { c.inQ.shift(); c.carry = st.pal; });
        go({ y: st.slot.y, l: st.slot.lvl }, 'Travel to store');
        fork(st.slot.rear, 'Store', () => { c.carry = null; this.put(st.slot, st.pal); if (st.pal.buffer) { this.buf.push(st.pal); return; } const ss = this.ss[st.pal.sku]; if (!ss.pals.includes(st.pal)) ss.pals.push(st.pal); if (st.inbound) { this.k.putaway++; this.k.d2s += this.t - st.pal.t0; this.k.d2sN++; st.pal.tPut = this.t; } });
      }
      if (rt) {
        c.q.splice(c.q.indexOf(rt), 1); const s0 = (rt.pal && rt.pal.slot) || rt.slot;   // a honeycomb relocation may have moved it
        if (s0.rear && s0.front.pal && !this.tech.shuttle) {
          const alt = this.order[c.a.k].find(f => !f.pal && !f.res && f !== s0.front) || null;
          if (alt) {
            alt.res = true; this.k.honey++; this.k.reloc++;
            go({ y: s0.y, l: s0.lvl }, 'Travel to relocate');
            fork(false, 'Pick the blocking front pallet', () => { c.carry = this.take(s0.front); });
            go({ y: alt.y, l: alt.lvl }, 'Relocate');
            fork(false, 'Set it in a free front slot', () => { const p = c.carry, o = p.out; this.put(alt, p); p.out = o; c.carry = null; });
            this.ev(`Crane ${pad2(c.a.n)} relocated a front pallet to reach a rear position`, 'warn');
          }
        }
        go({ y: s0.y, l: s0.lvl }, 'Travel to retrieve');
        fork(s0.rear, 'Retrieve', () => { c.carry = this.take(s0); });
        go(pd, 'Back to the P&D station');
        fork(false, 'Drop at the out-station', () => { const pal = c.carry; c.carry = null; rt.after(pal); });
      } else go(pd, 'Back to the P&D station');
      c.ph = P; c.cur = rt ? 'ret' : 'store'; c.ph[0].from = { y: c.y, l: c.lvl };
    }
    assignUnits() {
      const S = this.plan.skus, C = this.carriers;
      for (const cell of this.cells) for (const b of cell.b) {
        if (b.job || !b.pal || !b.pal.empty) continue;
        if (!this.tech.arms && (!cell.op || cell.op.job && cell.op.job.lock)) continue;
        const u = this.units.filter(x => x.status === 'ready').sort((x, y) => (y.rush ? 1 : 0) - (x.rush ? 1 : 0) || C[x.carrier].depart - C[y.carrier].depart || x.release - y.release || x.i - y.i)[0];
        if (!u) return;
        u.status = 'picking'; u.outLeft = 0;
        const lines = [];
        for (const ln of u.lines) {
          const s = S[ln.sku]; let cases = ln.cases;
          let nFull = 0; while (cases >= s.cpp && s.cpp > 0) { cases -= s.cpp; nFull++; }
          for (let q = 0; q < nFull; q++) { u.outLeft++; this.fullPallet(ln.sku, u, q === nFull - 1 && cases === 0); }   // a line counts once
          if (cases > 0) lines.push({ sku: ln.sku, need: cases, got: 0 });
        }
        if (lines.length) { u.outLeft++; b.job = { unit: u, lines }; b.pal = { kind: 'out', carrier: u.carrier, cases: 0, units: [u], empty: false }; this.ev(`Order ${this.ordersS[u.order].no} → ${this.tech.arms ? 'robot cell' : 'pick station'} ${cell.k + 1} · ${lines.length} line${lines.length > 1 ? 's' : ''}`, 'pick'); }
      }
    }
    fullPallet(sku, u, countLine = true) {
      const pal = this.bestPallet(sku, this.plan.skus[sku].cpp); this.k.fullPal++;
      if (!pal) { u.outLeft--; this.k.short++; return; }
      pal.out = true; const c = this.cranes[pal.slot.a], A = this.A;
      c.q.push({ type: 'ret', pal, slot: pal.slot, after: p => { this.ss[sku].pals = this.ss[sku].pals.filter(x => x !== p); p.kind = 'out'; p.carrier = u.carrier; p.cases = p.qty; p.units = [u]; p.full = true; const a = c.a; if (countLine) this.k.lines++; this.k.cases += p.qty;
        this.route(p, [{ x: a.cx + 1.5, y: A.CV.pd }, { x: a.cx + 1.5, y: A.CV.ret }, { x: A.WIN3.x, y: A.CV.ret }, A.WIN3], 'win', () => this.toWrapIn(p)); } });
    }
    bestPallet(sku, need) {
      let best = null, bs = 1e9;
      for (const p of this.ss[sku].pals) {
        if (p.out || !p.slot) continue;
        const s = p.slot, blk = s.rear && s.front.pal && !this.tech.shuttle ? (s.front.pal.sku === sku ? 30 : 70) : 0;
        const sc = this.ctime(s.j * this.A.AS.sp, s.lvl) + blk + (p.qty >= need ? p.qty * 0.6 : 200) + this.cranes[s.a].q.length * 30;
        if (sc < bs) { bs = sc; best = p; }
      }
      return best;
    }
    requestSources() {
      const A = this.A;
      for (const cell of this.cells) {
        for (const b of cell.b) { if (!b.job) continue;
          for (const ln of b.job.lines) {
            if (cell.src.length + cell.inbound >= this.srcCap) break;
            if (ln.got >= ln.need || cell.want[ln.sku]) continue;
            const pal = this.bestPallet(ln.sku, ln.need - ln.got); if (!pal) { if (!ln.short && !this.ss[ln.sku].pals.some(p => !p.slot || p.out)) { ln.short = true; this.k.short++; ln.got = ln.need; } continue; }
            pal.out = true; cell.want[ln.sku] = (cell.want[ln.sku] || 0) + 1; cell.inbound++;
            const c = this.cranes[pal.slot.a], a = c.a;
            c.q.push({ type: 'ret', pal, slot: pal.slot, after: p => this.route(p, [{ x: a.cx + 1.5, y: A.CV.pd }, { x: a.cx + 1.5, y: A.CV.ret }, { x: A.CV.spine, y: A.CV.ret }, { x: A.CV.spine, y: cell.y }, { x: A.CELL_X.src, y: cell.y }], 'cell' + cell.k, () => { if (cell.src.length >= 2) return false; cell.inbound--; cell.src.push(p); return true; }) });
          }
        }
        for (const b of cell.b) if (b.job && b.job.lines.every(l => l.got >= l.need) && !b.done) b.done = true;
      }
    }
    pickDur(n) { if (this.tech.arms) return AUTO_STD.robotLine + n * this.robotCase; return this.std.pickLine * 0.8 + n * this.std.pickCase * 0.75; }   // a station picker does not walk
    robotStep(dt) {
      for (const cell of this.cells) {
        const arm = cell.arm;
        if (arm) {
          if (!this.tech.arms && cell.op && (cell.op.job && cell.op.job.lock)) continue;   // the station picker is on a break
          cell.busyT += dt; this.k.robotBusy += dt; arm.t += dt;
          if (arm.t >= arm.dur) { cell.arm = null; arm.done(); }
          continue;
        }
        if (!this.tech.arms && cell.op && cell.op.job && cell.op.job.lock) continue;
        const src = cell.src[0]; if (!src) continue;
        let target = null;
        for (const b of cell.b) { if (target || !b.job) continue; const ln = b.job.lines.find(l => l.sku === src.sku && l.got < l.need); if (ln) target = { b, ln }; }
        if (!target) { cell.src.shift(); this.sendBack(src, cell); continue; }
        const n = Math.min(src.qty, target.ln.need - target.ln.got), dur = this.pickDur(n);
        cell.arm = { t: 0, dur, b: target.b, n, sku: src.sku, done: () => {
          src.qty -= n; target.ln.got += n; target.b.pal.cases += n; cell.picks += n;
          this.k.cases += n; if (target.ln.got >= target.ln.need) { this.k.lines++; this.k.robotLines++; } this.k.pickTime += dur; this.k.pickLines++;   // a line split over two source pallets counts once
          const more = cell.b.some(b => b.job && b.job.lines.some(l => l.sku === src.sku && l.got < l.need));
          if (!more || src.qty <= 0) { cell.src.splice(cell.src.indexOf(src), 1); this.sendBack(src, cell); }
          const job = target.b.job;
          if (job && job.lines.every(l => l.got >= l.need)) { target.b.done = true; this.ev(`${this.tech.arms ? 'Robot cell' : 'Pick station'} ${cell.k + 1} finished order ${this.ordersS[job.unit.order].no} · ${target.b.pal.cases} cases`, 'pick'); }
        } };
      }
    }
    sendBack(pal, cell) {
      const A = this.A;
      cell.want[pal.sku] = Math.max(0, (cell.want[pal.sku] || 0) - 1);
      if (pal.qty <= 0) { this.ss[pal.sku].pals = this.ss[pal.sku].pals.filter(p => p !== pal); return; }
      const slot = this.storeSlot(pal.sku, null); if (!slot) { this.unplaced++; return; }
      slot.res = true; const a = this.G.aisles[slot.a];
      this.route(pal, [{ x: A.CELL_X.src, y: cell.y }, { x: A.CV.back, y: cell.y }, { x: A.CV.back, y: A.CV.sto }, { x: a.cx - 1.5, y: A.CV.sto }, { x: a.cx - 1.5, y: A.CV.pd }], 'sto' + slot.a, () => this.toInStation(pal, slot, false));
    }
    toWrapIn(p) { if (this.wrapIn.length >= 3) return false; this.wrapIn.push(p); return true; }
    wrapStep(dt) {
      const w = this.wrap3, A = this.A; if (w.down) return;
      if (!w.pal) { if (!this.wrapIn.length) return; w.pal = this.wrapIn.shift(); w.t = 0; w.phase = 'wrap'; }
      w.t += dt; this.k.wrapBusy += dt;
      if (w.phase === 'wrap' && w.t >= AUTO_STD.wrap) { w.phase = 'label'; w.t = 0; w.pal.wrapped = true; this.k.wrapped++; }
      else if (w.phase === 'label' && w.t >= AUTO_STD.label) {
        const p = w.pal, ci = p.carrier; p.lpn = p.lpn || ++this.seq.lpn; w.pal = null;
        if (this.laneOcc(this.carriers[ci].lane) < 7) { this.laneTo[ci] = (this.laneTo[ci] || 0) + 1; this.toLane(p, [A.WRAP3, { x: A.SORT_X, y: A.WRAP3.y }]); this.ev(`Wrapped and labeled · sorted to the ${this.carriers[ci].name} lane`, 'out'); }
        else {
          const slot = this.storeSlot(null, null);
          if (!slot && this.carDeparted[ci]) { this.holdPal(p); this.ev(`${this.carriers[ci].name} has left · wrapped pallet set in the next-day hold`, 'warn'); return; }
          if (!slot) { w.pal = p; return; }
          slot.res = true; p.buffer = true; this.k.buffered++; const a = this.G.aisles[slot.a];
          this.route(p, [A.WRAP3, { x: A.SORT_X, y: A.WRAP3.y }, { x: A.SORT_X, y: A.CV.sto }, { x: a.cx - 1.5, y: A.CV.sto }, { x: a.cx - 1.5, y: A.CV.pd }], 'sto' + slot.a, () => this.toInStation(p, slot, false));
          this.ev(`${this.carriers[ci].name} lane full · wrapped pallet parked in the AS/RS shipping buffer`, 'warn');
        }
      }
    }
    toLane(p, head) {
      const ci = p.carrier, A = this.A, lx = this.G.LANES[this.carriers[ci].lane] + 4.7;
      this.route(p, [...head, { x: A.SORT_X, y: A.SORT3 }, { x: lx, y: A.SORT3 }, { x: lx, y: A.LANE3.top }], 'sort', () => { const L = this.lanes[ci]; if (L.length >= 7) { if (!this.carDeparted[ci]) return false; this.laneTo[ci]--; this.holdPal(p); return true; } L.push(p); this.laneTo[ci]--; return true; });
    }
    bufStep() {
      const A = this.A;
      for (let ci = 0; ci < this.carriers.length; ci++) {
        if (!this.buf.some(p => p.carrier === ci && !p.out && p.slot)) continue;
        if (!this.trucks.some(T => T.kind === 'out' && T.carrier === ci && (T.ph === 'docked' || T.ph === 'drive' || T.ph === 'back') && !T.closing)) continue;
        // with the trailer at the door the WCS keeps a second lane-load moving on the conveyor (accumulation)
        const atDoor = this.trucks.some(T => T.kind === 'out' && T.carrier === ci && T.ph === 'docked' && !T.closing);
        let room = (atDoor ? 14 : 7) - this.laneOcc(this.carriers[ci].lane);
        for (const p of this.buf) {
          if (room <= 0) break; if (p.carrier !== ci || p.out || !p.slot) continue;
          p.out = true; room--; this.laneTo[ci] = (this.laneTo[ci] || 0) + 1;
          const c = this.cranes[p.slot.a], a = c.a;
          c.q.unshift({ type: 'ret', pal: p, slot: p.slot, after: q => { this.buf = this.buf.filter(x => x !== q); this.toLane(q, [{ x: a.cx + 1.5, y: A.CV.pd }, { x: a.cx + 1.5, y: A.CV.ret }, { x: A.SORT_X, y: A.CV.ret }]); } });
        }
      }
    }
    // trailers that share a physical lane queue in it one after the other
    laneOcc(L) { let n = 0; this.carriers.forEach((c, ci) => { if (c.lane === L) n += this.lanes[ci].length + (this.laneTo[ci] || 0); }); return n; }
    lanePos(ci, i) { const L = this.carriers[ci].lane; let off = 0; for (let c = 0; c < ci; c++) if (this.carriers[c].lane === L) off += this.lanes[c].length; return { x: this.G.LANES[L] + 4.7, y: this.A.LANE3.bot - 1.6 - Math.min(13, off + i) * 4.4 / (off + i >= 7 ? 2 : 1) }; }
    realJob(a) {
      if (a.role === 'agv' || a.role === 'driver') return this.jobAF(a);
      if (a.role === 'amr' || a.role === 'mover') return this.jobAMR(a);
      if (a.role === 'tech') return this.jobTech(a);
      if (a.role === 'station') return null;
      return super.realJob(a);
    }
    nextJob(a) {
      if (!['agv', 'amr', 'tech', 'driver', 'mover', 'station'].includes(a.role)) return super.nextJob(a);
      const j = this.realJob(a); if (j) return j;
      const label = a.role === 'tech' ? 'Watching the WCS dashboard' : a.role === 'station' ? (a.cell && a.cell.arm ? 'Picking cases to the order pallet' : 'Waiting for the next source pallet') : ROBOTS.has(a.role) ? 'Charging · no open tasks' : 'Waiting for the next move';
      return dist(a, a.home) < 1.2 ? { name: label, busy: a.role === 'station' && !!(a.cell && a.cell.arm), steps: [{ t: 'work', dur: 6, kind: 'idle', label }] } : { name: label, busy: false, steps: [{ t: 'go', to: a.home, label: ROBOTS.has(a.role) ? 'Back to the charger' : 'Back to standby' }, { t: 'work', dur: 4, kind: 'idle', label }] };
    }
    jobAF(a) {
      const out = soonest(this.trucks, T => this.lanes[T.carrier].length > (T.claimN || 0));
      const inT = this.trucks.find(T => T.kind === 'in' && T.ph === 'docked' && T.remaining > 0);
      const infeedBusy = this.items.filter(it => it.key === 'inf').length >= 3 || this.agents.filter(x => x.job && x.job.infeed).length >= 2;
      if (out && (!inT || infeedBusy || out.depart - this.t < 40 * 60 || this.lanes[out.carrier].length >= 4)) return this.jobAFLoad(a, out);
      if (inT && !infeedBusy) return this.jobAFUnload(a, inT);
      if (out) return this.jobAFLoad(a, out);
      return null;
    }
    jobAFUnload(a, T) {
      T.remaining--; T.active++;
      const d = T.door, S = this.plan.skus, H = this.G.H, A = this.A; let pal = null;
      return { name: `Unload ${T.id}`, busy: true, infeed: true, steps: [
        { t: 'go', to: { x: d.x, y: H - 4 }, label: `To dock ${d.id}` },
        { t: 'go', to: { x: d.x, y: H + 9 }, label: `Into trailer ${T.id}` },
        { t: 'work', dur: AUTO_STD.afUnload, kind: 'lift', lvl: 0, label: 'Scan and lift a pallet', done: () => { const sku = T.pallets.pop(); pal = { kind: 'in', sku, qty: S[sku].cpp, cases: S[sku].cpp, lpn: null, t0: T.tl.gate ?? this.t }; a.carry = pal; this.rcv.push(pal); } },
        { t: 'go', to: { x: d.x, y: H - 4 }, label: 'Out of the trailer' },
        { t: 'go', to: { x: A.INF3.x + 3.5, y: A.INF3.y }, label: 'To the inbound conveyor' },
        { t: 'wait', kind: 'queue', label: 'Waiting for space on the infeed', until: () => !this.items.some(it => it.key === 'inf' && it.s < AUTO_STD.gap) },
        { t: 'work', dur: AUTO_STD.lift, label: 'Set the pallet on the infeed', done: () => { a.carry = null; T.active--; this.route(pal, [A.INF3, A.QA3], 'inf', () => { if (this.qa.pal) return false; this.qa.pal = pal; this.qa.t = 0; return true; }); } },
      ] };
    }
    jobAFLoad(a, T) {
      T.claimN = (T.claimN || 0) + 1; T.active++; const d = T.door, ci = T.carrier, H = this.G.H, A = this.A; let pal = null;
      return { name: `Load ${T.partner} · ${d.id}`, busy: true, steps: [
        { t: 'go', to: { x: this.G.LANES[this.carriers[ci].lane] + 4.7, y: A.LANE3.bot + 4.2 }, label: `To the ${T.partner} lane` },
        { t: 'work', dur: AUTO_STD.lift, kind: 'lift', lvl: 0, label: 'Lift the next pallet from the lane', done: () => { pal = this.lanes[ci].shift(); T.claimN--; a.carry = pal; } },
        { t: 'go', to: { x: d.x, y: H - 4 }, label: `To dock ${d.id}` },
        { t: 'go', to: { x: d.x, y: H + 9 }, label: 'Into the trailer' },
        { t: 'work', dur: AUTO_STD.afLoad, label: 'Place and scan · shipment status updated', done: () => {
          a.carry = null; T.active--; if (!pal) return; T.loaded.push(pal); this.k.loaded++;
          for (const u of pal.units) { u.outLeft--; if (u.outLeft <= 0 && u.status !== 'loaded') { u.status = 'loaded'; const o = this.ordersS[u.order]; o.loaded++; if (o.loaded === o.nUnits && !o.done) { o.done = true; this.k.loadedOrders++; } } }
        } },
        { t: 'go', to: { x: d.x, y: H - 4 }, label: 'Out of the trailer' },
      ] };
    }
    jobAMR(a) {
      const A = this.A;
      for (const cell of this.cells) for (const b of cell.b) if (b.done && !b.claim) {
        b.claim = true; const acc = { x: A.CELL_X.acc, y: b.y }; let pal = null;
        return { name: `Move a finished pallet · cell ${cell.k + 1}`, busy: true, steps: [
          { t: 'go', to: acc, label: `To cell ${cell.k + 1}` },
          { t: 'work', dur: AUTO_STD.lift, kind: 'lift', lvl: 0, label: 'Lift the finished order pallet', done: () => { pal = b.pal; b.pal = null; b.job = null; b.done = false; b.claim = false; a.carry = pal; } },
          { t: 'go', to: A.AMR_DROP, label: 'To the wrapper infeed' },
          { t: 'wait', kind: 'queue', label: 'Waiting for space at the wrapper', until: () => this.wrapIn.length < 3 },
          { t: 'work', dur: AUTO_STD.lift, label: 'Set it on the wrapper infeed', done: () => { this.wrapIn.push(pal); a.carry = null; } },
        ] };
      }
      for (const cell of this.cells) for (const b of cell.b) if (!b.pal && !b.claim) {
        b.claim = true; const acc = { x: A.CELL_X.acc, y: b.y };
        return { name: `Empty pallet to cell ${cell.k + 1}`, busy: true, steps: [
          { t: 'go', to: A.DISP3, label: 'To the pallet dispenser' },
          { t: 'work', dur: AUTO_STD.lift, kind: 'lift', lvl: 0, label: 'Take an empty pallet', done: () => { a.carry = { kind: 'out', carrier: 0, cases: 0, empty: true }; } },
          { t: 'go', to: acc, label: `To cell ${cell.k + 1}` },
          { t: 'work', dur: AUTO_STD.lift, label: 'Place it in the build station', done: () => { b.pal = a.carry; a.carry = null; b.claim = false; } },
        ] };
      }
      return null;
    }
    jobTech(a) {
      if (this.t < (a.nextRound || 0)) return null;
      a.nextRound = this.t + 25 * 60 + this.R() * 15 * 60;
      const A = this.A;
      const spots = [...this.cells.map(c => ({ x: A.CELL_X.acc + 1.5, y: c.y, l: `cell ${c.k + 1}` })), ...this.G.aisles.filter((_, i) => i % 3 === 0).map(x => ({ x: x.cx, y: this.G.DOCK_Y0 - 5, l: `crane ${pad2(x.n)}` })), { x: A.WRAP3.x + 6, y: A.WRAP3.y, l: 'the wrapper' }];
      const s = spots[Math.floor(this.R() * spots.length)];
      return { name: `Inspection round · ${s.l}`, busy: false, steps: [{ t: 'go', to: s, label: `To ${s.l}` }, { t: 'work', dur: 90, kind: 'idle', label: `Checking ${s.l}` }, { t: 'go', to: a.home, label: 'Back to the control station' }] };
    }
  }

  /* ---------- results for the dashboard ---------- */
  function dockStats(s) {
    const T = s.trucks, now = s.t;
    const arrived = T.filter(x => x.tl.gate != null);
    const onTime = arrived.filter(x => Math.abs(x.tl.gate - x.appt) <= 900).length;
    const left = T.filter(x => x.tl.out != null);
    const turn = left.length ? left.reduce((a, x) => a + (x.tl.out - x.tl.gate), 0) / left.length : null;
    const yarded = T.filter(x => x.tl.yardIn != null);
    const yw = yarded.length ? yarded.reduce((a, x) => a + ((x.tl.yardOut ?? now) - x.tl.yardIn), 0) / yarded.length : 0;
    const doorUse = s.doors.map(d => ({ id: d.id, kind: d.kind, u: now ? d.log.reduce((a, l) => a + (Math.min(l.t1 ?? now, now) - l.t0), 0) / now : 0 }));
    return { total: T.length, arrived: arrived.length, onTime, turn, yarded: yarded.length, yw, doorUse, d2s: d2sAll(s).avg };
  }
  // The shared scorecard inputs (see tools/shared/kpi.js):
  // wait gate to door, turn gate in to gate out, trucks past free time, trailers out more than 15 min after cut-off,
  // orders on their trailer, dock-to-stock from truck arrival, the busiest floor crew, and labor for the paid shift.
  function score(s, o = {}) {
    const free = (o.free ?? 120) * 60, detRate = o.detRate ?? 75, now = s.t, T = s.trucks, avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
    const gated = T.filter(x => x.tl.gate != null), docked = gated.filter(x => x.tl.dock != null), gone = gated.filter(x => x.tl.out != null);
    const waits = docked.map(x => (x.tl.dock - x.tl.gate) / 60), turns = gone.map(x => (x.tl.out - x.tl.gate) / 60);
    const dwell = x => ((x.tl.out ?? now) - x.tl.gate), held = gated.filter(x => dwell(x) > free), det = gated.reduce((a, x) => a + Math.max(0, dwell(x) - free), 0) / 3600 * detRate;
    const outs = T.filter(x => x.kind === 'out' && x.tl.out != null), lateOut = outs.filter(x => x.tl.out > (x.depart0 ?? x.depart) + 15 * 60).length;
    const m = summary(s), roles = FLOOR_ROLES ? [...FLOOR_ROLES] : [], crewU = Math.max(0, ...roles.map(r => util(s, r) || 0));
    const people = crew(s).filter(c => c.human).reduce((a, c) => a + c.n, 0), paidH = s.plan.shift.paid ?? s.plan.shift.len / 3600, loaded = o.loaded ?? 38, over = (s.plan.shift.over || 0) / 3600;
    const came = s.agents.reduce((n, a) => n + (a.since || 0), 0) / Math.max(1, s.plan.shift.len);   // people called in are paid from when they arrive
    const labor = Math.max(0, people * Math.min(1, now / Math.max(1, s.plan.shift.len)) - came) * paidH * loaded + people * Math.min(over, now / 3600) * ((o.over ?? loaded) - loaded);   // hours before the shift cost the overtime rate
    return { wait: avg(waits), maxWait: waits.length ? Math.max(...waits) : null, turn: avg(turns), held: held.length, live: gated.length, heldPct: gated.length ? held.length / gated.length : 0, detCost: det,
      lateOut, outs: outs.length, outsAll: T.filter(x => x.kind === 'out').length, onTime: m.onTime, late: m.late, d2s: m.d2s != null ? m.d2s / 3600 : null, d2sOpen: m.d2sOpen, leftIn: m.d2sN ? m.d2sLeft / m.d2sN : 0, crewU, people, paidH, over, labor, loaded, cases: m.cases,
      wrapU: s.wrappers && now ? (s.k.wrapBusy || 0) / now : null, wrappers: s.wrappers ? s.wrappers.length : 0 };
  }
  // the benchmarked items, in the order both tools show them
  const benchItems = k => [{ key: 'onTime', v: k.onTime != null ? 100 * k.onTime : null }, { key: 'lateOut', v: k.outs ? 100 * k.lateOut / k.outs : null }, { key: 'd2s', v: k.d2s },
    { key: 'wait', v: k.wait }, { key: 'turn', v: k.turn }, { key: 'held', v: k.live ? 100 * k.heldPct : null }, { key: 'crew', v: 100 * k.crewU }];
  // Headcount and machine counts behind a run, for labor and cost.
  function crew(s) {
    const n = r => s.agents.filter(a => a.role === r).length, out = [];
    const add = (role, count, human) => { if (count) out.push({ role, name: ROLE_NAME[role], n: count, human }); };
    if (s.auto) { add('driver', n('driver'), true); add('agv', n('agv'), false); add('mover', n('mover'), true); add('amr', n('amr'), false); add('station', n('station'), true); add('tech', n('tech'), true); }
    else { add('receiver', n('receiver'), true); add('forklift', n('forklift'), true); add('autofork', n('autofork'), false); add('picker', n('picker'), true); add('shipper', n('shipper'), true); add('amr', n('amr'), false); }
    add('clerk', n('clerk'), true); add('supervisor', n('supervisor'), true);
    return out;
  }
  const present = (s, ag) => ag.reduce((n, a) => n + s.t - (a.since || 0), 0);   // seconds on the floor so far
  function util(s, role) {
    const ag = s.agents.filter(a => a.role === role); if (!ag.length || !s.t) return null;
    const busy = ag.reduce((a, x) => a + x.stats.busy, 0), brk = ag.reduce((a, x) => a + x.stats.brk, 0);
    return Math.min(1, busy / Math.max(1, present(s, ag) - brk));
  }
  // where a role's paid time went so far, as shares: walking or driving, hands on, waiting, breaks, no work
  function timeSplit(s, role) {
    const ag = s.agents.filter(a => a.role === role), tot = present(s, ag); if (!tot) return null;
    const f = k => ag.reduce((a, x) => a + x.stats[k], 0) / tot, walk = f('walk'), hands = f('hands'), busy = f('busy'), brk = f('brk');
    return { walk, hands, wait: Math.max(0, busy - walk - hands), brk, idle: Math.max(0, 1 - busy - brk), miles: ag.reduce((a, x) => a + x.stats.travel, 0) / 5280, n: ag.length };
  }
  // how fast people and machines worked, in the units published figures use; null where the floor had none of that work
  function rates(s) {
    const sum = (role, k) => s.agents.filter(a => a.role === role).reduce((x, a) => x + a.stats[k], 0), pick = sum('picker', 'busy') / 3600, reach = sum('forklift', 'busy') / 3600, dock = (sum('receiver', 'busy') + sum('shipper', 'busy')) / 3600, wrap = (s.k.wrapBusy || 0) * (s.wrappers || []).length / 3600, K = score(s);
    return { cases: pick > 1 ? (s.k.cases - s.k.fullCases) / pick : null, walk: pick > 1 ? 100 * sum('picker', 'walk') / 3600 / pick : null, moves: reach > 0.5 ? sum('forklift', 'jobs') / reach : null, dock: !s.auto && dock > 0.5 ? (s.k.received + s.k.loaded) / dock : null,
      wraps: !s.auto && wrap > 0.5 ? (s.k.wrapped - s.k.handWraps) / wrap : null, d2s: K.d2s, held: K.live ? 100 * K.heldPct : null };
  }
  // dock-to-stock, the industry definition: from the truck's arrival to the putaway scan; pallets not yet put away count up to now
  function d2sAll(s) {
    const P = s.rcv || []; if (!P.length) return { avg: null, max: null, open: 0, left: 0 };
    let sum = 0, max = 0, open = 0, left = 0; for (const p of P) { const d = (p.tPut ?? s.t) - p.t0; sum += d; max = Math.max(max, d); if (p.tPut == null) { open++; if (d > 7200) left++; } }   // left: here for more than two hours and still at the dock
    return { avg: sum / P.length, max, open, left };
  }
  function summary(s) {
    const k = s.k, ord = s.ordersS, due = ord.filter(o => s.carDeparted[o.carrier] || o.done), done = ord.filter(o => o.done && !o.late).length;
    const occ = s.auto ? s.G.slots.filter(x => x.pal).length : s.G.slots.filter(x => x.sku >= 0).length;
    return { t: s.t, lines: k.lines, cases: k.cases, orders: ord.length, loadedOrders: k.loadedOrders, onTime: due.length ? done / due.length : null, late: k.late, short: k.short,
      drops: k.drops, honey: k.honey, replen: k.replen, putaway: k.putaway, received: k.received, fullPal: k.fullPal, d2s: d2sAll(s).avg, d2sMax: d2sAll(s).max, d2sOpen: d2sAll(s).open, d2sLeft: d2sAll(s).left, d2sN: (s.rcv || []).length,
      lph: s.t > 600 ? k.lines / (s.t / 3600) : 0, cph: s.t > 600 ? k.cases / (s.t / 3600) : 0, unplaced: s.unplaced, positions: s.G.stats.positions, reserve: s.G.stats.reserve, occ, resNeed: s.resNeed,
      faces: s.G.stats.faces, faced: s.nFaced, resOnly: s.nResOnly, scanned: k.scanned, aisleBlk: k.aisleBlk, cong: k.cong, waitDrop: k.waitDrop, waitRep: k.waitRep, cycles: k.craneCycles || 0, robotLines: k.robotLines || 0, lateDep: k.lateDep, held: k.held || 0 };
  }
  return { EVENTS, STD0, STD_META, TECH0, OPS0, NEW_PACE, BATT, rates, routeStops, ROLE_NAME, CAR_COLORS, makePlan, shiftFrom, Sim, AutoSim, Agent, Grid, dockStats, crew, util, timeSplit, summary, score, benchItems, pickUnit, slotCode, slotPt, LV, R32, clamp, pad2 };
})();
if (typeof module !== 'undefined') module.exports = WHS_ENGINE;
