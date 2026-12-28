// Orders From the King: a royal scroll on gold rollers with a crown on top, and the king's wax seal. Path traced with three.js.
// The scroll is cut in three: 'head' (crown, roller, title), 'mid' (parchment that repeats downwards without a seam) and 'foot' (the seal and the lower roller).
import * as THREE from 'three/webgpu';
import { WebGPUPathTracer, TRANSMISSIVE_BACKGROUND_ENVIRONMENT } from 'three-gpu-pathtracer/webgpu';
import { TTFLoader } from 'three/examples/jsm/loaders/TTFLoader.js';
import { Font } from 'three/examples/jsm/loaders/FontLoader.js';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
const Q = new URLSearchParams(location.search), q = (k, d) => Q.has(k) ? +Q.get(k) : d, jobs = (Q.get('job') || 'head').split(',');
const log = m => fetch('/log', { method: 'POST', body: m });
addEventListener('error', e => log('ERR ' + e.message)); addEventListener('unhandledrejection', e => log('REJ ' + (e.reason?.stack || e.reason)));
const C = h => new THREE.Color(h), P = o => new THREE.MeshPhysicalMaterial(o);
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
const hash = (i, j) => { let h = (i * 374761393 + j * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
// value noise that repeats every `per` cells in y, so the parchment tiles
const mod = (a, n) => ((a % n) + n) % n, vn = (x, y, per = 1e6) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), j0 = mod(j, per), j1 = mod(j + 1, per); return mix(mix(hash(i, j0), hash(i + 1, j0), a), mix(hash(i, j1), hash(i + 1, j1), a), b); };
const fbm = (x, y, per = 1e6, o = 4) => { let s = 0, k = .5, t = 0; for (let i = 0; i < o; i++) { s += vn(x + i * 17.1, y, per) * k; t += k; k *= .5; x *= 2; y *= 2; per *= 2; } return s / t; };
// gold any shinier than this leaves black specks in the path tracer
const M = {
  gold: P({ color: C('#ffc24a'), metalness: .9, roughness: .32 }), goldD: P({ color: C('#d48a1e'), metalness: .9, roughness: .38 }), wax: P({ color: C('#8f0b14'), roughness: .34, clearcoat: .7, clearcoatRoughness: .2 }), ink: P({ color: C('#7d0a12'), roughness: .4, clearcoat: .5, clearcoatRoughness: .25 }),
  ruby: P({ color: C('#e0082c'), emissive: C('#6a0010'), emissiveIntensity: .9, roughness: .1, clearcoat: .8, clearcoatRoughness: .08 }), pearl: P({ color: C('#fff4e4'), roughness: .22, clearcoat: .6, clearcoatRoughness: .1 }), velvet: P({ color: C('#6e0316'), roughness: .9 }), silk: P({ color: C('#9c0c1a'), roughness: .5, sheen: .5, side: THREE.DoubleSide }),
};
let scene = new THREE.Scene(); const add = (g, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, par = scene) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); par.add(o); return o; };

