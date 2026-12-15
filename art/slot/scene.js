import * as THREE from 'three/webgpu';
import { WebGPUPathTracer, TRANSMISSIVE_BACKGROUND_ENVIRONMENT } from 'three-gpu-pathtracer/webgpu';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import { TTFLoader } from 'three/examples/jsm/loaders/TTFLoader.js';
import { Font } from 'three/examples/jsm/loaders/FontLoader.js';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
const Q = new URLSearchParams(location.search), q = (k, d) => Q.has(k) ? +Q.get(k) : d, job = Q.get('job') || 'base', tag = Q.get('out') || job;
const log = m => fetch('/log', { method: 'POST', body: job + ': ' + m });
addEventListener('error', e => log('ERR ' + e.message)); addEventListener('unhandledrejection', e => log('REJ ' + (e.reason?.stack || e.reason)));

// ---------- the room: soft boxes reflected in the brass ----------
const CARD = q('card', job === 'icons' ? .75 : job === 'gems' ? .22 : job === 'chest' ? .32 : .3);
function room(k = 1) {
  const W = 1024, H = 512, d = new Float32Array(W * H * 4), box = (u, v, w, h, r, g, b, s = .012) => { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let du = Math.abs(x / W - (u + .5) % 1); du = Math.min(du, 1 - du); const dv = Math.abs(y / H - v), f = THREE.MathUtils.smoothstep(w / 2 - du, -s, s) * THREE.MathUtils.smoothstep(h / 2 - dv, -s, s), i = (y * W + x) * 4; d[i] += r * f; d[i + 1] += g * f; d[i + 2] += b * f; } };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, t = y / H; d[i] = .05 + .10 * t; d[i + 1] = .036 + .075 * t; d[i + 2] = .04 + .07 * t; d[i + 3] = 1; }
  // u: .25 = straight behind the camera (+z) after the rotation below; v: 1 = up
  box(.14, .74, .10, .20, 15 * k, 13.4 * k, 11.2 * k); box(.38, .70, .06, .30, 7 * k, 7.6 * k, 9 * k); box(.25, .93, .5, .05, 5 * k, 4.6 * k, 4 * k); box(.25, .40, .34, .05, 1.5 * k, 1.1 * k, .8 * k); box(.01, .55, .03, .5, 5 * k, 3.4 * k, 2 * k); box(.49, .55, .03, .5, 3 * k, 3.6 * k, 5 * k);
  // a broad, graded card behind the camera, so brass that faces you has something to reflect
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const du = Math.abs(x / W - .75) / .15, dv = (y / H - .52) / .2, i = (y * W + x) * 4, f = Math.exp(-du * du * 1.2 - dv * dv) * (.75 + .65 * Math.sin((y / H - .5) * 34 + (x / W - .75) * 16)) * k * CARD; d[i] += 2.3 * f; d[i + 1] += 2.05 * f; d[i + 2] += 1.7 * f; }
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat, THREE.FloatType); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.LinearSRGBColorSpace; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true; return t;
}
const P = o => new THREE.MeshPhysicalMaterial(o), C = h => new THREE.Color(h);
const M = {
  brass: P({ color: C('#e0a33c'), metalness: 1, roughness: .2 }), brassD: P({ color: C('#a8701f'), metalness: 1, roughness: .34 }), satin: P({ color: C('#d9a24a'), metalness: 1, roughness: .42 }),
  lacq: P({ color: C('#4d0007'), roughness: .5, specularIntensity: .4, clearcoat: 1, clearcoatRoughness: .05 }), lacqD: P({ color: C('#23040a'), roughness: .4, clearcoat: 1, clearcoatRoughness: .06 }), black: P({ color: C('#08070a'), roughness: .25, clearcoat: 1, clearcoatRoughness: .04 }),
  steel: P({ color: C('#cfd3da'), metalness: 1, roughness: .16 }), red: P({ color: C('#a50512'), roughness: .25, clearcoat: 1, clearcoatRoughness: .02 }), reel: P({ color: C('#191322'), roughness: .42, sheen: .2 }), inner: P({ color: C('#050405'), roughness: .9 }),
  ruby: P({ color: C('#d40018'), metalness: .55, roughness: .06, clearcoat: 1, clearcoatRoughness: .02, flatShading: true }),
};
const lit = (on, col, k, off) => on ? P({ color: C('#000'), emissive: C(col), emissiveIntensity: k, roughness: .3 }) : off;
const scene = new THREE.Scene(), add = (g, m, x = 0, y = 0, z = 0, par = scene) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); par.add(o); return o; };
const rr = (w, h, r, S = THREE.Shape) => { const s = new S(), x = -w / 2, y = -h / 2; s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0); s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2); s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI); s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5); return s; };
const ext = (s, depth, b = .06, seg = 5) => { const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: seg, curveSegments: 40 }); g.translate(0, 0, b); return toCreasedNormals(g, .6); };
const frame = (w, h, t, r, depth, m, x, y, z, b = .06) => { const s = rr(w + 2 * t, h + 2 * t, r + t); s.holes.push(rr(w, h, r, THREE.Path)); return add(ext(s, depth, b, 6), m, x, y, z); };

