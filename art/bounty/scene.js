// The Bounty Board: a roofed notice board with lanterns, and the parchments and wax seal that go on it. Path traced with three.js.
// The board is cut in three: 'head' (roof, sign, lanterns), 'mid' (planks that repeat downwards without a seam) and 'foot' (the shelf).
import * as THREE from 'three/webgpu';
import { WebGPUPathTracer, TRANSMISSIVE_BACKGROUND_ENVIRONMENT } from 'three-gpu-pathtracer/webgpu';
import { TTFLoader } from 'three/examples/jsm/loaders/TTFLoader.js';
import { Font } from 'three/examples/jsm/loaders/FontLoader.js';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
const Q = new URLSearchParams(location.search), q = (k, d) => Q.has(k) ? +Q.get(k) : d, jobs = (Q.get('job') || 'head').split(',');
const log = m => fetch('/log', { method: 'POST', body: m });
addEventListener('error', e => log('ERR ' + e.message)); addEventListener('unhandledrejection', e => log('REJ ' + (e.reason?.stack || e.reason)));
const V = (x, y, z) => new THREE.Vector3(x, y, z), C = h => new THREE.Color(h), P = o => new THREE.MeshPhysicalMaterial(o);
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
let seed = 7; const rnd = (a = 1, b) => { seed = (seed * 16807) % 2147483647; const r = seed / 2147483647; return b === undefined ? r * a : a + r * (b - a); };
const hash = (i, j) => { let h = (i * 374761393 + j * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
// value noise that repeats every `per` cells in y, so the planks tile
const mod = (a, n) => ((a % n) + n) % n, vn = (x, y, per = 1e6) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), j0 = mod(j, per), j1 = mod(j + 1, per); return mix(mix(hash(i, j0), hash(i + 1, j0), a), mix(hash(i, j1), hash(i + 1, j1), a), b); };
const fbm = (x, y, per = 1e6, o = 4) => { let s = 0, k = .5, t = 0; for (let i = 0; i < o; i++) { s += vn(x + i * 17.1, y, per) * k; t += k; k *= .5; x *= 2; y *= 2; per *= 2; } return s / t; };
const M = {
  iron: P({ color: C('#2b2a2e'), metalness: .85, roughness: .48 }), gold: P({ color: C('#f2bb52'), metalness: .9, roughness: .34 }), goldD: P({ color: C('#a8701f'), metalness: 1, roughness: .36 }), steel: P({ color: C('#c9ced6'), metalness: 1, roughness: .2 }),
  glass: P({ color: C('#000'), emissive: C('#ff9b3a'), emissiveIntensity: 9 }), flame: P({ color: C('#000'), emissive: C('#ffd27a'), emissiveIntensity: 46 }), wax: P({ color: C('#8f0b14'), roughness: .34, clearcoat: .7, clearcoatRoughness: .2 }), candle: P({ color: C('#e9dcc0'), roughness: .5 }),
  bone: P({ color: C('#d9ccae'), roughness: .6 }), hole: P({ color: C('#0c0806'), roughness: 1 }), cloth: P({ color: C('#7a5a34'), roughness: .95, sheen: .4 }), rope: P({ color: C('#b08a52'), roughness: .95 }), grip: P({ color: C('#4a1c14'), roughness: .7 }), ruby: P({ color: C('#b0041a'), roughness: .08, clearcoat: 1 }),
};
let scene = new THREE.Scene(); const add = (g, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, par = scene) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); par.add(o); return o; };

