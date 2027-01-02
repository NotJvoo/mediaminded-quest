// The Expedition's world atlas: lands rising as miniatures out of an old parchment map, path traced with three.js.
import * as THREE from 'three/webgpu';
import { WebGPUPathTracer, TRANSMISSIVE_BACKGROUND_ENVIRONMENT } from 'three-gpu-pathtracer/webgpu';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
const Q = new URLSearchParams(location.search), q = (k, d) => Q.has(k) ? +Q.get(k) : d, jobs = (Q.get('job') || 'world').split(',');
const log = m => fetch('/log', { method: 'POST', body: m });
addEventListener('error', e => log('ERR ' + e.message)); addEventListener('unhandledrejection', e => log('REJ ' + (e.reason?.stack || e.reason)));
const V = (x, y, z) => new THREE.Vector3(x, y, z), C = h => new THREE.Color(h), P = o => new THREE.MeshPhysicalMaterial(o);
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
let seed = 7; const rnd = (a = 1, b) => { seed = (seed * 16807) % 2147483647; const r = seed / 2147483647; return b === undefined ? r * a : a + r * (b - a); };
const hash = (i, j) => { let h = (i * 374761393 + j * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return mix(mix(hash(i, j), hash(i + 1, j), a), mix(hash(i, j + 1), hash(i + 1, j + 1), a), b); };
const fbm = (x, y, o = 4) => { let s = 0, k = .5, t = 0; for (let i = 0; i < o; i++) { s += vn(x, y) * k; t += k; k *= .5; x = x * 2.03 + 17.1; y = y * 2.03 + 5.7; } return s / t; };

// ---------- the lands: [center x, z, radius x, z] ----------
const LAND = { a: [-8.6, 5.3, 6.5, 5.4], b: [6.2, 2.6, 6.9, 5.9], c: [-7.2, -8.2, 6.6, 4.4], d: [7.6, -9.6, 6.6, 3.9] };
const COMP = [12.9, 9.0], PEAKS = [[-7.4, -8.8, 6.6, 2.7], [-9.5, -8.2, 4.7, 2.1], [-5.3, -8.3, 5.0, 2.2], [-11.2, -9.0, 3.4, 1.7], [-3.5, -9.0, 3.5, 1.7], [-7.0, -6.9, 3.2, 1.5]];
const fld = (k, x, z) => { const [cx, cz, rx, rz] = LAND[k]; return 1 - Math.hypot((x - cx) / rx, (z - cz) / rz) + (fbm(x * .42 + cx, z * .42 + cz, 2) - .5) * .7 + (vn(x * 1.3, z * 1.3) - .5) * .07; };
const VOL = [-8.5, 1.5], DOME = [6.3, -1.0], WA = .13, WB = .2;
function terrain(x, z) {   // height, which land, and how far inside it
  const n2 = fbm(x * 1.7 + 9, z * 1.7), a = fld('a', x, z), b = fld('b', x, z), c = fld('c', x, z), d = fld('d', x, z), m = Math.max(a, b, c, d);
  if (m < -.06) return [-.5, '', m];
  if (m === a) {
    const dv = Math.hypot(x - VOL[0], (z - VOL[1]) * 1.05), pool = ss(.5, .56, fbm(x * .5 + 31, z * .5 + 7, 3)) * ss(.14, .26, a) * ss(2.6, 3.4, dv);
    const h = mix(ss(-.02, .16, a) * .5 - .06 + (n2 - .5) * .35 * ss(.05, .2, a), -.2, pool), an = Math.atan2(z - VOL[1], x - VOL[0]), t = Math.max(0, 1 - dv / (3.1 + Math.sin(an * 5) * .25));
    let v = 4.3 * Math.pow(t, 1.55) * (1 + (fbm(Math.cos(an) * 2.2 + 40, Math.sin(an) * 2.2 + dv * .9) - .5) * .7); if (dv < .85) v = Math.min(v, 1.9 + dv * .5);
    return [h + v, dv < 2.9 ? 'v' : 'a', a];
  }
  if (m === b) {
    const dd = Math.hypot(x - DOME[0], z - DOME[1]), basin = ss(.15, .3, b), isle = ss(.56, .64, fbm(x * .62 + 3, z * .62 + 60, 3));
    let h = mix(ss(-.02, .13, b) * .55 - .05 + (n2 - .5) * .25, -.55 + isle * 1.0 + (n2 - .5) * .2, basin); if (dd < 2.5) h = Math.max(h, .42 * ss(2.5, 2.1, dd));
    return [h, 'b', b];
  }
  if (m === c) {
    let h = 0; for (const [px, pz, ph, pr] of PEAKS) { const dx = x - px, dz = z - pz, l = Math.hypot(dx, dz) / pr, t = Math.max(0, 1 - l), an = Math.atan2(dz, dx), rib = Math.abs(Math.sin(an * 3.5 + px + fbm(x * 1.1, z * 1.1) * 3)); h = Math.max(h, ph * Math.pow(t, 1.25) * (1 - .3 * rib * Math.min(1, l * 2.2)) + (n2 - .5) * .7 * t); }
    return [ss(-.02, .2, c) * .5 + h, 'c', c];
  }
  const r = 1 - Math.abs(2 * fbm(x * .55 + 12, z * .55 + 3, 5) - 1);
  return [ss(-.02, .16, d) * .6 + ss(.12, .6, d) * 2.4 * Math.pow(r, 2.4), 'd', d];
}
let lay = terrain; const yAt = (x, z) => lay(x, z)[0];   // climb.js lays its own ground

// ---------- a bag of parts, merged per material ----------
let bag = new Map(); const M4 = () => new THREE.Matrix4();
const keep = (m, g) => { if (!bag.has(m)) bag.set(m, []); bag.get(m).push(g); };
function put(g, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
  g = g.index ? g.toNonIndexed() : g.clone();
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', ...(m.vertexColors ? ['color'] : [])].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (!g.attributes.normal) g.computeVertexNormals();
  const S = Array.isArray(s) ? V(...s) : V(s, s, s); g.applyMatrix4(M4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), S)); keep(m, g);
}
function local(x, y, z, ry, s, fn) {
  const old = bag; bag = new Map(); fn(); const mine = bag; bag = old;
  const mt = M4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(Array.isArray(ry) ? new THREE.Euler(...ry) : new THREE.Euler(0, ry, 0)), V(s, s, s));
  for (const [m, gs] of mine) for (const g of gs) { g.applyMatrix4(mt); keep(m, g); }
}
const build = () => { const s = new THREE.Scene(); for (const [m, gs] of bag) s.add(new THREE.Mesh(mergeGeometries(gs), m)); bag = new Map(); return s; };
const cyl = (a, b, h, n = 14) => new THREE.CylinderGeometry(a, b, h, n).translate(0, h / 2, 0), box = (w, h, d) => new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), ball = (r, n = 2) => new THREE.IcosahedronGeometry(r, n);
function taper(pts, r0, r1, n = 40, k = 10, pw = 1) {
  const c = new THREE.CatmullRomCurve3(pts), g = new THREE.TubeGeometry(c, n, 1, k, false), p = g.attributes.position, nn = g.attributes.normal;
  for (let i = 0; i <= n; i++) { const o = c.getPointAt(i / n), r = mix(r0, r1, Math.pow(i / n, pw)); for (let j = 0; j <= k; j++) { const id = i * (k + 1) + j; p.setXYZ(id, o.x + nn.getX(id) * r, o.y + nn.getY(id) * r, o.z + nn.getZ(id) * r); } }
  return g;
}
function lump(r, n = 3, amt = .3, f = 1.6) {
  const g = ball(r, n), p = g.attributes.position, o = rnd(100);
  for (let i = 0; i < p.count; i++) { const v = V(p.getX(i), p.getY(i), p.getZ(i)), l = v.clone().normalize(), k = 1 + (fbm(l.x * f + o, l.y * f + l.z * f * 1.3 + o) - .5) * 2 * amt; p.setXYZ(i, v.x * k, v.y * k, v.z * k); }
  g.computeVertexNormals(); return g;
}
const smooth = g => { const p = g.attributes.position, n = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const v = V(p.getX(i), p.getY(i), p.getZ(i)).normalize(); n.set([v.x, v.y, v.z], i * 3); } g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); return g; };
const glow = (c, k) => P({ color: C('#000'), emissive: C(c), emissiveIntensity: k }), mat = (c, r = .85, o = {}) => P({ color: C(c), roughness: r, ...o }), metal = (c, r, m = 1) => P({ color: C(c), metalness: m, roughness: r });
const M = {
  land: P({ vertexColors: true, roughness: .92 }), bog: mat('#2f4a1c', .07, { clearcoat: 1, clearcoatRoughness: .03 }), sea: mat('#0b7f83', .06, { clearcoat: 1, clearcoatRoughness: .02 }),
  bark: mat('#4d3524'), bark2: mat('#33251c'), leaf: mat('#5d7a24', .9), leaf2: mat('#7d8f2c', .9), leaf3: mat('#3f5f2a', .9), stem: mat('#e6d7b4', .7), cap: mat('#b3271a', .35, { clearcoat: .6 }), cap2: mat('#7a3fb0', .35, { clearcoat: .6 }), cap3: mat('#d98a1e', .4, { clearcoat: .5 }), dot: mat('#fff4dc', .6), reed: mat('#8c9a3a', .9),
  paper: mat('#f3e7c8', .8), paper2: mat('#dccba0', .8), plank: mat('#8a6238', .8), lava: glow('#ff4a08', 7), lava2: glow('#ff8a1c', 7), pool: glow('#ff6a10', 4), horn: mat('#1d1512', .35, { clearcoat: .5 }), hut: mat('#6d4a2a'), thatch: mat('#b98f45', .95), lamp: glow('#ffc060', 16),
  marble: mat('#e8e2d2', .45), marble2: mat('#bfc7bd', .6), moss: mat('#5f8a55', .95), gold: metal('#e0a33c', .24), steel: metal('#7d8e98', .38, .75), steelD: metal('#3d4a52', .45, .6), wood: mat('#6b3f22', .6), dome: mat('#2b8f86', .28, { clearcoat: .8, metalness: .35 }), green: glow('#3dffb0', 9),
  tent: mat('#4a2a78', .22, { clearcoat: 1, clearcoatRoughness: .15 }), suck: mat('#e58fc0', .35, { clearcoat: .6 }), books: ['#9c2b22', '#1f4f8f', '#2f7a3f', '#c08a24', '#6a2f7f', '#22666e'].map(c => mat(c, .5, { clearcoat: .3 })),
  pine: mat('#2c5a3c', .9), dark: mat('#2d2740', .55), dark2: mat('#1b1728', .5), violet: glow('#b45cff', 14), cloud: mat('#ffffff', 1), serp: mat('#2f7f6a', .3, { clearcoat: .8 }), fin: mat('#d2693a', .4),
  brass: metal('#d79a38', .22), brassD: metal('#8a5a1c', .35), red: mat('#a3140f', .25, { clearcoat: 1 }), enamel: mat('#14343f', .25, { clearcoat: 1 }),
};

