// The climb: the picture behind an Expedition's path, one per act. The eleven stops and the trails between them are always in the same places
// (makeMap() in docs/expedition/index.html), so the ledges, steps and lanterns are modelled right into the land. Also the five 3D markers that stand on the ledges.
export default async function climb(T, jobs) {
const { THREE, WebGPUPathTracer, V, C, P, M, ss, mix, rnd, vn, fbm, put, local, build, cyl, box, ball, taper, lump, smooth, glow, mat, metal, log, q } = T;
const AR = 10 / 7, ROWS = [2, 3, 3, 2, 1];
// ---------- where things are ----------
const DX = [[.2, -.3], [-.3, .25, .2], [.25, -.3, -.15], [-.1, .25], [0]], DZ = [[0, .25], [.2, -.25, .1], [-.2, .2, -.1], [.1, -.1], [0]], GAP = [6.0, 5.9, 5.8, 5.3, 0];
const ACT = {
  1: { z: [5.9, 2.9, -.3, -3.5, -7.0], y: [.5, 1.0, 1.7, 2.6, 3.9], back: [[-8.4, 3.6], [-14, 3.6]] },
  2: { z: [5.9, 2.9, -.2, -3.3, -6.6], y: [.5, .95, 1.5, 2.2, 3.1], back: [[-8.4, 2.4], [-14, 2]] },
  3: { z: [5.9, 2.9, -.2, -3.3, -6.6], y: [.5, 1.5, 2.7, 4.0, 5.6], back: [[-8.6, 5.9], [-14, 6.4]] },
};
const layout = act => {
  const A = ACT[act], S = ROWS.map((n, r) => Array.from({ length: n }, (_, i) => ({ id: r < 4 ? r + '-' + i : 'boss', x: (i - (n - 1) / 2) * GAP[r] + DX[r][i], y: A.y[r], z: A.z[r] + DZ[r][i], r: r < 4 ? .86 : 1.35 }))), L = [];
  for (let r = 0; r < 4; r++) S[r].forEach((a, i) => S[r + 1].forEach((b, k) => { if (Math.abs((k + .5) / S[r + 1].length - (i + .5) / S[r].length) < .42) { const m = (r * 7 + i * 3 + k * 5) % 2 ? 1 : -1, dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz), mid = { x: (a.x + b.x) / 2 - dz / l * .32 * m, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 + dx / l * .32 * m }; L.push({ a, b, at: t => { const u = 1 - t, k2 = 2 * u * t; return { x: u * u * a.x + k2 * mid.x + t * t * b.x, y: mix(a.y, b.y, ss(.12, .88, t)), z: u * u * a.z + k2 * mid.z + t * t * b.z }; } }); } }));
  for (const l of L) l.p = Array.from({ length: 13 }, (_, i) => l.at(i / 12)); return { S: S.flat(), L };
};
const VIEW = { 1: [3.55, 37], 2: [4.15, 39.5], 3: [6.0, 46.5] };   // what each picture looks at, and from how far
const cam = act => { const AIM = V(0, q('ay', VIEW[act][0]), -3); const c = new THREE.PerspectiveCamera(q('fov', 29), AR, 1, 300), p = q('pitch', 24) * Math.PI / 180, d = q('dist', VIEW[act][1]); c.position.set(0, AIM.y + Math.sin(p) * d, AIM.z + Math.cos(p) * d); c.lookAt(AIM); c.updateMatrixWorld(); c.updateProjectionMatrix(); return c; };
const scr = (c, p) => { const v = V(p.x, p.y, p.z).project(c); return [+((v.x + 1) * 300).toFixed(1), +((1 - v.y) * 210).toFixed(1)]; };

// ---------- light ----------
const MOOD = {
  1: { top: [.20, .13, .26], hor: [.95, .42, .16], low: [.10, .09, .07], sun: [.25, .66, 70, [1, .62, .34]], fill: [.72, .72, 16, [.6, .66, 1]] },
  2: { top: [.05, .26, .36], hor: [.12, .55, .58], low: [.03, .12, .14], sun: [.62, .80, 55, [.7, 1, .94]], fill: [.2, .62, 10, [.5, .8, 1]] },
  3: { top: [.08, .14, .36], hor: [.22, .40, .72], low: [.10, .14, .24], sun: [.84, .70, 60, [.66, .82, 1]], fill: [.3, .68, 10, [.75, .6, 1]] },
  tok: { top: [.5, .5, .6], hor: [.75, .62, .5], low: [.2, .16, .14], sun: [.62, .74, 60, [1, .9, .75]], fill: [.12, .62, 26, [.5, .65, 1]] },
};
function sky(m) {
  const w = 1024, h = 512, d = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, t = y / h, up = ss(.5, .85, t), dn = ss(.5, .40, t); const s = [m.sun, m.fill].map(([su, sv, k], j) => { let du = Math.abs(x / w - su); du = Math.min(du, 1 - du); const r = j ? .085 : .034; return Math.exp(-Math.pow((du * du * 3 + (t - sv) ** 2) / (r * r), 2)) * k; });
    for (let c = 0; c < 3; c++) d[i + c] = mix(mix(m.hor[c], m.top[c], up), m.low[c], dn) + s[0] * m.sun[3][c] + s[1] * m.fill[3][c]; d[i + 3] = 1; }
  const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat, THREE.FloatType); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.LinearSRGBColorSpace; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true; return t;
}
// Path traces the scene, then saves how far away everything is, for the haze that bake_climb.py adds.
async function shot(name, scene, c, w, h, n, mood, deep) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; document.body.replaceChildren(cv);
  const ren = new THREE.WebGPURenderer({ canvas: cv, alpha: true, antialias: false, powerPreference: 'high-performance' }); ren.setPixelRatio(1); ren.setSize(w, h, false); ren.toneMapping = THREE.ACESFilmicToneMapping; ren.toneMappingExposure = q('exp', 1); ren.setClearAlpha(0); await ren.init();
  const save = async nm => { const c2 = document.createElement('canvas'); c2.width = w; c2.height = h; c2.getContext('2d').drawImage(cv, 0, 0); const b = await new Promise(r => c2.toBlob(r, 'image/png')); await fetch('/save/' + nm + '.png', { method: 'POST', body: b }); };
  scene.environment = sky(mood); scene.environmentIntensity = 1; scene.background = null; scene.updateMatrixWorld(true);
  const pt = new WebGPUPathTracer(ren); Object.assign(pt, { maxBounces: q('b', 5), maxSamples: n, renderDelay: 0, fadeDuration: 0, dynamicLowRes: false, adaptiveFrameBudget: false, frameBudget: 3e6, clampIndirect: 3, clampDirect: 30, transmissiveBackground: T.TRANSMISSIVE_BACKGROUND_ENVIRONMENT });
  let done = false; pt.addEventListener?.('complete', () => { done = true; }); const t0 = performance.now(); await pt.setScene(scene, c);
  while (!done && !pt.complete) { pt.renderSample(); await new Promise(r => setTimeout(r, 0)); await ren.backend.device?.queue.onSubmittedWorkDone(); if (performance.now() - t0 > q('max', 90) * 1000) { await log('time limit'); break; } }
  pt.renderSample(); await save(name); pt.dispose?.();
  if (deep) { const g2 = new THREE.Scene(), flat = new THREE.MeshBasicMaterial({ vertexColors: true, side: 2, toneMapped: false }); scene.children.forEach(o => { const g = new THREE.BufferGeometry(), p = o.geometry.attributes.position, a = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { a[i * 3] = Math.min(1, Math.max(0, (9 - p.getZ(i)) / 30)) ** 2.2; a[i * 3 + 1] = Math.min(1, Math.max(0, p.getY(i) / 14)) ** 2.2; } g.setAttribute('position', p); if (o.geometry.index) g.setIndex(o.geometry.index); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g2.add(new THREE.Mesh(g, flat)); }); ren.toneMapping = THREE.NoToneMapping; await ren.renderAsync(g2, c); await save(name + '_z'); }
  await log(name + ' ' + ((performance.now() - t0) / 1000).toFixed(1) + 's'); ren.dispose();
}

