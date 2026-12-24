/* The business case: from "we miss our ship times" to a decision someone can sign. Each option was run on the same days as today's
   warehouse; this turns the results into money: what doing nothing costs, what each option takes to buy and to start, what it gives
   back, when it has paid for itself, and what would have to be different for the answer to change.
   Everything here is plain arithmetic on simulated days, so it can be read and checked. */
const WHS_CASE = (() => {
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, sum = L => L.reduce((a, b) => a + b, 0);
  // [key, label, unit, start value, lowest, highest, step, source or null for an assumption, what it means, where that is from]
  const SOURCES = {
    fine: ['Walmart fines suppliers 3% of the cost of goods for cases that are late or short (Supply Chain Dive)', 'https://www.supplychaindive.com/news/walmart-on-time-in-full-87-suppliers/550083/'],
    hire: ['SHRM Benchmarking 2025: average cost per hire, nonexecutive jobs, $5,475', 'https://www.shrm.org/mena/about/press-room/shrm-releases-2025-benchmarking-reports--how-does-your-organizat'],
    cranes: ['Cisco-Eagle: 12 to 36 months from the first design of an AS/RS to full operation', 'https://www.cisco-eagle.com/vector/3210/asrs-faqs'],
    build: ['Cushman & Wakefield 2026, average industrial building cost: $144 a sq ft for small projects, $78 for large ones (BD+C)', 'https://www.bdcnetwork.com/building-sector-reports/industrial-facilities/article/55409301/costs-increased-across-all-industrial-project-sizes-in-2026-cushman-wakefield-report'],
    skill: ['APQC: new warehouse employees take a median of 9 months to become proficient', 'https://www.apqc.org/what-we-do/benchmarking/open-standards-benchmarking/measures/average-time-proficiency-months-new-0'],
    payback: ['L.E.K. 2026 Warehouse Automation Survey: more than 80% of warehouse operators report payback in under two years', 'https://www.lek.com/sites/default/files/2026-06/us-warehouse-automation-next-act-broadening-automation-opportunity-ei.pdf'],
  };
  const META = [
    ['value', 'What a case is worth', '$', 25, 0, 100000, 1, null, 'Average price of a case you ship'],
    ['share', 'Orders whose customer charges for being late', '%', 50, 0, 100, 5, null, 'Check your customers\' routing guides'],
    ['fine', 'Charge for a late case, of its value', '%', 3, 0, 100, 0.5, 'fine', 'Retailers and 3PL contracts differ'],
    ['resend', 'Extra freight to send a late order after all', '$', 0, 0, 100000, 10, null, 'Left at zero until you know it'],
    ['hire', 'Finding and starting one new person', '$', 5475, 0, 100000, 100, 'hire', 'Recruiting, screening, paperwork'],
    ['train', 'Training for a new way of working', 'h a person', 8, 0, 400, 1, null, 'Paid hours away from the floor'],
    ['mLater', 'Until carriers come later', 'months', 1, 0, 24, 1, null, 'Agree it with them and with the customers they deliver to'],
    ['mPeople', 'Until new people are up to speed', 'months', 2, 0, 24, 1, null, 'APQC finds 9 months to full skill', 'skill'],
    ['mWay', 'Until a new way of working runs', 'months', 1, 0, 24, 1, null, ''],
    ['mRobots', 'Until robots run', 'months', 6, 0, 48, 1, null, 'Order, install and test'],
    ['mCranes', 'Until crane storage runs', 'months', 24, 0, 60, 1, 'cranes', 'Middle of the published range'],
    ['days', 'Working days', 'a year', 250, 1, 366, 1, null, ''],
    ['shifts', 'Shifts a day like this one', '', 1, 1, 3, 1, null, 'Same orders and crew again on each'],
    ['wageG', 'Pay goes up', '% a year', 3, 0, 20, 0.5, null, ''],
    ['years', 'Years to look ahead', 'years', 10, 1, 20, 1, null, ''],
    ['disc', 'What money costs you', '% a year', 8, 0, 40, 0.5, null, 'The discount rate your finance team uses'],
    ['limit', 'Longest payback you accept', 'years', 3, 0.5, 20, 0.5, null, 'L.E.K.: over 80% of sites report under 2', 'payback'],
    ['build', 'High-bay building for cranes', '$ a sq ft', 144, 0, 2000, 1, 'build', 'Average industrial building; only when your roof is too low'],
  ];
  const A0 = Object.fromEntries(META.map(m => [m[0], m[3]]));
  // saved numbers are read back one by one, within their limits
  const read = (o, base = A0) => Object.fromEntries(META.map(([k, , , , lo, hi]) => { const v = o && o[k]; return [k, typeof v === 'number' && isFinite(v) ? clamp(v, lo, hi) : base[k]]; }));

  // what has to be bought: only what today's warehouse does not have. What it no longer needs is not counted as money back.
  function buy(now, next) {
    const have = Object.fromEntries(now.rows.map(r => [r.label, r])), rows = next.rows.map(r => { const h = have[r.label], q = r.qty - (h ? h.qty : 0), up = h && r.unit > h.unit ? Math.min(h.qty, r.qty) * (r.unit - h.unit) : 0; return { label: r.label, qty: Math.max(0, q), total: Math.max(0, q) * r.unit + up }; }).filter(r => r.total > 0.5);
    for (const [label, total] of next.extra || []) if (total > 0.5) rows.push({ label, qty: 1, total }); return { rows, total: sum(rows.map(r => r.total)) };
  }
  const lateOf = r => { const orders = Math.max(0, 1 - r.onTime) * r.orders; return { orders, cases: orders * r.dayCases / Math.max(1, r.orders) }; };
  const lateCost = (r, A) => { const L = lateOf(r); return (L.cases * A.value * A.fine / 100 + L.orders * A.resend) * A.share / 100; };
  // first: what already runs while the rest is being installed, { r, keep, months }, for an option that comes in two steps
  // option: { key, name, r: a simulated day, keep: upkeep and energy a year, buy: { total }, area: sq ft of new building, months: until it runs, newWay, moves: hours, held }
  // rate: what an hour of work costs. f: what-if factors, { gear, time, labor }
  function money(o, today, A, rate, f = {}) {
    const now = o === today, D = A.days * A.shifts, more = Math.max(0, Math.round(o.r.people) - Math.round(today.r.people)) * A.shifts, gear = f.gear ?? 1, M = now ? 0 : Math.round(o.months * (f.time ?? 1));
    const once = now ? { buy: 0, build: 0, hire: 0, train: 0 } : { buy: o.buy.total * gear, build: (o.area || 0) * A.build * gear, hire: more * A.hire, train: ((o.newWay ? Math.round(o.r.people) * A.shifts * A.train : 0) + (o.moves || 0)) * rate };
    const late = lateCost(o.r, A) * D, late0 = lateCost(today.r, A) * D, work = o.r.labor * D, spent = sum(Object.values(once));
    const year = (y, x = o) => { const w = Math.pow(1 + A.wageG / 100, y - 1), d = (today.r.labor - x.r.labor) * D * w; return (d > 0 ? d * (f.labor ?? 1) : d) + today.keep - x.keep + (late0 - lateCost(x.r, A) * D); };   // better off than today, in year y
    const M1 = o.first && !now ? Math.round(o.first.months * (f.time ?? 1)) : M;
    let cum = -spent, npv = -spent; const line = [cum];   // month by month: the money is spent first, and nothing comes back until it runs
    for (let m = 1; m <= A.years * 12; m++) { const g = m > M ? year(Math.ceil(m / 12)) / 12 : m > M1 ? year(Math.ceil(m / 12), o.first) / 12 : 0; cum += g; npv += g / Math.pow(1 + A.disc / 100, m / 12); line.push(cum); }
    return { once, spent, work, keep: o.keep, late, run: work + o.keep, total: work + o.keep + late, gain: year(1), line, npv, pay: now ? 0 : catches(line, null), live: M };
  }
  // years until one line of money overtakes another for good (or zero, when there is no other); null when it never does
  function catches(a, b) {
    const d = a.map((v, i) => v - (b ? b[i] : 0)), n = d.length - 1; if (d[n] < 0 || (d[n] <= 0 && d.every(v => v <= 0))) return null; let m = n; while (m > 0 && d[m - 1] >= 0) m--;
    return m ? (m - d[m] / Math.max(1e-9, d[m] - d[m - 1])) / 12 : 0;
  }
  /* Which one? Start from the smallest outlay that ships on time. Go to a bigger one only when the extra money comes back within the payback
     the company accepts, counted against the smaller one and not against today. That is how a finance team reads it. */
  function choose(L, A) {
    const ok = L.filter(o => o.held), pool = (ok.length ? ok : L.slice().sort((a, b) => b.r.onTime - a.r.onTime).slice(0, 1)).sort((a, b) => a.m.spent - b.m.spent || b.m.npv - a.m.npv); let cur = pool[0];
    for (const o of pool.slice(1)) { const t = catches(o.m.line, cur.m.line); if (t != null && t <= A.limit && o.m.npv > cur.m.npv) cur = o; } return cur;
  }
  const work = (list, A, rate, f) => { const today = list[0], L = list.map(o => ({ ...o, m: money(o, today, A, rate, f) })); return { L, best: choose(L, A) }; };
  // what if a number is off: does the same option still win, and how long until it has paid for itself?
  const WHAT_IFS = [
    ['Late orders cost you nothing', A => ({ ...A, share: 0 }), {}],
    ['Late orders cost twice as much', A => ({ ...A, value: 2 * A.value, resend: 2 * A.resend }), {}],
    ['Equipment costs 30% more', A => A, { gear: 1.3 }],
    ['It takes twice as long to get going', A => A, { time: 2 }],
    ['Only half of the labor saving comes true', A => A, { labor: 0.5 }],
  ];
  function test(list, A, rate, key) { return WHAT_IFS.map(([name, fA, f]) => { const W = work(list, fA(A), rate, f), mine = W.L.find(o => o.key === key); return { name, same: W.best.key === key, best: W.best, pay: mine.m.pay, npv: mine.m.npv, gain: mine.m.gain }; }); }
  /* What would one number have to be for option b to be the better choice than option a? The extra money of b has to come back within the payback the
     company accepts, and be worth more in the end. price: b's equipment and building as a share of what they cost now (under 1: the price to ask for,
     over 1: how much dearer they may get); upkeep follows the price. pay: an hour of work against now. shifts: how many like this one a day. null when no value will do. */
  function turn(today, a, b, A, rate) {
    const win = (A1, f = 1, w = 1) => {
      const at = o => ({ ...o, r: { ...o.r, labor: o.r.labor * w }, first: o.first && { ...o.first, r: { ...o.first.r, labor: o.first.r.labor * w } } }), T = at(today), of = (o, g) => { if (o === today) return { m: money(T, T, A1, rate * w) }; const p = at(o); return { m: money({ ...p, buy: { ...p.buy, total: p.buy.total * g }, area: (p.area || 0) * g, keep: T.keep + (p.keep - T.keep) * g }, T, A1, rate * w) }; };
      const x = of(a, 1).m, y = of(b, f).m, t = catches(y.line, x.line); return t != null && t <= A1.limit && y.npv > x.npv;
    };
    // the value where the answer turns, between one that does and one that does not
    const edge = (yes, no, ok) => { for (let i = 0; i < 40; i++) { const m = (yes + no) / 2; if (ok(m)) yes = m; else no = m; } return yes; }, price = f => win(A, f), pay = w => win(A, 1, w);
    return { price: !price(0) ? null : price(1) ? price(10) ? 10 : edge(1, 10, price) : edge(0, 1, price), pay: pay(1) ? 1 : pay(5) ? edge(5, 1, pay) : null, shifts: [A.shifts, 2, 3].find(s => s >= A.shifts && win({ ...A, shifts: s })) ?? null };
  }
  return { SOURCES, META, A0, read, buy, turn, lateOf, lateCost, money, catches, choose, work, test, WHAT_IFS };
})();
if (typeof module !== 'undefined') module.exports = WHS_CASE;