// ---------- parchment ----------
const PER = 8, HALF = 7.7;
const rim = (y, s) => HALF - .02 - fbm(3 + s * 9, y * .75, 6, 4) * .46 - Math.pow(Math.max(0, vn(40 + s * 7, y * 1.25, 10) - .72) / .28, 2) * .3;   // the worn edge on side s
function paint(x, y, e) {   // colour of the parchment, e = distance to its edge
  const st = fbm(x * .5 + 11, y * .5, 4, 5), fib = vn(x * 9, y * 2.5, 20), blot = ss(.6, .74, fbm(x * .33 + 23, y * .375, 3, 4)), burn = ss(1.15, 0, e + (fbm(x * 1.4, y * 1.5, 12, 3) - .5) * .7), k = 1 - (st - .5) * .42 - (fib - .5) * .06 - blot * .1;
  return [.8 * k * (1 - burn * .5), .61 * k * (1 - burn * .66), .34 * k * (1 - burn * .78)];
}
function parchment(y0, y1) {
  const nx = 420, ny = Math.round(nx * (y1 - y0) / (2 * HALF)), g = new THREE.PlaneGeometry(2, y1 - y0, nx, ny), p = g.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const u = p.getX(i), y = p.getY(i) + (y0 + y1) / 2, r = rim(y, u < 0 ? 0 : 1), x = u * r, e = r - Math.abs(x), curl = Math.pow(ss(1.5, 0, e), 2);
    p.setXYZ(i, x, y, (fbm(x * .3 + 5, y * .375, 3, 3) - .5) * .7 + (vn(x * 14, y * 14, 112) - .5) * .012 + curl * .42); col.set(paint(x, y, e), i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals(); add(g, P({ vertexColors: true, roughness: .86, side: THREE.DoubleSide, sheen: .15 }));
}
// ---------- the rolled up end, on a gold rod ----------
function roller(y) {
  const R = .62, L = HALF + .15, n = 300, m = 90, g = new THREE.CylinderGeometry(R, R, 2 * L, m, n, true).rotateZ(Math.PI / 2), p = g.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), a = Math.atan2(p.getY(i), p.getZ(i)), r = R + (fbm(x * .8, a * 1.2 + 9) - .5) * .07 - .03 * ss(.02, 0, Math.abs(a + 1.15)), e = L - Math.abs(x) + (fbm(a * 2 + 5, x) - .5) * .5; p.setXYZ(i, x, Math.sin(a) * r, Math.cos(a) * r); col.set(paint(x, y + a * R, Math.max(0, e)), i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals(); add(g, P({ vertexColors: true, roughness: .84, side: THREE.DoubleSide, sheen: .15 }), 0, y, .5);
  for (const s of [-1, 1]) { const G = new THREE.Group(); G.position.set(s * L, y, .5); G.rotation.z = -s * Math.PI / 2; scene.add(G);   // the knob, turned like a chess piece along +y
    const pr = [[0, -.1], [.7, -.1], [.76, -.04], [.76, .1], [.7, .16], [.42, .2], [.36, .28], [.36, .38], [.5, .44], [.56, .52], [.5, .6], [.3, .66], [.26, .74], [.34, .8], [.48, .9], [.55, 1.04], [.55, 1.16], [.47, 1.3], [.32, 1.4], [.2, 1.44], [0, 1.45]].map(([r, h]) => new THREE.Vector2(r, h));
    add(new THREE.LatheGeometry(new THREE.SplineCurve(pr).getPoints(160), 90), M.gold, 0, 0, 0, 0, 0, 0, G); add(new THREE.SphereGeometry(.2, 32, 24), M.ruby, 0, 1.5, 0, 0, 0, 0, G); add(new THREE.TorusGeometry(.2, .05, 14, 50).rotateX(1.5708), M.goldD, 0, 1.45, 0, 0, 0, 0, G);
    for (let i = 0; i < 26; i++) { const t = i / 26 * 6.2832; add(new THREE.SphereGeometry(.05, 14, 10), M.goldD, Math.sin(t) * .77, .03, Math.cos(t) * .77, 0, 0, 0, G); } }
}
// ---------- the king's crown: four arches over velvet, with an orb and a cross on top ----------
function crown(x, y, z, s) {
  const G = new THREE.Group(); G.position.set(x, y, z); G.scale.setScalar(s); G.rotation.x = .16; scene.add(G); const a = (g, m, X, Y, Z, rx, ry, rz, par = G) => add(g, m, X, Y, Z, rx, ry, rz, par), R = 1.5;
  a(new THREE.CylinderGeometry(R + .02, R, .56, 160, 1, true), P({ color: C('#ffc24a'), metalness: .9, roughness: .32, side: THREE.DoubleSide }), 0, .28, 0);
  for (const [h, r] of [[.02, .12], [.56, .09]]) a(new THREE.TorusGeometry(R + .03, r, 24, 200).rotateX(1.5708), M.gold, 0, h, 0);
  const on = (t, h, out) => { const g = new THREE.Group(); g.position.set(Math.sin(t) * (R + out), h, Math.cos(t) * (R + out)); g.rotation.y = t; G.add(g); return g; };
  for (let k = 0; k < 16; k++) { const t = k / 16 * 6.2832, g = on(t, .29, .06), big = k % 2 === 0; a(new THREE.SphereGeometry(big ? .17 : .1, 32, 22).scale(1, 1, .6), big ? M.ruby : M.pearl, 0, 0, .02, 0, 0, 0, g); a(new THREE.TorusGeometry(big ? .185 : .115, .032, 12, 40), M.goldD, 0, 0, 0, 0, 0, 0, g); }
  for (let k = 0; k < 8; k++) { const t = k / 8 * 6.2832, g = on(t, .62, .02);   // crosses and lilies by turns
    if (k % 2 === 0) { for (let i = 0; i < 4; i++) { const w = new THREE.Shape(); w.moveTo(-.06, 0); w.lineTo(-.2, .36); w.lineTo(.2, .36); w.lineTo(.06, 0); a(new THREE.ExtrudeGeometry(w, { depth: .05, bevelEnabled: true, bevelSize: .03, bevelThickness: .03, bevelSegments: 4 }), M.gold, 0, .42, -.03, 0, 0, i * 1.5708, g); } a(new THREE.SphereGeometry(.11, 26, 18), M.ruby, 0, .42, .07, 0, 0, 0, g); }
    else { a(new THREE.SphereGeometry(.13, 26, 18).scale(.8, 1.9, .5), M.gold, 0, .26, 0, 0, 0, 0, g); for (const s of [-1, 1]) a(new THREE.TorusGeometry(.13, .05, 12, 30, 3.6), M.gold, s * .17, .2, 0, 0, 0, s < 0 ? -.5 : .1, g); a(new THREE.SphereGeometry(.07, 20, 14), M.pearl, 0, .56, 0, 0, 0, 0, g); } }
  for (let k = 0; k < 4; k++) { const t = k / 4 * 6.2832 + .7854, pt = []; for (let i = 0; i <= 30; i++) { const u = i / 30, r = (R + .02) * Math.max(0, Math.cos(u * 1.5708)) ** .62 + .06 * Math.sin(u * 3.14), h = .6 + 1.42 * Math.sin(u * 1.5708) - .16 * u ** 6; pt.push(new THREE.Vector3(Math.sin(t) * r, h, Math.cos(t) * r)); } const c = new THREE.CatmullRomCurve3(pt); a(new THREE.TubeGeometry(c, 120, .085, 14), M.gold); for (let i = 3; i < 17; i++) { const q0 = c.getPointAt(i / 18); a(new THREE.SphereGeometry(.075, 18, 12), M.pearl, q0.x * 1.045, q0.y + .05, q0.z * 1.045); } }
  { const v = new THREE.SphereGeometry(1, 140, 70, 0, 6.2832, 0, 1.5708), p = v.attributes.position; for (let i = 0; i < p.count; i++) { const X = p.getX(i), Y = p.getY(i), Z = p.getZ(i), t = Math.atan2(X, Z), r = Math.hypot(X, Z), f = 1 - .06 * (1 - Math.abs(Math.sin(t * 2 - 1.5708))) * r; p.setXYZ(i, X * 1.4 * f, .3 + Math.pow(Math.max(0, Y), .75) * 1.4 * f, Z * 1.4 * f); } v.computeVertexNormals(); a(v, M.velvet); }
  a(new THREE.SphereGeometry(.25, 40, 28), M.gold, 0, 2.06, 0); a(new THREE.TorusGeometry(.25, .04, 12, 60).rotateX(1.5708), M.goldD, 0, 2.06, 0); for (let i = 0; i < 4; i++) a(new THREE.CylinderGeometry(.1, .045, .24, 4).rotateY(.7854).scale(1, 1, .5), M.gold, Math.sin(i * 1.5708) * -.13, 2.52 + Math.cos(i * 1.5708) * .13, 0, 0, 0, i * 1.5708); a(new THREE.SphereGeometry(.075, 20, 14), M.ruby, 0, 2.52, .07);
}
// ---------- the seal: wax with a crown pressed into it ----------
function seal(cx, cy, cz, k) {
  const G = new THREE.Group(); G.position.set(cx, cy, cz); G.scale.setScalar(k); scene.add(G); const a = (g, x = 0, y = 0, z = 0) => add(g, M.wax, x, y, z, 0, 0, 0, G);
  const n = 140, sh = new THREE.Shape(); for (let i = 0; i < n; i++) { const t = i / n * 6.2832, r = .97 + (fbm(Math.cos(t) * 2 + 3, Math.sin(t) * 2 + 7) - .5) * .4; i ? sh.lineTo(Math.cos(t) * r, Math.sin(t) * r) : sh.moveTo(Math.cos(t) * r, Math.sin(t) * r); } sh.closePath();
  a(new THREE.ExtrudeGeometry(sh, { depth: .1, bevelEnabled: true, bevelSize: .13, bevelThickness: .13, bevelSegments: 10 })); a(new THREE.TorusGeometry(.8, .065, 16, 100), 0, 0, .21); for (let i = 0; i < 40; i++) { const t = i / 40 * 6.2832; a(new THREE.SphereGeometry(.024, 12, 8), Math.cos(t) * .68, Math.sin(t) * .68, .225); }
  const c = new THREE.Shape(); [[-.4, -.22], [-.5, .24], [-.24, .02], [0, .36], [.24, .02], [.5, .24], [.4, -.22]].forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); const e = { depth: .05, bevelEnabled: true, bevelSize: .016, bevelThickness: .03, bevelSegments: 4 }; a(new THREE.ExtrudeGeometry(c, e), 0, .02, .22);
  const b = new THREE.Shape(); b.moveTo(-.4, -.39); b.lineTo(.4, -.39); b.lineTo(.4, -.29); b.lineTo(-.4, -.29); b.closePath(); a(new THREE.ExtrudeGeometry(b, e), 0, .02, .22); for (const [x, y] of [[-.5, .32], [0, .45], [.5, .32]]) a(new THREE.SphereGeometry(.068, 22, 16), x, y, .27);
}
// two silk tails that hang from under the seal
function ribbon(x, y, s, len) {
  const w = .78, nx = 20, ny = 120, g = new THREE.PlaneGeometry(1, 1, nx, ny), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const u = p.getX(i), v = .5 - p.getY(i), d = v * len + (v > .999 ? 0 : 0), notch = Math.max(0, v - .86) / .14 * (.5 - Math.abs(u)) * .85; p.setXYZ(i, x + s * (d * .2 + Math.sin(d * 1.5) * .07) + u * w, y - d + notch, 1.42 * ss(.15, .95, d) + .2 + Math.sin(d * 2.3 + s) * .1 + Math.sin(u * 5 + d) * .035); } g.computeVertexNormals(); add(g, M.silk);
}
let font; const text = async (t, size, y, m) => { font ??= new Font(new TTFLoader().parse(await (await fetch('/sign.ttf')).arrayBuffer())); const g = new TextGeometry(t, { font, size, depth: .08, curveSegments: 10, bevelEnabled: true, bevelSize: .018, bevelThickness: .035, bevelSegments: 3 }); g.computeBoundingBox(); const b = g.boundingBox; g.translate(-(b.min.x + b.max.x) / 2, 0, 0); add(g, m, 0, y, .22); return b.max.x - b.min.x; };
async function head() { parchment(-3.2, 3.2); roller(3.2); crown(0, 3.55, .55, 1.12); const w = await text('ORDERS FROM THE KING', .77, 1.08, M.ink); await log('title ' + w.toFixed(2));
  for (const s of [-1, 1]) add(new THREE.CapsuleGeometry(.035, 4.6, 6, 14).rotateZ(1.5708), M.goldD, s * 2.85, .46, .3); add(new THREE.OctahedronGeometry(.2, 0).scale(1, 1, .6), M.ruby, 0, .46, .3); add(new THREE.TorusGeometry(.24, .035, 10, 4), M.gold, 0, .46, .3); for (const s of [-1, 1]) add(new THREE.SphereGeometry(.09, 20, 14), M.gold, s * 5.25, .46, .3); }
