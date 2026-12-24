/* How much detail the 3D floor draws. Level 0 is the full picture. The level only goes down when the measured time per
   picture says this computer is slow, and it comes back when there is room again. No page and no 3D code in here, so it
   runs in the tests as it is. */
const WHS_DETAIL = (() => {
  // px: share of the screen's own pixels, on an ordinary and on a double-density screen. sh: size of the shadow picture,
  // every: redraw the shadows each n pictures (at least every two seconds). still: what stands still is drawn once and kept
  // while the camera rests; only then do moving things cast no shadow. edges: smooth edges on that part. wood: pallets with their boards.
  const LEVELS = [
    { px: [1, 1], sh: 2048, every: 1, wood: true },
    { px: [0.9, 0.75], sh: 2048, every: 2, wood: true },
    { px: [0.85, 0.65], sh: 1024, still: true, edges: true, wood: true },
    { px: [0.75, 0.52], sh: 1024, still: true, edges: true },
    { px: [0.65, 0.42], sh: 1024, still: true },
  ];
  const LOW = LEVELS.length - 1, SLOW = 23, BAD = 60, GOOD = 17.8, SPAN = 700;   // milliseconds: under 43 pictures a second is slow
  const ratio = (level, dpr) => { const d = Math.min(dpr || 1, 2), k = Math.max(0, Math.min(1, d - 1)), p = LEVELS[level].px; return d * (p[0] + (p[1] - p[0]) * k); };

  // mode: 'auto' measures, 'smooth' stays on the light side, 'best' never gives up detail
  function create(level, mode, onLevel) {
    let win = [], sum = 0, skip = 3, slow = 0, good = 0, tries = 0, down = null, up = null, limit = SLOW;
    const c = { level: 0, mode, ms: 0 }, top = () => c.mode === 'smooth' ? 2 : 0, fix = l => c.mode === 'best' ? 0 : Math.max(top(), Math.min(LOW, l));
    const go = l => { win = []; sum = 0; skip = 3; slow = good = 0; l = fix(l); if (l !== c.level) { c.level = l; onLevel(l); } };
    c.level = fix(level);
    c.rest = () => { win = []; sum = 0; skip = Math.max(skip, 1); };   // the picture stood still: the next gap says nothing about speed
    c.setMode = m => { c.mode = m; tries = 0; down = up = null; limit = SLOW; go(m === 'best' ? 0 : c.level); };
    c.set = l => go(l);
    c.tick = ms => {
      if (!(ms > 0) || ms > 4000) return c.rest(); if (skip > 0) { skip--; return; }
      win.push(ms); sum += ms; if (win.length < 3 || sum < SPAN) return;
      win.sort((a, b) => a - b); const cut = Math.floor(win.length / 10), w = win.slice(cut, win.length - cut), t = c.ms = w.reduce((a, b) => a + b, 0) / w.length; win = []; sum = 0;   // a few odd ones do not count
      if (c.mode === 'best') return;
      if (down) {   // did the last step down help? if two of them change nothing, the picture is not what is slow: put it back
        if (t < down.ms * 0.92) down = null; else if (++down.n < 2 && c.level < LOW) return go(c.level + 1); else { const d = down; down = null; limit = Math.max(limit, d.ms * 1.3); return go(d.level); }
      }
      if (t > limit) {
        good = 0; slow++; if (up) { const u = up; up = null; tries++; return go(u); }
        if (c.level < LOW && slow >= (t > BAD ? 1 : t > 33 ? 2 : 3)) { down = { level: c.level, ms: t, n: 0 }; go(t > 120 ? LOW : t > BAD ? c.level + 2 : c.level + 1); }
      } else {
        slow = 0; if (up && good > 3) up = null; good = t < GOOD ? good + 1 : 0;
        if (c.level > top() && tries < 3 && good >= 8 * 3 ** tries) { up = c.level; go(c.level - 1); }
      }
    };
    return c;
  }
  return { create, LEVELS, LOW, ratio };
})();
if (typeof module !== 'undefined') module.exports = WHS_DETAIL;