// ---------- the ground ----------
function near(L, x, z) {   // distance to the closest ledge or trail edge, its height, and whether it's a trail
  let d = 99, y = 0, k = 0, nx = 0; for (const s of L.S) { const e = Math.hypot(x - s.x, z - s.z) - s.r - .12; if (e < d) { d = e; y = s.y; k = 0; } }
  for (const l of L.L) for (let i = 0; i < 12; i++) { const a = l.p[i], b = l.p[i + 1], dx = b.x - a.x, dz = b.z - a.z, t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz))), e = Math.hypot(x - a.x - dx * t, z - a.z - dz * t) - .34; if (e < d) { d = e; y = mix(a.y, b.y, t); k = 1; } }
  return [d, y, k];
}
const slope = (act, z) => { const A = ACT[act], p = [[13, A.y[0] - .5], ...A.z.map((v, i) => [v, A.y[i]]), ...A.back]; for (let i = 1; i < p.length; i++) if (z >= p[i][0]) return mix(p[i][1], p[i - 1][1], ss(0, 1, (z - p[i][0]) / (p[i - 1][0] - p[i][0])) * .5 + (z - p[i][0]) / (p[i - 1][0] - p[i][0]) * .5); return p[p.length - 1][1]; };
const cone = (x, z, [px, pz, ph, pr], rough = .3) => { const dx = x - px, dz = z - pz, l = Math.hypot(dx, dz) / pr, t = Math.max(0, 1 - l), an = Math.atan2(dz, dx), rib = Math.abs(Math.sin(an * 3.5 + px + fbm(x * 1.1, z * 1.1) * 3)); return ph * Math.pow(t, 1.25) * (1 - rough * rib * Math.min(1, l * 2.2)) + (fbm(x * 1.7 + 9, z * 1.7) - .5) * .7 * t; };
const ridge = (x, z, f) => 1 - Math.abs(2 * fbm(x * f + 12, z * f + 3, 5) - 1);
function mesh(act, L, h, paint) {
  const x0 = -24, x1 = 24, z0 = -27, z1 = 11, nx = q('grid', 560), nz = Math.round(nx * (z1 - z0) / (x1 - x0)), N = (nx + 1) * (nz + 1), pos = new Float32Array(N * 3), col = new Float32Array(N * 3), idx = [], c = C('#000');
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const x = mix(x0, x1, i / nx), z = mix(z0, z1, j / nz), o = (j * (nx + 1) + i) * 3, [y, d, k] = h(x, z); pos.set([x, y, z], o); paint(c, x, y, z, d, k); c.multiplyScalar(.84 + vn(x * 9, z * 9) * .28); col.set([c.r, c.g, c.b], o); }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, d = a + nx + 1; idx.push(a, d, a + 1, a + 1, d, d + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); put(g, M.land);
}
const lay = (act, L, wild) => { const f = (x, z) => { const [d, y, k] = near(L, x, z), s = slope(act, z), w = wild(x, z, s); return [mix(y - .03, w, ss(0, act === 3 ? 1.0 : .85, d)), d, k]; }; T.setLay(f); return f; };
// tall things never stand in front of a ledge
const taken = []; function scatter(L, n, gap, off, ok, fn, tall = 0, B = [-15, 15, -18, 9.5]) { for (let i = 0, c = 0; i < n * 50 && c < n; i++) { const x = rnd(B[0], B[1]), z = rnd(B[2], B[3]), h = T.yAt(x, z); if (near(L, x, z)[0] < off || !ok(h, x, z) || (tall && L.S.some(s => Math.abs(x - s.x) < s.r + .55 && z > s.z && z - s.z < s.r + tall)) || taken.some(p => Math.hypot(p[0] - x, p[1] - z) < (gap + p[2]) / 2)) continue; taken.push([x, z, gap]); fn(x, z, h); c++; } }
const along = (L, step, fn) => L.L.forEach((l, li) => { const n = Math.round(Math.hypot(l.b.x - l.a.x, l.b.z - l.a.z) / step); for (let i = 1; i < n; i++) { const t = i / n, p = l.at(t), o = l.at(t + .01), a = Math.atan2(o.x - p.x, o.z - p.z); if (Math.hypot(p.x - l.a.x, p.z - l.a.z) < l.a.r + .02 || Math.hypot(p.x - l.b.x, p.z - l.b.z) < l.b.r + .02) continue; fn(p, a, i, li); } });
// lanterns by the ledges: [x, y, z], so the ground around them can be lit
const lampSpots = L => L.S.flatMap((s, i) => (s.id === 'boss' ? [-1, 1] : [i % 2 ? 1 : -1]).map(k => [s.x + k * (s.r + .16), s.y, s.z + .42]));
const warm = (c, lamps, x, z, hue, k = .9) => { for (const [lx, , lz] of lamps) { const d = Math.hypot(x - lx, z - lz); if (d < 1.9) c.lerp(hue, k * Math.pow(1 - d / 1.9, 2)); } };
const LAMP = glow('#ffb04a', 9);
const lantern = (x, y, z, post, cap, s = 1) => local(x, y - .05, z, rnd(6), s, () => { put(cyl(.035, .05, .86, 7), post); put(box(.26, .04, .05), post, .1, .82, 0); put(cyl(.075, .085, .17, 8), LAMP, .2, .58, 0); put(new THREE.ConeGeometry(.13, .1, 8), cap, .2, .8, 0); put(cyl(.1, .1, .025, 8), post, .2, .56, 0); });

