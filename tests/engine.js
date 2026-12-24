/* Checks the simulation itself, without a browser: node tests/engine.js [group...]
   routes   every walking policy visits each stop once, and the shortest path is never longer than the others
   days     whole days with every picking method, layout and crew setting; stock, pallets and time must add up
   overtime starting the shift earlier moves the crew and not the orders or the trucks, and the early hours cost the overtime rate
   racks    the person's own number of rack rows: as asked when they fit, never wider than the building
   cad      buildings read from drawings: walls, racks, doors and units as drawn, and files that are no drawing are refused with a way out
   case     the business case: money adds up by hand, only what is missing is bought, and the choice follows the payback the company accepts
   odd      extreme and random settings must still finish the day
   find     the search for a better setup only changes what it may, and never ends on something worse
   slot     better pick locations: every product keeps one face of its own, nobody else's, and the day gets shorter on foot
   profile  what the data says: shares add up, slow stock and rising products are found, and chance is not taken for a trend
   fit      a file that does not describe the warehouse gets a building, doors and a crew that hold its stock and ship on time
   real     people and machines work at the pace published warehouse figures describe
   match    from the rates a site measures, the pace of its crew is found again, and with it the share of orders it ships on time
   detail   the 3D floor gives up detail on slow computers only, and takes it back when it can
   small    a small site never gets an answer that is worse than what it does today
   data     order files, good and messy, are read right and a real day replays exactly its own orders
   Days run in parallel, one worker per CPU. */
const { Worker, isMainThread, workerData, parentPort } = require('worker_threads'), os = require('os'), path = require('path');
const SRC = path.join(__dirname, '../tools/warehouse/src/');
global.WHS_SITE = require(SRC + 'site.js');
const E = require(SRC + 'engine.js'), SD = require(SRC + 'simdata.js'), SITE = global.WHS_SITE, SLOT = require(SRC + 'slot.js'), PROFILE = require(SRC + 'profile.js'), FIT = require(SRC + 'fit.js'), OPS = require(SRC + 'ops.js'), LAB = require(SRC + 'lab.js'), CAD = require(SRC + 'cad.js'), CASE = require(SRC + 'case.js'), CO = require(SRC + 'costs.js'), BOOK = require(SRC + 'casebook.js'), XLSX = require(SRC + 'xlsx.js'), { make } = require('./drawings.js'), REAL = require(SRC + 'reality.js'), DATA = SD.sampleData();
const D = SD.DEFAULTS, bad = (ok, msg) => { if (!ok) throw new Error(msg); };

function day(over, auto) {
  const data = SD.sampleData(), set = { ...D, nLanes: Math.min(6, data.carriers.length), ...over }, plan = E.makePlan(over.seed || 20260214, data, { ...set, sf: SD.dayFactors(data.monthly, set.season, set.peakDay) });
  const crew = { receivers: set.receivers, forklifts: set.forklifts, pickers: set.pickers, shippers: set.shippers };
  const s = auto === 'asrs' ? new E.AutoSim(SITE.buildAsrs({ ...set, cranes: 0, asrsHeight: 60 }), plan, { tech: { asrs: true, arms: true, af: true, amr: true }, cells: 4, afs: 2, amrs: 2 })
    : new E.Sim(SITE.build(set), plan, auto ? { ...crew, tech: { af: true, amr: true, ptl: true }, amrs: 3 } : crew);
  // every kind of event, one every 25 min, starting with a different one each time
  const kinds = Object.keys(E.EVENTS.KINDS); let ev = over.events ? over.events - 1 : 0, nx = over.events ? 2400 : Infinity;
  const was = new Map(), stuck = () => { for (const a of s.agents) { const w = was.get(a); if (a.mode !== 'move' || !w || Math.hypot(a.x - w.x, a.y - w.y) > 6) { was.set(a, { x: a.x, y: a.y, t: s.t }); continue; } bad(s.t - w.t < 240, `${a.name} is stuck at ${s.clock(s.t)}: ${a.job && a.job.steps[a.si].label}`); } };   // people get past each other
  let n = 0; while (!s.ended) { s.step(0.5); if (n % 40 === 0) stuck(); if (s.t >= nx) { nx += 1500; E.EVENTS.trigger(s, kinds[ev++ % kinds.length]); } if (++n % 60 === 0) OPS.tick(s); if (n % 3600 === 0) for (const a of s.agents) bad(isFinite(a.x) && isFinite(a.y) && isFinite(a.stats.travel), `${a.name} left the map at ${s.clock(s.t)}`); bad(n < 2e6, 'the day never ended'); }
  return s;
}
// everything that must hold at the end of any day
function audit(s) {
  const m = E.summary(s), plan = s.plan, out = [];
  const total = plan.d.pickLines + s.addLines; bad(m.lines <= total + 1e-6, `picked ${m.lines} of ${total} lines`);
  bad(m.cases <= plan.cases + s.addCases + 0.5, `picked ${m.cases} of ${plan.cases} cases`);
  const st = {}; for (const u of s.units) st[u.status] = (st[u.status] || 0) + 1;
  bad(Object.keys(st).every(k => ['wait', 'ready', 'picking', 'wrapq', 'loaded', 'late', 'held'].includes(k)), 'unknown pallet status ' + Object.keys(st));
  for (const o of s.ordersS) bad(o.loaded <= o.nUnits && !(o.done && o.loaded < o.nUnits), `order ${o.no} loaded ${o.loaded} of ${o.nUnits}`);
  const onTrucks = s.trucks.filter(T => T.kind === 'out').reduce((n, T) => n + (T.loaded ? T.loaded.length : 0), 0); bad(onTrucks <= s.units.length, 'more pallets on trailers than were built');
  if (!s.auto) {
    const by = new Map(); for (const x of s.G.slots) if (x.sku >= 0) by.set(x.sku, (by.get(x.sku) || 0) + 1);
    s.ss.forEach((q, i) => bad(q.slots.length === (by.get(i) || 0), `${plan.skus[i].id}: ${q.slots.length} reserve pallets on the list, ${by.get(i) || 0} in the racks`));
    s.G.pickLocs.forEach(l => bad(!(l.qty < 0), `pick face ${l.code} went to ${l.qty}`));
    const T = E.timeSplit(s, 'picker'), sum = T.walk + T.hands + T.wait + T.brk + T.idle; bad(Math.abs(sum - 1) < 0.03, `picker time adds up to ${(100 * sum).toFixed(1)}%`);
  }
  bad(!s.agents.some(a => a.gone), 'someone who went home is still on the floor'); for (const r of s.happened) bad(r.text && !/undefined|NaN/.test(r.text + r.title), 'event text: ' + r.text);
  for (const a of OPS.areas(s)) bad(a.done <= a.total + 1e-6 && a.done >= 0, `${a.name}: ${a.done} of ${a.total}`);
  return { ...m, picked: m.lines / total, miles: s.agents.filter(a => a.role === 'picker').reduce((n, a) => n + a.stats.travel, 0) / 5280, st, k: s.k, happened: s.happened.length };
}

const DAYS = {
  'typical day': [{}, r => bad(r.picked > 0.97 && r.onTime > 0.7, `${(100 * r.picked).toFixed(0)}% picked, ${(100 * r.onTime).toFixed(0)}% on time`)],
  'two pickers go home after their break': [{ seed: 1007, rowsS: 79, deepShare: 14, width: 243, depth: 469, pitch: 50, nIn: 7, receivers: 7, pickers: 4, shippers: 6, palTrip: 2, putRule: 'pallet', battery: 'lithium', paceP: 144, trouble: 'some', arrSd: 19, lateP: 34, maxOut: 11 }, r => bad(r.happened > 0, 'nothing happened')],
  'single order': [{ pickMethod: 'single' }], 'wave': [{ pickMethod: 'wave' }], 'zone, 3': [{ pickMethod: 'zone' }, r => bad(r.k.handoffs > 50, `${r.k.handoffs} pallets passed between zones`)], 'zone, 8': [{ pickMethod: 'zone', zones: 8, lpo: 8 }],
  'return route': [{ route: 'return' }], 'largest gap': [{ route: 'gap' }], 'two pallets a trip': [{ palTrip: 2, route: 'best', wrappers: 2 }, r => bad(r.picked > 0.97, 'did not finish picking')],
  'crowded wrap area': [{ palTrip: 2, route: 'best', pickMethod: 'batch', placement: 'smart', receivers: 2, forklifts: 2, shippers: 4, pickers: 13, wrappers: 1 }],
  'second wrapper and shortest path': [{ wrappers: 2, route: 'best' }, r => bad(r.onTime > 0.98, `${(100 * r.onTime).toFixed(0)}% on time`)],
  'random placement': [{ placement: 'random', route: 'best' }], 'by category': [{ placement: 'family', route: 'best' }],
  'sick calls and new hires': [{ absentP: 30, newP: 40 }], 'lithium, long shift': [{ battery: 'lithium', shiftEnd: 1320, forklifts: 2, mult: 1.5 }], 'lead-acid, long shift': [{ shiftEnd: 1320, forklifts: 2, mult: 1.5 }, r => bad(r.k.swaps > 0, 'no battery was swapped')],
  'putaway by pallet': [{ putRule: 'pallet' }], 'double-deep': [{ scenario: 'double' }], 'half and half': [{ scenario: 'rows' }], 'own mix': [{ scenario: 'rows', rowsS: 9, rowsD: 16 }], 'a few racks': [{ scenario: 'rows', rowsS: 4, rowsD: 3 }], 'a drawing': [() => CAD.plan(CAD.find(CAD.read(CAD.sample()))).set], 'a drawing, zones': [() => ({ ...CAD.plan(CAD.find(CAD.read(make({ gap: 8, rows: 'DDSSSSSSSSSSSSSS' }).text))).set, pickMethod: 'zone' })], 'high density': [{ scenario: 'dense' }], 'peak': [{ season: 'peak' }],
  'rough day': [{ trouble: 'rough' }, r => bad(r.happened >= 5, `only ${r.happened} surprises`)], 'rough day, zones': [{ trouble: 'rough', pickMethod: 'zone' }], 'rough day, robots': [{ trouble: 'rough' }, null, true], 'rough day, automated': [{ trouble: 'rough' }, null, 'asrs'],
  'every event': [{ events: 1 }, r => bad(r.happened >= 10, `only ${r.happened} events`)], 'every event, later': [{ events: 6, pickMethod: 'zone', route: 'best' }], 'every event, automated': [{ events: 3 }, null, 'asrs'],
  // enough people for 40% more orders: nobody's trailer may leave empty while a later one is being loaded
  'growth, enough people': [{ mult: 1.4, pickers: 24, forklifts: 5, shippers: 6, wrappers: 4, route: 'best', pickMethod: 'wave', placement: 'smart' }, r => bad(r.onTime > 0.99, `${(100 * r.onTime).toFixed(1)}% on time`)],
  'overtime before the shift': [{ early: 90 }, r => bad(r.onTime > 0.95, `${(100 * r.onTime).toFixed(1)}% on time`)],
  'crew with robots': [{}, null, true], 'fully automated': [{}, null, 'asrs'],
};
// extremes, then random settings inside the allowed ranges (the same ones every time)
const ODD = { 'one of everyone': [{ receivers: 1, forklifts: 1, pickers: 1, shippers: 1, absentP: 40 }], 'smallest building': [{ width: 220, depth: 180, clear: 20, nIn: 1, nOut: 1, stalls: 0 }], 'one line per order': [{ lpo: 1, tripMax: 12 }], 'more zones than pickers': [{ pickMethod: 'zone', zones: 8, pickers: 3 }], 'triple volume': [{ mult: 3 }], 'everyone and everything': [{ mult: 2, pickers: 80, forklifts: 24, receivers: 14, shippers: 16, wrappers: 4, nIn: 14, nOut: 20, width: 800 }], 'no breaks, all late': [{ breaks: false, lateP: 40, arrSd: 45 }] };
{ const R = E.R32(4711); for (let i = 1; i <= 14; i++) { const o = { seed: 1000 + i }; for (const [k, , , lo, hi, , kind, ch] of SD.SETTINGS) { if (R() < 0.45) continue; if (kind === 'choice') o[k] = ch[Math.floor(R() * ch.length)]; else if (kind === 'bool') o[k] = R() < 0.5; else if (kind === 'time') continue; else { const v = lo + (hi - lo) * R(); o[k] = k === 'mult' ? +Math.min(v, 1.6).toFixed(1) : Math.round(v); } } ODD['random ' + i] = [o]; } }

