/* What the data says before any day is simulated: which products move, what sits in stock and for how long, how orders look, and which products are on their way up or down. */
const WHS_PROFILE = (() => {
  const sum = (a, f) => a.reduce((x, s) => x + (f(s) || 0), 0), median = a => { if (!a.length) return 0; const b = a.slice().sort((x, y) => x - y), n = b.length; return n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2; };
  const COVER = [[5, 'Under a week'], [10, '1 to 2 weeks'], [20, '2 to 4 weeks'], [42, '1 to 2 months'], [63, '2 to 3 months'], [Infinity, 'Over 3 months']];   // working days
  const SLOW = 63;   // stock beyond this many working days (three months) counts as slow
  const cover = s => s.d > 0 ? s.stock * s.cpp / s.d : s.stock > 0 ? Infinity : 0;

  function products(skus) {
    const S = skus.slice().sort((a, b) => b.l - a.l), L = sum(S, s => s.l) || 1, P = sum(S, s => s.stock) || 1, D = sum(S, s => s.d); let c = 0;
    const curve = [[0, 0]], cls = { A: [], B: [], C: [], none: [] };
    S.forEach((s, i) => { cls[!(s.l > 0) ? 'none' : c < 0.8 * L ? 'A' : c < 0.95 * L ? 'B' : 'C'].push(s); c += s.l || 0; curve.push([(i + 1) / S.length, c / L]); });
    if (!S.length) curve.push([1, 0]);
    const about = (a, k) => ({ k, n: a.length, share: a.length / Math.max(1, S.length), lines: sum(a, s => s.l) / L, stock: sum(a, s => s.stock), stockShare: sum(a, s => s.stock) / P, cover: sum(a, s => s.d / s.cpp) > 0 ? sum(a, s => s.stock) / sum(a, s => s.d / s.cpp) : Infinity });
    const at = q => curve[Math.max(1, Math.round(q * S.length))][1], buckets = COVER.map(([max, label], i) => { const a = S.filter(s => s.stock > 0 && cover(s) <= max && (!i || cover(s) > COVER[i - 1][0])); return { label, max, n: a.length, stock: sum(a, s => s.stock) }; });
    const extra = s => Math.max(0, Math.floor(s.stock - (s.d > 0 ? SLOW * s.d / s.cpp : 0)) - (s.d > 0 ? 1 : 0)), slow = S.filter(s => cover(s) > SLOW && extra(s) > 0).sort((a, b) => extra(b) - extra(a));
    return { n: S.length, cases: D, lines: L, stock: P, curve, top10: at(0.1), top20: at(0.2), classes: ['A', 'B', 'C', 'none'].map(k => about(cls[k], k)).filter(x => x.n), buckets, cover: about(S, 'all').cover, slow: { n: slow.length, pallets: sum(slow, extra), worth: v => sum(slow, s => extra(s) * s.cpp * (s.val > 0 ? s.val : v)), list: slow.slice(0, 12).map(s => ({ s, extra: extra(s), cover: cover(s) })) }, single: S.filter(s => s.stock > 0 && s.stock < 1.5).length };
  }
  function types(skus, key = s => s.cat || 'No category') {
    const G = new Map(); for (const s of skus) { const k = key(s); if (!G.has(k)) G.set(k, []); G.get(k).push(s); } const L = sum(skus, s => s.l) || 1;
    return [...G].map(([name, a]) => { const pal = sum(a, s => s.d / s.cpp), st = sum(a, s => s.stock); return { name, n: a.length, cases: sum(a, s => s.d), lines: sum(a, s => s.l) / L, stock: st, cover: pal > 0 ? st / pal : Infinity, cpl: sum(a, s => s.d) / Math.max(0.01, sum(a, s => s.l)), heavy: a.filter(s => s.wt >= 35).length / a.length, slow: sum(a.filter(s => cover(s) > SLOW), s => s.stock) }; }).sort((a, b) => b.lines - a.lines);
  }
  // the shape of one day of orders: orders are { lines: [{ sku, cases }] } from a plan, or { lines: [[sku, cases]] } from a file
  function orders(list, skus) {
    const n = list.map(o => o.lines.length), all = list.flatMap(o => o.lines), q = l => l.cases ?? l[1] ?? 0, full = all.filter(l => { const s = skus[l.sku ?? l[0]]; return s && q(l) >= s.cpp; });
    return { n: list.length, lines: all.length, median: median(n), single: n.filter(x => x === 1).length / Math.max(1, n.length), small: n.filter(x => x > 0 && x <= 5).length / Math.max(1, n.length), big: Math.max(0, ...n), cpl: sum(all, q) / Math.max(1, all.length), full: full.length / Math.max(1, all.length) };
  }
  /* rising and falling products: lines in the later half of the days against the earlier half, kept only when chance is an unlikely reason.
     days: [{ orders }] in time order */
  function trend(days, n) {
    if (!days || days.length < 10) return null; const h = days.length >> 1, a = new Float64Array(n), b = new Float64Array(n), put = (D, x) => { for (const d of D) for (const o of d.orders) for (const l of o.lines) x[l.sku ?? l[0]]++; }; put(days.slice(0, h), a); put(days.slice(-h), b);
    const A = a.reduce((x, y) => x + y, 0), B = b.reduce((x, y) => x + y, 0), out = []; for (let i = 0; i < n; i++) { const t = a[i] + b[i]; if (t < 12) continue; const p = B / (A + B), z = (b[i] - t * p) / Math.sqrt(t * p * (1 - p)); if (Math.abs(z) > 3.3) out.push({ i, was: a[i] / h, now: b[i] / h, z }); }
    return { half: h, all: A ? B / A - 1 : 0, up: out.filter(x => x.z > 0).sort((x, y) => (y.now - y.was) - (x.now - x.was)), down: out.filter(x => x.z < 0).sort((x, y) => (x.now - x.was) - (y.now - y.was)) };
  }
  // stock against what ships, month by month: how many working days the stock on hand would last
  function stockDays(monthly, cpp) { const M = (monthly || []).filter(m => m.out > 0 && m.days > 0 && m.inv > 0); return M.map(m => ({ ...m, cover: m.inv / (m.out / m.days / cpp) })); }
  return { products, types, orders, trend, stockDays, cover, SLOW, COVER, median };
})();
if (typeof module !== 'undefined') module.exports = WHS_PROFILE;
