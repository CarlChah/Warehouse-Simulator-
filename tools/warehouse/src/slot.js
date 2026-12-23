/* Slotting: which product sits in which pick face.
   today   the pick locations in the data, kept in the order of their codes; without them, a layout sorted by speed once and drifted since
   smart   new locations worked out from past orders: trips get shorter when the products that are picked together sit close together */
const WHS_SLOT = (() => {
  const R32 = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const byCode = (a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
  // a move is 12 minutes of work, as long as 3,200 ft of walking takes: saving 200 ft a day earns it back in about three weeks
  const PAY = 200, CROWD = 5;   // and no aisle should take more than 5 times its share of the picks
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

  /* better faces: keep moving one product, or swapping two, whenever the past trips get shorter by more than the move is worth. The search starts twice, from where
     the products are now and from a clean layout with the fastest products in the closest aisles, and goes on from the better one.
     past: { pools, max, days }: past pallets per truck, how many small ones may share a trip, and how many days they come from. Which ones share a trip depends on
     where the products sit, as it does on the floor, so the trips are put together again for every layout.
     route: how pickers walk, because it decides what makes a trip short. */
  function smart(G, want, past, route, home) {
    const L = G.pickLocs, H = new Map(home), W = want.filter(s => H.has(s.i)), n = W.length, m = L.length, nA = G.aisles.length, LEN = G.RACK_Y1 - G.RACK_Y0 + 10, OX = G.EMPTY_STACK.x, through = route === 'sshape';
    const A = L.map(l => l.aisle), D = L.map(l => 2 * (G.RACK_Y1 - l.y) + 10), X = G.aisles.map(a => a.cx), was = Int32Array.from(W, s => H.get(s.i)), K = new Map(W.map((s, k) => [s.i, k]));
    const pools = past.pools.map(P => P.map(u => ({ c: u.c, k: [...new Set(u.s.map(i => K.get(i)).filter(k => k != null))] })).filter(u => u.k.length)), vis = new Float64Array(n); for (const P of pools) for (const u of P) for (const k of u.k) vis[k]++;
    // pallets for the same truck, small ones together: next comes the one that adds the fewest aisles
    const trips = at => pools.flatMap(P => {
      const left = P.map(u => ({ ...u, as: new Set(u.k.map(k => A[at[k]])) })), out = [];
      while (left.length) {
        const f = left.shift(), t = new Set(f.k), as = new Set(f.as); let c = f.c, no = 1;
        while (f.c <= 24 && no < past.max) { let b = 1e9, bi = -1; for (let i = 0; i < left.length && i < 40; i++) { const u = left[i]; if (u.c > 24 || c + u.c > 40) continue; let e = 0; for (const a of u.as) if (!as.has(a)) e++; if (e < b) { b = e; bi = i; if (!e) break; } } if (bi < 0) break; const u = left.splice(bi, 1)[0]; u.k.forEach(k => t.add(k)); u.as.forEach(a => as.add(a)); c += u.c; no++; }
        out.push([...t]);
      } return out;
    });
    const deep = new Float64Array(nA + 1), total = vis.reduce((a, x) => a + x, 0), cap = CROWD * total / nA; let at = was;
    // feet walked on one trip: into each aisle and back (or through it), and along the front
    const feet = t => {
      let lo = OX, hi = OX, sum = 0; for (const k of t) { const f = at[k], a = A[f], x = X[a - 1]; if (deep[a] < D[f]) deep[a] = D[f]; if (x < lo) lo = x; if (x > hi) hi = x; }
      for (const k of t) { const a = A[at[k]]; if (deep[a]) { sum += through ? LEN : Math.min(LEN, deep[a]); deep[a] = 0; } }
      return sum + 2 * (hi - lo);
    };
    const walk = from => { at = from; return trips(from).reduce((a, t) => a + feet(t), 0); }, crowd = q => Math.max(0, q - cap) * 40;   // an aisle that takes too many of the picks gets crowded
    const cum = [], close = L.map((l, f) => f).sort((a, b) => near(G, L[a]) - near(G, L[b]) || a - b), MOVE = PAY * past.days; let c = 0; for (let k = 0; k < n; k++) cum.push(c += Math.sqrt(vis[k] + 0.2));
    const loads = q => { const load = new Float64Array(nA + 1); for (let k = 0; k < n; k++) load[A[q[k]]] += vis[k]; return load; }, moved = q => q.reduce((a, f, k) => a + (f !== was[k] ? 1 : 0), 0), worth = q => walk(q) + loads(q).reduce((a, x) => a + crowd(x), 0) + moved(q) * MOVE;
    const search = (from, steps) => {
      const T = trips(from), of = W.map(() => []); T.forEach((t, i) => t.forEach(k => of[k].push(i))); at = from;
      const R = R32(9157), load = loads(at), who = new Int32Array(m).fill(-1), cost = Float64Array.from(T, feet), seen = new Int32Array(T.length).fill(-1), nw = new Float64Array(T.length), away = k => k >= 0 && at[k] !== was[k] ? MOVE : 0; at.forEach((f, k) => { who[f] = k; });
      const pick = () => { const x = R() * c; let a = 0, b = n - 1; while (a < b) { const q = (a + b) >> 1; if (cum[q] < x) a = q + 1; else b = q; } return a; };
      for (let it = 0; it < steps; it++) {
        const k = pick(), f = at[k]; let g;   // half the time next to a product it is often picked with, otherwise anywhere, the close faces first
        if (R() < 0.5 && of[k].length) { const t = T[of[k][Math.floor(R() * of[k].length)]]; g = at[t[Math.floor(R() * t.length)]] + Math.floor((R() - 0.5) * 40); } else g = close[Math.floor(R() ** 1.7 * m)];
        if (g < 0 || g >= m || g === f || (through && A[f] === A[g]) || L[g].deep !== L[f].deep) continue; const j = who[g], fa = A[f], ga = A[g], lf = load[fa], lg = load[ga], same = fa === ga, w0 = crowd(lf) + (same ? 0 : crowd(lg)) + away(k) + away(j), dv = vis[k] - (j >= 0 ? vis[j] : 0);
        at[k] = g; if (j >= 0) at[j] = f; load[fa] -= dv; load[ga] += dv; let d = crowd(load[fa]) + (same ? 0 : crowd(load[ga])) + away(k) + away(j) - w0; const list = [];
        for (const Q of j >= 0 ? [of[k], of[j]] : [of[k]]) for (const t of Q) if (seen[t] !== it) { seen[t] = it; nw[t] = feet(T[t]); d += nw[t] - cost[t]; list.push(t); }
        if (d < -1e-6) { for (const t of list) cost[t] = nw[t]; who[g] = k; who[f] = j; } else { at[k] = f; if (j >= 0) at[j] = g; load[fa] = lf; load[ga] = lg; }
      }
      return from;
    };
    // the clean layout: aisle by aisle from the wrapper outwards, each product in a face as deep as the one it has now
    const line = L.map((l, f) => f).sort((a, b) => Math.abs(X[A[a] - 1] - OX) - Math.abs(X[A[b] - 1] - OX) || A[a] - A[b] || L[b].y - L[a].y || a - b), room = new Map(); for (const f of line) { const d = L[f].deep; if (!room.has(d)) room.set(d, []); room.get(d).push(f); }
    const clean = new Int32Array(n), next = new Map(); W.map((s, k) => k).sort((a, b) => vis[b] - vis[a] || a - b).forEach(k => { const d = L[was[k]].deep, i = next.get(d) || 0; clean[k] = room.get(d)[i]; next.set(d, i + 1); });
    const one = search(was.slice(), 30000), two = search(clean, 30000), best = search(worth(two) < worth(one) ? two : one, 40000), count = trips(was).length || 1;
    return { faces: W.map((s, k) => [s.i, best[k]]), before: walk(was) / count, after: walk(best) / count };
  }
  // the same question is asked for every simulated day, so the answer is kept
  const kept = new Map();
  function smartFaces(G, want, learn, route) {
    const key = [G.W, G.H, G.EMPTY_STACK.x, G.stats.faces, G.stats.rowsD, G.stats.rowsT, G.stats.rowsQ, G.levels, route === 'sshape', learn.key].join('|'); let r = kept.get(key);
    if (!r) { r = smart(G, want, learn, route, today(G, want).map(([i, l]) => [i, l.i])); kept.set(key, r); if (kept.size > 24) kept.delete(kept.keys().next().value); } return r;
  }
  return { today, smart, smartFaces, byCode };
})();
if (typeof module !== 'undefined') module.exports = WHS_SLOT;
