/* The business case as an Excel workbook for the people who check the numbers. Only what they may want to change is typed in: prices, assumptions
   and what the simulated days came to. Everything else is a formula on those cells, the same arithmetic as case.js, so a vendor's quote or another
   wage can be typed over and the payback follows. */
const WHS_CASEBOOK = (() => {
  const CASE = typeof WHS_CASE !== 'undefined' ? WHS_CASE : require('./case.js');
  const MONTHS = 240, MBM = "'Month by month'!", letter = i => String.fromCharCode(65 + i);
  // K: { A, L, B, rate } as in case.js; o: { over: an overtime hour, about: lines for the first sheet, links: false }
  function sheets(K, o) {
    const { A, L, B, rate } = K, T = L[0], round = Math.round, inp = (v, s = 'in') => ({ v, s }), f = (formula, v, s) => ({ f: formula, v, s });
    const title = L.map((x, i) => L.findIndex(y => y.name === x.name) === i ? x.name : `${x.name} (${i + 1})`);   // the equipment is added up by name, so no two may be the same
    // the assumptions: one row each, so every formula can point at them
    const at = {}, N = CASE.META.map(([k, label, unit, , , , , src, why], i) => { at[k] = `Numbers!$B$${i + 2}`; return [label, inp(A[k], 'in2'), unit, src ? 'Published' : 'Assumption', src ? CASE.SOURCES[src][0] : why, src ? CASE.SOURCES[src][1] : '']; });
    for (const [k, label, v, why] of [['rate', 'An hour of work, with benefits', rate, 'The wage plus benefits and payroll taxes'], ['over', 'An hour of overtime', o.over, 'The overtime rate on the wage, plus payroll taxes']]) { N.push([label, inp(v, 'in2'), '$', 'Set in the tool', why, '']); at[k] = `Numbers!$B$${N.length + 1}`; }
    const D = `${at.days}*${at.shifts}`, monthsOf = { later: 'mLater', more: 'mPeople', quick: 'mWay', way: 'mWay', robots: 'mRobots', both: 'mRobots', stations: 'mCranes', arms: 'mCranes' };
    // what has to be bought, for vendors' prices
    const buys = L.flatMap((x, i) => x.buy.rows.map(r => { const q = r.qty > 0 ? r.qty : 1; return [title[i], r.qty > 0 ? r.label : `${r.label}, better ones`, q, r.total / q, r.total]; }));
    const E = buys.map(([name, item, q, each, total], i) => [name, item, inp(q, 'inInt'), inp(each, 'inMoney'), f(`C${i + 2}*D${i + 2}`, total, 'money')]);
    // one row for each option: what the simulated days say, then what it costs to start and to run
    const P = L.map((x, i) => {
      const r = i + 2, R = x.r, m = x.m, reg = (R.paidH ?? 8) - (R.over || 0), ot = R.over || 0, day = R.people * (reg * rate + ot * o.over), exact = Math.abs(day - R.labor) < 1, late = Math.max(0, 1 - R.onTime), k = monthsOf[x.key], mo = k && round(x.months) === round(A[k]);
      return [title[i], x.how || '', inp(R.onTime, 'inPct'), inp(R.orders, 'inDec'), inp(R.dayCases, 'inInt'), inp(R.people, 'inInt'), inp(exact ? reg : R.labor / Math.max(1e-9, R.people * rate), 'in2'), inp(exact ? ot : 0, 'in2'), inp(x.area || 0, 'inInt'), inp(x.keep, 'inMoney'), inp(x.newWay ? 1 : 0, 'inInt'), inp(x.moves || 0, 'inInt'),
        i === 0 ? 0 : mo ? f(at[k], round(x.months), 'int') : inp(round(x.months), 'inInt'),
        f(`SUMIF(Equipment!$A:$A,A${r},Equipment!$E:$E)`, m.once.buy, 'money'), f(`I${r}*${at.build}`, m.once.build, 'money'), f(`MAX(0,ROUND(F${r},0)-ROUND($F$2,0))*${at.shifts}*${at.hire}`, m.once.hire, 'money'), f(`(K${r}*ROUND(F${r},0)*${at.shifts}*${at.train}+L${r})*${at.rate}`, m.once.train, 'money'), f(`SUM(N${r}:Q${r})`, m.spent, 'moneyB'),
        f(`F${r}*(G${r}*${at.rate}+H${r}*${at.over})*${D}`, m.work, 'money'), f(`MAX(0,1-C${r})*(E${r}*${at.value}*${at.fine}/100+D${r}*${at.resend})*${at.share}/100*${D}`, late ? m.late : 0, 'money')];
    });
    // the money month by month: what is spent first, then a twelfth of the year's gain for every month it runs; pay goes up once a year
    const rest = L.slice(1), row = x => L.indexOf(x) + 2, full = rest.map(x => CASE.money(x, T, { ...A, years: MONTHS / 12 }, rate).line), M = [];
    const gain = (r, m) => `(Options!$S$2-Options!$S$${r})*(1+${at.wageG}/100)^(ROUNDUP($A${m}/12,0)-1)+Options!$J$2-Options!$J$${r}+Options!$T$2-Options!$T$${r}`;
    for (let m = 0; m <= MONTHS; m++) M.push([m, ...rest.map((x, j) => {
      const c = letter(j + 1), r = row(x), way = x.first && rest.find(y => y.key === 'way'), then = way ? `IF($A${m + 2}>Options!$M$${row(way)},${gain(row(way), m + 2)},0)` : '0';
      return f(m ? `${c}${m + 1}+IF($A${m + 2}>Options!$M$${r},${gain(r, m + 2)},${then})/12` : `-Options!$R$${r}`, full[j][m], 'money');
    })]);
    // the decision: when each line of money is back above zero for good, and above the recommended one
    const h = `(${at.years}*12)`, m0 = `${MBM}$A$2:$A$${MONTHS + 2}`, rng = (x, a = 2, b = MONTHS + 2) => { const c = letter(rest.indexOf(x) + 1); return `${MBM}$${c}$${a}:$${c}$${b}`; }, years = v => v == null ? 'never' : v;
    const last = line => { let k = 0; line.slice(0, A.years * 12 + 1).forEach((v, i) => { if (v < 0) k = i; }); return k; }, minus = (a, b) => a.map((v, i) => v - b[i]);
    const back = (v, k) => `IF(${v(h)}<0,"never",(${k}+IF(${v(k)}<0,${v(k)}/(${v(k)}-${v(k + '+1')}),0))/12)`;
    const S = L.map((x, i) => {
      const r = i + 2, m = x.m, cells = [x === B ? `${title[i]} (recommended)` : title[i], f(`Options!C${r}`, x.r.onTime, 'pct'), f(`Options!F${r}`, x.r.people, 'int'), f(`Options!R${r}`, m.spent, 'moneyB'), f(`Options!S${r}+Options!J${r}`, m.run, 'money'), f(`Options!T${r}`, m.late, 'money')]; if (!i) return cells;
      const j = rest.indexOf(x), one = n => `INDEX(${rng(x)},${n}+1)`, more = x !== B && B !== T && m.spent > B.m.spent, two = n => `(INDEX(${rng(x)},${n}+1)-INDEX(${rng(B)},${n}+1))`, d = more && minus(full[j], full[rest.indexOf(B)]), A3 = `${MBM}$A$3:$A$${MONTHS + 2}`;
      cells.push(f(`Options!S$2-Options!S${r}+Options!J$2-Options!J${r}+Options!T$2-Options!T${r}`, m.gain, 'money'), f(back(one, `K${r}`), years(m.pay), 'years'),
        f(`INDEX(${rng(x)},1)+SUMPRODUCT((${rng(x, 3)}-${rng(x, 2, MONTHS + 1)})*(${A3}<=${h})/(1+${at.disc}/100)^(${A3}/12))`, m.npv, 'money'),
        more ? f(back(two, `L${r}`), years(CASE.catches(m.line, B.m.line)), 'years') : '', f(`SUMPRODUCT(MAX((${rng(x)}<0)*(${m0}<=${h})*${m0}))`, last(full[j]), 'int'), more ? f(`SUMPRODUCT(MAX(((${rng(x)}-${rng(B)})<0)*(${m0}<=${h})*${m0}))`, last(d), 'int') : '');
      return cells;
    });
    const lines = [...o.about, '', 'How to use this workbook', 'Blue numbers can be typed over: assumptions on "Numbers", vendors\' prices on "Equipment", the crew and the results of the simulated days on "Options". Black numbers are formulas and follow. Integration and contingency are lump sums, so change them along with a quote.',
      'The recommendation was made with the numbers as they were when this file was saved. If "Decision" looks different after your changes, put the same numbers in the tool and run it again: it can then size the crew anew.',
      'On time, people and hours come from whole simulated days. A different crew ships a different share on time, and this workbook cannot work that out.', '', 'Not counted: lost customers and used equipment you could sell.'];
    return [
      { name: 'Read me', headers: ['The business case, with its formulas'], rows: lines.map(t => [{ v: t, s: /^How to/.test(t) ? 'bold' : 'wrap' }]), widths: [120] },
      { name: 'Decision', headers: ['Option', 'On time', 'People', 'To start', 'Running cost a year', 'Late charges a year', 'Better than today, first full year', 'Pays back in, years', `Worth over the years ahead, in today's money`, `Extra money over the recommended option comes back in, years`, 'Last month behind doing nothing', 'Last month behind the recommended option'], rows: S, widths: [44, 10, 9, 14, 15, 15, 17, 13, 18, 22, 17, 20] },
      { name: 'Options', headers: ['Option', 'How it works', 'On time', 'Orders a day', 'Cases a day', 'People', 'Normal hours a person', 'Overtime hours a person', 'New building, sq ft', 'Upkeep and energy a year', 'New way of working (1 = yes)', 'Hours to move products', 'Months until it runs', 'Equipment', 'Building', 'Hiring', 'Training and moves', 'To start', 'Labor a year', 'Late charges a year'], rows: P, widths: [30, 52, 9, 9, 9, 9, 10, 10, 11, 13, 13, 11, 10, 14, 14, 12, 12, 14, 14, 14] },
      { name: 'Numbers', headers: ['Number', 'Value', 'Unit', 'Where from', 'What it is', 'Link'], rows: N, widths: [44, 12, 14, 16, 80, 70] },
      { name: 'Equipment', headers: ['Option', 'Item', 'Quantity', 'Price each', 'Total'], rows: E, widths: [30, 44, 10, 14, 16] },
      { name: 'Month by month', headers: ['Month', ...title.slice(1)], rows: M, widths: [9, ...rest.map(() => 18)] },
    ].map(s => ({ ...s, wide: true }));
  }
  return { sheets };
})();
if (typeof module !== 'undefined') module.exports = WHS_CASEBOOK;
