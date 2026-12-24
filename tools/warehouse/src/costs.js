/* Warehouse Simulator costs: racking and equipment capex, labor, and the payback of an automated design against
   the manual baseline. Unit costs are industry rules of thumb (USD); SOURCES lists where each comes from. */
const WHS_COSTS = (() => {
  const COST0 = {
    wage: 26.02, burden: 46, ot: 150, techWage: 38, days: 250, shifts: 1, years: 10, disc: 8, wageG: 3, counts: 4,
    rackS: 105, rackD: 125, rackT: 200, rackQ: 235,   // installed, with wire decks: steel per the rules of thumb, plus decking and 15-25% installation
    reach: 55000, liIon: 9000, jack: 8000, jack2: 12000, wrapper: 15000,
    crane: 1000000, asrsPos: 300, cell: 450000, station: 60000, af: 150000, fork: 40000, amr: 60000, conveyor: 1000, qa: 150000, inline: 180000, disp: 40000,
    ptlFace: 150, ptlBase: 40000, shuttlePos: 1200,
    ctrl: 12, integ: 40, integAssist: 15, cont: 15, maint: 6, energy: 60000,
  };
  const SOURCES = {
    wage: ['BLS: warehousing and storage, average hourly earnings of production and nonsupervisory employees, $26.02 (Sep 2026, preliminary)', 'https://www.bls.gov/iag/tgs/iag493.htm'],
    burden: ['BLS Employer Costs for Employee Compensation: transportation and material moving, benefits $11.59 an hour on $25.06 of wages (46%)', 'https://www.bls.gov/news.release/ecec.t02.htm'],
    ot: ['US Department of Labor: hours over 40 in a workweek are paid at least one and a half times the regular rate', 'https://www.dol.gov/agencies/whd/overtime'],
    rack: ['MMH / TranSystems "Rules of Thumb": selective rack steel $50–75, double-deep $65–90 per position; plus wire decks about $40 a deck (Uline) and 15–25% installation (MH-USA)', 'https://www.mmh.com/article/pallet_rack_basics_behind_the_backbone/Equipment_101'],
    deck: ['Uline: pallet rack wire decking 46 × 42 in, $41–45 a deck', 'https://www.uline.com/BL_1487/Pallet-Rack-Wire-Decking'],
    install: ['MH-USA: professional installation typically adds 15–25% to the material cost', 'https://mh-usa.com/pallet-rack/cost-pricing/'],
    push: ['MMH / TranSystems "Rules of Thumb": push-back $130–170 (3 deep), $155–200 (4 deep) per position, plus 15–25% installation', 'https://www.mmh.com/article/pallet_rack_basics_behind_the_backbone/equipment_report'],
    crane: ['Inbound Logistics: about $1 million per AS/RS crane', 'https://www.inboundlogistics.com/articles/determining-if-asrs-fits-your-facility/'],
    cycles: ['Conveyco: about 25 dual cycles an hour per unit-load crane (loads under 2,000 lb)', 'https://conveyco.com/?p=6848'],
    cell: ['Standard Bots: complete palletizing cells $50K to $500K+', 'https://standardbots.com/blog/the-3-best-case-palletizing-robots-in-2024'],
    robot: ['MMH: a robotic palletizing cell handles up to eight cases a minute', 'https://www.mmh.com/article/robotic_rotary_palletizers_find_new_use'],
    af: ['Robotomated: autonomous forklifts $100K to $250K', 'https://robotomated.com/learn/warehouse/autonomous-forklift-guide'],
    afRatio: ['Crown via MMH: about 1.5 autonomous lift trucks per manual truck replaced; they move slower', 'https://www.mmh.com/article/autonomous_lift_trucks_emerge/AMR'],
    amr: ['Robotomated: transport AMRs $30K to $80K', 'https://robotomated.com/learn/cost/how-much-does-a-warehouse-robot-cost-2026'],
    ptl: ['Honeywell: an RF pick takes about 3 s, a light pick about 1.5 s; up to 50% more productive than paper', 'https://sps.honeywell.com/us/en/support/blog/automation/picking-speed-light'],
    ptlCost: ['ekko: pick-to-light hardware €10 to €250 per compartment', 'https://www.ekko.io/en/wissen/pick-to-light-cost'],
    shuttle: ['AK Material Handling: pallet runner systems $1,200 to $2,000 per pallet position', 'https://www.akequipment.com/pallet-shuttle-systems/'],
    count: ['Gather AI: a person cycle-counting checks about 60 locations an hour', 'https://gather.ai/news-and-insights/inventory-counting-machines'],
    integ: ['CHG-Meridian: AS/RS engineering and integration add 40% to 60%', 'https://www.chg-meridian.com/us-en/insights/blog/how-much-does-warehouse-automation-cost/'],
    maint: ['GetTransport: maintenance 5% to 15% of equipment a year', 'https://blog.gettransport.com/trends-in-logistic/is-warehouse-automation-worth-the-investment-roi-costs-and-benefits'],
  };
  // [key, label, unit, step, source key or 'assumed']
  const META = [
    ['Operating model', 'shifts', 'Shifts a day like the simulated one', '', 1, 'assumed'], ['Operating model', 'days', 'Operating days per year', 'days', 1, 'assumed'], ['Operating model', 'years', 'Horizon', 'years', 1, 'assumed'], ['Operating model', 'disc', 'Discount rate', '%', 0.5, 'assumed'], ['Operating model', 'wageG', 'Wage growth', '%/yr', 0.5, 'assumed'], ['Operating model', 'counts', 'Full cycle counts per year', '', 1, 'assumed'],
    ['Labor', 'wage', 'Warehouse wage', '$/h', 0.5, 'wage'], ['Labor', 'burden', 'Benefits and payroll burden', '%', 1, 'burden'], ['Labor', 'ot', 'Pay for an overtime hour', '% of the wage', 5, 'ot'], ['Labor', 'techWage', 'Controls technician wage', '$/h', 0.5, 'assumed'],
    ['Racking and manual equipment', 'rackS', 'Selective rack, installed, per position', '$', 1, 'rack'], ['Racking and manual equipment', 'rackD', 'Double-deep rack, installed, per position', '$', 1, 'rack'], ['Racking and manual equipment', 'rackT', 'Push-back 3 deep, installed, per position', '$', 1, 'push'], ['Racking and manual equipment', 'rackQ', 'Push-back 4 deep, installed, per position', '$', 1, 'push'], ['Racking and manual equipment', 'reach', 'Reach truck, each', '$', 1000, 'assumed'], ['Racking and manual equipment', 'jack', 'Electric pallet jack, each', '$', 500, 'assumed'], ['Racking and manual equipment', 'wrapper', 'Turntable stretch wrapper', '$', 500, 'assumed'],
    ['Automation', 'crane', 'AS/RS crane, each', '$', 10000, 'crane'], ['Automation', 'asrsPos', 'AS/RS rack, per position', '$', 10, 'assumed'], ['Automation', 'cell', 'Robot picking cell, each', '$', 10000, 'cell'], ['Automation', 'station', 'Goods-to-person station, each', '$', 1000, 'assumed'], ['Automation', 'af', 'Autonomous forklift, each', '$', 5000, 'af'], ['Automation', 'amr', 'Pallet AMR, each', '$', 1000, 'amr'], ['Automation', 'ptlFace', 'Pick-to-light, per pick face', '$', 10, 'ptlCost'], ['Automation', 'shuttlePos', 'Pallet shuttle lanes, per deep position', '$', 50, 'shuttle'],
    ['Project and running costs', 'ctrl', 'Controls and WCS software (AS/RS)', '% of equipment', 1, 'assumed'], ['Project and running costs', 'integ', 'Engineering and integration (AS/RS)', '% of equipment', 1, 'integ'], ['Project and running costs', 'integAssist', 'Integration (robots added to a manual floor)', '% of equipment', 1, 'assumed'], ['Project and running costs', 'cont', 'Contingency', '%', 1, 'assumed'], ['Project and running costs', 'maint', 'Maintenance and support', '% of equipment/yr', 0.5, 'maint'], ['Project and running costs', 'energy', 'AS/RS energy and spares', '$/yr', 1000, 'assumed'],
  ];
  // an hour of overtime: the wage at the overtime rate and the employer's payroll taxes on it (6.2% Social Security, 1.45% Medicare). Insurance and paid leave do not grow with it
  const overHour = C => C.wage * C.ot / 100 * 1.0765;
  const RACK_KEY = { S: 'rackS', D: 'rackD', T: 'rackT', Q: 'rackQ' };
  // positions per rack type (floor-level pick lanes included)
  function positionsByType(G) {
    const out = { S: 0, D: 0, T: 0, Q: 0 }; if (G.auto) return out;
    for (const L of G.lines) out[L.type] += L.runs.reduce((a, [p, q]) => a + q - p, 0) * 2 * L.deep * G.levels;
    return out;
  }
  function rackCapex(G, C) { const p = positionsByType(G); return Object.entries(p).reduce((a, [t, n]) => a + n * C[RACK_KEY[t]], 0); }
  const row = (label, qty, unit, src) => ({ label, qty, unit, total: qty * unit, src });
  // crew: { receivers, forklifts, pickers, shippers } as run
  // set: { palTrip, battery }, when the pickers use double-length jacks or the reach trucks run on lithium
  function manualCapex(G, crew, C, set = {}) {
    const p = positionsByType(G), rows = [];
    for (const [t, lab] of [['S', 'Selective rack positions'], ['D', 'Double-deep rack positions'], ['T', 'Push-back 3-deep positions'], ['Q', 'Push-back 4-deep positions']]) if (p[t]) rows.push(row(lab, p[t], C[RACK_KEY[t]], t === 'T' || t === 'Q' ? 'push' : 'rack'));
    const two = set.palTrip === 2 && set.pickMethod !== 'zone';
    rows.push(row('Reach trucks', crew.forklifts, C.reach + (set.battery === 'lithium' ? C.liIon : 0), 'assumed'), row('Electric pallet jacks', crew.receivers + crew.shippers + (two ? 0 : crew.pickers), C.jack, 'assumed'), ...(two ? [row('Double-length pallet jacks', crew.pickers, C.jack2, 'assumed')] : []), row('Stretch wrapper', (G.WRAPPERS || [1]).length, C.wrapper, 'assumed'));
    return { rows, total: rows.reduce((a, r) => a + r.total, 0) };
  }
  // the automated design: tech flags plus fleet sizes and the geometry it ran on
  function autoCapex(G, cfg, C, base) {
    const t = cfg.tech || {}, rows = [];
    if (G.auto) {
      const n = G.aisles.length;
      rows.push(row('AS/RS cranes', n, C.crane, 'crane'), row('AS/RS rack positions', G.stats.positions, C.asrsPos, 'assumed'));
      rows.push(t.arms ? row('Robot picking cells', cfg.cells, C.cell, 'cell') : row('Goods-to-person stations', cfg.cells, C.station, 'assumed'));
      rows.push(t.af ? row('Autonomous forklifts', cfg.afs, C.af, 'af') : row('Counterbalance forklifts', cfg.afs, C.fork, 'assumed'));
      rows.push(t.amr ? row('Pallet AMRs', cfg.amrs, C.amr, 'amr') : row('Electric pallet jacks', cfg.amrs, C.jack, 'assumed'));
      const ft = Math.round(n * 2 * 18 + 2 * (G.A.CV.spine - G.A.AS.x0) + cfg.cells * 40 + 160);
      rows.push(row('Pallet conveyors (ft)', ft, C.conveyor, 'assumed'), row('Inbound QA and LPN station', 1, C.qa, 'assumed'), row('In-line wrapper and labeler', 1, C.inline, 'assumed'), row('Pallet dispenser', 1, C.disp, 'assumed'));
      if (t.ptl && !t.arms) rows.push(row('Put-to-light at the stations', cfg.cells * 2, C.ptlFace * 10, 'ptlCost'));
      const E = rows.reduce((a, r) => a + r.total, 0), ctrl = E * C.ctrl / 100, integ = E * C.integ / 100, cont = (E + ctrl + integ) * C.cont / 100;
      return { rows, equip: E, extra: [['Controls and WCS software', ctrl], ['Engineering and integration', integ], ['Contingency', cont]], total: E + ctrl + integ + cont, maintBase: E + ctrl, energy: C.energy, tech: 1 };
    }
    // a manual floor with robots added: the baseline equipment, plus what each technology adds
    rows.push(...base.rows.filter(r => !(t.af && r.label === 'Reach trucks')));
    const added = [];
    if (t.af) added.push(row('Autonomous reach trucks', cfg.forklifts, C.af, 'af'));
    if (t.amr) added.push(row('Pallet AMRs', cfg.amrs, C.amr, 'amr'));
    if (t.ptl) added.push(row('Pick-to-light modules', G.pickLocs.length, C.ptlFace, 'ptlCost'), row('Pick-to-light software', 1, C.ptlBase, 'assumed'));
    if (t.shuttle) { const deep = G.slots.filter(s => s.rear || (s.lane && s.k > 0)).length; if (deep) added.push(row('Pallet shuttle lanes (deep positions)', deep, C.shuttlePos, 'shuttle')); }
    const A = added.reduce((a, r) => a + r.total, 0), integ = A * C.integAssist / 100, cont = A * C.cont / 100;
    rows.push(...added);
    return { rows, equip: rows.reduce((a, r) => a + r.total, 0), extra: [['Integration', integ], ['Contingency', cont]], total: rows.reduce((a, r) => a + r.total, 0) + integ + cont, maintBase: A, energy: 0, tech: 0 };
  }
  // people = human headcount per shift (right-sized); returns yearly labor
  // people = headcount per shift on every working day, or pd = person-days per shift over the year (month by month)
  function labor(people, techs, hours, C, days = C.days, pd = null) { const load = 1 + C.burden / 100; return ((pd != null ? pd : people * days) * C.wage + techs * C.techWage * days) * load * hours * C.shifts; }
  function countHours(positions, C) { return positions * C.counts / C.days / 60; }   // manual cycle counting, hours a day
  function roi(base, auto, C) {
    // base/auto: { people, techs, hours, capex, maintBase, energy, countH } and, for a whole year from monthly runs, { pd, days }
    const delta = auto.capex - base.capex, cfs = [-delta], rows = [];
    for (let y = 1; y <= C.years; y++) {
      const wg = Math.pow(1 + C.wageG / 100, y - 1);
      const lab = x => { const days = x.days || C.days, cnt = x.countH / x.hours; return labor(x.people + cnt, x.techs, x.hours, C, days, x.pd != null ? x.pd + cnt * days : null); };
      const lb = lab(base) * wg, la = lab(auto) * wg;
      const ob = base.maintBase * C.maint / 100 + base.energy, oa = auto.maintBase * C.maint / 100 + auto.energy;
      const save = lb - la + ob - oa; cfs.push(save); rows.push({ y, lb, la, ob, oa, save });
    }
    const npv = cfs.reduce((a, c, t) => a + c / Math.pow(1 + C.disc / 100, t), 0);
    let cum = 0, pay = null; for (let t = 0; t < cfs.length; t++) { const prev = cum; cum += cfs[t]; if (pay === null && t > 0 && cum >= 0) pay = t - 1 + (cfs[t] ? -prev / cfs[t] : 0); }
    if (delta <= 0 && rows[0] && rows[0].save >= 0) pay = 0;
    return { delta, cfs, rows, npv, pay, save1: rows[0] ? rows[0].save : 0 };
  }
  return { COST0, SOURCES, META, overHour, positionsByType, rackCapex, manualCapex, autoCapex, labor, countHours, roi };
})();
if (typeof module !== 'undefined') module.exports = WHS_COSTS;