// ---------- wood ----------
const PER = 8, HALF = 10, PW = [1.62, 1.9, 1.48, 1.78, 1.7, 1.56, 1.86, 1.66, 1.5, 1.8], EDGE = (() => { const t = PW.reduce((a, b) => a + b), o = [-HALF + 1]; PW.forEach(w => o.push(o.at(-1) + w / t * (2 * HALF - 2))); return o; })();
function wood(x, y) {   // -> [height, r, g, b] of the planks and the two posts, repeating every PER units of y
  const ax = Math.abs(x), post = ax > HALF - 1.1; let i = EDGE.findIndex((e, k) => x >= e && x < EDGE[k + 1]); if (i < 0) i = x < 0 ? 20 : 21;
  const a = post ? Math.sign(x) * (HALF - .55) - .55 : EDGE[i], b = post ? a + 1.1 : EDGE[i + 1], d = Math.min(x - a, b - x), off = i * 3.37;
  const warp = fbm(x * .9 + off, y * .5, 4, 2) * 1.1, g = fbm((x + warp * .35) * 9 + off * 5, y * .5, 4, 4), fine = vn(x * 46 + off, y * 2, 16), kx = mix(a, b, .3 + hash(i, 5) * .4), ky = hash(i, 9) * PER, dy = mod(y - ky + PER / 2, PER) - PER / 2, kr = Math.hypot((x - kx) * 1.15, dy * .62), knot = post ? 0 : Math.exp(-kr * kr * 22), ring = knot > .01 ? Math.sin(kr * 46) * Math.exp(-kr * kr * 5) : 0;
  let h = post ? .62 - .5 * Math.pow(Math.max(0, 1 - d / .16), 2) * .5 : .12 + hash(i, 3) * .07 - .34 * Math.pow(Math.max(0, 1 - d / .075), 2);
  h += (g - .5) * .06 + (fine - .5) * .02 + ring * .014 - knot * .02; const crack = ss(.71, .78, fbm(x * 3.4 + off * 2, y * .25, 2, 3)); h -= crack * .05;
  if (!post) { const jy = mod(hash(i, 21) * PER + (i % 2) * 2.4, PER), jd = Math.abs(mod(y - jy + PER / 2, PER) - PER / 2); h -= .16 * Math.pow(Math.max(0, 1 - jd / .05), 2); }
  const t = .55 + (g - .5) * 1.1 + (fine - .5) * .25 + (hash(i, 1) - .5) * .42 + ring * .12 - knot * .55 - crack * .5 - Math.max(0, 1 - d / .1) * .35, k = Math.max(.08, t), p = post ? .8 : 1;
  return [h, (.06 + .27 * k) * p, (.032 + .142 * k) * p, (.018 + .062 * k) * p];
}
function planks(y0, y1) {
  const nx = Math.round(q('grid', 900)), ny = Math.round(nx * (y1 - y0) / (2 * HALF)), g = new THREE.PlaneGeometry(2 * HALF, y1 - y0, nx, ny), pos = g.attributes.position, col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) { const x = Math.min(HALF - .001, Math.max(-HALF + .001, pos.getX(i))), y = pos.getY(i) + (y0 + y1) / 2, w = wood(x, y); pos.setXYZ(i, x, y, w[0]); col[i * 3] = w[1]; col[i * 3 + 1] = w[2]; col[i * 3 + 2] = w[3]; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals(); add(g, P({ vertexColors: true, roughness: .72, clearcoat: .12, clearcoatRoughness: .5 }));
  for (let y = Math.floor(y0 / PER) * PER; y < y1; y += PER) for (let i = 0; i < 10; i++) for (const [dx, dy] of [[.22, 1.1], [.78, 1.25], [.25, 5.1], [.74, 5.0]]) { const yy = y + dy + (hash(i, Math.round(dy * 10)) - .5) * .25; if (yy > y0 && yy < y1) add(new THREE.SphereGeometry(.07, 16, 10).scale(1, 1, .5), M.iron, mix(EDGE[i], EDGE[i + 1], dx), yy, .17); }
  for (let y = Math.floor(y0 / PER) * PER + 3; y < y1; y += PER) for (const s of [-1, 1]) { if (y < y0 || y > y1) continue; add(new RoundedBoxGeometry(1.24, .42, .3, 3, .05), M.iron, s * (HALF - .55), y, .58); for (const k of [-.4, .4]) add(new THREE.SphereGeometry(.085, 18, 12), M.iron, s * (HALF - .55) + k, y, .75); }
}
// a loose beam with its own grain: a box whose vertices are bent and coloured
function beam(w, h, d, tone = 1, sd = 1, r = .08) { const g = new RoundedBoxGeometry(w, h, d, 6, r); const t = new THREE.BoxGeometry(w, h, d, Math.ceil(w * 22), Math.ceil(h * 22), Math.max(2, Math.ceil(d * 8))), p = t.attributes.position, col = new Float32Array(p.count * 3); g.dispose(); const long = w >= h;
  for (let i = 0; i < p.count; i++) { let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const u = long ? x : y, v = long ? y : x, n = fbm(v * 7 + sd * 9.7 + z * 3, u * .5 + sd, 1e6, 4), f = vn(v * 40 + sd, u * 2), ex = Math.min(w / 2 - Math.abs(x), 0.2), ey = Math.min(h / 2 - Math.abs(y), .2), ez = Math.min(d / 2 - Math.abs(z), .2), near = [ex, ey, ez].sort((a, b) => a - b); if (near[1] < r) { const c = (1 - near[1] / r) * r * .42; x -= Math.sign(x) * (ex < r ? c : 0); y -= Math.sign(y) * (ey < r ? c : 0); z -= Math.sign(z) * (ez < r ? c : 0); }
    const b = (n - .5) * .07; p.setXYZ(i, x, y + (Math.abs(y) > h / 2 - .02 ? b : 0), z + (z > d / 2 - .05 ? b + (f - .5) * .02 : 0)); const k = Math.max(.1, .5 + (n - .5) * 1.5 + (f - .5) * .3) * tone; col.set([.06 + .29 * k, .032 + .15 * k, .018 + .066 * k], i * 3); }
  t.setAttribute('color', new THREE.BufferAttribute(col, 3)); t.computeVertexNormals(); return t; }