// ---------- Act I: through the bog and up the volcano ----------
function bog(L) {
  const top = [0, -13.2], R = 7.6, lamps = lampSpots(L), plank = mat('#7d5732', .8), plank2 = mat('#694628', .85), rim = mat('#3a2819', .9);
  const h = lay(1, L, (x, z, s) => { const dv = Math.hypot(x - top[0], (z - top[1]) * 1.02), an = Math.atan2(z - top[1], x - top[0]), t = Math.max(0, 1 - dv / (R + Math.sin(an * 5) * .5)); let v = 7.6 * Math.pow(t, 1.5) * (1 + (fbm(Math.cos(an) * 2.4 + 40, Math.sin(an) * 2.4 + dv * .6) - .5) * .6); if (dv < 1.7) v = Math.min(v, 4.2 + dv * .4);
    const pool = ss(.45, .56, fbm(x * .36 + 31, z * .36 + 7, 3)) * ss(5.0, 7.4, dv) * ss(2.3, 1.1, s), side = ss(8.5, 15, Math.abs(x)) * 2.6 * fbm(x * .3, z * .3 + 4); return mix(Math.max(.32, s * .72 - .1) + (fbm(x * 1.5, z * 1.5) - .5) * .5 + side, -.35, pool) + v; });
  const K = Object.fromEntries(Object.entries({ mud: '#4a3a22', g1: '#55702a', g2: '#7c8f34', deep: '#26341a', rock: '#221a19', ash: '#43342f', path: '#8a6a42', lamp: '#ff9a3c' }).map(([k, v]) => [k, C(v)]));
  mesh(1, L, h, (c, x, y, z, d, k) => { const dv = Math.hypot(x - top[0], z - top[1]), n = fbm(x * 1.9 + 5, z * 1.9), v = ss(7.4, 5.4, dv + (n - .5) * 1.6); c.copy(K.mud).lerp(K.g1, ss(.14, .4, y)).lerp(K.g2, ss(.48, .68, n) * .8).lerp(K.deep, ss(.12, -.05, y)).lerp(K.ash, v).lerp(K.rock, v * ss(.35, .65, n)); c.lerp(K.path, ss(.22, -.06, d) * .85); warm(c, lamps, x, z, K.lamp, .55); });
  const w = new THREE.PlaneGeometry(44, 40, 200, 180).rotateX(-Math.PI / 2), p = w.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, (fbm(p.getX(i) * 1.6, p.getZ(i) * 2.4) - .5) * .05); w.computeVertexNormals(); put(w, mat('#2b4420', .42), 0, .14, -6);
  for (let i = 0; i < 7; i++) { const a = [1.0, 1.62, 2.25, .45, 2.8, 1.3, 1.95][i], pts = []; for (let k = 0; k <= 22; k++) { const r = 1.5 + k / 22 * [4.6, 3.2, 4.8, 3.9, 3.9, 2.6, 2.4][i], an = a + Math.sin(k * .55 + i) * .1, x = top[0] + Math.cos(an) * r, z = top[1] + Math.sin(an) * r; if (near(L, x, z)[0] < .35) break; pts.push(V(x, T.yAt(x, z) + .03, z)); } if (pts.length > 3) put(taper(pts, .24, .07, 60, 8), i % 2 ? glow('#ff4a0a', 4.5) : glow('#ff7a14', 4.5)); }
  put(new THREE.CylinderGeometry(1.5, 1.5, .1, 40), glow('#ff6a10', 4), top[0], 7.3, top[1]); for (const s of [-1, 1]) put(taper([V(s * 1.5, 6.9, 0), V(s * 3.4, 7.7, .2), V(s * 3.9, 9.5, .5), V(s * 2.7, 11.0, .9)], .78, .04, 60, 18), M.horn, top[0], 0, top[1]);
  for (const s of L.S) { put(cyl(s.r + .1, s.r + .2, .5, 30), rim, s.x, s.y - .46, s.z); for (let i = 0; i < 9; i++) { const x = (i - 4) * s.r * .222, w = 2 * Math.sqrt(Math.max(.02, s.r * s.r - x * x)); put(box(s.r * .212, .07, w), i % 2 ? plank : plank2, s.x + x, s.y, s.z + rnd(-.03, .03), 0, 0, 0); } put(new THREE.TorusGeometry(s.r + .04, .055, 8, 44).rotateX(1.57), M.bark2, s.x, s.y + .07, s.z); for (let i = 0; i < 6; i++) { const a = i * 1.047 + .5; put(cyl(.05, .06, .62, 7), M.bark2, s.x + Math.cos(a) * (s.r + .1), s.y - .42, s.z + Math.sin(a) * (s.r + .1)); } }
  along(L, .27, (p, a, i, li) => { put(box(.6, .06, .2), i % 3 ? plank : plank2, p.x, Math.max(p.y, .22) + .01, p.z, 0, a + rnd(-.08, .08), rnd(-.04, .04)); if (i % 4 === 1) for (const s of [-.33, .33]) put(cyl(.03, .035, .42, 6), M.bark2, p.x + Math.cos(a) * s, p.y - .08, p.z - Math.sin(a) * s); });
  lamps.forEach(([x, y, z]) => lantern(x, y, z, M.bark2, M.brassD));
  const caps = [M.cap, M.cap2, M.cap3], any = a => a[Math.floor(rnd(a.length))], far = (x, z) => Math.hypot(x - top[0], z - top[1]), dry = (h, x, z) => h > .26 && h < 4.4 && far(x, z) > 5.6;
  local(-8.6, T.yAt(-8.6, 1.4), 1.4, .6, 1.7, () => { for (const [a, b] of [[-.5, -.4], [.5, -.4], [-.5, .4], [.5, .4]]) put(cyl(.05, .06, .7), M.bark2, a, 0, b); put(box(1.3, .08, 1.1), M.plank, 0, .45, 0); put(box(.95, .6, .78), M.hut, 0, .52, 0); put(new THREE.ConeGeometry(.95, .75, 4).rotateY(Math.PI / 4), M.thatch, 0, 1.45, 0); put(box(.22, .32, .04), LAMP, .12, .54, .39); put(box(.05, .2, .2), LAMP, .47, .74, 0); }); taken.push([-8.6, 1.4, 3]);
  scatter(L, 34, 1.5, .75, dry, (x, z) => T.tree(x, z, rnd(1.5, 2.3), any([M.leaf, M.leaf2, M.leaf3])), 3.4); scatter(L, 14, 1.4, .7, (h, x, z) => h > 0 && far(x, z) > 5, (x, z) => T.tree(x, z, rnd(1.5, 2.1)), 3.4);
  scatter(L, 28, 1, .5, dry, (x, z) => T.shroom(x, z, rnd(1.3, 2.3), any(caps)), 2.6); scatter(L, 120, .4, .15, dry, (x, z) => T.shroom(x, z, rnd(.35, .8), any(caps))); scatter(L, 26, .7, .3, dry, (x, z) => T.papers(x, z, rnd(.7, 1.1), 3 + Math.floor(rnd(16))));
  scatter(L, 260, .2, .1, h => h > -.05 && h < .34, (x, z, h) => { for (let i = 0; i < 7; i++) put(new THREE.ConeGeometry(.02, rnd(.4, .85), 4).translate(0, .28, 0), M.reed, x + rnd(-.12, .12), h, z + rnd(-.12, .12), rnd(-.25, .25), 0, rnd(-.25, .25)); });
  scatter(L, 70, .4, .2, (h, x, z) => far(x, z) < 7, (x, z, h) => put(lump(rnd(.12, .5), 2, .5), M.horn, x, h + .03, z));
}