function foot() { parchment(-1.7, 4.6); roller(-1.7); for (const s of [-1, 1]) ribbon(s * .5, .1, s, 4.2); seal(0, .5, .42, 1.35); }

// ---------- light, camera, rendering ----------
function sky() { const W = 1024, H = 512, d = new Float32Array(W * H * 4), su = q('su', .70), sv = q('sv', .79), sr = q('sr', .06), sp = q('sun', 20), am = q('amb', .55);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, t = y / H; let du = Math.abs(x / W - su); du = Math.min(du, 1 - du); const s = Math.exp(-(du * du * 2 + Math.pow(t - sv, 2)) / (sr * sr)) * sp, up = ss(.35, 1, t); d[i] = (.55 + up * .5) * am + s; d[i + 1] = (.46 + up * .5) * am + s * .82; d[i + 2] = (.44 + up * .62) * am + s * .56; d[i + 3] = 1; }
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat, THREE.FloatType); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.LinearSRGBColorSpace; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true; return t; }
async function shot(name, [cx, cy, w, h], res, n) {   // a window of w x h units seen from straight ahead with a very long lens
  scene.traverse(o => { const g = o.geometry; if (g && !g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); });
  const D = 140, cam = new THREE.PerspectiveCamera(2 * Math.atan(h / 2 / D) * 180 / Math.PI, w / h, 10, 400); cam.position.set(cx, cy, D); cam.lookAt(cx, cy, 0); cam.updateMatrixWorld(); cam.updateProjectionMatrix(); const W = res, H = Math.round(res * h / w);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; document.body.replaceChildren(cv); const ren = new THREE.WebGPURenderer({ canvas: cv, alpha: true, antialias: false, powerPreference: 'high-performance' }); ren.setPixelRatio(1); ren.setSize(W, H, false); ren.toneMapping = THREE.ACESFilmicToneMapping; ren.toneMappingExposure = q('exp', 1.1); ren.setClearAlpha(0); await ren.init();
  scene.environment = sky(); scene.background = null; scene.updateMatrixWorld(true); const pt = new WebGPUPathTracer(ren); Object.assign(pt, { maxBounces: q('b', 5), maxSamples: n, renderDelay: 0, fadeDuration: 0, dynamicLowRes: false, adaptiveFrameBudget: false, frameBudget: 3e6, clampIndirect: 4, clampDirect: 30, transmissiveBackground: TRANSMISSIVE_BACKGROUND_ENVIRONMENT });
  let done = false; pt.addEventListener?.('complete', () => { done = true; }); const t0 = performance.now(); await pt.setScene(scene, cam);
  while (!done && !pt.complete) { pt.renderSample(); await new Promise(r => setTimeout(r, 0)); await ren.backend.device?.queue.onSubmittedWorkDone(); if (performance.now() - t0 > q('max', 80) * 1000) { log('time limit'); break; } }
  pt.renderSample(); const c2 = document.createElement('canvas'); c2.width = W; c2.height = H; c2.getContext('2d').drawImage(cv, 0, 0); const blob = await new Promise(r => c2.toBlob(r, 'image/png')); await fetch('/save/' + name + '.png', { method: 'POST', body: blob }); await log(name + ' ' + W + 'x' + H + ' ' + ((performance.now() - t0) / 1000).toFixed(1) + 's'); pt.dispose?.(); ren.dispose(); scene = new THREE.Scene();
}
(async () => {
  await log('start ' + (navigator.gpu ? (await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }))?.info?.vendor : 'NO WEBGPU')); const res = q('res', 900), n = q('n', 24);
  for (const j of jobs) {
    if (j === 'head') { await head(); await shot('head', [0, 2.35, 20, 9.5], res, n); }                // y from 7.1 down to -2.4
    if (j === 'mid') { parchment(-PER - 2, 2); await shot('mid', [0, -PER / 2, 16, PER], res, n); }   // y from 0 down to -8
    if (j === 'foot') { foot(); await shot('foot', [0, 0, 20, 8.4], res, n); }                        // y from 4.2 down to -4.2
    if (j === 'crown') { crown(0, 0, 0, 1); await shot('crown', [0, 1.28, 3.6, 3.6], res, n); }
    if (j === 'seal') { seal(0, 0, 0, 1); await shot('seal', [0, 0, 2.6, 2.6], res, n); }
  }
  await log('DONE'); await fetch('/done');
})();