// ---------- table and parchment ----------
const PW = 36, PD = 31, PZ = -1.2;
function parchment() {
  const W = q('tex', 3000), H = Math.round(W * PD / PW), c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), im = x.createImageData(W, H), d = im.data, A = [226, 196, 142], B = [186, 143, 84], I = [84, 52, 26], T = [126, 160, 146];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const wx = (i / W - .5) * PW, wz = (j / H - .5) * PD + PZ, s = fbm(wx * .35 + 50, wz * .35, 4), f2 = vn(i * .35, j * .35), e = Math.min(i / W, 1 - i / W, (j / H) * PD / PW, (1 - j / H) * PD / PW) * PW, o = (j * W + i) * 4, t = ss(.38, .72, s) * .75 + (f2 - .5) * .12;
    let r = mix(A[0], B[0], t), g = mix(A[1], B[1], t), b = mix(A[2], B[2], t); const m = Math.max(fld('a', wx, wz), fld('b', wx, wz), fld('c', wx, wz), fld('d', wx, wz));
    if (m < .1) {   // a sea wash near the coast, and inked ripples around it
      const w = ss(-.55, 0, m) * .62; r = mix(r, T[0], w); g = mix(g, T[1], w); b = mix(b, T[2], w); const k = -m / .085, fr = Math.abs(k - Math.round(k));
      if (m < .02 && k < 4.4) { const ink = ss(.11, .03, fr) * (1 - k / 5.2) * .75; r = mix(r, I[0], ink); g = mix(g, I[1], ink); b = mix(b, I[2], ink); }
    }
    const burn = ss(.9, 0, e + (s - .5) * 1.6); d[o] = mix(r, 60, burn * .85); d[o + 1] = mix(g, 33, burn * .88); d[o + 2] = mix(b, 16, burn * .9); d[o + 3] = 255;
  }
  x.putImageData(im, 0, 0); const k = W / PW, X = v => (v + PW / 2) * k, Z = v => (v - PZ + PD / 2) * k; x.strokeStyle = '#5a3818'; x.lineCap = 'round';
  x.globalAlpha = .2; x.lineWidth = k * .03; for (let i = 0; i < 32; i++) { const a = i / 32 * Math.PI * 2; x.beginPath(); x.moveTo(X(COMP[0]), Z(COMP[1])); x.lineTo(X(COMP[0] + Math.cos(a) * 60), Z(COMP[1] + Math.sin(a) * 60)); x.stroke(); }
  x.globalAlpha = .55; x.lineWidth = k * .05; x.strokeRect(X(-PW / 2 + 1), Z(PZ - PD / 2 + 1), k * (PW - 2), k * (PD - 2)); x.lineWidth = k * .025; x.strokeRect(X(-PW / 2 + 1.25), Z(PZ - PD / 2 + 1.25), k * (PW - 2.5), k * (PD - 2.5));
  x.globalAlpha = .5; x.lineWidth = k * .04;
  for (let i = 0, n = 0; i < 900 && n < 70; i++) { const wx = rnd(-16, 16), wz = rnd(-15, 13); if (Math.max(...['a', 'b', 'c', 'd'].map(l => fld(l, wx, wz))) > -.42) continue; n++; x.beginPath(); for (const o of [-.3, 0, .3]) { x.moveTo(X(wx + o - .15), Z(wz)); x.quadraticCurveTo(X(wx + o), Z(wz - .2), X(wx + o + .15), Z(wz)); } x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const g = new THREE.PlaneGeometry(PW, PD, 160, 140).rotateX(-Math.PI / 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const px = p.getX(i), pz = p.getZ(i), ex = PW / 2 - Math.abs(px), ez = PD / 2 - Math.abs(pz), ed = Math.min(ex, ez), j = ss(.5, 0, ed); if (ex < .5) p.setX(i, px - Math.sign(px) * j * fbm(pz * 1.6, 3) * .55); if (ez < .5) p.setZ(i, pz - Math.sign(pz) * j * fbm(px * 1.6, 8) * .55); p.setY(i, ss(1.6, 0, ed) * .35 * fbm(px * .4, pz * .4)); }
  g.computeVertexNormals(); put(g, P({ map: t, roughness: .88 }), 0, 0, PZ);
  const w = document.createElement('canvas'); w.width = 2048; w.height = 1024; const y = w.getContext('2d'); y.fillStyle = '#3a2112'; y.fillRect(0, 0, 2048, 1024);
  for (let i = 0; i < 2600; i++) { y.globalAlpha = .05 + rnd(.2); y.strokeStyle = rnd() < .6 ? '#1a0d06' : '#6a4024'; y.lineWidth = .5 + rnd(2.4); const yy = rnd(1024), ph = rnd(6); y.beginPath(); for (let u = 0; u <= 2048; u += 32) y.lineTo(u, yy + Math.sin(u / 190 + ph) * 5); y.stroke(); }
  y.globalAlpha = .8; y.fillStyle = '#0d0603'; for (let i = 0; i < 5; i++) y.fillRect(0, i * 205, 2048, 5);
  const wt = new THREE.CanvasTexture(w); wt.colorSpace = THREE.SRGBColorSpace; put(new THREE.PlaneGeometry(70, 50).rotateX(-Math.PI / 2), P({ map: wt, roughness: .4, clearcoat: .5, clearcoatRoughness: .25 }), 0, -.12, 0);
}
const SNOWY = jobs.some(j => j === 'world3' || j === 'act3');   // Act III's own snow lies only where its clouds are gone
function ground() {
  const x0 = -17, x1 = 16, z0 = -15, z1 = 13, nx = q('grid', 620), nz = Math.round(nx * (z1 - z0) / (x1 - x0)), N = (nx + 1) * (nz + 1), hs = new Float32Array(N), kind = new Array(N), col = new Float32Array(N * 3), pos = new Float32Array(N * 3), idx = [], c = new THREE.Color();
  const K = Object.fromEntries(Object.entries({ mud: '#5b4a2a', grass: '#66802c', grass2: '#8a9a3a', deep: '#33401c', rock: '#2a2320', ash: '#4d403a', sand: '#e3c98f', wet: '#a98a58', turf: '#7fa04a', floor: '#1d6f70', snow: '#f7fbff', stone: '#5d6478', pine: '#5f7a50', drift: '#dce8f6', dusk: '#4a4260', dusk2: '#2b2540' }).map(([k, v]) => [k, C(v)]));
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = mix(x0, x1, i / nx), z = mix(z0, z1, j / nz), [h, t] = terrain(x, z), o = j * (nx + 1) + i, n = fbm(x * 2.3 + 5, z * 2.3), n3 = vn(x * 9, z * 9); hs[o] = h; kind[o] = t; pos.set([x, h, z], o * 3);
    if (t === 'a') c.copy(K.mud).lerp(K.grass, ss(.16, .34, h)).lerp(K.grass2, ss(.5, .68, n) * .8).lerp(K.deep, ss(.15, .0, h));
    else if (t === 'v') c.copy(K.grass).lerp(K.ash, ss(.35, .9, h)).lerp(K.rock, ss(.8, 1.8, h));
    else if (t === 'b') c.copy(K.floor).lerp(K.wet, ss(-.1, .2, h)).lerp(K.sand, ss(.2, .32, h)).lerp(K.turf, ss(.42, .52, h + (n - .5) * .3));
    else if (t === 'c') c.copy(K.pine).lerp(K.drift, SNOWY ? ss(.2, .42, h + (n - .5) * .55) : 0).lerp(K.stone, ss(.8, 1.6, h)).lerp(K.snow, ss(2.5, 3.3, h + (n - .5) * 2.4));
    else c.copy(K.dusk).lerp(K.dusk2, ss(.6, 1.6, h));
    c.multiplyScalar(.82 + n3 * .3); col.set([c.r, c.g, c.b], o * 3);
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, d = a + nx + 1, e = d + 1; if (Math.max(hs[a], hs[b], hs[d], hs[e]) < -.02 && kind[a] !== 'a' && kind[a] !== 'b') continue; idx.push(a, d, b, b, d, e); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); put(g, M.land);
  const water = (k, y, m, lim) => {
    const [cx, cz, rx, rz] = LAND[k], n = 200, v = [], id = [];
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const x = cx + (i / n - .5) * rx * 2.6, z = cz + (j / n - .5) * rz * 2.6; v.push(x, y + (fbm(x * 2.2, z * 3.1) - .5) * .05, z); }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; if (fld(k, v[a * 3], v[a * 3 + 2]) > lim) id.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2); }
    const w = new THREE.BufferGeometry(); w.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); w.setIndex(id); w.computeVertexNormals(); put(w, m);
  };
  water('a', WA, M.bog, .12); water('b', WB, M.sea, .12);
}
const taken = [];   // spots that already hold something: [x, z, size]
function scatter(k, n, gap, ok, fn) {
  const [cx, cz, rx, rz] = LAND[k];
  for (let i = 0, c = 0; i < n * 60 && c < n; i++) { const x = cx + rnd(-1.1, 1.1) * rx, z = cz + rnd(-1.1, 1.1) * rz, [h, , f] = terrain(x, z); if (!ok(h, f, x, z) || taken.some(p => Math.hypot(p[0] - x, p[1] - z) < (gap + p[2]) / 2)) continue; taken.push([x, z, gap]); fn(x, z, h); c++; }
}