// ---------- Act II: causeways to the drowned library ----------
function sunken(L) {
  const lamps = lampSpots(L), G = glow('#45ffbe', 7), stone = mat('#cfd3c6', .6), trim = M.gold, h = lay(2, L, (x, z, s) => { const isle = ss(.57, .66, fbm(x * .42 + 3, z * .42 + 60, 3)), side = ss(8.6, 14, Math.abs(x)) * 2.6 * ridge(x, z, .22); return -.75 + isle * 1.3 + (fbm(x * 1.5, z * 1.5) - .5) * .4 + side + ss(-15, -24, z) * 3 * ridge(x, z, .18); });
  const K = Object.fromEntries(Object.entries({ floor: '#14595c', wet: '#8d7a50', sand: '#d2bb82', turf: '#5f8a48', rock: '#4c6a66', lamp: '#6affd0' }).map(([k, v]) => [k, C(v)]));
  mesh(2, L, h, (c, x, y, z, d) => { const n = fbm(x * 1.9, z * 1.9); c.copy(K.floor).lerp(K.wet, ss(-.1, .2, y)).lerp(K.sand, ss(.2, .32, y)).lerp(K.turf, ss(.42, .56, y + (n - .5) * .4)).lerp(K.rock, ss(.9, 1.7, y)); warm(c, lamps, x, z, K.lamp, .4); });
  const w = new THREE.PlaneGeometry(46, 42, 260, 240).rotateX(-Math.PI / 2), p = w.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, (fbm(p.getX(i) * 1.7, p.getZ(i) * 2.6) - .5) * .09); w.computeVertexNormals(); put(w, mat('#0a6d74', .3), 0, .16, -6.5);
  const B = [0, 0, -12.2], k = 2.35; put(cyl(6.2, 7, 2.6, 40), M.marble2, B[0], -1, B[2]); for (let i = 0; i < 3; i++) put(cyl(5.9 - i * .3, 5.95 - i * .3, .2, 64), i % 2 ? M.marble2 : M.marble, B[0], 1.55 + i * .2, B[2]); local(B[0], 1.5, B[2], 0, k, T.library); for (const [x, z, hh, l, s] of [[-5.4, 1.2, 8.2, -1.1, 2.1], [5.5, 1.0, 7.8, 1.2, 2.0], [-7.6, 4.6, 4.6, -.8, 1.3], [7.6, 5.0, 4.8, .9, 1.35], [-4.4, -3.4, 9.6, -.9, 2], [4.6, -3.4, 9.2, 1, 1.9]]) { T.tentacle(B[0] + x, B[2] + z, hh, l, s); taken.push([B[0] + x, B[2] + z, 2.6]); }
  taken.push([B[0], B[2], 11]);
  for (const s of L.S) { put(cyl(s.r + .02, s.r + .16, s.y + .7, 48), M.marble2, s.x, -.72, s.z); put(cyl(s.r + .12, s.r + .12, .1, 48), M.marble, s.x, s.y - .07, s.z); put(cyl(s.r - .08, s.r - .08, .03, 48), stone, s.x, s.y + .03, s.z); put(new THREE.TorusGeometry(s.r - .04, .028, 8, 60).rotateX(1.57), trim, s.x, s.y + .05, s.z); put(new THREE.TorusGeometry(s.r * .55, .016, 6, 50).rotateX(1.57), trim, s.x, s.y + .06, s.z); }
  along(L, .46, (p, a, i, li) => { const y = p.y, tilt = (i * 7 + li * 3) % 5; put(box(.66, .14, .4), tilt % 2 ? M.marble : stone, p.x, y - .12, p.z, rnd(-.03, .03), a + rnd(-.05, .05), rnd(-.05, .05)); if (i % 2) put(box(.4, y + .5, .22), M.marble2, p.x, -.6, p.z, 0, a, 0); });
  lamps.forEach(([x, y, z]) => local(x, y - .1, z, 0, 1, () => { put(cyl(.06, .09, .7, 10), M.brassD); put(cyl(.15, .06, .1, 12), M.gold, 0, .68, 0); put(smooth(lump(.13, 2, .15)), G, 0, .87, 0, 0, 0, 0, [.8, 1.3, .8]); }));
  const wet = (h, x, z) => h < .55 && z > -14, Y = (x, z) => Math.max(-.2, T.yAt(x, z) - .05);
  local(-7.4, .12, 5.2, [-.06, .5, .05], 1.7, T.openBook); taken.push([-7.4, 5.2, 3.2]); local(7.9, .12, 1.2, [.05, -.45, -.06], 1.6, T.openBook); taken.push([7.9, 1.2, 3.2]);
  scatter(L, 9, 2, .9, wet, (x, z) => local(x, Y(x, z) - .3, z, [rnd(-.14, .14), rnd(-.5, .5), rnd(-.16, .16)], rnd(1, 1.25), T.shelf), 3.4); scatter(L, 15, 1.3, .6, wet, (x, z) => local(x, Y(x, z) - .2, z, [rnd(-.2, .25), rnd(-.8, .8), rnd(-.22, .22)], rnd(1, 1.3), () => T.cabinet(2 + Math.floor(rnd(3)))), 2.4);
  scatter(L, 22, 1.1, .5, wet, (x, z) => local(x, Y(x, z) - .1, z, [rnd(-.08, .08), rnd(6), rnd(-.08, .08)], rnd(1.1, 1.8), () => T.column(rnd(.6, 1.9), rnd() < .6)), 3); scatter(L, 8, 1.2, .6, wet, (x, z) => local(x, Math.max(.14, Y(x, z)), z, [rnd(-.1, .1), rnd(6), 1.5], 1.3, () => T.column(1.4, true)));
  scatter(L, 30, .9, .3, () => true, (x, z) => { let y = Math.max(.12, T.yAt(x, z) - .02); const r = rnd(6); for (let i = 0, n = 1 + Math.floor(rnd(5)); i < n; i++) { const hh = rnd(.14, .22), s = rnd(.9, 1.3); local(x + rnd(-.05, .05), y, z + rnd(-.05, .05), r + rnd(-.4, .4), s, () => T.book(.62, hh, .82, M.books[Math.floor(rnd(6))])); y += hh * s; } });
  scatter(L, 140, .3, .1, h => h > .28 && h < .8, (x, z, h) => { for (let i = 0; i < 6; i++) put(new THREE.ConeGeometry(.035, rnd(.25, .5), 5).translate(0, .14, 0), M.moss, x + rnd(-.13, .13), h, z + rnd(-.13, .13), rnd(-.3, .3), 0, rnd(-.3, .3)); });
}