// ---------- the cabinet ----------
export const WX = 2.06, WY = 5.1, WW = 3.4, WH = 2.9, HALF = 4.95, SH = 7.3, AR = 2.5;   // windows, half width, shoulder height, arch height
const sil = (o, S = THREE.Shape) => { const s = new S(), w = HALF - o, y0 = .55 + o, n = 64; s.moveTo(-w, y0); s.lineTo(w, y0); s.lineTo(w, SH); for (let i = 1; i < n; i++) { const a = Math.PI * i / n; s.lineTo(Math.cos(a) * w, SH + Math.pow(Math.sin(a), .86) * (AR - o)); } s.lineTo(-w, SH); s.closePath(); return s; };
const onSil = (o, k) => { const p = []; const w = HALF - o; for (let i = 0; i <= 40; i++) p.push(new THREE.Vector2(-w, .9 + (SH - .9) * i / 40)); for (let i = 1; i < 120; i++) { const a = Math.PI * (1 - i / 120); p.push(new THREE.Vector2(Math.cos(a) * w, SH + Math.pow(Math.sin(a), .86) * (AR - o))); } for (let i = 0; i <= 40; i++) p.push(new THREE.Vector2(w, SH - (SH - .9) * i / 40)); const c = new THREE.SplineCurve(p); return c.getSpacedPoints(k - 1); };
function svgShapes(txt) { const d = new SVGLoader().parse(txt), out = []; d.paths.slice(1).forEach(p => out.push(...SVGLoader.createShapes(p))); return out; }
async function icon(name, size, depth, bev) { const g = new THREE.ExtrudeGeometry(svgShapes(await (await fetch('/svg/' + name + '.svg')).text()), { depth: depth / size * 512, bevelEnabled: true, bevelSize: bev / size * 512 * .6, bevelThickness: bev / size * 512, bevelSegments: 5, curveSegments: 14 }); g.computeBoundingBox(); const b = g.boundingBox; g.translate(-(b.min.x + b.max.x) / 2, -(b.min.y + b.max.y) / 2, 0); g.scale(size / 512, -size / 512, size / 512); for (let i = 0, p = g.attributes.position, u = g.attributes.uv; i < p.count; i += 3) for (const a of [p, u]) { const k = a.itemSize; for (let c = 0; c < k; c++) { const t = a.array[(i + 1) * k + c]; a.array[(i + 1) * k + c] = a.array[(i + 2) * k + c]; a.array[(i + 2) * k + c] = t; } } return toCreasedNormals(g, .7); }

