/* Slotting: which product sits in which pick face.
   today   the pick locations in the data, kept in the order of their codes; without them, a layout sorted by speed once and drifted since
   smart   new locations worked out from past orders: trips get shorter when the products that are picked together sit close together */
const WHS_SLOT = (() => {
  const R32 = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const byCode = (a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
  const near = (G, l) => Math.abs(l.x - G.EMPTY_STACK.x) * 0.55 + (G.RACK_Y1 - l.y);   // how far a face is from where trips start and end

  // each product's face today: [product index, face] pairs
  function today(G, want) {
    const L = G.pickLocs, at = new Map(L.map(l => [l.code.toUpperCase(), l])), out = [], used = new Set(), put = (s, l) => { out.push([s.i, l]); used.add(l.i); };
    const known = want.filter(s => s.loc), codes = [...new Set(known.map(s => s.loc.toUpperCase()))].sort(byCode), path = L.slice().sort((a, b) => byCode(a.code, b.code)), rest = [];
    const exact = known.length && known.filter(s => at.has(s.loc.toUpperCase())).length > known.length * 0.8, rank = new Map(codes.map((c, i) => [c, Math.floor(i * path.length / codes.length)]));
    const place = (s, k) => { for (let d = 0; d < path.length; d++) for (const j of d ? [k + d, k - d] : [k]) if (path[j] && !used.has(path[j].i)) return put(s, path[j]); };
    for (const s of known) { const l = exact && at.get(s.loc.toUpperCase()); if (l && !used.has(l.i)) put(s, l); else rest.push(s); }
    if (!exact) { rest.length = 0; for (const s of known) place(s, rank.get(s.loc.toUpperCase())); }
    // nothing known about a product: near where its speed would have put it some time ago
    const open = L.filter(l => !used.has(l.i)).sort((a, b) => near(G, a) - near(G, b) || a.i - b.i), R = R32(20250310), old = [...rest, ...want.filter(s => !s.loc)].map((s, i, A) => [s, Math.log(i + 2) + 1.1 * (R() + R() + R() - 1.5) + (R() < 0.12 ? 2 * R() : 0)]).sort((a, b) => a[1] - b[1]);
    const step = Math.max(1, Math.min(1.7, open.length / Math.max(1, old.length))); old.forEach(([s], i) => { const l = open[Math.min(open.length - 1, Math.floor(i * step))]; if (l && !used.has(l.i)) put(s, l); });
    return out;
  }

  /* better faces: start from where the products are and keep moving one, or swapping two, whenever the past trips get shorter by more than the move is worth.
     trips: lists of product indexes picked on one pallet. route: how pickers walk, because it decides what makes a trip short. days: how many days of picking the trips come from. */
  function smart(G, want, trips, route, home, days = 3) {
    const L = G.pickLocs, H = new Map(home), W = want.filter(s => H.has(s.i)), n = W.length, m = L.length, nA = G.aisles.length, LEN = G.RACK_Y1 - G.RACK_Y0 + 10, OX = G.EMPTY_STACK.x, through = route === 'sshape';
    const K = new Map(W.map((s, k) => [s.i, k])), T = trips.map(t => [...new Set(t.map(i => K.get(i)).filter(k => k != null))]).filter(t => t.length > 1), of = W.map(() => []); T.forEach((t, i) => t.forEach(k => of[k].push(i)));
    const A = L.map(l => l.aisle), D = L.map(l => 2 * (G.RACK_Y1 - l.y) + 10), X = G.aisles.map(a => a.cx), was = Int32Array.from(W, s => H.get(s.i)), at = was.slice(), who = new Int32Array(m).fill(-1); at.forEach((f, k) => { who[f] = k; });
    const deep = new Float64Array(nA + 1), load = new Float64Array(nA + 1), vis = of.map(x => x.length), total = vis.reduce((a, x) => a + x, 0); for (let k = 0; k < n; k++) load[A[at[k]]] += vis[k];
    // feet walked on one trip: into each aisle and back (or through it), and along the front
    const feet = t => {
      let lo = OX, hi = OX, sum = 0; for (const k of t) { const f = at[k], a = A[f], x = X[a - 1]; if (deep[a] < D[f]) deep[a] = D[f]; if (x < lo) lo = x; if (x > hi) hi = x; }
      for (const k of t) { const a = A[at[k]]; if (deep[a]) { sum += through ? LEN : Math.min(LEN, deep[a]); deep[a] = 0; } }
      return sum + 2 * (hi - lo);
    };
    const cost = Float64Array.from(T, feet), sum = () => cost.reduce((a, x) => a + x, 0) / Math.max(1, T.length), before = sum(), cap = 2.6 * total / nA, crowd = a => Math.max(0, load[a] - cap) * 40;   // an aisle that takes too many of the picks gets crowded
    const R = R32(9157), cum = [], close = L.map((l, f) => f).sort((a, b) => near(G, L[a]) - near(G, L[b]) || a - b); let c = 0; for (let k = 0; k < n; k++) cum.push(c += Math.sqrt(vis[k] + 0.2)); const seen = new Int32Array(T.length).fill(-1), nw = new Float64Array(T.length), MOVE = 330 * days;   // feet a move has to save: over the past days, enough to earn back its 12 minutes of work in about two weeks
    const pick = () => { const x = R() * c; let a = 0, b = n - 1; while (a < b) { const q = (a + b) >> 1; if (cum[q] < x) a = q + 1; else b = q; } return a; }, away = k => k >= 0 && at[k] !== was[k] ? MOVE : 0;
    for (let it = 0; it < 110000; it++) {
      const k = pick(), f = at[k]; let g;   // half the time next to a product it is often picked with, otherwise anywhere, the close faces first
      if (R() < 0.5 && of[k].length) { const t = T[of[k][Math.floor(R() * of[k].length)]]; g = at[t[Math.floor(R() * t.length)]] + Math.floor((R() - 0.5) * 40); } else g = close[Math.floor(R() ** 1.7 * m)];
      if (g < 0 || g >= m || g === f || (through && A[f] === A[g]) || L[g].deep !== L[f].deep) continue; const j = who[g], fa = A[f], ga = A[g], lf = load[fa], lg = load[ga], w0 = crowd(fa) + (fa === ga ? 0 : crowd(ga)) + away(k) + away(j), dv = vis[k] - (j >= 0 ? vis[j] : 0);
      at[k] = g; if (j >= 0) at[j] = f; load[fa] -= dv; load[ga] += dv; let d = crowd(fa) + (fa === ga ? 0 : crowd(ga)) + away(k) + away(j) - w0; const list = [];
      for (const Q of j >= 0 ? [of[k], of[j]] : [of[k]]) for (const t of Q) if (seen[t] !== it) { seen[t] = it; nw[t] = feet(T[t]); d += nw[t] - cost[t]; list.push(t); }
      if (d < -1e-6) { for (const t of list) cost[t] = nw[t]; who[g] = k; who[f] = j; } else { at[k] = f; if (j >= 0) at[j] = g; load[fa] = lf; load[ga] = lg; }
    }
    return { faces: W.map((s, k) => [s.i, at[k]]), before, after: sum() };
  }
  // the same question is asked for every simulated day, so the answer is kept
  const kept = new Map();
  function smartFaces(G, want, learn, route) {
    const key = [G.W, G.H, G.stats.faces, G.stats.rowsD, G.stats.rowsT, G.stats.rowsQ, G.levels, route === 'sshape', learn.key].join('|'); let r = kept.get(key);
    if (!r) { r = smart(G, want, learn.trips, route, today(G, want).map(([i, l]) => [i, l.i]), learn.days); kept.set(key, r); if (kept.size > 24) kept.delete(kept.keys().next().value); } return r;
  }
  return { today, smart, smartFaces, byCode };
})();
if (typeof module !== 'undefined') module.exports = WHS_SLOT;