// ---------- Act III: up the Dead Air Peaks ----------
function peaks(L) {
  const { ice, iceD, booth, snow, lit } = T, SUM = [0, -12.6, 9.2, 4.0], RANGE = [[-9.4, -13.2, 7.0, 5.0], [9.6, -13.8, 7.4, 5.2], [-14.2, -9.6, 6.6, 5.2], [14.2, -9.4, 6.8, 5.2], [-15.5, -18.5, 8.4, 6.5], [15.2, -19.5, 9, 6.5], [-5.4, -21, 4.6, 6], [6, -21.5, 4.2, 6], [-12.4, -2.2, 3.4, 3.6], [12.6, -1.6, 3.6, 3.6]], lamps = lampSpots(L), wood = mat('#5f4029', .8), rope = mat('#b9a684', .9);
  const h = lay(3, L, (x, z, s) => { let p = cone(x, z, SUM); for (const r of RANGE) p = Math.max(p, cone(x, z, r)); const cliff = ss(.5, .72, ridge(x, z, .42)) * .95 * ss(9, 4, z), fall = ss(6.4, 10, Math.abs(x)) * s * .55; return s - .28 - fall + cliff + (fbm(x * 1.5, z * 1.5) - .5) * .6 + p * .92; });
  const K = Object.fromEntries(Object.entries({ drift: '#dfeaf8', snow: '#f6fbff', stone: '#4f5a74', dark: '#343c52', path: '#a9bdd8', lamp: '#ffb25a' }).map(([k, v]) => [k, C(v)])), e = .09;
  mesh(3, L, h, (c, x, y, z, d) => { const g = Math.hypot(T.yAt(x + e, z) - y, T.yAt(x, z + e) - y) / e, n = fbm(x * 2.1 + 5, z * 2.1); c.copy(K.drift).lerp(K.snow, n).lerp(K.stone, ss(.95, 1.55, g + (n - .5) * .9)).lerp(K.dark, ss(1.7, 2.9, g + (n - .5))); c.lerp(K.path, ss(.16, -.1, d) * .8); warm(c, lamps, x, z, K.lamp, .62); });
  local(SUM[0], slope(3, SUM[1]) - .9, SUM[1], 0, 1.38, () => T.coil(0, 0, 6.6, 2.7));
  for (const s of L.S) { const rock = mat('#59637c', .8), rk = mat('#7c88a4', .7); put(cyl(s.r + .1, s.r + .34, .7, 11), rock, s.x, s.y - .66, s.z, 0, rnd(1)); put(cyl(s.r + .04, s.r + .08, .07, 40), rk, s.x, s.y - .01, s.z); put(new THREE.TorusGeometry(s.r * .78, .022, 6, 50).rotateX(1.57), glow('#58c8ff', 2.2), s.x, s.y + .065, s.z);
    for (let i = 0; i < 9; i++) { const a = i * .698 + rnd(.3); if (Math.sin(a) > .75) continue; put(smooth(lump(rnd(.13, .24), 2, .2)), snow, s.x + Math.cos(a) * (s.r + .08), s.y + .02, s.z + Math.sin(a) * (s.r + .08), 0, 0, 0, [1.3, .6, 1.1]); if (i % 2) put(new THREE.ConeGeometry(.06, rnd(.25, .5), 5), iceD, s.x + Math.cos(a) * (s.r + .14), s.y - .28, s.z + Math.sin(a) * (s.r + .14), Math.PI); } }
  along(L, .33, (p, a, i, li) => { put(box(.62, .08, .2), i % 3 ? wood : mat('#503522', .85), p.x, p.y - .015, p.z, 0, a + rnd(-.07, .07), rnd(-.03, .03)); put(box(rnd(.15, .35), .03, .17), snow, p.x + rnd(-.1, .1), p.y + .06, p.z, 0, a, 0); if (i % 3 === 1) for (const s of [-.37, .37]) { put(cyl(.028, .034, .46, 6), wood, p.x + Math.cos(a) * s, p.y - .05, p.z - Math.sin(a) * s); put(smooth(lump(.05, 1, .1)), snow, p.x + Math.cos(a) * s, p.y + .42, p.z - Math.sin(a) * s); } });
  lamps.forEach(([x, y, z]) => lantern(x, y, z, wood, snow));
  const poles = [[-9.2, 5.2], [-7.7, 1.6], [-8.0, -2.0], [-6.5, -5.6], [-4.6, -8.2]].map(([x, z], i) => { const y = T.yAt(x, z) - .05, lean = [.06, -.08, .1, -.06, .05][i]; taken.push([x, z, 1]); local(x, y, z, [0, .3, lean], 1.65, () => { put(cyl(.045, .065, 1.75, 8), M.bark2); for (const [hh, w] of [[1.58, .85], [1.34, .62]]) { put(box(w, .06, .07), M.bark2, 0, hh, 0); put(box(w, .03, .09), snow, 0, hh + .06, 0); for (const k of [-1, 1]) put(cyl(.025, .03, .09, 7), iceD, k * w * .44, hh + .06, 0); } put(new THREE.ConeGeometry(.085, .1, 8), snow, 0, 1.8, 0); }); return [-1, 1].map(k => V(x + k * .6, y + 2.75, z)); });
  for (let i = 0; i < 4; i++) for (const k of [0, 1]) { const a = poles[i][k], b = poles[i + 1][k]; put(taper([a, a.clone().lerp(b, .5).add(V(0, -.45, 0)), b], .02, .02, 24, 5), M.dark2); for (let j = 1; j < 11; j++) { const t = j / 11, p = a.clone().lerp(b, t); put(new THREE.ConeGeometry(.025, rnd(.12, .34), 4), ice, p.x, p.y - 1.8 * t * (1 - t) - .12, p.z, Math.PI); } }
  for (const [x, z, a, s] of [[8.3, 5.0, -.5, 1.35], [-6.2, 7.0, .4, 1.35], [7.2, -1.6, -.35, 1.2], [-3.9, -6.4, .4, 1.1]]) { taken.push([x, z, 1.6]); local(x, T.yAt(x, z) - .05, z, a, s, () => { put(box(.5, 1.12, .5), booth); for (const [dx, dz] of [[0, .253], [.253, 0], [-.253, 0]]) for (let i = 0; i < 4; i++) put(box(dx ? .01 : .36, .17, dz ? .01 : .36), lit, dx, .14 + i * .22, dz); put(box(.56, .1, .56), booth, 0, 1.08, 0); put(smooth(lump(.34, 3, .08)), snow, 0, 1.2, 0, 0, 0, 0, [1, .45, 1]); }); }
  const pine = (x, z, h, s) => { put(cyl(.06, .09, .4, 7), M.bark, x, h - .1, z, 0, 0, 0, s); for (let i = 0; i < 4; i++) { put(new THREE.ConeGeometry(.5 - i * .1, .62, 11), M.pine, x, h + (.5 + i * .34) * s, z, rnd(-.03, .03), rnd(3), rnd(-.03, .03), s); put(new THREE.ConeGeometry(.42 - i * .085, .36, 11), snow, x, h + (.655 + i * .34) * s, z, 0, rnd(3), 0, s); } };
  const calm = (x, z) => Math.hypot(T.yAt(x + .2, z) - T.yAt(x, z), T.yAt(x, z + .2) - T.yAt(x, z)) < .26;
  scatter(L, 60, .95, .55, (h, x, z) => calm(x, z) && Math.hypot(x, z - SUM[1]) > 5.2, (x, z, h) => pine(x, z, h, rnd(.9, 1.6)), 3.6); scatter(L, 60, .7, .35, (h, x, z) => calm(x, z) && Math.hypot(x, z - SUM[1]) > 5.2, (x, z, h) => pine(x, z, h, rnd(.5, .85)), 2.2);
  scatter(L, 34, .9, .35, (h, x, z) => z > -12, (x, z, h) => { const k = rnd(.8, 1.9); for (let i = 0; i < 6; i++) { const a = i * 1.1; put(new THREE.ConeGeometry(rnd(.07, .14) * k, rnd(.5, 1.25) * k, 6), i % 2 ? ice : iceD, x + Math.cos(a) * .16 * k, h + .22 * k, z + Math.sin(a) * .16 * k, Math.sin(a) * .4, rnd(3), -Math.cos(a) * .4); } });
  scatter(L, 90, .45, .2, (h, x, z) => calm(x, z), (x, z, h) => put(smooth(lump(rnd(.2, .5), 3, .15)), snow, x, h, z, 0, 0, 0, [1.4, .5, 1.1]));
}