async function cabinet() {
  const on = k => job === k, body = sil(.1); for (const s of [-1, 1]) { const h = new THREE.Path(rr(WW, WH, .22).getPoints(12).map(p => new THREE.Vector2(p.x + s * WX, p.y + WY))); body.holes.push(h); }
  add(ext(body, .5, .05), M.lacq, 0, 0, -.6); add(new THREE.BoxGeometry(2 * HALF - .3, SH, .1), M.inner, 0, SH / 2 + .5, -6);
  for (const x of [-HALF + .2, HALF - .2, 0]) add(new THREE.BoxGeometry(.2, WH + 1.4, 5.4), M.inner, x, WY, -3.3); for (const y of [WY - WH / 2 - .5, WY + WH / 2 + .5]) add(new THREE.BoxGeometry(2 * HALF - .4, .3, 5.4), M.inner, 0, y, -3.3);
  // the marquee rim with its bulbs
  const rim = (a, b, depth, m, z, bv) => { const s = sil(a); s.holes.push(sil(b, THREE.Path)); return add(ext(s, depth, bv, 6), m, 0, 0, z); };
  rim(.0, .16, .42, M.brass, -.1, .07); rim(.2, .56, .06, M.lacqD, -.06, .03); rim(.58, .70, .36, M.brass, -.1, .06);
  onSil(.385, 34).forEach((p, i) => { const set = i % 3, l = on('bulb' + set); add(new THREE.CylinderGeometry(.15, .17, .1, 28).rotateX(Math.PI / 2), M.brass, p.x, p.y, .08); add(new THREE.SphereGeometry(.125, 28, 20), lit(l, '#ffb648', 26, P({ color: C('#f3d9a0'), roughness: .12, clearcoat: 1 })), p.x, p.y, .17); });
  // plinth
  add(ext(rr(2 * HALF + .7, .42, .08), 1.5, .07), M.brass, 0, .24, -.9); add(ext(rr(2 * HALF + .3, .28, .06), 1.2, .05), M.brassD, 0, .58, -.8);
  // windows: stepped brass bezels with a light tube between the steps
  for (const s of [-1, 1]) { const x = s * WX; frame(WW + .34, WH + .34, .13, .34, .34, M.brass, x, WY, -.08, .06); frame(WW, WH, .07, .22, .14, M.brass, x, WY, -.1, .04);
    const pts = rr(WW + .24, WH + .24, .3).getPoints(24).map(p => new THREE.Vector3(p.x, p.y, 0)); add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true, 'catmullrom', .1), 260, .07, 14, true), lit(on('neon' + (s < 0 ? 0 : 1)), '#ffffff', 16, P({ color: C('#d8d2c6'), roughness: .15, clearcoat: 1 })), x, WY, .14);
    const reel = add(new THREE.CylinderGeometry(2.6, 2.6, WW + .1, 160, 1).rotateZ(Math.PI / 2), M.reel, x, WY, -3.05); reel.name = 'reel';
    if (!on('neon0') && !on('neon1') && !job.startsWith('b')) 0; }
  // a lamp above the reels
  if (job === 'base' || job === 'lever') add(new THREE.BoxGeometry(2 * HALF - 1, .04, .3), P({ color: C('#000'), emissive: C('#ffdca8'), emissiveIntensity: 7 }), 0, WY + WH / 2 + .28, -.75);
  // sign
  const font = new Font(await new Promise((r, j) => new TTFLoader().load('/sign.ttf', r, undefined, j)));
  const text = (t, size, depth, y, m, bv = .035) => { const g = new TextGeometry(t, { font, size, depth, curveSegments: 14, bevelEnabled: true, bevelSize: bv * .7, bevelThickness: bv, bevelSegments: 5 }); g.computeBoundingBox(); g.translate(-(g.boundingBox.min.x + g.boundingBox.max.x) / 2, 0, 0); return add(toCreasedNormals(g, .6), m, 0, y, -.04); };
  text('THE', .4, .08, 8.42, M.brass, .025); text('GILDED GAMBLE', .615, .16, 7.46, M.brass);
  for (const s of [-1, 1]) add(ext(rr(1.5, .05, .02), .05, .02), M.brass, s * 1.6, 8.56, -.04);
  add(ext(rr(8.1, .07, .03), .06, .025), M.brass, 0, 7.08, -.04);
  // credit window and button deck
  frame(3.3, .5, .09, .1, .22, M.brass, 0, 2.95, -.08, .05); add(ext(rr(3.3, .5, .1), .02, .01), M.black, 0, 2.95, .0);
  for (const s of [-1, 1]) { for (let i = 0; i < 9; i++) for (let j = 0; j < 3; j++) add(new THREE.SphereGeometry(.05, 16, 12), M.brass, s * (2.12 + i * .22), 2.75 + j * .2, .0); }
  for (const s of [-1, 1]) { const x = s * 2.06; frame(3.6, .84, .12, .2, .3, M.brass, x, 1.92, -.08, .06);
    add(ext(rr(3.48, .72, .17), .2, .09, 8), lit(on('btn' + (s < 0 ? 0 : 1)), s < 0 ? '#2fd010' : '#ffa00c', 1.5, P({ color: C(s < 0 ? '#10240c' : '#33230a'), roughness: .16, clearcoat: 1, clearcoatRoughness: .03 })), x, 1.92, -.07); }
  // crest: a shield over crossed swords, with a ruby
  const g = new THREE.Group(); g.position.set(0, SH + AR + .42, .02); g.scale.setScalar(1.12); scene.add(g); const sw = await icon('broadsword', 2.75, .1, .05);
  for (const s of [-1, 1]) { const o = add(sw, s < 0 ? M.steel : M.steel, 0, .12, -1.1 - (s > 0 ? .16 : 0), g); if (s > 0) o.scale.x = -1; }
  add(ext(shield(1.0), .12, .08, 6), M.brass, 0, .0, 0, g); add(ext(shield(.78), .06, .05, 5), M.lacq, 0, .0, .24, g); add(gem('oval', .3), M.ruby, 0, .06, .42, g);
}
function shield(k) { const s = new THREE.Shape(); s.moveTo(0, .72 * k); s.quadraticCurveTo(.3 * k, .62 * k, .6 * k, .66 * k); s.quadraticCurveTo(.68 * k, -.2 * k, 0, -.78 * k); s.quadraticCurveTo(-.68 * k, -.2 * k, -.6 * k, .66 * k); s.quadraticCurveTo(-.3 * k, .62 * k, 0, .72 * k); return s; }
// a faceted gem facing +z: rings of points from table to culet
function gem(cut, R) {
  const N = { round: 16, oval: 16, emerald: 8, hex: 6, kite: 4, tri: 3, star: 10, rough: 7 }[cut], prof = { round: [[.56, .34], [.8, .24], [1, .02], [1, -.04], [.5, -.46]], oval: [[.56, .3], [.8, .2], [1, .02], [1, -.04], [.5, -.4]], emerald: [[.62, .3], [.82, .2], [1, .02], [1, -.06], [.7, -.3], [.4, -.46]], hex: [[.55, .34], [1, .02], [1, -.06], [.5, -.46]], kite: [[.46, .34], [1, .02], [1, -.05]], tri: [[.5, .32], [1, .02], [1, -.05], [.45, -.4]], star: [[.45, .3], [1, .02], [1, -.05]], rough: [[.5, .36], [.86, .24], [1, -.06], [.6, -.42]] }[cut];
  const pt = (r, z, i, o) => { const a = (i + o) / N * 6.2832 + (cut === 'emerald' ? Math.PI / 8 : cut === 'kite' || cut === 'hex' || cut === 'tri' || cut === 'star' ? Math.PI / 2 : 0); let x = Math.cos(a) * r, y = Math.sin(a) * r; if (cut === 'oval') y *= 1.22; if (cut === 'emerald') { x *= .86; y *= 1.16; } if (cut === 'kite') { x *= .78; y *= y < 0 ? 1.28 : 1; } if (cut === 'star' && i % 2) { x *= .5; y *= .5; } if (cut === 'rough') { const j = Math.sin(i * 12.9 + z * 7) * .14; x *= 1 + j; y *= 1 - j; } return new THREE.Vector3(x * R, y * R, z * R); };
  const ring = prof.map(([r, z], k) => Array.from({ length: N }, (_, i) => pt(r, z, i, cut === 'round' || cut === 'oval' ? (k % 2 ? .5 : 0) : 0))), v = [], tri = (a, b, c) => v.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z), top = new THREE.Vector3(0, 0, prof[0][1] * R), bot = new THREE.Vector3(0, 0, (cut === 'rough' ? -.5 : -.66) * R);
  for (let i = 0; i < N; i++) { const j = (i + 1) % N; tri(top, ring[0][i], ring[0][j]); for (let k = 0; k < ring.length - 1; k++) { const a = ring[k], b = ring[k + 1], s = cut === 'round' || cut === 'oval'; if (s && k % 2) { tri(a[i], b[j], a[j]); tri(a[i], b[i], b[j]); const x = v.length; v.length = x - 18; tri(a[i], b[j], a[j]); tri(a[i], b[i], b[j]); } else { tri(a[i], b[i], b[j]); tri(a[i], b[j], a[j]); } } const l = ring.at(-1); tri(l[i], bot, l[j]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(v.length / 3 * 2), 2)); return g;
}
// ---------- the lever: a = 0 at rest, 1 pulled down ----------
function lever(a) {
  const g = new THREE.Group(); g.position.set(HALF + .78, 3.3, -.9); scene.add(g);
  add(new THREE.CylinderGeometry(.62, .62, .5, 60).rotateZ(Math.PI / 2), M.brass, -.5, 0, 0, g); add(new THREE.CylinderGeometry(.48, .55, .34, 60).rotateZ(Math.PI / 2), M.brassD, -.12, 0, 0, g); add(new THREE.SphereGeometry(.36, 48, 32), M.brass, .08, 0, 0, g);
  const arm = new THREE.Group(); arm.position.x = .08; arm.rotation.x = THREE.MathUtils.lerp(-.12, 1.95, a); g.add(arm);
  add(new THREE.CylinderGeometry(.095, .15, 3.5, 40), M.steel, 0, 1.9, 0, arm); add(new THREE.CylinderGeometry(.2, .2, .22, 40), M.brass, 0, 3.5, 0, arm); add(new THREE.SphereGeometry(.5, 64, 48), M.red, 0, 3.98, 0, arm);
}

