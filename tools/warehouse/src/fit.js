/* A warehouse for a file that does not describe one. The data says how much stock there is, how many products need a pick face and how many
   trucks stand at the doors at once: that sizes the building. Then a few whole days are simulated to find a crew that is busy but not stretched. */
const WHS_FIT = (() => {
  const node = typeof module !== 'undefined';
  const SITE = typeof WHS_SITE !== 'undefined' ? WHS_SITE : node && require('./site.js'), E = typeof WHS_ENGINE !== 'undefined' ? WHS_ENGINE : node && require('./engine.js');
  const SD = typeof WHS_SIMDATA !== 'undefined' ? WHS_SIMDATA : node && require('./simdata.js'), LAB = typeof WHS_LAB !== 'undefined' ? WHS_LAB : node && require('./lab.js');
  const clamp = E.clamp, range = k => SD.SETTINGS.find(s => s[0] === k).slice(3, 5), keep = (k, v) => clamp(v, ...range(k));
  const FULL = 0.85;                                                  // racks work badly above 85% full: every putaway becomes a search
  const BUSY = 0.8;                                                   // people planned at 80%, so a late truck or a sick call does not stop the day
  const A_DAY = { pickers: 150, forklifts: 95, receivers: 95, shippers: 60 };   // lines, pallets in, pallets in and pallets out per person in a day: only a first guess, the simulated days correct it
  const RACKS = [['single', 32], ['single', 40], ['double', 40], ['dense', 40]];   // the simplest racking that holds the stock on a sensible floor

  const most = spans => { let n = 0, mx = 0; for (const [, d] of spans.flatMap(([a, b]) => [[a, 1], [b, -1]]).sort((x, y) => x[0] - y[0] || x[1] - y[1])) mx = Math.max(mx, n += d); return mx; };
  // what the data asks for, from one planned day
  function need(plan, data) {
    const Z = SD.season(data.monthly, 'avg'), peak = Z && Z.peakInv ? Z.peakInv : null, stock = data.skus.reduce((a, s) => a + (s.stock || 0), 0) * (peak ? peak.iInv : 1);
    return { stock: Math.round(stock), peak: peak ? peak.label : null, products: data.skus.filter(s => s.l > 0).length, lines: plan.d.pickLines, palletsIn: plan.d.palletsIn, palletsOut: plan.outT.reduce((a, t) => a + t.pallets, 0), trip: plan.small ? clamp(Math.round(24 * plan.orders.length / Math.max(1, plan.d.pickLines)), 4, 36) : null,
      doorsIn: most(plan.inT.map(t => [t.appt, t.appt + 900 + t.pallets.length * 130])), doorsOut: most(plan.outT.filter(t => t.pallets).map(t => [t.appt, t.depart])) };
  }
  // the smallest building with a pick face for every product and room for the highest stock; w: what need() found
  function building(w, set) {
    const doors = { nIn: keep('nIn', w.doorsIn), nOut: keep('nOut', w.doorsOut) }, [w0, w1] = range('width'), [d0, d1] = range('depth'), S = [];
    for (let x = w0; x <= w1; x += 20) for (let y = d0; y <= d1; y += 20) if (x >= y && x <= 2.2 * y) S.push([x, y]); S.sort((a, b) => a[0] * a[1] - b[0] * b[1] || a[0] - b[0]);
    let last = null;
    for (const [scenario, clear] of RACKS) {
      const at = i => { const [width, depth] = S[i], s = { ...set, ...doors, scenario, clear, width, depth }, G = SITE.build(s); return { set: { scenario, clear, width: keep('width', Math.max(width, 10 * Math.ceil(G.W / 10))), depth, ...doors }, stats: G.stats }; };
      const fits = x => x.stats.faces >= w.products && x.stats.reserve * FULL >= w.stock - Math.min(w.products, x.stats.faces);
      let lo = 0, hi = S.length - 1, best = at(hi); if (!fits(best)) { last = best; continue; }
      while (lo < hi) { const m = (lo + hi) >> 1, x = at(m); if (fits(x)) { hi = m; best = x; } else lo = m + 1; }
      for (let i = lo - 1; i >= Math.max(0, lo - 12); i--) { const x = at(i); if (fits(x)) best = x; }   // a smaller floor can hold as much when its shape suits the racks better
      return { ...best, held: true };
    }
    return { ...last, held: false };
  }
  /* o: { base: job, data, target, run(jobs) -> Promise<results>, tell(event), stop() }. Resolves to { set, need, stats, r, held, room }. */
  async function fit(o) {
    const { data, target } = o, day0 = s => E.makePlan(o.base.seed >>> 0, data, { ...s, mult: o.base.vol || 1, sf: o.base.sf }), w0 = need(day0(o.base.set), data), trip = w0.trip && w0.trip > o.base.set.tripMax ? { tripMax: w0.trip } : {}, base = { ...o.base, set: { ...o.base.set, ...trip } }, w = trip.tripMax ? need(day0(base.set), data) : w0, hours = (base.set.shiftEnd - base.set.shiftStart) / 510, B = building(w, { ...base.set, nLanes: Math.min(6, data.carriers.length) });
    const guess = (k, n) => Math.max(w.lines < 400 ? 1 : 2, keep(k, Math.ceil(n / A_DAY[k] / hours)));
    let set = { ...base.set, ...B.set, mult: 1, wrappers: keep('wrappers', Math.ceil(w.palletsOut / 175 / hours)), pickers: guess('pickers', w.lines), forklifts: guess('forklifts', w.palletsIn), receivers: guess('receivers', w.palletsIn), shippers: guess('shippers', w.palletsOut) };
    const tell = e => o.tell && o.tell(e); tell({ type: 'building', need: w, set, stats: B.stats, held: B.held });
    const K = LAB.knobs({ set }, { how: false, trip: false }).map(k => ({ ...k, min: k.role === 'wrapper' || w.lines < 400 ? 1 : 2 })), fine = r => r.onTime >= target - 1e-9 && !LAB.misses(r), seen = new Set(), floor = {}; let best = null, r = null;
    for (let i = 0; i < (B.held ? 6 : 3) && !(o.stop && o.stop()); i++) {   // more than one building can hold: a few days are enough to say so
      const key = JSON.stringify(set); if (seen.has(key)) break; seen.add(key);
      r = (await o.run([{ ...base, auto: null, set }]))[0]; if (!r) break; tell({ type: 'day', n: i + 1, set, r });
      if (!best || (fine(r) ? !fine(best.r) || r.people < best.r.people : !fine(best.r) && r.onTime > best.r.onTime)) best = { set, r };
      const size = x => K.reduce((a, k) => a + x[k.key], 0), U = k => k.role === 'wrapper' ? r.wrapU : r.util[k.role] || 0, next = { ...set }, short = !fine(r);
      // everyone to the planned share of the day; when that falls short, one more where the work got stuck, and never fewer there again
      const full = k => U(k) / (k.role === 'wrapper' ? 0.65 : BUSY); for (const k of K) next[k.key] = clamp(Math.ceil(set[k.key] * full(k) - 0.15), Math.max(k.min, floor[k.key] || 0), k.max);
      if (short) {
        const at = r.onTime < target - 1e-9 ? null : r.lateOut ? ['shipper', 'wrapper'] : ['receiver', 'forklift'], hot = K.filter(k => (!at || at.includes(k.role)) && set[k.key] < k.max).sort((a, b) => full(b) - full(a))[0];
        // nobody is much over the planned share of the day, and orders still miss their truck: many trucks leave at the same time, so everyone with a hand in it gets one more
        if (!at && K.every(k => full(k) < 1.1)) for (const k of K) { if (full(k) > 0.5) next[k.key] = floor[k.key] = clamp(set[k.key] + Math.max(1, Math.round(0.08 * set[k.key])), k.min, k.max); }
        else if (hot) next[hot.key] = floor[hot.key] = clamp(Math.max(next[hot.key], set[hot.key] + Math.max(1, Math.round(0.08 * set[hot.key]))), hot.min, hot.max);
      }
      next.nOut = keep('nOut', r.doorsOut >= set.nOut && r.lateOut > 0 ? set.nOut + 1 : Math.min(set.nOut, r.doorsOut + 1)); next.nIn = keep('nIn', r.yarded > 1 && r.wait > 30 ? set.nIn + 1 : Math.min(set.nIn, r.doorsIn + 1));
      if (!short && Math.abs(size(next) - size(set)) <= Math.max(1, 0.03 * size(set))) break;   // near enough: another day would change one person
      set = next;
    }
    return best ? { set: { ...B.set, ...trip, ...Object.fromEntries(['nIn', 'nOut', ...K.map(k => k.key)].map(k => [k, best.set[k]])) }, need: w, stats: B.stats, r: best.r, held: fine(best.r), room: B.held } : null;
  }
  return { need, building, fit, FULL };
})();
if (typeof module !== 'undefined') module.exports = WHS_FIT;