// ---------- the markers ----------
const TOK = {
  fight() {
    const st = metal('#cdd6e2', .2), edge = metal('#8b97a8', .3), g = metal('#e0a33c', .22), lea = mat('#6a2a1c', .6), wood = mat('#7a4a26', .55);
    put(cyl(.78, .78, .1, 48).translate(0, -.05, 0), wood, 0, .95, -.14, 1.5708); for (let i = -2; i < 3; i++) put(box(.02, 1.45, .02), M.bark2, i * .29, .23, -.08); put(new THREE.TorusGeometry(.78, .085, 14, 60), edge, 0, .95, -.12); put(smooth(ball(.24, 3)), g, 0, .95, -.1, 0, 0, 0, [1, 1, .6]); for (let i = 0; i < 10; i++) { const a = i * .628; put(ball(.045, 2), g, Math.cos(a) * .78, .95 + Math.sin(a) * .78, -.04); }
    for (const s of [-1, 1]) local(0, .95, .12 + (s > 0 ? .1 : 0), [0, 0, s * .78], 1, () => { const v = [[-.11, 0], [-.1, 1.0], [0, 1.28], [.1, 1.0], [.11, 0]], sh = new THREE.Shape(v.map(p => new THREE.Vector2(...p))); put(new THREE.ExtrudeGeometry(sh, { depth: .03, bevelEnabled: true, bevelThickness: .03, bevelSize: .025, bevelSegments: 2 }), st, 0, -.42, -.015); put(box(.035, 1.05, .1), edge, 0, -.42, 0); put(box(.56, .1, .14), g, 0, -.52, 0); for (const k of [-1, 1]) put(ball(.08, 2), g, k * .29, -.47, 0); put(cyl(.05, .05, .32, 12), lea, 0, -.84, 0); put(ball(.095, 3), g, 0, -.9, 0); });
  },
  elite() { skull('#e9dcc0', '#ff2a12', false); }, boss() { skull('#4b3540', '#ff5a10', true); },
  chest() {
    const w = mat('#6b3a1c', .5, { clearcoat: .5 }), w2 = mat('#82491f', .5, { clearcoat: .4 }), g = metal('#eab04a', .2), lid = (r, l) => new THREE.CylinderGeometry(r, r, l, 40, 1, false, 0, Math.PI).rotateZ(Math.PI / 2);
    local(0, .1, 0, -.38, 1, () => {
      put(box(1.5, .68, .92), w); for (let i = 0; i < 3; i++) put(box(1.52, .2, .94), i % 2 ? w2 : w, 0, .01 + i * .225, 0); for (const x of [-.66, 0, .66]) put(box(.13, .7, .98), g, x, 0, 0); put(box(1.56, .09, .98), g, 0, 0, 0); put(box(1.56, .09, .98), g, 0, .62, 0); put(box(1.36, .03, .78), glow('#ffb52e', 3), 0, .7, 0);
      for (let i = 0; i < 46; i++) put(cyl(.09, .09, .025, 16), g, rnd(-.6, .6), .68 + rnd(.16), rnd(-.28, .36), rnd(-.7, .7), 0, rnd(-.7, .7)); put(smooth(ball(.1, 2)), mat('#c01c3a', .08, { clearcoat: 1 }), .3, .84, .22); put(ball(.09, 0), mat('#2f8fe0', .06, { clearcoat: 1 }), -.28, .84, .26);
      local(0, .7, -.46, [-.85, 0, 0], 1, () => { const in2 = mat('#82491f', .5, { side: 2 }); put(lid(.46, 1.5), in2, 0, 0, .46); for (const x of [-.66, 0, .66]) put(lid(.49, .13), P({ color: C('#eab04a'), metalness: 1, roughness: .2, side: 2 }), x, 0, .46); put(box(1.56, .08, .07), g, 0, -.03, .92); put(box(.26, .28, .07), g, 0, -.16, .97); });
      put(box(.28, .3, .08), g, 0, .42, .48); put(cyl(.045, .045, .03, 12).rotateX(1.57), M.dark2, 0, .6, .55); });
  },
  event() {
    const st = mat('#4f4668', .6), g = metal('#e8b04a', .2), pur = glow('#a04bff', 2.6);
    put(cyl(.5, .62, .2, 8), st); put(cyl(.4, .46, .14, 8), st, 0, .2, 0); put(new THREE.TorusGeometry(.44, .03, 8, 40).rotateX(1.57), pur, 0, .35, 0);
    put(smooth(ball(.74, 4)), P({ color: C('#7a3fd0'), roughness: .05, clearcoat: 1, transmission: .0, metalness: .1 }), 0, 1.1, -.18); const pts = []; for (let i = 0; i <= 20; i++) { const a = 2.75 - i / 20 * 4.0; pts.push(V(Math.cos(a) * .3, 1.38 + Math.sin(a) * .3, 0)); } pts.push(V(.03, .98, 0), V(0, .82, 0)); put(taper(pts, .105, .095, 70, 16), g, 0, 0, .62); put(smooth(ball(.105, 3)), g, pts[0].x, pts[0].y, .62); put(smooth(ball(.095, 3)), g, 0, .82, .62); put(smooth(ball(.13, 3)), g, 0, .58, .62);
    for (const t of [.5, -.55]) put(new THREE.TorusGeometry(1.0, .035, 10, 80).rotateX(1.57 + t).rotateZ(t * .6), g, 0, 1.1, -.18);
  },
};
const weld = g => { g.deleteAttribute('normal'); g.deleteAttribute('uv'); return T.mergeVertices(g, 1e-4); };
function skull(bone, eye, boss) {
  const b = mat(bone, .45, { clearcoat: .35 }), dk = mat('#120a0c', .8), g = metal('#eab04a', .18), hm = boss ? mat('#1c1216', .25, { clearcoat: .9 }) : mat('#3a2b22', .4, { clearcoat: .5 }), Y = boss ? .98 : .95;
  const c = weld(ball(.7, 22)), p = c.attributes.position; for (let i = 0; i < p.count; i++) { let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const fr = ss(.1, .6, z), lo = ss(.05, -.45, y); x *= 1 - lo * .24; z += fr * .05 - lo * fr * .02; for (const s of [-1, 1]) { const e = Math.hypot(x - s * .26, (y + .06) * 1.05); z -= fr * ss(.25, .1, e) * .3; z += fr * Math.exp(-(((e - .29) / .07) ** 2)) * .05; x += s * ss(.16, .0, Math.hypot(Math.abs(x) - .5, y + .22)) * .06; } const n = Math.hypot(x * 1.3, (y + .36) * .75); z -= fr * ss(.14, .05, n) * .2; p.setXYZ(i, x, y, z); }
  c.computeVertexNormals(); put(c, b, 0, Y + .12, 0); put(smooth(lump(.34, 3, .05)), b, 0, Y - .4, .32, 0, 0, 0, [1.05, .62, .8]);
  local(0, Y - .58, .1, [.22, 0, 0], 1, () => { const j = new THREE.TorusGeometry(.36, .1, 12, 30, Math.PI).rotateX(1.57); put(j, b, 0, -.06, .1, 0, 0, 0, [1, 1.3, 1.25]); for (const s of [-1, 1]) put(box(.14, .46, .2), b, s * .37, -.06, .06, -.2); for (let i = 0; i < 7; i++) { const a = (i - 3) * .3; put(box(.095, .15, .07), mat('#fff3d6', .3), Math.sin(a) * .34, .01, .12 + Math.cos(a) * .42, 0, a, 0); } });
  for (let i = 0; i < 8; i++) { const a = (i - 3.5) * .27; put(box(.09, i === 1 || i === 6 ? .24 : .15, .07), mat('#fff3d6', .3), Math.sin(a) * .33, Y - (i === 1 || i === 6 ? .66 : .6), .17 + Math.cos(a) * .42, 0, a, 0); }
  for (const s of [-1, 1]) { put(smooth(ball(.19, 4)), dk, s * .26, Y + .06, .42, 0, 0, 0, [1, .95, .6]); put(smooth(ball(.062, 3)), glow(eye, 6), s * .25, Y + .05, .535); put(new THREE.ConeGeometry(.075, .2, 12), dk, s * .05, Y - .2, .62, -.15, 0, s * -.2, [1, 1, .5]); put(taper(boss ? [V(s * .5, .42, 0), V(s * 1.15, .58, .05), V(s * 1.42, 1.25, .15), V(s * 1.05, 1.95, .3)] : [V(s * .5, .34, 0), V(s * 1.0, .42, .1), V(s * 1.18, .9, .22)], boss ? .23 : .17, .015, 50, 18), hm, 0, Y - .02, 0); for (let i = 1; i < (boss ? 8 : 5); i++) { const o = boss ? [.5 + i * .09 - (i > 4 ? (i - 4) * .05 : 0), .44 + i * .09] : [0, 0]; if (!boss) break; } }
  if (boss) { local(0, Y + .62, -.06, [-.1, 0, 0], 1, () => { put(cyl(.5, .46, .2, 48), g); put(new THREE.TorusGeometry(.48, .04, 10, 60).rotateX(1.57), g); put(new THREE.TorusGeometry(.5, .035, 10, 60).rotateX(1.57), g, 0, .2, 0); for (let i = 0; i < 9; i++) { const a = i * .698 + .35; put(new THREE.ConeGeometry(.1, .38, 4), g, Math.sin(a) * .47, .38, Math.cos(a) * .47, 0, a + .785, 0); put(ball(.05, 2), g, Math.sin(a) * .47, .59, Math.cos(a) * .47); put(smooth(ball(.06, 2)), i % 2 ? mat('#d01c3a', .06, { clearcoat: 1 }) : mat('#2f9fe8', .06, { clearcoat: 1 }), Math.sin(a + .35) * .5, .1, Math.cos(a + .35) * .5); } }); }
  else { put(cyl(.07, .09, .6, 10), M.bark2, 0, -.15, -.1); for (const s of [-1, 1]) local(s * .12, .18, -.05, [0, 0, s * 1.05], 1, () => { put(cyl(.075, .075, .95, 12), b, 0, -.3, 0); for (const k of [-1, 1]) for (const y of [-.3, .65]) put(smooth(ball(.11, 2)), b, k * .07, y, 0); }); }
}