const timber = () => P({ vertexColors: true, roughness: .7, clearcoat: .14, clearcoatRoughness: .5 });

// ---------- the top: roof, sign, lanterns ----------
function chain(x, y0, y1, z) { const n = Math.round((y0 - y1) / .24); for (let i = 0; i <= n; i++) add(new THREE.TorusGeometry(.11, .034, 10, 20).scale(.72, 1.25, 1), M.iron, x, mix(y0, y1, i / n), z, 0, i % 2 ? 1.57 : .25, 0); }
function lantern(x, y, z) {
  add(new THREE.CylinderGeometry(.05, .05, 1.5, 10).rotateZ(1.57), M.iron, x - Math.sign(x) * -.15, y + 1.95, z); chain(x, y + 1.9, y + 1.2, z); const g = new THREE.Group(); g.position.set(x, y, z); scene.add(g); const a = (geo, m, X, Y, Z, rx, ry, rz) => add(geo, m, X, Y, Z, rx, ry, rz, g);
  a(new THREE.ConeGeometry(.62, .46, 6), M.iron, 0, .92, 0); a(new THREE.CylinderGeometry(.6, .6, .07, 6), M.iron, 0, .68, 0); a(new THREE.CylinderGeometry(.58, .64, .13, 6), M.iron, 0, -.66, 0); a(new THREE.SphereGeometry(.09, 16, 12), M.iron, 0, 1.18, 0); a(new THREE.ConeGeometry(.18, .2, 6).rotateX(Math.PI), M.iron, 0, -.82, 0);
  for (let i = 0; i < 6; i++) { const t = i / 6 * 6.283; a(new THREE.CylinderGeometry(.035, .035, 1.3, 8), M.iron, Math.sin(t) * .53, 0, Math.cos(t) * .53); }
  a(new THREE.CylinderGeometry(.16, .18, .5, 20), M.candle, 0, -.36, 0); a(new THREE.SphereGeometry(.13, 18, 16).scale(.8, 1.9, .8), M.flame, 0, .16, 0); a(new THREE.CylinderGeometry(.4, .4, 1.2, 6, 1, true), P({ color: C('#ffca80'), emissive: C('#ff8a22'), emissiveIntensity: .9, roughness: .3, transparent: true, opacity: .22, side: THREE.DoubleSide }), 0, 0, 0);
}
function skull(x, y, z, s) { const g = new THREE.Group(); g.position.set(x, y, z); g.scale.setScalar(s); scene.add(g); const a = (geo, m, X, Y, Z, rx, ry, rz) => add(geo, m, X, Y, Z, rx, ry, rz, g);
  const cr = new THREE.SphereGeometry(.62, 48, 36), p = cr.attributes.position; for (let i = 0; i < p.count; i++) { let X = p.getX(i), Y = p.getY(i), Z = p.getZ(i); const brow = Math.exp(-Math.pow((Y + .02) / .1, 2)) * (Z > 0 ? .045 : 0); if (Y < -.15) X *= 1 - ss(-.15, -.6, Y) * .28; p.setXYZ(i, X, Y * (Y > 0 ? 1.06 : .9), Z * .92 + brow); } cr.computeVertexNormals(); a(cr, M.bone, 0, .2, 0);
  a(new RoundedBoxGeometry(.62, .46, .6, 4, .14), M.bone, 0, -.36, .16); for (const k of [-1, 1]) { a(new THREE.SphereGeometry(.185, 24, 18).scale(1, .92, .7), M.hole, k * .235, .06, .46, 0, 0, k * .2); a(new THREE.SphereGeometry(.16, 20, 14).scale(1.1, .6, .7), M.bone, k * .4, -.16, .36); }
  a(new THREE.ConeGeometry(.085, .2, 3), M.hole, 0, -.17, .53); for (let i = -2; i <= 2; i++) a(new RoundedBoxGeometry(.1, .2, .1, 3, .035), M.bone, i * .112, -.56, .44); a(new THREE.BoxGeometry(.56, .025, .1), M.hole, 0, -.48, .45); }