// ---------- Act I: The Backlog Bog ----------
function branch(p, dir, len, r, dep, m, leaf) {
  const mid = p.clone().addScaledVector(dir, len * .5).add(V(rnd(-.16, .16) * len, 0, rnd(-.16, .16) * len)), e = p.clone().addScaledVector(dir, len); put(taper([p, mid, e], r, r * .62, 6, 7), m);
  if (!dep) { if (leaf) put(smooth(lump(len * rnd(.8, 1.15), 2, .35, 2)), leaf, e.x, e.y, e.z, 0, 0, 0, [1.15, .75, 1.15]); return; }
  const n = dep > 1 ? 3 : 2; for (let i = 0; i < n; i++) { const a = i / n * 6.28 + rnd(1.6), d = dir.clone().multiplyScalar(.8).add(V(Math.cos(a) * .75, rnd(.1, .5), Math.sin(a) * .75)).normalize(); branch(e, d, len * rnd(.6, .8), r * .6, dep - 1, m, leaf); }
}
const tree = (x, z, s, leaf) => local(x, yAt(x, z) - .05, z, rnd(6), s, () => {
  const b = leaf ? M.bark : M.bark2; for (let i = 0; i < 4; i++) { const a = i * 1.57 + rnd(.6); put(taper([V(0, .22, 0), V(Math.cos(a) * .16, .07, Math.sin(a) * .16), V(Math.cos(a) * .38, -.03, Math.sin(a) * .38)], .07, .02, 6, 6), b); }
  branch(V(0, 0, 0), V(rnd(-.2, .2), 1, rnd(-.2, .2)).normalize(), .62, .12, 2, b, leaf);
});
const shroom = (x, z, s, m) => local(x, yAt(x, z) - .03, z, [rnd(-.15, .15), rnd(6), rnd(-.15, .15)], s, () => {
  const h = rnd(.55, .9), pr = []; put(taper([V(0, 0, 0), V(.04, h * .5, .02), V(0, h, 0)], .13, .085, 8, 12), M.stem);
  pr.push(new THREE.Vector2(.08, .03), new THREE.Vector2(.4, -.05)); for (let i = 14; i >= 0; i--) { const a = i / 14 * Math.PI / 2; pr.push(new THREE.Vector2(Math.sin(a) * .46, Math.cos(a) * .34)); } put(new THREE.LatheGeometry(pr, 26), m, 0, h - .02, 0);
  for (let i = 0; i < 9; i++) { const a = i * 2.4, b = .25 + (i % 3) * .38; put(ball(.035 + (i % 3) * .012, 1), M.dot, Math.sin(b) * Math.cos(a) * .46, h - .02 + Math.cos(b) * .34, Math.sin(b) * Math.sin(a) * .46); }
});
const papers = (x, z, s, n) => local(x, yAt(x, z) - .02, z, rnd(6), s, () => { for (let i = 0; i < n; i++) put(box(.5, .05, .66), i % 4 === 3 ? M.paper2 : M.paper, rnd(-.04, .04) * (1 + i * .06), i * .052, rnd(-.04, .04), 0, rnd(-.22, .22), 0); });
function bog() {
  const dv = (x, z) => Math.hypot(x - VOL[0], z - VOL[1]), dry = (h, f, x, z) => h > .2 && h < .8 && f > .05 && dv(x, z) > 2.9, caps = [M.cap, M.cap2, M.cap3], any = a => a[Math.floor(rnd(a.length))];
  // a clerk's hut on stilts, and a crooked boardwalk
  taken.push([-11.2, 6.9, 2]);
  local(-11.2, yAt(-11.2, 6.9), 6.9, .5, 1.15, () => {
    for (const [a, b] of [[-.5, -.4], [.5, -.4], [-.5, .4], [.5, .4]]) put(cyl(.05, .06, .7), M.bark2, a, 0, b);
    put(box(1.3, .08, 1.1), M.plank, 0, .45, 0); put(box(.95, .6, .78), M.hut, 0, .52, 0); put(new THREE.ConeGeometry(.95, .75, 4).rotateY(Math.PI / 4), M.thatch, 0, 1.45, 0); put(box(.22, .32, .04), M.lamp, .12, .54, .39); put(ball(.07, 2), M.lamp, .58, 1.02, .5); put(box(.5, .05, .12), M.plank, 0, .25, .66); put(box(.5, .05, .12), M.plank, 0, .1, .8);
  });
  for (let i = 0; i < 46; i++) { const t = i / 45, x = mix(-10.2, -6.0, t), z = 7.7 + Math.sin(t * 5) * .9 - t * 2.2, y = Math.max(.24, yAt(x, z) + .05); taken.push([x, z, .7]); put(box(.1, .05, .62), M.plank, x, y, z, 0, Math.cos(t * 5) * -.55 + rnd(-.1, .1), rnd(-.05, .05)); if (i % 6 === 0) for (const s of [-.3, .3]) put(cyl(.03, .035, .55, 7), M.bark2, x, y - .2, z + s); }
  // Vorrak's horned volcano
  for (let i = 0; i < 4; i++) { const a = [1.25, 2.15, .35, 3.0][i], pts = []; for (let k = 0; k <= 16; k++) { const r = .5 + k / 16 * [2.3, 2.1, 1.5, 1.6][i], an = a + Math.sin(k * .7 + i) * .12, x = VOL[0] + Math.cos(an) * r, z = VOL[1] + Math.sin(an) * r; pts.push(V(x, yAt(x, z) + .02, z)); } put(taper(pts, .13, .05, 50, 8), i % 2 ? M.lava : M.lava2); }
  put(new THREE.CylinderGeometry(.66, .66, .08, 30), M.pool, VOL[0], 2.66, VOL[1]); for (const s of [-1, 1]) put(taper([V(s * .75, 2.5, 0), V(s * 1.75, 3.2, .1), V(s * 1.95, 4.3, .2), V(s * 1.25, 5.2, .35)], .34, .02, 40, 14), M.horn, VOL[0], 0, VOL[1]);
  for (let i = 0; i < 16; i++) { const a = rnd(6.28), r = rnd(1.2, 2.8), x = VOL[0] + Math.cos(a) * r, z = VOL[1] + Math.sin(a) * r; put(lump(rnd(.1, .26), 1, .5), M.horn, x, yAt(x, z) + .03, z); }
  scatter('a', 13, .95, dry, (x, z) => tree(x, z, rnd(.85, 1.25), any([M.leaf, M.leaf2, M.leaf3]))); scatter('a', 9, .9, (h, f, x, z) => h > .0 && h < .9 && f > .1 && dv(x, z) > 2.3, (x, z) => tree(x, z, rnd(.8, 1.3)));
  scatter('a', 9, .75, dry, (x, z) => shroom(x, z, rnd(1.1, 1.8), any(caps))); scatter('a', 34, .35, dry, (x, z) => shroom(x, z, rnd(.35, .7), any(caps))); scatter('a', 12, .6, dry, (x, z) => papers(x, z, rnd(.7, 1.1), 3 + Math.floor(rnd(14))));
  scatter('a', 90, .18, (h, f, x, z) => h > .0 && h < .26 && f > .05 && dv(x, z) > 2.8, (x, z, h) => { for (let i = 0; i < 6; i++) put(new THREE.ConeGeometry(.016, rnd(.3, .6), 4).translate(0, .2, 0), M.reed, x + rnd(-.09, .09), h, z + rnd(-.09, .09), rnd(-.25, .25), 0, rnd(-.25, .25)); });
}