const res = q('res', 1100), n = q('n', 40);
let moment; for (const j of jobs) {
  if (j.startsWith('ev')) { moment ??= (await import('./events.js')).default({ ...T, shot, lantern }); await moment(j); continue; }
  const t0 = performance.now(); T.setSeed(j.startsWith('climb') ? 40 + +j[5] : 5); taken.length = 0;
  if (j.startsWith('tok_')) { TOK[j.slice(4)](); const c = new THREE.PerspectiveCamera(20, 1, .1, 50), big = j === 'tok_boss'; c.position.set(0, big ? 4.0 : 3.6, big ? 10.6 : 8.2); c.lookAt(0, big ? 1.28 : .88, 0); c.updateMatrixWorld(); c.updateProjectionMatrix(); await shot(j, build(), c, q('tres', 560), q('tres', 560), q('tn', 160), MOOD.tok); continue; }
  const act = +j[5], L = layout(act), c = cam(act); await log(j + ' ' + JSON.stringify({ at: Object.fromEntries(L.S.map(s => [s.id, scr(c, s)])), mid: Object.fromEntries(L.L.map(l => [l.a.id + '>' + l.b.id, scr(c, l.at(.5))])), r: +(scr(c, { ...L.S[0], x: L.S[0].x + L.S[0].r })[0] - scr(c, L.S[0])[0]).toFixed(1) }));
  [bog, sunken, peaks][act - 1](L); const s = build(); await log('modelled ' + ((performance.now() - t0) / 1000).toFixed(1) + 's'); await shot(j, s, c, res, Math.round(res / AR), n, MOOD[act], true);
}
}
