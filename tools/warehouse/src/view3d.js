/* The 3D floor view. It draws the same simulation as the 2D floor: nothing here changes a result.
   Floor plan feet map straight to the scene: x is east, z is south (the plan's y) and y is up. The building floor sits at 0
   and the yard 4 ft lower, so a trailer's deck lines up with the dock.
   create(canvas, api) returns { draw, resize, pick, preset, tour, ... }; it needs the THREE global from vendor/three.min.js. */
const WHS_VIEW3D = (() => {
  const T = typeof THREE !== 'undefined' ? THREE : null;
  const YARD = -4, DECK = 0.02;
  const PAL = {
    floor: '#84888d', slab: '#6c7075', wall: '#d5d9dd', wallBand: '#3b74c4', curb: '#a9adb2',
    post: '#2d5b9e', beam: '#dd7a1f', tape: '#e8a90c', wood: '#a37b4d', load: '#c9a06a', inb: '#9085e9', out: '#3987e5', alert: '#d03b3b', dark: '#1c1e22', steel: '#8d9299', white: '#eef0f2', glass: '#24384d',
    belt: '#2f3238', rail: '#7d8490', crane: '#e0662a', A: '#4b92f1', B: '#3b74c4', C: '#2f5c99', D: '#264973',
  };
  const TRACTOR = ['#c23b32', '#2e5fa3', '#e3e6e9', '#3b3f46', '#2c7a5b', '#d2892b'];
  const FD = "'Barlow Condensed','Arial Narrow',sans-serif";
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, v) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
  const angTo = (a, b) => { let d = (b - a) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d; };
  const hash = n => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

  // soft: the browser draws 3D without help from a graphics card, which is many times slower
  let soft = false;
  function supported() {
    if (!T) return false;
    try {
      const ask = o => document.createElement('canvas').getContext('webgl2', o); let g = ask({ failIfMajorPerformanceCaveat: true }); if (!g) { soft = true; g = ask(); } if (!g) return false;
      const d = g.getExtension('WEBGL_debug_renderer_info'); if (d && /swiftshader|llvmpipe|softpipe|software|basic render/i.test(g.getParameter(d.UNMASKED_RENDERER_WEBGL) || '')) soft = true;
      const x = g.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); return true;
    } catch (e) { return false; }
  }

  /* ---------- one mesh out of many simple shapes, with a color per shape ---------- */
  class Builder {
    constructor() { this.p = []; this.n = []; this.c = []; this.i = []; this.v = 0; this.m = new T.Matrix4(); this.col = new T.Color(); }
    add(geo, m, color) {
      const g = geo, P = g.attributes.position, N = g.attributes.normal, e = m.elements, c = this.col.set(color);
      for (let k = 0; k < P.count; k++) {
        const x = P.getX(k), y = P.getY(k), z = P.getZ(k), a = N.getX(k), b = N.getY(k), d = N.getZ(k);
        this.p.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
        // the shapes are only stretched along their own axes, so dividing by the squared scale gives the true normal
        const sx = e[0] * e[0] + e[1] * e[1] + e[2] * e[2] || 1, sy = e[4] * e[4] + e[5] * e[5] + e[6] * e[6] || 1, sz = e[8] * e[8] + e[9] * e[9] + e[10] * e[10] || 1;
        const nx = e[0] * a / sx + e[4] * b / sy + e[8] * d / sz, ny = e[1] * a / sx + e[5] * b / sy + e[9] * d / sz, nz = e[2] * a / sx + e[6] * b / sy + e[10] * d / sz, l = Math.hypot(nx, ny, nz) || 1;
        this.n.push(nx / l, ny / l, nz / l); this.c.push(c.r, c.g, c.b);
      }
      const I = g.index; for (let k = 0; k < I.count; k++) this.i.push(this.v + I.getX(k));
      this.v += P.count; return this;
    }
    box(x0, y0, z0, x1, y1, z1, color) { return this.add(UNIT.box, this.m.makeScale(x1 - x0, y1 - y0, z1 - z0).setPosition((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), color); }
    cyl(x, y0, y1, z, r, color, geo) { return this.add(geo || UNIT.cyl, this.m.makeScale(r, y1 - y0, r).setPosition(x, (y0 + y1) / 2, z), color); }
    wheel(x, y, z, r, w, color) { const m = new T.Matrix4().makeRotationX(Math.PI / 2); m.multiply(new T.Matrix4().makeScale(r, w, r)); m.setPosition(x, y, z); return this.add(UNIT.cyl, m, color); }
    // a block whose top may be smaller, moved or sloped: x0, x1 and half width at the bottom and at the top, then the heights (back and front of the top)
    hull(x0, x1, w, y0, X0, X1, W, y1, y2, color, z = 0) {
      const V = [[x0, y0, z - w], [x1, y0, z - w], [x1, y0, z + w], [x0, y0, z + w], [X0, y1, z - W], [X1, y2, z - W], [X1, y2, z + W], [X0, y1, z + W]], c = this.col.set(color);
      for (const f of [[4, 7, 6, 5], [0, 1, 2, 3], [1, 5, 6, 2], [0, 3, 7, 4], [3, 2, 6, 7], [0, 4, 5, 1]]) {
        const [a, b, d] = [V[f[0]], V[f[1]], V[f[2]]], u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1;
        for (const k of f) { this.p.push(...V[k]); this.n.push(n[0] / l, n[1] / l, n[2] / l); this.c.push(c.r, c.g, c.b); } this.i.push(this.v, this.v + 1, this.v + 2, this.v, this.v + 2, this.v + 3); this.v += 4;
      }
      return this;
    }
    ball(x, y, z, r, color, sy = 1) { return this.add(UNIT.ball, this.m.makeScale(r, r * sy, r).setPosition(x, y, z), color); }
    geo() {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3)); g.setIndex(this.i);
      return g;
    }
  }
  let UNIT = null;
  const unit = () => UNIT || (UNIT = { box: new T.BoxGeometry(1, 1, 1), cyl: new T.CylinderGeometry(1, 1, 1, 14), ball: new T.SphereGeometry(1, 12, 8), cone: new T.ConeGeometry(1, 1, 9) });

  /* ---------- people and vehicles; the front of each points along +x ---------- */
  const SKIN = '#c58f6b', PANTS = '#2b3442';
  function person(b, x, y, vest, hat) {
    b.box(x - 0.3, y, -0.55, x + 0.3, y + 2.7, -0.08, PANTS); b.box(x - 0.3, y, 0.08, x + 0.3, y + 2.7, 0.55, PANTS);
    b.box(x - 0.4, y + 2.6, -0.72, x + 0.4, y + 4.75, 0.72, vest); b.box(x - 0.43, y + 3.3, -0.75, x + 0.43, y + 3.55, 0.75, '#e9ecc0');
    b.box(x - 0.2, y + 2.9, -1.05, x + 0.7, y + 4.5, -0.74, vest); b.box(x - 0.2, y + 2.9, 0.74, x + 0.7, y + 4.5, 1.05, vest);
    b.ball(x, y + 5.3, 0, 0.5, SKIN, 1.1); b.ball(x, y + 5.55, 0, 0.58, hat || '#f2f3f4', 0.75);
  }
  function vehicleGeos() {
    const V = {}, mk = f => { const b = new Builder(); f(b); return b.geo(); };
    const jack = col => mk(b => {
      b.box(-2, 0.35, -1.4, 0.9, 1.5, 1.4, col); b.box(-2, 1.5, -1.4, -1.2, 3.6, 1.4, col); b.box(-1.9, 3.6, -1.1, -1.3, 4, 1.1, PAL.dark); b.box(-1.15, 1.5, -1.2, 0.85, 1.58, 1.2, PAL.dark);
      b.box(-5.7, 0.18, -1.15, -2, 0.42, -0.5, PAL.steel); b.box(-5.7, 0.18, 0.5, -2, 0.42, 1.15, PAL.steel);
      for (const z of [-1.15, 1.15]) { b.wheel(0.3, 0.45, z, 0.45, 0.3, PAL.dark); b.wheel(-5, 0.2, z * 0.7, 0.2, 0.4, PAL.dark); }
    });
    const reach = (col, auto) => mk(b => {
      b.box(-4.4, 0.35, -1.95, -0.6, 2.6, 1.95, col); b.box(-4.4, 2.6, -1.95, -3.4, 4.2, 1.95, col); b.box(-0.6, 0.35, -1.95, 1.2, 1.2, -1.2, PAL.dark); b.box(-0.6, 0.35, 1.2, 1.2, 1.2, 1.95, PAL.dark);
      b.box(-4.42, 1.2, -1.97, -0.58, 1.45, 1.97, '#f4c430');
      for (const [x, z] of [[-4.1, -1.7], [-4.1, 1.7], [-0.7, -1.7], [-0.7, 1.7]]) b.box(x - 0.1, 2.6, z - 0.1, x + 0.1, 7.5, z + 0.1, PAL.dark);
      for (let k = 0; k < 5; k++) b.box(-4.2, 7.4, -1.8 + k * 0.85, -0.6, 7.55, -1.6 + k * 0.85, PAL.dark);
      for (const z of [-1.1, 1.1]) b.box(1, 0.4, z - 0.16, 1.45, 9.5, z + 0.16, '#3a3d44');
      b.box(1, 9.2, -1.2, 1.4, 9.5, 1.2, '#3a3d44');
      for (const z of [-1.75, 1.75]) { b.wheel(0.9, 0.5, z, 0.5, 0.45, PAL.dark); b.wheel(-3.6, 0.6, z, 0.6, 0.45, PAL.dark); }
      if (auto) { b.cyl(-2.3, 7.55, 8.3, 0, 0.55, '#8fd0ff'); b.box(-3.3, 2.6, -1.4, -0.9, 3.5, 1.4, PAL.dark); b.box(-0.62, 1.6, -1.6, -0.5, 2.2, 1.6, '#8fd0ff'); }
      else { b.box(-3.2, 2.6, -0.7, -1.7, 2.9, 0.7, PAL.dark); b.cyl(-2.4, 7.55, 8.05, 0, 0.35, '#ffb02e'); }
    });
    V.fork = mk(b => { b.box(1.4, 0.1, -1.3, 1.7, 3.4, 1.3, PAL.steel); b.box(1.6, 0.05, -1.2, 5.3, 0.26, -0.7, '#b8bdc4'); b.box(1.6, 0.05, 0.7, 5.3, 0.26, 1.2, '#b8bdc4'); });
    V.mast = mk(b => { for (const z of [-0.85, 0.85]) b.box(1.05, 0, z - 0.12, 1.35, 1, z + 0.12, PAL.steel); });   // stretched to the fork height
    V.amr = mk(b => { b.box(-2.3, 0.25, -2, 2.3, 1, 2, '#e8ecee'); b.box(-2.34, 0.45, -2.04, 2.34, 0.65, 2.04, '#35e0a1'); b.box(-1.9, 1, -1.6, 1.9, 1.1, 1.6, PAL.dark); });
    V.jack = jack; V.reach = reach;
    V.rider = vest => mk(b => person(b, 0, 0, vest));
    return V;
  }

  /* ---------- tractor and 45 ft trailer body; x = 0 is the trailer's rear doors ---------- */
  function truckGeos() {
    const mk = f => { const b = new Builder(); f(b); return b.geo(); }, g = YARD;
    const under = mk(b => {
      b.box(0, -0.35, -4.2, 45, 0, 4.2, '#a08a68'); b.box(1, -1.1, -1.8, 44, -0.35, -1.2, '#2b2d31'); b.box(1, -1.1, 1.2, 44, -0.35, 1.8, '#2b2d31');
      b.box(0, -0.9, -4.2, 0.3, 0, 4.2, '#2b2d31'); b.box(0.1, g + 1.6, -3, 0.3, g + 2, 3, '#c23b32');
      for (const x of [5, 9.2]) for (const z of [-3.4, 3.4]) { b.wheel(x, g + 1.7, z, 1.7, 1.5, '#17181a'); b.wheel(x, g + 1.7, z, 0.8, 1.56, '#9aa0a6'); }
      for (const z of [-2.6, 2.6]) b.box(34, g + 0.2, z - 0.2, 34.5, -0.4, z + 0.2, '#6b7078');
      b.box(14, g + 1.4, -4.15, 32, -0.5, -4.05, '#c4c8cc'); b.box(14, g + 1.4, 4.05, 32, -0.5, 4.15, '#c4c8cc');
    });
    const shell = mk(b => {
      b.box(0.2, 0, -4.25, 45, 9.4, -4.05, PAL.white); b.box(0.2, 0, 4.05, 45, 9.4, 4.25, PAL.white); b.box(44.8, 0, -4.25, 45, 9.4, 4.25, PAL.white);
      for (let x = 3; x < 44; x += 4) { b.box(x, 0.3, -4.3, x + 0.12, 9.2, -4.25, '#cfd4d8'); b.box(x, 0.3, 4.25, x + 0.12, 9.2, 4.3, '#cfd4d8'); }
      b.box(36, 8, -2.6, 45.8, 8.05, 2.6, PAL.white);
    });
    const roof = mk(b => b.box(0.2, 9.4, -4.25, 45, 9.55, 4.25, '#f7f8f9'));
    const doors = mk(b => { b.box(0, 0.1, -4.2, 0.2, 9.4, -0.05, '#dfe3e6'); b.box(0, 0.1, 0.05, 0.2, 9.4, 4.2, '#dfe3e6'); for (const z of [-2.6, -1, 1, 2.6]) b.box(-0.08, 0.3, z - 0.06, 0, 9.2, z + 0.06, '#8d9299'); });
    const band = mk(b => { b.box(37, 0.05, -4.32, 40, 9.35, -4.24, '#ffffff'); b.box(37, 0.05, 4.24, 40, 9.35, 4.32, '#ffffff'); b.box(10, 6.2, -4.31, 37, 7.4, -4.24, '#ffffff'); b.box(10, 6.2, 4.24, 37, 7.4, 4.31, '#ffffff'); });
    const frame = mk(b => {
      b.box(40.5, g + 2.2, -1.6, 57, g + 3, 1.6, '#222428');
      for (const x of [43, 47]) for (const z of [-3.2, 3.2]) { b.wheel(x, g + 1.7, z, 1.7, 1.7, '#17181a'); b.wheel(x, g + 1.7, z, 0.8, 1.76, '#b6bbc0'); }
      for (const z of [-3.5, 3.5]) { b.wheel(54.6, g + 1.7, z, 1.7, 1, '#17181a'); b.wheel(54.6, g + 1.7, z, 0.85, 1.06, '#b6bbc0'); }
      for (const z of [-3.35, 3.35]) { const m = z > 0 ? 1 : -1; b.cyl(46.9, g + 3, 9.3, z, 0.27, '#d5dade'); b.box(48.6, g + 1.2, Math.min(z - 0.75, z + 0.75), 52.6, g + 3.1, Math.max(z - 0.75, z + 0.75), '#b9c0c6'); b.box(49.6, g + 3.1, Math.min(z, z + m * 0.8), 51.8, g + 3.3, Math.max(z, z + m * 0.8), '#30343a'); }
      b.box(57.1, g + 1, -3.9, 57.7, g + 2.5, 3.9, '#d3d8dc'); b.box(57.68, g + 1.5, -2.2, 57.74, g + 2.1, 2.2, '#2a2d31');
      b.hull(51.96, 53.42, 3.2, 1.95, 51.0, 52.02, 3.1, 4.95, 4.95, PAL.glass);   // windshield
      for (const z of [-1, 1]) { b.box(50.2, 2, Math.min(z * 3.78, z * 3.9), 52.3, 4.5, Math.max(z * 3.78, z * 3.9), PAL.glass); b.box(47.2, 2.4, Math.min(z * 3.78, z * 3.9), 48.6, 3.9, Math.max(z * 3.78, z * 3.9), PAL.glass); b.box(52.1, 1.7, Math.min(z * 4.2, z * 4.75), 52.5, 3.9, Math.max(z * 4.2, z * 4.75), '#1c1e22'); b.box(52.2, 2.6, Math.min(z * 3.7, z * 4.3), 52.35, 2.8, Math.max(z * 3.7, z * 4.3), '#1c1e22'); }
      b.box(57.02, g + 2.7, -1.75, 57.24, 0.55, 1.75, '#c9ced3'); for (let k = 0; k < 7; k++) b.box(57.22, g + 2.9 + k * 0.23, -1.6, 57.27, g + 3 + k * 0.23, 1.6, '#2a2d31');
      b.box(41.2, g + 3, -1.7, 45.6, g + 3.35, 1.7, '#3a3d42');
    });
    const cab = mk(b => {   // painted parts, white here so the material color shows
      b.hull(46.6, 53.5, 3.85, g + 2.9, 46.6, 53.4, 3.8, 1.9, 1.9, '#ffffff'); b.hull(46.6, 53.4, 3.8, 1.9, 46.6, 52, 3.6, 5.1, 5.1, '#ffffff'); b.hull(46.6, 52, 3.6, 5.1, 46.6, 48.9, 3.3, 9, 8.7, '#ffffff');
      b.hull(53.3, 57.05, 2.55, g + 2.6, 53.2, 56.8, 2.25, 1.85, 0.75, '#ffffff'); for (const z of [-3.1, 3.1]) b.hull(52.7, 56.7, 0.62, g + 3.3, 53.2, 56.2, 0.55, g + 4.1, g + 3.9, '#ffffff', z);
    });
    const lights = mk(b => { for (const z of [-3.05, 3.05]) b.box(56.55, g + 2.7, z - 0.5, 56.85, g + 3.5, z + 0.5, '#ffffff'); for (const z of [-2.4, -1.2, 0, 1.2, 2.4]) b.box(51.75, 5.1, z - 0.2, 52, 5.3, z + 0.2, '#ffc46b'); });
    const tail = mk(b => { b.box(-0.05, -0.8, -4, 0.05, -0.3, -3, '#ff3b30'); b.box(-0.05, -0.8, 3, 0.05, -0.3, 4, '#ff3b30'); });
    return { under, shell, roof, doors, band, frame, cab, lights, tail };
  }

  /* ---------- text ---------- */
  const texCache = new Map();
  function labelTex(text, o) {
    const key = text + '|' + (o.bg || '') + '|' + (o.fg || '') + '|' + (o.bar || '') + '|' + (o.sub || '');
    let e = texCache.get(key); if (e) { texCache.delete(key); texCache.set(key, e); return e; }
    const c = document.createElement('canvas'), g = c.getContext('2d'), fs = 44, f1 = `700 ${fs}px ${FD}`, f2 = `600 30px ${FD}`;
    g.font = f1; let w = g.measureText(text).width; if (o.sub) { g.font = f2; w = Math.max(w, g.measureText(o.sub).width); }
    const pad = 18, h = o.sub ? 96 : 60; c.width = Math.ceil(w + pad * 2 + (o.bar ? 10 : 0)); c.height = h;
    g.fillStyle = o.bg || 'rgba(14,15,18,.9)'; g.beginPath(); if (g.roundRect) g.roundRect(0, 0, c.width, h, 12); else g.rect(0, 0, c.width, h); g.fill();
    let x = pad; if (o.bar) { g.fillStyle = o.bar; g.beginPath(); if (g.roundRect) g.roundRect(0, 0, 12, h, [12, 0, 0, 12]); else g.rect(0, 0, 12, h); g.fill(); x += 10; }
    g.fillStyle = o.fg || '#f3f2ef'; g.textBaseline = 'middle'; g.font = f1; g.fillText(text, x, o.sub ? 34 : h / 2 + 2);
    if (o.sub) { g.font = f2; g.fillStyle = o.subFg || '#c4c3bf'; g.fillText(o.sub, x, 72); }
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; e = { t, r: c.width / h, h };
    texCache.set(key, e);
    if (texCache.size > 420) { const [k, old] = texCache.entries().next().value; texCache.delete(k); old.t.dispose(); }
    return e;
  }
  function board(text, w, h, bg, fg) {   // a painted sign
    const c = document.createElement('canvas'); c.width = 256; c.height = Math.round(256 * h / w); const g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); let fs = c.height * 0.78; g.font = `700 ${fs}px ${FD}`; const mw = g.measureText(text).width; if (mw > 230) { fs *= 230 / mw; g.font = `700 ${fs}px ${FD}`; }
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, c.height / 2 + fs * 0.05);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
    return new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: t, toneMapped: false }));
  }

  /* ================= the view ================= */
  // o.mode: 'auto', 'smooth' or 'best'; o.level: the detail that worked here last time (see detail.js)
  function create(canvas, api, o = {}) {
    unit(); const D = WHS_DETAIL, mode = o.mode || 'auto', from = o.level != null ? o.level : soft ? 3 : mode === 'smooth' ? 2 : 0, edges = mode === 'best' || !(soft || from >= D.LOW);
    const renderer = new T.WebGLRenderer({ canvas, antialias: edges, powerPreference: 'high-performance' });
    renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
    const scene = new T.Scene(); scene.fog = new T.Fog('#c2d1dc', 700, 2200);
    const cam = new T.PerspectiveCamera(42, 1.6, 2, 4000);
    const ctl = new T.OrbitControls(cam, canvas);
    Object.assign(ctl, { enableDamping: true, dampingFactor: 0.09, maxPolarAngle: 1.52, minDistance: 12, maxDistance: 1500, screenSpacePanning: false, zoomToCursor: true });
    const hemi = new T.HemisphereLight('#eaf2fb', '#6a6660', 1.7), sun = new T.DirectionalLight('#fff1dc', 2.2);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.6;
    scene.add(hemi, sun, sun.target);

    const M = {
      vc: new T.MeshLambertMaterial({ vertexColors: true }), paint: {},
      shell: new T.MeshLambertMaterial({ vertexColors: true }), ghost: new T.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.2, depthWrite: false }),
      caster: new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
      lamp: new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), lampOff: new T.MeshLambertMaterial({ vertexColors: true }),
    };
    const SC = WHS_SCENERY.create(T, YARD, Builder, unit), LOOK = SC.LOOK;
    const paint = c => M.paint[c] || (M.paint[c] = new T.MeshLambertMaterial({ color: c, vertexColors: true }));
    const VG = vehicleGeos(), TG = truckGeos(), roleGeo = {};
    const geoFor = (role, col) => roleGeo[role] || (roleGeo[role] = {
      veh: role === 'amr' ? VG.amr : ['forklift', 'autofork', 'agv', 'driver'].includes(role) ? VG.reach(col, role === 'autofork' || role === 'agv') : VG.jack(col), rider: VG.rider(col) });
    const base = new T.Group(), mov = new T.Group(), fx = new T.Group(); mov.add(fx); scene.add(base, mov);   // what stands still, and what moves

    const TEX = Math.min(renderer.capabilities.maxTextureSize, Math.min(screen.width, screen.height) < 700 ? 2048 : 4096);   // phones get smaller floor pictures
    const S = { sim: null, key: '', stat: null, w: 0, h: 0, stock: null, agents: new Map(), trucks: new Map(), doors: [], walls: [], dyn: null, tags: null, last: 0, n: 0, mk: 0, wake: 0, seen: {}, cast: true, fly: null, follow: null, tour: null, user: false, cells: [], cranes: [], wrap: [], lift: new Map() };
    const m4 = new T.Matrix4(), q4 = new T.Quaternion(), v3 = new T.Vector3(), s3 = new T.Vector3(), col = new T.Color(), UP = new T.Vector3(0, 1, 0), ZERO = new T.Matrix4().makeScale(0, 0, 0);

    // only the part of a list that changed goes to the graphics card
    const send = (a, from, n) => { if (!a || n <= 0) return; a.clearUpdateRanges(); a.addUpdateRange(from * a.itemSize, n * a.itemSize); a.needsUpdate = true; };
    base.add(SC.dome);
    /* pallets that move: staged, carried, on conveyors and in trailers */
    const DYN = 1400, dynM = SC.loads(DYN); dynM.instanceMatrix.setUsage(T.DynamicDrawUsage); dynM.userData.kind.setUsage(T.DynamicDrawUsage); dynM.castShadow = dynM.userData.casts = true;
    const tagGeo = new T.BoxGeometry(3.5, 0.5, 3.72); const tagM = new T.InstancedMesh(tagGeo, new T.MeshLambertMaterial(), DYN); tagM.instanceMatrix.setUsage(T.DynamicDrawUsage); tagM.frustumCulled = false; tagM.setColorAt(0, col);
    mov.add(dynM, tagM); let nDyn = 0, nTag = 0;
    const TINT = ['#ffffff', '#f4ead8', '#fbf5ea', '#e9dcc4', '#f1efe9', '#ded2bd'].map(c => new T.Color(c)), C_WRAP = new T.Color('#eef6fb');
    // how each product is packed, once per product list
    const lookFor = sku => { const SK = S.sim.plan.skus; if (S.lookOf !== SK) { S.lookOf = SK; S.looks = SK.map((k, i) => SC.lookOf({ i, cat: k.cat, desc: k.desc })); } return S.looks[sku] ?? LOOK.big; };
    // a pallet p at (x, y, z), turned by rot; carriers color the band on outbound pallets
    function pallet(p, x, y, z, rot, carriers, light) {
      if (nDyn >= DYN) return;
      const id = Math.abs((p.sku ?? p.carrier ?? 0) | 0), out = p.kind === 'out'; let h = 4.6;
      if (out) h = p.empty || !p.cases ? 0.47 : p.full ? 4.8 : 1.2 + 3.9 * Math.sqrt(clamp(p.cases / 40, 0, 1));
      q4.setFromAxisAngle(UP, rot || 0); dynM.setMatrixAt(nDyn, m4.compose(v3.set(x, y, z), q4, s3.set(1, h, 1)));
      dynM.userData.kind.setX(nDyn, p.wrapped ? LOOK.wrap : out && !p.full ? LOOK.small : p.sku == null ? LOOK.big : lookFor(id));
      col.copy(TINT[id % 6]); if (light) col.lerp(C_WRAP, light); dynM.setColorAt(nDyn++, col);
      if (out && carriers && carriers[p.carrier] && h > 1) { tagM.setMatrixAt(nTag, m4.compose(v3.set(x, y + h * 0.55, z), q4, s3.set(1, 1, 1))); tagM.setColorAt(nTag++, col.set(carriers[p.carrier].color)); }
    }

    /* selection ring, route line, follow marker */
    const ring = new T.Mesh(new T.RingGeometry(4.2, 5, 40), new T.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, depthTest: false, side: T.DoubleSide, toneMapped: false })); ring.rotation.x = -Math.PI / 2; ring.renderOrder = 5; ring.visible = false;
    const pathGeo = new T.BufferGeometry(); pathGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(3 * 600), 3)); const pathL = new T.Line(pathGeo, new T.LineBasicMaterial({ color: '#8fd0ff', transparent: true, opacity: 0.95, toneMapped: false, depthTest: false })); pathL.frustumCulled = false; pathL.visible = false; pathL.renderOrder = 4;
    const selBox = new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial({ color: '#8fd0ff', transparent: true, opacity: 0.35, depthTest: false, toneMapped: false })); selBox.visible = false; selBox.renderOrder = 5;
    fx.add(ring, pathL, selBox);
    const alertGeo = new T.RingGeometry(3.6, 4.8, 28), alertMat = new T.MeshBasicMaterial({ color: '#ff4d42', transparent: true, opacity: 0.9, side: T.DoubleSide, toneMapped: false, depthWrite: false }), alerts = [];
    const alertAt = (i, x, z, k) => { let a = alerts[i]; if (!a) { a = new T.Mesh(alertGeo, alertMat); a.rotation.x = -Math.PI / 2; alerts.push(a); fx.add(a); } a.visible = true; a.position.set(x, 0.12, z); a.scale.setScalar(0.8 + 0.35 * k); };
    const dropMat = new T.MeshBasicMaterial({ color: '#ff4d42', transparent: true, opacity: 0.3, depthWrite: false, toneMapped: false }), dropM = [], stopMat = new T.MeshBasicMaterial({ color: '#f6b73c', toneMapped: false }), stopM = [], issueL = [];

    function sprite(size) { const s = new T.Sprite(new T.SpriteMaterial({ transparent: true, depthTest: false, sizeAttenuation: false, toneMapped: false, fog: false })); s.userData.size = size; s.renderOrder = 10; s.center.set(0.5, 0); return s; }
    function setLabel(s, text, o = {}) { const k = text + (o.sub || '') + (o.bg || '') + (o.bar || ''); if (s.userData.k === k) return; s.userData.k = k; const e = labelTex(text, o), h = s.userData.size * e.h / 60; if (!s.material.map) s.material.needsUpdate = true; s.material.map = e.t; s.userData.dim = [h * e.r, h]; sizeLabel(s); }
    // label size in screen pixels, whatever the window height
    function sizeLabel(s) { const d = s.userData.dim; if (!d) return; const k = 2 * Math.tan(cam.fov * Math.PI / 360) / Math.max(200, S.h || 600); s.scale.set(d[0] * k, d[1] * k, 1); }

    // labels that would cover one another: trucks and problems move up, people's names give way; the nearest one keeps its place
    const taken = [], lp = new T.Vector3();
    function spreadLabels() {
      const W = S.w || 1200, H = S.h || 600, L = []; for (const o of S.trucks.values()) if (o.lab.visible) L.push(o.lab); for (const s of issueL) if (s.visible) L.push(s); const nT = L.length; for (const o of S.agents.values()) if (o.lab.visible) L.push(o.lab);
      for (const s of L) { s.getWorldPosition(lp); s.userData.far = lp.distanceTo(cam.position); lp.project(cam); s.userData.at = lp.z < 1 ? [(lp.x + 1) / 2 * W, (1 - lp.y) / 2 * H] : null; }
      taken.length = 0; const T0 = L.slice(0, nT).sort((a, b) => a.userData.far - b.userData.far), P0 = L.slice(nT).sort((a, b) => a.userData.far - b.userData.far);
      const hits = (x0, y0, x1, y1) => taken.find(q => x0 < q[2] && x1 > q[0] && y0 < q[3] && y1 > q[1]);
      for (const s of T0) { const p = s.userData.at, d = s.userData.dim; if (!p || !d) continue; let y = p[1], q; const x0 = p[0] - d[0] / 2 - 2, x1 = p[0] + d[0] / 2 + 2; for (let n = 0; n < 9 && (q = hits(x0, y - d[1], x1, y)); n++) y = q[1] - 2; taken.push([x0, y - d[1], x1, y]); s.center.y = -(p[1] - y) / d[1]; }
      for (const s of P0) { const p = s.userData.at, d = s.userData.dim; if (!p || !d) continue; const r = [p[0] - d[0] / 2, p[1] - d[1], p[0] + d[0] / 2, p[1]]; if (!s.userData.keep && hits(...r)) s.visible = false; else taken.push(r); }
    }

    function dispose(g) { g.traverse(o => { if (o.geometry && !o.userData.keep) o.geometry.dispose(); if (o.userData.own && o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } }); g.removeFromParent(); }
    const own = m => { m.userData.own = true; return m; };

    /* ---------- the floor, painted once per layout ---------- */
    function floorTex(G, sim) {
      const k = Math.min(TEX / G.W, TEX / G.H, 11), c = document.createElement('canvas'); c.width = Math.round(G.W * k); c.height = Math.round(G.H * k);
      const g = c.getContext('2d'); g.scale(k, k); g.fillStyle = PAL.floor; g.fillRect(0, 0, G.W, G.H);
      for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${hash(i) > 0.5 ? '255,255,255' : '0,0,0'},${0.004 + 0.01 * hash(i + 3)})`; const r = 3 + 16 * hash(i + 9); g.beginPath(); g.ellipse(G.W * hash(i * 3 + 1), G.H * hash(i * 5 + 2), r, r * 0.6, 3 * hash(i), 0, 7); g.fill(); }
      g.strokeStyle = 'rgba(30,32,36,.2)'; g.lineWidth = 0.14; g.beginPath(); for (let x = 20; x < G.W; x += 20) { g.moveTo(x, 0); g.lineTo(x, G.H); } for (let y = 20; y < G.H; y += 20) { g.moveTo(0, y); g.lineTo(G.W, y); } g.stroke();
      const Z = G.ZONES, tx = (s, x, y, size, cl, a = 'left') => { g.font = `700 ${size}px ${FD}`; g.fillStyle = cl; g.textAlign = a; g.fillText(s, x, y); };
      const zone = (z, fill, line) => { g.fillStyle = fill; g.fillRect(z.x, z.y, z.w, z.h); g.strokeStyle = line; g.lineWidth = 0.4; g.strokeRect(z.x, z.y, z.w, z.h); };
      g.fillStyle = PAL.tape; g.fillRect(1, G.RACK_Y1 + 0.8, G.W - 2, 0.4); g.fillRect(1, G.DOCK_Y0 + 0.8, G.W - 2, 0.4);
      zone(Z.mhe, 'rgba(201,133,0,.22)', PAL.tape); tx('CHARGING', Z.mhe.x + 0.8, Z.mhe.y - 0.8, 2.6, '#5d4300');
      g.fillStyle = '#c3b9a7'; g.fillRect(G.OFF.x0, G.OFF.y0, G.OFF.x1 - G.OFF.x0, G.OFF.y1 - G.OFF.y0);
      const rf = { ship: '#aebccf', mgr: '#aebccf', lobby: '#cfc6b4', meet: '#bdb5cf', brk: '#b5c8ae', wc: '#b5c5c8' }; for (const [n, r] of Object.entries(G.ROOMS)) { g.fillStyle = rf[n]; g.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0); }
      if (!sim.auto) {
        zone(Z.inb, 'rgba(144,133,233,.2)', PAL.inb); g.strokeStyle = 'rgba(255,255,255,.4)'; g.lineWidth = 0.15; for (const s of sim.inSpots) g.strokeRect(s.x - 1.95, s.y - 1.95, 3.9, 3.9);
        tx('INBOUND STAGING', Z.inb.x + 0.5, Z.inb.y + Z.inb.h + 3, 3, '#3d3583');
        zone(Z.wrap, 'rgba(255,255,255,.12)', 'rgba(255,255,255,.55)'); for (const s of sim.wrapSpots) g.strokeRect(s.x - 1.95, s.y - 1.95, 3.9, 3.9);
        for (const z of sim.zones || []) { g.fillStyle = api.zoneColor(z.k); g.globalAlpha = 0.2; g.fillRect(z.x0 - 3, G.RACK_Y0 - 9, z.x1 - z.x0 + 6, G.DOCK_Y0 - G.RACK_Y0 + 9); g.globalAlpha = 0.85; g.fillRect(z.x0 - 3, G.RACK_Y1 + 8.6, z.x1 - z.x0 + 6, 3.4); g.globalAlpha = 1; tx(`ZONE ${z.name}`, z.cx, G.RACK_Y1 + 11.5, 3.2, '#15161a', 'center'); }
        for (const a of G.aisles) { g.fillStyle = PAL.tape; g.fillRect(a.cx - 3.2, G.RACK_Y1 + 2.4, 6.4, 5); tx(String(a.n).padStart(2, '0'), a.cx, G.RACK_Y1 + 6.4, 4.6, '#1c1e22', 'center'); }
        g.strokeStyle = 'rgba(232,169,12,.6)'; g.lineWidth = 0.25; for (const a of G.aisles) { g.beginPath(); g.moveTo(a.x0 + 0.5, G.RACK_Y0); g.lineTo(a.x0 + 0.5, G.RACK_Y1); g.moveTo(a.x1 - 0.5, G.RACK_Y0); g.lineTo(a.x1 - 0.5, G.RACK_Y1); g.stroke(); }
        g.fillStyle = 'rgba(12,14,18,.34)'; for (const l of G.lines) for (const [a, b] of l.runs) g.fillRect(l.x0 - 0.3, G.RACK_Y1 - b * G.BAY_W - 0.3, l.x1 - l.x0 + 0.6, (b - a) * G.BAY_W + 0.6);
      } else { g.fillStyle = 'rgba(12,14,18,.3)'; const A = G.A.AS; g.fillRect(A.x0 - 0.5, A.y0 - 1, A.x1 - A.x0 + 1, A.y1 - A.y0 + 2); }
      // soft light from the high bays, and rubber where the trucks turn at the aisle ends
      const cols = G.auto ? Array.from({ length: Math.floor(G.W / 26) }, (_, i) => 14 + i * 26) : G.aisles.map(a => a.cx);
      for (const x of cols) for (let y = 12; y < G.H - 6; y += 22) { const q = g.createRadialGradient(x, y, 0, x, y, 9); q.addColorStop(0, 'rgba(255,255,250,.2)'); q.addColorStop(1, 'rgba(255,255,250,0)'); g.fillStyle = q; g.fillRect(x - 9, y - 9, 18, 18); }
      if (!sim.auto) { g.lineWidth = 0.5; for (const a of G.aisles) for (let i = 0; i < 5; i++) { const r = 5 + 5 * hash(a.n * 3 + i), s = i % 2 ? 1 : -1; g.strokeStyle = `rgba(20,20,22,${0.08 + 0.1 * hash(a.n + i * 7)})`; g.beginPath(); g.moveTo(a.cx + s * 1.5, G.RACK_Y1 - 10 * hash(i + a.n)); g.quadraticCurveTo(a.cx + s * 1.8, G.RACK_Y1 + r, a.cx + s * (7 + r), G.RACK_Y1 + 6 + r * 0.7); g.stroke(); } }
      const nL = Math.min(G.LANES.length, sim.carriers.length);
      for (let i = 0; i < nL; i++) { const c0 = sim.carriers[i], lx = G.LANES[i]; g.fillStyle = c0.color + '55'; g.fillRect(lx, G.DOCK_Y0 + 5, 9.4, 31); g.strokeStyle = c0.color; g.lineWidth = 0.5; g.strokeRect(lx, G.DOCK_Y0 + 5, 9.4, 31); tx(c0.short, lx + 4.7, G.DOCK_Y0 + 39, 2.4, '#1c1e22', 'center'); }
      // hazard stripes at the dock edge
      for (const d of G.DOORS) { for (let x = -4.5; x < 4.5; x += 1.5) { g.fillStyle = Math.round((x + 4.5) / 1.5) % 2 ? '#1c1e22' : PAL.tape; g.fillRect(d.x + x, G.H - 1.6, 1.5, 1.2); } tx(d.id, d.x, G.H - 2.6, 3.2, d.kind === 'in' ? '#3d3583' : '#174a86', 'center'); }
      const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); return t;
    }

    /* ---------- everything that stands still ---------- */
    function buildStatic(sim) {
      if (S.stat) { dispose(S.stat); dispose(S.live); }
      for (const a of S.agents.values()) mov.remove(a.g); S.agents.clear(); for (const t of S.trucks.values()) mov.remove(t.g); S.trucks.clear(); S.lift.clear();
      const G = sim.G, W = G.W, H = G.H, R = S.stat = new T.Group(), b = new Builder(), cast = new Builder(), mv = S.live = new T.Group(); base.add(R); mov.add(mv);
      S.doors = []; S.walls = []; S.cells = []; S.cranes = []; S.wrap = [];
      const levels = G.auto ? G.A.AS.levels : G.levels, pitch = G.auto ? G.A.AS.pitch : G.pitch;
      const top = G.auto ? levels * pitch + 6 : (G.levels - 1) * G.pitch + 5, clear = Math.max(G.auto ? G.stats.height : (G.set.clear || 32), top) + 2; S.top = top; S.clear = clear;

      /* the site and what is around it */
      const siteKey = JSON.stringify([W, H, clear, G.ROAD_Y, G.GATE_X, G.STALLS, G.DOORS.map(d => [d.x, d.id]), G.aisles.map(a => a.cx), !!G.auto]);   // the same building again keeps its surroundings
      if (S.siteKey !== siteKey) { if (S.site) dispose(S.site.g); S.siteKey = siteKey; S.site = SC.build(sim, clear, TEX); base.add(S.site.g); }
      /* gate */
      const gx = G.GATE_X, gz = G.ROAD_Y; b.box(gx + 1, YARD, gz - 20, gx + 10, YARD + 9, gz - 11, '#d5d9dd'); b.box(gx + 0.8, YARD + 3.6, gz - 19, gx + 10.2, YARD + 7, gz - 12, PAL.glass); b.box(gx, YARD + 9, gz - 21, gx + 11, YARD + 9.7, gz - 10, PAL.wallBand); b.box(gx - 0.5, YARD, gz - 9.6, gx + 0.5, YARD + 4, gz - 8.6, '#e8a90c'); b.box(gx - 1, YARD, gz - 22, gx + 12, YARD + 0.5, gz - 9.8, PAL.curb);
      const arm = new T.Group(), ab = new Builder(); for (let k = 0; k < 8; k++) ab.box(-0.2, -0.25, k * 2.1, 0.2, 0.25, k * 2.1 + 2.1, k % 2 ? '#f3f3f3' : '#d03b3b'); arm.add(new T.Mesh(ab.geo(), M.vc)); arm.position.set(gx, YARD + 3.6, gz - 9); mv.add(arm); S.arm = arm;
      /* slab and walls */
      b.box(-1, YARD, -1, W + 1, 0, H, PAL.slab);
      const fl = own(new T.Mesh(new T.PlaneGeometry(W, H), new T.MeshLambertMaterial({ map: floorTex(G, sim) }))); fl.rotation.x = -Math.PI / 2; fl.position.set(W / 2, DECK, H / 2); fl.receiveShadow = true; R.add(fl);
      const wall = (x0, z0, x1, z1, nx, nz) => {
        const f = new Builder(), l = new Builder(); f.box(x0, 0, z0, x1, clear, z1, PAL.wall); const o = 0.06;
        f.box(x0 - o, clear - 5, z0 - o, x1 + o, clear - 3, z1 + o, PAL.wallBand); f.box(x0 - o, clear, z0 - o, x1 + o, clear + 0.5, z1 + o, '#8f959c'); l.box(x0, 0, z0, x1, 1.4, z1, PAL.curb);
        const wx = x1 - x0 > z1 - z0, len = wx ? x1 - x0 : z1 - z0; for (let k = 25; k < len - 6; k += 25) wx ? f.box(x0 + k, 0, z0 - o, x0 + k + 0.3, clear - 5, z1 + o, '#b9bec3') : f.box(x0 - o, 0, z0 + k, x1 + o, clear - 5, z0 + k + 0.3, '#b9bec3');
        const fm = new T.Mesh(f.geo(), M.vc), lm = new T.Mesh(l.geo(), M.vc); R.add(fm, lm); S.walls.push({ fm, lm, x: (x0 + x1) / 2, z: (z0 + z1) / 2, nx, nz });
      };
      wall(-0.8, -0.8, W + 0.8, 0, 0, -1); wall(-0.8, 0, 0, H, -1, 0); wall(W, 0, W + 0.8, H, 1, 0);
      const SH = 15, gaps = [[G.GARAGE.x0, G.GARAGE.x1, 12], [G.STAFF_DOOR.x0, G.STAFF_DOOR.x1, 8], ...G.DOORS.map(d => [d.x - 4.5, d.x + 4.5, 10])].sort((p, q) => p[0] - q[0]); let x0 = -0.8;
      for (const [a, c, h] of gaps) { if (a > x0) b.box(x0, 0, H - 0.8, a, SH, H, PAL.wall); b.box(a, h, H - 0.8, c, SH, H, PAL.wall); x0 = Math.max(x0, c); } b.box(x0, 0, H - 0.8, W + 0.8, SH, H, PAL.wall); b.box(-0.9, SH - 2, H - 0.86, W + 0.9, SH - 1, H + 0.06, PAL.wallBand);
      for (const [a, c] of [[G.GARAGE.x0, G.GARAGE.x1]]) { for (let k = 0; k < 6; k++) b.box(a, k * 2, H - 0.6, c, k * 2 + 1.9, H - 0.3, '#b9bec4'); }
      b.box(G.STAFF_DOOR.x0, 0, H - 0.6, G.STAFF_DOOR.x1, 8, H - 0.3, '#5d6f86');
      /* dock doors: seal, sign, light, panel */
      for (const d of G.DOORS) {
        b.box(d.x - 5.4, -0.6, H, d.x - 4.4, 10.8, H + 1, PAL.dark); b.box(d.x + 4.4, -0.6, H, d.x + 5.4, 10.8, H + 1, PAL.dark); b.box(d.x - 5.4, 9.8, H, d.x + 5.4, 11, H + 1, PAL.dark); b.box(d.x - 3, -2.2, H, d.x - 1.8, -0.4, H + 0.8, PAL.dark); b.box(d.x + 1.8, -2.2, H, d.x + 3, -0.4, H + 0.8, PAL.dark);
        const pb = new Builder(); for (let k = 0; k < 5; k++) pb.box(d.x - 4.4, k * 2, H - 0.6, d.x + 4.4, k * 2 + 1.92, H - 0.35, d.kind === 'in' ? '#c9c5ee' : '#c3d6ee'); const panel = new T.Mesh(pb.geo(), M.vc); mv.add(panel);
        const c0 = d.kind === 'in' ? '#6f63d6' : '#2a6fc4'; for (const s of [0, 1]) { const sg = own(board(`${d.id} ${d.kind === 'in' ? 'IN' : 'OUT'}`, 7, 2.2, c0, '#ffffff')); sg.position.set(d.x, 12.2, s ? H + 0.12 : H - 0.95); if (!s) sg.rotation.y = Math.PI; R.add(sg); }
        const lm = own(new T.Mesh(new T.BoxGeometry(0.9, 0.9, 0.5), new T.MeshBasicMaterial({ color: '#2fd07a', toneMapped: false }))); lm.position.set(d.x + 5.9, 8, H + 0.4); const l2 = new T.Mesh(lm.geometry, lm.material); l2.position.set(d.x + 5.4, 8, H - 1); mv.add(lm, l2);
        S.doors.push({ d, panel, lm, open: 0 });
      }
      /* offices */
      for (const [ax, az, bx, bz] of G.OWALLS) b.box(Math.min(ax, bx) - 0.18, 0, Math.min(az, bz) - 0.18, Math.max(ax, bx) + 0.18, 6.4, Math.max(az, bz) + 0.18, '#e6e3dc');
      for (const k of ['ship', 'mgr']) { const s = G.ROOMS[k].seat; b.box(s.x - 2.6, 2.3, s.y - 3.6, s.x + 2.6, 2.6, s.y - 1.4, '#8a6a45'); b.box(s.x - 1, 2.6, s.y - 3, s.x + 1, 4.1, s.y - 2.85, PAL.dark); }
      const mt = G.ROOMS.meet; b.box(mt.x0 + 3, 2.2, mt.y0 + 6, mt.x1 - 3, 2.5, mt.y1 - 7, '#8a6a45');
      for (const s of G.SEATS) b.box(s.x - 0.7, 0, s.y - 0.7, s.x + 0.7, 1.6, s.y + 0.7, '#5d6f86');
      for (const zz of [26.5, 32, 37.5]) for (const xx of [23.2, 29.8]) b.box(G.OFF.x0 + xx - 0.9, 2.2, G.OFF.y0 + zz - 1.4, G.OFF.x0 + xx + 0.9, 2.45, G.OFF.y0 + zz + 1.4, '#d9d4c8');
      /* empty pallets */
      const es = G.auto ? { x: G.A.DISP3.x, y: G.A.DISP3.y - 2.4 } : G.EMPTY_STACK; for (let k = 0; k < 11; k++) b.box(es.x - 1.8 + 0.1 * (k % 3), k * 0.45, es.y - 1.8, es.x + 1.7 + 0.1 * (k % 2), k * 0.45 + 0.38, es.y + 1.8, k % 2 ? '#a07a4c' : '#8a6a45');

      const spots = [];   // storage positions, each with a way to read what is in it
      if (!G.auto) {
        for (const L of G.lines) {
          const n = L.deep, w = (L.x1 - L.x0) / n, hTop = (G.levels - 1) * G.pitch, at = q => G.RACK_Y1 - q * G.BAY_W;
          for (let k = 0; k <= n; k++) {
            const x = L.x0 + w * k, xx = k === 0 ? x : k === n ? x - 0.3 : x - 0.15;
            for (const [r0, r1] of L.runs) {
              for (let q = r0; q <= r1; q++) { const z = at(q); b.box(xx, 0, z - 0.14, xx + 0.3, hTop + 3.4, z + 0.14, PAL.post); }
              for (let l = 1; l < G.levels; l++) b.box(xx + 0.02, l * G.pitch - 0.5, at(r1), xx + 0.28, l * G.pitch - 0.08, at(r0), PAL.beam);
            }
          }
          for (const [r0, r1] of L.runs) { b.box(L.x0, 0, at(r0) + 0.1, L.x1, 1.3, at(r0) + 0.5, '#f0c419'); cast.box(L.x0 + 0.3, 0, at(r1) + 0.5, L.x1 - 0.3, hTop + 2.5, at(r0) - 0.5, '#000'); }
        }
        for (const a of G.aisles) { const s = own(board(String(a.n).padStart(2, '0'), 3.4, 2.6, PAL.tape, '#16181c')); s.position.set(a.x0 - 1.9, 11, G.RACK_Y1 + 0.5); R.add(s); const s2 = own(board(String(a.n).padStart(2, '0'), 3.4, 2.6, PAL.tape, '#16181c')); s2.position.set(a.x0 - 1.9, 11, G.RACK_Y0 - 0.5); s2.rotation.y = Math.PI; R.add(s2); }
        const ld = Math.min(1, (G.pitch - 0.8) / 4.9), xAt = (L, k) => L.side === 'W' ? L.x1 - (k + 0.5) * 3.667 : L.x0 + (k + 0.5) * 3.667;
        for (const loc of G.pickLocs) for (let k = 0; k < loc.deep; k++) spots.push({ loc, k, x: xAt(loc.bay.line, k), y: 0.05, z: loc.y, h: (4.3 + 0.6 * hash(loc.i)) * ld, face: k === 0 });
        for (const s of G.slots) spots.push({ slot: s, x: xAt(s.bay.line, s.k), y: s.lvl * G.pitch - 0.05, z: G.posY(s.bay, s.pos), h: (3.8 + 1.1 * hash(s.i)) * ld });
        for (const w of G.WRAPPERS) wrapper(R, b, w.x, w.y, w.r, w);
      } else buildAsrs(R, b, cast, sim, spots);

      const sm = S.stockMesh = SC.loads(spots.length, spots.length <= 16000); sm.instanceMatrix.setUsage(T.DynamicDrawUsage);
      // a colored strip on the beam over each pick face shows how fast the product moves (class A to D)
      const nf = spots.filter(s => s.face); if (nf.length) { const st = S.strip = own(new T.InstancedMesh(new T.BoxGeometry(0.14, 0.62, 3.5), new T.MeshLambertMaterial(), nf.length)); st.frustumCulled = false; nf.forEach((s, i) => { s.strip = i; const L = s.loc.bay.line; st.setMatrixAt(i, m4.makeTranslation(L.side === 'W' ? L.x1 + 0.12 : L.x0 - 0.12, G.pitch - 0.3, s.z)); st.setColorAt(i, col.set(PAL.dark)); }); R.add(st); } else S.strip = null; sm.renderOrder = -2;
      S.stock = { spots, st: new Float32Array(spots.length).fill(-1), at: 0 }; R.add(sm);
      const mesh = new T.Mesh(b.geo(), M.vc); mesh.receiveShadow = true; mesh.renderOrder = -1; R.add(mesh);
      if (cast.v) { const cm = new T.Mesh(cast.geo(), M.caster); cm.castShadow = true; R.add(cm); }
      /* the traffic map lies on the floor */
      const hp = own(new T.Mesh(new T.PlaneGeometry(W, H), new T.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }))); hp.rotation.x = -Math.PI / 2; hp.position.set(W / 2, 0.09, H / 2); hp.visible = false; R.add(hp); S.heat = hp; S.heatAt = 0;
      /* light and shadow cover the building and the truck court */
      const cx = W / 2, cz = (H + 40) / 2, r = Math.hypot(W, H + 90) / 2 + 20; sun.target.position.set(cx, 0, cz); S.sunR = r; S.cx = cx; S.cz = cz;
      Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 10, far: 1600 }); sun.shadow.camera.updateProjectionMatrix();
      scene.fog.near = 500 + W; scene.fog.far = 1800 + W * 2;
      syncStock(sim, true);
    }

    function wrapper(R, b, x, z, r, w) {
      b.cyl(x, 0, 0.35, z, r + 0.5, '#3a3d44'); b.box(x + r + 0.3, 0, z - 0.9, x + r + 1.8, 9, z + 0.9, '#d5d9dd'); b.box(x + r - 0.2, 0.4, z - 0.25, x + r + 0.3, 8.8, z + 0.25, PAL.steel);
      const roll = new Builder(); roll.cyl(0, 0, 2, 0, 0.45, '#cfe6f5'); const m = new T.Mesh(roll.geo(), M.vc); m.position.set(x + r - 0.4, 1, z); S.live.add(m); S.wrap.push({ m, x, z, w });
    }

    /* ---------- AS/RS: crane aisles, conveyors, pick cells ---------- */
    function buildAsrs(R, b, cast, sim, spots) {
      const G = sim.G, A = G.A, AS = A.AS, CV = A.CV, base = 2.2, hTop = AS.levels * AS.pitch + base; S.base = base;
      for (const r of G.racks) {
        for (const x of [r.x0, (r.x0 + r.x1) / 2, r.x1 - 0.25]) { for (let j = 0; j <= AS.slots; j += 2) { const z = AS.y1 - j * AS.sp; b.box(x, 0, z - 0.12, x + 0.25, hTop, z + 0.12, '#7f8b9b'); } for (let l = 0; l < AS.levels; l++) b.box(x + 0.02, base + l * AS.pitch - 0.4, AS.y0, x + 0.23, base + l * AS.pitch - 0.05, AS.y1, '#a3adb9'); }
        cast.box(r.x0 + 0.3, 0, AS.y0 + 0.5, r.x1 - 0.3, hTop, AS.y1 - 0.5, '#000');
      }
      const conv = (pts, w = 3.8) => { for (let i = 1; i < pts.length; i++) { const p = pts[i - 1], q = pts[i], hx = Math.abs(q.x - p.x) > 0.01, x0 = Math.min(p.x, q.x) - (hx ? 0 : w / 2), x1 = Math.max(p.x, q.x) + (hx ? 0 : w / 2), z0 = Math.min(p.y, q.y) - (hx ? w / 2 : 0), z1 = Math.max(p.y, q.y) + (hx ? w / 2 : 0); if (x1 - x0 < 0.1 || z1 - z0 < 0.1) continue;
        b.box(x0, 1.2, z0, x1, 1.8, z1, PAL.belt); if (hx) { b.box(x0, 1.1, z0 - 0.2, x1, 2, z0, PAL.rail); b.box(x0, 1.1, z1, x1, 2, z1 + 0.2, PAL.rail); } else { b.box(x0 - 0.2, 1.1, z0, x0, 2, z1, PAL.rail); b.box(x1, 1.1, z0, x1 + 0.2, 2, z1, PAL.rail); }
        const len = hx ? x1 - x0 : z1 - z0; for (let s = 1; s < len; s += 2) hx ? b.box(x0 + s, 1.8, z0, x0 + s + 0.35, 1.88, z1, '#6b717b') : b.box(x0, 1.8, z0 + s, x1, 1.88, z0 + s + 0.35, '#6b717b');
        for (let s = 0; s <= len; s += 10) { const X = hx ? x0 + s : (x0 + x1) / 2, Zz = hx ? (z0 + z1) / 2 : z0 + s; b.box(X - 0.2, 0, Zz - 0.2, X + 0.2, 1.2, Zz + 0.2, PAL.rail); } } };
      const lastY = A.CELL_Y[sim.cells.length - 1] - 4;
      conv([{ x: AS.x0 + 2, y: CV.ret }, { x: CV.spine, y: CV.ret }], 2.8); conv([{ x: AS.x0 + 2, y: CV.sto }, { x: CV.back, y: CV.sto }], 2.8);
      for (const a of G.aisles) { conv([{ x: a.cx - 1.5, y: CV.sto }, { x: a.cx - 1.5, y: CV.pd - 1 }], 2.6); conv([{ x: a.cx + 1.5, y: CV.pd - 1 }, { x: a.cx + 1.5, y: CV.ret }], 2.6); b.box(a.cx - 0.2, 0, AS.y0 - 2, a.cx + 0.2, 0.3, CV.pd - 2, PAL.steel); b.box(a.cx - 0.15, hTop + 0.6, AS.y0 - 2, a.cx + 0.15, hTop + 0.9, AS.y1 + 2, PAL.steel); }
      conv([{ x: CV.spine, y: CV.ret }, { x: CV.spine, y: lastY }], 2.8); conv([{ x: CV.back, y: CV.sto }, { x: CV.back, y: lastY }], 2.8);
      for (const c of sim.cells) conv([{ x: CV.back, y: c.y }, { x: A.CELL_X.src + 2, y: c.y }], 3.4);
      conv([{ x: A.WIN3.x, y: CV.ret }, { x: A.WIN3.x, y: A.WRAP3.y - A.WRAP3.r }], 3.4); conv([A.INF3, { x: A.QA3.x, y: CV.sto }], 3.4);
      const nL = Math.min(G.LANES.length, sim.carriers.length), last = G.LANES[nL - 1] + 4.7;
      conv([{ x: A.WRAP3.x + A.WRAP3.r, y: A.WRAP3.y }, { x: A.SORT_X, y: A.WRAP3.y }, { x: A.SORT_X, y: A.SORT3 }, { x: Math.max(last, A.SORT_X), y: A.SORT3 }], 3.2); for (let i = 0; i < nL; i++) conv([{ x: G.LANES[i] + 4.7, y: A.SORT3 }, { x: G.LANES[i] + 4.7, y: A.LANE3.bot }], 3.6);
      const q = A.QA3; b.box(q.x - 5, 0, q.y - 2.6, q.x - 4.2, 9, q.y + 2.6, PAL.inb); b.box(q.x + 4.2, 0, q.y - 2.6, q.x + 5, 9, q.y + 2.6, PAL.inb); b.box(q.x - 5, 9, q.y - 2.6, q.x + 5, 10, q.y + 2.6, PAL.inb);
      wrapper(R, b, A.WRAP3.x, A.WRAP3.y, A.WRAP3.r, { asrs: true });
      for (const c of sim.cells) {
        const X0 = A.CELL_X.src - 3, X1 = X0 + 31, z0 = c.y - 13.2, z1 = c.y + 13.2;
        if (sim.tech.arms) for (const z of [z0, z1]) { for (let x = X0; x <= X1; x += 7.75) b.box(x - 0.15, 0, z - 0.15, x + 0.15, 6, z + 0.15, PAL.tape); for (const y of [2, 4, 6]) b.box(X0, y - 0.1, z - 0.06, X1, y, z + 0.06, PAL.tape); }
        for (const s of c.b) b.box(A.CELL_X.build - 2.3, 0, s.y - 2.3, A.CELL_X.build + 2.3, 0.5, s.y + 2.3, '#4b5160');
        const sg = own(board(`${sim.tech.arms ? 'ROBOT CELL' : 'STATION'} ${c.k + 1}`, 9, 2, '#d55181', '#ffffff')); sg.position.set(A.CELL_X.src + 8, 11, c.y - 13); R.add(sg); b.box(A.CELL_X.src + 7.8, 0, c.y - 13.3, A.CELL_X.src + 8.2, 10, c.y - 13.05, PAL.steel);
        if (sim.tech.arms) {
          b.cyl(A.CELL_X.robot, 0, 2.2, c.y, 1.7, '#3a3d44'); const seg = r => { const g = new Builder(); g.box(-r, -r, 0, r, r, 1, PAL.crane); const m = new T.Mesh(g.geo(), M.vc); casts(m); S.live.add(m); return m; };
          const grip = new T.Mesh(new Builder().box(-1.2, -0.5, -1.2, 1.2, 0, 1.2, '#3a3d44').geo(), M.vc); S.live.add(grip); S.cells.push({ c, a: seg(0.75), b: seg(0.55), w: seg(0.35), grip });
        }
      }
      for (const c of sim.cranes) {
        const g = new T.Group(), k = new Builder(); k.box(-2, 0.3, -2.8, 2, 1.4, 2.8, PAL.crane); for (const z of [-2.3, 2.3]) k.box(-0.5, 1.4, z - 0.4, 0.5, hTop + 0.6, z + 0.4, PAL.crane); k.box(-0.5, hTop, -2.3, 0.5, hTop + 0.7, 2.3, PAL.crane);
        const mast = new T.Mesh(k.geo(), M.vc); casts(mast); const cb = new Builder(); cb.box(-2.3, -0.5, -1.9, 2.3, 0, 1.9, '#3a3d44'); cb.box(-0.4, 0, -2, 0.4, 3, -1.7, PAL.tape); const car = new T.Mesh(cb.geo(), M.vc); g.add(mast, car); g.position.x = c.a.cx; S.live.add(g); S.cranes.push({ c, g, car });
      }
      for (const s of G.slots) { const a = G.aisles[s.a], w = AS.rack / 2, off = (s.rear ? 1.5 : 0.5) * w, x = s.side === 'W' ? a.x0 - off : a.x1 + off; spots.push({ as: s, x, y: base + s.lvl * AS.pitch, z: s.y, h: Math.min(AS.pitch - 0.9, 3.2 + 1.1 * hash(s.i)) }); }
    }

    /* ---------- stock: only the positions that changed are written ---------- */
    const cA = new T.Color('#5a6474'), cB = new T.Color('#f08a24'), cT = new T.Color(), cE = new T.Color(PAL.beam);
    function syncStock(sim, force) {
      const K = S.stock, sm = S.stockMesh, view = api.view(), SK = sim.plan.skus, kd = sm.userData.kind, n = K.spots.length; let lo = n, hi = -1;
      if (K.view !== view) { K.view = view; force = true; }
      let fill = null;
      if (view === 'res') { fill = new Map(); for (const s of K.spots) { const o = s.slot || s.as; if (!o) continue; const key = s.slot ? s.slot.bay.i * 2 + s.slot.pos : (s.as.a * 2 + (s.as.side === 'E' ? 1 : 0)) * 1000 + s.as.j; const e = fill.get(key) || [0, 0]; e[1]++; if (s.slot ? o.sku >= 0 : o.pal) e[0]++; fill.set(key, e); s.fk = key; } }
      for (let i = 0; i < n; i++) {
        const s = K.spots[i]; let sku = -1, f = 1;
        if (s.slot) sku = s.slot.sku; else if (s.as) sku = s.as.pal ? (s.as.pal.sku ?? 9999) : -1;
        else { const l = s.loc; if (l.sku >= 0) { const per = l.cap / l.deep; f = clamp((l.qty - s.k * per) / per, 0, 1); if (f > 0.02) sku = l.sku; f = Math.ceil(f * 5) / 5; } }
        let fr = 0; if (fill && s.fk != null) { const e = fill.get(s.fk); fr = Math.round(10 * e[0] / e[1]) / 10; }
        const code = sku < 0 ? -2 : sku * 6 + Math.round(f * 5) + fr / 100; if (!force && K.st[i] === Math.fround(code)) continue; K.st[i] = code; layer.stale = true; if (i < lo) lo = i; hi = i;
        if (sku < 0) { sm.setMatrixAt(i, ZERO); if (s.strip != null) S.strip.setColorAt(s.strip, cE); continue; }
        const j = 0.93 + 0.07 * hash(i * 2.3); sm.setMatrixAt(i, m4.makeScale(j, Math.max(0.9, s.h * (s.loc ? 0.2 + 0.8 * f : 1)), 0.93 + 0.07 * hash(i * 3.1)).setPosition(s.x, s.y, s.z));
        const cls = SK[sku] ? SK[sku].cls : 'D', res = view === 'res', wrapped = !s.loc && hash(i * 1.7) > 0.6;
        kd.setX(i, res ? LOOK.plain : wrapped ? LOOK.wrap : lookFor(sku));
        if (res) s.loc ? col.copy(cA) : col.copy(cA).lerp(cB, fr); else { col.copy(TINT[(sku * 7 + i % 3) % 6]); if (view === 'pick' && s.loc) { cT.set(PAL[cls] || PAL.D); col.lerp(cT, 0.16); if (s.strip != null) S.strip.setColorAt(s.strip, cT); } }
        sm.setColorAt(i, col);
      }
      if (hi >= 0) { S.wake = performance.now(); for (const a of [sm.instanceMatrix, sm.instanceColor, kd]) send(a, lo, hi - lo + 1); if (S.strip) { S.strip.instanceColor.needsUpdate = true; S.strip.visible = view === 'pick'; } }
    }

    /* ---------- crew and vehicles ---------- */
    const casts = m => { m.userData.casts = true; m.castShadow = S.cast; return m; };
    const FORK = new Set(['forklift', 'autofork', 'agv', 'driver']);
    function agentObj(a) {
      let o = S.agents.get(a); if (o && o.role === a.role) return o; if (o) mov.remove(o.g);   // someone who changes jobs changes vehicle
      const cl = api.roleColor(a.role), ge = geoFor(a.role, cl), g = new T.Group(), veh = new T.Group(), body = new T.Mesh(ge.veh, M.vc); casts(body); veh.add(body);
      o = { g, veh, h: a.hd, fy: 0, walk: 0, role: a.role };
      if (FORK.has(a.role)) { o.fork = new T.Mesh(VG.fork, M.vc); casts(o.fork); o.mast = new T.Mesh(VG.mast, M.vc); veh.add(o.fork, o.mast); }
      if (!['amr', 'autofork', 'agv'].includes(a.role)) { o.rider = new T.Mesh(ge.rider, M.vc); casts(o.rider); }
      o.lab = sprite(15); g.add(veh); if (o.rider) g.add(o.rider); g.add(o.lab); mov.add(g); S.agents.set(a, o); return o;
    }
    // the load on a vehicle; a double-length jack carries a second pallet behind the first
    function loadOn(role, p, x, y, h, fy, carriers) {
      const c = Math.cos(h), s = Math.sin(h), fk = FORK.has(role), d = role === 'amr' ? 0 : fk ? 3.5 : -3.85, up = role === 'amr' ? 1.1 : fk ? fy + 0.26 : 0.42;
      pallet(p, x + d * c, up, y + d * s, -h, carriers); if (p.pair) pallet(p.pair, x + (d - 3.9) * c, up, y + (d - 3.9) * s, -h, carriers);
    }
    // the page calls mark() just before the last step it takes for a picture; the picture then lies between that spot and the new one, at any speed
    function mark(sim) {
      if (S.sim !== sim) return; S.mk++;
      for (const [a, o] of S.agents) { o.lx = a.x; o.ly = a.y; o.mk = S.mk; } for (const [t, o] of S.trucks) { o.lx = t.rx; o.ly = t.ry; o.lp = t.phi; o.mk = S.mk; } for (const k of S.cranes) { k.ly = k.c.y; k.mk = S.mk; }
    }
    function between(o, x, y) { const f = S.mix < 1 && o.mk === S.mk && Math.hypot(x - o.lx, y - o.ly) < 24; o.mx = f ? lerp(o.lx, x, S.mix) : x; o.my = f ? lerp(o.ly, y, S.mix) : y; return f; }
    function drawAgents(sim, dt, now, sel) {
      const G = sim.G, far = cam.position.distanceTo(ctl.target); let nA = 0;
      if (S.agents.size !== sim.agents.length) for (const [a, o] of S.agents) if (!sim.agents.includes(a)) { mov.remove(o.g); S.agents.delete(a); }
      for (const a of sim.agents) {
        const o = agentObj(a), st = a.job && a.job.steps[a.si], work = a.mode === 'work' && st, fr = work && st.d > 0 ? clamp(a.stepT / st.d, 0, 1) : 0; let hd = a.hd, fy = 0;
        const lifting = work && st.kind === 'lift' && !sim.auto && FORK.has(a.role) && a.y < G.RACK_Y1 && a.y > G.RACK_Y0;
        if (lifting) {
          const ai = G.aisles.find(q => a.x > q.x0 - 1 && a.x < q.x1 + 1); if (ai) hd = a.x < ai.cx ? Math.PI : 0;   // face the rack to work it
          const H1 = (st.lvl || 0) * G.pitch, lb = st.label || ''; fy = /^Raise/.test(lb) ? H1 * fr : /^Lower/.test(lb) ? H1 * (1 - fr) : H1;
        }
        o.h += angTo(o.h, hd) * Math.min(1, dt * 9); o.fy = lifting ? lerp(o.fy, fy, Math.min(1, dt * 14)) : lerp(o.fy, 0, Math.min(1, dt * 8));
        between(o, a.x, a.y); const X = o.mx, Y = o.my; o.g.position.set(X, 0, Y);
        const moved = o.px != null ? Math.hypot(a.x - o.px, a.y - o.py) : 0; o.px = a.x; o.py = a.y; o.walk += Math.min(moved, 1.2);
        if (a.onFoot) {
          const pk = a.parkAt; o.veh.visible = !!pk; if (pk) { o.veh.position.set(pk.x - X, 0, pk.y - Y); o.veh.rotation.y = -pk.h; if (o.fork) { o.fork.position.y = 0; o.mast.visible = false; } if (pk.carry) loadOn(a.role, pk.carry, pk.x, pk.y, pk.h, 0, sim.carriers); }
          if (o.rider) { o.rider.position.set(0, Math.abs(Math.sin(o.walk * 1.3)) * 0.22, 0); o.rider.rotation.y = -o.h; }
        } else {
          o.veh.visible = true; o.veh.position.set(0, 0, 0); o.veh.rotation.y = -o.h; const c = Math.cos(o.h), s = Math.sin(o.h);
          if (o.fork) { o.fork.position.y = o.fy; o.mast.visible = o.fy > 2; o.mast.scale.y = o.fy + 4; }
          if (o.rider) { const rx = FORK.has(a.role) ? -2.4 : 0.1, ry = FORK.has(a.role) ? 1.5 : 1.1; o.rider.position.set(rx * c, ry, rx * s); o.rider.rotation.y = -o.h; }
          if (a.carry) loadOn(a.role, a.carry, X, Y, o.h, o.fy, sim.carriers);
        }
        const bad = !!a.down || (a.mode === 'wait' && st && (st.kind === 'drop' || st.kind === 'replen')); if (bad) alertAt(nA++, a.x, a.y, 0.5 + 0.5 * Math.sin(now / 160));
        const show = a === sel || bad || far < 230; o.lab.visible = show && api.labels();
        o.lab.userData.keep = a === sel || bad; if (o.lab.visible) { o.lab.position.y = Math.max(9.6, a.onFoot ? 7 : FORK.has(a.role) ? Math.min(o.fy, 12) + 10 : 8.4); if (a === sel || bad) setLabel(o.lab, a.name, { bar: bad ? PAL.alert : api.roleColor(a.role), sub: a.label.length > 44 ? a.label.slice(0, 43) + '…' : a.label }); else setLabel(o.lab, a.name, { bar: api.roleColor(a.role) }); }
      }
      // what is broken or closed right now, marked where it is
      let nI = 0; for (const r of sim.issues || []) {
        if (r.agent || r.x == null) continue; alertAt(nA++, r.x, r.y, 0.5 + 0.5 * Math.sin(now / 160));
        let s = issueL[nI]; if (!s) { s = sprite(15); issueL.push(s); fx.add(s); } s.visible = api.labels(); s.position.set(r.x, 11, r.y); setLabel(s, r.title, { bar: r.group === 'problem' ? PAL.alert : '#4b92f1', sub: `until ${sim.clock(r.until)}` }); nI++;
      }
      for (let i = nI; i < issueL.length; i++) issueL[i].visible = false;
      for (let i = nA; i < alerts.length; i++) alerts[i].visible = false;
    }

    /* ---------- trucks ---------- */
    function truckObj(t, sim) {
      let o = S.trucks.get(t); if (o) return o;
      const g = new T.Group(), n = [...t.id].reduce((s, c) => s * 31 + c.charCodeAt(0) | 0, 7), cl = t.kind === 'in' ? PAL.inb : sim.carriers[t.carrier].color, mk = (geo, mat, cast) => { const m = new T.Mesh(geo, mat); if (cast) casts(m); g.add(m); return m; };
      o = { g, t }; mk(TG.under, M.vc, true); mk(TG.frame, M.vc, true); mk(TG.cab, paint(TRACTOR[Math.abs(n) % 6]), true); mk(TG.tail, M.lamp); o.band = mk(TG.band, paint(cl)); o.shell = mk(TG.shell, M.shell, true); o.roof = mk(TG.roof, M.vc, true); o.doors = mk(TG.doors, M.vc); o.lights = mk(TG.lights, M.lampOff);
      o.lab = sprite(16); o.lab.position.set(26, 12, 0); g.add(o.lab); mov.add(g); S.trucks.set(t, o); return o;
    }
    function drawTrucks(sim, sel, night) {
      for (const t of sim.trucks) {
        const on = t.ph !== 'sched' && t.ph !== 'gone'; if (!on) { const e = S.trucks.get(t); if (e) { mov.remove(e.g); S.trucks.delete(t); } continue; }
        const o = truckObj(t, sim), dock = t.ph === 'docked', moving = !dock && t.ph !== 'yard'; const part = between(o, t.rx, t.ry); o.g.position.set(o.mx, 0, o.my); o.g.rotation.y = -(part ? o.lp + angTo(o.lp, t.phi) * S.mix : t.phi);
        o.shell.material = dock ? M.ghost : M.shell; o.shell.castShadow = !dock && S.cast; o.roof.visible = !dock; o.doors.visible = !dock; o.band.visible = !dock; o.lights.material = night > 0.35 && moving ? M.lamp : M.lampOff;
        const list = t.kind === 'in' ? t.pallets : t.loaded, c = Math.cos(t.phi), s = Math.sin(t.phi);
        if (dock) for (let k = 0; k < Math.min(list.length, 26); k++) { const lx = 42.4 - Math.floor(k / 2) * 3.45, lz = k % 2 ? 1.95 : -1.95, it = list[k]; pallet(typeof it === 'object' && it ? it : { kind: t.kind === 'in' ? 'in' : 'out', sku: it, carrier: t.carrier, cases: 36, wrapped: t.kind === 'out' }, t.rx + lx * c - lz * s, 0.05, t.ry + lx * s + lz * c, -t.phi, sim.carriers); }
        o.lab.visible = api.labels();
        if (o.lab.visible) {
          const wait = t.ph === 'yard' ? Math.round((sim.t - t.tl.yardIn) / 60) : t.ph === 'gate' && t.tl.gateWait ? Math.round(t.tl.gateWait / 60) : null, late = t.kind === 'out' && dock && sim.t > t.depart;
          const sub = wait != null ? `waiting ${wait} min` : dock ? (t.kind === 'in' ? `${t.total - t.remaining} of ${t.total} off` : `${t.loaded.length} on · leaves ${sim.clock(t.depart)}`) : t.ph === 'gate' ? 'checking in' : t.ph === 'back' ? 'backing in' : t.ph === 'out' || t.ph === 'pull' ? 'leaving' : 'arriving';
          setLabel(o.lab, t.label, { bar: t.kind === 'in' ? PAL.inb : sim.carriers[t.carrier].color, sub, subFg: wait > 0 ? '#ffcf6b' : late ? '#ff8f86' : null });
        }
      }
    }

    function drawAuto(sim, dt) {
      const G = sim.G, A = G.A, by = 1.9;
      for (const it of sim.items) { const p = sim.itemPos(it); pallet(it.pal, p.x, by, p.y, 0, sim.carriers); }
      for (const k of S.cranes) { const c = k.c, y = S.base + c.lvl * A.AS.pitch, z = S.mix < 1 && k.mk === S.mk ? lerp(k.ly, c.y, S.mix) : c.y; k.g.position.z = z; k.car.position.y = y; if (c.carry) pallet(c.carry, c.a.cx, y + 0.05, z, 0, sim.carriers); c.inQ.forEach((p, i) => pallet(p, c.a.cx - 1.5, by, A.CV.pd - 0.4 + i * 3.7, 0, sim.carriers)); }
      if (sim.qa.pal) pallet(sim.qa.pal, A.QA3.x, by, A.QA3.y, 0, sim.carriers);
      for (const c of sim.cells) { c.src.forEach((p, i) => pallet(p, A.CELL_X.src - i * 4.4, by, c.y, 0, sim.carriers)); for (const b of c.b) if (b.pal) pallet(b.pal, A.CELL_X.build, 0.5, b.y, 0, sim.carriers, b.done ? 0.4 : 0); }
      for (const k of S.cells) {
        const c = k.c, arm = c.arm, rx = A.CELL_X.robot; let tx = rx + 4, tz = c.y, ty = 7.5;
        if (arm) { const u = (arm.t / 9) % 1, sw = 0.5 - 0.5 * Math.cos(u * Math.PI * 2); tx = A.CELL_X.src + (A.CELL_X.build - A.CELL_X.src) * sw; tz = c.y + (arm.b.y - c.y) * sw; ty = 5.4 + 4.5 * Math.sin(Math.PI * sw); if (Math.abs(tx - rx) < 3.5) ty += 2.5; }
        k.x = k.x == null ? tx : lerp(k.x, tx, Math.min(1, dt * 10)); k.z = k.z == null ? tz : lerp(k.z, tz, Math.min(1, dt * 10)); k.y = k.y == null ? ty : lerp(k.y, ty, Math.min(1, dt * 10));
        // two links from the shoulder to the wrist, then the wrist down to the gripper
        const sy = 2.8, L = 8.4, wy = k.y + 2.6, dx = k.x - rx, dz = k.z - c.y, d = Math.hypot(dx, dz) || 0.01, D = clamp(Math.hypot(d, wy - sy), 1, 2 * L - 0.1), a0 = Math.atan2(wy - sy, d), a1 = Math.acos(clamp(D / (2 * L), -1, 1)), ex = Math.cos(a0 + a1) * L, ey = sy + Math.sin(a0 + a1) * L, ux = dx / d, uz = dz / d;
        const P = [[rx, sy, c.y], [rx + ux * ex, ey, c.y + uz * ex], [k.x, wy, k.z], [k.x, k.y + 0.2, k.z]], seg = (m, p, q) => { m.position.set(...p); m.lookAt(v3.set(...q)); m.scale.z = Math.max(0.1, Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])); };
        seg(k.a, P[0], P[1]); seg(k.b, P[1], P[2]); seg(k.w, P[2], P[3]); k.grip.position.set(k.x, k.y, k.z);
      }
      sim.wrapIn.forEach((p, i) => pallet(p, A.WIN3.x, by, A.WRAP3.y - A.WRAP3.r - 2.4 - i * 4, 0, sim.carriers));
      const w = sim.wrap3; if (w.pal) pallet(w.pal, A.WRAP3.x, 0.4, A.WRAP3.y, w.phase === 'wrap' ? sim.t * 2.2 : 0, sim.carriers); if (S.wrap[0]) S.wrap[0].m.position.y = w.pal && w.phase === 'wrap' ? 1.5 + 2.2 * (1 + Math.sin(sim.t * 0.25)) : 1;
      sim.lanes.forEach((L, ci) => L.forEach((p, i) => { const q = sim.lanePos(ci, i); pallet(p, q.x, by, q.y, 0, sim.carriers); }));
    }
    function drawManual(sim) {
      const G = sim.G;
      for (const arr of [sim.inSpots, sim.wrapSpots, sim.laneSpots, sim.outBuf, sim.handSpots, ...sim.pdSpots]) for (const s of arr) if (s.p) pallet(s.p, s.x, 0.05, s.y, 0, sim.carriers);
      sim.wrappers.forEach((w, i) => { if (w.p) pallet(w.p, w.x, 0.4, w.y, w.spin ? sim.t * 2.2 : 0, sim.carriers); const k = S.wrap[i]; if (k) k.m.position.y = w.spin ? 1.5 + 2.2 * (1 + Math.sin(sim.t * 0.25)) : 1; });
      let i = 0; for (const d of sim.drops) { const a = d.aisleObj; pallet({ kind: 'res', sku: d.sku ?? 0 }, d.x, 0.05, d.y, 0); let m = dropM[i]; if (!m) { m = new T.Mesh(UNIT.box, dropMat); dropM.push(m); fx.add(m); } m.visible = true; m.position.set(a.cx, 0.35, d.y); m.scale.set(a.x1 - a.x0, 0.5, 5.2); i++; }
      for (const r of sim.issues) if (r.zone) { const z = r.zone; let m = dropM[i]; if (!m) { m = new T.Mesh(UNIT.box, dropMat); dropM.push(m); fx.add(m); } m.visible = true; m.position.set((z.x0 + z.x1) / 2, 0.35, (z.y0 + z.y1) / 2); m.scale.set(z.x1 - z.x0, 0.5, z.y1 - z.y0); i++; }
      for (; i < dropM.length; i++) dropM[i].visible = false;
    }

    /* ---------- daylight follows the simulated clock ---------- */
    const SUNC = { low: new T.Color('#ffb27a'), day: new T.Color('#fff3e2') };
    function daylight(sim, now) {
      const h = ((sim.plan.shift.start + sim.t) / 3600) % 24, up = smooth(5.2, 7.6, h) * (1 - smooth(17.4, 20, h)), low = 4 * up * (1 - up), sx = clamp((h - 12.5) / 6, -1, 1);
      scene.fog.color.copy(SC.sky(up, low, sx, now)); S.site.night(1 - up);
      sun.intensity = 0.55 + 2.35 * up; sun.color.copy(SUNC.day).lerp(SUNC.low, low); hemi.intensity = 1.15 + 0.5 * up;
      // the sun stays high and to the south, so its shadows run along the aisles and never black them out
      sun.position.set(S.cx - sx * S.sunR * 0.55, S.sunR * 1.5, S.cz + S.sunR * 0.75); return 1 - up;
    }

    /* ---------- camera ---------- */
    function frameBox(x0, z0, x1, z1, az, el, y1 = 0, fit = 0.94) {   // the closest spot from this direction that sees the whole box
      const t = new T.Vector3((x0 + x1) / 2, y1 * 0.3, (z0 + z1) / 2), dir = new T.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)), k = cam.clone(); k.updateProjectionMatrix();
      let d = 40; for (; d < 2600; d *= 1.04) { k.position.copy(t).addScaledVector(dir, d); k.lookAt(t); k.updateMatrixWorld(); let ok = true; for (const x of [x0, x1]) for (const z of [z0, z1]) for (const y of [0, y1]) { const p = new T.Vector3(x, y, z).project(k); if (Math.abs(p.x) > fit || Math.abs(p.y) > fit || p.z > 1) ok = false; } if (ok) break; }
      return { p: t.clone().addScaledVector(dir, d), t };
    }
    function shot(name) {
      const sim = S.sim, G = sim.G, W = G.W, H = G.H;
      if (name === 'dock') { return frameBox(G.ZONES.wrap.x - 60, G.DOCK_Y0, G.ZONES.outb.x + G.ZONES.outb.w * 0.8, H + 40, -0.4, 0.55, 4); }
      if (name === 'yard') { const at = sim.trucks.filter(t => t.door && ['docked', 'back', 'drive'].includes(t.ph)).map(t => t.door.x), x = at.length ? at.reduce((p, q) => p + q, 0) / at.length : W * 0.55; return frameBox(x - 75, H - 6, x + 75, H + 62, 0.55, 0.24, 12); }
      if (name === 'aisle') {
        if (G.auto) { const a = G.aisles[Math.floor(G.aisles.length / 2)]; return { p: new T.Vector3(a.cx + 22, 26, G.A.CV.sto + 42), t: new T.Vector3(a.cx, 14, G.A.AS.y1 - 30) }; }
        const busy = G.aisles.map(a => ({ a, n: sim.agents.filter(q => q.x > a.x0 && q.x < a.x1 && q.y < G.RACK_Y1).length })).sort((p, q) => q.n - p.n)[0].a; return { p: new T.Vector3(busy.cx, 11, G.RACK_Y1 + 30), t: new T.Vector3(busy.cx, 7, G.RACK_Y1 - 60) };
      }
      if (name === 'cells' && G.auto) { const c = G.A.CELL_X, cy = G.A.CELL_Y, n = sim.cells.length; return frameBox(c.src - 8, cy[Math.min(n - 1, 2)] - 13, c.acc + 6, cy[0] + 14, 0.75, 0.5, 10); }
      if (name === 'top') return frameBox(-4, -4, W + 8, H + 78, 0, 1.5);
      return cam.aspect > 1.9 ? frameBox(0, 24, W, H + 40, 0.36, 0.56, 6, 1.02) : frameBox(0, 0, W, H + 66, 0.42, 0.66, 8);   // a wide stage gets a lower, closer view
    }
    function flyTo(s, ms = 1100) { S.fly = { p0: cam.position.clone(), t0: ctl.target.clone(), p1: s.p, t1: s.t, at: performance.now(), ms }; }
    const stopAuto = () => { endIntro(); if (S.tour) { S.tour = null; api.onTour(false); } };
    ctl.addEventListener('start', () => { S.fly = null; S.user = true; stopAuto(); });
    function preset(name, instant) { stopAuto(); S.follow = null; const s = shot(name); if (instant) { cam.position.copy(s.p); ctl.target.copy(s.t); S.fly = null; ctl.update(); } else flyTo(s); }
    const TOUR = [['overview', 'The whole site'], ['yard', 'Truck court and yard'], ['dock', 'Receiving, wrapping and staging'], ['aisle', 'Inside the racks'], ['cells', 'Pick cells'], ['follow', 'Following the crew']];
    function tour(on) { if (!on) { stopAuto(); return; } S.follow = null; S.tour = { i: -1, next: 0 }; api.onTour(true, ''); }
    function tourStep(now, dt) {
      const U = S.tour, sim = S.sim; if (now > U.next) {
        do U.i = (U.i + 1) % TOUR.length; while (TOUR[U.i][0] === 'cells' && !sim.G.auto); const [k, name] = TOUR[U.i]; U.next = now + 9500; S.follow = null;
        if (k === 'follow') { const a = sim.agents.find(q => q.mode === 'move' && !q.onFoot) || sim.agents[0]; chase(a); api.onTour(true, `Following ${a.name}`); } else { flyTo(shot(k), 2200); api.onTour(true, name); }
      }
      if (!S.fly && !S.follow) { const o = cam.position.clone().sub(ctl.target).applyAxisAngle(UP, dt * 0.05); cam.position.copy(ctl.target).add(o); }
    }
    function chase(a) { S.follow = a; const c = Math.cos(a.hd || 0), s = Math.sin(a.hd || 0); flyTo({ p: new T.Vector3(a.x - c * 34 + s * 12, 30, a.y - s * 34 + 14), t: new T.Vector3(a.x, 4, a.y) }, 900); }
    const pos = o => { const m = S.mix < 1 && (S.trucks.get(o) || S.agents.get(o)); return o.ph != null && o.rx != null ? { x: (m && m.mx != null ? m.mx : o.rx) + Math.cos(o.phi) * 24, y: (m && m.my != null ? m.my : o.ry) + Math.sin(o.phi) * 24 } : m && m.mx != null ? { x: m.mx, y: m.my } : o; };
    function follow(o) { stopAuto(); if (!o) { S.follow = null; return; } if (o.rx != null) { S.follow = o; const p = pos(o); flyTo({ p: new T.Vector3(p.x + 50, 40, p.y + 62), t: new T.Vector3(p.x, 2, p.y) }, 900); } else chase(o); }
    /* ---------- the opening shot: a truck passes along the court at first light, then up and over while the roof fades away ---------- */
    function intro(ms = 10500) { S.wantIntro = ms; }   // it starts with the next picture, when the day on screen is built
    function startIntro() {
      const ms = S.wantIntro; S.wantIntro = 0; stopAuto(); S.follow = null; S.fly = null; const G = S.sim.G, W = G.W, H = G.H, RY = G.ROAD_Y, V = (x, y, z) => new T.Vector3(x, y, z), end = shot('overview'), t = S.sim.trucks.find(q => q.ph === 'drive') || S.sim.trucks.find(q => q.ph === 'docked'), mid = V(W * 0.62, 105, H + 250);
      const P = t && t.ph === 'drive' ? [V(G.GATE_X - 150, 1.4, RY + 12), V(G.GATE_X - 195, 5, RY + 12.5), mid, end.p] : [V((t ? t.rx : G.DOORS[0].x) - 40, 4.5, H + 92), V((t ? t.rx : G.DOORS[0].x) + 34, 7, H + 104), mid, end.p];
      S.intro = { ms, u: 0, step: -1, end, P, t, T0: t ? null : V(W * 0.3, 5, H + 6) };
    }
    function endIntro(jump) { const I = S.intro; if (!I) return; S.intro = null; S.site.closed(0); if (jump) { cam.position.copy(I.end.p); ctl.target.copy(I.end.t); } ctl.update(); api.onIntro(null); }
    const bez = (P, u, out) => { const q = 1 - u; return out.set(0, 0, 0).addScaledVector(P[0], q * q * q).addScaledVector(P[1], 3 * q * q * u).addScaledVector(P[2], 3 * q * u * u).addScaledVector(P[3], u * u * u); };
    const eye = new T.Vector3();
    function introStep(dt) {
      const I = S.intro; I.u = Math.min(1, I.u + dt * 1000 / I.ms); const u = I.u, k = Math.pow(smooth(-0.12, 1, u), 1.25);
      bez(I.P, k, cam.position); if (cam.position.y < -1.5) cam.position.y = -1.5;
      // the eye stays on the truck, then moves to the building
      if (I.t) { const o = S.trucks.get(I.t), c = Math.cos(I.t.phi), s = Math.sin(I.t.phi), d = I.t.ph === 'docked' ? 24 : 46; eye.set((o ? o.mx : I.t.rx) + c * d, 3, (o ? o.my : I.t.ry) + s * d); } else eye.copy(I.T0);
      ctl.target.copy(eye).lerp(I.end.t, smooth(0.34, 0.86, u)); cam.lookAt(ctl.target); S.site.closed(1 - smooth(0.5, 0.74, u)); const step = u < 0.46 ? 0 : 1; if (step !== I.step) { I.step = step; api.onIntro(step); }
      if (I.u >= 1) endIntro(true);
    }
    canvas.addEventListener('pointerdown', () => endIntro()); canvas.addEventListener('wheel', () => endIntro(), { passive: true });
    function camera(now, dt) {
      if (S.tour) tourStep(now, dt);
      if (S.follow) { const p = pos(S.follow), l = S.fl; if (l && l.o === S.follow) { const dx = p.x - l.x, dz = p.y - l.y; if (S.fly) { S.fly.p1.x += dx; S.fly.p1.z += dz; S.fly.t1.x += dx; S.fly.t1.z += dz; } else { cam.position.x += dx; cam.position.z += dz; ctl.target.x += dx; ctl.target.z += dz; } } S.fl = { o: S.follow, x: p.x, y: p.y }; } else S.fl = null;
      if (S.fly) { const f = S.fly, u = clamp((now - f.at) / f.ms, 0, 1), e = u * u * (3 - 2 * u); cam.position.lerpVectors(f.p0, f.p1, e); ctl.target.lerpVectors(f.t0, f.t1, e); if (u >= 1) S.fly = null; }
      if (S.intro) introStep(dt); else ctl.update(); if (cam.position.y < 3 && !S.intro) cam.position.y = 3;
      // the ceiling closes over anyone who goes inside; the near plane moves out with the distance, which keeps far lines steady
      const G = S.sim.G, p = cam.position; S.inside = p.x > 0 && p.x < G.W && p.z > 0 && p.z < G.H && p.y < S.clear - 4; S.site.ceiling.visible = S.inside;
      const near = clamp(p.distanceTo(ctl.target) / 60, 0.8, 14); if (Math.abs(near - cam.near) > cam.near * 0.15) { cam.near = near; cam.updateProjectionMatrix(); }
      for (const w of S.walls) { const inside = (cam.position.x - w.x) * w.nx + (cam.position.z - w.z) * w.nz < 0; w.fm.visible = inside; w.lm.visible = !inside; }
    }

    /* ---------- what is under the pointer ---------- */
    const ray = new T.Raycaster(), ndc = new T.Vector2();
    function pick(mx, my) {
      const sim = S.sim; if (!sim) return null; ndc.set(mx / S.w * 2 - 1, 1 - my / S.h * 2); ray.setFromCamera(ndc, cam); const o = ray.ray.origin, d = ray.ray.direction, G = sim.G;
      const slabHit = (x0, y0, z0, x1, y1, z1, ox = o.x, oz = o.z, dx = d.x, dz = d.z) => { let a = 0, b = 1e9; for (const [p, v, lo, hi] of [[ox, dx, x0, x1], [o.y, d.y, y0, y1], [oz, dz, z0, z1]]) { if (Math.abs(v) < 1e-9) { if (p < lo || p > hi) return null; continue; } let t0 = (lo - p) / v, t1 = (hi - p) / v; if (t0 > t1) [t0, t1] = [t1, t0]; a = Math.max(a, t0); b = Math.min(b, t1); if (a > b) return null; } return a; };
      let best = null, bt = 1e9;
      if (!sim.auto) for (const L of G.lines) { const t = slabHit(L.x0, 0, G.RACK_Y0, L.x1, (G.levels - 1) * G.pitch + 4, G.RACK_Y1); if (t != null && t < bt) { bt = t; const z = o.z + d.z * (t + 0.02), y = o.y + d.y * (t + 0.02), q = clamp(Math.floor((G.RACK_Y1 - z) / G.BAY_W), 0, G.NB - 1), bay = G.bays.find(k => k.line === L && k.b === q); if (!bay) continue; const p = z > bay.y0 + G.BAY_W / 2 ? 0 : 1; best = { loc: bay.ground[p], lvl: clamp(Math.floor(y / G.pitch), 0, G.levels - 1) }; } }
      for (const t of sim.trucks) { if (t.ph === 'sched' || t.ph === 'gone') continue; const c = Math.cos(t.phi), s = Math.sin(t.phi), ox = (o.x - t.rx) * c + (o.z - t.ry) * s, oz = -(o.x - t.rx) * s + (o.z - t.ry) * c, h = slabHit(0, YARD, -4.3, 57.5, 9.5, 4.3, ox, oz, d.x * c + d.z * s, -d.x * s + d.z * c); if (h != null && h < bt) { bt = h; best = { truck: t }; } }
      let ba = 1e9; for (const a of sim.agents) { v3.set(a.x, 3.5, a.y).sub(o); const t = v3.dot(d); if (t < 0 || t > bt + 6) continue; const off = Math.sqrt(Math.max(0, v3.lengthSq() - t * t)), lim = Math.max(3.6, t * 0.016); if (off < lim && off < ba) { ba = off; best = { agent: a }; } }
      return best;
    }

    function resize(w, h, dpr) { S.w = w; S.h = h; S.dpr = dpr; S.wake = performance.now(); renderer.setPixelRatio(D.ratio(pace.level, dpr)); renderer.setSize(w, h, false); const was = cam.aspect; cam.aspect = w / h; cam.updateProjectionMatrix(); if (S.intro) { S.intro.end = shot('overview'); S.intro.P[3] = S.intro.end.p; } else if (S.sim && !S.user && !S.follow && !S.tour && Math.abs(was - cam.aspect) > 0.02) preset(S.shot || 'overview', true); for (const o of [...S.agents.values(), ...S.trucks.values()]) sizeLabel(o.lab); }
    /* on a slow computer the picture is made in two parts: what stands still is drawn once and kept, with its depth, for as long as the camera
       rests; what moves is drawn over it every time. While the camera moves the kept part is drawn each time, with fewer pixels. */
    const layer = {
      rt: null, stale: true, eye: new T.Matrix4(), lens: new T.Matrix4(), k: 1, move: 0.8, at: -1e9, wait: 1500, drawn: false, moving: false,
      drop() { if (this.rt) { this.rt.depthTexture.dispose(); this.rt.dispose(); this.rt = null; } this.stale = true; this.at = -1e9; },
      make() {
        renderer.getDrawingBufferSize(this.size || (this.size = new T.Vector2())); const w = this.size.x, h = this.size.y; if (this.rt && this.rt.width === w && this.rt.height === h) return; this.drop();
        const d = new T.DepthTexture(w, h); d.minFilter = d.magFilter = T.NearestFilter; this.rt = new T.WebGLRenderTarget(w, h, { depthTexture: d, samples: D.LEVELS[pace.level].edges ? 4 : 0, generateMipmaps: false });
        this.rt.texture.colorSpace = T.SRGBColorSpace; this.rt.texture.internalFormat = 'RGBA8'; this.rt.isXRRenderTarget = true;   // three.js then writes finished screen colors into it, with the same shaders as on the screen
        if (!this.pane) {
          this.mat = new T.ShaderMaterial({ uniforms: { c: { value: null }, d: { value: null }, k: { value: 1 } }, depthFunc: T.AlwaysDepth, toneMapped: false, vertexShader: 'varying vec2 q; uniform float k; void main() { q = uv * k; gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }', fragmentShader: 'varying vec2 q; uniform sampler2D c, d; void main() { gl_FragColor = vec4(texture2D(c, q).rgb, 1.0); gl_FragDepth = texture2D(d, q).r; }' });
          const m = new T.Mesh(new T.PlaneGeometry(1, 1), this.mat); m.frustumCulled = false; this.pane = new T.Scene(); this.pane.add(m);
        }
        this.mat.uniforms.c.value = this.rt.texture; this.mat.uniforms.d.value = d;
      },
      draw(now, gap) {
        this.make(); const same = cam.matrixWorld.equals(this.eye) && cam.projectionMatrix.equals(this.lens);
        if (this.drawn && gap > 0 && gap < 4000) { if (this.moving) this.move = clamp(this.move * (gap > 45 ? 0.88 : gap < 24 ? 1.08 : 1), 0.4, 1); else this.wait = clamp(gap * 12, 1500, 4000); }   // redrawing it costs at most a twelfth of the time
        const go = !same || this.k < 1 || (this.stale && now - this.at > this.wait) || now - this.at > 6000; this.drawn = go; this.moving = go && !same;
        if (go) {
          const k = this.k = same || this.at < 0 ? 1 : this.move, w = Math.round(this.rt.width * k), h = Math.round(this.rt.height * k); this.eye.copy(cam.matrixWorld); this.lens.copy(cam.projectionMatrix); this.stale = false; this.at = now;
          if (now - S.shAt > 2000 || S.sh <= 0) { S.sh = 1; S.shAt = now; renderer.shadowMap.needsUpdate = true; }
          mov.visible = false; this.rt.viewport.set(0, 0, w, h); this.rt.scissor.set(0, 0, w, h); this.rt.scissorTest = true; renderer.setRenderTarget(this.rt); renderer.render(scene, cam); renderer.setRenderTarget(null); mov.visible = true;
          this.mat.uniforms.k.value = w / this.rt.width;
        }
        renderer.render(this.pane, cam); renderer.autoClear = base.visible = false; renderer.render(scene, cam); renderer.autoClear = base.visible = true;
      },
    };
    /* the level of detail, set by the measured time per picture */
    const pace = D.create(from, mode, l => { detail(); api.onDetail && api.onDetail(l); });
    function detail() {
      const q = D.LEVELS[pace.level], n = q.sh; if (sun.shadow.mapSize.x !== n) { sun.shadow.mapSize.set(n, n); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
      S.cast = !q.still; mov.traverse(k => { if (k.userData.casts) k.castShadow = S.cast; }); layer.drop();
      boards(); S.sh = 0; if (S.w) resize(S.w, S.h, S.dpr);
    }
    // the first 36 corners are the load, the other 36 the pallet's boards
    function boards() { const n = D.LEVELS[pace.level].wood ? Infinity : 36; dynM.geometry.setDrawRange(0, n); if (S.stockMesh) S.stockMesh.geometry.setDrawRange(0, n); }
    detail();
    // mix: how far the picture is between the last two steps of the day (1 = at the last one), so slow speeds stay smooth
    function draw(sim, now, mix = 1) {
      const gap = now - S.last, dt = Math.min(0.1, Math.max(0.001, gap / 1000 || 0.016)), first = !S.sim; if (S.last && !document.hidden && !(layer.rt && layer.drawn)) pace.tick(gap); else pace.rest(); S.last = now;
      if (S.sim !== sim) { const old = S.sim && S.sim.G, same = old && old.W === sim.G.W && old.H === sim.G.H && !!old.auto === !!sim.G.auto; S.sim = sim; S.follow = null; endIntro(true); buildStatic(sim); if (first || !same || !S.user) preset(first || !S.shot ? 'overview' : S.shot, true); if (o.eye && first) { cam.position.copy(o.eye.p); ctl.target.copy(o.eye.t); S.user = true; } boards(); S.sh = 0; layer.drop(); pace.rest(); }
      S.mix = mix; if (S.wantIntro) startIntro();
      nDyn = 0; nTag = 0; const sel = api.selected(), night = daylight(sim, now);
      if (now - S.stock.at > 280 || S.stock.view !== api.view()) { S.stock.at = now; syncStock(sim); }
      if (sim.auto) drawAuto(sim, dt); else drawManual(sim);
      if (sim.auto) for (const m of dropM) m.visible = false;
      drawAgents(sim, dt, now, sel && sel.agent); drawTrucks(sim, sel && sel.truck, night);
      dynM.count = nDyn; tagM.count = nTag; for (const a of [dynM.instanceMatrix, dynM.instanceColor, dynM.userData.kind]) send(a, 0, nDyn); for (const a of [tagM.instanceMatrix, tagM.instanceColor]) send(a, 0, nTag);
      for (const k of S.doors) { const t = sim.trucks.find(q => q.door === k.d || (q.door && q.door.id === k.d.id && q.ph === 'docked')), dock = t && t.ph === 'docked'; k.open = lerp(k.open, dock ? 1 : 0, Math.min(1, dt * 4)); k.panel.position.y = k.open * 9.4; k.panel.visible = k.open < 0.97; k.lm.material.color.set(k.d.down || (sim.doors.find(q => q.id === k.d.id) || {}).down ? '#ff5247' : dock ? '#ff5247' : t && t.ph === 'back' ? '#ffb02e' : '#2fd07a'); }
      const passing = sim.trucks.some(t => (t.ph === 'drive' || t.ph === 'in') && t.rx - sim.G.RIG < sim.G.GATE_X + 4 && t.rx > sim.G.GATE_X - 2); S.arm.rotation.x = lerp(S.arm.rotation.x, passing ? -1.35 : 0, Math.min(1, dt * 5));
      S.heat.visible = api.view() === 'heat'; if (S.heat.visible && now - S.heatAt > 600) { S.heatAt = now; const c = api.heat(sim); if (c) { if (!S.heat.material.map || S.heat.material.map.image !== c) { if (S.heat.material.map) S.heat.material.map.dispose(); S.heat.material.map = new T.CanvasTexture(c); S.heat.material.map.colorSpace = T.SRGBColorSpace; S.heat.material.needsUpdate = true; } S.heat.material.map.needsUpdate = true; layer.stale = true; } }
      /* selection */
      ring.visible = !!(sel && (sel.agent || sel.truck)); pathL.visible = false; selBox.visible = false;
      if (ring.visible) { const p = pos(sel.agent || sel.truck); ring.position.set(p.x, sel.agent ? 0.2 : YARD + 0.3, p.y); ring.scale.setScalar(sel.agent ? (sel.agent.onFoot ? 0.7 : 1.35) : 6.2); }
      const plan = sel && sel.agent && sim.ahead ? sim.ahead(sel.agent) : null; let nd = 0;
      if (plan) { const a = sel.agent, P = pathGeo.attributes.position; let n = 0; P.setXYZ(n++, a.x, 0.4, a.y); for (const q of plan.pts) { if (n >= 600) break; P.setXYZ(n++, q.x, 0.4, q.y); } P.needsUpdate = true; pathGeo.setDrawRange(0, n); pathL.visible = n > 1; for (const q of plan.left) { let m = stopM[nd]; if (!m) { m = new T.Mesh(UNIT.cyl, stopMat); stopM.push(m); fx.add(m); } m.visible = true; m.position.set(q.x, 0.35, q.y); m.scale.set(1.1, 0.3, 1.1); nd++; } }
      for (let i = nd; i < stopM.length; i++) stopM[i].visible = false;
      if (!plan && sel && sel.agent && sel.agent.mode === 'move' && sel.agent.path) { const a = sel.agent, P = pathGeo.attributes.position; let n = 0; P.setXYZ(n++, a.x, 0.4, a.y); for (let k = a.pi; k < a.path.length && n < 300; k++) P.setXYZ(n++, a.path[k].x, 0.4, a.path[k].y); P.needsUpdate = true; pathGeo.setDrawRange(0, n); pathL.visible = n > 1; }
      if (sel && sel.loc) { const b = sel.loc.bay, G = sim.G, l = sel.lvl || 0; selBox.visible = true; selBox.position.set((b.x0 + b.x1) / 2, (l + 0.45) * G.pitch, sel.loc.y); selBox.scale.set(b.x1 - b.x0 + 0.5, G.pitch * 0.95, G.BAY_W / 2); }
      camera(now, dt); cam.updateMatrixWorld(); spreadLabels(); const q = D.LEVELS[pace.level]; if (q.still) return layer.draw(now, gap); if (S.sh-- <= 0 || now - S.shAt > 2000) { S.sh = q.every - 1; S.shAt = now; renderer.shadowMap.needsUpdate = true; } renderer.render(scene, cam);
    }
    // the picture can stay as it is: the day is paused, the camera rests and nothing was picked or changed for a second
    function still(sim, now) {
      const k = S.seen, a = api.selected(), n = { sim, t: sim.t, sel: a, view: api.view(), labels: api.labels(), n: (sim.issues || []).length };
      let same = S.sim === sim && !(layer.rt && (layer.stale || layer.k < 1)) && !S.fly && !S.tour && !S.intro && !S.wantIntro && !ctl.update(); for (const q in n) if (k[q] !== n[q]) same = false;
      S.seen = n; if (!same) S.wake = now; return now - S.wake > 1000;
    }
    const rest = () => { S.last = 0; };   // pictures are skipped on purpose from here: the gap says nothing about speed
    function close() { layer.drop(); ctl.dispose(); renderer.dispose(); renderer.forceContextLoss(); }
    const dolly = k => { S.fly = null; S.user = true; const o = cam.position.clone().sub(ctl.target); o.setLength(clamp(o.length() * k, ctl.minDistance, ctl.maxDistance)); cam.position.copy(ctl.target).add(o); };
    const look = (x, y, down) => { stopAuto(); S.follow = null; S.user = true; flyTo({ p: down ? new T.Vector3(x, 50, y + 48) : new T.Vector3(x + 34, 62, y + 74),   // down: along an aisle, between the racks
       t: new T.Vector3(x, 0, y) }); };
    return { draw, still, rest, layer, mark, close, resize, pick, pace, edges, soft, dolly, follow, look, tour, intro, endIntro, opening: () => !!(S.intro || S.wantIntro), preset: (n, i) => { S.shot = n; S.user = false; preset(n, i); }, following: () => S.follow, touring: () => !!S.tour, cam, ctl, S, renderer, info: () => renderer.info.render };
  }
  return { create, supported };
})();
if (typeof module !== 'undefined') module.exports = WHS_VIEW3D;
