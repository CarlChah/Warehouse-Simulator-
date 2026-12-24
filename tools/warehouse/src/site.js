/* Warehouse Simulator geometry (feet). One building with the dock on the south wall:
   rack rows run north-south, a front cross-aisle, then inbound staging, offices, wrapping and carrier lanes.
   build(set) makes the manual layout for a storage scenario; buildAsrs(set) makes the AS/RS layout. */
const WHS_SITE = (() => {
  const BAY_W = 8.5, FLUE = 0.5, AISLE = 10.5, CELL = 2, RIG = 57;
  const DEPTH = { S: 3.67, D: 7.33, T: 11.0, Q: 14.67 }, DEEP = { S: 1, D: 2, T: 3, Q: 4 };
  const PITCH = 4.3, ZONE_H = 53, FRONT = 13, REAR = 10;
  const pad2 = n => String(n).padStart(2, '0');
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  // beam levels including the floor: the clear height less 3 ft for sprinklers and the top load, over the level height (inches)
  const levelsFor = (clear, pitchIn) => clamp(Math.floor((clear - 3) / ((pitchIn || 56) / 12)), 3, 9);

  // Row types west to east for a scenario. Dense storage sits on the receiving (west) side, single-deep pick rows near shipping.
  function rowTypes(set, n) {
    const sc = set.scenario;
    if (sc === 'double') return Array(n).fill('D');
    if (planOf(set)) return set.plan.rows.map(r => 'SDTQ'[clamp(r.deep, 1, 4) - 1]);
    if (sc === 'rows') { const o = fitRows(set); return [...Array(o.rowsD).fill('D'), ...Array(o.rowsS).fill('S')]; }
    if (sc === 'dense') {
      const deep = clamp(Math.round(n * set.deepShare / 100), 1, n - 2), rest = n - deep, d = rest - clamp(Math.round(rest * 0.3), 1, rest - 1);
      return Array.from({ length: n }, (_, i) => i < deep ? (i % 2 ? 'T' : 'Q') : i < deep + d ? 'D' : 'S');
    }
    return Array(n).fill('S');
  }
  // A building read from a drawing (scenario 'plan', see cad.js): { width, depth, front, rear, bays, rows: [{ x, deep, face, runs }], doors: [[x, 'in' | 'out']] }, in feet.
  // front: from the dock wall to the racks. x: the west edge of a row. face: 1 reached from the east side, -1 from the west. runs: the bays that are there, counted from the front.
  const planOf = set => set.scenario === 'plan' && set.plan && set.plan.rows && set.plan.rows.length ? set.plan : null;
  // The person's own count of single-deep and double-deep rows (scenario 'rows'), as far as the building has room for them.
  // Nothing chosen yet: half and half, as many as fit. When they do not fit, the kind that is not named in `keep` gives way first.
  function fitRows(set, keep) {
    const room = roomFor(set), wide = (s, d) => { const nA = Math.ceil((s + d) / 2); return s * DEPTH.S + d * DEPTH.D + nA * AISLE + (nA - 1) * FLUE; };
    let S = clamp(Math.round(set.rowsS || 0), 0, 120), D = clamp(Math.round(set.rowsD || 0), 0, 120);
    if (S + D < 1) for (let a = 60; a >= 1; a--) { D = S = a; if (wide(S, D) <= room) break; }
    if (S + D < 2) keep === 'D' || (!keep && D) ? D++ : S++;   // an aisle has racks on both sides
    const asked = S + D, share = D / asked;
    while (S + D > 2 && wide(S, D) > room) if (keep ? (keep === 'S' ? D > 0 : S === 0) : D / (S + D) > share || S === 0) D--; else S--;
    if (!keep) { while (S < Math.round(set.rowsS || 0) && wide(S + 1, D) <= room) S++; while (D < Math.round(set.rowsD || 0) && wide(S, D + 1) <= room) D++; }   // one that still fits after all
    const more = t => { let n = 0; while (wide(S + (t === 'S' ? n + 1 : 0), D + (t === 'D' ? n + 1 : 0)) <= room) n++; return n; };
    return { rowsS: S, rowsD: D, cut: asked - S - D, moreS: more('S'), moreD: more('D'), free: Math.max(0, Math.round(room - wide(S, D))) };
  }
  const roomFor = set => Math.round(Math.max(set.width, dockNeed(set).need)) - 4;   // the racks keep 2 ft from both side walls
  const rackWidth = (types, nA) => types.reduce((a, t) => a + DEPTH[t], 0) + nA * AISLE + (nA - 1) * FLUE;

  // The dock strip: widths of each zone for the door and carrier counts.
  function dockNeed(set) {
    const nLanes = clamp(set.nLanes || 4, 1, 6);
    const inbW = Math.max(44, set.nIn * 22), outW = Math.max(nLanes * 18.5, set.nOut * 14);
    const wrapW = 24 + 11 * Math.max(0, clamp(set.wrappers || 1, 1, 4) - 2);   // two stretch wrappers fit in 24 ft; each one more takes 11
    return { nLanes, inbW, outW, wrapW, need: 18 + inbW + 4 + 42 + 1 + wrapW + 2 + outW + 2 };
  }

  function frame(set) {
    const dn = dockNeed(set), P = planOf(set);
    const W = Math.round(Math.max(P ? P.width : set.width, dn.need));
    const NB = P ? clamp(P.bays, 3, 60) : clamp(Math.floor((set.depth - REAR - FRONT - ZONE_H) / BAY_W), 8, 47);
    const RACK_Y0 = P ? Math.max(REAR, P.rear) : REAR, RACK_Y1 = RACK_Y0 + NB * BAY_W, DOCK_Y0 = RACK_Y1 + (P ? Math.max(FRONT, P.front - ZONE_H) : FRONT), H = DOCK_Y0 + ZONE_H;
    const G = { W, H, NB, RACK_Y0, RACK_Y1, DOCK_Y0, BAY_W, CELL, RIG, levels: levelsFor(set.clear, set.pitch), pitchIn: set.pitch || 56, pitch: (set.pitch || 56) / 12, widened: W > set.width ? W - set.width : 0 };
    // dock zones, west to east; spare width goes to inbound staging and the carrier lanes
    // with the doors of a drawing, the offices go between the last receiving door and the first shipping door
    const xs = k => P && P.doors ? P.doors.filter(d => d[1] === k).map(d => d[0]).sort((a, b) => a - b) : [], ins = xs('in'), outs = xs('out');
    const spare = W - dn.need, give = clamp(ins.length && ins.length === set.nIn ? Math.round(ins[ins.length - 1] + 6 - 18 - dn.inbW) : Math.floor(spare * 0.3), 0, spare), inbW = dn.inbW + give, outW = dn.outW + spare - give;
    const y = DOCK_Y0;
    const Z = G.ZONES = { mhe: { x: 2, y: y + 9, w: 14, h: ZONE_H - 10 }, inb: { x: 18, y: y + 4, w: inbW, h: 32 } };
    const ox = Z.inb.x + inbW + 4;
    const OFF = G.OFF = { x0: ox, x1: ox + 42, y0: y + 9, y1: H, corrY: y + 27.5 };
    Z.wrap = { x: OFF.x1 + 1, y: y + 4, w: dn.wrapW, h: ZONE_H - 5 };
    Z.outb = { x: Z.wrap.x + dn.wrapW + 2, y: y + 4, w: outW, h: 32 };
    const sp = outW / dn.nLanes;
    G.LANES = Array.from({ length: dn.nLanes }, (_, i) => Z.outb.x + i * sp + (sp - 9.4) / 2);
    const R = (x0, y0, x1, y1, door, seat, label) => ({ x0: ox + x0, y0: OFF.y0 + y0, x1: ox + x1, y1: OFF.y0 + y1, door: { x: ox + door[0], y: OFF.y0 + door[1] }, seat: seat ? { x: ox + seat[0], y: OFF.y0 + seat[1] } : null, label });
    G.ROOMS = { ship: R(0, 0, 21, 16, [11, 16], [6.5, 7.5], 'Shipping & receiving'), mgr: R(21, 0, 42, 16, [31.5, 16], [35.5, 7.5], 'Operations manager'), lobby: R(0, 21, 9, 44, [4.5, 21], null, 'Lobby'), meet: R(9, 21, 19, 44, [14, 21], null, 'Meeting'), brk: R(19, 21, 34, 44, [26.5, 21], null, 'Break room'), wc: R(34, 21, 42, 44, [38, 21], null, 'WC') };
    G.SEATS = []; for (const sy of [26.5, 32, 37.5]) for (const sx of [21.4, 25.1, 28.0, 31.7]) G.SEATS.push({ x: ox + sx, y: OFF.y0 + sy });
    G.OWALLS = [[0, 0, 42, 0], [0, 0, 0, 16.6], [0, 20.4, 0, 44], [42, 0, 42, 16.6], [42, 20.4, 42, 44], [21, 0, 21, 16], [0, 16, 9.5, 16], [12.5, 16, 30, 16], [33, 16, 42, 16],
      [0, 21, 2.5, 21], [6.5, 21, 12.5, 21], [15.5, 21, 25, 21], [28, 21, 36.5, 21], [39.5, 21, 42, 21], [9, 21, 9, 44], [19, 21, 19, 44], [34, 21, 34, 44]].map(([a, b, c, d]) => [ox + a, OFF.y0 + b, ox + c, OFF.y0 + d]);
    G.ODW = { out: { x: ox - 2.6, y: OFF.corrY }, in: { x: ox + 2.4, y: OFF.corrY } };
    G.ODE = { out: { x: OFF.x1 + 2.8, y: OFF.corrY }, in: { x: OFF.x1 - 2.2, y: OFF.corrY } };
    G.BRK = { door: OFF.y0 + 21, seat: OFF.y0 + 23.5 };
    // doors on the south wall: inbound across the receiving zone, outbound across the lanes
    G.DOORS = [];
    for (let k = 0; k < set.nIn; k++) G.DOORS.push({ x: +(Z.inb.x + inbW * (k + 0.5) / set.nIn).toFixed(1), kind: 'in' });
    for (let k = 0; k < set.nOut; k++) G.DOORS.push({ x: +(Z.outb.x + outW * (k + 0.5) / set.nOut).toFixed(1), kind: 'out' });
    // the doors of a drawing keep their place along the wall, as far as the offices and the corners leave room and trailers fit side by side
    const place = (L, n, lo, hi, kind) => { if (L.length !== n || !n) return; const x = L.map(v => clamp(v, lo, hi)); for (let i = 1; i < n; i++) x[i] = Math.max(x[i], x[i - 1] + 12); if (x[n - 1] > hi) for (let i = n - 1, m = hi; i >= 0; i--, m -= 12) x[i] = Math.min(x[i], m); if (x[0] < lo - 0.01) return; G.DOORS.filter(d => d.kind === kind).forEach((d, i) => { d.x = +x[i].toFixed(1); }); };
    place(ins, set.nIn, Z.inb.x + 5, OFF.x0 - 5.5, 'in'); place(outs, set.nOut, Z.outb.x + 3, W - 6, 'out');
    G.DOORS.forEach((d, i) => d.id = 'D' + (i + 1));
    G.GARAGE = { x0: 4, x1: 14 }; G.STAFF_DOOR = { x0: ox + 2.5, x1: ox + 6.5 };
    const wx = Z.wrap.x;
    // one stretch wrapper in the middle of the wrap zone, or up to four side by side
    const nW = clamp(set.wrappers || 1, 1, 4); G.WRAPPERS = (nW > 1 ? Array.from({ length: nW }, (_, i) => wx + 6.5 + 11 * i) : [wx + 12.5]).map(x => ({ x, y: y + 12, r: 3.4, pt: { x, y: y + 18.6 } }));
    G.WRAPPER = G.WRAPPERS[0]; G.WRAP_PT = G.WRAPPER.pt; G.WRAP_C = wx + dn.wrapW / 2 + 0.5;
    G.EMPTY_STACK = { x: wx + 6, y: H - 7 }; G.WRAP_Q = { x: wx + 11, y: H - 14 };
    G.inSpots = []; const ic = Math.floor((inbW - 1) / 4.4); for (let r = 0; r < 7; r++) for (let c = 0; c < ic; c++) G.inSpots.push({ x: Z.inb.x + 2.2 + c * 4.4, y: y + 6.4 + r * 4.4 });
    G.wrapSpots = []; for (let r = 0; r < 3; r++) for (let c = 0; c < Math.floor((dn.wrapW - 5) / 4.5); c++) G.wrapSpots.push({ x: wx + 5 + c * 4.5, y: y + 25 + r * 4.5 });
    G.laneSpots = []; G.LANES.forEach((lx, ci) => { for (let r = 0; r < 7; r++) for (let c = 0; c < 2; c++) G.laneSpots.push({ x: lx + 2.2 + c * 4.5, y: y + 7.6 + r * 4.4, lane: ci }); });
    G.homes = {
      forklift: i => ({ x: Z.mhe.x + 3.6 + (i % 2) * 6.6, y: Z.mhe.y + 5 + (Math.floor(i / 2) % 4) * 9 + Math.floor(i / 8) * 2.5 }),
      receiver: i => ({ x: Z.inb.x + 4 + (i % 6) * 5, y: H - 11 + Math.floor(i / 6) * 3 }),
      picker: i => ({ x: OFF.x0 + 4 + (i % 8) * 4.4 + (Math.floor(i / 32) % 2) * 2.2, y: y + 4.4 - (Math.floor(i / 8) % 4) * 4.4 }),
      shipper: i => ({ x: wx + dn.wrapW - 2.5 - Math.floor(i / 8) * 2, y: H - 7 - (i % 8) * 5 }),
      amr: i => ({ x: Z.outb.x + 3 + (i % 6) * 5.5, y: y - 3.6 - Math.floor(i / 6) * 4 }),
    };
    G.SUP_SPOT = { x: wx + 17, y: y + 1.5 };
    // yard stalls east of the last outbound door, then the gate; staff parking along the east wall
    const lastDoor = G.DOORS.length ? G.DOORS[G.DOORS.length - 1].x : W - 30;
    const s0 = Math.max(lastDoor + 16, W - 26);
    G.STALLS = Array.from({ length: clamp(set.stalls, 0, 12) }, (_, i) => +(s0 + i * 11).toFixed(1));
    G.ROAD_Y = H + 70; G.GATE_X = Math.max(W + 30, (G.STALLS.length ? G.STALLS[G.STALLS.length - 1] : s0) + 22);
    G.WX0 = -3; G.WY0 = -3; G.WX1 = G.GATE_X + 14; G.WY1 = H + 82;
    return G;
  }

  /* ---------- manual layout: rack rows, pick faces and reserve ---------- */
  function build(set) {
    const G = frame(set), NB = G.NB, Lr = G.levels - 1;
    const own = set.scenario === 'rows' ? fitRows(set) : null; let types = rowTypes(set, 2), nA = own ? Math.ceil(types.length / 2) : 1;
    if (!own) for (let a = 60; a >= 1; a--) { const t = rowTypes(set, 2 * a); if (rackWidth(t, a) <= G.W - 4) { nA = a; types = t; break; } }
    const wid = rackWidth(types, nA);
    let x = (G.W - wid) / 2;
    const lines = [], aisles = [], P = planOf(set);
    if (P) {   // rows where the drawing has them; an aisle is the space that the row on its west side, on its east side or on both is reached from
      nA = 0; P.rows.slice().sort((a, b) => a.x - b.x).forEach((r, j, R) => {
        const type = types[P.rows.indexOf(r)], w = DEPTH[type], q = lines[j - 1], open = r.face === -1 && q && q.side === 'W'; if (!open) nA++;
        const x0 = Math.min(r.x, G.W - 2 - w); lines.push({ i: j, type, deep: DEEP[type], x0, x1: x0 + w, aisle: nA, side: r.face === -1 ? 'E' : 'W', faceX: r.face === -1 ? x0 : x0 + w, runs: (r.runs || [[0, NB]]).map(([a, b]) => [clamp(a, 0, NB), clamp(b, 0, NB)]).filter(([a, b]) => b > a) });
      });
    } else types.forEach((type, j) => {
      if (j > 0) x += j % 2 ? AISLE : FLUE;
      const d = DEPTH[type], aisle = j === 0 ? 1 : j % 2 ? (j + 1) / 2 : j / 2 + 1, side = j === 0 || j % 2 === 0 ? 'W' : 'E';
      lines.push({ i: j, type, deep: DEEP[type], x0: x, x1: x + d, aisle, side, faceX: side === 'W' ? x + d : x, runs: [[0, NB]] });
      x += d;
    });
    // every aisle sits between its two faces
    for (let k = 1; k <= nA; k++) { const w = lines.find(l => l.aisle === k && l.side === 'W'), e = lines.find(l => l.aisle === k && l.side === 'E'); const x0 = w ? w.x1 : e.x0 - AISLE, x1 = e ? e.x0 : w.x1 + AISLE; aisles.push({ n: k, x0, x1, cx: (x0 + x1) / 2 }); }
    const posY = (bay, p) => p === 1 ? bay.y1 - BAY_W / 4 : bay.y0 + BAY_W / 4;
    const bays = [], pickLocs = [], slots = [], lanes = [];
    for (const L of lines) {
      for (const [r0, r1] of L.runs) for (let b = r0; b < r1; b++) {
        const y1 = G.RACK_Y1 - b * BAY_W, y0 = y1 - BAY_W, num = L.side === 'W' ? 2 * b + 1 : 2 * b + 2;
        const bay = { i: bays.length, line: L, b, num, code: `${pad2(L.aisle)}-${pad2(num)}`, x0: L.x0, x1: L.x1, y0, y1, type: L.type, ax: L.side === 'W' ? L.x1 + 2.8 : L.x0 - 2.8, ground: [null, null], slots: [], top: Lr };
        bays.push(bay);
        for (let p = 1; p <= 2; p++) {
          const loc = { i: pickLocs.length, bay, pos: p, level: 'A', x: bay.ax, y: posY(bay, p), aisle: L.aisle, b, code: `${bay.code}-A${p}`, deep: L.deep, sku: -1, qty: 0, cap: 0 };
          pickLocs.push(loc); bay.ground[p - 1] = loc;
        }
        for (let l = 1; l <= Lr; l++) for (let p = 1; p <= 2; p++) {
          const mk = (rear, k) => { const s = { i: slots.length, bay, lvl: l, pos: p, rear, k, front: null, back: null, lane: null, sku: -1, res: false }; slots.push(s); bay.slots.push(s); return s; };
          if (L.type === 'S') mk(false, 0);
          else if (L.type === 'D') { const f = mk(false, 0), r = mk(true, 1); r.front = f; f.back = r; }
          else { const ln = { i: lanes.length, bay, lvl: l, pos: p, depth: L.deep, slots: [], sku: -1, n: 0, res: false }; for (let k = 0; k < L.deep; k++) { const s = mk(k > 0, k); s.lane = ln; ln.slots.push(s); } lanes.push(ln); }
        }
      }
    }
    const byAisle = {}; aisles.forEach(a => byAisle[a.n] = []);
    for (const s of slots) byAisle[s.bay.line.aisle].push(s);
    G.pd = aisles.map(a => [{ x: a.cx - 2.3, y: G.RACK_Y1 + 4.2 }, { x: a.cx + 2.3, y: G.RACK_Y1 + 4.2 }]);
    const faceDepth = pickLocs.reduce((a, l) => a + l.deep, 0);
    const count = t => lines.filter(l => l.type === t).length;
    Object.assign(G, { set: { ...set }, auto: false, lines, aisles, bays, pickLocs, slots, lanes, byAisle, posY, width: P ? lines[lines.length - 1].x1 - lines[0].x0 : wid,
      stats: { aisles: nA, rows: lines.length, rowsS: count('S'), rowsD: count('D'), rowsT: count('T'), rowsQ: count('Q'), faces: pickLocs.length, reserve: slots.length, positions: slots.length + faceDepth, cut: own ? own.cut : 0,
        sqft: G.W * G.H, levels: G.levels, bays: NB } });
    return G;
  }

  /* ---------- AS/RS layout: crane aisles west, robot or goods-to-person cells east of them ---------- */
  function buildAsrs(set) {
    const G = frame({ ...set, wrappers: Math.min(2, set.wrappers || 1) }), DD = DEPTH.D, aw = 5.5, mod = DD * 2 + aw, cellsW = 72;
    const maxN = Math.max(2, Math.floor((G.W - 3 - cellsW + FLUE) / (mod + FLUE)));
    const n = clamp(set.cranes || 6, 1, maxN);
    const levels = clamp(Math.floor(((set.asrsHeight || set.clear) - 3) / (PITCH + 0.5)), 3, 20);
    const AS = { x0: 3, n, rack: DD, aisle: aw, flue: FLUE, y0: G.RACK_Y0 + 2, y1: G.RACK_Y1 - 10, levels, pitch: PITCH + 0.5, mod };
    AS.slots = Math.floor((AS.y1 - AS.y0) / 4.6); AS.sp = (AS.y1 - AS.y0) / AS.slots; AS.x1 = AS.x0 + n * mod + (n - 1) * FLUE;
    const CV = { pd: AS.y1 + 3.6, ret: AS.y1 + 11.3, sto: AS.y1 + 14.5, spine: AS.x1 + 22.7, back: AS.x1 + 19.4 };
    const CELL_X = { src: AS.x1 + 30.2, robot: AS.x1 + 42.2, build: AS.x1 + 54.2, acc: AS.x1 + 64.2 };
    const nCellMax = clamp(Math.floor((G.RACK_Y1 - 15 - (G.RACK_Y0 + 12)) / 24) + 1, 1, 10);   // cells 24 ft apart, four build positions each
    const CELL_Y = Array.from({ length: nCellMax }, (_, k) => G.RACK_Y1 - 15 - 24 * k);
    const Z = G.ZONES, wc = G.WRAP_C;
    const A = { AS, CV, CELL_X, CELL_Y, nCellMax, maxN,
      WRAP3: { x: wc, y: G.DOCK_Y0 + 8, r: 3.2 }, WIN3: { x: wc, y: G.DOCK_Y0 - 0.5 }, AMR_DROP: { x: wc + 5.5, y: G.DOCK_Y0 - 2.6 },
      DISP3: { x: Math.min(G.W - 8, CELL_X.acc + 16), y: G.DOCK_Y0 - 4.5 }, INF3: { x: Z.inb.x + Z.inb.w / 2, y: G.DOCK_Y0 + 27 }, QA3: { x: Z.inb.x + Z.inb.w / 2, y: G.DOCK_Y0 + 9 },
      SORT3: G.DOCK_Y0 + 1.8, SORT_X: wc + 9, LANE3: { top: G.DOCK_Y0 + 4.6, bot: G.DOCK_Y0 + 35 } };
    const aisles = [], racks = [], slots = [];
    for (let k = 0; k < n; k++) {
      const x0 = AS.x0 + k * (mod + FLUE), ax0 = x0 + DD, cx = ax0 + aw / 2;
      aisles.push({ n: k + 1, k, x0: ax0, x1: ax0 + aw, cx, rackW: [x0, ax0], rackE: [ax0 + aw, x0 + mod] });
      racks.push({ x0, x1: ax0 }, { x0: ax0 + aw, x1: x0 + mod });
      for (const side of ['W', 'E']) for (let j = 0; j < AS.slots; j++) for (let l = 0; l < levels; l++) {
        const y = AS.y1 - (j + 0.5) * AS.sp;
        const f = { i: slots.length, a: k, side, j, lvl: l, rear: false, y, pal: null, res: false }; slots.push(f);
        const r = { i: slots.length, a: k, side, j, lvl: l, rear: true, y, pal: null, res: false, front: f }; slots.push(r); f.back = r;
      }
    }
    const lines = [{ x0: AS.x0, x1: AS.x1 }, { x0: CV.back - 1.4, x1: CELL_X.build + 4.6 }];
    Object.assign(G, { set: { ...set }, auto: true, A, lines, racks, aisles, bays: [], pickLocs: [], slots, lanes: [], byAisle: {}, width: AS.x1 - AS.x0,
      stats: { aisles: n, rows: n * 2, cranes: n, faces: 0, reserve: slots.length, positions: slots.length, sqft: G.W * G.H, levels, maxCranes: maxN, maxCells: nCellMax, perAisle: AS.slots * levels * 4, height: set.asrsHeight || set.clear } });
    return G;
  }

  // Grid for walking and driving: walls, racks, offices, the wrapper; door openings let people reach the trailers.
  function grid(G) {
    const cols = Math.ceil(G.W / CELL), rows = Math.ceil((G.H + 46) / CELL), n = cols * rows, block = new Uint8Array(n);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x = (c + .5) * CELL, y = (r + .5) * CELL;
      if (y > G.H) { let b = true; for (const d of G.DOORS) if (Math.abs(x - d.x) <= 3.6 && y < G.H + 40) b = false; block[r * cols + c] = b ? 1 : 0; }
    }
    const rect = (x0, y0, x1, y1, pad = 0.45) => {
      for (let r = Math.max(0, Math.floor((y0 - pad) / CELL)); r <= Math.min(rows - 1, Math.floor((y1 + pad) / CELL)); r++)
        for (let c = Math.max(0, Math.floor((x0 - pad) / CELL)); c <= Math.min(cols - 1, Math.floor((x1 + pad) / CELL)); c++) {
          const x = (c + .5) * CELL, y = (r + .5) * CELL; if (x >= x0 - pad && x <= x1 + pad && y >= y0 - pad && y <= y1 + pad) block[r * cols + c] = 1;
        }
    };
    if (G.auto) { const A = G.A; rect(A.AS.x0, A.AS.y0, A.AS.x1, A.AS.y1 + 0.5); rect(A.CV.back - 1.4, A.CELL_Y[A.CELL_Y.length - 1] - 12, A.CELL_X.build + 4.6, A.CELL_Y[0] + 12); }
    else for (const ln of G.lines) for (const [a, b] of ln.runs) rect(ln.x0, G.RACK_Y1 - b * BAY_W, ln.x1, G.RACK_Y1 - a * BAY_W);
    rect(G.OFF.x0, G.OFF.y0, G.OFF.x1, G.OFF.y1);
    if (!G.auto) for (const w of G.WRAPPERS) rect(w.x - w.r, w.y - w.r, w.x + w.r, w.y + w.r, 0);
    return { cols, rows, block };
  }

  // Quick numbers for the scenario cards, without building everything twice.
  function preview(set) { const G = set.asrs ? buildAsrs(set) : build(set); return G.stats; }
  return { build, buildAsrs, grid, preview, rowTypes, fitRows, dockNeed, levelsFor, DEPTH, DEEP, BAY_W, CELL, RIG, AISLE };
})();
if (typeof module !== 'undefined') module.exports = WHS_SITE;