// the search for a better setup, small ones: the job it starts from, what may change, and what must come out
const base = (o = {}, auto = null) => ({ set: { ...SD.DEFAULTS, ...o }, seed: SD.SAMPLE_SEED, sf: SD.dayFactors(DATA.monthly, 'avg', 1.15), rate: 38, auto });
const FIND = {
  'equipment': [base({ wrappers: 1 }), { crew: false, how: false }, 2, r => bad(r.best.job.set.wrappers >= 2, 'a second wrapper pays here')],
  'crew': [base({ route: 'best', wrappers: 3, pickers: 20, receivers: 6, forklifts: 8, shippers: 7 }), { how: false, gear: false }, 1, r => bad(r.held && r.best.r.people < 35 && r.best.r.cost < r.first.r.cost - 800, `an oversized crew stays at ${r.best.r.people} people`)],
  'crew with robots': [base({}, { tech: { af: true, amr: true, ptl: true }, amrs: 2, autoForks: 3 }), { crew: false, how: false }, 1, r => bad(r.best.job.auto.amrs >= 1)],
  'automated': [base({}, { tech: { asrs: true, arms: true, af: true, amr: true }, cranes: 12, cells: 6, afs: 2, amrs: 3, height: 60 }), {}, 1, r => bad(r.best.r.onTime > 0.9, 'the automated floor should ship on time')],
};
// the smallest crew that reaches the service level, everything else left alone
async function crew() {
  const from = base({ pickMethod: 'wave', route: 'best' }), r = await LAB.crewFor({ base: from, target: 0.98, ks: [0, 3], run: async jobs => jobs.map(j => LAB.run(j, DATA)) }), ok = new Set(['pickers', 'receivers', 'forklifts', 'shippers', 'wrappers']);
  bad(r.held && r.best.all.onTime >= 0.98, `the crew it picked ships ${r.best.all.onTime}`); bad(r.best.all.people < r.first.people, 'today\'s crew has people to spare'); for (const [k] of LAB.diff(from, r.best.job)) bad(ok.has(k), `${k} is not crew`);
  return { tested: 'the smallest', onTime: r.best.all.onTime, from: r.first.onTime, cost: r.best.all.cost, was: r.first.cost };
}
async function find(name) {
  if (name === 'crew size') return crew();
  const [b, allow, days, check] = FIND[name], events = []; let n = 0;
  const r = await LAB.search({ base: b, target: 0.99, allow, days, budget: 14, lim: { cranes: 14, cells: 10 }, tell: e => events.push(e.type), run: async (jobs, each) => jobs.map((j, i) => { structuredClone(j); if (n++ > 60) throw new Error('never ends'); const x = LAB.run(j, DATA); if (each) each(i, x); return x; }) });
  const G = x => LAB.goal(x, 0.99); bad(r && r.first && r.best && r.tested >= 1, 'no result'); bad(G(r.best.all) <= G(r.first.all) + 1e-6, 'the setup it picked is worse than the one it started from'); check(r);
  const K = new Set(LAB.knobs(b, allow, {}).map(k => k.key)); for (const [k] of LAB.diff(b, r.best.job)) bad(K.has(k), `${k} changed without permission`);
  return { tested: r.tested, onTime: r.best.all.onTime, from: r.first.all.onTime, cost: r.best.all.cost, was: r.first.all.cost };
}
if (!isMainThread && workerData[0] === 'find') {
  const name = workerData[1], t0 = Date.now(); find(name).then(r => parentPort.postMessage({ ok: true, name, ms: Date.now() - t0, line: `search, ${name}: ${r.tested} setups tried, ${(100 * r.from).toFixed(0)}% on time for $${Math.round(r.was)} becomes ${(100 * r.onTime).toFixed(0)}% for $${Math.round(r.cost)}` }), e => parentPort.postMessage({ ok: false, name: 'search, ' + name, ms: Date.now() - t0, err: e.stack.split('\n').slice(0, 4).join('\n   '), o: {} }));
} else if (!isMainThread) {
  const [set, name] = workerData, [o, check, auto] = (set === 'days' ? DAYS : ODD)[name], t0 = Date.now();
  try { const r = audit(day(o, auto)); if (check) check(r); parentPort.postMessage({ ok: true, name, ms: Date.now() - t0, r: { picked: r.picked, onTime: r.onTime, miles: r.miles } }); }
  catch (e) { parentPort.postMessage({ ok: false, name, ms: Date.now() - t0, err: e.stack.split('\n').slice(0, 4).join('\n   '), o }); }
} else (async () => {
  const want = process.argv.slice(2), on = g => !want.length || want.includes(g); let fail = 0;
  if (on('detail')) {
    const DT = require(SRC + 'detail.js'), px = l => (DT.ratio(l, 2) / 2) ** 2, v = x => Math.max(16.7, x);   // a screen shows at most 60 pictures a second
    // ms(level, seconds) is what one picture takes on a made-up computer; returns every level it went through
    const run = (ms, o = {}) => { const c = DT.create(o.level || 0, o.mode || 'auto', l => { seen.push(l); }), seen = [c.level]; for (let t = 0; t < (o.s || 90) * 1000;) { const m = ms(c.level, t / 1000); t += m; c.tick(m); } return { seen, end: c.level, ms: c.ms }; };
    const is = (what, r, ok) => bad(ok(r), `${what}: ${r.seen.join(' ')} at ${r.ms.toFixed(1)} ms`);
    is('quick computer', run(() => 16.7), r => r.seen.join() === '0'); is('fast screen', run(() => 8.3), r => r.seen.join() === '0'); is('50 a second is fine', run(() => 20), r => r.seen.join() === '0');
    let n = 0; is('a hitch now and then', run(() => ++n % 20 ? 16.7 : 90), r => r.seen.join() === '0');
    is('slow graphics', run(l => v(8 + 32 * px(l))), r => r.end > 0 && r.ms < 24); is('very slow graphics', run(l => v(12 + 100 * px(l))), r => r.end > 1 && r.ms < 45 && r.seen.length < 8);
    is('no graphics card', run(l => v(l > 1 ? 30 : 1200)), r => r.end > 1); is('something else is slow', run(() => 45), r => r.end === 0 && r.seen.length < 5); is('a screen of 30 a second', run(() => 33.3), r => r.end === 0 && r.seen.length < 5);
    is('busy for a while', run((l, t) => t > 10 && t < 16 ? v(6 + 50 * px(l)) : 16.7), r => r.end === 0); is('slow last time, quick now', run(() => 16.7, { level: 3 }), r => r.end === 0);
    is('sharpest', run(() => 400, { mode: 'best' }), r => r.seen.join() === '0'); is('smoother', run(() => 16.7, { mode: 'smooth', level: 0 }), r => r.end >= 2);
    console.log('ok   detail: 13 made-up computers');
  }
  if (on('overtime')) {
    // starting earlier moves the crew, not the customers and the trucks: they keep the times they had, and only the early hours cost the overtime rate
    for (const o of [{}, { shiftEnd: 1320 }, { breaks: false }, { backlog: 0 }]) for (const early of [15, 90, 120]) {
      const a = E.makePlan(77, DATA, { ...D, ...o }), b = E.makePlan(77, DATA, { ...D, ...o, early }), at = (P, t) => Math.round(P.shift.start + t), say = JSON.stringify({ ...o, early }), S = a.shift, T = b.shift;
      bad(S.start - T.start === early * 60 && at(a, S.len) === at(b, T.len) && T.shifts === S.shifts && Math.abs(T.paid - S.paid - early / 60) < 1e-9 && T.over === early * 60, 'the shift itself ' + say);
      const key = P => P.orders.map(x => `${x.lines.map(l => l.sku + ':' + l.cases)}|${P.carriers[x.carrier].name}|${x.release ? at(P, x.release) : 'waiting'}`).sort().join('/'); bad(key(a) === key(b), 'other orders, or at other times ' + say);
      bad(a.carriers.map(c => at(a, c.depart)).join() === b.carriers.map(c => at(b, c.depart)).join() && a.inT.map(t => at(a, t.appt)).join() === b.inT.map(t => at(b, t.appt)).join(), 'the trucks moved ' + say);
      bad(T.wins.length >= S.wins.length && T.wins.every((w, i) => w.start + w.len <= T.len && (!i || w.start >= T.wins[i - 1].start + T.wins[i - 1].len)), 'breaks ' + say);
    }
    const hour = CO.overHour(CO.COST0); bad(Math.abs(hour - 26.02 * 1.5 * 1.0765) < 1e-9 && hour > 26.02 * 1.46 && hour < 1.5 * 26.02 * 1.46, `an overtime hour costs ${hour}`);
    const pay = early => { const s = LAB.build({ ...base({ early }), rate: 26.02 * 1.46 }, DATA); while (!s.ended) s.step(0.5); return E.score(s, { loaded: 26.02 * 1.46, over: hour }); }, n = pay(0), m = pay(60); bad(Math.abs(m.labor - n.labor - m.people * hour) < 1 && m.over === 1 && !n.over, `an hour for ${m.people} people costs ${m.labor - n.labor}`);
    // later pickups move the outbound trucks and nothing else, and no truck leaves after the shift
    let moved = 0; for (const o of [{}, { shiftEnd: 1320 }, { backlog: 0 }, { early: 60 }]) for (const later of [15, 30, 60]) {
      const a = E.makePlan(77, DATA, { ...D, ...o }), b = E.makePlan(77, DATA, { ...D, ...o, later }), key = P => P.orders.map(x => `${x.lines.map(l => l.sku + ':' + l.cases)}|${P.carriers[x.carrier].name}|${x.release}`).join('/'), say = JSON.stringify({ ...o, later });
      bad(key(a) === key(b), 'other orders, or at other times ' + say); bad(JSON.stringify(a.shift) === JSON.stringify(b.shift) && a.inT.map(t => t.appt).join() === b.inT.map(t => t.appt).join(), 'the shift or the suppliers moved ' + say);
      a.carriers.forEach((c, i) => { const d = b.carriers[i].depart, end = a.shift.len - 5 * 60; bad(d === Math.min(end, Math.max(c.depart, c.depart + later * 60)) || c.depart === 75 * 60, `${c.name} leaves ${(d - c.depart) / 60} min later ` + say); if (d > c.depart) moved++; });
    }
    bad(E.makePlan(77, DATA, { ...D, later: 0 }).carriers.every((c, i) => c.depart === E.makePlan(77, DATA, D).carriers[i].depart), 'zero changes nothing');
    const share = later => LAB.mean([0, 1, 3].map(k => LAB.run({ ...base({ later }), ...LAB.day(k, SD.SAMPLE_SEED) }, DATA))).onTime, now = share(0), half = share(30); bad(half > now + 0.05 && moved > 100, `half an hour later: ${now} became ${half}`);
    console.log(`ok   overtime: orders and trucks keep their times in 12 cases, and an hour of it costs $${hour.toFixed(2)}. Later trucks: ${(100 * now).toFixed(1)}% becomes ${(100 * half).toFixed(1)}% with half an hour more`);
  }
  if (on('racks')) {
    const R = E.R32(5), wid = G => G.lines.at(-1).x1 - G.lines[0].x0, own = o => SITE.build({ ...D, scenario: 'rows', ...o });
    for (let i = 0; i < 300; i++) {
      const o = { width: 220 + 10 * Math.floor(R() * 59), rowsS: Math.floor(R() * 60), rowsD: Math.floor(R() * 60) }, G = own(o), s = G.stats, f = SITE.fitRows({ ...D, ...o }), say = JSON.stringify([o, f]);
      bad(G.lines[0].x0 >= 1.9 && G.lines.at(-1).x1 <= G.W - 1.9 && wid(G) <= G.W - 4, 'racks through the wall ' + say); bad(s.rowsS === f.rowsS && s.rowsD === f.rowsD && s.rows >= 2, 'other rows than asked ' + say);
      if (o.rowsS + o.rowsD > 1) bad(f.cut === o.rowsS + o.rowsD - s.rows && f.rowsS <= o.rowsS && f.rowsD <= o.rowsD, 'rows nobody asked for ' + say);
      if (f.cut) bad(!f.moreS, 'rows were cut although one fits ' + say); for (const [k, t] of [['moreS', 'rowsS'], ['moreD', 'rowsD']]) if (f[k]) bad(!own({ ...o, ...{ rowsS: f.rowsS, rowsD: f.rowsD }, [t]: f[t] + f[k] }).stats.cut && own({ ...o, ...{ rowsS: f.rowsS, rowsD: f.rowsD }, [t]: f[t] + f[k] + 1 }).stats.cut, 'the room left is wrong ' + say);
      for (const a of G.aisles) bad(a.x1 - a.x0 > 10.4, 'an aisle too narrow ' + say); const k = SITE.fitRows({ ...D, ...o }, 'D'); bad(k.rowsD === Math.min(Math.max(o.rowsD, 0), k.rowsD) && (k.rowsD === o.rowsD || k.rowsS < 2 || o.rowsS + o.rowsD < 2), 'the kind just set should stay ' + say);
    }
    const h = own({}).stats; bad(h.rowsS === h.rowsD && h.rowsS > 5, 'nothing chosen is half and half'); const all = own({ rowsS: 0, rowsD: 99 }).stats, dd = SITE.build({ ...D, scenario: 'double' }).stats; bad(all.rowsD >= dd.rowsD && !all.rowsS, 'only double-deep rows fill the building');
    const read = rows => SD.parse({ Products: { headers: ['SKU', 'Cases per day', 'Order lines per day', 'Cases per pallet'], rows: [{ SKU: 'a', 'Cases per day': 5, 'Order lines per day': 2, 'Cases per pallet': 40 }] }, Settings: { headers: ['Setting', 'Value'], rows: rows.map(([a, b]) => ({ Setting: a, Value: b })) } }, 'x.xlsx');
    const S1 = read([['Single-deep rack rows (your own mix)', 6], ['Double-deep rack rows (your own mix)', 12]]), S2 = read([['Storage layout', 'Mixed'], ['Double-deep share (mixed layout)', 60]]); bad(S1.data.settings.scenario === 'rows' && S1.data.settings.rowsD === 12 && S2.data.settings.scenario === 'rows' && !JSON.stringify(S2.report).includes('not recognized'), 'the rows in a file: ' + JSON.stringify([S1.data.settings, S2.data.settings]));
    console.log(`ok   racks: 300 mixes; half and half is ${h.rowsS} single-deep and ${h.rowsD} double-deep rows in ${D.width} ft`);
  }
  if (on('case')) {
    const near = (a, b, what, by = 1) => bad(Math.abs(a - b) <= by, `${what}: ${a} instead of ${b}`), A = { ...CASE.A0, wageG: 0, disc: 0, years: 4, limit: 3 };
    const day = (onTime, people, labor) => ({ onTime, people, labor, orders: 100, dayCases: 1000 }), opt = (key, r, o = {}) => ({ key, name: key, r, keep: 0, buy: { total: 0, rows: [] }, area: 0, months: 0, newWay: false, moves: 0, held: r.onTime >= 0.99, ...o });
    // by hand: 20 of 100 orders late, 200 cases of $25, 3% for the half that charges, is $75 a day and $18,750 a year
    const today = opt('today', day(0.8, 10, 2000)), more = opt('more', day(1, 12, 2400)), way = opt('way', day(1, 9, 1800), { newWay: true, moves: 50 }), gear = opt('robots', day(1, 5, 1000), { buy: { total: 400000, rows: [] }, months: 6, keep: 10000 });
    let W = CASE.work([today, more, way, gear], A, 40), m = k => W.L.find(o => o.key === k).m;
    near(m('today').late, 18750, 'late charges a year'); near(m('today').total, 518750, 'doing nothing'); near(m('more').once.hire, 2 * 5475, 'hiring two people'); near(m('more').gain, 18750 - 100000, 'more people cost more than they save');
    near(m('way').spent, 9 * 8 * 40 + 50 * 40, 'training and moves'); near(m('way').gain, 18750 + 50000, 'a better way of working'); near(m('way').pay, m('way').spent / 68750, 'its payback', 0.01); near(m('way').line.at(-1), 4 * 68750 - m('way').spent, 'its four years');
    near(m('robots').gain, 18750 + 250000 - 10000, 'robots'); near(m('robots').pay, 0.5 + 400000 / 258750, 'robots pay back after they run', 0.01); near(m('robots').npv, 3.5 * 258750 - 400000, 'their worth without interest'); bad(m('more').pay === null, 'more people never pay back here');
    // the step from the better way to robots costs $395K more and gives $190K a year more: about 2.4 years, counted from when they run
    bad(W.best.key === 'robots', 'robots come back within three years, so they win'); bad(CASE.work([today, more, way, gear], { ...A, limit: 1.5 }, 40).best.key === 'way', 'a company that wants its money back in a year and a half stops at the better way');
    bad(CASE.work([today, more, gear], { ...A, limit: 0.5 }, 40).best.key === 'more', 'when only people are quick enough, people it is'); bad(CASE.work([opt('today', day(1, 10, 2000)), more], A, 40).best.key === 'today', 'nothing to fix, nothing to buy');
    // what would turn the answer. By hand, for robots against the better way when money has to be back in a year and a half: a year of robots against a year and a half of the better way
    const at = (l, a = way, b = gear) => CASE.turn(today, a, b, { ...A, limit: l }, 40), t = at(1.5); near(t.price, 170505 / 410000, 'the price at which robots win', 0.001); near(t.pay, 419375 / 179880, 'the pay at which robots win', 0.001); bad(t.shifts === 3, `robots win with 3 shifts, not ${t.shifts}`);
    near(at(3).price, 470505 / 425000, 'how much dearer robots may get', 0.001); bad(at(3).pay === 1 && at(3).shifts === 1, 'nothing has to change when they win already'); bad(at(0.5).price === null, 'too late even for free'); bad(at(3, today, gear).price > at(3).price, 'against doing nothing they may cost more');
    // in two steps: the better way earns while the robots are being installed
    const two = CASE.work([today, way, { ...gear, key: 'both', first: { r: way.r, keep: 0, months: 1 } }], A, 40).L[2].m; near(two.line[6], -400000 + 5 / 12 * 68750, 'five months of the better way first'); near(two.line[18] - two.line[6], 258750, 'and then a year of robots');
    // the workbook: every formula names cells that are there, and holds the number the tool shows
    {
      const L = CASE.work([today, more, { ...way, name: 'more' }, { ...gear, key: 'both', first: { r: way.r, keep: 0, months: 0 }, buy: { total: 400000, rows: [{ label: 'Robots', qty: 4, total: 380000 }, { label: 'Trucks', qty: 0, total: 20000 }] } }], A, 40), S = BOOK.sheets({ A, L: L.L, B: L.best, rate: 40 }, { over: 45, about: ['<b>"&'] }), by = Object.fromEntries(S.map(s => [s.name, s])); let n = 0;
      const names = L.L.map((o, i) => by.Options.rows[i][0]); bad(new Set(names).size === names.length, 'two options with one name would share their equipment');
      for (const s of S) { bad(s.widths.length === s.headers.length, s.name + ' has a width for each column'); for (const r of s.rows) for (const c of r) if (c && c.f) { n++; bad(!/undefined|NaN/.test(c.f) && (c.v === 'never' || isFinite(c.v)), `${s.name}: ${c.f} = ${c.v}`); for (const [, , name, c1, r1, c2 = c1, r2 = r1] of c.f.matchAll(/(?:('?)([A-Z][A-Za-z ]+)\1!)?\$?([A-Z])\$?(\d+)(?::\$?([A-Z])\$?(\d+))?/g)) for (const [col, row] of [[c1, r1], [c2, r2]]) { const t = by[name || s.name]; bad(t && col.charCodeAt(0) - 65 < t.headers.length && +row >= 2 && +row <= t.rows.length + 1, `${s.name}: ${c.f} points outside ${name || s.name}`); } } }
      L.L.forEach((o, i) => { const d = by.Decision.rows[i]; near(d[3].v, o.m.spent, 'to start in the workbook', 0.01); if (i) { near(d[6].v, o.m.gain, 'gain in the workbook', 0.01); bad(d[7].v === (o.m.pay ?? 'never'), 'payback in the workbook'); } });
      const back = await XLSX.read((await XLSX.save(S)).buffer); bad(back.Decision.rows.length === 4 && back['Read me'].rows[0]['The business case, with its formulas'] === '<b>"&' && back['Month by month'].rows.length === 241 && back.Decision.rows[3]['To start'] === 400000, 'the workbook reads back'); bad(n > 700, `${n} formulas`);
    }
    const none = CASE.work([today, opt('a', day(0.9, 12, 2400)), opt('b', day(0.95, 14, 2800))], A, 40); bad(none.best.key === 'b', 'when nothing reaches the goal, the one that comes closest');
    const T = CASE.test([today, more, way, gear], A, 40, 'robots'); bad(T.length === CASE.WHAT_IFS.length && T.every(t => t.best && (t.pay === null || t.pay >= 0)), 'every what-if has an answer'); bad(T[3].pay > m('robots').pay + 0.4 && T[2].pay > m('robots').pay, 'later and dearer both take longer');
    // only what is missing is bought; a dearer kind counts for the difference, and what is no longer needed is not money back
    const B = CASE.buy({ rows: [{ label: 'Trucks', qty: 4, unit: 100 }, { label: 'Racks', qty: 50, unit: 10 }] }, { rows: [{ label: 'Trucks', qty: 6, unit: 100 }, { label: 'Racks', qty: 40, unit: 12 }, { label: 'Robots', qty: 2, unit: 500 }], extra: [['Integration', 80], ['Contingency', 0]] });
    near(B.total, 200 + 80 + 1000 + 80, 'the shopping list', 0.01); bad(B.rows.map(r => r.label).join() === 'Trucks,Racks,Robots,Integration', 'what is on it');
    bad(CASE.catches([-10, -5, 0, 5], null) === 2 / 12 && CASE.catches([-10, 5, -5, 1], null) > 2 / 12 && CASE.catches([-10, -9], null) === null && CASE.catches([0, 0], null) === null && CASE.catches([0, 1], null) === 0, 'when money is back for good');
    // numbers the browser kept: only numbers, and only within their limits
    const N = CASE.read({ value: '9', share: 900, fine: -1, hire: NaN, days: Infinity, years: 5, __proto__: { limit: 9 }, extra: 1 }, { ...CASE.A0, value: 30 }); bad(N.value === 30 && N.share === 100 && N.fine === 0 && N.hire === CASE.A0.hire && N.days === 250 && N.years === 5 && !('extra' in N), 'saved numbers: ' + JSON.stringify(N));
    for (const [k, l, , d, lo, hi, st, src] of CASE.META) bad(l && d >= lo && d <= hi && st > 0 && (src === null || /^https:\/\//.test(CASE.SOURCES[src][1])), k + ' has a start value, limits and a source or none');
    // extremes add up to numbers too
    for (const [k, , , , lo, hi] of CASE.META) for (const v of [lo, hi]) for (const o of CASE.work([today, more, way, gear], { ...A, [k]: v }, 40).L) bad([o.m.spent, o.m.gain, o.m.npv, o.m.total, ...o.m.line].every(isFinite) && (o.m.pay === null || o.m.pay >= 0), `${k} at ${v}`);
    // sizing the crew never ends on something worse than the setup it started from
    const run = async (jobs, each) => jobs.map((j, i) => { const r = LAB.run(j, DATA); if (each) each(i, r); return r; }), from = base({ clear: 32 }, { tech: { asrs: true, arms: true, af: true, amr: true }, cranes: 14, cells: 6, afs: 2, amrs: 3, height: 32 }), ks = [0, 3], seen = await run(LAB.onDays(from, ks)), S = await LAB.crewFor({ base: from, target: 0.99, ks, seen, run, lim: { cranes: 14, cells: 8 } }), was = LAB.mean(seen);
    bad(LAB.goal(S.best.all, 0.99) <= LAB.goal(was, 0.99) + 1 && (S.held || was.onTime < 0.99), `cranes: ${was.onTime.toFixed(3)} on time became ${S.best.all.onTime.toFixed(3)}`); bad(S.best.all.dayCases > 1000, 'a day says how many cases were ordered');
    // a crew that leaves pallets at the dock for tomorrow has not done the day's work, however cheap it looks
    const thin = base({ pickMethod: 'wave', route: 'best', placement: 'smart', pickers: 14, forklifts: 2, receivers: 2 }), day3 = await run(LAB.onDays(thin, [3])), F = await LAB.search({ base: thin, target: 0.99, ks: [0, 3], allow: { how: false }, budget: 20, finalists: 2, run, lim: {} });
    bad(day3[0].leftIn > 0.05 && day3[0].d2s < 4 && LAB.misses(day3[0]) === 1, `two reach-truck drivers leave ${(100 * day3[0].leftIn).toFixed(0)}% of the pallets at the dock`); bad(F.held && F.best.all.leftIn <= 0.05 && F.best.all.cost < day3[0].cost, `the crew it finds leaves ${(100 * F.best.all.leftIn).toFixed(0)}% and costs ${F.best.all.cost.toFixed(0)}`);
    console.log(`ok   case: worked out by hand, ${CASE.META.length * 2} extremes, and crane storage sized from ${(100 * was.onTime).toFixed(1)}% to ${(100 * S.best.all.onTime).toFixed(1)}% on time`);
  }
  if (on('cad')) {
    const R = E.R32(8), any = L => L[Math.floor(R() * L.length)], N = 160, seen = {}; let n = 0;
    for (let i = 0; i < N; i++) {
      const even = 2 * (3 + Math.floor(R() * 9)), dd = R() < 0.3 ? 0 : 2 * Math.floor(R() * (even / 2 + 1)), aisle = 9 + Math.round(R() * 6) / 2, rows = 'D'.repeat(dd) + 'S'.repeat(even - dd), left = 6 + Math.floor(R() * 20), used = left + dd * 7.33 + (even - dd) * 3.67 + (even / 2) * aisle + (even / 2 - 1) * 0.5;
      const W = Math.max(230, Math.ceil(used + 4 + R() * 90)), bays = 9 + Math.floor(R() * 25), front = 66 + Math.floor(R() * 40), H = Math.ceil(front + bays * 8.5 + 10 + R() * 30), ni = 1 + Math.floor(R() * 5), no = 1 + Math.floor(R() * 6), ins = Array.from({ length: ni }, (_, j) => 14 + 13 * j), outs = Array.from({ length: no }, (_, j) => W - 12 - 13 * (no - 1 - j));
      const o = { W, H, bays, front, rows, aisle, left, ins, outs, unit: any(['in', 'ft', 'mm', 'cm', 'm']), named: R() < 0.8, side: any(['bottom', 'top', 'left', 'right']), style: any(['row', 'bays', 'lines', 'blocks']), walls: any(['outline', 'lines']), at: [Math.round(R() * 900 - 300), Math.round(R() * 900 - 300)], gap: bays > 14 && R() < 0.4 ? 6 : 0, label: R() < 0.5 ? "30' CLEAR HEIGHT" : '', short: R() < 0.4 ? { [Math.floor(R() * even)]: 4 + Math.floor(R() * 4) } : {} };
      const { text, is } = make(o), f = CAD.find(CAD.read(text)), p = CAD.plan(f), say = JSON.stringify({ ...o, notes: p.notes.map(q => q.code) }); seen[o.style + o.side] = 1;
      bad(f.unit === o.unit && f.side === o.side && Math.abs(f.W - W) < 1 && Math.abs(f.H - H) < 1, `another building: ${f.unit} ${f.side} ${f.W.toFixed(1)} by ${f.H.toFixed(1)}. ${say}`); bad(!f.turned && f.rows.length === is.rows.length, `${f.rows.length} rows instead of ${is.rows.length}. ${say}`);
      f.rows.forEach((r, j) => bad(Math.abs(r.x - is.rows[j].x) < 0.6 && r.deep === is.rows[j].deep && r.segs.length === is.rows[j].runs.length && r.segs.every(([a, b], n) => Math.abs((b - a) / 8.5 - is.rows[j].runs[n][1] + is.rows[j].runs[n][0]) < 0.2) && r.face === (j % 2 ? -1 : 1), `row ${j + 1} reads ${JSON.stringify(r)} for ${JSON.stringify(is.rows[j])}. ${say}`));
      for (const [k, L] of [['in', ins], ['out', outs]]) { const q = f.doors.filter(d => d.kind === k).map(d => d.u); bad(q.length === L.length && q.every((u, j) => Math.abs(u - L[j]) < 1), `${k} doors at ${q}. ${say}`); } bad(f.tall === (o.label ? 30 : null), 'clear height ' + say);
      // and the simulator builds that warehouse
      bad(p.set.scenario === 'plan' && p.set.plan.rows.length === is.rows.length, 'the racks are not kept ' + say); const G = SITE.build({ ...D, nLanes: 6, ...p.set }), pos = is.rows.reduce((a, r) => a + r.deep * r.runs.reduce((b, [x, y]) => b + y - x, 0), 0) * 2 * G.levels; n++;
      bad(G.stats.positions === pos && (p.notes.some(q => q.code === 'wider') ? G.W > W : G.W === W) && Math.abs(G.H - H) < 9 && G.stats.rows === is.rows.length, `built ${G.W} by ${G.H} with ${G.stats.positions} positions instead of ${W} by ${H} with ${pos}. ${say}`); for (const a of G.aisles) bad(Math.abs(a.x1 - a.x0 - aisle) < 0.6, `an aisle of ${(a.x1 - a.x0).toFixed(1)} ft instead of ${aisle}. ${say}`);
      G.DOORS.forEach((q, j) => { const r = G.DOORS[j + 1]; bad(q.x > 2 && q.x < G.W - 2 && (!r || r.x - q.x > 9.9), `door ${q.id} at ${q.x}. ${say}`); });
    }
    const see = (o, how) => { const f = CAD.find(CAD.read(make(o).text), how); return { f, p: CAD.plan(f), codes: CAD.plan(f).notes.map(q => q.code) }; }, has = (r, c) => bad(r.codes.includes(c), `no word about "${c}": ${r.codes}`);
    let r = see({ aisle: 6 }); has(r, 'narrow'); bad(r.p.set.scenario === 'rows' && r.p.set.rowsS >= 14, 'narrow aisles'); r = see({ ins: [300, 320, 340], outs: [40, 60, 80, 100] }); has(r, 'mirror'); bad(r.p.flip && r.p.set.nIn === 3 && r.p.set.plan.rows.length === 16 && Math.abs(r.p.set.plan.rows[0].x - (400 - make({}).is.end)) < 0.6, 'the mirrored building');
    r = see({ front: 40 }); has(r, 'deeper'); bad(SITE.build({ ...D, ...r.p.set }).H > 300, 'room for the dock'); r = see({ ins: [], outs: [] }); has(r, 'nodoors'); r = see({ rows: '' }); has(r, 'noracks'); bad(!r.p.set.scenario && r.p.set.width === 400, 'walls only'); r = see({ kinds: false }); has(r, 'kinds'); bad(r.p.set.nIn === 3 && r.p.set.nOut === 5, 'doors without a kind');
    r = see({ walls: '' }); has(r, 'nowalls'); r = see({ layers: { wall: 'A1', rack: 'A2', in: 'A3', out: 'A4' } }, { roles: { A1: 'wall', A2: 'rack', A3: 'door', A4: 'door' } }); bad(r.f.rows.length === 16 && r.f.doors.length === 8, 'layers named by hand'); r = see({}, { side: 'top' }); bad(r.f.side === 'top' && r.f.rows.length === 16, 'dock wall by hand'); r = see({ unit: 'ft' }, { unit: 'm' }); bad(Math.abs(r.f.W - 400 / 0.3048) < 1, 'unit by hand');
    // racks along the dock wall: the same drawing, but the doors are on a side wall
    { const a = make({ W: 300, H: 300, front: 60, bays: 22, rows: 'SSSSSSSSSSSS', ins: [], outs: [], extra: ({ rect }) => { for (const v of [40, 60, 80]) rect('DOCK RECEIVING', -1, v - 4.5, 0.3, v + 4.5); for (const v of [160, 180, 200]) rect('DOCK SHIPPING', -1, v - 4.5, 0.3, v + 4.5); } }), f = CAD.find(CAD.read(a.text)), p = CAD.plan(f); bad(f.side === 'left' && f.turned && p.set.scenario === 'rows' && p.notes.some(q => q.code === 'along'), 'racks along the dock'); }
    // the sample drawing is what its own words say
    { const f = CAD.find(CAD.read(CAD.sample())), p = CAD.plan(f), G = SITE.build({ ...D, ...p.set }); bad(!p.notes.length && f.W === 420 && f.H === 312 && f.tall === 32 && p.set.nIn === 4 && p.set.nOut === 7 && G.stats.rowsD === 8 && G.stats.rowsS === 32, 'the sample drawing: ' + JSON.stringify([p.notes, G.stats])); }
    const not = (code, d) => { try { CAD.find(CAD.read(d)); } catch (e) { bad(e.code === code && e.message && e.fix, `${code}: ${e.code} ${e.message}`); return; } bad(false, `${code} was read as a drawing`); }, raw = s => new TextEncoder().encode(s), good = make({}).text;
    not('dwg', raw('AC1032\0\0\0\0\0 more')); not('binary', raw('AutoCAD Binary DXF\r\n\x1a\0')); not('pdf', raw('%PDF-1.7 ...')); for (const s of ['', 'hello', 'SKU,Cases\nA,1', '{"a":1}', 'PK\u0003\u0004zip']) not('notdxf', raw(s)); not('empty', raw('0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n')); not('damaged', raw(good.replace('LWPOLYLINE\n8\n', 'LWPOLYLINE\nxx\n')));
    // cut off or scrambled files end in an answer or an error with a way out, never in a crash
    for (let i = 0; i < 200; i++) { const L = good.split('\n'); if (i % 2) L.length = Math.floor(R() * L.length); else for (let j = 0; j < 6; j++) L[Math.floor(R() * L.length)] = any(['', '-1', '1e308', 'NaN', '0', 'INSERT', '70', '<b>']); try { const p = CAD.plan(CAD.find(CAD.read(L.join('\n')))); SITE.build({ ...D, ...p.set }); } catch (e) { bad(e instanceof CAD.CadError && e.fix, `scrambled drawing ${i}: ${e.stack}`); } }
    console.log(`ok   cad: ${n} drawings in 5 units and 4 directions give the building they show; 200 damaged ones are handled`);
  }
  if (on('routes')) {
    const G = SITE.build(D), R = E.R32(99), H = { x: G.EMPTY_STACK.x, y: G.RACK_Y1 + 20 }, f = G.RACK_Y1 + 5, r = Math.max(3, G.RACK_Y0 - 5), sum = {};
    const leg = (p, q) => p.a && p.a === q.a ? Math.abs(p.y - q.y) : Math.abs(p.x - q.x) + Math.min(Math.max(0, f - p.y) + Math.max(0, f - q.y), p.a && q.a ? p.y - r + q.y - r : Infinity);
    for (let i = 0; i < 400; i++) {
      const n = 1 + Math.floor(R() * 24), stops = Array.from({ length: n }, (_, id) => { const l = G.pickLocs[Math.floor(R() * G.pickLocs.length)]; return { id, aisle: l.aisle, pt: { x: l.x, y: l.y } }; }), len = {};
      for (const pol of ['sshape', 'return', 'gap', 'best']) {
        const seq = E.routeStops(stops, pol, G, H, H), ids = seq.filter(s => !s.turn).map(s => s.id); bad(ids.length === n && new Set(ids).size === n, `${pol} lost a stop of ${n}`);
        let p = H, d = 0; for (const s of [...seq.map(s => ({ x: s.pt.x, y: s.pt.y, a: s.aisle })), H]) { d += leg(p, s); p = s; } len[pol] = d; sum[pol] = (sum[pol] || 0) + d;
      }
      bad(len.best <= Math.min(len.sshape, len.return, len.gap) * 1.02 + 1, `trip ${i}: the shortest path is ${Math.round(len.best)} ft, another policy ${Math.round(Math.min(len.sshape, len.return, len.gap))} ft`);
    }
    console.log(`ok   routes: 400 trips, 4 policies; S-shape ${(100 * sum.sshape / sum.best - 100).toFixed(0)}% longer than the shortest path, return ${(100 * sum.return / sum.best - 100).toFixed(0)}%, largest gap ${(100 * sum.gap / sum.best - 100).toFixed(0)}%`);
  }
  if (on('days')) { const a = audit(day({})), b = audit(day({})); bad(a.lines === b.lines && a.late === b.late && a.miles === b.miles, 'the same day twice gave two results'); console.log('ok   the same day twice gives the same result'); }
  if (on('slot')) {
    const site = o => SITE.build({ ...D, ...o }), feet = {}, at = p => new E.Sim(site(), E.makePlan(5, p.data || DATA, { ...D, ...p.set, sf: 1 }), {});
    for (const [what, o, route] of [['selective', {}, 'sshape'], ['shortest path', {}, 'best'], ['small building', { dockDoors: 6 }, 'sshape']]) {
      const G = site(o), P = E.makePlan(5, DATA, { ...D, ...o, route, placement: 'smart', sf: 1 }), want = P.skus.filter(x => x.l > 0 && x.v > 0), was = SLOT.today(G, want), fit = SLOT.smartFaces(G, want, P.learn, route), one = (m, n) => { bad(new Set(m.map(x => x[0])).size === m.length && new Set(m.map(x => x[1])).size === m.length, `${what}: a product or a face is used twice ${n}`); };
      one(was.map(([i, l]) => [i, l.i]), 'today'); one(fit.faces, 'after'); bad(fit.faces.length === was.length && fit.faces.every(([, f]) => f >= 0 && f < G.pickLocs.length), `${what}: a product lost its face`); bad(fit.after < 0.9 * fit.before, `${what}: trips only went from ${Math.round(fit.before)} to ${Math.round(fit.after)} ft`); feet[what] = 1 - fit.after / fit.before;
    }
    // pick locations in the data are used as they are when they exist in the building, and in their order when they do not
    const G = site(), L = G.pickLocs, mine = SD.sampleData(); mine.skus = mine.skus.slice(0, 200).map((s, i) => ({ ...s, loc: L[(i * 7) % L.length].code })); let m = SLOT.today(G, mine.skus.map((s, i) => ({ ...s, i }))); bad(m.length === 200 && m.every(([i, l]) => l.code === mine.skus[i].loc), 'the pick locations in the data were not used');
    m = SLOT.today(G, mine.skus.map((s, i) => ({ i, loc: `Z${String(i).padStart(3, '0')}` }))); const seq = m.sort((a, b) => a[0] - b[0]).map(([, l]) => l.code); bad(seq.every((c, i) => !i || SLOT.byCode(seq[i - 1], c) < 0), 'unknown codes should keep their order');
    for (const placement of ['today', 'velocity', 'family', 'smart', 'random']) { const s = at({ set: { placement } }), used = s.ss.flatMap(q => q.locs.map(l => l.i)); bad(used.length > 500 && new Set(used).size === used.length, `${placement}: a pick face holds two products`); }
    // and on the floor, on a day the slotting has not seen: a good deal less walking, and moving nearly everything is not the way there
    const [now, then] = ['today', 'smart'].map(placement => LAB.run({ ...base({ placement }), k: 0, slots: placement === 'smart' }, DATA)), n = then.slots.moves.length; bad(then.miles < 0.8 * now.miles && n > 100 && n < 700, `slotting: ${now.miles.toFixed(0)} to ${then.miles.toFixed(0)} miles with ${n} moves`); feet['walking on a new day'] = 1 - then.miles / now.miles;
    console.log(`ok   slot: trips ${Object.entries(feet).map(([k, v]) => `${Math.round(100 * v)}% shorter (${k})`).join(', ')}`);
  }
  if (on('profile')) {
    const p = PROFILE.products(DATA.skus), near = (a, b, what) => bad(Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)), `${what}: ${a}, not ${b}`), add = (a, f) => a.reduce((x, y) => x + f(y), 0), stock = add(DATA.skus, s => s.stock);
    near(add(p.classes, c => c.lines), 1, 'picks by class'); near(add(p.classes, c => c.n), DATA.skus.length, 'products by class'); near(add(p.buckets, b => b.stock), stock, 'pallets by age'); bad(p.classes[0].lines >= 0.8 && p.classes[0].n < p.n / 2, 'A products make 80% of the picks'); bad(p.curve.every((q, i) => !i || q[1] >= p.curve[i - 1][1]), 'the curve only goes up');
    const T = PROFILE.types(DATA.skus); near(add(T, t => t.stock), stock, 'pallets by type'); near(add(T, t => t.lines), 1, 'picks by type');
    const odd = PROFILE.products([{ id: 'dead', d: 0, l: 0, cpp: 40, stock: 12 }, { id: 'slow', d: 1, l: 1, cpp: 40, stock: 10, val: 10 }, { id: 'fast', d: 400, l: 40, cpp: 40, stock: 50 }]); bad(odd.slow.n === 2 && odd.slow.list[0].s.id === 'dead' && odd.slow.list[0].extra === 12 && odd.classes.some(c => c.k === 'none' && c.n === 1), 'slow stock: ' + JSON.stringify(odd.slow)); near(odd.slow.worth(25), 12 * 40 * 25 + 7 * 40 * 10, 'the goods standing still'); PROFILE.products([]); PROFILE.types([]);
    // four weeks without a trend stay without one; the same weeks with one product taking off and one fading find both
    const days = LAB.history(DATA, D, 20, 7).days, calm = PROFILE.trend(days, DATA.skus.length); bad(calm.up.length + calm.down.length <= 1, `${calm.up.length + calm.down.length} trends found in days without any`); bad(PROFILE.trend(days.slice(0, 5), DATA.skus.length) === null, 'five days are too few');
    const moved = days.map((d, i) => ({ ...d, orders: d.orders.map((o, j) => ({ ...o, lines: [...o.lines.filter(l => (l.sku ?? l[0]) !== 0 || i < 10), ...(i >= 10 && j < 20 ? [[700, 3]] : [])] })) })), t = PROFILE.trend(moved, DATA.skus.length); bad(t.up[0] && t.up[0].i === 700 && t.down[0] && t.down[0].i === 0, 'the trends that were put in were not found');
    const o = PROFILE.orders([{ lines: [{ sku: 0, cases: 100 }] }, { lines: [{ sku: 0, cases: 1 }, { sku: 1, cases: 1 }] }], DATA.skus); bad(o.single === 0.5 && o.lines === 3 && Math.abs(o.cpl - 34) < 1e-9 && Math.abs(o.full - 1 / 3) < 1e-9, 'order shape: ' + JSON.stringify(o));
    console.log(`ok   profile: top 10% of the products make ${(100 * p.top10).toFixed(0)}% of the picks, stock lasts ${p.cover.toFixed(0)} days, ${p.slow.pallets} slow pallets`);
  }
  // the sample day works at the pace published figures describe, and a day that does not is told so
  if (on('real')) {
    const at = o => REAL.rows(LAB.run({ ...base(o), k: 0 }, DATA).rates), get = (R, k) => R.find(x => x.k === k), now = at({}), jam = at({ nIn: 1, receivers: 1 }), hand = E.rates(day({ wrappers: 1, trouble: 'rough' })), auto = REAL.rows(E.rates(day({}, 'asrs')));
    bad(now.length === 6 && now.every(x => x.st !== 'out'), 'the sample day is off the published figures: ' + now.map(x => `${x.k} ${x.text}`).join(', ')); bad(REAL.FIGS.every(f => f.src.length && f.src.every(([l, u]) => l && /^https:\/\//.test(u))), 'every figure needs a source');
    bad(get(jam, 'held').st === 'out' && /not\.$/.test(REAL.verdict(jam)), 'one receiver on one door should keep trucks waiting'); bad(Object.values(hand).every(v => v == null || isFinite(v)), 'rates on a rough day'); bad(!get(auto, 'cases') && !get(auto, 'wraps'), 'nobody picks on a fully automated floor');
    console.log(`ok   real: ${now.map(x => `${x.k} ${x.text}`).join(', ')}. ${REAL.verdict(now)}`);
  }
  if (on('fit')) {
    // files that do not describe the warehouse, from a stock room to a large distribution center: each gets a building, doors and a crew that ship on time
    const R = E.R32(5), made = (nS, nL) => { const rows = ['Order,Item,Qty,Ship Date,Carrier']; for (let d = 2; d < 5; d++) for (let i = 0, o = 0, left = 0; i < nL; i++) { if (left-- <= 0) { o++; left = Math.floor(-Math.log(R() + 1e-9) * 4); } rows.push(`${d}-${o},SKU${Math.floor(nS * R() ** 2.5)},${1 + Math.floor(R() * R() * 12)},2026-11-0${d},C${o % 6}`); } return SD.parseCsvText(rows.join('\n'), 'made.csv', { data: DATA }).data; }, said = [];
    for (const [what, data] of [['stock room', made(40, 60)], ['the sample', DATA], ['mid size', made(900, 1800)], ['large', made(2500, 4200)]]) {
      const real = data.orders ? { orderDay: data.orders.days[0].date } : {}, job = { ...base(real), k: 0, sf: data.orders ? 1 : SD.dayFactors(data.monthly, 'avg', 1.15), target: 0.99 }; let n = 0;
      const x = await FIT.fit({ base: job, data, target: 0.99, run: async jobs => jobs.map(j => { n++; return LAB.run(j, data); }) }), G = SITE.build({ ...D, ...x.set }), people = x.set.pickers + x.set.forklifts + x.set.receivers + x.set.shippers;
      bad(x.held && x.room, `${what}: no warehouse found, ${(100 * x.r.onTime).toFixed(0)}% on time`); bad(n <= 6, `${what}: ${n} days to size it`); bad(G.stats.faces >= x.need.products && G.stats.positions * 0.9 > x.need.stock, `${what}: the stock does not fit`); for (const [k, v] of Object.entries(x.set)) { const S = SD.SETTINGS.find(s => s[0] === k); if (S[3] != null) bad(v >= S[3] && v <= S[4], `${what}: ${k} is ${v}`); }
      said.push(`${what} ${x.set.width} × ${x.set.depth} ft and ${people} people`);
    }
    const huge = { ...DATA, skus: DATA.skus.map(s => ({ ...s, stock: s.stock * 40 })) }; bad(!FIT.building(FIT.need(E.makePlan(5, huge, { ...D, sf: 1 }), huge), D).held, 'stock for several buildings was put in one');
    console.log(`ok   fit: ${said.join(', ')}`);
  }
  if (on('match')) {
    // a made-up site whose crew does not work at the standard pace: only its measured rates are told, and its paces and its orders on time must come out
    const M = require(SRC + 'match.js'), job = base({}), run = async J => J.map(j => LAB.run(j, DATA)), rest = set => [1, 2].map(k => ({ ...job, set, ...LAB.day(k, job.seed) })), said = [], mean = R => R.reduce((a, r) => a + r.onTime * r.orders, 0) / R.reduce((a, r) => a + r.orders, 0);
    const std = (await run([job]))[0]; for (const real of [{ paceP: 86, paceF: 112, paceD: 90 }, { paceP: 118, paceF: 80, paceD: 100 }]) {
      const set = { ...job.set, ...real }, days = await run([{ ...job, set }, ...rest(set)]), want = { cases: days[0].rates.cases, moves: days[0].rates.moves, dock: days[0].rates.dock }; let n = 0;
      const F = await M.fit({ base: job, want, run, rest, tell: () => n++ }), site = mean(days); bad(F.rows.every(x => x.ok), 'match: a rate was not met: ' + JSON.stringify(F.rows.map(x => [x.k, x.want, x.got])));
      for (const k in real) bad(Math.abs(F.paces[k] - real[k]) <= 6, `match: ${k} is ${real[k]}, it found ${F.paces[k]}`); bad(M.check(F.onTime, site).st === 'close', `match: ${(100 * F.onTime).toFixed(0)}% on time, the site ships ${(100 * site).toFixed(0)}%`); bad(n <= 7 && F.days === 3, `match: ${n} days to find it`); said.push(`${Object.values(F.paces).join('/')} for ${Object.values(real).join('/')}`);
    }
    const one = await M.fit({ base: job, want: { moves: std.rates.moves }, run }); bad(one.paces.paceF === 100 && one.paces.paceP === 100 && one.r.onTime === std.onTime, 'match: a site at the standard pace was changed');
    const far = await M.fit({ base: job, want: { cases: 500 }, run }); bad(!far.rows[0].ok && far.rows[0].edge === 'high' && far.paces.paceP === M.MAX, 'match: a rate nobody reaches was not called out'); bad(M.check(0.8, null) === null && M.check(0.8, 0.95).st === 'far' && M.check(0.8, 0.72).st === 'fair', 'match: the check on orders on time');
    console.log(`ok   match: paces found again from the measured rates, ${said.join(' and ')}`);
  }
  if (on('parcel')) {
    // an online shop's export: hundreds of orders of an item or two for three carriers. They share pallets and trailers, and the building and crew made for them ship on time under every way of picking
    const R = E.R32(3), rows = ['Order - Number,Date - Shipped Date,Item - SKU,Item - Qty,Carrier - Carrier Selected']; for (let d = 9; d < 14; d++) for (let o = 0; o < 600 + 40 * d; o++) { const c = ['UPS', 'FedEx', 'USPS'][Math.floor(R() * 3)]; for (let l = 1 + Math.floor(R() * R() * 4); l > 0; l--) rows.push(`${d}-${o},11/${d}/2026,B${Math.floor(700 * R() ** 3)},${1 + Math.floor(R() * R() * 3)},${c}`); }
    const read = SD.parseCsvText(rows.join('\n'), 'shipstation.csv', { data: DATA }), data = read.data, job = { ...base({ ...(data.set || {}), orderDay: '2026-11-13' }), sf: 1 }, P = E.makePlan(5, data, job.set); bad(JSON.stringify(read.report).includes('look like parcels'), 'parcel: nobody said that packing is left out');
    bad(P.small && P.outT.length === 3 && P.outT.every(T => T.pallets > 2 && T.pallets < 20), `parcel: ${P.outT.length} trailers of ${P.outT.map(T => T.pallets).join(', ')} pallets for ${P.orders.length} orders`); bad(!E.makePlan(5, DATA, { ...D }).small, 'the sample is not a parcel site');
    const x = await FIT.fit({ base: job, data, target: 0.99, run: async jobs => jobs.map(j => LAB.run(j, data)) }), people = x.set.pickers + x.set.forklifts + x.set.receivers + x.set.shippers; bad(x.held && people < 20 && x.set.nOut <= 3, `parcel: ${people} people and ${x.set.nOut} outbound doors, ${(100 * x.r.onTime).toFixed(0)}% on time`);
    for (const more of [{ pickMethod: 'wave' }, { pickMethod: 'zone' }, { scenario: 'amr' }, { scenario: 'gtp' }]) {
      const s = LAB.build({ ...job, set: { ...job.set, ...x.set, pickers: x.set.pickers + 3, ...more } }, data); while (!s.ended) s.step(0.5); const what = 'parcel ' + Object.values(more)[0], out = s.trucks.concat(s.plan.outT).length;
      bad(E.summary(s).onTime > 0.97, `${what}: ${(100 * E.summary(s).onTime).toFixed(1)}% on time`); bad(s.k.loaded >= 3 && s.k.loaded < 60, `${what}: ${s.k.loaded} pallets loaded`); bad(s.units.every(u => ['loaded', 'held', 'late', 'wrapq', 'picking', 'ready', 'wait'].includes(u.status)), `${what}: a parcel got lost`);
    }
    console.log(`ok   parcel: ${P.orders.length} orders on ${P.outT.reduce((a, T) => a + T.pallets, 0)} pallets, ${people} people and ${x.set.nOut} outbound door${x.set.nOut > 1 ? 's' : ''}`);
  }
  if (on('pallets')) {
    // a bottler's deliveries out of SAP: a few dozen customers a day, each with up to 35 full pallets. No trailer gets more than it holds, only an order larger than a trailer is split, and nothing runs out that must have been in stock
    const R = E.R32(11), rows = ['Delivery,Material,Order Quantity,Sales Unit,Plnd Gds Mvmt Date,Forwarding Agent'], cars = ['Schneider', 'JB Hunt', 'Werner', 'Knight', 'Swift', 'Customer pickup']; for (let d = 9; d < 14; d++) for (let o = 0; o < 32; o++) { const c = cars[Math.floor(R() * 6)]; for (let l = 2 + Math.floor(R() * 5); l > 0; l--) rows.push(`80${d}${100 + o},4000${100 + Math.floor(140 * R() * R())},${1 + Math.floor(R() * 7)},PAL,2026-11-${String(d).padStart(2, '0')},${c}`); }
    const read = SD.parseCsvText(rows.join('\n'), 'sap.csv', { data: DATA }), data = read.data; bad(data.carriers.length === 6, 'pallets: the forwarding agents were not read as carriers'); let trailers = 0;
    for (const day of data.orders.days) for (const maxOut of [26, 22]) {
      const P = E.makePlan(5, data, { ...D, ...(data.set || {}), orderDay: day.date, maxOut }), got = P.carriers.map(c => P.units.filter(u => u.carrier === c.id).length), parts = P.orders.map(o => new Set(o.units.map(u => P.units[u].carrier)).size); trailers += P.outT.length;
      bad(P.full && P.outT.every((T, i) => T.pallets === got[i] && got[i] <= maxOut), `pallets: ${Math.max(...got)} on a trailer that holds ${maxOut}`); bad(P.orders.every((o, i) => parts[i] === 1 || o.units.length > maxOut), 'pallets: an order that fits on one trailer was split'); bad(P.outT.filter(T => !T.pallets).length <= 6 - new Set(P.orders.map(o => P.carriers[o.carrier].extraOf ?? o.carrier)).size, 'pallets: an empty trailer was sent');
    }
    const job = { ...base({ ...(data.set || {}), orderDay: '2026-11-13' }), sf: 1 }, x = await FIT.fit({ base: job, data, target: 0.99, run: async jobs => jobs.map(j => LAB.run(j, data)) }), S = x.set; bad(x.held, `pallets: no crew found, ${(100 * x.r.onTime).toFixed(0)}% on time`);
    const s = LAB.build({ ...job, set: { ...job.set, ...S, forklifts: S.forklifts + 6 } }, data); while (!s.ended) s.step(0.5); bad(E.summary(s).onTime > 0.98, `pallets: six more reach trucks ship only ${(100 * E.summary(s).onTime).toFixed(0)}%`); bad(s.k.short === 0, `pallets: ${s.k.short} pallets had run out`);
    console.log(`ok   pallets: ${s.units.length} full pallets on ${s.plan.outT.length} trailers with ${S.forklifts} reach trucks`);
  }
  if (on('small')) {
    // a stock room with one person in every role that already ships everything: no what-if may answer with more people or a dearer day
    const R = E.R32(8), rows = ['Order,Item,Qty,Ship Date,Carrier']; for (let d = 2; d < 7; d++) for (let i = 0; i < 60; i++) rows.push(`${d}-${i >> 2},SKU${Math.floor(50 * R() ** 2)},${1 + Math.floor(R() * 8)},2026-11-0${d},C${(i >> 2) % 4}`);
    const data = SD.parseCsvText(rows.join('\n'), 'small.csv', { data: DATA }).data, job = { ...base({ orderDay: '2026-11-04', width: 250, depth: 180, nIn: 2, nOut: 2, pickers: 2, forklifts: 1, receivers: 1, shippers: 1 }), sf: 1 };
    const x = await LAB.road({ base: job, target: 0.99, ks: [0, 1], volume: () => 1, autos: {}, run: async (jobs, each) => jobs.map((j, i) => { const r = LAB.run(j, data); if (each) each(i, r); return r; }) }), t = x.today.r, a = x.all.best.all;
    bad(t.onTime >= 0.99 && x.all.held && a.people <= t.people && a.cost <= t.cost + 1, `small: ${t.people} people for $${Math.round(t.cost)} became ${a.people} for $${Math.round(a.cost)}`); bad(x.slot.r.miles <= t.miles, 'small: the slotting it picked walks further'); bad(x.all.best.job.set.pickers >= 2, 'small: one picker left alone, so one sick call stops the shop');
    console.log(`ok   small: ${t.people} people for $${Math.round(t.cost)} a day, ${a.people} for $${Math.round(a.cost)} after the what-ifs`);
  }
  if (on('data')) {
    const X = require(SRC + 'xlsx.js'), plan = E.makePlan(SD.SAMPLE_SEED, DATA, { ...D }), rows = SD.orderRows(DATA, plan), say = (what, r) => bad(r.report.ok, `${what}: ${r.report.errors.map(e => e.text).join(' ')}`);
    const same = (data, date) => { const P = E.makePlan(5, data, { ...D, orderDay: date }), day = data.orders.days.find(x => x.date === date); bad(P.orders.length === day.orders.length && P.d.lines === day.lines, 'the replayed day has other orders'); bad(day.orders.every(o => P.orders.some(q => q.no === o.id)), 'order numbers changed'); return P; };
    // the template goes out and comes back unchanged
    const book = await X.save(SD.sheets(DATA, D, rows)), back = SD.parse(await X.read(book.buffer.slice(book.byteOffset, book.byteOffset + book.byteLength)), 'mine.xlsx'); say('template', back);
    bad(back.data.skus.length === DATA.skus.length && back.data.orders.days[0].orders.length === plan.orders.length && back.data.orders.days[0].lines === rows.length, 'the template changed on the way');
    const P = same(back.data, back.data.orders.days[0].date), at = new Map(plan.orders.map(o => [String(o.no), o])); bad(P.orders.every(o => Math.abs(o.release - at.get(String(o.no)).release) <= 60 && P.carriers[o.carrier].name.split(' · ')[0] === plan.carriers[at.get(String(o.no)).carrier].name.split(' · ')[0]), 'release times or departures changed');
    // an export with its own names, blank and odd rows, returns, and a product nobody listed
    const messy = SD.parseCsvText(['Sales Order,Item Number,Qty Ordered,UoM,Ship Date,Ship Via', 'A1,X1,10,CS,11/16/2026,North', 'A1,X2,24,EA,11/16/2026,North', 'A2,X1,2,PLT,2026-11-17,South', ',X1,4,CS,2026-11-17,South', 'A3,X1,-4,CS,2026-11-17,South', 'A4,X2,6,EA,2026-11-17,South', 'A5,X1,1,CS,2026-11-17,South', 'A6,X1,3,CS,2026-11-17,South', 'A7,X1,3,CS,2026-11-17,North'].join('\n'), 'export.csv', { data: DATA }); say('messy export', messy);
    const M = messy.data.orders; bad(M.days.length === 2 && M.days[0].cases === 12 && M.days[1].orders.length === 5 && messy.data.carriers.length === 2 && messy.data.skus.length === 2, 'the messy export was read wrong: ' + JSON.stringify(M.days.map(x => [x.cases, x.orders.length]))); same(messy.data, '2026-11-17');
    // what a case is worth, when the file says so; the rest of the products stay as they are
    const worth = SD.parseCsvText('SKU,Cases per day,Order lines per day,Cases per pallet,Price per case\nA,10,3,40,"$1,024.50"\nB,30,3,40,12\nC,5,2,40,free\nD,5,2,40,\n', 'v.csv', { data: DATA }); say('case values', worth); bad(worth.data.skus.map(s => s.val).join() === '1024.5,12,,' && JSON.stringify(worth.report).includes('not a value in dollars'), 'case values: ' + JSON.stringify(worth.data.skus.map(s => s.val)));
    // products without demand get it from the orders; another company's orders are left out; a file of nonsense is refused
    const book2 = SD.sheets(DATA, D, rows), sheetOf = n => { const s = book2.find(x => x.name === n); return { headers: s.headers, rows: s.rows.map(r => Object.fromEntries(s.headers.map((h, i) => [h, r[i]]))) }; }, Pr = sheetOf('Products'), Or = sheetOf('Orders');
    const blank = SD.parse({ Products: { ...Pr, rows: Pr.rows.map(r => ({ ...r, 'Cases per day': '', 'Order lines per day': '' })) }, Orders: Or }, 'blank.xlsx'); say('products without demand', blank); bad(Math.abs(blank.data.skus.reduce((a, x) => a + x.l, 0) - rows.length) < 1, 'demand was not worked out from the orders');
    const other = SD.parse({ Products: Pr, Orders: { ...Or, rows: Or.rows.map(r => ({ ...r, SKU: 'zz' + r.SKU })) } }, 'other.xlsx'); say('orders of someone else', other); bad(!other.data.orders && other.data.skus.length === DATA.skus.length, 'orders that match no product were used');
    bad(!SD.parse({ Orders: { headers: ['Order number', 'SKU', 'Quantity'], rows: [{ 'Order number': 'a', SKU: 'b', Quantity: 'many' }] } }, 'x.xlsx').report.ok, 'a file without numbers was accepted');
    // four weeks of sample orders, run through the same code the background workers use
    const h = { ...SD.sampleData() }; h.orders = LAB.history(h, D, 20, 7); bad(h.orders.days.length === 20 && new Set(h.orders.days.map(x => x.date)).size === 20, 'twenty different days'); const P0 = same(h, h.orders.days[19].date), J = LAB.build({ ...base({ orderDay: h.orders.days[19].date }), k: 1 }, h); bad(J.plan.date === h.orders.days[0].date && P0.date !== J.plan.date, 'the next real day follows');
    // files other people wrote: text that a spreadsheet would run as a formula leaves as text, numbers stay numbers, and names that clash with JavaScript's own words are only names
    bad(SD.cell('=HYPERLINK("x")') === '"\'=HYPERLINK(""x"")"' && SD.cell('@a') === "'@a" && SD.cell('-a') === "'-a" && SD.cell('-12') === '-12' && SD.cell(-1.5) === '-1.5' && SD.cell('a,b') === '"a,b"' && SD.cell(null) === '', 'a cell of a CSV file');
    const odd = SD.parseCsvText('SKU,Description,Cases per day,Order lines per day,Cases per pallet,constructor\n' + ['constructor', '__proto__', 'toString', 'K1'].map(k => `${k},${k},9,3,40,1`).join('\n'), 'odd.csv', { data: DATA }); bad(odd.report.ok && odd.data.skus.map(k => k.id).join() === 'constructor,__proto__,toString,K1' && !JSON.stringify(odd.report).includes('twice'), 'odd names are read');
    // exports of orders with the columns other systems use: all of them hold the same day
    { const { EXPORTS, text, cases } = require('./exports.js'), U = require('../tools/shared/validate.js');
      for (const k of Object.keys(EXPORTS)) { const r = SD.parseCsvText(text(k), k + '.csv', { data: DATA }); say(k, r); const D = r.data && r.data.orders.days, want = EXPORTS[k][2] === 'each' ? cases / 12 : cases; bad(D && D.length === 1 && D[0].date === '2026-11-03' && D[0].orders.length === 30 && D[0].lines === 120 && Math.abs(D[0].cases - want) < 1 && r.data.carriers.length === 1, `${k}: read as ${JSON.stringify(D && D.map(x => [x.date, x.orders.length, x.lines, x.cases]))}`); if (EXPORTS[k][1](0).includes('Widget')) bad(r.data.skus.every(s => s.desc === 'Widget'), `${k}: the names of the items were left behind`); }
      { const f = (h, row) => SD.parseCsvText(h + '\n' + Array.from({ length: 24 }, (_, i) => row(i)).join('\n'), 'n.csv', { data: DATA }).data.skus, a = f('Order,Item Name,Qty,Ship date', i => `${i >> 1},Mug ${i % 6},2,2026-11-03`), b = f('Order,Item,Item Name,Family,Qty,Ship date', i => `${i >> 1},K${i % 6},Mug ${i % 6},${i % 2 ? 'Dry' : 'Cold'},2,2026-11-03`);
        bad(a.length === 6 && a.every(s => /^Mug \d$/.test(s.id) && !s.desc) && b.every(s => s.desc === 'Mug ' + s.id.slice(1)) && new Set(b.map(s => s.cat)).size === 2, 'names and product types on the order lines: ' + JSON.stringify([a[0], b[0]])); }
      // days and months the wrong way round, orders that have not shipped, a list with a total under it
      const list = (sep, f) => ['Order', 'Item', 'Qty', 'Ship date'].join(sep) + '\n' + [2, 3, 4, 5, 6].flatMap(d => [1, 2, 3].map(i => [`${d}${i}`, `S${i}`, 4, f(d)].join(sep))).join('\n'), days = t => SD.parseCsvText(t, 'd.csv', { data: DATA }).data.orders.days.map(x => x.date.slice(5)).join();
      for (const [w, t] of [['day first', list(';', d => `0${d}/11/2026`)], ['month first', list(',', d => `11/0${d}/2026`)], ['not shipped yet', list(',', d => `2026-11-0${d}`) + '\n99,S1,5,\n,,60,']]) bad(days(t) === '11-02,11-03,11-04,11-05,11-06', `${w}: ${days(t)}`);
      bad(['20261103', '20261103120000', 'Tue, Nov 3, 2026', '03-NOV-26', '3 November 2026', '2026-11-03T09:12:11+00:00', '11/3/2026 9:12 AM', 20261103, 46329].every(v => U.date(v) === '2026-11-03') && U.date('03/11/2026', true) === '2026-11-03' && U.date('16/11/2026') === '2026-11-16' && U.date('99999999') === null, 'a date was read wrong');
      bad(U.num('5-') === -5 && U.num('1.250,50') === 1250.5 && U.num('1,250') === 1250 && U.num('12,000', true) === 12 && Number.isNaN(U.num('12-34')) && Number.isNaN(U.num('approx. 3')), 'a number was read wrong'); const raw = (s, enc) => { const b = Buffer.from(s, enc); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }; bad(U.text(raw('Quantité', 'latin1')) === 'Quantité' && U.text(raw('Quantité', 'utf8')) === 'Quantité' && U.text(raw('\ufeffQté', 'utf16le')) === 'Qté', 'letters were lost');
      // names that say nothing are refused until someone points at the columns; what they said is what counts
      const odd = 'Bon,Thing,Count,Left on\n' + Array.from({ length: 40 }, (_, i) => `${i >> 2},K${i % 8},${1 + i % 3},2026-11-0${2 + (i >> 3)}`).join('\n'), T = SD.tableOf(U.csv(odd)), pick = { sheet: 'CSV', kind: 'orders', cols: { no: 'Bon', sku: 'Thing', qty: 'Count', date: 'Left on' }, unit: 'pallet' };
      bad(!SD.parseCsvText(odd, 'odd.csv', { data: DATA }).report.ok && SD.nearest(T) === 'orders', 'a file nobody can read was accepted'); const told = SD.parseCsvText(odd, 'odd.csv', { data: DATA, pick }); say('columns pointed at', told); bad(told.data.orders.days.length === 5 && told.data.orders.days[0].cases === 60 * 15, 'the columns pointed at were not used');
      // the item list as a file of its own, after the orders: its case and pallet sizes count, the demand stays that of the orders
      const items = 'Item Number,Item Description,Cases per pallet,Qty On Hand,Case price\n' + Array.from({ length: 12 }, (_, i) => `K${i},Item ${i},40,9,20`).join('\n'), alone = SD.parseCsvText(items, 'items.csv', { data: DATA }); bad(!alone.report.ok && SD.nearest(SD.tableOf(U.csv(items))) === 'products', 'a list without demand was accepted on its own');
      const both = SD.parseCsvText(items, 'items.csv', { data: told.data, raw: told.raw }); say('item list after the orders', both); const K = both.data.skus.find(s => s.id === 'K1'); bad(both.data.skus.length === 12 && K.cpp === 40 && K.val === 20 && K.d > 0 && both.data.orders.days[0].cases === 40 * 15 && both.data.name === told.data.name, 'the item list was not put onto the orders'); same(both.data, '2026-11-02');
      // workbooks as systems write them: one sheet with any name, or two that only their columns tell apart
      const sheet = t => { const c = U.csv(t); return { headers: c.headers, rows: c.rows, grid: c.grid }; }, one = SD.parse({ Export_0412: sheet(text('NetSuite')) }, 'one.xlsx', { data: DATA }); say('one sheet', one); bad(one.data.orders.days[0].orders.length === 30, 'one sheet with another name');
      // no word on trucks: departures from the orders, and enough trucks in for the pallets that go out
      const In = told.data.inbound, pal = told.data.skus.reduce((a, s) => a + s.d / s.cpp, 0); bad(one.data.own.routes === true && told.data.own.routes === false && In.length === Math.ceil(pal / 22) && In.every(x => /^Supplier \d+$/.test(x.vendor)) && In[0].time === 420 && SD.trucksIn(DATA.skus).length === 11 && SD.trucksIn(DATA.skus)[0].time === 375, 'the trucks in were not worked out from the volume: ' + JSON.stringify(In.map(x => x.time)));
      const two = SD.parse({ Data: sheet(odd.replace('Bon,Thing,Count', 'Order no,Item,Qty')), Sheet1: sheet(items) }, 'two.xlsx', { data: DATA }); say('two sheets', two); bad(two.data.orders.days.length === 5 /* "Left on" is no name for a date, its values are */ && two.data.skus.length === 12 && two.data.skus[0].cpp === 40, 'two sheets with other names'); }
    console.log(`ok   data: template of ${Math.round(book.length / 1024)} KB, messy export, blanks, leftovers and four weeks of history`);
  }
  const jobs = [...(on('days') ? Object.keys(DAYS).map(n => ['days', n]) : []), ...(on('odd') ? Object.keys(ODD).map(n => ['odd', n]) : []), ...(on('find') ? ['crew size', ...Object.keys(FIND)].map(n => ['find', n]) : [])]; let i = 0;
  await Promise.all(Array.from({ length: Math.max(1, os.cpus().length) }, async () => {
    while (i < jobs.length) {
      const j = jobs[i++]; const m = await new Promise((res, rej) => { const w = new Worker(__filename, { workerData: j }); w.once('message', res); w.once('error', rej); });
      if (!m.ok) fail++; console.log(m.ok && m.line ? `ok   ${m.line} (${(m.ms / 1000).toFixed(1)} s)` : m.ok ? `ok   ${m.name}: ${(100 * m.r.picked).toFixed(0)}% picked, ${m.r.onTime == null ? 'no trailer left yet' : (100 * m.r.onTime).toFixed(0) + '% on time'}${m.r.miles ? `, ${m.r.miles.toFixed(0)} miles walked` : ''} (${(m.ms / 1000).toFixed(1)} s)` : `FAIL ${m.name}: ${m.err}\n   ${JSON.stringify(m.o)}`);
    }
  }));
  if (jobs.length) console.log(`${jobs.length - fail} of ${jobs.length} days passed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FAIL', e.stack); process.exit(1); });
