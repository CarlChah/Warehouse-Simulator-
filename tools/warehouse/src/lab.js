/* Whole days run away from the screen: one setup over several days, several setups on the same days,
   and a search for the setup that ships the orders at the lowest cost. A job is plain data, so the page
   can hand it to web workers and the live floor keeps moving; without workers the same code runs in slices. */
const WHS_LAB = (() => {
  const node = typeof module !== 'undefined';
  const SITE = typeof WHS_SITE !== 'undefined' ? WHS_SITE : node && require('./site.js'), E = typeof WHS_ENGINE !== 'undefined' ? WHS_ENGINE : node && require('./engine.js');
  const CO = typeof WHS_COSTS !== 'undefined' ? WHS_COSTS : node && require('./costs.js'), SD = typeof WHS_SIMDATA !== 'undefined' ? WHS_SIMDATA : node && require('./simdata.js'), SLOT = typeof WHS_SLOT !== 'undefined' ? WHS_SLOT : node && require('./slot.js');
  const clamp = E.clamp;

  /* ---------- one day ---------- */
  // job: { set, seed, vol, sf, std, perf, cost, rate, auto }
  //   set   the settings of the page (building, crew, picking, shift)      vol   this day's volume against the average day
  //   auto  null for the crew alone, or { tech, cells, afs, amrs, autoForks, cranes, height }
  function build(job, data) {
    const lay = { ...job.set, nLanes: Math.min(6, data.carriers.length) }, A = job.auto, t = A && A.tech;
    // with an order history the other days are the next real ones in it, not made-up ones
    const days = data.orders && job.set.orderDay ? data.orders.days : null, at = days ? Math.max(0, days.findIndex(d => d.date === job.set.orderDay)) : 0, real = days ? { orderDay: days[(at + (job.k || 0)) % days.length].date } : null;
    const plan = E.makePlan(job.seed >>> 0, data, { ...job.set, ...real, mult: (job.set.mult || 1) * (real ? 1 : job.vol || 1), sf: job.sf }), std = { std: job.std, perf: job.perf };
    if (t && t.asrs) { const G = SITE.buildAsrs({ ...lay, cranes: A.cranes, asrsHeight: A.height }); return new E.AutoSim(G, plan, { ...A, cells: clamp(A.cells, 1, G.A.nCellMax), ...std }); }
    const crew = { receivers: job.set.receivers, forklifts: t && t.af ? A.autoForks : job.set.forklifts, pickers: job.set.pickers, shippers: job.set.shippers };
    return new E.Sim(SITE.build(lay), plan, { ...crew, ...(A ? { tech: t, amrs: A.amrs } : {}), ...std });
  }
  // what the setup is worth: racks, trucks, wrappers and robots
  function capex(s, job) {
    const C = { ...CO.COST0, ...job.cost }, A = job.auto, set = job.set, base = CO.manualCapex(s.G.auto ? SITE.build({ ...set, nLanes: 6 }) : s.G, set, C, set);
    if (!A) return { rows: base.rows, extra: [], total: base.total, maint: base.rows.filter(r => /truck|jack|wrapper/i.test(r.label)).reduce((a, r) => a + r.total, 0), energy: 0 };
    const c = CO.autoCapex(s.G, { ...A, forklifts: A.tech.asrs ? 0 : A.autoForks }, C, base); return { rows: c.rows, extra: c.extra, total: c.total, maint: c.maintBase + (A.tech.asrs ? 0 : base.rows.filter(r => /truck|jack|wrapper/i.test(r.label)).reduce((a, r) => a + r.total, 0)), energy: c.energy };
  }
  // weeks of made-up order history for the sample, so the replay can be tried without a file: Mondays are heavy, Fridays light, and every day differs
  function history(data, set, n, seed) {
    const base = { ...data, orders: null }, WD = [0, 1.14, 1.05, 0.97, 0.98, 0.88], days = [], at = new Date(Date.UTC(2026, 9, 26));
    for (let k = 0; days.length < n; k++, at.setUTCDate(at.getUTCDate() + 1)) {
      const wd = at.getUTCDay(); if (!wd || wd === 6) continue;
      const p = E.makePlan((seed + 7919 * days.length) >>> 0, base, { ...set, early: 0, orderDay: null, mult: WD[wd] * SD.dayVar(days.length + 1) });
      days.push({ date: at.toISOString().slice(0, 10), cases: Math.round(p.orders.reduce((a, o) => a + o.cases, 0)), lines: p.orders.reduce((a, o) => a + o.lines.length, 0),
        orders: p.orders.map((o, i) => ({ id: `${100 + days.length}${String(i + 1).padStart(3, '0')}`, rel: set.shiftStart + o.release / 60, car: p.carriers[o.carrier].name.replace(/ · trailer \d+$/, ''), lines: o.lines.map(l => [l.sku, l.cases]) })) });
    }
    return { days };
  }
  const HUMANS = new Set(['receiver', 'forklift', 'picker', 'shipper', 'driver', 'mover', 'station']);
  function roleUtil(s, role) { return role === 'station' && s.cells ? (s.t ? s.cells.reduce((a, c) => a + c.busyT, 0) / (s.t * s.cells.length) : 0) : E.util(s, role) || 0; }
  function result(s, job) {
    const C = { ...CO.COST0, ...job.cost }, k = E.score(s, { loaded: job.rate, over: CO.overHour(C) }), m = E.summary(s), util = {}, count = {};
    for (const c of E.crew(s)) { util[c.role] = roleUtil(s, c.role); count[c.role] = c.n; }
    if (s.cranes) util.cranes = s.cranes.reduce((a, c) => a + c.busyT, 0) / s.cranes.length / s.t;
    if (s.cells) util.cells = s.cells.reduce((a, c) => a + c.busyT, 0) / s.cells.length / s.t;
    const who = Object.entries(util).filter(([r]) => HUMANS.has(r) || r === 'cranes' || r === 'cells').concat(k.wrapU != null ? [['wrapper', k.wrapU]] : []).sort((a, b) => b[1] - a[1])[0] || ['', 0];
    const cap = capex(s, job), equip = (cap.total / C.years + cap.maint * C.maint / 100 + cap.energy) / C.days;
    const walkers = s.agents.filter(a => HUMANS.has(a.role)), busyH = walkers.reduce((a, x) => a + x.stats.busy, 0) / 3600;
    // the most trucks at the doors at one time: how many doors the day really uses
    const most = kind => { const E1 = []; for (const T of s.trucks) if (T.kind === kind && T.tl.dock != null) E1.push([T.tl.dock, 1], [T.tl.out ?? s.t, -1]); let n = 0, mx = 0; for (const [, d] of E1.sort((a, b) => a[0] - b[0] || a[1] - b[1])) mx = Math.max(mx, n += d); return mx; };
    return { doorsIn: most('in'), doorsOut: most('out'), yarded: s.trucks.filter(T => T.tl.yardIn != null).length, stock: s.plan.skus.reduce((a, x) => a + x.stock, 0), positions: s.G.stats.positions, ...(job.slots ? { slots: slotMoves(s) } : {}), onTime: k.onTime ?? 1, late: k.late, orders: m.orders, loaded: m.loadedOrders, lines: m.lines, linesOf: s.plan.d.pickLines + (s.addLines || 0), cases: m.cases, dayCases: s.plan.d.day, short: m.short, people: k.people, labor: k.labor, paidH: k.paidH, over: k.over, lph: m.lines / Math.max(1, k.people * k.paidH),
      util, count, busiest: who[0], busiestU: who[1], wrapU: k.wrapU ?? 0, wrapN: k.wrappers, d2s: k.d2s, leftIn: k.leftIn, lateOut: k.lateOut, outs: k.outs, wait: k.wait, turn: k.turn, heldPct: k.heldPct, miles: walkers.filter(a => a.role === 'picker' || s.auto).reduce((a, x) => a + x.stats.travel, 0) / 5280,
      lastPick: s.k.lastPick || 0, capex: cap.total, equip, cost: k.labor + equip, busyCost: busyH * k.loaded, full: s.G.stats.reserve ? s.resNeed / s.G.stats.reserve : 0, trouble: (s.happened || []).length, rates: E.rates(s), k, m };
  }
  // today's pick faces against the ones worked out from past orders: what moves, how far, and what each move is worth
  function slotMoves(s) {
    const G = s.G, S = s.plan.skus, want = S.filter(x => x.l > 0 && x.v > 0).sort((a, b) => b.l - a.l || a.i - b.i), was = new Map(SLOT.today(G, want).map(([i, l]) => [i, l.i])), now = new Map(), L = G.pickLocs, near = i => Math.abs(L[i].x - G.EMPTY_STACK.x) + G.RACK_Y1 - L[i].y;
    s.ss.forEach((x, i) => { if (x.locs.length) now.set(i, x.locs[0].i); }); const moves = [], heat = m => { const h = {}; for (const [i, l] of m) h[l] = +S[i].l.toFixed(2); return h; };
    for (const [i, l] of now) { const w = was.get(i); if (w == null || w === l) continue; moves.push({ i, from: w, to: l, lines: +S[i].l.toFixed(2), ft: Math.round(near(w) - near(l)) }); }
    moves.sort((a, b) => b.ft * b.lines - a.ft * a.lines); return { moves, was: heat(was), now: heat(now), faced: now.size, fit: s.slotFit ? { before: s.slotFit.before, after: s.slotFit.after } : null };
  }
  function run(job, data) { const s = build(job, data); while (!s.ended) s.step(0.5); return result(s, job); }

  // the average of several days, with the worst one kept
  function mean(R) {
    const n = R.length, avg = f => R.reduce((a, r) => a + (f(r) || 0), 0) / n, util = {}; for (const r in R[0].util) util[r] = avg(x => x.util[r]);
    const o = { n, util, count: R[0].count, busiest: Object.entries({ ...util, wrapper: avg(r => r.wrapU) }).filter(([r]) => HUMANS.has(r) || ['cranes', 'cells', 'wrapper'].includes(r)).sort((a, b) => b[1] - a[1])[0][0], worst: Math.min(...R.map(r => r.onTime)), days: R.map(r => r.onTime) };
    const orders = R.reduce((a, r) => a + r.orders, 0); o.onTime = R.reduce((a, r) => a + r.onTime * r.orders, 0) / Math.max(1, orders);
    for (const f of ['late', 'orders', 'loaded', 'lines', 'linesOf', 'cases', 'dayCases', 'people', 'labor', 'paidH', 'over', 'lph', 'busiestU', 'wrapU', 'wrapN', 'd2s', 'lateOut', 'outs', 'wait', 'turn', 'heldPct', 'miles', 'lastPick', 'capex', 'equip', 'cost', 'busyCost', 'full']) o[f] = avg(r => r[f]);
    for (const f of ['doorsIn', 'doorsOut', 'yarded', 'stock', 'leftIn']) o[f] = Math.max(...R.map(r => r[f] || 0)); o.positions = R[0].positions; const z = R.find(r => r.slots); if (z) o.slots = z.slots;
    o.perCase = o.cost / Math.max(1, o.cases); return o;
  }
  // day 0 is the day on screen; the others have their own orders and arrivals and about 7% more or less volume
  const day = (k, seed) => ({ k, seed: (seed + 7919 * k) >>> 0, vol: SD.dayVar(k) });
  const onDays = (job, ks) => ks.map(k => ({ ...job, ...day(k, job.seed) }));

  /* ---------- the search ---------- */
  // knobs: what may change. Crew and machines go up or down one step at a time; the way of working switches between its choices.
  const get = (job, k) => k.at === 'auto' ? job.auto[k.key] : job.set[k.key];
  const put = (job, ch) => { const j = { ...job, set: { ...job.set }, auto: job.auto && { ...job.auto } }; for (const [k, v] of ch) (k.at === 'auto' ? j.auto : j.set)[k.key] = v; return j; };
  const PEOPLE = { pickers: 'picker', receivers: 'receiver', forklifts: 'forklift', shippers: 'shipper' };
  function knobs(job, allow = {}, lim = {}) {
    const A = job.auto, t = A && A.tech, K = [], on = x => allow[x] !== false;
    const crew = (key, role, min, max, at) => K.push({ key, role, min, max, at, kind: 'crew' }), pick = (key, opts) => K.push({ key, opts, kind: 'how' });
    if (t && t.asrs) {
      if (on('gear')) { crew('cranes', 'cranes', 2, lim.cranes || 12, 'auto'); crew('cells', t.arms ? 'cells' : 'station', 1, lim.cells || 12, 'auto'); }
      if (on(t.af ? 'gear' : 'crew')) crew('afs', t.af ? 'agv' : 'driver', 1, 6, 'auto'); if (on(t.amr ? 'gear' : 'crew')) crew('amrs', t.amr ? 'amr' : 'mover', 1, 8, 'auto');
      return K;
    }
    const two = k => Math.min(2, job.set[k]);   // nobody ends up alone in a role, so one sick call does not stop it, unless that is how a small site already runs
    if (on('crew')) { crew('pickers', 'picker', two('pickers'), 80); if (!(t && t.af)) crew('forklifts', 'forklift', two('forklifts'), 24); crew('receivers', 'receiver', two('receivers'), 14); crew('shippers', 'shipper', two('shippers'), 16); }
    if (on('gear')) { crew('wrappers', 'wrapper', 1, 4); if (t && t.af) crew('autoForks', 'autofork', 1, 12, 'auto'); if (t && t.amr) crew('amrs', 'amr', 1, 10, 'auto'); if (on('trip') && job.set.pickMethod !== 'zone') pick('palTrip', [1, 2]); }
    if (on('how')) { pick('route', ['sshape', 'gap', 'best']); pick('pickMethod', ['batch', 'zone', 'wave']); pick('tripMax', allow.small || job.set.tripMax > 8 ? [4, 8, 14, 24, 36] : [2, 4, 6, 8]); pick('placement', ['smart', 'family']); pick('putRule', ['receipt', 'pallet']); }
    return K;
  }
  // lower is better: first reach the target, then the cost of the day. Spare time counts a little, because it lets the next step remove a person.
  // The dock keeps to its limits too: pallets put away within 4 h and no more than one in twenty left for tomorrow, trucks turned in 2 h, trailers out by their cut-off.
  const misses = r => (r.d2s > 4 || r.leftIn > 0.05) + (r.turn > 120) + (r.heldPct > 0.1) + (r.lateOut > 0);
  // Nobody can work every minute: above 90% busy, a crew that is too thin costs more than the person it saves.
  const strain = r => Object.entries(r.util).reduce((a, [k, u]) => a + (HUMANS.has(k) ? 8 * Math.max(0, u - 0.9) * r.count[k] * r.labor / Math.max(1, r.people) : 0), 0);
  const goal = (r, target) => (r.onTime < target - 1e-9 ? 1e7 + (target - r.onTime) * 1e8 : 0) + 3e5 * misses(r) + r.cost + 0.4 * r.busyCost + strain(r);
  const same = job => JSON.stringify([job.set, job.auto]);
  // o.ks: the days to run (0 is the day on screen, 1 the next, and so on); o.volume(k): how big day k is, to find the busiest
  // o: { base, target, allow, lim, run(jobs) -> Promise<results>, tell(event), stop() -> bool, budget, days }
  // It works on the busiest of the days, so the crew it finds is not sized for a quiet one.
  async function search(o) {
    const all = o.ks || Array.from({ length: Math.max(1, o.days ?? 5) }, (_, i) => i), vol = o.volume || (k => SD.dayVar(k)), busy = all.reduce((a, k) => vol(k) > vol(a) ? k : a, 0), rest = all.filter(k => k !== busy), at0 = o.base;
    const { target } = o, base = { ...at0, ...day(busy, at0.seed) }, K = knobs(base, o.allow, o.lim), seen = new Map(), dropped = new Set(), log = []; let n = 0;
    const tell = e => o.tell && o.tell({ n, ...e }), G = x => goal(x.r, target);
    const tryAll = async (from, sets) => {   // sets: lists of [knob, value]; each new one runs that day
      const T = []; for (const ch of sets) { const job = put(from.job, ch), key = same(job); if (seen.has(key) || T.some(t => t.key === key)) continue; T.push({ job, key, ch, from }); }
      if (!T.length) return []; const R = await o.run(T.map(t => t.job), (i, r) => { n++; T[i].r = r; seen.set(T[i].key, T[i]); tell({ type: 'tried', c: T[i] }); });
      T.forEach((t, i) => { t.r = R[i]; }); return T.filter(t => t.r);
    };
    let best = (await tryAll({ job: base }, [[]]))[0]; if (!best) return null; const first = best; best.path = []; tell({ type: 'best', c: best });
    for (let round = 0; round < 14 && n < (o.budget || 90) && !(o.stop && o.stop()); round++) {
      const r = best.r, moves = [], hot = K.filter(k => k.kind === 'crew').map(k => ({ k, u: k.role === 'wrapper' ? r.wrapU : r.util[k.role] || 0 })).sort((a, b) => b.u - a.u), short = r.onTime < target - 1e-9 || misses(r) > 0;
      hot.forEach(({ k, u }, i) => {
        const v = get(best.job, k), big = Math.max(1, Math.round(v * 0.15));
        if (short ? u > 0.6 || i < 2 : u > 0.9) { if (v < k.max) moves.push([[k, v + 1]]); if (short && big > 1 && v + big <= k.max) moves.push([[k, v + big]]); }
        if ((!short || u < 0.55) && u < 0.9 && v > k.min) { moves.push([[k, v - 1]]); if (big > 1 && u < 0.8 && v - big >= k.min) moves.push([[k, v - big]]); }
      });
      // one person less and one wrapper more: with less waiting at the wrapper, the same work takes fewer hands
      const wr = hot.find(({ k }) => k.role === 'wrapper'); if (!short && wr && wr.u > 0.6 && get(best.job, wr.k) < wr.k.max) for (const { k, u } of hot) if (k !== wr.k && u > 0.7 && u < 0.95 && get(best.job, k) > k.min) moves.push([[k, get(best.job, k) - 1], [wr.k, get(best.job, wr.k) + 1]]);
      // the whole crew at once, to where everyone is about 85% busy: a big step first, then one person at a time
      if (round < 2) { const jump = hot.filter(({ k }) => k.kind === 'crew').map(({ k, u }) => { const v = get(best.job, k), w = k.role === 'wrapper' ? v + (short && u > 0.75) : clamp(Math.ceil(v * u / 0.86) + (short && u > 0.85 ? 1 : 0), k.min, k.max); return [k, Math.min(w, k.max)]; }).filter(([k, w]) => w !== get(best.job, k)); if (jump.length > 1) moves.unshift(jump); }
      for (const k of K) if (k.kind === 'how') for (const v of k.opts) if (v !== get(best.job, k) && !dropped.has(k.key + v)) moves.push([[k, v]]);
      const T = await tryAll(best, moves), g0 = G(best); for (const t of T) if (t.ch.length === 1 && t.ch[0][0].kind === 'how' && G(t) > g0 + (short ? 2e6 : 0.04 * r.cost)) dropped.add(t.ch[0][0].key + t.ch[0][1]);
      // a faster way of working only pays once the crew is trimmed to match, so those are tried together
      const trims = T.filter(t => t.ch.length === 1 && t.ch[0][0].kind === 'how' && t.r.onTime >= target - 1e-9).map(t => [...t.ch, ...K.filter(k => k.kind === 'crew' && k.role !== 'wrapper').map(k => [k, get(best.job, k), Math.max(k.min, Math.ceil(get(best.job, k) * (t.r.util[k.role] || 0) / 0.89))]).filter(([, v, w]) => w < v).map(([k, , w]) => [k, w])]).filter(c => c.length > 1);
      if (trims.length && !(o.stop && o.stop())) T.push(...await tryAll(best, trims.sort((a, b) => b.length - a.length).slice(0, 5)));
      // moving products is work too, so another placement has to gain more than a rounding error
      let good = T.filter(t => G(t) < g0 - (t.ch.some(([k]) => k.key === 'placement') ? 0.005 * r.cost : 1)).sort((a, b) => G(a) - G(b)); if (!good.length) break;
      // changes that each help are also tried together: the best two, three, and all of them
      const uniq = []; for (const t of good) if (t.ch.length === 1 && !uniq.some(u => u.ch[0][0].key === t.ch[0][0].key)) uniq.push(t);
      if (uniq.length > 1 && !(o.stop && o.stop())) good = good.concat(await tryAll(best, [2, 3, 5, uniq.length].filter((x, i, a) => x <= uniq.length && a.indexOf(x) === i).map(x => uniq.slice(0, x).flatMap(u => u.ch)))).sort((a, b) => G(a) - G(b));
      const next = good[0]; next.path = [...best.path, { ch: next.ch.map(([k, v]) => ({ key: k.key, at: k.at, from: get(best.job, k), to: v })), before: best.r, after: next.r }]; best = next; tell({ type: 'best', c: best });
      if (next.ch.some(([k]) => k.kind === 'how' || k.role === 'wrapper')) dropped.clear();   // what did not help before may help now: two pallets a trip only pays with a second wrapper
    }
    // one day can be lucky: the best few also run the other days, and the cheapest that holds the target over all of them wins
    const pool = [...seen.values()].filter(c => c !== first).sort((a, b) => G(a) - G(b)).slice(0, o.finalists || 4), done = win => ({ first, best: { ...win, job: { ...win.job, seed: at0.seed, vol: at0.vol, k: 0 } }, tested: n, held: ok(win), days: all.length });
    const check = async L => { const jobs = L.flatMap(c => rest.map(k => ({ ...c.job, ...day(k, at0.seed) }))), R = rest.length ? await o.run(jobs, () => tell({ type: 'checked' })) : []; L.forEach((c, i) => { c.all = mean([c.r, ...R.slice(i * rest.length, (i + 1) * rest.length).filter(Boolean)]); }); };
    tell({ type: 'check', k: pool.length + 1 }); await check([first, ...pool]);
    const ok = c => c.all.onTime >= target - 1e-9, clean = c => ok(c) && !misses(c.all), price = c => c.all.cost * (c.job.set.placement === best.job.set.placement ? 1 : 1.005), rank = (a, b) => (ok(b) - ok(a)) || (clean(b) - clean(a)) || (ok(a) ? price(a) - price(b) : b.all.onTime - a.all.onTime);   // a cheaper crew that leaves pallets at the dock is not cheaper
    let win = pool.slice().sort(rank)[0] || first;
    // not enough on the other days: one more of whoever is busiest, twice at most
    for (let i = 0; i < 2 && win !== first && !ok(win) && !(o.stop && o.stop()); i++) {
      const u = win.all, k = K.filter(k => k.kind === 'crew' && get(win.job, k) < k.max).sort((a, b) => (b.role === 'wrapper' ? u.wrapU : u.util[b.role] || 0) - (a.role === 'wrapper' ? u.wrapU : u.util[a.role] || 0))[0]; if (!k) break;
      const v = get(win.job, k), add = Math.max(1, Math.round(v * 0.08)), t = seen.get(same(put(win.job, [[k, v + add]]))) || (await tryAll(win, [[[k, Math.min(k.max, v + add)]]]))[0]; if (!t) break; await check([t]); if (rank(t, win) < 0) win = t; else break;
    }
    if (win !== first && ok(first) && clean(first) >= clean(win) && first.all.cost <= win.all.cost) win = first;   // nothing beats the setup it started from
    return done(win);
  }
  // the difference between two setups as [key, from, to]
  function diff(a, b, keys) {
    const out = []; for (const k of keys || Object.keys(b.set)) if (JSON.stringify(a.set[k]) !== JSON.stringify(b.set[k])) out.push([k, a.set[k], b.set[k]]);
    const x = a.auto, y = b.auto; if (!x !== !y) out.push(['auto', x, y]); else if (x) for (const k of ['cranes', 'height', 'cells', 'afs', 'amrs', 'autoForks']) if (x[k] !== y[k] && !(k === 'autoForks' ? y.tech.asrs || !y.tech.af : k === 'amrs' ? !y.tech.asrs && !y.tech.amr : !y.tech.asrs)) out.push([k, x[k], y[k], 'auto']);
    return out;
  }

  /* ---------- running many ---------- */
  /* ---------- the road from today to what the warehouse needs ----------
     Every way of picking, every way of slotting and every level of automation runs the same days as today's setup, with today's crew.
     Then the crew is sized for each of the best ones, so they can be compared on the people and the money it takes to reach the service level. */
  /* the smallest crew (and wrappers, robots or cranes) that reaches the service level, with everything else left as it is.
     It starts from how busy everyone was, then adds where it falls short or takes one away, on the busiest day; the others confirm it. */
  async function crewFor(o) {
    const { base, target, ks } = o, vol = o.volume || (k => SD.dayVar(k)), busy = ks.reduce((a, k) => vol(k) > vol(a) ? k : a, ks[0]), K = knobs(base, { how: false, trip: false }, o.lim), halt = () => o.stop && o.stop(), tried = new Map();
    const one = async job => { const key = same(job); if (tried.has(key)) return tried.get(key); const r = (await o.run([{ ...job, ...day(busy, base.seed) }]))[0]; tried.set(key, r); return r; }, U = (r, k) => k.role === 'wrapper' ? r.wrapU : r.util[k.role] || 0;
    const fine = r => r.onTime >= target - 1e-9 && !misses(r) && strain(r) < 0.02 * r.cost, set = (job, k, v) => put(job, [[k, clamp(v, k.min, k.max)]]);
    let job = { ...base }, r = (o.seen && o.seen[ks.indexOf(busy)]) || await one(job), best = null; if (!r) return null;
    const first = r, rightSize = () => put(job, K.map(k => [k, k.role === 'wrapper' ? Math.min(k.max, get(job, k) + (r.wrapU > 0.75 && !fine(r) ? 1 : 0)) : clamp(Math.ceil(get(job, k) * U(r, k) / 0.86), k.min, k.max)]));
    job = rightSize(); const better = (a, b) => goal(a, target) < goal(b, target) - 1;
    // short of the goal: more of everyone at the limit, and next to it more of one role at a time, because whoever looks busiest may only be waiting for someone else
    const up = (from, L, f) => put(from, L.map(k => [k, Math.min(k.max, get(from, k) + (k.role === 'wrapper' ? 1 : Math.max(1, Math.round(get(from, k) * f))))]));
    let c = { job, r: await one(job) }, wide = false; if (!c.r) return null;
    for (let i = 0; i < 9 && !fine(c.r) && !halt(); i++) {
      const gap = target - c.r.onTime, f = gap > 0.3 || wide ? 0.25 : gap > 0.1 ? 0.15 : 0.07, can = K.filter(k => get(c.job, k) < k.max && (wide || U(c.r, k) > 0.5)).sort((a, b) => U(c.r, b) - U(c.r, a)); if (!can.length) break;
      const L = [can.filter(k => U(c.r, k) > 0.85), can.slice(0, 2), can, ...can.slice(0, 4).map(k => [k])].filter(x => x.length), J = [...new Map(L.map(x => up(c.job, x, f)).map(j => [same(j), j])).values()];
      const T = (await Promise.all(J.map(async j => ({ job: j, r: await one(j) })))).filter(x => x.r).sort((a, b) => goal(a.r, target) - goal(b.r, target)); if (T[0] && better(T[0].r, c.r)) { c = T[0]; wide = false; } else if (wide) break; else wide = true;
    }
    best = c; const floor = new Set(); let cut = [], bulk = true;
    // who could do with less: everybody with time to spare at once, and when that is too much, one person at a time
    const trim = () => { const can = K.filter(k => !floor.has(k.key) && get(best.job, k) > k.min).map(k => { const v = get(best.job, k), u = U(best.r, k); return { k, u: u * v / (v - 1), to: Math.max(k.min, bulk ? Math.min(v - 1, Math.ceil(v * u / 0.88)) : v - 1) }; }).filter(x => x.u < 0.95).sort((a, b) => a.u - b.u); cut = bulk ? can : can.slice(0, 1); if (cut.length < 2) bulk = false; if (!cut.length) return false; job = put(best.job, cut.map(({ k, to }) => [k, to])); return true; };
    if (fine(best.r) && trim()) for (let i = 0; i < 14 && !halt(); i++) {
      r = await one(job); if (!r) break;
      if (fine(r) && r.cost < best.r.cost - 1) best = { job, r }; else if (bulk) bulk = false; else floor.add(cut[0].k.key); if (!trim()) break;
    }
    const rest = ks.filter(k => k !== busy), days = async c => { const R = await o.run(rest.map(k => ({ ...c.job, ...day(k, base.seed) }))); c.all = mean([c.r, ...R.filter(Boolean)]); return c; };
    await days(best);
    for (let i = 0; i < 2 && best.all.onTime < target - 1e-9 && !halt(); i++) {   // enough on the busiest day and not on the others: one more, of whoever helps most
      const can = K.filter(k => get(best.job, k) < k.max).sort((a, b) => U(best.all, b) - U(best.all, a)).slice(0, 3), T = (await Promise.all(can.map(async k => { const j = set(best.job, k, get(best.job, k) + 1), q = await one(j); return q && days({ job: j, r: q }); }))).filter(Boolean).sort((a, b) => goal(a.all, target) - goal(b.all, target));
      if (!T[0] || !better(T[0].all, best.all)) break; best = T[0];
    }
    // the setup it started from stays in the running, over the same days
    const start = o.seen && o.seen.length === ks.length && o.seen.every(Boolean) ? { job: base, r: first, all: mean(o.seen) } : null; if (start && goal(start.all, target) < goal(best.all, target) - 1) best = start;
    return { first, best: { ...best, job: { ...best.job, seed: base.seed, vol: base.vol, k: 0 } }, held: best.all.onTime >= target - 1e-9 };
  }
  const MOVE_H = 0.2;   // hours to move one product to another pick face
  const STYLES = ['single', 'batch', 'zone', 'wave'], PLACES = ['today', 'velocity', 'family', 'smart'];
  // o: { base, target, ks, volume, autos: { name: { auto config } }, lim, run, tell, stop }
  async function road(o) {
    const { base, target } = o, at = s => ({ ...base, auto: null, set: { ...base.set, ...s } }), ks = o.ks || [0, 1, 3], route = base.set.route, O = [], halt = () => o.stop && o.stop();
    const add = (stage, key, job, about) => { const x = { stage, key, job, about, days: [], r: null }; O.push(x); return x; }, today = add('today', 'today', at({}));
    for (const m of STYLES) for (const w of [...new Set([route, 'best'])]) add('pick', `${m}|${w}`, at({ pickMethod: m, route: w }), { method: m, route: w });
    for (const p of PLACES) add('slot', p, { ...at({ placement: p }), ...(p === 'today' ? {} : { slots: true }) }, { place: p });
    for (const [k, auto] of Object.entries(o.autos || {})) add('auto', k, { ...at({}), auto }, { kind: k });
    const tell = e => o.tell && o.tell(e), key = j => same(j) + (j.slots ? 's' : ''), uniq = new Map(); for (const x of O) { const k = key(x.job); if (!uniq.has(k)) uniq.set(k, []); uniq.get(k).push(x); }
    const U = [...uniq.values()], jobs = ks.flatMap((k, d) => U.map(L => ({ L, d, job: { ...L[0].job, ...day(k, base.seed), ...(d ? { slots: undefined } : {}) } })));   // day by day, so every option shows a first result early
    tell({ type: 'plan', options: O, runs: jobs.length });
    await o.run(jobs.map(j => j.job), (i, r) => { for (const x of jobs[i].L) { x.days[jobs[i].d] = r; x.r = mean(x.days.filter(Boolean)); } tell({ type: 'ran' }); });
    const R = { options: O, today, target, ks }; if (halt() || O.some(x => !x.r)) return { ...R, stopped: true };
    const top = s => O.filter(x => x.stage === s && x.r).sort((a, b) => goal(a.r, target) - goal(b.r, target))[0];
    // slotting is about walking: the hours pickers walk a day, and the work of moving the products spread over the quarter a layout stays good. Orders on time only count when the difference is clear
    const slots = O.filter(x => x.stage === 'slot'), on = Math.max(...slots.map(x => x.r.onTime)), effort = x => x.r.miles / 3 + (x.r.slots ? x.r.slots.moves.length * MOVE_H / 63 : 0) + (x.r.onTime < on - 0.03 ? 1e6 : 0); const best = slots.slice().sort((a, b) => effort(a) - effort(b))[0], stay = slots.find(x => x.key === 'today'); R.slot = effort(best) < 0.97 * effort(stay) ? best : stay; R.pick = top('pick'); tell({ type: 'ranked', R });
    const size = async x => { if (!x || halt()) return; const s = await crewFor({ ...o, base: { ...x.job, slots: undefined }, ks, seen: x.days.length ? x.days : null }); if (s) { x.need = s.best; x.held = s.held; x.r = x.r || s.best.all; } tell({ type: 'sized', x }); };
    const all = async () => {   // the best of each together, with a crew to match, and from there every other combination
      const from = at({ pickMethod: R.pick.about.method, route: R.pick.about.route, placement: R.slot.about.place, ...(o.allow && o.allow.gear === false ? {} : { wrappers: Math.min(4, base.set.wrappers + (today.r.wrapU > 0.75 ? 1 : 0)) }) }), s = o.allow && o.allow.crew === false ? null : await crewFor({ ...o, base: from, ks }); if (halt()) return;
      R.all = await search({ base: s ? s.best.job : from, target, allow: { ...o.allow }, lim: o.lim, ks, volume: o.volume, budget: 45, finalists: 3, run: o.run, stop: o.stop, tell: e => tell({ ...e, type: 'all-' + e.type }) }); tell({ type: 'all', R });
    };
    // the quickest fix there is: the same people and way of working, starting earlier on overtime. The shortest that ships on time; when none does, the shortest that comes within a point of the best
    const ok = t => !!t && t.all.onTime >= target - 1e-9, quick = k => { const T = []; return { T, go: async m => { const job = at({ [k]: m }), L = (await o.run(ks.map(d => ({ ...job, ...day(d, base.seed) })))).filter(Boolean); if (L.length === ks.length) T.push({ m, job, all: mean(L) }); return T.find(t => t.m === m); } }; };
    const early = async () => {
      if (halt() || today.r.onTime >= target - 1e-9 || base.set.early) return; const { T, go } = quick('early');
      if (ok(await go(60))) await go(30); else if (!halt() && !ok(await go(90)) && !halt()) await go(120);
      const top = Math.max(0, ...T.map(t => t.all.onTime)), b = T.sort((x, y) => x.m - y.m).find(t => t.all.onTime >= Math.min(target, top - 0.01) - 1e-9); if (!b || b.all.onTime < today.r.onTime + 0.02) return;
      const x = add('early', 'early', b.job, { min: b.m }); x.r = b.all; x.held = ok(b); x.need = { job: { ...b.job, seed: base.seed, vol: base.vol, k: 0 }, all: b.all }; tell({ type: 'sized', x });
    };
    // and the one that costs nothing: the same shift, with the trucks leaving later. Half an hour, or the quarter or the hour when that is what it takes to ship on time
    const later = async () => {
      if (halt() || today.r.onTime >= target - 1e-9 || base.set.later) return; const { T, go } = quick('later'), a = await go(30); if (!a || halt()) return;
      const c = await go(ok(a) ? 15 : 60), b = ok(c) ? c : a; if (b.all.onTime < today.r.onTime + 0.02) return; const hour = T.find(t => t.m === 60);
      const x = add('later', 'later', b.job, { min: b.m, hour: hour && hour.all.onTime }); x.r = b.all; x.held = ok(b); x.need = { job: { ...b.job, seed: base.seed, vol: base.vol, k: 0 }, all: b.all }; tell({ type: 'sized', x });
    };
    await Promise.all([all(), later(), early(), size(today), size(R.pick), size(R.slot), ...O.filter(x => x.stage === 'auto').map(size)]);
    // the answer is never worse than one of the steps on the way to it
    if (R.all) for (const x of [today, R.pick, R.slot]) if (x.need && goal(x.need.all, target) < goal(R.all.best.all, target) - 1) { R.all.best = { ...x.need, key: same(x.need.job) }; R.all.held = x.held; }
    // robots on top of the better way of working, not only on top of today's
    if (R.all && R.all.best && o.autos && o.autos.robots && !halt()) await size(add('both', 'both', { ...R.all.best.job, slots: undefined, auto: o.autos.robots }));
    R.auto = O.filter(x => x.stage === 'auto' && x.need).sort((a, b) => goal(a.need.all, target) - goal(b.need.all, target))[0] || top('auto'); return R;
  }
  // inside a worker: the data comes once, then one message per job
  function serve(self) { let data = null; self.onmessage = e => { const m = e.data; if (m.data) { data = m.data; return; } try { self.postMessage({ id: m.id, r: run(m.job, data) }); } catch (err) { self.postMessage({ id: m.id, err: String(err && err.message || err) }); } }; }
  return { road, crewFor, misses, MOVE_H, STYLES, PLACES, history, build, run, result, mean, onDays, day, knobs, get, put, goal, search, diff, serve, capex, roleUtil };
})();
if (typeof module !== 'undefined') module.exports = WHS_LAB;
