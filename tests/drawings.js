/* Makes warehouse drawings the way different offices draw them, with the answer known: other units, turned buildings, racks as whole rows, single bays, loose lines or block arrays.
   make(o) -> { text: the DXF, is: what the drawing holds, in feet, seen with the dock wall at the bottom } */
const PER = { in: 12, ft: 1, mm: 304.8, cm: 30.48, m: 0.3048 }, CODE = { in: 1, ft: 2, mm: 4, cm: 5, m: 6 }, WIDE = { S: 3.67, D: 7.33 };

function make(o = {}) {
  const { W = 400, H = 300, unit = 'in', named = true, side = 'bottom', style = 'row', rows = 'SSSSSSSSSSSSSSSS', aisle = 11, front = 80, bays = 22, gap = 0, ins = [40, 60, 80], outs = [200, 220, 240, 260, 280], kinds = true, walls = 'outline', at = [0, 0], label = '', short = {},
    layers = { wall: 'WALLS', rack: 'RACKS', in: 'DOCK-DOORS-RECEIVING', out: 'DOCK-DOORS-SHIPPING', door: 'DOCK-DOORS' }, left = 8, along = false, extra = null } = o;
  const k = PER[unit], out = [], p = (...a) => { for (let i = 0; i < a.length; i += 2) out.push(a[i], a[i + 1]); };
  // from "dock wall at the bottom" to where it stands on the sheet
  const turn = { bottom: (u, v) => [u, v], top: (u, v) => [W - u, H - v], left: (u, v) => [v, W - u], right: (u, v) => [H - v, u] }[side], P = (u, v) => { const [x, y] = turn(u, v); return [(x + at[0]) * k, (y + at[1]) * k]; };
  const line = (l, u0, v0, u1, v1) => { const a = P(u0, v0), b = P(u1, v1); p(0, 'LINE', 8, l, 10, a[0], 20, a[1], 11, b[0], 21, b[1]); }, poly = (l, L) => { p(0, 'LWPOLYLINE', 8, l, 90, L.length, 70, 1); for (const [u, v] of L) { const a = P(u, v); p(10, a[0], 20, a[1]); } };
  const rect = (l, u0, v0, u1, v1) => poly(l, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]), text = (l, u, v, s) => { const a = P(u, v); p(0, 'TEXT', 8, l, 10, a[0], 20, a[1], 40, 3 * k, 1, s); };
  if (named) p(0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, CODE[unit], 0, 'ENDSEC');
  // the bay of each kind as a block, drawn at the origin, in the sheet's own directions
  const flat = side === 'bottom' || side === 'top'; p(0, 'SECTION', 2, 'BLOCKS'); for (const t of 'SD') { const w = (flat ? WIDE[t] : 8.5) * k, h = (flat ? 8.5 : WIDE[t]) * k; p(0, 'BLOCK', 2, 'BAY-' + t, 10, 0, 20, 0, 0, 'LWPOLYLINE', 8, '0', 90, 4, 70, 1, 10, 0, 20, 0, 10, w, 20, 0, 10, w, 20, h, 10, 0, 20, h, 0, 'ENDBLK'); } p(0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  if (walls === 'outline') rect(layers.wall, 0, 0, W, H); else if (walls === 'lines') { line(layers.wall, 0, 0, W, 0); line(layers.wall, W, 0, W, H); line(layers.wall, W, H, 0, H); line(layers.wall, 0, H, 0, 0); }
  const is = { W, H, rows: [], ins, outs, front, bays }; let u = left;
  [...rows].forEach((t, j) => {
    if (j) u += j % 2 ? aisle : 0.5; const w = WIDE[t], cut = short[j] ? [[0, short[j]]] : gap ? [[0, gap], [gap + 2, bays]] : [[0, bays]]; is.rows.push({ x: u, deep: t === 'S' ? 1 : 2, runs: cut });
    for (const [a, b] of cut) {
      const v0 = front + a * 8.5, v1 = front + b * 8.5;
      if (style === 'row') rect(layers.rack, u, v0, u + w, v1);
      else if (style === 'lines') { line(layers.rack, u, v0, u, v1); line(layers.rack, u + w, v0, u + w, v1); for (let q = a; q <= b; q++) line(layers.rack, u, front + q * 8.5, u + w, front + q * 8.5); }
      else if (style === 'bays') for (let q = a; q < b; q++) rect(layers.rack, u, front + q * 8.5, u + w, front + (q + 1) * 8.5);
      else { const c = [P(u, v0), P(u + w, v1)], n = b - a; p(0, 'INSERT', 8, layers.rack, 2, 'BAY-' + t, 10, Math.min(c[0][0], c[1][0]), 20, Math.min(c[0][1], c[1][1]), 70, flat ? 1 : n, 71, flat ? n : 1, 44, 8.5 * k, 45, 8.5 * k); }
    }
    u += w;
  });
  is.end = u; for (const [L, l] of [[ins, layers.in], [outs, layers.out]]) for (const x of L) { rect(kinds ? l : layers.door, x - 4.5, -1, x + 4.5, 0.3); rect(kinds ? l : layers.door, x - 3, 0, x + 3, 7); }
  if (label) text('TEXT', W / 2, H - 10, label); if (extra) extra({ p, line, rect, poly, text }); p(0, 'ENDSEC', 0, 'EOF'); return { text: out.join('\n') + '\n', is };
}
module.exports = { make };