function sword(x, y, z, rz, s) { const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.z = rz; g.scale.setScalar(s); scene.add(g); const a = (geo, m, X, Y, Z, rx, ry, rr) => add(geo, m, X, Y, Z, rx, ry, rr, g);
  const b = new THREE.Shape(); b.moveTo(-.16, 0); b.lineTo(-.13, 2.7); b.lineTo(0, 3.15); b.lineTo(.13, 2.7); b.lineTo(.16, 0); b.closePath(); a(new THREE.ExtrudeGeometry(b, { depth: .02, bevelEnabled: true, bevelSize: .07, bevelThickness: .06, bevelSegments: 1 }), M.steel, 0, 0, -.01); a(new THREE.BoxGeometry(.05, 2.3, .16), M.steel, 0, 1.2, 0);
  a(new RoundedBoxGeometry(1.15, .17, .24, 4, .07), M.gold, 0, -.04, 0); for (const k of [-1, 1]) a(new THREE.SphereGeometry(.13, 18, 14), M.gold, k * .58, -.04, 0); a(new THREE.CylinderGeometry(.09, .1, .78, 18), M.grip, 0, -.5, 0); for (let i = 0; i < 6; i++) a(new THREE.TorusGeometry(.1, .018, 8, 22).rotateX(1.57), M.goldD, 0, -.2 - i * .12, 0); a(new THREE.SphereGeometry(.16, 24, 18), M.gold, 0, -.98, 0); a(new THREE.SphereGeometry(.08, 16, 12), M.ruby, 0, -.98, .12); }