// ---------- the loot chest: one finish per rarity, a = lid angle in degrees, k = how much light is inside ----------
function grain(base, dark, light, seed) {   // painted wood: long streaks with a few knots
  let r = seed * 9301 + 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647, c = document.createElement('canvas'); c.width = 1024; c.height = 512; const x = c.getContext('2d'); x.fillStyle = base; x.fillRect(0, 0, 1024, 512);
  const kn = Array.from({ length: 5 }, () => [rnd() * 1024, rnd() * 512, 10 + rnd() * 16]);
  for (let i = 0; i < 900; i++) { const y0 = rnd() * 512, w = .5 + rnd() * 2.2; x.strokeStyle = rnd() < .62 ? dark : light; x.globalAlpha = .06 + rnd() * .22; x.lineWidth = w; x.beginPath(); const ph = rnd() * 6, am = 1 + rnd() * 4; for (let u = 0; u <= 1024; u += 16) { let y = y0 + Math.sin(u / 130 + ph) * am; for (const [kx, ky, kr] of kn) { const d = Math.hypot((u - kx) / 2.4, y - ky); y += Math.sign(y - ky || 1) * kr * Math.exp(-d * d / (kr * kr * 2)); } u ? x.lineTo(u, y) : x.moveTo(u, y); } x.stroke(); }
  for (const [kx, ky, kr] of kn) for (let j = 4; j > 0; j--) { x.globalAlpha = .3; x.fillStyle = dark; x.beginPath(); x.ellipse(kx, ky, kr * .3 * j, kr * .16 * j, 0, 0, 7); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
const metal = (c, r) => P({ color: C(c), metalness: 1, roughness: r }), paint = c => P({ color: C(c), roughness: .42, clearcoat: 1, clearcoatRoughness: .06, specularIntensity: .5 });
const FIN = {
  common: { wood: () => P({ map: grain('#6d6257', '#2d2620', '#a59a8c', 3), roughness: .82 }), band: metal('#5b5f66', .44), trim: metal('#7b8088', .36), cut: 'rough', col: '#8f9298', light: '#fff0d8' },
  uncommon: { wood: () => P({ map: grain('#7a4a22', '#33190a', '#b87a42', 5), roughness: .55, clearcoat: .35, clearcoatRoughness: .3 }), band: metal('#b9c2bd', .28), trim: metal('#d8e0da', .2), cut: 'emerald', col: '#16e04a', light: '#2cff18' },
  rare: { wood: () => P({ map: grain('#1c3f86', '#0a1638', '#3f74cf', 8), roughness: .45, clearcoat: .9, clearcoatRoughness: .1 }), band: metal('#cfd6e2', .2), trim: metal('#eef3fb', .14), cut: 'round', col: '#2b7bff', light: '#1a7dff' },
  epic: { wood: () => paint('#2c0a52'), band: metal('#d9a24a', .26), trim: metal('#f0c063', .17), cut: 'kite', col: '#b04cff', light: '#a23cff', stud: 1 },
  legendary: { wood: () => paint('#a84a00'), band: metal('#e6a431', .2), trim: metal('#ffc85a', .13), cut: 'hex', col: '#ff6a00', light: '#ff7a0a', stud: 1, crown: 1 },
  radiant: { wood: () => paint('#e9e6e0'), band: metal('#e8c98a', .16), trim: metal('#f4f4f8', .08), cut: 'star', col: '#ffffff', light: '#ffffff', stud: 1, crown: 1 },
  mystique: { wood: () => paint('#0b0508'), band: metal('#4a0c14', .26), trim: metal('#d01424', .16), cut: 'oval', col: '#f00014', light: '#ff0c10', stud: 1, crown: 1, spikes: 1 },
};
function chest(kind, a, k) {
  const F = FIN[kind], wood = F.wood(), W = 4.1, D = 2.6, H = 1.75, root = new THREE.Group(); root.rotation.y = -.5; scene.add(root);
  let sd = 1; const uvs = g => { const p = g.attributes.position, n = g.attributes.normal, u = new Float32Array(p.count * 2), o = (sd = (sd * 16807) % 2147483647) / 2147483647; for (let i = 0; i < p.count; i++) { const ax = Math.abs(n.getX(i)) > .7; u[i * 2] = (ax ? p.getZ(i) : p.getX(i)) / 5 + o; u[i * 2 + 1] = (Math.abs(n.getY(i)) > .8 ? p.getZ(i) : p.getY(i)) / 2.6 + o * 3.7; } g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); return g; };
  const bx = (w, h, d, m, x, y, z, par = root, r = .045) => add(uvs(new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2.1, h / 2.1, d / 2.1))), m, x, y, z, par), riv = (x, y, z, par = root, r = .07) => { const o = add(new THREE.SphereGeometry(r, 20, 14), F.trim, x, y, z, par); return o; };
  // body: planks, inside, rims, bands, corner irons and feet
  for (let i = 0; i < 3; i++) { const y = .32 + i * .5; for (const s of [-1, 1]) { bx(W, .48, .16, wood, 0, y, s * (D / 2 - .08)); bx(.16, .48, D - .1, wood, s * (W / 2 - .08), y, 0); } }
  bx(W - .1, .16, D - .1, M.inner, 0, .12, 0); for (const s of [-1, 1]) { bx(W + .12, .17, .3, F.band, 0, .1, s * (D / 2 - .08)); bx(.3, .17, D + .12, F.band, s * (W / 2 - .08), .1, 0); bx(W + .1, .15, .24, F.band, 0, H - .1, s * (D / 2 - .07)); bx(.24, .15, D + .1, F.band, s * (W / 2 - .07), H - .1, 0); }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { bx(.42, H - .22, .12, F.band, sx * (W / 2 - .16), H / 2, sz * (D / 2 + .03)); bx(.12, H - .22, .42, F.band, sx * (W / 2 + .03), H / 2, sz * (D / 2 - .16)); for (const y of [.42, .87, 1.32]) { riv(sx * (W / 2 - .18), y, sz * (D / 2 + .09)); riv(sx * (W / 2 + .09), y, sz * (D / 2 - .18)); } const f = add(new THREE.SphereGeometry(.25, 36, 24), F.trim, sx * (W / 2 - .14), -.07, sz * (D / 2 - .14), root); f.scale.y = .72; }
  for (const x of [-.98, .98]) { bx(.36, H - .26, .1, F.band, x, H / 2, D / 2 + .03); for (const y of [.42, .87, 1.32]) riv(x, y, D / 2 + .08); }
  // light and gold inside
  if (k > 0) add(new THREE.BoxGeometry(W - .4, .03, D - .4), P({ color: C('#000'), emissive: C(F.light), emissiveIntensity: k }), 0, H - .42, 0, root);
  if (a > 12) { let r = 77; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647, coin = new THREE.CylinderGeometry(.2, .2, .045, 30), gold = metal('#f2b63c', .2); for (let i = 0; i < 230; i++) { const x = (rnd() - .5) * (W - .75), z = (rnd() - .5) * (D - .75), t = 1 - (x / (W / 2)) ** 2 * .75 - (z / (D / 2)) ** 2 * .6, o = add(coin, gold, x, H - .4 + Math.max(0, t) * .5 * rnd() ** .4, z, root); o.rotation.set((rnd() - .5) * 1.5, rnd() * 6, (rnd() - .5) * 1.5); } }
  // lid, hinged at the back
  const lid = new THREE.Group(); lid.position.set(0, H, -D / 2); lid.rotation.x = -a * Math.PI / 180; root.add(lid); const RY = 1.12, N = 8, el = (r, t) => new THREE.Vector2(Math.cos(t) * (D / 2 + r), Math.sin(t) * (RY + r));
  const arc = (r0, r1, t0, t1, w, m, x, b = .02) => { const s = new THREE.Shape(), n = 14, pts = []; for (let i = 0; i <= n; i++) pts.push(el(r1, t0 + (t1 - t0) * i / n)); for (let i = n; i >= 0; i--) pts.push(el(r0, t0 + (t1 - t0) * i / n)); s.setFromPoints(pts); let g = new THREE.ExtrudeGeometry(s, { depth: w - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 3, curveSegments: 12 }); g.translate(0, 0, -(w - 2 * b) / 2); g.rotateY(Math.PI / 2); g.scale(1, 1, -1); const ix = g.attributes.position; for (let i = 0; i < ix.count; i += 3) for (let c = 0; c < 3; c++) { const q = ix.array[(i + 1) * 3 + c]; ix.array[(i + 1) * 3 + c] = ix.array[(i + 2) * 3 + c]; ix.array[(i + 2) * 3 + c] = q; } g.deleteAttribute('normal'); g.computeVertexNormals(); return add(uvs(toCreasedNormals(g, .6)), m, x, 0, D / 2, lid); };
  for (let i = 0; i < N; i++) arc(-.17, 0, Math.PI * i / N + .012, Math.PI * (i + 1) / N - .012, W - .12, wood, 0, .025);
  for (const s of [-1, 1]) { const e = new THREE.Shape(); e.setFromPoints(Array.from({ length: 41 }, (_, i) => el(-.1, Math.PI * i / 40))); const g = ext(e, .1, .02, 3); g.rotateY(Math.PI / 2); add(uvs(g), wood, s > 0 ? W / 2 - .2 : -W / 2 + .06, 0, D / 2, lid); arc(-.06, .09, 0, Math.PI, .36, F.band, s * (W / 2 - .13), .03); arc(-.02, .07, 0, Math.PI, .34, F.band, s * .98, .025);
    for (const x of [s * (W / 2 - .13), s * .98]) for (let i = 1; i < 8; i++) { const p = el(Math.abs(x) > 1.5 ? .1 : .08, Math.PI * i / 8); riv(x, p.y, D / 2 + p.x, lid); } bx(.22, .16, D + .08, F.band, s * (W / 2 - .06), .06, D / 2, lid); bx(W + .1, .16, .22, F.band, 0, .06, D / 2 + s * (D / 2 - .06), lid); }
  if (F.stud) for (let i = 1; i < 8; i++) for (const x of [-.45, 0, .45, 1.45, -1.45]) if (!(Math.abs(x) < .5 && i < 3)) { const p = el(.0, Math.PI * (i + .0) / 8), o = add(new THREE.SphereGeometry(.05, 16, 12), F.trim, x, p.y, D / 2 + p.x, lid); }
  if (F.crown) { arc(.0, .13, .5, Math.PI - .5, .2, F.trim, 0, .04); }
  if (F.spikes) { for (const s of [-1, 1]) for (let i = 1; i < 8; i++) { const t = Math.PI * i / 8, p = el(.32, t), o = add(new THREE.ConeGeometry(.1, .5, 24), F.trim, s * (W / 2 - .13), p.y, D / 2 + p.x, lid); o.rotation.x = Math.PI / 2 - t; } }
  // lock: plate on the body, hasp with the rarity's stone on the lid
  add(ext(shield(.78), .1, .05, 5), F.trim, 0, 1.12, D / 2 + .05, root); add(new THREE.SphereGeometry(.085, 24, 16), M.inner, 0, .98, D / 2 + .22, root); bx(.07, .22, .05, M.inner, 0, .86, D / 2 + .205, root, .01);
  const hz = D + .03; add(ext(rr(1.0, 1.06, .3), .12, .05, 5), F.trim, 0, .2, hz, lid); add(ext(rr(.8, .86, .22), .03, .02, 4), F.band, 0, .2, hz + .17, lid);
  const gm = add(gem(F.cut, F.cut === 'star' ? .42 : .34), F.cut === 'rough' ? P({ color: C('#767a82'), roughness: .5 }) : P({ color: C(F.col), metalness: F.cut === 'star' ? .9 : .5, roughness: .07, clearcoat: 1, clearcoatRoughness: .02, flatShading: true, emissive: C(F.col), emissiveIntensity: F.cut === 'star' ? .12 : .1 }), 0, .2, hz + .3, lid);
}
// ---------- the forge: anvil on a stump, a hammer on its own layer, and the molten ingot ----------
const IX = .6, ITOP = 1.62 + .2, PIV = [3.0, 2.68 + .12], HL = 2.5, PHI0 = Math.atan2(.4, 2.4);
function rings() { const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d'); x.fillStyle = '#b08355'; x.fillRect(0, 0, 512, 512); for (let r = 250; r > 4; r -= 5 + Math.random() * 9) { x.strokeStyle = Math.random() < .5 ? '#6e4a2b' : '#8a6038'; x.globalAlpha = .5; x.lineWidth = 1.5 + Math.random() * 2; x.beginPath(); for (let a = 0; a <= 6.3; a += .05) { const q = r * (1 + Math.sin(a * 3 + r) * .02); x.lineTo(256 + Math.cos(a) * q, 256 + Math.sin(a) * q); } x.stroke(); }
  x.globalAlpha = .8; x.strokeStyle = '#3a2412'; x.lineWidth = 3; for (let i = 0; i < 5; i++) { const a = Math.random() * 6.3; x.beginPath(); x.moveTo(256 + Math.cos(a) * 250, 256 + Math.sin(a) * 250); x.lineTo(256 + Math.cos(a) * (120 + Math.random() * 90), 256 + Math.sin(a) * (120 + Math.random() * 90)); x.stroke(); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
function anvil() {
  const g = new THREE.Group(); g.rotation.y = -.42; scene.add(g); const steel = P({ color: C('#6a6f7a'), metalness: 1, roughness: .36 }), face = P({ color: C('#c9ced8'), metalness: 1, roughness: .13 }), rb = (x0, x1, y0, y1, z, m, r = .06) => add(new RoundedBoxGeometry(x1 - x0, y1 - y0, 2 * z, 5, r), m, (x0 + x1) / 2, (y0 + y1) / 2, 0, g);
  // stump with an iron band
  const bark = P({ map: grain('#4a3020', '#1c110a', '#6d4a30', 11), roughness: .9 }); const st = add(new THREE.CylinderGeometry(1.62, 1.75, 1.2, 64, 1, true), bark, .55, -.6, 0, g); st.geometry.attributes.uv.array.forEach((v, i, a) => { if (i % 2 === 0) a[i] = v * 3; });
  add(new THREE.CircleGeometry(1.62, 64).rotateX(-Math.PI / 2), P({ map: rings(), roughness: .8 }), .55, 0, 0, g); add(new THREE.CylinderGeometry(1.66, 1.68, .16, 64, 1, true), metal('#3b3d42', .5), .55, -.32, 0, g);
  // base, waist, block, face, horn
  rb(-.95, 1.95, 0, .34, .78, steel, .08);
  const w = new THREE.Shape(); w.moveTo(-.7, .3); w.lineTo(1.6, .3); w.bezierCurveTo(1.2, .5, 1.05, .8, 1.15, 1.08); w.lineTo(-.15, 1.08); w.bezierCurveTo(-.05, .8, -.3, .5, -.7, .3); const wg = ext(w, .86, .05, 4); wg.translate(0, 0, -.48); add(wg, steel, 0, 0, 0, g);
  rb(-.45, 1.72, 1.05, 1.62, .56, steel, .07); rb(-.38, 1.66, 1.6, 1.64, .5, face, .015); add(new THREE.BoxGeometry(.2, .04, .2), M.inner, 1.42, 1.64, 0, g); add(new THREE.CylinderGeometry(.06, .06, .04, 20), M.inner, 1.12, 1.64, 0, g);
  const pts = []; for (let i = 0; i <= 40; i++) { const t = i / 40; pts.push(new THREE.Vector2(.05 + .27 * Math.pow(1 - t, 1.1), t * 1.6)); } const hg = new THREE.LatheGeometry(pts, 48); const p = hg.attributes.position; for (let i = 0; i < p.count; i++) { const t = p.getY(i) / 1.6; p.setZ(i, p.getZ(i) * 1.05); p.setX(i, p.getX(i) + .16 * t * t); } hg.computeVertexNormals(); hg.rotateZ(Math.PI / 2); add(hg, steel, -.44, 1.32, 0, g);
  add(new THREE.SphereGeometry(1.4, 24, 16), P({ color: C('#000'), emissive: C('#ff5a10'), emissiveIntensity: 6 }), -7.5, .6, -3.5, scene);
  return g;
}
function ingot(g) { const c = document.createElement('canvas'); c.width = 512; c.height = 256; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 512, 256); x.strokeStyle = '#2a1204'; for (let i = 0; i < 46; i++) { x.globalAlpha = .45 + Math.random() * .5; x.lineWidth = 2 + Math.random() * 5; x.beginPath(); let px = Math.random() * 512, py = Math.random() * 256; x.moveTo(px, py); for (let j = 0; j < 6; j++) { px += (Math.random() - .5) * 70; py += (Math.random() - .5) * 40; x.lineTo(px, py); } x.stroke(); } const t = new THREE.CanvasTexture(c);
  const m = P({ color: C('#000'), emissive: C('#fff4e0'), emissiveMap: t, emissiveIntensity: 1.15, roughness: .25, clearcoat: 1 }); return add(new RoundedBoxGeometry(1.0, .2, .56, 5, .08), m, IX, 1.62 + .1, 0, g); }
function hammer(f, g) {   // f: 0 raised .. 1 striking
  const h = new THREE.Group(); h.position.set(PIV[0], PIV[1], 0); h.rotation.z = PHI0 - (1 - f) * 1.15; g.add(h); const wood = P({ map: grain('#7a4a22', '#33190a', '#b87a42', 21), roughness: .6 });
  add(new THREE.CylinderGeometry(.09, .12, HL + .35, 32).rotateZ(Math.PI / 2), wood, -HL / 2 + .1, 0, 0, h); add(new THREE.CylinderGeometry(.14, .14, .5, 32).rotateZ(Math.PI / 2), P({ color: C('#2a160c'), roughness: .7 }), .1, 0, 0, h);
  add(new RoundedBoxGeometry(.46, .95, .46, 5, .07), P({ color: C('#5b6069'), metalness: 1, roughness: .32 }), -HL, 0, 0, h); add(new THREE.CylinderGeometry(.2, .2, .05, 32), P({ color: C('#d6dbe4'), metalness: 1, roughness: .12 }), -HL, -.48, 0, h); add(new THREE.BoxGeometry(.5, .14, .5), metal('#2e3138', .4), -HL, .2, 0, h);
}
const ANG = [0, 3, 6, 11, 22, 40, 62, 84, 102, 113, 110, 108], GLOW = [0, 1.3, 1.5, 1.8, 2.2, 2.8, 3.2, 3, 2.8, 2.6, 2.5, 2.5];

// ---------- rendering ----------
const VW = 13.4, VH = 12.2, VX = .62, VY = 5.85, DIST = 38;
async function shot(name, { w, h, cam, samples, env = 1, bounces = 8, bg = null }) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.style.width = w + 'px'; cv.style.height = h + 'px'; document.body.replaceChildren(cv);
  const ren = new THREE.WebGPURenderer({ canvas: cv, alpha: true, antialias: false }); ren.setPixelRatio(1); ren.setSize(w, h, false); ren.toneMapping = THREE.ACESFilmicToneMapping; ren.toneMappingExposure = q('exp', 1.12); ren.setClearAlpha(0); await ren.init();
  scene.environment = room(env); scene.environmentIntensity = env ? 1 : 0; scene.background = bg; scene.updateMatrixWorld(true); cam.updateMatrixWorld();
  const pt = new WebGPUPathTracer(ren); Object.assign(pt, { maxBounces: bounces, maxSamples: samples, renderDelay: 0, fadeDuration: 0, dynamicLowRes: false, adaptiveFrameBudget: false, frameBudget: 3e6, clampIndirect: 6, clampDirect: 60, transmissiveBackground: TRANSMISSIVE_BACKGROUND_ENVIRONMENT });
  let done = false; pt.addEventListener?.('complete', () => { done = true; }); const t0 = performance.now(); await pt.setScene(scene, cam);
  while (!done && !pt.complete) { pt.renderSample(); await new Promise(r => setTimeout(r, 0)); await ren.backend.device?.queue.onSubmittedWorkDone(); if (performance.now() - t0 > q('max', 400) * 1000) { log('time limit'); break; } }
  pt.renderSample(); const c2 = document.createElement('canvas'); c2.width = w; c2.height = h; c2.getContext('2d').drawImage(cv, 0, 0); const blob = await new Promise(r => c2.toBlob(r, 'image/png')); await fetch('/save/' + name + '.png', { method: 'POST', body: blob }); await log(name + ' ' + ((performance.now() - t0) / 1000).toFixed(1) + 's ' + (blob.size >> 10) + 'kB'); pt.dispose?.(); ren.dispose();
}
const front = (cx, cy, vw, vh, dist = DIST) => { const c = new THREE.PerspectiveCamera(2 * Math.atan(VH / 2 / DIST) * 180 / Math.PI, VW / VH, 1, 200); c.position.set(VX, VY, DIST); const W = 10000, s = W / VW; c.setViewOffset(W, VH * s, (cx - vw / 2 - (VX - VW / 2)) * s, ((VY + VH / 2) - (cy + vh / 2)) * s, vw * s, vh * s); return c; };
(async () => {
  await log('start ' + (navigator.gpu ? (await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }))?.info?.vendor : 'NO WEBGPU')); const res = q('res', 1400), n = q('n', 64);
  if (/^(base|bulb|neon|btn)/.test(job)) { await cabinet(); await shot(tag, { w: res, h: Math.round(res * VH / VW), cam: front(VX, VY, VW, VH), samples: n, env: job === 'base' ? 1 : 0 }); }
  if (job === 'lever') { for (let i = q('from', 0); i <= q('to', 11); i++) { scene.clear(); lever(i / 11); await shot(tag + i, { w: Math.round(res * 2.6 / VW), h: Math.round(res * 7.2 / VW), cam: front(5.95, 4.6, 2.6, 7.2), samples: n }); } }
  if (job === 'icons') { const names = ['broadsword', 'templar-shield', 'black-knight-helm', 'breastplate', 'armored-pants', 'gauntlet', 'boots', 'gem-necklace', 'diamond-ring']; for (const [i, nm] of names.entries()) { scene.clear(); const o = add(await icon(nm, 3.5, .34, .2), M.brass); o.rotation.set(-.12, -.22, 0); const cam = new THREE.PerspectiveCamera(14, 1, 1, 100); cam.position.set(0, 0, 17); await shot('icon' + i, { w: res, h: res, cam, samples: n }); } }
  if (job === 'gems') { const G = [['rough', '#9a9a9a', 1.5, .6], ['emerald', '#16e04a', 1.58, .02], ['round', '#1f6bff', 1.77, .01], ['kite', '#a03cff', 1.6, .01], ['hex', '#ffae10', 1.7, .01], ['star', '#ffffff', 2.2, 0], ['oval', '#f00014', 1.76, .01]]; for (const [i, [cut, col, ior, ro]] of G.entries()) { scene.clear(); const white = cut === 'star', g = gem(cut, 1.55); const o = add(g, cut === 'rough' ? P({ color: C('#5c5e63'), roughness: .5, clearcoat: .4, flatShading: true }) : P({ color: C('#ffffff'), roughness: ro, transmission: 1, ior, thickness: 1, attenuationColor: C(white ? '#f4f8ff' : col), attenuationDistance: white ? 8 : 1.1, specularIntensity: 1 })); o.rotation.set(-.2, .2, 0);
      const cam = new THREE.PerspectiveCamera(14, 1, 1, 100); cam.position.set(0, 0, 17); await shot('gem' + i, { w: res, h: res, cam, samples: n, bounces: 14 }); } }
  if (job === 'forge') { const cam = new THREE.PerspectiveCamera(13, 1, 1, 100), d = 28.1, pi = .3; cam.position.set(.45, 2.05 + Math.sin(pi) * d, Math.cos(pi) * d); cam.lookAt(.45, 2.05, 0); const W = res, H = res;
    const part = Q.get('part') || 'anvil,ingot,hammer';
    if (part.includes('anvil')) { scene.clear(); const ga = anvil(); if (!Q.has('nolit')) ingot(ga).material = P({ color: C('#000'), emissive: C('#ff7a1a'), emissiveIntensity: 5 }); await shot(Q.has('nolit') ? 'anvil' : 'anvil_lit', { w: W, h: H, cam, samples: n }); }
    if (part.includes('ingot')) { scene.clear(); const g = anvil(); g.traverse(o => { if (o.isMesh) o.material = Object.assign(o.material.clone(), { }); }); const keep = new THREE.Group(); keep.rotation.y = g.rotation.y; scene.remove(g); scene.add(keep); ingot(keep); await shot('ingot', { w: W, h: H, cam, samples: n }); }
    if (part.includes('hammer')) for (let i = 0; i < 10; i++) { scene.clear(); const k = new THREE.Group(); k.rotation.y = -.42; scene.add(k); hammer(1 - (1 - i / 9) ** 1.0, k); await shot('hammer' + i, { w: W, h: H, cam, samples: n }); } }
  if (job === 'chest') { const kinds = (Q.get('kinds') || Object.keys(FIN).join()).split(','), fr = Q.has('frames') ? Q.get('frames').split(',').map(Number) : ANG.map((_, i) => i); for (const kd of kinds) for (const i of fr) { scene.clear(); chest(kd, ANG[i], GLOW[i]);
      const cam = new THREE.PerspectiveCamera(13, 1, 1, 100), d = 28.5, pi = .3; cam.position.set(.2, 2.15 + Math.sin(pi) * d, Math.cos(pi) * d); cam.lookAt(.2, 2.15, 0); await shot('chest_' + kd + '_' + i, { w: res, h: res, cam, samples: n }); } }
  await log('DONE'); await fetch('/done');
})();