// ---------- Act II: The Sunken Archive ----------
function column(h, broke) {
  put(box(.5, .12, .5), M.marble); const g = cyl(.16, .18, h, 48), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 - .09 * Math.abs(Math.sin(a * 8)), top = broke && p.getY(i) > h * .9; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); if (top) p.setY(i, p.getY(i) - Math.abs(Math.cos(a * 1.5)) * .22); }
  g.computeVertexNormals(); put(g, M.marble, 0, .12, 0);
  if (!broke) { put(cyl(.26, .17, .12, 20), M.marble, 0, h + .12, 0); put(box(.52, .09, .52), M.marble, 0, h + .24, 0); } else put(new THREE.TorusGeometry(.19, .05, 6, 18).rotateX(1.57), M.moss, 0, .3, 0);
}
function book(w, h, d, m) { put(box(w, h * .12, d), m); put(box(w, h * .12, d), m, 0, h * .88, 0); put(box(w * .07, h, d), m, -w * .465, 0, 0); put(box(w * .9, h * .76, d * .93), M.paper, 0, h * .12, 0); for (const s of [-.3, .3]) put(box(w * .085, h * 1.02, d * .05), M.gold, -w * .466, -h * .01, d * s); }
function openBook() {
  for (const s of [-1, 1]) {
    const g = new THREE.PlaneGeometry(1, 1.35, 16, 1).rotateX(-Math.PI / 2), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const t = p.getX(i) + .5; p.setX(i, s * t); p.setY(i, Math.sin(t * Math.PI) * .16 + .08); }
    if (s < 0) { const id = g.index.array; for (let i = 0; i < id.length; i += 3) [id[i], id[i + 1]] = [id[i + 1], id[i]]; } g.computeVertexNormals(); put(g, M.paper);
    for (let i = 0; i < 9; i++) put(box(.5, .012, .035), M.steelD, s * .5, .228, -.5 + i * .125); put(box(1.06, .07, 1.45), M.books[0], s * .53, 0, 0);
  }
}
function cabinet(n) {
  put(box(.62, n * .42 + .08, .6), M.steel);
  for (let i = 0; i < n; i++) { const o = (i === n - 2) ? .34 : 0; put(box(.54, .36, .06 + o), M.steelD, 0, .05 + i * .42, .3 + o / 2); put(box(.2, .04, .05), M.gold, 0, .24 + i * .42, .36 + o); if (o) for (let k = 0; k < 4; k++) put(box(.42, .34, .02), M.paper, 0, .12 + i * .42, .36 + k * .07); }
}
function shelf() {
  put(box(1.5, 2.3, .1), M.wood, 0, 0, -.2); for (const s of [-.75, .75]) put(box(.09, 2.36, .5), M.wood, s, 0, 0);
  for (let r = 0; r < 5; r++) { put(box(1.5, .07, .48), M.wood, 0, r * .56, 0); if (r < 4) for (let x = -.66; x < .6;) { const w = rnd(.07, .15); put(box(w * .92, rnd(.3, .45), .34), M.books[Math.floor(rnd(6))], x + w / 2, r * .56 + .07, .02, 0, 0, rnd(-.06, .06)); x += w + (rnd() < .12 ? .12 : 0); } }
}
function tentacle(x, z, h, lean, s = 1) {
  // it climbs, sways, then curls over like a fern
  const sg = Math.sign(lean), N = 44, L = h * 1.75, pts = [V(x, -.4, z)]; let px = x, py = -.4;
  for (let i = 1; i <= N; i++) { const t = i / N, a = 1.57 - sg * (.34 * Math.sin(t * 5.2) * Math.abs(lean) + 5.4 * Math.pow(t, 3.6)), st = L / N * (t > .6 ? 1 - (t - .6) * 1.5 : 1); px += Math.cos(a) * st; py += Math.sin(a) * st; if (i % 2 === 0) pts.push(V(px, py, z + Math.sin(t * 3 + x) * .3 + t * .25)); }
  const r0 = .4 * s, c = new THREE.CatmullRomCurve3(pts); put(taper(pts, r0, .035, 130, 16, .8), M.tent);
  for (let i = 4; i < 30; i++) { const t = i / 31, o = c.getPointAt(t), r = mix(r0, .035, Math.pow(t, .8)); for (const u of [-.4, .4]) put(new THREE.TorusGeometry(r * .24, r * .1, 8, 14), M.suck, o.x + Math.sin(u) * r * .96, o.y, o.z + Math.cos(u) * r * .96, 0, u, 0); }
}
// the drowned library
function library() {
    for (let i = 0; i < 3; i++) put(cyl(2.15 - i * .16, 2.2 - i * .16, .13, 64), i % 2 ? M.marble2 : M.marble, 0, i * .13, 0); put(cyl(1.25, 1.3, 1.5, 48), M.marble2, 0, .39, 0);
    for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283; if (i !== 12) local(Math.cos(a) * 1.6, .39, Math.sin(a) * 1.6, -a, 1, () => column(1.15, i === 1 || i === 8)); }
    put(cyl(1.85, 1.85, .16, 64), M.marble, 0, 1.86, 0); put(cyl(1.5, 1.6, .22, 64), M.marble2, 0, 2.02, 0); put(new THREE.SphereGeometry(1.42, 56, 26, 0, 6.2832, 0, 1.5708), M.dome, 0, 2.22, 0);
    for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283, p = []; for (let k = 0; k <= 10; k++) { const b = k / 10 * 1.45; p.push(V(Math.cos(a) * Math.cos(b) * 1.44, 2.22 + Math.sin(b) * 1.44, Math.sin(a) * Math.cos(b) * 1.44)); } put(taper(p, .035, .025, 14, 7), M.gold); }
    put(cyl(.26, .3, .34, 20), M.marble, 0, 3.6, 0); put(new THREE.ConeGeometry(.3, .55, 20), M.gold, 0, 4.2, 0); for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283 + .35; put(box(.26, .62, .1), M.green, Math.cos(a) * 1.28, .75, Math.sin(a) * 1.28, 0, -a + 1.57, 0); } put(new THREE.TorusGeometry(1.5, .045, 8, 64).rotateX(1.57), M.green, 0, 2.24, 0);
}
function archive() {
  local(DOME[0], .4, DOME[1], 0, 1, library);
  for (const [x, z, h, l, s] of [[-2.7, .7, 3.6, -1.1, 1.15], [2.75, .6, 3.4, 1.2, 1.1], [-1.9, 2.3, 2.1, -.8, .75], [2.1, 2.4, 2.3, .9, .8], [-2.3, -1.4, 4.2, -.9, 1.05], [2.4, -1.5, 4.0, 1, 1], [.2, 3.3, 1.5, .7, .55]]) { tentacle(DOME[0] + x, DOME[1] + z, h, l, s); taken.push([DOME[0] + x, DOME[1] + z, 1.2]); }
  taken.push([DOME[0], DOME[1], 5]); const wet = (h, f) => f > .2 && h < .6, Y = (x, z) => Math.max(-.12, yAt(x, z) - .05);
  local(3.2, .12, 4.2, [-.06, .5, .05], 1.15, openBook); taken.push([3.2, 4.2, 2.6]); local(9.2, .1, 4.6, [.05, -.45, -.06], .95, openBook); taken.push([9.2, 4.6, 2.2]);
  scatter('b', 5, 1.5, wet, (x, z) => local(x, Y(x, z) - .2, z, [rnd(-.14, .14), rnd(-.5, .5), rnd(-.16, .16)], rnd(.7, .85), shelf)); scatter('b', 9, 1, wet, (x, z) => local(x, Y(x, z) - .15, z, [rnd(-.2, .25), rnd(-.8, .8), rnd(-.22, .22)], rnd(.75, 1), () => cabinet(2 + Math.floor(rnd(3)))));
  scatter('b', 13, .85, wet, (x, z) => local(x, Y(x, z) - .08, z, [rnd(-.08, .08), rnd(6), rnd(-.08, .08)], rnd(.85, 1.25), () => column(rnd(.5, 1.7), rnd() < .6))); scatter('b', 5, 1, wet, (x, z) => local(x, Math.max(.12, Y(x, z)), z, [rnd(-.1, .1), rnd(6), 1.5], .95, () => column(1.4, true)));
  scatter('b', 12, .8, (h, f) => f > .04, (x, z) => { let y = Math.max(.1, yAt(x, z) - .02); const r = rnd(6); for (let i = 0, n = 1 + Math.floor(rnd(4)); i < n; i++) { const h = rnd(.12, .2), s = rnd(.8, 1.15); local(x + rnd(-.05, .05), y, z + rnd(-.05, .05), r + rnd(-.4, .4), s, () => book(.62, h, .82, M.books[Math.floor(rnd(6))])); y += h * s; } });
  scatter('b', 60, .25, (h, f) => f > .08 && h > .28 && h < .62, (x, z, h) => { for (let i = 0; i < 5; i++) put(new THREE.ConeGeometry(.03, rnd(.18, .36), 5).translate(0, .1, 0), M.moss, x + rnd(-.1, .1), h, z + rnd(-.1, .1), rnd(-.3, .3), 0, rnd(-.3, .3)); });
}