async function head() {
  planks(-6.2, 2);
  // shingled eaves, two slopes meeting over the sign
  const tile = [0, 1, 2].map(i => beam(.92, .62, .1, [.34, .46, .6][i], 30 + i, .04)), tm = timber(), slope = .2; seed = 5;
  for (let r = 0; r < 5; r++) for (let i = -13; i <= 13; i++) { const x = i * .9 + (r % 2 ? .45 : 0); if (Math.abs(x) > 11.3 - r * .35) continue; const y = .62 + r * .46 + (11 - Math.abs(x)) * slope * .55; add(tile[Math.floor(rnd(3))], tm, x, y + rnd(-.03, .03), 2.1 - r * .42, -.5 + rnd(-.04, .04), 0, -Math.sign(x) * slope * .52 + rnd(-.03, .03)); }
  for (const s of [-1, 1]) add(beam(11.9, .5, .42, .75, 3 + s), tm, s * 5.75, 1.05, 1.95, 0, 0, -s * .108); add(beam(22, .7, .9, .7, 9), tm, 0, .1, .7);
  for (const s of [-1, 1]) add(beam(.4, 2.6, .4, .8, 12 + s), tm, s * 9.45, -.35, 1.2, -.75, 0, 0);
  // the sign
  for (const s of [-1, 1]) chain(s * 4.5, .7, -.75, 1.5); add(beam(11.4, 2.15, .34, .5, 5), tm, 0, -1.85, 1.45); for (const y of [-.86, -2.84]) add(beam(11.7, .24, .46, .95, 6 + y), tm, 0, y, 1.5); for (const s of [-1, 1]) { add(new RoundedBoxGeometry(.3, 2.3, .52, 3, .05), M.iron, s * 5.35, -1.85, 1.5); for (const y of [-1, -1.85, -2.7]) add(new THREE.SphereGeometry(.09, 18, 12), M.goldD, s * 5.35, y, 1.78); }
  const font = new Font(new TTFLoader().parse(await (await fetch('/sign.ttf')).arrayBuffer())), t = new TextGeometry('BOUNTY BOARD', { font, size: 1.06, depth: .16, curveSegments: 12, bevelEnabled: true, bevelSize: .035, bevelThickness: .05, bevelSegments: 4 }); t.computeBoundingBox(); const b = t.boundingBox, k = 9.7 / (b.max.x - b.min.x); t.translate(-(b.min.x + b.max.x) / 2, -(b.min.y + b.max.y) / 2, 0); t.scale(k, k, 1); add(t, M.gold, 0, -1.85, 1.64);
  // crossed swords and a skull over the ridge
  sword(1.5, .75, 2.75, .95, 1.0); sword(-1.5, .75, 2.75, -.95, 1.0); skull(0, 1.75, 2.95, 1.18);
  for (const s of [-1, 1]) lantern(s * 7.55, -2.35, 1.75);
}
function sack(x, y, z, s) { const pts = [[0, 0], [.62, .02], [.84, .22], [.86, .55], [.66, .92], [.34, 1.16], [.24, 1.28], [.34, 1.44], [.5, 1.6]].map(a => new THREE.Vector2(a[0], a[1])), g = new THREE.LatheGeometry(new THREE.SplineCurve(pts).getPoints(50), 72), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const X = p.getX(i), Y = p.getY(i), Z = p.getZ(i), a = Math.atan2(Z, X), f = 1 + Math.sin(a * 9 + Y * 2) * .05 * ss(.5, 1.3, Y) + (fbm(a * 2 + 9, Y * 3) - .5) * .14; p.setXYZ(i, X * f, Y, Z * f); } g.computeVertexNormals(); add(g, P({ color: C('#7a5a34'), roughness: .95, side: THREE.DoubleSide }), x, y, z).scale.setScalar(s); add(new THREE.TorusGeometry(.27 * s, .05 * s, 10, 40).rotateX(1.57), M.rope, x, y + 1.27 * s, z); }
const coin = (x, y, z, rx = 0, ry = 0, rz = 0) => { add(new THREE.CylinderGeometry(.24, .24, .05, 40), M.gold, x, y, z, rx, ry, rz); add(new THREE.TorusGeometry(.225, .022, 8, 40).rotateX(1.57), M.gold, x, y, z, rx, ry, rz); };
function foot() {
  planks(-3.4, 4.4); const tm = timber(); add(beam(22, .62, 1.9, .95, 17), tm, 0, -1.55, 1.1); add(beam(21.2, .5, .5, .7, 18), tm, 0, -2.1, .75); for (const s of [-1, 1]) add(beam(.5, 1.5, .5, .8, 22 + s), tm, s * 7.9, -2.35, .85);
  sack(-7.35, -1.26, 1.25, 1.12); sack(-5.75, -1.26, 1.35, .84); seed = 41; for (let i = 0; i < 26; i++) coin(rnd(-5.2, -2.9), -1.2 + (i % 4 ? 0 : .06), rnd(.9, 1.95), rnd(-.09, .09), rnd(6), rnd(-.09, .09)); for (let i = 0; i < 7; i++) coin(-4.35 + rnd(-.03, .03), -1.2 + i * .055, 1.15 + rnd(-.03, .03)); for (let i = 0; i < 4; i++) coin(-3.75, -1.2 + i * .055, 1.0);
  for (const [x, h] of [[6.1, 1.0], [6.75, .62], [5.55, .42]]) { add(new THREE.CylinderGeometry(.21, .24, h, 32), M.candle, x, -1.24 + h / 2, 1.35); add(new THREE.CylinderGeometry(.34, .4, .07, 32), M.candle, x, -1.2, 1.35); add(new THREE.CylinderGeometry(.014, .014, .14, 6), M.hole, x, -1.18 + h, 1.35); add(new THREE.SphereGeometry(.075, 16, 14).scale(.75, 2, .75), M.flame, x, -.98 + h, 1.35); }
  add(new THREE.CylinderGeometry(.2, .2, 1.9, 30).rotateZ(1.57), P({ color: C('#d9bf88'), roughness: .8 }), 8.1, -1.04, 1.3, 0, .25, 0); add(new THREE.TorusGeometry(.215, .035, 10, 30).rotateY(1.57), M.wax, 8.1, -1.04, 1.3, 0, .25, 0);
}

