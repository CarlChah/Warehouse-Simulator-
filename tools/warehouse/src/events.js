/* Things that go wrong during a shift, and what a supervisor can do about them. Each one acts on a running simulation;
   the page triggers them by hand, and the "surprises" setting draws a few for the day (the same ones for the same day).
   - KINDS: name, one-line effect, can(s) and run(s)
   - trigger(s, kind): makes it happen now, returns the record or null
   - step(s): called by the engine every step; ends what has run its time */
const WHS_EVENTS = (() => {
  const MIN = 60, pad2 = n => String(n).padStart(2, '0');
  const pick = (s, a) => a.length ? a[Math.floor(s.R2() * a.length)] : null;
  const at = (s, m) => s.clock(s.t + m * MIN);
  const outs = s => s.trucks.filter(T => T.kind === 'out' && T.tl.undock == null && !T.closing).sort((a, b) => a.depart - b.depart);
  const crew = (s, role) => s.agents.filter(a => a.role === role && !a.leaving && !a.down);
  const setDepart = (s, T, t) => { if (T.depart0 == null) T.depart0 = T.depart; T.depart = t; s.carriers[T.carrier].depart = t; };
  // closes part of an aisle to vehicles (sign 1) or opens it again (-1)
  function block(s, z, sign) {
    const g = s.grid, C = s.G.CELL; for (let r = Math.floor(z.y0 / C); r <= Math.floor(z.y1 / C); r++) for (let c = Math.floor(z.x0 / C); c <= Math.floor(z.x1 / C); c++) { const x = (c + .5) * C, y = (r + .5) * C; if (x < z.x0 || x > z.x1 || y < z.y0 || y > z.y1) continue; const i = r * g.cols + c; g.dyn[i] = Math.max(0, g.dyn[i] + sign); }
    s.gridVer++;
  }

  const KINDS = {
    fork: { group: 'problem', name: 'Reach truck breaks down', sub: 'Out for 45 min where it stands',
      can: s => !s.auto && ['forklift', 'autofork'].some(r => crew(s, r).some(a => !a.onFoot && !a.inOffice)),
      run: s => { const all = [...crew(s, 'forklift'), ...crew(s, 'autofork')].filter(a => !a.onFoot && !a.inOffice), a = pick(s, all.filter(a => a.job && a.job.busy)) || pick(s, all);
        a.was = { mode: a.mode, label: a.label }; a.down = s.t + 45 * MIN; a.mode = 'down'; a.label = `Broken down · back at ${at(s, 45)}`;
        return { mins: 45, agent: a, x: a.x, y: a.y, title: `${a.name} broken down`, text: `Reach truck ${a.name} broke down · mechanic says ${at(s, 45)}`, end: () => `${a.name} is repaired and back at work` }; } },
    crane: { group: 'problem', name: 'Crane fault', sub: 'One aisle stops for 30 min',
      can: s => !!s.auto && s.cranes.some(c => !c.down), run: s => { const c = pick(s, s.cranes.filter(c => !c.down)); c.down = s.t + 30 * MIN; return { mins: 30, x: c.a.cx, y: c.y, title: `Crane ${pad2(c.a.n)} stopped`, text: `Crane ${pad2(c.a.n)} tripped a safety stop · its aisle is closed until ${at(s, 30)}`, end: () => { c.down = 0; return `Crane ${pad2(c.a.n)} is running again`; } }; } },
    wrapper: { group: 'problem', name: 'Stretch wrapper jams', sub: 'Down 30 min; the crew wraps by hand',
      can: s => s.auto ? !s.wrap3.down : s.wrappers.some(w => !w.down),
      run: s => { const w = s.auto ? s.wrap3 : pick(s, s.wrappers.filter(w => !w.down)), p = s.auto ? s.G.A.WRAP3 : w; w.down = s.t + 30 * MIN; return { mins: 30, x: p.x, y: p.y, title: 'Wrapper jammed', text: `The stretch wrapper jammed · back at ${at(s, 30)}${!s.auto && s.wrappers.every(q => q.down) ? ', shippers wrap by hand until then' : ''}`, end: () => { w.down = 0; return 'The stretch wrapper is running again'; } }; } },
    door: { group: 'problem', name: 'Dock door fails', sub: 'The leveler is stuck for 90 min',
      can: s => s.doors.some(d => !d.down),
      run: s => { const ok = s.doors.filter(d => !d.down), n = k => ok.filter(d => d.kind === k).length, d = pick(s, ok.filter(d => !d.truck && n(d.kind) > 1)) || pick(s, ok.filter(d => n(d.kind) > 1)) || pick(s, ok); d.down = s.t + 90 * MIN;
        return { mins: 90, x: d.x, y: s.G.H - 3, title: `Door ${d.id} closed`, text: `Dock leveler stuck at ${d.id} · door closed until ${at(s, 90)}${d.truck ? ' once this truck is done' : ''}`, end: () => { d.down = 0; return `Door ${d.id} is open again`; } }; } },
    spill: { group: 'problem', name: 'Spill in an aisle', sub: 'A busy stretch closed for 25 min',
      can: s => !s.auto, run: s => { const G = s.G, ox = G.EMPTY_STACK.x, A = G.aisles.slice().sort((a, b) => Math.abs(a.cx - ox) - Math.abs(b.cx - ox)).slice(0, Math.max(2, Math.ceil(G.aisles.length * 0.4))), a = pick(s, A), y = G.RACK_Y1 - G.BAY_W * (2 + Math.floor(s.R2() * 5));
        const z = { x0: a.x0 - 0.2, x1: a.x1 + 0.2, y0: y - 8, y1: y + 8 }; block(s, z, 1);
        return { mins: 25, x: a.cx, y, zone: z, title: `Spill in aisle ${pad2(a.n)}`, text: `Spill in aisle ${pad2(a.n)} · closed for cleaning until ${at(s, 25)}`, end: () => { block(s, z, -1); return `Aisle ${pad2(a.n)} is clean and open`; } }; } },
    rush: { group: 'problem', name: 'Rush order', sub: 'A customer needs a pallet on the next trailer',
      can: s => outs(s).some(T => T.depart - s.t > 70 * MIN),
      run: s => { const T = outs(s).find(T => T.depart - s.t > 70 * MIN), S = s.plan.skus.filter(k => k.l > 0 && k.type !== 'pallet' && (s.auto || s.ss[k.i].locs.length)), lines = [], seen = new Set(); let cases = 0;
        for (let g = 0; g < 60 && lines.length < 10 && cases < 38; g++) { const k = pick(s, S); if (!k || seen.has(k.i)) continue; seen.add(k.i); const q = Math.max(1, Math.min(6, Math.round(k.cpl))); lines.push(k.each ? { sku: k.i, cases: q / k.upc, units: q } : { sku: k.i, cases: q }); cases += k.each ? q / k.upc : q; }
        const o = { i: s.ordersS.length, no: 59000 + s.ordersS.length, carrier: T.carrier, release: s.t, lines, cases, units: [s.units.length], loaded: 0, nUnits: 1, done: false, late: false, rush: true }; s.ordersS.push(o);
        s.units.splice(s.relIdx++, 0, { i: s.units.length, order: o.i, carrier: T.carrier, release: s.t, lines, cases, rush: true, status: 'ready' }); s.addLines += lines.length; s.addCases += cases;
        return { mins: 0, title: 'Rush order', text: `Rush order ${o.no} · ${lines.length} lines for ${T.partner}, leaving ${s.clock(T.depart)}` }; } },
    cutoff: { group: 'problem', name: 'Carrier leaves early', sub: 'The next trailer moves up 45 min',
      can: s => outs(s).some(T => T.depart - s.t > 80 * MIN && T.depart0 == null),
      run: s => { const T = outs(s).find(T => T.depart - s.t > 80 * MIN && T.depart0 == null), was = T.depart; setDepart(s, T, T.depart - 45 * MIN); if (T.ph === 'sched') T.arrive = Math.max(s.t + 60, Math.min(T.arrive, T.depart - 40 * MIN)); return { mins: 0, title: `${T.partner} moved up`, text: `${T.partner} now leaves at ${s.clock(T.depart)} instead of ${s.clock(was)}` }; } },
    late: { group: 'problem', name: 'Inbound truck runs late', sub: 'The next delivery slips an hour',
      can: s => s.trucks.some(T => T.kind === 'in' && T.ph === 'sched' && T.arrive < s.LEN - 150 * MIN),
      run: s => { const T = s.trucks.filter(T => T.kind === 'in' && T.ph === 'sched' && T.arrive < s.LEN - 150 * MIN).sort((a, b) => a.arrive - b.arrive)[0]; T.arrive += 60 * MIN; return { mins: 0, title: `${T.id} delayed`, text: `${T.id} from ${T.partner} is stuck in traffic · now due ${s.clock(T.arrive)}` }; } },
    leave: { group: 'problem', name: 'Two pickers go home', sub: 'They finish their trip and leave',
      can: s => !s.auto && crew(s, 'picker').length > 3,
      run: s => { const L = crew(s, 'picker'), a = pick(s, L), b = pick(s, L.filter(x => x !== a)); a.leaving = b.leaving = true; return { mins: 0, title: 'Two pickers leaving', text: `${a.name} and ${b.name} are going home sick after this trip` }; } },

    temps: { group: 'response', name: 'Call in two temps', sub: 'On the floor in 30 min, at 75% of the pace',
      can: s => !s.auto && s.LEN - s.t > 75 * MIN && s.agents.filter(a => a.role === 'picker').length < 44,
      run: s => ({ mins: 30, x: s.G.STAFF_DOOR.x0, y: s.G.H - 3, title: 'Two temps on the way', text: `Two temps called in · here at ${at(s, 30)}`, end: () => { const n = s.addPickers(2); return `${n.join(' and ')} started picking`; } }) },
    flex: { group: 'response', name: 'Move a receiver to picking', sub: 'Receiving slows, picking speeds up',
      can: s => !s.auto && crew(s, 'receiver').filter(a => !a.flex).length > 1,
      run: s => { const L = crew(s, 'receiver').filter(a => !a.flex).sort((a, b) => a.stats.busy - b.stats.busy), a = L[0]; a.flex = 'picker'; return { mins: 0, title: `${a.name} moves to picking`, text: `${a.name} moves from receiving to picking` }; } },
    hold: { group: 'response', name: 'Ask the next trailer to wait', sub: '20 min more to load; it leaves late',
      can: s => outs(s).some(T => !T.asked && T.depart - s.t < 120 * MIN),
      run: s => { const T = outs(s).find(T => !T.asked); T.asked = true; setDepart(s, T, T.depart + 20 * MIN); return { mins: 0, title: `${T.partner} waits`, text: `${T.partner} agreed to wait until ${s.clock(T.depart)}` }; } },
  };

  function trigger(s, kind) {
    const K = KINDS[kind]; if (!K || s.ended || !K.can(s)) return null;
    const r = { kind, group: K.group, t: s.t, ...K.run(s) }; r.until = r.mins ? s.t + r.mins * MIN : null;
    s.happened.push(r); if (r.until) s.issues.push(r); s.ev(r.text, K.group === 'problem' ? 'alert' : 'info'); return r;
  }
  // a day's surprises: none, a few, or a rough day
  function draw(s) {
    const n = { some: 3, rough: 7 }[s.ops.trouble] || 0, keys = Object.keys(KINDS).filter(k => KINDS[k].group === 'problem' && (s.auto ? k !== 'fork' && k !== 'spill' && k !== 'leave' : k !== 'crane')), out = [];
    const from = 50 * MIN, span = Math.max(0, s.LEN - 130 * MIN - from); let bag = [];
    for (let i = 0; i < n; i++) { if (!bag.length) bag = keys.slice(); out.push({ t: from + span * (i + 0.15 + 0.7 * s.R2()) / n, kind: bag.splice(Math.floor(s.R2() * bag.length), 1)[0] }); }
    return out;
  }
  function step(s) {
    if (s.surprises.length && s.t >= s.surprises[0].t) trigger(s, s.surprises.shift().kind);
    for (let i = s.issues.length - 1; i >= 0; i--) { const r = s.issues[i]; if (s.t < r.until) continue; s.issues.splice(i, 1); const m = r.end && r.end(); if (m) s.ev(m, 'info'); }
  }
  return { KINDS, trigger, draw, step };
})();
if (typeof module !== 'undefined') module.exports = WHS_EVENTS;