// ---------- lands still in the clouds ----------
function beyond() {
  scatter('c', 60, .45, (h, f) => f > .03 && h > .3 && h < 1.7, (x, z, h) => { const s = rnd(.6, 1); put(cyl(.04, .05, .2, 6), M.bark, x, h - .04, z, 0, 0, 0, s); for (let i = 0; i < 3; i++) put(new THREE.ConeGeometry(.28 - i * .07, .4, 9), M.pine, x, h + (.3 + i * .22) * s, z, 0, 0, 0, s); });
  for (const [x, z, h, r] of [[7.2, -10.2, 4.9, .5], [5.6, -9.6, 3.9, .36], [8.9, -9.7, 4.3, .4], [10.2, -10.6, 3.4, .34], [4.3, -10.8, 3.1, .3], [7.9, -8.9, 2.9, .28]]) local(x, yAt(x, z) - .2, z, rnd(1), 1, () => {
    put(cyl(r * .72, r, h * .75, 8), M.dark); put(cyl(r * .98, r * .74, .28, 8), M.dark2, 0, h * .75, 0); put(new THREE.ConeGeometry(r * .95, h * .36, 8), M.dark2, 0, h * .75 + .28 + h * .18, 0);
    for (let i = 0; i < 4; i++) { const a = i * 1.57 + .39; put(new THREE.ConeGeometry(.06, .5, 5), M.dark2, Math.cos(a) * r, h * .75 + .45, Math.sin(a) * r); }
    for (let k = 0; k < Math.floor(h * 1.6); k++) for (const a of [.8, 1.57, 2.4]) if (rnd() < .7) put(box(.08, .2, .06), M.violet, Math.cos(a) * r * .9, .7 + k * .42, Math.sin(a) * r * .9, 0, -a + 1.57, 0);
  });
}
// ---------- Act III: The Dead Air Peaks, once its clouds are gone ----------
const ice = mat('#8fd0f4', .12, { clearcoat: 1 }), iceD = mat('#3f86c8', .14, { clearcoat: 1 }), hide = mat('#3f6fb4', .35, { clearcoat: .6 }), belly = mat('#cfe6f4', .4), eye = glow('#3fe0ff', 14), booth = mat('#b51a22', .3, { clearcoat: .7 }), snow = mat('#f4f9ff', .9), lit = glow('#ff9a2e', 2.2), wing = mat('#7fb0e0', .4, { side: 2 });
// Hrimvoss, coiled around a peak ph tall and pr wide at (px, pz)
function coil(px, pz, ph, pr) {
  const pts = [], turns = 1.62; for (let i = 0; i <= 46; i++) { const t = i / 46, a = -2.3 + t * turns * 6.283, y = mix(1.15, 5.0, t), r = pr * Math.max(.05, 1 - Math.pow(Math.max(0, (y - .3) / ph), .8)) * .92 + .34; pts.push(V(px + Math.cos(a) * r, y, pz + Math.sin(a) * r)); }
  const e = pts[pts.length - 1], tip = V(px + 1.15, 5.9, pz + 1.55); pts.push(e.clone().lerp(tip, .55).add(V(0, .25, .15)), tip); const wide = t => t < .5 ? mix(.05, .36, t * 2) : mix(.36, .24, (t - .5) * 2), g = taper(pts, 1, 1, 260, 14); { const c = new THREE.CatmullRomCurve3(pts), p = g.attributes.position, k = 15; for (let i = 0; i <= 260; i++) { const o = c.getPointAt(i / 260), w = wide(i / 260); for (let j = 0; j < k; j++) { const d = i * k + j; p.setXYZ(d, o.x + (p.getX(d) - o.x) * w, o.y + (p.getY(d) - o.y) * w, o.z + (p.getZ(d) - o.z) * w); } } put(g, hide); for (let i = 16; i < 252; i += 5) { const o = c.getPointAt(i / 260), w = wide(i / 260), out = V(o.x - px, 0, o.z - pz).normalize().multiplyScalar(.55).add(V(0, 1, 0)).normalize(), q = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), out)); put(new THREE.ConeGeometry(w * .3, w * 1.25, 5), i % 10 ? ice : iceD, o.x + out.x * w * 1.35, o.y + out.y * w * 1.35, o.z + out.z * w * 1.35, q.x, q.y, q.z); } }
  local(tip.x, tip.y, tip.z, [0, .95, .3], 1.4, () => { put(smooth(lump(.34, 4, .06)), hide, 0, 0, 0, 0, 0, 0, [1.1, .8, .9]); put(taper([V(0, .04, 0), V(-.45, 0, 0), V(-.88, -.05, 0)], .27, .15, 20, 12), hide); put(taper([V(0, -.14, 0), V(-.4, -.28, 0), V(-.78, -.34, 0)], .17, .08, 16, 10), belly); for (const s of [-1, 1]) { put(ball(.075, 2), eye, -.26, .15, s * .22); put(taper([V(.15, .15, s * .16), V(.5, .45, s * .34), V(.75, .95, s * .3)], .12, .02, 18, 8), ice); put(taper([V(.2, .02, s * .24), V(.55, .1, s * .5), V(.8, .3, s * .56)], .08, .015, 14, 7), ice); for (let i = 0; i < 4; i++) put(new THREE.ConeGeometry(.03, .14, 5), snow, -.4 - i * .13, -.13, s * (.16 - i * .015), Math.PI); } });
  for (const s of [-1, 1]) local(px + s * .55, 4.15, pz + .75, [-.25, s > 0 ? -.35 : Math.PI + .35, 0], 1.25, () => { const w = V(.7, 1.05, 0), tips = [V(.35, 2.0, 0), V(1.5, 1.8, .1), V(2.1, .95, .15), V(1.75, .05, .1)]; put(taper([V(0, 0, 0), V(.3, .6, 0), w], .1, .06, 14, 8), hide); for (const t of tips) put(taper([w, w.clone().lerp(t, .5).add(V(.05, .06, 0)), t], .045, .012, 12, 6), hide); const v = []; for (let q = 0; q < 3; q++) for (let i = 0; i < 8; i++) { const f = u => tips[q].clone().lerp(tips[q + 1], u).lerp(w, Math.sin(u * 3.14) * .26); const a = f(i / 8), b = f((i + 1) / 8); v.push(w, a, b); } for (let i = 0; i < 8; i++) v.push(V(0, 0, 0).lerp(w, i / 8), tips[3], V(0, 0, 0).lerp(w, (i + 1) / 8)); const m = new THREE.BufferGeometry().setFromPoints(v); m.computeVertexNormals(); put(m, wing); });
}
function peaks() {
  seed = 91; coil(...PEAKS[0]);
  // telephone poles marching down to the shore, their wires iced over
  const poles = [[-12.3, -5.6], [-10.5, -5.0], [-8.6, -4.75], [-6.7, -4.7], [-4.9, -4.95], [-3.1, -5.6]].map(([x, z], i) => { const y = yAt(x, z) - .05, lean = [.05, -.06, .03, -.1, .07, -.03][i]; local(x, y, z, [0, .12, lean], 1, () => { put(cyl(.045, .065, 1.75, 8), M.bark2); for (const [h, w] of [[1.58, .85], [1.34, .62]]) { put(box(w, .06, .07), M.bark2, 0, h, 0); put(box(w, .03, .09), snow, 0, h + .06, 0); for (const k of [-1, 1]) put(cyl(.025, .03, .09, 7), iceD, k * w * .44, h + .06, 0); } put(new THREE.ConeGeometry(.085, .1, 8), snow, 0, 1.8, 0); }); return [-1, 1].map(k => V(x + k * .37, y + 1.68, z)); });
  for (let i = 0; i < 5; i++) for (const k of [0, 1]) { if (i === 3 && k) continue; const a = poles[i][k], b = poles[i + 1][k]; put(taper([a, a.clone().lerp(b, .5).add(V(0, -.3, 0)), b], .014, .014, 20, 5), M.dark2); for (let j = 1; j < 9; j++) { const t = j / 9, p = a.clone().lerp(b, t); put(new THREE.ConeGeometry(.016, rnd(.08, .22), 4), ice, p.x, p.y - 1.2 * t * (1 - t) - .08, p.z, Math.PI); } }
  // red phone boxes, a hamlet of frozen huts and a skating pond
  for (const [x, z, a] of [[-9.6, -4.15, .3], [-5.7, -3.95, -.25], [-12.9, -6.6, .5], [-2.6, -6.5, -.4], [-7.6, -3.75, .05]]) { taken.push([x, z, .7]); local(x, yAt(x, z) - .03, z, a, .78, () => { put(box(.5, 1.12, .5), booth); for (const [dx, dz] of [[0, .253], [.253, 0], [-.253, 0]]) for (let i = 0; i < 4; i++) put(box(dx ? .01 : .3, .13, dz ? .01 : .3), lit, dx, .16 + i * .21, dz); put(box(.56, .1, .56), booth, 0, 1.08, 0); put(smooth(lump(.34, 3, .08)), snow, 0, 1.2, 0, 0, 0, 0, [1, .45, 1]); }); }
  scatter('c', 26, .7, (h, f, x, z) => f > .06 && h > .25 && h < 1.5 && z > -7.2, (x, z, h) => { const s = rnd(.7, 1.15); put(cyl(.05, .07, .25, 6), M.bark, x, h - .05, z, 0, 0, 0, s); for (let i = 0; i < 3; i++) { put(new THREE.ConeGeometry(.34 - i * .08, .46, 9), M.pine, x, h + (.36 + i * .26) * s, z, 0, 0, 0, s); put(new THREE.ConeGeometry(.26 - i * .06, .22, 9), snow, x, h + (.5 + i * .26) * s, z, 0, 0, 0, s); } });
  scatter('c', 22, .5, (h, f, x, z) => f > .03 && h > .15 && h < 2.2 && z > -8, (x, z, h) => { for (let i = 0; i < 4; i++) put(new THREE.ConeGeometry(rnd(.07, .13), rnd(.45, 1.05), 6), i % 2 ? ice : iceD, x + rnd(-.2, .2), h + .2, z + rnd(-.2, .2), rnd(-.35, .35), rnd(3), rnd(-.4, .4)); });
  scatter('c', 40, .3, (h, f) => f > .02 && h > .1 && h < 1.4, (x, z, h) => put(smooth(lump(rnd(.18, .42), 3, .15)), snow, x, h, z, 0, 0, 0, [1.4, .45, 1.1]));
}
function puffs(list) { for (const [x, y, z, s, w = 1] of list) for (let i = 0, n = 9; i < n; i++) { const a = i / n * 6.28, k = i ? rnd(.45, 1) : 0; put(smooth(lump(s * rnd(.5, .78) * (i ? 1 : 1.35), 4, .16, 1.5)), M.cloud, x + Math.cos(a) * k * s * 1.25 * w, y + (i ? rnd(-.1, .25) : .3) * s, z + Math.sin(a) * k * s * .8, 0, 0, 0, [1.1, .68, 1]); } }
function bank(k, y, n, R, s0, s1, sd) { seed = sd; const [cx, cz, rx, rz] = LAND[k], l = []; for (let i = 0; i < n; i++) { const a = i * 2.39996, r = Math.sqrt((i + .5) / n) * R; l.push([cx + Math.cos(a) * r * rx, y + rnd(-.25, .35), cz + Math.sin(a) * r * rz, rnd(s0, s1)]); } puffs(l); }
function extras() {
  // a sea serpent
  const sx = .2, sz = 9.2; [[0, .75, .3], [1.5, .95, .34], [3.05, .7, .27]].forEach(([o, r, t], i) => { put(new THREE.TorusGeometry(r, t, 18, 44, Math.PI), M.serp, sx + o - 1.2, -.12, sz + i * .12, 0, .12, 0); for (let k = 1; k < 8; k++) { const a = k / 8 * Math.PI; put(new THREE.ConeGeometry(.1, .34, 4), M.fin, sx + o - 1.2 + Math.cos(a) * (r + t * .9), -.12 + Math.sin(a) * (r + t * .9), sz + i * .12, 0, 0, a - 1.57); } });
  put(taper([V(-2.35, -.2, 0), V(-2.6, .9, 0), V(-2.75, 1.5, .05), V(-3.25, 1.7, .1)], .32, .24, 30, 16), M.serp, sx, 0, sz); put(smooth(lump(.36, 3, .06)), M.serp, sx - 3.35, 1.7, sz + .1, 0, 0, .15, [1.35, .8, .9]);
  for (const s of [-1, 1]) { put(ball(.07, 2), M.lamp, sx - 3.5, 1.86, sz + .1 + s * .22); put(taper([V(0, 0, 0), V(.2, .3, s * .1), V(.5, .42, s * .16)], .07, .01, 10, 7), M.fin, sx - 3.15, 1.9, sz + .1 + s * .14); } put(taper([V(0, -.1, 0), V(.1, .5, 0), V(.45, .95, 0)], .2, .03, 16, 10), M.serp, sx + 2.75, 0, sz + .35);
  // a brass compass
  local(COMP[0], 0, COMP[1], 0, .95, () => {
    put(cyl(1.75, 1.85, .3, 80), M.brass); put(cyl(1.5, 1.5, .02, 80), M.enamel, 0, .3, 0); put(new THREE.TorusGeometry(1.6, .12, 18, 90).rotateX(1.57), M.brass, 0, .33, 0);
    for (let i = 0; i < 48; i++) { const a = i / 48 * 6.283; put(box(i % 4 ? .02 : .04, .03, i % 4 ? .09 : .17), M.brass, Math.sin(a) * 1.36, .31, Math.cos(a) * 1.36, 0, a, 0); }
    for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283, L = i % 2 ? .72 : 1.18, w = i % 2 ? .13 : .2; for (const s of [-1, 1]) { const v = [V(0, .14, 0), V(s * w, .02, -w * 1.1), V(0, .02, -L)]; if (s > 0) v.reverse(); const t = new THREE.BufferGeometry().setFromPoints(v); t.computeVertexNormals(); put(t, i === 0 ? M.red : s > 0 ? M.brass : M.brassD, 0, .32, 0, 0, a, 0); } } put(ball(.11, 3), M.brass, 0, .46, 0);
  });
}