// ---------- parchments ----------
function sheet(cx, w, h, sd) {
  const nx = 220, ny = 290, g = new THREE.PlaneGeometry(w, h, nx, ny), p = g.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const u = p.getX(i) / w * 2, v = p.getY(i) / h * 2, ex = 1 - Math.abs(u), ey = 1 - Math.abs(v), e = Math.min(ex * w, ey * h) / 2, tear = (fbm(u * 5 + sd * 7, v * 6 + sd, 1e6, 4) - .5), tf = (vn(u * 30 + sd, v * 36) - .5);
    let x = p.getX(i) - Math.sign(u) * Math.max(0, 1 - ex * 9) * (.1 + tear * .34 + tf * .06), y = p.getY(i) - Math.sign(v) * Math.max(0, 1 - ey * 11) * (.1 + (fbm(u * 6 + 50 + sd, v * 5) - .5) * .4 + tf * .06), z = (fbm(u * 1.3 + sd * 3, v * 1.5 + sd, 1e6, 3) - .5) * .5;
    const c = (a, b, k) => { const d = Math.max(0, a * u + b * v - 1.28); z += d * d * k; return d; }; c(1, -1, sd % 2 ? 6.5 : 4); c(-1, -1, sd % 2 ? 3 : 6); c(1, 1, 1.2); c(-1, 1, 1.4); z += Math.sin(v * 3 + sd) * .05; z -= Math.exp(-(u * u * 10 + Math.pow((v - .9) * 3, 2))) * .16;
    p.setXYZ(i, x + cx, y, z); const st = fbm(u * 2.4 + sd * 11, v * 2.8, 1e6, 4), fib = vn(u * 60 + sd, v * 8), burn = ss(.34, 0, e + tear * .26), blot = ss(.62, .72, fbm(u * 1.8 + sd * 23, v * 2 + 9, 1e6, 3)), k = .98 - (st - .5) * .5 - (fib - .5) * .07 - blot * .1; col.set([.76 * k * (1 - burn * .62), .56 * k * (1 - burn * .76), .29 * k * (1 - burn * .86)], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals(); add(g, P({ vertexColors: true, roughness: .86, side: THREE.DoubleSide, sheen: .15 })); add(new THREE.SphereGeometry(.125, 26, 18).scale(1, 1, .62), M.iron, cx, h / 2 * .9, .2); add(new THREE.CylinderGeometry(.04, .05, .5, 12).rotateX(1.57), M.iron, cx, h / 2 * .9, -.05);
}
// ---------- the red wax seal on a bounty that has been paid out ----------
async function seal() {
  const n = 120, r0 = .95, sh = new THREE.Shape(); for (let i = 0; i <= n; i++) { const a = i / n * 6.283, r = r0 + (fbm(Math.cos(a) * 2 + 8, Math.sin(a) * 2 + 4) - .5) * .42; i ? sh.lineTo(Math.cos(a) * r, Math.sin(a) * r) : sh.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  const X = 0; add(new THREE.ExtrudeGeometry(sh, { depth: .1, bevelEnabled: true, bevelSize: .13, bevelThickness: .13, bevelSegments: 10 }), M.wax, X, 0, 0); add(new THREE.TorusGeometry(.78, .07, 16, 90), M.wax, X, 0, .21);
  const font = new Font(new TTFLoader().parse(await (await fetch('/sign.ttf')).arrayBuffer())), t = new TextGeometry('PAID', { font, size: .46, depth: .05, curveSegments: 10, bevelEnabled: true, bevelSize: .016, bevelThickness: .03, bevelSegments: 3 }); t.computeBoundingBox(); const b = t.boundingBox; t.translate(-(b.min.x + b.max.x) / 2, -(b.min.y + b.max.y) / 2, 0); add(t, M.wax, X, 0, .22, 0, 0, 0);
}

// ---------- the dagger stuck in a bounty that has been paid out: the point is at 0, 0 and the handle leans towards us ----------
function knife() {
  const g = new THREE.Group(); g.rotation.set(q('tilt', .72), 0, q('lean', -.62), 'ZXY'); scene.add(g); const a = (geo, m, X, Y, Z, rx, ry, rz) => add(geo, m, X, Y, Z, rx, ry, rz, g);
  const st = [[.36, .085, .05], [.9, .165, .09], [1.5, .225, .12], [2.1, .265, .14], [2.5, .285, .15], [2.7, .285, .15]], v = [], tri = (...p) => p.forEach(x => v.push(...x));   // [along, half width, half thickness]
  const ring = ([y, w, d]) => [[-w, y, 0], [-w * .66, y, d * .5], [0, y, d], [w * .66, y, d * .5], [w, y, 0], [0, y, -d]];   // a ridge down the middle and ground edges
  for (let i = 0; i + 1 < st.length; i++) { const A = ring(st[i]), B = ring(st[i + 1]); for (let k = 0; k < 6; k++) { const n = (k + 1) % 6; tri(A[k], A[n], B[n]); tri(A[k], B[n], B[k]); } }
  const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); b.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(v.length / 3 * 2), 2)); b.computeVertexNormals(); a(b, P({ color: C('#dfe4ec'), metalness: 1, roughness: .2, side: THREE.DoubleSide }));
  a(new RoundedBoxGeometry(1.2, .2, .3, 5, .09), M.gold, 0, 2.74, 0); for (const k of [-1, 1]) { a(new THREE.SphereGeometry(.16, 28, 20), M.gold, k * .64, 2.7, 0); a(new THREE.TorusGeometry(.15, .022, 10, 30).rotateY(1.57), M.goldD, k * .52, 2.73, 0); } a(new THREE.SphereGeometry(.13, 28, 20), M.ruby, 0, 2.75, .12); a(new THREE.TorusGeometry(.135, .03, 12, 34), M.goldD, 0, 2.75, .14);
  a(new THREE.CylinderGeometry(.155, .135, 1.2, 36), P({ color: C('#5a1d12'), roughness: .62, clearcoat: .25 }), 0, 3.42, 0); for (let i = 0; i < 13; i++) a(new THREE.TorusGeometry(.142 + i * .0015, .03, 10, 34).rotateX(1.57), P({ color: C(i % 2 ? '#3a1009' : '#6d2717'), roughness: .7 }), 0, 2.94 + i * .083, 0, .16, 0, 0);
  a(new THREE.CylinderGeometry(.2, .17, .12, 36), M.goldD, 0, 4.06, 0); a(new THREE.SphereGeometry(.21, 36, 26), M.gold, 0, 4.22, 0); a(new THREE.SphereGeometry(.1, 22, 16), M.ruby, 0, 4.39, 0);
}

