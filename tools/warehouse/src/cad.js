/* Reads a warehouse drawing (AutoCAD DXF) and finds the building, the rack rows and the dock doors in it.
   read(bytes or text)  -> { layers, shapes, texts, unit }: the drawing as flat line work, blocks opened up
   find(drawing, how)   -> what it shows, in feet, turned so that the dock wall is at the bottom
   plan(found)          -> the settings and the rack plan the simulator runs on
   sample()             -> a drawing to try, or to copy the layers from
   Needs site.js.
   Only the open text format is read. DWG is a closed format: the page says how to save it as DXF. */
const WHS_CAD = (() => {
  const MAX = 300000, DEG = Math.PI / 180;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, sum = L => L.reduce((a, b) => a + b, 0);
  class CadError extends Error { constructor(code, message, fix) { super(message); this.code = code; this.fix = fix; } }

  /* ---------- the file ---------- */
  const UNITS = { in: [1 / 12, 'inches'], ft: [1, 'feet'], mm: [1 / 304.8, 'millimeters'], cm: [1 / 30.48, 'centimeters'], m: [1 / 0.3048, 'meters'] };
  const INSUNITS = { 1: 'in', 2: 'ft', 4: 'mm', 5: 'cm', 6: 'm' };
  const DWG = { AC1012: 'R13', AC1014: 'R14', AC1015: '2000', AC1018: '2004', AC1021: '2007', AC1024: '2010', AC1027: '2013', AC1032: '2018' };
  function text(data) {
    if (typeof data === 'string') return data;
    const b = new Uint8Array(data), head = String.fromCharCode(...b.slice(0, 22));
    if (/^AC1\d\d\d/.test(head)) throw new CadError('dwg', `This is a DWG file (AutoCAD ${DWG[head.slice(0, 6)] || 'format'}).`, 'DWG is a closed format that a web page cannot read. In AutoCAD choose Save As and pick "AutoCAD DXF", or type DXFOUT, then drop the DXF here.');
    if (/^AutoCAD Binary DXF/.test(head)) throw new CadError('binary', 'This is a binary DXF.', 'Save it again as a normal (ASCII) DXF: in the Save As window choose Tools, Options, DXF Options, ASCII.');
    if (/^%PDF/.test(head)) throw new CadError('pdf', 'This is a PDF, not a drawing file.', 'Ask for the drawing itself and save it as DXF.');
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { return new TextDecoder('windows-1252').decode(b); }
  }
  const plain = s => String(s).replace(/\\U\+([0-9A-Fa-f]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  const words = s => plain(s).replace(/\\[Pp~]/g, ' ').replace(/\\[ACcFfHhQTW][^;]*;/g, '').replace(/[{}]/g, '').replace(/\\([\\{}])/g, '$1').replace(/%%[cdpCDP]/g, '').replace(/\s+/g, ' ').trim();

  // group codes and values, one pair at a time
  function tokens(src) {
    const L = src.split(/\r\n|\r|\n/), C = [], V = []; for (let i = 0; i + 1 < L.length; i += 2) { const c = parseInt(L[i], 10); if (Number.isNaN(c)) { if (!L[i].trim() && i > L.length - 4) break; throw new CadError('damaged', `The file is damaged near line ${i + 1}.`, 'Save the drawing as DXF again.'); } C.push(c); V.push(L[i + 1]); }
    return { C, V, n: C.length };
  }
  function read(data) {
    const src = text(data); if (!/^\s*(0|999)\s*[\r\n]/.test(src) || !/SECTION/.test(src.slice(0, 20000))) throw new CadError('notdxf', 'This does not look like a DXF file.', 'In AutoCAD choose Save As and pick "AutoCAD DXF".');
    const { C, V, n } = tokens(src), head = {}, layers = new Map(), blocks = new Map(); let i = 0, top = [];
    const layer = name => { let l = layers.get(name); if (!l) layers.set(name, l = { name, off: false, n: 0 }); return l; };
    // one entity: its type and every group code that follows
    const entity = () => { const e = { type: V[i].trim(), g: [] }; i++; while (i < n && C[i] !== 0) { e.g.push([C[i], V[i]]); i++; } return e; };
    const val = (e, c) => { for (const g of e.g) if (g[0] === c) return g[1]; return null; }, num = (e, c, or = 0) => { const v = parseFloat(val(e, c)); return Math.abs(v) < 1e12 ? v : or; };
    const poly = [];
    function list(end) {   // the entities up to the end of a section or block
      const out = []; let open = null;
      while (i < n) {
        const t = V[i].trim(); if (C[i] !== 0) { i++; continue; } if (end.includes(t)) break; const e = entity(); if (out.length > MAX) throw new CadError('big', 'The drawing has too many parts.', 'Save only the floor plan: type WBLOCK in AutoCAD and pick the building.');
        if (t === 'POLYLINE') { open = { type: 'POLYLINE', g: e.g, pts: [] }; out.push(open); continue; }
        if (t === 'VERTEX') { if (open) open.pts.push([num(e, 10), num(e, 20), num(e, 42)]); continue; }
        if (t === 'SEQEND') { open = null; continue; }
        if (t === 'LWPOLYLINE') { e.pts = []; for (const [c, v] of e.g) { if (c === 10) e.pts.push([parseFloat(v) || 0, 0, 0]); else if (c === 20 && e.pts.length) e.pts.at(-1)[1] = parseFloat(v) || 0; else if (c === 42 && e.pts.length) e.pts.at(-1)[2] = parseFloat(v) || 0; } }
        out.push(e);
      }
      return out;
    }
    while (i < n) {
      if (C[i] !== 0 || V[i].trim() !== 'SECTION') { i++; continue; } i++; const name = (C[i] === 2 ? V[i] : '').trim(); i++;
      if (name === 'HEADER') { let k = ''; while (i < n && C[i] !== 0) { if (C[i] === 9) k = V[i].trim(); else if (!(k in head)) head[k] = V[i].trim(); i++; } }
      else if (name === 'TABLES') { while (i < n && !(C[i] === 0 && V[i].trim() === 'ENDSEC')) { if (C[i] === 0 && V[i].trim() === 'LAYER') { const e = entity(), l = layer(plain(val(e, 2) || '0')); l.off = num(e, 62, 7) < 0 || (num(e, 70) & 1) === 1; } else i++; } }
      else if (name === 'BLOCKS') { while (i < n && !(C[i] === 0 && V[i].trim() === 'ENDSEC')) { if (C[i] === 0 && V[i].trim() === 'BLOCK') { const e = entity(), k = plain(val(e, 2) || ''); blocks.set(k, { name: k, x: num(e, 10), y: num(e, 20), list: list(['ENDBLK', 'ENDSEC']) }); } else i++; } }
      else if (name === 'ENTITIES') top = top.concat(list(['ENDSEC']));
    }
    /* open up the blocks into flat shapes in drawing units; m is [a b c d e f]: x' = ax + cy + e, y' = bx + dy + f */
    const shapes = [], texts = [], mul = (p, q) => [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3], p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5]], at = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
    let count = 0;
    const add = (m, lay, path, pts, closed) => { if (++count > MAX) throw new CadError('big', 'The drawing has too many parts.', 'Save only the floor plan: type WBLOCK in AutoCAD and pick the building.'); const P = pts.map(p => at(m, p[0], p[1])).filter(p => Math.abs(p[0]) < 1e12 && Math.abs(p[1]) < 1e12); if (P.length < 2) return; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of P) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } layer(lay).n++; shapes.push({ layer: lay, path, pts: P, closed, x0, y0, x1, y1 }); };
    const arc = (cx, cy, r, a0, a1, k = 24) => { const all = 2 * Math.PI; a1 = a0 + (((a1 - a0) % all + all) % all || all); const s = Math.max(2, Math.ceil((a1 - a0) / (2 * Math.PI) * k)); return Array.from({ length: s + 1 }, (_, j) => { const a = a0 + (a1 - a0) * j / s; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; }); };
    const bulged = (P, closed) => { const out = []; for (let k = 0; k < P.length; k++) { const p = P[k], q = P[(k + 1) % P.length]; out.push(p); if (p[2] && (closed || k < P.length - 1)) { const t = 4 * Math.atan(p[2]), dx = q[0] - p[0], dy = q[1] - p[1], c = Math.hypot(dx, dy); if (c > 0) { const r = c / 2 / Math.sin(t / 2), h = r * Math.cos(t / 2), mx = (p[0] + q[0]) / 2 - dy / c * h, my = (p[1] + q[1]) / 2 + dx / c * h, a0 = Math.atan2(p[1] - my, p[0] - mx); for (let j = 1; j < 6; j++) out.push([mx + Math.abs(r) * Math.cos(a0 + t * j / 6), my + Math.abs(r) * Math.sin(a0 + t * j / 6)]); } } } return out; };
    function walk(L, m0, path, inLayer, deep) {
      for (const e of L) {
        if (num(e, 67) === 1 && !deep) continue;   // paper space: title blocks and sheets
        if (num(e, 60) === 1) continue; let lay = plain(val(e, 8) || '0'); if (lay === '0' && inLayer) lay = inLayer; const l = layer(lay); if (l.off) continue;
        const m = num(e, 230, 1) < 0 ? mul(m0, [-1, 0, 0, 1, 0, 0]) : m0;   // drawn from below: mirrored
        switch (e.type) {
          case 'LINE': add(m0, lay, path, [[num(e, 10), num(e, 20)], [num(e, 11), num(e, 21)]], false); break;
          case 'LWPOLYLINE': case 'POLYLINE': { if (e.type === 'POLYLINE' && num(e, 70) & (16 | 64)) break; const closed = (num(e, 70) & 1) === 1; if (e.pts.length > 1) add(m, lay, path, bulged(e.pts, closed), closed); break; }
          case 'CIRCLE': add(m, lay, path, arc(num(e, 10), num(e, 20), num(e, 40), 0, 2 * Math.PI), true); break;
          case 'ARC': add(m, lay, path, arc(num(e, 10), num(e, 20), num(e, 40), num(e, 50) * DEG, num(e, 51) * DEG), false); break;
          case 'SOLID': case 'TRACE': case '3DFACE': { const P = [[10, 20], [11, 21], [13, 23], [12, 22]].filter(([a]) => val(e, a) != null).map(([a, b]) => [num(e, a), num(e, b)]); if (e.type === '3DFACE') [P[2], P[3]] = [P[3], P[2]]; add(m, lay, path, P.filter(Boolean), true); break; }
          case 'TEXT': case 'MTEXT': case 'ATTRIB': { const s = words((e.type === 'MTEXT' ? e.g.filter(g => g[0] === 3).map(g => g[1]).join('') : '') + (val(e, 1) || '')); if (s && texts.length < 20000) { const [x, y] = at(m, num(e, 10), num(e, 20)); texts.push({ layer: lay, path, s: s.slice(0, 120), x, y, h: num(e, 40, 1) * Math.hypot(m[0], m[1]) }); } break; }
          case 'INSERT': {
            const k = plain(val(e, 2) || ''), B = blocks.get(k); if (!B || deep > 12 || path.includes(k)) break; const sx = num(e, 41, 1) || 1, sy = num(e, 42, 1) || 1, a = num(e, 50) * DEG, c = Math.cos(a), s = Math.sin(a), nc = clamp(num(e, 70, 1), 1, 2000), nr = clamp(num(e, 71, 1), 1, 2000), dc = num(e, 44), dr = num(e, 45);
            for (let r = 0; r < nr; r++) for (let q = 0; q < nc; q++) { const ox = q * dc, oy = r * dr, x = num(e, 10) + ox * c - oy * s, y = num(e, 20) + ox * s + oy * c; walk(B.list, mul(m, mul([c * sx, s * sx, -s * sy, c * sy, x, y], [1, 0, 0, 1, -B.x, -B.y])), [...path, k], lay, deep + 1); }
          }
        }
      }
    }
    walk(top, [1, 0, 0, 1, 0, 0], [], '', 0);
    if (!shapes.length) throw new CadError('empty', 'There is nothing to read in the model space of this drawing.', 'Draw the floor plan in model space, not on a layout sheet, and make sure its layers are switched on.');
    return { shapes, texts, layers: [...layers.values()].filter(l => l.n), unit: INSUNITS[+head.$INSUNITS] || null, metric: head.$MEASUREMENT === '1' };
  }

  /* ---------- what the drawing shows ---------- */
  const ROLE = [   // the first that fits a layer's or a block's name
    ['skip', /title|border|sheet|viewport|defpoints|dimension|\bdims?\b|anno|note|hatch|grid|column|\bcol\b|sprinkler|light|electric|hvac|duct|plumb|parking|landscap|property|topo|contour|north|legend|elevation|section/i],
    ['skip', /man.?door|personnel|pedestrian|egress|exit|window|door.?swing/i],
    ['door', /dock|overhead|\bohd?\b|levell?er|roll.?up|truck.?door|\bdoors?\b|loading|receiving.?door|shipping.?door/i],
    ['rack', /rack|racking|shel(f|v)|storage|pallet|upright|beam|selective|deep|\bbays?\b/i],
    ['wall', /wall|building|\bbldg|outline|perimeter|exterior|envelope|shell|footprint|facade/i],
  ];
  const roleOf = name => { const s = String(name).replace(/[_\-.$|]+/g, ' '); for (const [r, re] of ROLE) if (re.test(s)) return r; return null; };
  const DEPTH = [3.67, 7.33, 11, 14.67], FLUE = 0.5, TWO = 1.6;   // rack depth by pallets deep, as in site.js; TWO: feet between two back-to-back racks (the flue) that still count as one block

  // how: { unit, roles: { layer: role }, side: 'bottom' | 'top' | 'left' | 'right' }, whatever the person set by hand
  function find(dr, how = {}) {
    const roles = {}, notes = [], say = (code, s) => notes.push({ code, s });
    for (const l of dr.layers) roles[l.name] = (how.roles && how.roles[l.name]) || roleOf(l.name) || '';
    // a block with a telling name counts even when its layer says nothing
    const seen = new Map(), role = s => { if (how.roles && how.roles[s.layer]) return roles[s.layer]; const k = s.path.join('/') + '|' + s.layer; let r = seen.get(k); if (r === undefined) { r = ''; for (const b of s.path) r = roleOf(b) || r; if (r === 'skip' || !r) r = roles[s.layer] || r; seen.set(k, r); } return r; };
    const by = { wall: [], rack: [], door: [], '': [] }; for (const s of dr.shapes) { const r = role(s); if (by[r]) by[r].push(s); }
    const box = L => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const s of L) { if (s.x0 < x0) x0 = s.x0; if (s.y0 < y0) y0 = s.y0; if (s.x1 > x1) x1 = s.x1; if (s.y1 > y1) y1 = s.y1; } return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 }; };
    const area = P => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a / 2); };
    /* the building: the largest closed outline on a wall layer, else the box around the walls, else the largest closed outline around the racks */
    const shut = s => s.closed || (s.pts.length > 3 && Math.hypot(s.pts[0][0] - s.pts.at(-1)[0], s.pts[0][1] - s.pts.at(-1)[1]) < 1e-6 * (Math.abs(s.x1 - s.x0) + 1)), big = L => L.filter(shut).sort((a, b) => area(b.pts) - area(a.pts))[0];
    const RB = by.rack.length ? box(by.rack) : null, holds = b => !RB || (b.x0 <= RB.x0 + 0.02 * b.w && b.x1 >= RB.x1 - 0.02 * b.w && b.y0 <= RB.y0 + 0.02 * b.h && b.y1 >= RB.y1 - 0.02 * b.h);
    let B = null, fill = 1; const o = big(by.wall); if (o && holds(box([o]))) { B = box([o]); fill = area(o.pts) / (B.w * B.h); } else if (by.wall.length) { const r = RB ? 2 * Math.max(RB.w, RB.h) : 0, L = RB ? by.wall.filter(s => s.x1 > RB.x0 - r && s.x0 < RB.x1 + r && s.y1 > RB.y0 - r && s.y0 < RB.y1 + r) : by.wall; if (L.length) B = box(L); }
    if (!B || !(B.w > 0 && B.h > 0)) { const q = by[''].filter(s => shut(s) && holds(box([s]))).sort((a, b) => area(b.pts) - area(a.pts))[0]; if (q) { B = box([q]); fill = area(q.pts) / (B.w * B.h); say('outline', `No layer is named after the walls, so the largest closed outline is taken as the building (layer ${q.layer}).`); } }
    if (!B || !(B.w > 0 && B.h > 0)) { if (!RB) throw new CadError('nothing', 'No building or racks were found in this drawing.', 'Put the outer walls, the racks and the dock doors on layers of their own, with names such as WALLS, RACKS and DOCK-DOORS, or say below what each layer is.'); B = { ...RB }; const p = 0.06 * Math.max(B.w, B.h); B = { x0: B.x0 - p, y0: B.y0 - p, x1: B.x1 + p, y1: B.y1 + p, w: B.w + 2 * p, h: B.h + 2 * p }; say('nowalls', 'No walls were found, so the building is drawn around the racks.'); }
    /* units: from the file, or the one that makes a building of a sensible size */
    let unit = how.unit || dr.unit; const long = u => Math.max(B.w, B.h) * UNITS[u][0], fits = u => long(u) >= 60 && long(u) <= 3000, thin = by.rack.filter(shut).map(s => Math.min(s.x1 - s.x0, s.y1 - s.y0)).filter(v => v > 0).sort((a, b) => a - b), rack = thin[thin.length >> 1];
    if (!unit || (!how.unit && !fits(unit))) {
      const odd = (v, L) => Math.min(...L.map(x => Math.abs(Math.log(v / x)))), was = unit; unit = Object.keys(UNITS).filter(fits).sort((a, b) => { const o = u => odd(long(u), [400]) + (rack ? 3 * odd(rack * UNITS[u][0], [3.67, 7.33]) : 0); return o(a) - o(b); })[0] || unit || 'ft';
      if (was && was !== unit) say('unit', `The file says ${UNITS[was][1]}, which would make the building ${Math.round(long(was)).toLocaleString('en-US')} ft long. It is read as ${UNITS[unit][1]}.`); else if (!was) say('unit', `The file does not name its unit. It is read as ${UNITS[unit][1]}, which gives the building${rack ? ' and the racks' : ''} a normal size.`);
    }
    if (long(unit) > 3000) throw new CadError('size', `Read as ${UNITS[unit][1]}, the building is ${Math.round(long(unit)).toLocaleString('en-US')} ft long.`, 'Choose another unit below, or remove parts of the drawing that lie far away from the building.');
    const F = UNITS[unit][0], ft = s => ({ x0: (s.x0 - B.x0) * F, y0: (s.y0 - B.y0) * F, x1: (s.x1 - B.x0) * F, y1: (s.y1 - B.y0) * F, layer: s.layer, path: s.path });
    const W0 = B.w * F, H0 = B.h * F; if (fill < 0.93) say('shape', `The building is not a plain rectangle: it covers ${Math.round(100 * fill)}% of the rectangle around it. The simulator uses the whole rectangle, ${Math.round(W0)} × ${Math.round(H0)} ft.`);

    /* dock doors: marks on a door layer near a wall, one per 7 to 16 ft of wall */
    const near = Math.max(8, 0.03 * Math.min(W0, H0)), labels = dr.texts.map(t => ({ s: t.s, x: (t.x - B.x0) * F, y: (t.y - B.y0) * F })), marks = { bottom: [], top: [], left: [], right: [] };
    for (const s of by.door.map(ft)) {
      const cx = (s.x0 + s.x1) / 2, cy = (s.y0 + s.y1) / 2, w = s.x1 - s.x0, h = s.y1 - s.y0; if (Math.max(w, h) > 80) continue;
      const d = { bottom: Math.min(Math.abs(s.y0), Math.abs(s.y1)), top: Math.min(Math.abs(H0 - s.y0), Math.abs(H0 - s.y1)), left: Math.min(Math.abs(s.x0), Math.abs(s.x1)), right: Math.min(Math.abs(W0 - s.x0), Math.abs(W0 - s.x1)) }, side = Object.keys(d).sort((a, b) => d[a] - d[b])[0];
      if (d[side] <= near) { const along = side === 'bottom' || side === 'top'; marks[side].push({ a0: along ? s.x0 : s.y0, a1: along ? s.x1 : s.y1, s }); }
    }
    const hint = s => { const t = [s.layer, ...s.path].join(' '); return /receiv|inbound|\bin\b/i.test(t.replace(/[_\-]+/g, ' ')) ? 'in' : /ship|outbound|\bout\b/i.test(t.replace(/[_\-]+/g, ' ')) ? 'out' : null; }, sides = {};
    for (const k in marks) {   // the parts of one door (frame, leveler, bumper, swing) become one
      const M = marks[k].filter(m => m.a1 - m.a0 < 20).sort((a, b) => a.a0 - b.a0), G = []; for (const m of M) { const g = G.at(-1); if (g && (m.a0 + m.a1) / 2 < g.a1 + 0.5 && Math.max(m.a1, g.a1) - Math.min(m.a0, g.a0) < 14.5) { g.a0 = Math.min(g.a0, m.a0); g.a1 = Math.max(g.a1, m.a1); g.L.push(m.s); } else G.push({ a0: m.a0, a1: m.a1, L: [m.s] }); }
      sides[k] = G.filter(g => g.a1 - g.a0 >= 5.5).map(g => ({ at: (g.a0 + g.a1) / 2, w: g.a1 - g.a0, kind: g.L.map(hint).find(Boolean) || null }));
    }
    const nDoors = k => sides[k].length, best = Object.keys(sides).sort((a, b) => nDoors(b) - nDoors(a))[0], side = how.side || (nDoors(best) ? best : 'bottom'); if (!nDoors(best)) say('nodoors', 'No dock doors were found. The bottom wall is taken as the dock; choose another below, and set the number of doors yourself.');
    const other = Object.keys(sides).filter(k => k !== side && nDoors(k)); if (other.length) say('sides', `${sum(other.map(nDoors))} more dock door${sum(other.map(nDoors)) > 1 ? 's are' : ' is'} on ${other.length > 1 ? 'other walls' : 'another wall'}. The simulator has one dock wall, so all doors are put there.`);

    /* turned so that the dock wall is at the bottom: u runs along it from the left, v away from it */
    const turn = { bottom: b => [b.x0, b.y0, b.x1, b.y1], top: b => [W0 - b.x1, H0 - b.y1, W0 - b.x0, H0 - b.y0], left: b => [H0 - b.y1, b.x0, H0 - b.y0, b.x1], right: b => [b.y0, W0 - b.x1, b.y1, W0 - b.x0] }[side], flat = side === 'bottom' || side === 'top', W = flat ? W0 : H0, H = flat ? H0 : W0;
    const T = s => { const [u0, v0, u1, v1] = turn(s); return { u0, v0, u1, v1 }; }, U = a => side === 'bottom' ? a : side === 'top' ? W0 - a : side === 'left' ? H0 - a : a, spot = t => { const q = T({ x0: t.x, y0: t.y, x1: t.x, y1: t.y }); return { s: t.s, u: q.u0, v: q.v0 }; };
    const says = labels.map(spot), inT = says.filter(t => /receiv|inbound/i.test(t.s)), outT = says.filter(t => /shipp|outbound/i.test(t.s) && !/receiv/i.test(t.s)), close = (L, u) => Math.min(...L.map(t => Math.abs(t.u - u) + 0.2 * t.v), Infinity);
    let doors = sides[side].map(d => ({ u: U(d.at), w: d.w, kind: d.kind })).sort((a, b) => a.u - b.u);
    for (const k of other) for (const d of sides[k]) doors.push({ u: null, w: d.w, kind: d.kind });
    const told = doors.some(d => d.kind) || (inT.length && outT.length); if (told) doors.forEach(d => { if (!d.kind) d.kind = d.u != null && inT.length && outT.length ? (close(inT, d.u) < close(outT, d.u) ? 'in' : 'out') : doors.some(q => q.kind === 'in') ? 'out' : 'in'; }); else if (doors.length) { const k = Math.max(1, Math.round(doors.length * 0.4)); doors.forEach((d, i) => { d.kind = i < k ? 'in' : 'out'; }); if (doors.length > 1) say('kinds', `Nothing in the drawing says which doors receive and which ship: ${k} of ${doors.length} are taken for receiving. You can change that.`); }

    /* racks: footprints of a plausible size, joined into blocks between the aisles */
    const parts = by.rack.map(s => T(ft(s))).filter(r => { const w = r.u1 - r.u0, h = r.v1 - r.v0; return Math.max(w, h) >= 2.5 && Math.min(w, h) <= 36 && r.u0 > -3 && r.v0 > -3 && r.u1 < W + 3 && r.v1 < H + 3; });
    let turned = false; const rows = [], blocks = [];
    if (parts.length) {
      const solid = joined(parts, 0.75), away = sum(solid.map(b => b.v1 - b.v0 > b.u1 - b.u0 ? (b.v1 - b.v0) * (b.u1 - b.u0) : 0)), along = sum(solid.map(b => b.v1 - b.v0 > b.u1 - b.u0 ? 0 : (b.v1 - b.v0) * (b.u1 - b.u0)));
      turned = along > away; const S = solid.filter(b => (b.v1 - b.v0 > b.u1 - b.u0) !== turned && Math.max(b.v1 - b.v0, b.u1 - b.u0) >= 14).map(b => turned ? { a0: b.v0, a1: b.v1, l0: b.u0, l1: b.u1 } : { a0: b.u0, a1: b.u1, l0: b.v0, l1: b.v1 });
      // racks in line with each other, on both sides of a cross-aisle, are one row; racks a flue apart are one block
      S.sort((p, q) => p.a0 - q.a0); for (const s of S) { const b = blocks.find(b => s.a0 < b.a1 + TWO && s.a1 > b.a0 - TWO); if (b) { b.a0 = Math.min(b.a0, s.a0); b.a1 = Math.max(b.a1, s.a1); b.segs.push([s.l0, s.l1]); } else blocks.push({ a0: s.a0, a1: s.a1, segs: [[s.l0, s.l1]] }); }
      blocks.sort((p, q) => p.a0 - q.a0); const span = turned ? H : W, n = blocks.length, of = w => clamp(Math.round(w / 3.95), 1, 4);
      // where the drawing shows the flue between two racks standing back to back, that is where the block parts
      const cuts = blocks.map(() => []); for (const r of parts) { const [a, b, p, q] = turned ? [r.v0, r.v1, r.u0, r.u1] : [r.u0, r.u1, r.v0, r.v1], k = blocks.findIndex(o => a > o.a0 - 0.1 && b < o.a1 + 0.1); if (k >= 0) cuts[k].push([a, b, p, q]); }
      blocks.forEach((b, i) => {
        const L = merged(cuts[i].filter(([a, z]) => z - a > 0.5), 0.12), half = L.length === 2 && L[0][1] - L[0][0] > 2 && L[1][1] - L[1][0] > 2; b.deep = clamp(Math.round((b.a1 - b.a0) / 4.05), 1, 8);
        b.half = half ? [of(L[0][1] - L[0][0]), of(L[1][1] - L[1][0]), (L[0][1] + L[1][0]) / 2] : b.deep > 1 ? [Math.min(4, Math.ceil(b.deep / 2)), Math.min(4, Math.floor(b.deep / 2)), (b.a0 + b.a1) / 2] : null; b.flue = half;
        // each of the two racks keeps its own length
        if (half) b.own = [-1, 1].map(e => { const S = merged(cuts[i].filter(([a, z]) => ((a + z) / 2 - b.half[2]) * e > 0).map(([, , p, q]) => [p, q]), 1.5).filter(([p, q]) => q - p > 6); return S.length ? S : null; });
      });
      blocks.forEach((b, i) => {
        // the last rack before a wall is reached from the far side too only if an aisle fits there and it is deeper than the racks across its own aisle
        const west = i > 0 || b.a0 >= 8, east = i < n - 1 || span - b.a1 >= 8, q = i ? blocks[i - 1] : blocks[1], across = q ? q.half ? q.half[i ? 1 : 0] : q.deep : 0, end = (i === 0 || i === n - 1) && n > 1 && !b.flue && b.deep <= across;
        const segs = merged(b.segs, 1.5), mid = (b.a0 + b.a1) / 2, d = Math.min(4, b.deep);
        if (b.half && west && east && !end) { const [l, r, x] = b.half; const own = b.own || []; rows.push({ x: x - FLUE / 2 - DEPTH[l - 1], deep: l, face: -1, segs: own[0] || segs }, { x: x + FLUE / 2, deep: r, face: 1, segs: own[1] || segs }); } else rows.push({ x: mid - DEPTH[d - 1] / 2, deep: d, face: end ? (i ? -1 : 1) : east ? 1 : -1, segs });
      });
    }
    if (!rows.length) say('noracks', by.rack.length ? 'The rack layer holds no rows of a normal size.' : 'No racks were found: no layer or block has a name such as RACK or STORAGE. Choose the layer below, or set the racks yourself.');
    const tall = dr.texts.map(t => { const m = /(clear|clr)\D{0,22}?(\d{2})(?:\s*(?:'|ft|feet|-0))|(\d{2})\s*(?:'|ft|feet)[^a-z]{0,6}(?:clear|clr)/i.exec(t.s), mm = /(clear|clr)\D{0,22}?(\d{1,2}(?:\.\d+)?)\s*m\b/i.exec(t.s); return m ? +(m[2] || m[3]) : mm ? mm[2] / 0.3048 : 0; }).find(v => v >= 16 && v <= 60) || null;
    return { unit, side, W, H, doors, rows, turned, tall, notes, roles, fill, inside: { B, F, W0, H0 }, layers: dr.layers, found: { wall: by.wall.length, rack: by.rack.length, door: by.door.length } };
  }
  // overlapping or touching boxes become one, gap by gap: a sweep over a coarse grid keeps thousands of bays quick
  function joined(L, gap) {
    const N = L.length, up = Int32Array.from({ length: N }, (_, i) => i), root = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, C = 12, cells = new Map();
    L.forEach((b, i) => { for (let x = Math.floor((b.u0 - gap) / C); x <= Math.floor((b.u1 + gap) / C); x++) for (let y = Math.floor((b.v0 - gap) / C); y <= Math.floor((b.v1 + gap) / C); y++) { const k = x * 100003 + y; let c = cells.get(k); if (!c) cells.set(k, c = []); if (c.length < 400) c.push(i); else if (!c.full) c.full = true; } });
    for (const c of cells.values()) for (let p = 0; p < c.length; p++) for (let q = p + 1; q < c.length; q++) { const a = L[c[p]], b = L[c[q]]; if (a.u0 <= b.u1 + gap && b.u0 <= a.u1 + gap && a.v0 <= b.v1 + gap && b.v0 <= a.v1 + gap) { const s = root(c[p]), t = root(c[q]); if (s !== t) up[s] = t; } }
    const G = new Map(); L.forEach((b, i) => { const r = root(i), g = G.get(r); if (g) { g.u0 = Math.min(g.u0, b.u0); g.v0 = Math.min(g.v0, b.v0); g.u1 = Math.max(g.u1, b.u1); g.v1 = Math.max(g.v1, b.v1); } else G.set(r, { ...b }); }); return [...G.values()];
  }
  const merged = (S, tol) => { const out = []; for (const [a, b] of S.slice().sort((p, q) => p[0] - q[0])) { const l = out.at(-1); if (l && a <= l[1] + tol) l[1] = Math.max(l[1], b); else out.push([a, b]); } return out; };

  /* ---------- the settings the simulator runs on ---------- */
  const BAY = 8.5, ZONE = 53, FRONT = 66, REAR = 10, MINA = 8;   // feet: a rack bay, the staging strip, that strip and the front cross-aisle, the rear cross-aisle, the narrowest aisle a reach truck turns in
  const n1 = (v, w) => `${v} ${w}${v === 1 ? '' : 's'}`, ftOf = v => `${Math.round(v).toLocaleString('en-US')} ft`;
  function plan(f) {
    const notes = f.notes.slice(), say = (code, s) => notes.push({ code, s }), set = {}, avg = L => sum(L) / L.length;
    let W = Math.round(f.W); const H = Math.round(f.H), ins = f.doors.filter(d => d.kind === 'in'), outs = f.doors.filter(d => d.kind === 'out'), uI = ins.filter(d => d.u != null).map(d => d.u), uO = outs.filter(d => d.u != null).map(d => d.u);
    const flip = uI.length && uO.length ? avg(uI) > avg(uO) : false; if (flip) say('mirror', 'Receiving is on the right in your drawing. The simulator always receives on the left, so it shows the building mirrored. All distances stay the same.');
    const width = clamp(W, 220, 800), off = Math.max(0, (width - W) / 2), X = u => (flip ? f.W - u : u) + off;
    if (W < 220) say('small', `The building is ${ftOf(W)} wide. The simulator needs 220 ft for a dock with receiving, offices, wrapping and shipping side by side, so it is shown wider.`); if (W > 800) say('large', `The building is ${ftOf(W)} wide and the simulator goes up to 800 ft: only the first 800 ft from the receiving side are used.`);
    Object.assign(set, { width, depth: clamp(H, 180, 480) }); if (f.tall) set.clear = clamp(Math.round(f.tall), 20, 40);
    if (ins.length || outs.length) { set.nIn = clamp(ins.length, 1, 14); set.nOut = clamp(outs.length, 1, 20); if (ins.length > 14 || outs.length > 20) say('many', `The drawing has ${ins.length} receiving and ${outs.length} shipping doors. The simulator goes up to 14 and 20.`); }
    const need = Math.round(WHS_SITE.dockNeed({ nIn: 3, nOut: 4, ...set, nLanes: 6 }).need); if (need > width) say('wider', `${n1(set.nIn || 3, 'receiving door')} and ${n1(set.nOut || 4, 'shipping door')} with their staging lanes need ${need} ft of dock wall, so the building is shown ${need} ft wide instead of ${width} ft.`);
    if (!f.rows.length) return { set, notes, rows: null };
    const len = r => r.segs.reduce((a, [p, q]) => a + q - p, 0), v0 = Math.min(...f.rows.map(r => r.segs[0][0])), v1 = Math.max(...f.rows.map(r => r.segs.at(-1)[1])), bays = clamp(Math.round((v1 - v0) / BAY), 3, 60);
    let rows = f.rows.map(r => ({ x: +(flip ? width - r.x - off - DEPTH[r.deep - 1] : r.x + off).toFixed(2), deep: r.deep, face: flip ? -r.face : r.face, runs: r.segs.map(([p, q]) => [clamp(Math.round((p - v0) / BAY), 0, bays), clamp(Math.round((q - v0) / BAY), 0, bays)]).filter(([p, q]) => q > p) })).filter(r => r.runs.length && r.x >= 0 && r.x + DEPTH[r.deep - 1] <= width).sort((a, b) => a.x - b.x);
    rows.forEach(r => { r.x = clamp(r.x, 2, width - 2 - DEPTH[r.deep - 1]); });
    const aisles = []; rows.forEach((r, i) => { const q = rows[i + 1]; if (q && (r.face === 1 || q.face === -1)) aisles.push(q.x - r.x - DEPTH[r.deep - 1]); }); const tight = aisles.length ? Math.min(...aisles) : 99, count = d => f.rows.filter(r => r.deep === d);
    // racks along the dock, or aisles for narrow-aisle trucks: keep the number of pallets, not the places
    if (f.turned || tight < MINA) {
      const L = Math.max(1, Math.floor((set.depth - ZONE - 13 - REAR) / BAY)) * BAY, S = sum(f.rows.filter(r => r.deep === 1).map(len)), D2 = sum(f.rows.filter(r => r.deep > 1).map(r => len(r) * r.deep / 2)); Object.assign(set, { scenario: 'rows', rowsS: Math.round(S / L), rowsD: Math.round(D2 / L) }); if (set.rowsS + set.rowsD < 2) set.rowsS = 2 - set.rowsD;
      say(f.turned ? 'along' : 'narrow', f.turned ? 'The rack rows in the drawing run along the dock wall. In the simulator they run away from it, so it gets the same length of racking in rows that way, not the same places.' : `The narrowest aisle is ${tight.toFixed(1)} ft, which is for narrow-aisle trucks. The simulator drives reach trucks, which need about ${MINA} ft or more, so the racks are set with 10.5 ft aisles, as many rows as fit.`);
    } else {
      const front = Math.max(FRONT, v0), rear = Math.max(REAR, H - v1), deeper = front + bays * BAY + rear - H; if (deeper > 5) say('deeper', `The simulator keeps ${FRONT} ft between the dock wall and the racks for staging, offices and the front aisle, and ${REAR} ft behind the racks. Your drawing has ${ftOf(v0)} and ${ftOf(Math.max(0, H - v1))}, so the building is shown ${ftOf(deeper)} deeper, with all its racks.`);
      const L = [...ins, ...outs].filter(d => d.u != null), D = L.length === ins.length + outs.length && uI.length === set.nIn && uO.length === set.nOut && Math.max(...L.filter(d => d.kind === 'in').map(d => X(d.u))) < Math.min(...L.filter(d => d.kind === 'out').map(d => X(d.u))) ? L.map(d => [+X(d.u).toFixed(1), d.kind]) : null;
      if (!D && f.doors.length > 1) say('spread', 'The doors are spread evenly along the dock wall, receiving on the left: the simulator keeps the two kinds apart.');
      Object.assign(set, { scenario: 'plan', plan: { width, depth: set.depth, front: Math.round(front), rear: Math.round(rear), bays, rows, doors: D }, rowsS: count(1).length, rowsD: count(2).length });
    }
    if (!f.tall) say('height', 'The clear height is not in the drawing. Check it under Building.');
    return { set, notes, rows: { S: count(1).length, D: count(2).length, T: count(3).length, Q: count(4).length }, aisle: tight < 99 ? tight : null, flip };
  }

  // a plan kept in the browser or in a file is rebuilt number by number, or refused
  function clean(p) {
    if (!p || typeof p !== 'object' || !Array.isArray(p.rows) || !p.rows.length || p.rows.length > 200) return null; const num = (v, lo, hi) => typeof v === 'number' && isFinite(v) ? clamp(v, lo, hi) : NaN, int = (v, lo, hi) => Math.round(num(v, lo, hi)), width = num(p.width, 220, 800), bays = int(p.bays, 3, 60);
    const rows = p.rows.map(r => r && typeof r === 'object' ? { x: num(r.x, 2, 790), deep: int(r.deep, 1, 4), face: r.face === -1 ? -1 : 1, runs: (Array.isArray(r.runs) ? r.runs : []).slice(0, 12).map(q => Array.isArray(q) ? [int(q[0], 0, bays), int(q[1], 0, bays)] : [NaN]).filter(([a, b]) => b > a) } : { x: NaN }).filter(r => isFinite(r.x) && isFinite(r.deep) && r.runs.length && r.x + DEPTH[r.deep - 1] <= width - 1.9);
    const doors = Array.isArray(p.doors) ? p.doors.slice(0, 40).filter(d => Array.isArray(d) && isFinite(num(d[0], 0, 800)) && (d[1] === 'in' || d[1] === 'out')).map(d => [num(d[0], 0, 800), d[1]]) : null, out = { width, depth: num(p.depth, 180, 480), front: num(p.front, 66, 400), rear: num(p.rear, 10, 200), bays, rows, doors, name: String(p.name || 'drawing.dxf').slice(0, 60) };
    return rows.length > 1 && ['width', 'depth', 'front', 'rear', 'bays'].every(k => isFinite(out[k])) ? out : null;
  }

  /* ---------- a drawing to try, and to copy the layer names from: plain R12 text, inches ---------- */
  function sample() {
    const out = [], p = (...a) => { for (let i = 0; i < a.length; i += 2) out.push(String(a[i]).padStart(3), typeof a[i + 1] === 'number' && !Number.isInteger(a[i + 1]) ? a[i + 1].toFixed(4) : String(a[i + 1])); }, ft = 12;
    const line = (l, x0, y0, x1, y1) => p(0, 'LINE', 8, l, 10, x0 * ft, 20, y0 * ft, 30, 0, 11, x1 * ft, 21, y1 * ft, 31, 0), poly = (l, P) => { p(0, 'POLYLINE', 8, l, 66, 1, 70, 1, 10, 0, 20, 0, 30, 0); for (const [x, y] of P) p(0, 'VERTEX', 8, l, 10, x * ft, 20, y * ft, 30, 0); p(0, 'SEQEND', 8, l); }, rect = (l, x0, y0, x1, y1) => poly(l, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
    const txt = (l, x, y, h, s) => p(0, 'TEXT', 8, l, 10, x * ft, 20, y * ft, 30, 0, 40, h * ft, 1, s), put = (l, b, x, y) => p(0, 'INSERT', 8, l, 2, b, 10, x * ft, 20, y * ft, 30, 0), W = 420, H = 312;
    p(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 1, 0, 'ENDSEC', 0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, 9); const LAY = [['0', 7], ['WALLS', 7], ['COLUMNS', 8], ['RACK-SINGLE', 5], ['RACK-DOUBLE', 4], ['DOCK-DOORS-RECEIVING', 6], ['DOCK-DOORS-SHIPPING', 3], ['OFFICE', 9], ['TEXT', 2]]; for (const [n, c] of LAY) p(0, 'LAYER', 2, n, 70, 0, 62, c, 6, 'CONTINUOUS');
    p(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'BLOCKS'); const block = (n, f) => { p(0, 'BLOCK', 8, '0', 2, n, 70, 0, 10, 0, 20, 0, 30, 0, 3, n); f(); p(0, 'ENDBLK', 8, '0'); };
    block('RACK-BAY', () => { rect('0', 0, 0, 3.67, 8.5); line('0', 0, 4.25, 3.67, 4.25); }); block('RACK-BAY-2', () => { rect('0', 0, 0, 7.33, 8.5); line('0', 3.67, 0, 3.67, 8.5); }); block('DOCK-DOOR', () => { rect('0', -4.5, -0.8, 4.5, 0); rect('0', -3, 0, 3, 7); });
    p(0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES'); rect('WALLS', 0, 0, W, H); rect('WALLS', 0.7, 0.7, W - 0.7, H - 0.7); for (let x = 50; x < W; x += 53.5) for (let y = 52; y < H - 20; y += 52) rect('COLUMNS', x - 0.5, y - 0.5, x + 0.5, y + 0.5);
    // eight double-deep rows on the receiving side, then single-deep rows; the last six are shorter, beside a battery room
    let x = 6; const V0 = 78, rows = [['D', 26], ['D', 26], ['D', 26], ['D', 26], ['D', 26], ['D', 26], ['D', 26], ['D', 26], ...Array(26).fill(['S', 26]), ...Array(6).fill(['S', 18])]; rows.forEach(([k, n], j) => { if (j) x += j % 2 ? 10.5 : 0.5; for (let b = 0; b < n; b++) put(k === 'D' ? 'RACK-DOUBLE' : 'RACK-SINGLE', k === 'D' ? 'RACK-BAY-2' : 'RACK-BAY', x, V0 + b * 8.5); x += k === 'D' ? 7.33 : 3.67; });
    for (const u of [30, 48, 66, 84]) put('DOCK-DOORS-RECEIVING', 'DOCK-DOOR', u, 0); for (const u of [232, 254, 276, 298, 320, 342, 364]) put('DOCK-DOORS-SHIPPING', 'DOCK-DOOR', u, 0);
    rect('OFFICE', 110, 0.7, 152, 44); txt('TEXT', 40, 40, 4, 'RECEIVING'); txt('TEXT', 290, 40, 4, 'SHIPPING'); txt('TEXT', 118, 20, 3, 'OFFICE'); txt('TEXT', 180, 300, 4, "32' CLEAR HEIGHT"); rect('OFFICE', 356, 262, W - 0.7, H - 0.7); txt('TEXT', 362, 285, 3, 'BATTERY ROOM');
    p(0, 'ENDSEC', 0, 'EOF'); return out.join('\r\n') + '\r\n';
  }
  return { read, find, plan, clean, sample, roleOf, UNITS, CadError };
})();
if (typeof module !== 'undefined') module.exports = WHS_CAD;
