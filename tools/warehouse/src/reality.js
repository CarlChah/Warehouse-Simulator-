/* The simulated day against published warehouse figures: how fast people and machines work, and how long trucks and
   pallets wait. Each figure names where it comes from, so a reader can check it. Pure data and functions. */
const WHS_REAL = (() => {
  // lo to hi: the published range; dir 'max': published as an upper limit; top: the end of the scale it is drawn on
  const FIGS = [
    { k: 'cases', name: 'Cases a picker picks an hour', how: 'while on a trip, breaks left out', lo: 100, hi: 175, top: 250, say: '100 to 175',
      below: 'Long walks and waiting, in line at the wrapper for example, pull it down.', above: 'Big lines and short walks push it up.',
      src: [['Lucas Systems: 100 at an average center', 'https://www.lucasware.com/warehouse-order-picking-introduction/what-is-case-picking/'], ['Carter & Burgess: 134', 'https://www.cisco-eagle.com/blog/2014/02/12/quick-guide-to-order-picking-methods-productivity'], ['ASCM: 120 to 175', 'https://www.optioryx.com/blog/improving-warehouse-picking-performance']] },
    { k: 'walk', name: 'Picking time spent travelling', how: 'the rest is picking, stacking and paperwork', unit: '%', lo: 50, hi: 55, top: 100, say: '50 to 55%', near: 10,
      below: 'Several cases a stop, a shorter route or better slotting leave less of the trip for travel.', above: 'Small orders spread over many aisles: slotting and batching help most here.',
      src: [['Bartholdi and Hackman: about half', 'https://www.informs-sim.org/wsc17papers/includes/files/263.pdf'], ['Axioms 2023: 55%', 'https://www.optioryx.com/blog/improving-warehouse-picking-performance']] },
    { k: 'moves', name: 'Pallets a reach truck moves an hour', how: 'putaway, replenishment and full pallets', lo: 30, hi: 34.5, top: 60, say: 'about 32', near: 4,
      below: 'Long drives or high racks slow each move.', above: 'Short drives make each move quicker.', src: [['Carter & Burgess: 32 pallets put away', 'https://www.cisco-eagle.com/blog/2014/02/12/quick-guide-to-order-picking-methods-productivity']] },
    { k: 'wraps', name: 'Loads a stretch wrapper turns out an hour', how: 'while in use, loading and unloading included', lo: 20, hi: 25, top: 40, say: '20 to 25', near: 2,
      below: 'Pallets reach the machine more slowly than it can wrap.', above: 'Quicker than a semi-automatic machine: check the wrap time in the settings.', src: [['Uline H-1675: 20', 'https://www.uline.com/Product/Detail/H-1675/Stretch-Wrap-Machines/Uline-Semi-Automatic-Stretch-Wrap-Machine'], ['Lantech Q250: up to 25', 'https://www.lantech.com/product/q250/']] },
    { k: 'd2s', name: 'Dock to stock', how: 'from the truck\'s arrival to the pallet in its rack', unit: ' h', dec: 1, lo: 0, hi: 3.1, top: 8, dir: 'max', say: 'under 3.1 h at the best sites',
      ok: 'As quick as the best sites. The model has no inspection holds or missing paperwork, which take most sites longer.', above: 'Pallets wait on the dock: more reach trucks or steadier arrivals help.', src: [['WERC 2026, via Yale', 'https://www.yale.com/4a4034/globalassets/coms/yale/north-america/documents/white-papers/yal-1558_werc2026updates_improvingdcmetricswhitepaper.pdf']] },
    { k: 'held', name: 'Trucks kept over two hours', how: 'unloading or loading while the driver waits', unit: '%', lo: 0, hi: 9.9, top: 40, dir: 'max', say: '9.9% of stops',
      ok: 'Your trucks keep moving. Fewer doors or receivers, or more volume, make it climb.', above: 'More than the industry: doors, receivers or arrival times are the limit.', src: [['ATRI, 2023 stops', 'https://www.truckinginfo.com/10227983/truck-driver-detention-study-shows-some-improvement']] },
  ];
  const num = (f, v) => `${v.toFixed(f.dec && v < 10 ? f.dec : 0)}${f.unit || ''}`;
  // rates: what the engine measured. One row per figure the day has: where it falls, and why when it falls outside
  function rows(r) {
    return FIGS.filter(f => r[f.k] != null && isFinite(r[f.k])).map(f => {
      const v = r[f.k], near = f.near || 0, fits = v >= f.lo - 1e-9 && v <= f.hi + 1e-9, st = fits ? 'in' : v >= f.lo - near && v <= f.hi + near ? 'near' : 'out', side = v < f.lo ? 'below' : 'above';
      const word = f.dir === 'max' ? (fits ? 'Within it' : 'Over it') : fits ? 'In the range' : st === 'near' ? `A little ${side}` : side[0].toUpperCase() + side.slice(1);
      return { ...f, v, text: num(f, v), st, side, word, why: fits ? f.ok || '' : f[side] };
    });
  }
  function verdict(R) {
    const n = st => R.filter(x => x.st === st).length, a = n('in'), b = n('near'), c = n('out');
    return `${b + c ? `${a} of ${R.length}` : `All ${a}`} are where published figures say they should be${b ? `${c ? ',' : ' and'} ${b} ${b > 1 ? 'are' : 'is'} close` : ''}${c ? ` and ${c} ${c > 1 ? 'are' : 'is'} not` : ''}.`;
  }
  return { FIGS, rows, verdict };
})();
if (typeof module !== 'undefined') module.exports = WHS_REAL;
