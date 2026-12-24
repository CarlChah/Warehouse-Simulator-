/* Scorecards used by the live dashboard and the report: one set of KPI names, definitions and benchmarks,
   the status of each value (meets / watch / misses), the headline for a day, and the labor rate both tools use.
   A day is only "on plan" when every benchmarked KPI meets its benchmark, so a day with delays never reads as fine. */
const SCORE = (() => {
  // dir: 'max' = lower is better (value must stay at or under the limits), 'min' = higher is better
  const BENCH = {
    wait: { label: 'Average wait, gate to door', unit: 'min', dir: 'max', good: 30, warn: 60, note: 'suggested target' },
    turn: { label: 'Turn time, live trucks', unit: 'min', dir: 'max', good: 120, warn: 150, note: '2 h is the free time carriers allow before detention' },
    held: { label: 'Trucks held past free time', unit: '%', dir: 'max', good: 10, warn: 20, note: 'about 1 stop in 10 runs past free time across the industry' },
    lateOut: { label: 'Late outbound trailers', unit: '%', dir: 'max', good: 0, warn: 10, note: 'left more than 15 min after cut-off' },
    onTime: { label: 'Orders on their trailer', unit: '%', dir: 'min', good: 99, warn: 95, note: 'WERC 2026 on-time shipments: best in class 99.5%' },
    d2s: { label: 'Dock-to-stock', unit: 'h', dir: 'max', good: 4, warn: 8, note: 'truck arrival to putaway; WERC 2026 best in class under 3.1 h, consumer products median about 4.5 h in an earlier survey' },
    crew: { label: 'Busiest crew', unit: '%', dir: 'max', good: 85, warn: 95, note: '85% is the most a crew sustains over a shift' },
  };
  const SOURCES = [
    ['WERC DC Measures 2026 via Yale: dock-to-stock best in class under 3.1 h; on-time shipments best in class 99.5%', 'https://www.yale.com/4a4034/globalassets/coms/yale/north-america/documents/white-papers/yal-1558_werc2026updates_improvingdcmetricswhitepaper.pdf'],
    ['DC Velocity: consumer products median dock-to-stock 4.5 h (2.0 h best in class)', 'https://dcvelocity.com/articles/23128-performance-by-the-numbers'],
    ['BLS: warehousing and storage, average hourly earnings of production and nonsupervisory employees, $26.02 (Sep 2026, preliminary)', 'https://www.bls.gov/iag/tgs/iag493.htm'],
    ['BLS Employer Costs for Employee Compensation: transportation and material moving, benefits $11.59 on $25.06 of wages (46%)', 'https://www.bls.gov/news.release/ecec.t02.htm'],
  ];
  // status of one value: 'good' meets the benchmark, 'warn' is close, 'bad' misses it; null when there is nothing to judge
  // good: an optional benchmark the user set in place of the default; the amber band scales with it
  function status(key, v, good) {
    const b = BENCH[key]; if (!b || v == null || !isFinite(v)) return null;
    const g = good ?? b.good, w = good != null && b.good > 0 ? b.warn * good / b.good : b.warn;
    if (b.dir === 'max') return v <= g + 1e-9 ? 'good' : v <= Math.max(w, g) + 1e-9 ? 'warn' : 'bad';
    return v >= g - 1e-9 ? 'good' : v >= Math.min(w, g) - 1e-9 ? 'warn' : 'bad';
  }
  const fmtB = (key, v = BENCH[key].good) => { const b = BENCH[key]; return `${b.dir === 'max' ? '≤' : '≥'} ${v}${b.unit === '%' ? '%' : ' ' + b.unit}`; };
  const bench = key => `benchmark ${fmtB(key)}`;
  const WORD = { good: 'meets', warn: 'watch', bad: 'misses' }, ICON = { good: '✓', warn: '!', bad: '✕' };
  const pill = st => st ? `<span class="kst ${st}" title="${st === 'good' ? 'Meets the benchmark' : st === 'warn' ? 'Close to the limit' : 'Misses the benchmark'}">${ICON[st]} ${WORD[st]}</span>` : '';
  // headline for a day: items = [{ key, v }] with the benchmarked values
  // o.live: the day is still running, so the verdict is "so far", never a clean bill of health
  function headline(items, o = {}) {
    const r = items.map(x => ({ ...x, st: status(x.key, x.v, x.good) })).filter(x => x.st);
    const bad = r.filter(x => x.st === 'bad'), warn = r.filter(x => x.st === 'warn');
    const names = a => a.map(x => BENCH[x.key].label.toLowerCase()).join(', ');
    if (!r.length) return { st: null, text: o.live ? 'Nothing to score yet: the day has just started.' : 'No benchmarks to check yet.' };
    if (!bad.length && !warn.length) return { st: 'good', text: o.live ? `So far on plan: ${r.length} of ${r.length} benchmarks met. The day is not over.` : `On plan: meets all ${r.length} benchmarks.`, met: r.length, n: r.length };
    return { st: bad.length ? 'bad' : 'warn', met: r.length - bad.length - warn.length, n: r.length,
      text: `${o.live ? 'So far: ' : ''}${bad.length ? `misses ${bad.length} of ${r.length} benchmarks: ${names(bad)}.` : `meets ${r.length - warn.length} of ${r.length} benchmarks.`}${warn.length ? ` Close to the limit: ${names(warn)}.` : ''}`.replace(/^([a-z])/, c => c.toUpperCase()) };
  }
  // the CSS both tools add for the status pills and headline
  const CSS = `.kst{display:inline-flex;align-items:center;gap:3px;margin-top:3px;padding:1px 7px;border-radius:9px;font:600 10.5px/1.5 var(--body,system-ui);letter-spacing:.02em;white-space:nowrap}
.kst.good{background:rgba(74,222,128,.13);color:#86efac}.kst.warn{background:rgba(250,178,25,.15);color:#fcd27a}.kst.bad{background:rgba(208,59,59,.18);color:#f59b9b}
.khead{display:flex;gap:8px;align-items:flex-start;padding:8px 10px;margin:0 0 8px;border-radius:8px;font-size:12.5px;line-height:1.4;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.03)}
.khead b{font-weight:600}.khead.good{border-color:rgba(74,222,128,.35)}.khead.warn{border-color:rgba(250,178,25,.45)}.khead.bad{border-color:rgba(208,59,59,.5);background:rgba(208,59,59,.07)}
.khead i{font-style:normal;font-weight:700}.khead.good i{color:#86efac}.khead.warn i{color:#fcd27a}.khead.bad i{color:#f59b9b}`;
  const headHtml = h => h && h.st ? `<div class="khead ${h.st}" role="status"><i aria-hidden="true">${ICON[h.st]}</i><span>${h.text}</span></div>` : '';

  /* ---------- labor rate, shared by the tools through the browser's storage ---------- */
  const LABOR0 = { wage: 26.02, benefits: 46 };
  const KEY = 'whs.labor';
  function labor() {
    let v = null; try { v = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { v = null; }
    const wage = v && isFinite(v.wage) ? Math.min(80, Math.max(7.25, +v.wage)) : LABOR0.wage, benefits = v && isFinite(v.benefits) ? Math.min(100, Math.max(0, +v.benefits)) : LABOR0.benefits;
    return { wage, benefits, loaded: wage * (1 + benefits / 100), custom: !!v };
  }
  function setLabor(wage, benefits) { try { localStorage.setItem(KEY, JSON.stringify({ wage, benefits })); } catch (e) {} return labor(); }
  function resetLabor() { try { localStorage.removeItem(KEY); } catch (e) {} return labor(); }
  return { BENCH, SOURCES, status, bench, fmtB, pill, headline, headHtml, CSS, ICON, WORD, LABOR0, labor, setLabor, resetLabor };
})();
if (typeof module !== 'undefined') module.exports = SCORE;