// ---------- light, camera, rendering ----------
function sky(k) {
  const W = 1024, H = 512, d = new Float32Array(W * H * 4), su = q('su', .60), sv = q('sv', .735), sr = q('sr', .035), sp = q('sun', 60);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, t = y / H, up = ss(.45, 1, t); let du = Math.abs(x / W - su); du = Math.min(du, 1 - du); const s = Math.exp(-Math.pow((du * du * 2 + Math.pow(t - sv, 2)) / (sr * sr), 2)) * sp, hz = Math.exp(-Math.pow((t - .56) / .12, 2)); d[i] = (.34 + up * .42 + hz * .4 + s) * k; d[i + 1] = (.32 + up * .5 + hz * .3 + s * .84) * k; d[i + 2] = (.34 + up * .68 + hz * .22 + s * .6) * k; d[i + 3] = 1; }
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat, THREE.FloatType); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.LinearSRGBColorSpace; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true; return t;
}
const AR = 1.6, PITCH = q('pitch', 50) * Math.PI / 180, FOV = 20, D = q('dist', 63), AIM = V(0, 0, q('aim', -1.3));
const camera = () => { const c = new THREE.PerspectiveCamera(FOV, AR, 10, 200); c.position.set(0, Math.sin(PITCH) * D, Math.cos(PITCH) * D + AIM.z); c.lookAt(AIM); c.updateMatrixWorld(); c.updateProjectionMatrix(); return c; };
const spot = (x, y, z) => { const p = V(x, y, z).project(camera()); return [(p.x + 1) / 2, (1 - p.y) / 2]; };
// close-up windows, as fractions of the world picture: [x, y, w, h], 10:7
const win = (k, w, dy = 0) => { const [cx, cz] = LAND[k], [u, v] = spot(cx, .6, cz), h = w * AR / (600 / 420); return [u - w / 2, v - h / 2 + dy, w, h]; };
const WIN = { act1: win('a', .43, -.045), act2: win('b', .45, -.035), act3: win('c', .42, q('dy3', -.0)) };
async function shot(name, scene, w, h, n, off) {
  const cam = camera(); if (off) { const F = 100000; cam.setViewOffset(F, F / AR, off[0] * F, off[1] * F / AR, off[2] * F, off[3] * F / AR); cam.updateProjectionMatrix(); }
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; document.body.replaceChildren(cv);
  const ren = new THREE.WebGPURenderer({ canvas: cv, alpha: true, antialias: false, powerPreference: 'high-performance' }); ren.setPixelRatio(1); ren.setSize(w, h, false); ren.toneMapping = THREE.ACESFilmicToneMapping; ren.toneMappingExposure = q('exp', 1.05); ren.setClearAlpha(0); await ren.init();
  scene.environment = sky(1); scene.environmentIntensity = 1; scene.background = null; scene.updateMatrixWorld(true);
  const pt = new WebGPUPathTracer(ren); Object.assign(pt, { maxBounces: q('b', 6), maxSamples: n, renderDelay: 0, fadeDuration: 0, dynamicLowRes: false, adaptiveFrameBudget: false, frameBudget: 3e6, clampIndirect: 5, clampDirect: 40, transmissiveBackground: TRANSMISSIVE_BACKGROUND_ENVIRONMENT });
  let done = false; pt.addEventListener?.('complete', () => { done = true; }); const t0 = performance.now(); await pt.setScene(scene, cam); await log(name + ' scene ready ' + ((performance.now() - t0) / 1000).toFixed(1) + 's');
  while (!done && !pt.complete) { pt.renderSample(); await new Promise(r => setTimeout(r, 0)); await ren.backend.device?.queue.onSubmittedWorkDone(); if (performance.now() - t0 > q('max', 100) * 1000) { log('time limit'); break; } }
  pt.renderSample(); const c2 = document.createElement('canvas'); c2.width = w; c2.height = h; c2.getContext('2d').drawImage(cv, 0, 0); const blob = await new Promise(r => c2.toBlob(r, 'image/png')); await fetch('/save/' + name + '.png', { method: 'POST', body: blob });
  await log(name + ' ' + ((performance.now() - t0) / 1000).toFixed(1) + 's ' + (blob.size >> 10) + 'kB'); pt.dispose?.(); ren.dispose();
}
(async () => {
  await log('start ' + (navigator.gpu ? (await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }))?.info?.vendor : 'NO WEBGPU')); const res = q('res', 1000), n = q('n', 40), r3 = a => a.map(v => +v.toFixed(4));
  await log(JSON.stringify({ act1: r3(WIN.act1), act2: r3(WIN.act2), act3: r3(WIN.act3), a: r3(spot(-8.6, .4, 8.2)), b: r3(spot(6.2, .4, 5.6)), c: r3(spot(-7.2, 1.5, -8.2)), d: r3(spot(7.6, 1.5, -9.6)), vol: r3(spot(VOL[0], 3.4, VOL[1])), dome: r3(spot(DOME[0], 3, DOME[1])), comp: r3(spot(COMP[0], .3, COMP[1])) }));
  if (jobs.some(j => ['world', 'locked', 'act1', 'act2', 'world3', 'act3'].includes(j))) {
    const t0 = performance.now(); parchment(); ground(); bog(); archive(); beyond(); if (!SNOWY) bank('c', 1.2, 26, 1.16, .85, 1.3, 11); bank('d', 1.6, 24, 1.12, .95, 1.45, 23); extras(); if (SNOWY) peaks(); const s = build();
    await log('modelled ' + ((performance.now() - t0) / 1000).toFixed(1) + 's, triangles ' + Math.round(s.children.reduce((a, m) => a + m.geometry.attributes.position.count / 3, 0)));
    const size = [res, Math.round(res / AR), n]; for (const k of ['world', 'world3']) if (jobs.includes(k)) await shot(k, s, ...size);
    for (const k of ['act1', 'act2', 'act3']) if (jobs.includes(k)) await shot(k, s, q('cres', res), Math.round(q('cres', res) * .7), n, WIN[k]);
    if (jobs.includes('locked')) { bank('b', 1.15, 34, 1.06, .85, 1.3, 31); s.add(...build().children); await shot('locked', s, ...size); }   // Act II still under clouds
  }
  if (jobs.includes('puff')) { seed = 77; puffs([[0, 0, 0, 1.5, 1.5], [1.9, -.1, .2, 1.05, 1.3], [-2, -.1, .1, .95, 1.3]]); await shot('puff', build(), res, Math.round(res / AR), n, [.36, .36, .28, .28]); }
  const climbs = jobs.filter(j => /^(climb\d|tok_|ev\d)/.test(j)); if (climbs.length) await (await import('./climb.js')).default({ THREE, mergeVertices, WebGPUPathTracer, TRANSMISSIVE_BACKGROUND_ENVIRONMENT, V, C, P, M, ss, mix, rnd, hash, vn, fbm, put, local, build, cyl, box, ball, taper, lump, smooth, glow, mat, metal, tree, shroom, papers, column, book, openBook, cabinet, shelf, tentacle, library, coil, ice, iceD, booth, snow, lit, log, q, setSeed: v => { seed = v; }, setLay: f => { lay = f; }, yAt }, climbs);
  await log('DONE'); await fetch('/done');
})();
