/* What surrounds the 3D floor: sky, ground, streets, neighbours, trees, the truck court, lamps and the ceiling, plus the
   look of the pallet loads. Everything is drawn from code (no image files) and nothing here changes a result.
   create(T, YARD, Builder, unit) returns { sky, loads, build }; view3d.js calls it once, and build() again only when the building changes. */
const WHS_SCENERY = (() => {
  const FD = "'Barlow Condensed','Arial Narrow',sans-serif";
  const hash = n => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, smooth = (a, b, v) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
  const noise = (x, y) => { const X = Math.floor(x), Y = Math.floor(y), u = smooth(0, 1, x - X), v = smooth(0, 1, y - Y), h = (a, b) => hash(a * 1.37 + b * 57.31); return (h(X, Y) * (1 - u) + h(X + 1, Y) * u) * (1 - v) + (h(X, Y + 1) * (1 - u) + h(X + 1, Y + 1) * u) * v; };
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };

  /* ---------- how a product is packed: one row of the load texture each ---------- */
  const LOOK = { big: 0, small: 1, print: 2, white: 3, wrap: 4, bottles: 5, bags: 6, plain: 7 }, LOOKS = 8, SIDE = 0.6, TOP = 0.86;
  function lookOf(sku) {   // by category where its name says enough, otherwise spread out
    const r = hash((sku.i ?? 0) * 3.3 + 1), c = `${sku.cat || ''} ${sku.desc || ''}`.toLowerCase();
    if (/bever|drink|water|soda|juice|beer|wine|milk/.test(c)) return r < 0.72 ? LOOK.bottles : LOOK.big;
    if (/pet|feed|seed|flour|sugar|salt|cement|soil|rice/.test(c)) return r < 0.6 ? LOOK.bags : LOOK.print;
    if (/paper|tissue|house|clean|care|health|beauty|pharma|cosmet/.test(c)) return r < 0.5 ? LOOK.white : r < 0.75 ? LOOK.print : LOOK.big;
    if (/snack|candy|cook|cereal/.test(c)) return r < 0.5 ? LOOK.print : r < 0.8 ? LOOK.small : LOOK.white;
    return r < 0.4 ? LOOK.big : r < 0.7 ? LOOK.small : r < 0.85 ? LOOK.print : LOOK.white;
  }

  function create(T, YARD, Builder, unit) {
    const tex = (c, o = {}) => { const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = o.aniso || 8; if (o.repeat) t.wrapS = t.wrapT = T.RepeatWrapping; return t; };

    /* ---------- pallet loads ---------- */
    function loadTex() {
      const W = 512, H = 256, [c, g] = canvas(W, H * LOOKS), S = Math.round(W * SIDE), E = Math.round(W * TOP);
      for (let k = 0; k < LOOKS; k++) {
        const y0 = H * (LOOKS - 1 - k); g.save(); g.translate(0, y0); g.beginPath(); g.rect(0, 0, W, H); g.clip();
        const shade = (hex, f) => { const n = parseInt(hex.slice(1), 16), q = v => Math.round(clamp(v * f, 0, 255)); return `rgb(${q(n >> 16)},${q(n >> 8 & 255)},${q(n & 255)})`; };
        const carton = (x, y, w, h, base, o = {}) => {
          const v = hash(x * 1.3 + y * 2.1 + k * 17); g.fillStyle = shade(base, 0.93 + 0.12 * v); g.fillRect(x, y, w, h);
          const q = g.createLinearGradient(0, y, 0, y + h); q.addColorStop(0, 'rgba(255,255,255,.10)'); q.addColorStop(1, 'rgba(40,20,0,.13)'); g.fillStyle = q; g.fillRect(x, y, w, h);
          if (o.band) { g.fillStyle = o.band; g.fillRect(x, y + h * 0.56, w, h * 0.2); g.fillStyle = 'rgba(255,255,255,.75)'; g.fillRect(x + w * 0.12, y + h * 0.62, w * 0.42, h * 0.07); }
          if (o.tape !== false) { g.fillStyle = 'rgba(120,84,44,.38)'; g.fillRect(x + w * 0.44, y, w * 0.12, h * (o.top ? 1 : 0.2)); }
          if (!o.top && v > 0.45) { g.fillStyle = '#f2f1ec'; const lw = w * 0.26, lh = h * 0.26; g.fillRect(x + w * 0.66, y + h * 0.24, lw, lh); g.fillStyle = '#2a2a2a'; for (let b = 0; b < 6; b++) g.fillRect(x + w * 0.68 + b * lw * 0.15, y + h * 0.28, lw * (b % 2 ? 0.05 : 0.09), lh * 0.5); }
          g.strokeStyle = 'rgba(52,32,12,.62)'; g.lineWidth = 2; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
        };
        const grid = (x0, w, cols, rows, base, o = {}) => { const cw = w / cols, rh = H / rows; for (let r = 0; r < rows; r++) for (let i = -1; i <= cols; i++) { const x = x0 + (i + (r % 2 && !o.top ? 0.5 : 0)) * cw; g.save(); g.beginPath(); g.rect(x0, 0, w, H); g.clip(); carton(x, r * rh, cw, rh, base, o); g.restore(); } };
        const K = '#c79f6c';
        if (k === LOOK.big) { grid(0, S, 3, 4, K); grid(S, E - S, 2, 3, K, { top: true }); }
        else if (k === LOOK.small) { grid(0, S, 5, 6, '#bd9561'); grid(S, E - S, 3, 4, '#bd9561', { top: true }); }
        else if (k === LOOK.print) { grid(0, S, 3, 5, '#cba877', { band: '#b5503f' }); grid(S, E - S, 2, 3, '#cba877', { top: true }); }
        else if (k === LOOK.white) { grid(0, S, 4, 5, '#e4e2dc', { band: '#3f7fae', tape: false }); grid(S, E - S, 2, 3, '#e4e2dc', { top: true }); }
        else if (k === LOOK.wrap) {
          grid(0, S, 4, 5, '#c9b496'); grid(S, E - S, 2, 3, '#c9b496', { top: true }); g.fillStyle = 'rgba(214,228,238,.3)'; g.fillRect(0, 0, E, H);
          for (let i = 0; i < 26; i++) { g.strokeStyle = `rgba(255,255,255,${0.12 + 0.3 * hash(i + 5)})`; g.lineWidth = 1 + 5 * hash(i + 9); const y = H * hash(i * 2.3), d = 16 - 32 * hash(i); g.beginPath(); g.moveTo(0, y); g.lineTo(S, y + d); g.stroke(); }
          g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 3; g.beginPath(); g.moveTo(S, 0); g.lineTo(E, H); g.moveTo(E, 0); g.lineTo(S, H); g.stroke();
        } else if (k === LOOK.bottles) {   // shrink-wrapped trays of bottles, five layers with slip sheets
          for (let r = 0; r < 5; r++) for (let i = 0; i < 12; i++) { const x = i * S / 12, y = r * H / 5, w = S / 12, h = H / 5, cl = ['#3f86a8', '#4a93b4', '#3a7c9e'][(i >> 2) % 3]; g.fillStyle = shade(cl, 0.9 + 0.2 * hash(i + r * 13)); g.fillRect(x, y, w, h); g.fillStyle = 'rgba(255,255,255,.34)'; g.fillRect(x + w * 0.22, y + h * 0.12, w * 0.16, h * 0.7); g.fillStyle = '#eef3f5'; g.fillRect(x + w * 0.08, y + h * 0.42, w * 0.84, h * 0.26); g.fillStyle = 'rgba(8,30,44,.42)'; g.fillRect(x, y, 2, h); g.fillStyle = '#c79f6c'; g.fillRect(x, y + h - 6, w, 6); }
          for (let r = 0; r < 9; r++) for (let i = 0; i < 6; i++) { const w = (E - S) / 6, h = H / 9; g.fillStyle = shade('#7fb0c6', 0.86 + 0.2 * hash(i * 7 + r)); g.fillRect(S + i * w, r * h, w, h); g.fillStyle = '#eef6fa'; g.beginPath(); g.arc(S + (i + 0.5) * w, (r + 0.5) * h, w * 0.26, 0, 7); g.fill(); }
        } else if (k === LOOK.bags) {
          for (let r = 0; r < 8; r++) for (let i = -1; i < 3; i++) { const w = S / 2.5, h = H / 8, x = (i + (r % 2) * 0.5) * w, y = r * h; g.save(); g.beginPath(); g.rect(0, 0, S, H); g.clip(); g.fillStyle = shade('#ddd3bd', 0.9 + 0.14 * hash(i * 3 + r)); g.fillRect(x, y, w, h); const q = g.createLinearGradient(0, y, 0, y + h); q.addColorStop(0, 'rgba(255,255,255,.35)'); q.addColorStop(1, 'rgba(60,45,20,.45)'); g.fillStyle = q; g.fillRect(x, y, w, h); g.fillStyle = 'rgba(66,110,70,.8)'; g.fillRect(x + w * 0.3, y + h * 0.3, w * 0.4, h * 0.34); g.fillStyle = 'rgba(50,38,20,.6)'; g.fillRect(x, y, 3, h); g.restore(); }
          for (let r = 0; r < 3; r++) for (let i = 0; i < 2; i++) { const w = (E - S) / 2, h = H / 3; g.fillStyle = shade('#ddd3bd', 0.95 + 0.1 * hash(i + r * 5)); g.fillRect(S + i * w, r * h, w, h); g.strokeStyle = 'rgba(60,45,20,.5)'; g.lineWidth = 3; g.strokeRect(S + i * w, r * h, w, h); g.fillStyle = 'rgba(66,110,70,.8)'; g.fillRect(S + (i + 0.3) * w, (r + 0.3) * h, w * 0.4, h * 0.4); }
        } else { g.fillStyle = '#ffffff'; g.fillRect(0, 0, E, H); g.strokeStyle = 'rgba(30,34,40,.35)'; g.lineWidth = 2; for (let r = 0; r <= 4; r++) { g.beginPath(); g.moveTo(0, r * 64); g.lineTo(E, r * 64); g.stroke(); } for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * S / 4, 0); g.lineTo(i * S / 4, H); g.stroke(); } }
        // the pallet: deck boards over blocks, dark gaps between
        g.fillStyle = '#33271a'; g.fillRect(E, 0, W - E, H); g.fillStyle = '#b8966a'; g.fillRect(E, 0, W - E, H * 0.24); g.fillRect(E, H * 0.8, W - E, H * 0.2); g.fillStyle = '#a5835a'; for (const q of [0, 0.42, 0.84]) g.fillRect(E + (W - E) * q, H * 0.24, (W - E) * 0.17, H * 0.56);
        g.restore();
      }
      return tex(c, { aniso: 8 });
    }
    // a pallet with its load; `kind` picks the row of the texture, and the wood keeps its height whatever the load's
    function loadGeo(wood) {
      const P = [], N = [], U = [], I = []; let v = 0;
      const put = (g, u0, u1, t0, t1) => { const p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv; for (let k = 0; k < p.count; k++) { const top = Math.abs(n.getY(k)) > 0.5; P.push(p.getX(k), p.getY(k), p.getZ(k)); N.push(n.getX(k), n.getY(k), n.getZ(k)); U.push(top ? t0 + t.getX(k) * (t1 - t0) : u0 + t.getX(k) * (u1 - u0), 0.012 + 0.976 * t.getY(k)); } for (let k = 0; k < g.index.count; k++) I.push(v + g.index.getX(k)); v += p.count; };
      const load = new T.BoxGeometry(3.3, 1, 3.5); load.translate(0, 0.5, 0); put(load, 0.003, SIDE - 0.004, SIDE + 0.004, TOP - 0.004);
      if (wood) { const w = new T.BoxGeometry(3.42, 0.46, 3.66); w.translate(0, 0.23, 0); put(w, TOP + 0.006, 0.996, TOP + 0.006, 0.996); }
      const o = new T.BufferGeometry(); o.setAttribute('position', new T.Float32BufferAttribute(P, 3)); o.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); o.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); o.setIndex(I); return o;
    }
    function loadMat() {
      const m = new T.MeshLambertMaterial({ map: loadTex() });
      m.onBeforeCompile = s => {
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float kind;')
          .replace('#include <uv_vertex>', `#include <uv_vertex>\n{ vec2 q = uv; if (q.x < ${SIDE.toFixed(3)}) q.y *= clamp((instanceMatrix[1][1] - 0.46) / 4.4, 0.1, 1.0); vMapUv = vec2(q.x, (kind + q.y) / ${LOOKS.toFixed(1)}); }`)
          .replace('#include <begin_vertex>', `vec3 transformed = position;\n{ float hh = instanceMatrix[1][1]; transformed.y = (uv.x > ${TOP.toFixed(3)} ? position.y : 0.46 + position.y * max(hh - 0.46, 0.001)) / max(hh, 0.01); }`);
      };
      m.customProgramCacheKey = () => 'whs-load'; return m;
    }
    function loads(n, wood = true) {   // an instanced mesh of n loads, with a look and a tint for each
      const g = loadGeo(wood), k = new T.InstancedBufferAttribute(new Float32Array(Math.max(1, n)), 1); g.setAttribute('kind', k);
      const m = new T.InstancedMesh(g, loads.mat || (loads.mat = loadMat()), Math.max(1, n)); m.userData.kind = k; m.frustumCulled = false; m.setColorAt(0, new T.Color('#fff')); return m;
    }

    /* ---------- sky: colors at the horizon and overhead, a glow around the sun, thin clouds ---------- */
    const SKY = { low: { night: new T.Color('#182233'), dawn: new T.Color('#e2b08c'), day: new T.Color('#c2d1dc') }, top: { night: new T.Color('#090e18'), dawn: new T.Color('#5d7ca8'), day: new T.Color('#3f78ba') } };
    const uni = { low: { value: new T.Color() }, top: { value: new T.Color() }, glow: { value: new T.Color() }, sun: { value: new T.Vector3(0, 1, 0) }, day: { value: 1 }, at: { value: 0 } };
    const dome = new T.Mesh(new T.SphereGeometry(100, 32, 20), new T.ShaderMaterial({
      uniforms: uni, side: T.BackSide, depthWrite: false, fog: false, toneMapped: false,
      vertexShader: 'varying vec3 d; void main() { d = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: `varying vec3 d; uniform vec3 low, top, glow, sun; uniform float day, at;
        float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
        void main() { vec3 q = normalize(d); float e = max(q.y, 0.0); vec3 c = mix(low, top, pow(e, 0.52)); float s = max(dot(q, sun), 0.0);
          c += glow * (0.32 * pow(s, 6.0) + 0.9 * pow(s, 180.0));
          if (q.y > 0.015) { vec2 p = q.xz / (q.y + 0.16) * 1.9 + at; float n = 0.5 * vn(p) + 0.27 * vn(p * 2.1 + 3.0) + 0.15 * vn(p * 4.3) + 0.08 * vn(p * 8.7); float k = smoothstep(0.5, 0.78, n) * smoothstep(0.015, 0.2, q.y); c = mix(c, mix(low, vec3(1.0), 0.55 * day), 0.62 * k); }
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }` }));
    dome.frustumCulled = false; dome.renderOrder = 20;   // last, so only the sky that shows is painted
    // up: 0 night to 1 day; low: 1 at sunrise and sunset; side: -1 morning to 1 evening. Returns the horizon color, which the fog shares.
    function sky(up, low, side, now) {
      uni.low.value.copy(SKY.low.night).lerp(SKY.low.day, up).lerp(SKY.low.dawn, low * 0.72); uni.top.value.copy(SKY.top.night).lerp(SKY.top.day, up).lerp(SKY.top.dawn, low * 0.6);
      uni.glow.value.set('#ffc48a').multiplyScalar(0.25 + 0.75 * low).multiplyScalar(up > 0.02 ? 1 : 0); uni.day.value = up; uni.at.value = now * 0.0000035; uni.sun.value.set(-side * 0.86, 0.1 + 0.75 * (1 - Math.abs(side)), 0.42).normalize(); return uni.low.value;
    }

    /* ---------- ground materials ---------- */
    function grassTex() { const [c, g] = canvas(256, 256); g.fillStyle = '#eceee6'; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 5200; i++) { const x = 256 * hash(i * 1.1), y = 256 * hash(i * 2.7), v = hash(i * 4.9); g.fillStyle = v > 0.5 ? `rgba(255,255,240,${0.3 * v})` : `rgba(30,44,8,${0.26 * (1 - v)})`; g.fillRect(x, y, 1 + 1.4 * hash(i), 1 + 3 * hash(i + 7)); } return tex(c, { repeat: true }); }
    function asphaltTex() { const [c, g] = canvas(256, 256); g.fillStyle = '#e4e4e4'; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 7000; i++) { const v = hash(i * 3.7); g.fillStyle = v > 0.5 ? `rgba(255,255,255,${0.35 * v})` : `rgba(0,0,0,${0.3 * (1 - v)})`; g.fillRect(256 * hash(i * 1.3), 256 * hash(i * 2.9), 1.4, 1.4); } return tex(c, { repeat: true }); }
    let GM = null; const mats = () => GM || (GM = { grass: new T.MeshLambertMaterial({ map: grassTex(), vertexColors: true }), road: new T.MeshLambertMaterial({ map: asphaltTex(), vertexColors: true }), vc: new T.MeshLambertMaterial({ vertexColors: true }) });
        // flat rectangles [x0, z0, x1, z1, y, color], textured by where they lie
    function slabs(list, size, mat) {
      const P = [], N = [], C = [], U = [], I = [], col = new T.Color(); list.forEach(([x0, z0, x1, z1, y, c], k) => { col.set(c); for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) { P.push(x, y, z); N.push(0, 1, 0); C.push(col.r, col.g, col.b); U.push(x / size, z / size); } const v = k * 4; I.push(v, v + 3, v + 2, v, v + 2, v + 1); });
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); g.setAttribute('color', new T.Float32BufferAttribute(C, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); g.setIndex(I);
      const m = new T.Mesh(g, mat); m.receiveShadow = true; return m;
    }

    /* ---------- the truck court, painted once per layout: concrete at the doors, asphalt lane, joints, tire marks, lines ---------- */
    function courtTex(G, x0, x1, z0, z1, px) {
      const w = x1 - x0, h = z1 - z0, k = Math.min(px / w, 9), [c, g] = canvas(Math.round(w * k), Math.round(h * k)); g.scale(k, k); g.translate(-x0, -z0);
      const pad = z0 + 62; g.fillStyle = '#4b4e53'; g.fillRect(x0, z0, w, h);
      for (let i = 0; i < 2600; i++) { g.fillStyle = hash(i) > 0.5 ? 'rgba(255,255,255,.06)' : 'rgba(0,0,0,.08)'; const r = 0.12 + 0.2 * hash(i + 2); g.fillRect(x0 + w * hash(i * 1.9), z0 + h * hash(i * 3.1), r, r); }
      g.fillStyle = '#8f908d'; g.fillRect(x0, z0, w, pad - z0);
      for (let x = x0, i = 0; x < x1; x += 15, i++) for (let z = z0, j = 0; z < pad; z += 15.5, j++) { g.fillStyle = hash(i * 7.7 + j * 3.3) > 0.5 ? `rgba(255,255,255,${0.045 * hash(i + j * 9)})` : `rgba(20,20,20,${0.05 * hash(i * 3 + j)})`; g.fillRect(x, z, 15, 15.5); }
      g.strokeStyle = 'rgba(40,40,40,.5)'; g.lineWidth = 0.18; g.beginPath(); for (let x = x0; x < x1; x += 15) { g.moveTo(x, z0); g.lineTo(x, pad); } for (let z = z0 + 15.5; z <= pad + 0.1; z += 15.5) { g.moveTo(x0, z); g.lineTo(x1, z); } g.stroke();
      const mark = (x, wd, a) => { const q = g.createLinearGradient(0, z0, 0, z1 - 4); q.addColorStop(0, `rgba(16,16,18,${a})`); q.addColorStop(0.75, `rgba(16,16,18,${a * 0.6})`); q.addColorStop(1, 'rgba(16,16,18,0)'); g.fillStyle = q; g.fillRect(x - wd / 2, z0, wd, z1 - z0 - 4); };
      const spots = [...G.DOORS.map(d => ({ x: d.x, id: d.id, door: true })), ...G.STALLS.map((x, i) => ({ x, id: 'Y' + (i + 1) }))];
      for (const s of spots) {
        for (const o of [-3.4, 3.4]) { mark(s.x + o, 1.5, s.door ? 0.3 : 0.16); mark(s.x + o + 0.5, 0.7, s.door ? 0.22 : 0.1); }
        for (let i = 0; i < 5; i++) { const r = 0.5 + 1.5 * hash(s.x + i); g.fillStyle = `rgba(18,16,14,${0.12 + 0.16 * hash(s.x + i * 3)})`; g.beginPath(); g.ellipse(s.x - 3 + 6 * hash(s.x * 1.7 + i), z0 + 44 + 14 * hash(s.x * 2.3 + i), r, r * 0.7, 0, 0, 7); g.fill(); }
        g.strokeStyle = 'rgba(18,18,20,.16)'; g.lineWidth = 1.1; for (const o of [-3, 3]) { g.beginPath(); g.moveTo(s.x + o, z1 - 26); g.quadraticCurveTo(s.x + o + 2, z1 - 9, s.x + 46, z1 - 8 + o * 0.8); g.stroke(); }
        g.fillStyle = s.door ? '#e2b91f' : '#e6e8ea'; for (const o of [-5.7, 5.4]) g.fillRect(s.x + o, z0 + 2, 0.34, 58);
        g.font = `700 4.6px ${FD}`; g.textAlign = 'center'; g.fillStyle = s.door ? '#e2b91f' : '#e6e8ea'; g.save(); g.translate(s.x, z0 + 60.5); g.fillText(s.id, 0, 4); g.restore();
      }
      const lane = G.ROAD_Y; g.strokeStyle = 'rgba(18,18,20,.2)'; g.lineWidth = 1.5; for (const o of [-3.4, 3.4]) { g.beginPath(); g.moveTo(x0, lane + o); g.lineTo(x1, lane + o); g.stroke(); }
      g.fillStyle = '#d7dadd'; g.fillRect(x0, z1 - 1.1, w, 0.34); for (let x = x0 + 40; x < x1 - 30; x += 90) { g.beginPath(); g.moveTo(x, lane - 0.4); g.lineTo(x + 8, lane - 0.4); g.lineTo(x + 8, lane - 1.6); g.lineTo(x + 8, lane + 1.6); g.moveTo(x, lane); g.lineTo(x + 3.6, lane - 1.9); g.lineTo(x + 3.6, lane + 1.9); g.closePath(); g.fill(); g.fillRect(x + 3, lane - 0.4, 6.5, 0.8); }
      // keep-clear box at the staff stairs and the stop line at the gate
      const q = G.STAFF_DOOR; g.save(); g.beginPath(); g.rect(q.x0 - 3, z0, q.x1 - q.x0 + 6, 11); g.clip(); g.strokeStyle = '#e2b91f'; g.lineWidth = 0.4; for (let x = -14; x < 24; x += 2) { g.beginPath(); g.moveTo(q.x0 + x, z0); g.lineTo(q.x0 + x + 11, z0 + 11); g.stroke(); } g.restore(); g.strokeStyle = '#e2b91f'; g.lineWidth = 0.35; g.strokeRect(q.x0 - 3, z0, q.x1 - q.x0 + 6, 11);
      if (G.GATE_X + 4 < x1) { g.fillStyle = '#eef0f2'; g.fillRect(G.GATE_X + 3, lane - 7, 1.4, 14); }
      return tex(c, { aniso: 16 });
    }

    /* ---------- trees ---------- */
    let TREE = null;
    function trees() {
      if (TREE) return TREE; const blob = new T.IcosahedronGeometry(1, 1), leaf = (b, x, y, z, r, c) => b.add(index(blob), new T.Matrix4().makeScale(r, r * 0.88, r).setPosition(x, y, z), c);
      const a = new Builder(); a.cyl(0, 0, 0.42, 0, 0.035, '#5a4735'); leaf(a, 0, 0.66, 0, 0.27, '#5d7a3a'); leaf(a, 0.15, 0.5, 0.08, 0.2, '#4c682f'); leaf(a, -0.16, 0.54, -0.05, 0.21, '#54713a'); leaf(a, 0.02, 0.84, 0.02, 0.17, '#6b8a45'); leaf(a, -0.04, 0.5, 0.17, 0.17, '#48632d');
      const f = new Builder(); f.cyl(0, 0, 0.2, 0, 0.03, '#4d3b2a'); for (const [y, r, h, c] of [[0.3, 0.24, 0.36, '#35502f'], [0.52, 0.18, 0.34, '#3c5a35'], [0.76, 0.12, 0.42, '#45653c']]) f.add(unit().cone, new T.Matrix4().makeScale(r, h, r).setPosition(0, y, 0), c);
      const s = new Builder(); leaf(s, 0, 0.35, 0, 0.5, '#4f6a34'); leaf(s, 0.4, 0.28, 0.1, 0.36, '#5b7a3c'); return TREE = [a.geo(), f.geo(), s.geo()];
    }
    const index = g => { if (!g.index) { const n = g.attributes.position.count, I = []; for (let i = 0; i < n; i++) I.push(i); g.setIndex(I); } return g; };

    /* ---------- one low neighbour building ---------- */
    function hall(b, x0, z0, x1, z1, h, wall, band, seed, side) {
      const y = YARD, W = x1 - x0, D = z1 - z0; b.box(x0, y, z0, x1, y + h, z1, wall); b.box(x0 - 0.4, y + h - 3.4, z0 - 0.4, x1 + 0.4, y + h - 1.6, z1 + 0.4, band); b.box(x0 - 0.5, y + h, z0 - 0.5, x1 + 0.5, y + h + 0.8, z1 + 0.5, '#a9aeb1'); b.box(x0 + 1.2, y + h + 0.6, z0 + 1.2, x1 - 1.2, y + h + 0.95, z1 - 1.2, '#cfd1ce');
      for (let i = 0; i < Math.floor(W * D / 5200); i++) { const x = x0 + 12 + (W - 34) * hash(seed + i * 1.7), z = z0 + 12 + (D - 30) * hash(seed + i * 2.9); b.box(x, y + h + 0.9, z, x + 9, y + h + 4.6, z + 6, '#b8bcbf'); b.box(x + 1, y + h + 4.6, z + 1, x + 4, y + h + 5.1, z + 5, '#7b8085'); }
      for (let x = x0 + 14; x < x1 - 14; x += 40) for (let z = z0 + 16; z < z1 - 12; z += 34) b.box(x, y + h + 0.9, z, x + 8, y + h + 1.5, z + 4, '#e9f0f4');
      if (side) for (let x = x0 + 24; x < x1 - 20; x += 14) { const z = side > 0 ? z1 : z0, s = side; b.box(x, y + 4, Math.min(z, z + s * 0.5), x + 9, y + 14, Math.max(z, z + s * 0.5), '#6f7780'); if (hash(seed + x) > 0.62) { b.box(x + 0.4, y + 4, Math.min(z + s * 1, z + s * 47), x + 8.6, y + 13.2, Math.max(z + s * 1, z + s * 47), '#eceef0'); b.box(x + 1, y, Math.min(z + s * 6, z + s * 44), x + 8, y + 4, Math.max(z + s * 6, z + s * 44), '#26282c'); } }
    }

    function car(b, x, z, c, flip) {   // 15 ft long, nose along x
      const y = YARD, f = flip ? -1 : 1, X = u => x + f * u, bx = (u0, u1, w, y0, v0, v1, W, y1, y2, cl) => f > 0 ? b.hull(X(u0), X(u1), w, y0, X(v0), X(v1), W, y1, y2, cl, z) : b.hull(X(u1), X(u0), w, y0, X(v1), X(v0), W, y2, y1, cl, z);
      bx(-7.3, 7.3, 3, y + 0.8, -7.2, 7, 2.9, y + 2.7, y + 2.4, c); bx(-6.2, 3.6, 2.8, y + 2.6, -4.9, 1.4, 2.35, y + 4.5, y + 4.5, '#1f2a35'); bx(-4.8, 1.3, 2.3, y + 4.5, -4.6, 1.1, 2.2, y + 4.62, y + 4.62, c);
      for (const u of [-4.6, 4.6]) for (const w of [-2.7, 2.7]) b.wheel(X(u), y + 1.05, z + w, 1.05, 0.6, '#17181a');
    }
    const STREET = '#5a5d61', DRIVE = '#54575b', CARS = ['#7a8088', '#c9cdd1', '#2f3a4a', '#8b3a34', '#e2e4e6', '#40586e', '#4b4f54'];
    /* ---------- everything outside the walls, and the ceiling ---------- */
    function build(sim, clear, px) {
      const R = new T.Group(), b = new Builder(), G = sim.G, W = G.W, H = G.H, M = mats(), RY = G.ROAD_Y, EX = G.GATE_X + 192, WX = -118, NZ = -150, SZ = RY + 176, out = { g: R, trees: 0 };
      const cx = W / 2, cz = H / 2, F = 2700;
      /* grass that varies: mown lawn on the site, fields and rough ground further out */
      const gp = new T.PlaneGeometry(F * 2, F * 2, 110, 110); gp.rotateX(-Math.PI / 2); gp.translate(cx, YARD - 0.5, cz); const P = gp.attributes.position, uv = gp.attributes.uv, C = new Float32Array(P.count * 3), col = new T.Color(), c2 = new T.Color();
      for (let i = 0; i < P.count; i++) { const x = P.getX(i), z = P.getZ(i), d = Math.max(Math.abs(x - cx) - W / 2, Math.abs(z - cz) - H / 2), n = noise(x / 170, z / 170), m = noise(x / 520 + 9, z / 520 + 4); col.set('#596942').lerp(c2.set('#6e7a4b'), n * 0.8); if (d > 620) col.lerp(c2.set(m > 0.62 ? '#8f8656' : m > 0.4 ? '#5c6d3d' : '#4a5c34'), 0.75); C[i * 3] = col.r; C[i * 3 + 1] = col.g; C[i * 3 + 2] = col.b; uv.setXY(i, x / 34, z / 34); }
      gp.setAttribute('color', new T.Float32BufferAttribute(C, 3)); const gm = new T.Mesh(gp, M.grass); gm.receiveShadow = true; R.add(gm);
      /* streets, the drive through the site, aprons of the neighbours */
      const y = YARD, S = [], line = '#e3e4e2', yel = '#d8b235', L = [], walk = '#a3a4a0', curb = '#b7b9b7';
      const street = (at, along) => { const q = (a0, a1, w0, w1, yy, c, to = S) => to.push(along === 'x' ? [a0, at + w0, a1, at + w1, yy, c] : [at + w0, a0, at + w1, a1, yy, c]); const lo = -F + (along === 'x' ? cx : cz), hi = F + (along === 'x' ? cx : cz), yy = y - (along === 'x' ? 0.24 : 0.28);
        q(lo, hi, -28, -22.6, yy + 0.02, walk, L); q(lo, hi, 22.6, 28, yy + 0.02, walk, L); q(lo, hi, -22, 22, yy, STREET); const o = yy + 0.1, near = along === 'x' ? cx : cz; for (const w of [-0.65, 0.35]) q(near - 1100, near + 1100, w, w + 0.3, o, yel, L); for (let a = near - 900; a < near + 900; a += 30) for (const w of [-11, 11]) q(a, a + 11, w, w + 0.35, o, line, L); };
      street(SZ, 'x'); street(NZ, 'x'); street(EX, 'z'); street(WX, 'z');
      S.push([WX + 22, RY - 12, -12, RY + 9, y - 0.02, DRIVE], [G.WX1 + 14, RY - 12, EX - 22, RY + 9, y - 0.02, DRIVE]);
      const NB = [];   // neighbours: x0, z0, x1, z1, height, wall, band, which side has docks
      const wallC = ['#cfd0cb', '#c3c9cd', '#d8d2c4', '#bfc4c2'], bandC = ['#8d3f35', '#3f6f63', '#54606e', '#b4873a'];
      for (let i = 0, x = WX + 56; x < EX - 160; i++) { const w = 210 + 110 * hash(i * 3.7), x1 = Math.min(x + w, EX - 48); NB.push([x, NZ - 260 - 40 * hash(i), x1, NZ - 104, 30 + 8 * hash(i * 2.1), i, 1]); x = x1 + 64; }
      for (let i = 0, z = NZ + 60; z < SZ - 170; i++) { const d = 190 + 90 * hash(i * 5.1), z1 = Math.min(z + d, SZ - 50); NB.push([WX - 350 - 40 * hash(i + 2), z, WX - 92, z1, 28 + 8 * hash(i * 1.9), i + 1, 0]); NB.push([EX + 84, z + 10, EX + 320 + 60 * hash(i + 4), z1, 28 + 9 * hash(i * 2.9), i + 2, 0]); z = z1 + 60; }
      for (let i = 0, x = WX + 40; x < EX + 60; i++) { const w = 240 + 90 * hash(i * 4.3), x1 = x + w; NB.push([x, SZ + 128, x1, SZ + 300 + 60 * hash(i + 6), 25 + 5 * hash(i * 3.1), i + 3, -1]); x = x1 + 80; }
      NB.forEach(([x0, z0, x1, z1, h, k, side], i) => { hall(b, x0, z0, x1, z1, h, wallC[k % 4], bandC[k % 4], i * 11.3 + 1, side); S.push(side > 0 ? [x0 - 14, z1 - 2, x1 + 14, z1 + 72, y - 0.06, DRIVE] : side < 0 ? [x0 - 14, z0 - 74, x1 + 14, z0 + 2, y - 0.06, DRIVE] : [x0 - 12, z0 - 12, x1 + 40, z0 + 2, y - 0.06, DRIVE]);
        if (!side) { S.push([x1 - 2, z0 - 12, x1 + 40, z1 + 8, y - 0.1, DRIVE]); for (let q = z0 + 8, n = 0; q < z1 - 6; q += 9.5, n++) if (hash(i * 9 + n) > 0.4) car(b, x1 + 16, q, CARS[n % 7], n % 2); } });
      R.add(slabs(S, 22, M.road), slabs(L, 22, M.road));
      /* the truck court */
      const X0 = -12, X1 = G.WX1 + 14, court = new T.Mesh(new T.PlaneGeometry(X1 - X0, RY + 9 - H), new T.MeshLambertMaterial({ map: courtTex(G, X0, X1, H, RY + 9, px) })); court.userData.own = true; court.rotation.x = -Math.PI / 2; court.position.set((X0 + X1) / 2, y + 0.02, (H + RY + 9) / 2); court.receiveShadow = true; R.add(court);
      // staff parking along the east wall
      const lot = [[W + 0.6, 4, W + 46, H + 0.5, y - 0.04, DRIVE], [W + 0.8, 4, W + 5, H - 16, y - 0.02, walk]];
      for (let r = 0, z = 14; z < H - 22; r++, z += 9.4) { for (const x of [W + 6, W + 28]) lot.push([x, z, x + 17, z + 0.35, y + 0.02, '#dfe2e4']); if (hash(r * 3.3) > 0.28) car(b, W + 14.5, z + 4.9, CARS[r % 7], r % 3 === 0); if (hash(r * 5.9 + 2) > 0.36) car(b, W + 36.5, z + 4.9, CARS[(r * 3 + 2) % 7], r % 2); }
      R.add(slabs(lot, 22, M.road));
      /* kerbs, bollards, stairs to the staff door */
      b.box(X0, y - 0.3, RY + 9, X1, y + 0.45, RY + 10, curb); b.box(X0 - 1, y - 0.3, H, X0, y + 0.45, RY - 12, curb); b.box(W + 46, y - 0.3, 4, W + 47, y + 0.45, H - 2, curb); b.box(W + 0.6, y - 0.3, 3, W + 47, y + 0.45, 4, curb); if (X1 > W + 47) b.box(W + 46, y - 0.3, H - 1.5, X1, y + 0.45, H - 0.5, curb);
      for (const d of G.DOORS) for (const s of [-6.6, 6.6]) b.cyl(d.x + s, y, y + 4, H + 3.2, 0.38, '#e7b91c');
      const q = G.STAFF_DOOR; b.box(q.x0 - 1.5, y, H, q.x1 + 1.5, -0.1, H + 4.5, '#b2b4b1'); for (let k = 0; k < 6; k++) b.box(q.x1 + 1.5 + k * 1.1, y, H, q.x1 + 2.6 + k * 1.1, -0.1 - (k + 1) * 0.6, H + 4.5, '#b2b4b1'); for (const x of [q.x0 - 1.5, q.x0 + 2, q.x1 + 1.3]) b.box(x, -0.1, H + 4.2, x + 0.2, 3.4, H + 4.4, '#e7b91c'); b.box(q.x0 - 1.5, 3.2, H + 4.2, q.x1 + 1.5, 3.4, H + 4.4, '#e7b91c');
      /* fence around the site, open where the drive passes */
      const fx0 = WX + 40, fx1 = EX - 40, fz0 = NZ + 42, fz1 = RY + 30, rail = '#6d747b', wires = [];
      const run = (ax, az, bx, bz) => { const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 12)); for (let i = 0; i <= n; i++) { const x = ax + (bx - ax) * i / n, z = az + (bz - az) * i / n; b.box(x - 0.13, y - 0.4, z - 0.13, x + 0.13, y + 7, z + 0.13, rail); } b.box(Math.min(ax, bx) - 0.08, y + 6.7, Math.min(az, bz) - 0.08, Math.max(ax, bx) + 0.08, y + 6.9, Math.max(az, bz) + 0.08, rail); wires.push([ax, az, bx, bz]); };
      run(fx0, fz0, fx1, fz0); run(fx0, fz1, fx1, fz1); run(fx0, fz0, fx0, RY - 14); run(fx0, RY + 11, fx0, fz1); run(fx1, fz0, fx1, RY - 14); run(fx1, RY + 11, fx1, fz1);
      const wp = [], wi = []; wires.forEach(([ax, az, bx, bz], k) => { wp.push(ax, y, az, bx, y, bz, bx, y + 6.8, bz, ax, y + 6.8, az); const v = k * 4; wi.push(v, v + 1, v + 2, v, v + 2, v + 3); }); const wg = new T.BufferGeometry(); wg.setAttribute('position', new T.Float32BufferAttribute(wp, 3)); wg.setIndex(wi); const wm = new T.Mesh(wg, new T.MeshBasicMaterial({ color: '#7d858c', transparent: true, opacity: 0.16, side: T.DoubleSide, depthWrite: false })); wm.userData.own = true; R.add(wm);
      /* entrance sign */
      { const x = EX - 30, z = RY + 24; b.box(x - 9, y, z - 0.8, x + 9, y + 1.6, z + 0.8, '#8f8a80'); b.box(x - 8, y + 1.6, z - 0.5, x + 8, y + 7.6, z + 0.5, '#23344d'); const [c, g] = canvas(512, 192); g.fillStyle = '#23344d'; g.fillRect(0, 0, 512, 192); g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = `700 62px ${FD}`; g.fillText('DISTRIBUTION CENTER', 256, 80); g.font = `600 44px ${FD}`; g.fillStyle = '#f0c419'; g.fillText('TRUCKS: SHIPPING & RECEIVING', 256, 146); const m = new T.MeshLambertMaterial({ map: tex(c) }); for (const s of [1, -1]) { const p = new T.Mesh(new T.PlaneGeometry(16, 6), m); p.userData.own = true; p.position.set(x, y + 4.6, z + s * 0.56); if (s < 0) p.rotation.y = Math.PI; R.add(p); } }
      /* lamp posts; their light shows in the dark */
      const lamps = [], heads = new Builder(), post = (x, z, h, dz) => { b.cyl(x, y, y + h, z, 0.3, '#5c636b'); b.box(x - 0.2, y + h - 0.4, Math.min(z, z + dz), x + 0.2, y + h, Math.max(z, z + dz), '#5c636b'); heads.box(x - 0.8, y + h - 0.65, z + dz - 1, x + 0.8, y + h - 0.4, z + dz + 1, '#fff3d6'); lamps.push([x, z + dz * 1.6, 34]); };
      for (let x = 20; x < X1 - 20; x += 92) if (Math.abs(x - G.GATE_X + 170) > 60) post(x, RY + 13, 32, -6);   // none right in front of the opening shot
      for (let z = 40; z < H - 20; z += 90) post(W + 49, z, 24, 0.1); for (let x = WX + 80; x < EX; x += 150) post(x, SZ - 30, 28, 6);
      for (const d of G.DOORS) { heads.box(d.x - 1, 13.6, H + 0.1, d.x + 1, 14, H + 1.2, '#fff3d6'); lamps.push([d.x, H + 11, 15]); }
      { const [c, g] = canvas(128, 128), q = g.createRadialGradient(64, 64, 0, 64, 64, 64); q.addColorStop(0, 'rgba(255,226,170,.8)'); q.addColorStop(0.45, 'rgba(255,214,150,.3)'); q.addColorStop(1, 'rgba(255,210,140,0)'); g.fillStyle = q; g.fillRect(0, 0, 128, 128);
        const LP = [], LU = [], LI = []; lamps.forEach(([x, z, r], k) => { LP.push(x - r, y + 0.16, z - r, x + r, y + 0.16, z - r, x + r, y + 0.16, z + r, x - r, y + 0.16, z + r); LU.push(0, 1, 1, 1, 1, 0, 0, 0); const v = k * 4; LI.push(v, v + 3, v + 2, v, v + 2, v + 1); }); const lg = new T.BufferGeometry(); lg.setAttribute('position', new T.Float32BufferAttribute(LP, 3)); lg.setAttribute('uv', new T.Float32BufferAttribute(LU, 2)); lg.setIndex(LI);
        const pool = new T.Mesh(lg, new T.MeshBasicMaterial({ map: tex(c), transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false, fog: false })); pool.userData.own = true; pool.visible = false; const hd = new T.Mesh(heads.geo(), new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false })); hd.userData.own = true; R.add(pool, hd);
        out.night = n => { const k = smooth(0.3, 0.8, n); pool.visible = k > 0.01; pool.material.opacity = 0.75 * k; hd.material.color.setScalar(0.72 + 0.28 * k); }; }
      /* trees along the streets and behind the building, shrubs along the court; none where they would block the usual views */
      const busy = [[fx0 + 10, -26, G.WX1 + 40, fz1 + 2], [WX + 20, RY - 20, EX, RY + 16], [WX - 34, -F, WX + 32, F], [EX - 34, -F, EX + 34, F], [-F, SZ - 34, F, SZ + 34], [-F, NZ - 34, F, NZ + 34], ...NB.map(([x0, z0, x1, z1, , , s]) => [x0 - 16, z0 - (s < 0 ? 80 : 18), x1 + (s ? 16 : 46), z1 + (s > 0 ? 80 : 14)])], free = (x, z) => !busy.some(r => x > r[0] && x < r[2] && z > r[1] && z < r[3]);
      const set = [[], [], []], put = (x, z, h, k) => { if (free(x, z)) set[k].push([x, z, h]); };
      for (let i = 0; i < 260; i++) { const x = WX - 420 + (EX - WX + 860) * hash(i * 3.1), z = NZ - 380 + (SZ - NZ + 860) * hash(i * 5.7); if (z > fz1 && z < SZ + 40 && x > WX && x < EX) continue; put(x, z, 22 + 18 * hash(i), i % 4 === 0 ? 1 : 0); }
      for (let x = WX + 60; x < EX - 50; x += 34) { put(x + 8 * hash(x), NZ + 38, 24 + 8 * hash(x + 1), 0); put(x + 10 * hash(x + 3), -34 - 30 * hash(x + 5), 26 + 14 * hash(x + 7), hash(x) > 0.6 ? 1 : 0); }
      for (let z = NZ + 60; z < RY - 40; z += 32) { put(fx0 + 4, z + 6 * hash(z), 24 + 10 * hash(z + 1), hash(z + 4) > 0.7 ? 1 : 0); }
      for (let x = WX + 60; x < EX - 60; x += 13) set[2].push([x + 5 * hash(x), RY + 24 + 3 * hash(x + 2), 3.4 + 2.2 * hash(x + 9)]);
      const TG = trees(), m4 = new T.Matrix4(), rot = new T.Matrix4(); set.forEach((list, k) => { if (!list.length) return; const m = new T.InstancedMesh(TG[k], M.vc, list.length); m.userData.keep = true; list.forEach(([x, z, h], i) => { m.setMatrixAt(i, m4.makeScale(h * (0.85 + 0.3 * hash(x)), h, h * (0.85 + 0.3 * hash(z))).multiply(rot.makeRotationY(6.3 * hash(x + z))).setPosition(x, y - 0.3, z)); m.setColorAt(i, col.setScalar(0.82 + 0.34 * hash(x * 1.3 + z))); }); m.castShadow = k < 2; m.frustumCulled = false; R.add(m); out.trees += list.length; });
      /* a wooded skyline, faded by the haze */
      { const n = 220, rp = [], rc = [], ri = []; for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2, r = 1750 + 260 * noise(i / 9, 2), h = 26 + 34 * noise(i / 5 % 44, 7) + 12 * hash(i % n), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r; col.set('#4a5d3a').lerp(c2.set('#5e6f47'), hash(i % n + 3)); rp.push(x, y - 1, z, x, y + h, z); rc.push(col.r * 0.8, col.g * 0.8, col.b * 0.8, col.r, col.g, col.b); if (i < n) { const v = i * 2; ri.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); } } const rg = new T.BufferGeometry(); rg.setAttribute('position', new T.Float32BufferAttribute(rp, 3)); rg.setAttribute('color', new T.Float32BufferAttribute(rc, 3)); rg.setIndex(ri); const ring = new T.Mesh(rg, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })); ring.userData.own = true; ring.frustumCulled = false; R.add(ring); }
      /* the ceiling, seen only from inside: deck, joists and rows of lights over the aisles */
      const k = new Builder(), lt = new Builder(); k.box(-0.8, clear + 0.6, -0.8, W + 0.8, clear + 1, H, '#a3a9af');
      for (let x = 10; x < W; x += 25) { k.box(x - 0.25, clear - 2.2, 0, x + 0.25, clear - 1.9, H, '#8d949b'); k.box(x - 0.2, clear + 0.2, 0, x + 0.2, clear + 0.6, H, '#8d949b'); } for (let z = 8; z < H; z += 25) k.box(0, clear - 1.4, z - 0.3, W, clear + 0.4, z + 0.3, '#7f868d');
      const cols = G.auto ? [] : G.aisles.map(a => a.cx); if (!cols.length) for (let x = 14; x < W; x += 26) cols.push(x); for (const x of cols) for (let z = 12; z < H - 6; z += 22) lt.box(x - 0.9, clear - 2.9, z - 2.4, x + 0.9, clear - 2.5, z + 2.4, '#ffffff');
      const lid = new T.Group(), km = new T.Mesh(k.geo(), new T.MeshBasicMaterial({ vertexColors: true })), lm = new T.Mesh(lt.geo(), new T.MeshBasicMaterial({ color: '#fdfcf4', toneMapped: false })); lm.userData.own = km.userData.own = true; lid.add(km, lm); lid.visible = false; R.add(lid); out.ceiling = lid;
      /* the closed building, for the opening shot: roof and outer walls that fade away together */
      const e = new Builder(), wl = '#d5d9dd', bd = '#3b74c4', jt = '#b9bec3', o = 0.95, up = clear + 1.6;
      e.box(-o, clear, -o, W + o, clear + 1, H + 0.1, '#c9ccc9'); for (const [x0, z0, x1, z1] of [[-o, -o, W + o, -o + 0.8], [-o, H - 0.7, W + o, H + 0.12], [-o, -o, -o + 0.8, H + 0.1], [W + o - 0.8, -o, W + o, H + 0.1]]) e.box(x0, clear, z0, x1, up, z1, '#8f959c');
      e.box(-o, 15, H - 0.8, W + o, clear, H + 0.1, wl); e.box(W, 0, 0, W + o, clear, H, wl); e.box(-o, 0, 0, 0, clear, H, wl); e.box(-o - 0.06, clear - 5, -o, W + o + 0.06, clear - 3, H + 0.16, bd);
      for (let x = 25; x < W - 6; x += 25) e.box(x, 15, H + 0.1, x + 0.3, clear - 5, H + 0.15, jt); for (let z = 25; z < H - 6; z += 25) { e.box(W + o, 0, z, W + o + 0.05, clear - 5, z + 0.3, jt); e.box(-o - 0.05, 0, z, -o, clear - 5, z + 0.3, jt); }
      for (let i = 0, n = Math.round(W * H / 9000); i < n; i++) { const x = 16 + (W - 50) * hash(i * 2.7 + 4), z = 16 + (H - 40) * hash(i * 4.1 + 2); e.box(x, clear + 1, z, x + 11, clear + 5, z + 7, '#b8bcbf'); e.box(x + 1, clear + 5, z + 1, x + 5, clear + 5.5, z + 6, '#7b8085'); } for (let x = 18; x < W - 14; x += 42) for (let z = 20; z < H - 14; z += 36) e.box(x, clear + 1, z, x + 8, clear + 1.6, z + 4, '#e9f0f4');
      const em = new T.Mesh(e.geo(), new T.MeshLambertMaterial({ vertexColors: true, transparent: true })), sw = Math.min(W * 0.5, 170), [sc, sg] = canvas(1024, 96); sg.font = `700 92px ${FD}`; sg.fillStyle = '#2b5fa8'; sg.textAlign = 'center'; sg.textBaseline = 'middle'; sg.fillText('DISTRIBUTION CENTER', 512, 52, 1000);
      const letters = new T.Mesh(new T.PlaneGeometry(sw, sw * 96 / 1024), new T.MeshLambertMaterial({ map: tex(sc, { aniso: 16 }), transparent: true, depthWrite: false })); letters.position.set(W / 2, Math.min(clear - 5 - sw * 0.047 - 0.6, 15 + (clear - 20) / 2 + 1), H + 0.24); letters.renderOrder = 1; em.userData.own = letters.userData.own = true;
      const shut = new T.Group(); shut.add(em, letters); shut.visible = false; R.add(shut); out.closed = v => { shut.visible = v > 0.01; em.material.opacity = letters.material.opacity = v; em.material.depthWrite = v > 0.6; };
      const all = new T.Mesh(b.geo(), M.vc); all.receiveShadow = true; R.add(all);
      return out;
    }
    return { sky, dome, loads, build, LOOK, lookOf };
  }
  return { create };
})();
if (typeof module !== 'undefined') module.exports = WHS_SCENERY;