// ---------- light, camera, rendering ----------
function sky() { const W = 1024, H = 512, d = new Float32Array(W * H * 4), su = q('su', .70), sv = q('sv', .79), sr = q('sr', .06), sp = q('sun', 20), am = q('amb', .55);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, t = y / H; let du = Math.abs(x / W - su); du = Math.min(du, 1 - du); const s = Math.exp(-(du * du * 2 + Math.pow(t - sv, 2)) / (sr * sr)) * sp, up = ss(.35, 1, t); d[i] = (.55 + up * .5) * am + s; d[i + 1] = (.46 + up * .5) * am + s * .82; d[i + 2] = (.44 + up * .62) * am + s * .56; d[i + 3] = 1; }
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat, THREE.FloatType); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.LinearSRGBColorSpace; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true; return t; }
async function shot(name, [cx, cy, w, h], res, n) {   // a window of w x h units seen from straight ahead with a very long lens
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
    if (j === 'head') { await head(); await shot('head', [0, -.8, 23, 9.6], res, n); }              // y from 4 down to -5.6
    if (j === 'mid') { planks(-PER - 4, 12); await shot('mid', [0, -PER / 2, 2 * HALF, PER], res, n); }   // y from 0 down to -8
    if (j === 'foot') { foot(); await shot('foot', [0, .4, 23, 7.2], res, n); }                       // y from 4 down to -3.2
    if (j === 'sheets') { for (let i = 0; i < 3; i++) sheet((i - 1) * 5.4, 4.6, 6.1, i + 1); await shot('sheets', [0, 0, 16.2, 6.8], res, n); }
    if (j === 'knife') { knife(); await shot('knife', [1.05, 1.5, 3.6, 3.6], res, n); }
    if (j === 'seal') { await seal(); await shot('seal', [0, 0, 2.8, 2.8], res, n); }
  }
  await log('DONE'); await fetch('/done');
})();
