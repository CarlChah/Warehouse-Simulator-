/* Shift control: what a warehouse control room watches while the shift runs. Pure functions over a running
   simulation (no page code), so the page and the tests share them.
   - tick(s): keeps a history point every 5 simulated minutes
   - areas(s): total, done, waiting and projected finish for each area of work
   - departures(s): each trailer's orders against its cut-off, with the projected ready time and the orders at risk */
const WHS_OPS = (() => {
  const STEP = 300, LOOK = 45 * 60, TAIL = 25 * 60;   // history step, window for the current pace, time from the last pick to loaded
  const putCount = s => (s.rcv || []).reduce((n, p) => n + (p.tPut != null ? 1 : 0), 0);
  const loadedUnits = s => s.units.reduce((n, u) => n + (u.status === 'loaded' ? 1 : 0), 0);
  const inTotal = s => s.trucks.reduce((n, T) => n + (T.kind === 'in' ? T.total : 0), 0);
  const point = s => ({ t: s.t, received: s.k.received, put: putCount(s), lines: s.k.lines, cases: s.k.cases, wrapped: s.k.wrapped, loaded: loadedUnits(s), late: s.k.late });

  function tick(s) {
    const h = s.hist || (s.hist = [{ ...point(s), t: 0, received: 0, put: 0, lines: 0, cases: 0, wrapped: 0, loaded: 0, late: 0 }]);
    if (s.t - h[h.length - 1].t >= STEP || (s.ended && h[h.length - 1].t < s.t)) h.push(point(s));
  }
  // seconds of work between two times: a break stops the crew, a lunch in two waves halves it. Machines do not stop.
  function lost(s, t0, t1) {
    if (s.auto) return 0; let n = 0; const ov = (a, b) => Math.max(0, Math.min(t1, b) - Math.max(t0, a));
    for (const w of s.breakWins || []) n += w.wave ? (ov(w.start, w.start + w.len) + ov(w.start + w.wave, w.start + w.wave + w.len)) / 2 : ov(w.start, w.start + w.len);
    return n;
  }
  const worked = (s, t0, t1) => Math.max(1, t1 - t0 - lost(s, t0, t1));
  const after = (s, secs) => { let t = s.t + secs; for (let i = 0; i < 4; i++) t = s.t + secs + lost(s, s.t, t); return t; };   // the clock time once that much work is done
  // units of a history field per hour worked: a third the last 45 minutes, two thirds the shift so far, so a burst does
  // not swing the forecast. Null in the first 45 minutes, when there is not enough to go on.
  function pace(s, key, now) {
    const h = s.hist; if (!h || s.t < LOOK) return null;
    let i = h.length - 1; while (i > 0 && s.t - h[i].t < LOOK) i--;
    const near = Math.max(0, now - h[i][key]) / worked(s, h[i].t, s.t), all = now / worked(s, 0, s.t);
    return (near + 2 * all) / 3 * 3600;
  }
  // work that waits for trucks says little about how fast the crew is: the best 45 minutes so far, less a third, tell what it does when there is enough to do
  function best(s, key) { const h = s.hist || [], n = Math.round(LOOK / STEP); let m = 0; for (let i = n; i < h.length; i++) m = Math.max(m, (h[i][key] - h[i - n][key]) / worked(s, h[i - n].t, h[i].t)); return m * 3600; }
  const status = (eta, due) => eta == null ? 'wait' : eta > due ? 'late' : eta > due - 20 * 60 ? 'risk' : 'ok';

  function areas(s) {
    const p = point(s), lastOut = Math.max(0, ...s.trucks.filter(T => T.kind === 'out').map(T => T.depart)), pallets = inTotal(s), out = [];
    const lastIn = Math.max(0, ...s.trucks.filter(T => T.kind === 'in').map(T => T.tl.gate != null ? 0 : Math.max(T.arrive, s.t) + 40 * 60));   // work that has not arrived yet cannot be done yet
    const add = (key, name, unit, done, total, field, due, floor, waiting) => {
      const left = Math.max(0, total - done), p0 = pace(s, field, done), rate = p0 && (key === 'put' || key === 'receive') ? Math.max(p0, 0.7 * best(s, field)) : p0;
      const eta = left === 0 ? s.t : s.ended || (s.t < 4500 && key === 'put') ? null : rate > 0 ? Math.max(after(s, left / rate * 3600), floor || 0) : null;
      out.push({ key, name, unit, done, total, left, rate, eta, due, waiting, status: left === 0 ? 'done' : s.ended ? 'late' : status(eta, due) });
    };
    add('receive', 'Receive', 'pallets', Math.min(p.received, pallets), pallets, 'received', s.LEN, lastIn);
    add('put', 'Put away', 'pallets', Math.min(p.put, pallets), pallets, 'put', s.LEN, lastIn, Math.max(0, p.received - p.put));
    const lines = s.plan.d.pickLines + (s.addLines || 0), gone = s.units.filter(u => u.status === 'late').reduce((n, u) => n + u.lines.length, 0);   // lines whose trailer left without them are not today's work any more
    const lastRel = s.relIdx < s.units.length ? s.units[s.units.length - 1].release + 20 * 60 : 0;
    add('pick', 'Pick', 'lines', Math.min(p.lines, lines), Math.max(p.lines, lines - gone), 'lines', Math.max(0, lastOut - TAIL), lastRel, s.units.filter(u => u.status === 'ready').length);
    const n = s.units.length, missed = s.units.filter(u => u.status === 'late' || u.status === 'held').length;
    add('load', 'Wrap and load', 'order pallets', p.loaded, Math.max(p.loaded, n - missed), 'loaded', lastOut, lastRel, s.units.filter(u => u.status === 'wrapq').length);
    // loading follows the trailers, not a steady pace: it finishes with the last trailer still open
    const L = out[out.length - 1], open = departures(s).filter(d => !d.left);
    if (L.left && !s.ended && open.length) { L.eta = open.some(d => d.eta == null) ? null : Math.max(...open.map(d => d.eta)); L.status = L.eta == null ? 'wait' : open.some(d => d.status === 'late') ? 'late' : open.some(d => d.status === 'risk') ? 'risk' : 'ok'; }
    return out;
  }

  // Trailers are served in cut-off order, so each one waits for the lines of the trailers before it.
  function departures(s) {
    const T = s.trucks.filter(x => x.kind === 'out').sort((a, b) => a.depart - b.depart), by = new Map();
    for (const u of s.units) { let g = by.get(u.carrier); if (!g) by.set(u.carrier, g = { n: 0, loaded: 0, picked: 0, lines: 0 }); g.n++; const q = u.lines.length;
      if (u.status === 'loaded') { g.loaded++; g.picked++; } else if (u.status === 'wrapq' || u.status === 'held') g.picked++; else if (u.status === 'picking') g.lines += q / 2; else g.lines += q; }
    const rate = pace(s, 'lines', s.k.lines); let ahead = 0;
    return T.map(x => {
      const g = by.get(x.carrier) || { n: 0, loaded: 0, picked: 0, lines: 0 }, ord = s.ordersS.filter(o => o.carrier === x.carrier), left = x.tl.undock != null || s.carDeparted[x.carrier];
      const r = { id: x.id, name: x.partner, color: s.carriers[x.carrier].color, cutoff: x.depart, units: g.n, loaded: g.loaded, picked: g.picked, orders: ord.length, door: x.door ? x.door.id : null, here: x.tl.gate != null, left };
      if (left) { const m = ord.filter(o => o.late).length, lateMin = Math.max(0, ((x.tl.out ?? s.t) - x.depart) / 60); return { ...r, eta: x.tl.undock ?? null, missed: m, risk: 0, status: m ? 'missed' : lateMin > 15 ? 'late' : 'done' }; }
      ahead += g.lines;
      const eta = g.loaded >= g.n ? s.t : rate > 0 ? after(s, ahead / rate * 3600) + (g.lines > 0 ? TAIL : TAIL * 0.6) : null;
      const st = g.loaded >= g.n ? 'done' : eta == null ? 'wait' : eta > x.depart ? 'late' : eta > x.depart - 15 * 60 ? 'risk' : 'ok';
      // orders at risk: the share of this trailer's open orders that the pace does not reach before the cut-off
      const open = ord.filter(o => !o.done).length, late = eta != null && eta > x.depart ? Math.min(open, Math.max(1, Math.ceil(open * Math.min(1, (eta - x.depart) / Math.max(1, g.lines ? g.lines / rate * 3600 : 600))))) : 0;
      return { ...r, eta, missed: 0, risk: late, status: st };
    });
  }
  const atRisk = deps => deps.reduce((n, d) => n + d.risk, 0);
  // lines picked in each clock hour of the shift
  function hourly(s, field = 'lines') {
    const h = s.hist || [], out = [], at = t => { let i = h.length - 1; while (i > 0 && h[i].t > t) i--; return h[i] ? h[i][field] : 0; }, now = point(s)[field];
    const s0 = s.plan.shift.start, first = Math.floor(s0 / 3600); let prev = 0;
    for (let k = first; k * 3600 < s0 + s.LEN; k++) { const t1 = Math.min(s.LEN, (k + 1) * 3600 - s0), t0 = Math.max(0, k * 3600 - s0); if (t0 >= s.t) { out.push({ h: k % 24, v: null }); continue; } const v = t1 >= s.t ? now : at(t1); out.push({ h: k % 24, v: v - prev, live: t1 >= s.t && !s.ended }); prev = v; }
    return out;
  }
  return { tick, areas, departures, atRisk, hourly, pace };
})();
if (typeof module !== 'undefined') module.exports = WHS_OPS;
