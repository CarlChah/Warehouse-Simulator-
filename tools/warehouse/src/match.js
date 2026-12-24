/* Match the sim to a real warehouse. The published work times are a start; what a site measures itself is better. For each rate the person
   knows from their own reports, this finds the pace at which the simulated crew gets the same rate over a whole day. Orders shipped on time
   are never fitted: they are the check, because a sim that works at your pace should miss about as many ship times as you do. */
const WHS_MATCH = (() => {
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, MIN = 50, MAX = 150, CLOSE = 0.02;
  // k: the rate as engine.js measures it (rates); set: the pace it finds; lo to hi: what a person can type
  const ASK = [
    { k: 'cases', set: 'paceP', who: 'Pickers', name: 'Cases a picker picks an hour', how: 'hours on a pick trip only, full pallets left out', lo: 10, hi: 600 },
    { k: 'moves', set: 'paceF', who: 'Reach-truck drivers', name: 'Pallets a reach truck moves an hour', how: 'putaway, replenishment and full pallets', lo: 3, hi: 120 },
    { k: 'dock', set: 'paceD', who: 'The dock crew', name: 'Pallets a dock worker handles an hour', how: 'taken off or put on a truck, hours on the task only', lo: 1, hi: 120 },
  ];
  /* want: { cases, moves, dock }, any of them; run(jobs) → results of whole days, as lab.js makes them. Every round works a whole day and moves
     each pace toward its rate: straight in proportion first, then along the line through the last two days. rest(set): more days as jobs, worked
     once at the pace that was found, so the orders shipped on time are not the luck of one day. */
  async function fit({ base, want, run, tell, stop, rest, rounds = 7 }) {
    const L = ASK.filter(a => want[a.k] > 0), at = Object.fromEntries(L.map(a => [a.k, []])); let set = { ...base.set, ...Object.fromEntries(ASK.map(a => [a.set, 100])) }, best = null, before = null;
    for (let n = 1; n <= rounds; n++) {
      if (stop && stop()) return null; if (tell) tell(n, set); const r = (await run([{ ...base, set }]))[0]; if (!r) return null; if (!before) before = r;
      const rows = L.map(a => { const got = r.rates[a.k]; return { ...a, want: want[a.k], got, pace: set[a.set], off: got > 0 ? got / want[a.k] - 1 : null }; }), worst = Math.max(0, ...rows.map(x => x.off == null ? 0 : Math.abs(x.off)));
      if (!best || worst < best.worst) best = { rows, r, set, worst }; const next = { ...set };
      for (const x of rows) {
        if (x.off == null || Math.abs(x.off) <= CLOSE) continue; const H = at[x.k]; H.push([Math.log(x.pace), Math.log(x.got)]);
        const [a, b] = H.slice(-2), k = b && Math.abs(b[0] - a[0]) > 0.005 ? clamp((b[1] - a[1]) / (b[0] - a[0]), 0.4, 1.3) : 0.85;   // some of the day is waiting, so a rate moves less than the pace
        next[x.set] = clamp(Math.round(x.pace * Math.pow(x.want / x.got, 1 / k)), MIN, MAX);
      }
      if (L.every(x => next[x.set] === set[x.set])) break; set = next;
    }
    const all = [best.r, ...(rest ? await run(rest(best.set)) : [])].filter(Boolean), orders = all.reduce((a, r) => a + r.orders, 0); if (stop && stop()) return null;
    return { days: all.length, onTime: all.reduce((a, r) => a + r.onTime * r.orders, 0) / Math.max(1, orders), rows: best.rows.map(x => ({ ...x, ok: x.off != null && Math.abs(x.off) <= 0.05, edge: Math.abs(x.off) <= 0.05 ? null : x.pace <= MIN ? 'low' : x.pace >= MAX ? 'high' : null })), r: best.r, before, paces: Object.fromEntries(ASK.map(a => [a.set, best.set[a.set]])) };
  }
  // how far the sim's orders on time are from the ones the site really had, both as shares
  const check = (sim, real) => real == null ? null : { off: sim - real, st: Math.abs(sim - real) <= 0.05 + 1e-9 ? 'close' : Math.abs(sim - real) <= 0.1 + 1e-9 ? 'fair' : 'far' };
  return { ASK, MIN, MAX, fit, check };
})();
if (typeof module !== 'undefined') module.exports = WHS_MATCH;
