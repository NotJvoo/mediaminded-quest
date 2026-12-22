// The Crown of the Beloved: a gold crown with a heart gem (ruby for sets, sapphire for confirms), path traced with three.js,
// plus the sky that opens over it: two banks of cloud and a fan of light, ray marched in WebGL.
import * as THREE from 'three/webgpu';
import { WebGPUPathTracer, TRANSMISSIVE_BACKGROUND_ENVIRONMENT } from 'three-gpu-pathtracer/webgpu';
const Q = new URLSearchParams(location.search), q = (k, d) => Q.has(k) ? +Q.get(k) : d, jobs = (Q.get('job') || 'sets').split(',');
const log = m => fetch('/log', { method: 'POST', body: m });
addEventListener('error', e => log('ERR ' + e.message)); addEventListener('unhandledrejection', e => log('REJ ' + (e.reason?.stack || e.reason)));
const C = h => new THREE.Color(h), P = o => new THREE.MeshPhysicalMaterial(o);
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
let scene = new THREE.Scene(); const add = (g, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, par = scene) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); par.add(o); return o; };

// ---------- the crown ----------
const heart = (s, k = 1) => { const h = new THREE.Shape(); h.moveTo(0, -.62 * s); h.bezierCurveTo(-.18 * s, -.4 * s, -.62 * s, -.12 * s, -.62 * s, .22 * s); h.bezierCurveTo(-.62 * s, .5 * s, -.4 * s, .6 * s, -.28 * s, .6 * s); h.bezierCurveTo(-.14 * s, .6 * s, -.04 * s, .5 * s, 0, .38 * s); h.bezierCurveTo(.04 * s, .5 * s, .14 * s, .6 * s, .28 * s, .6 * s); h.bezierCurveTo(.4 * s, .6 * s, .62 * s, .5 * s, .62 * s, .22 * s); h.bezierCurveTo(.62 * s, -.12 * s, .18 * s, -.4 * s, 0, -.62 * s); return h; };
function crown(kind) {
  const red = kind === 'sets', G = new THREE.Group(); G.rotation.x = q('tilt', .2); scene.add(G); const a = (g, m, x, y, z, rx, ry, rz, par = G) => add(g, m, x, y, z, rx, ry, rz, par);
  const gold = P({ color: C('#ffc24a'), metalness: .9, roughness: .32 }), goldD = P({ color: C('#d48a1e'), metalness: .9, roughness: .38 }), pearl = P({ color: C('#fff4e4'), roughness: .22, clearcoat: .6, clearcoatRoughness: .1 }), diamond = P({ color: C('#eaf6ff'), roughness: .12, clearcoat: .5, clearcoatRoughness: .08 });
  const gem = P({ color: C(red ? '#e0082c' : '#1450f0'), emissive: C(red ? '#6a0010' : '#04185e'), emissiveIntensity: .9, roughness: .1, clearcoat: .8, clearcoatRoughness: .08 }), gem2 = P({ color: C(red ? '#ff5a78' : '#5aa8ff'), roughness: .1, clearcoat: .8, clearcoatRoughness: .08 }), velvet = P({ color: C(red ? '#6e0316' : '#0b1a5c'), roughness: .9 });
  // gold any shinier than this leaves black specks in the path tracer
  const N = 8, R = 1.5, flare = .05, rad = y => R + flare * y + .035 * y * y;
  // the wall: tall points and short ones by turns, scooped between
  const top = t => { const u = t / (2 * Math.PI) * N, k = Math.round(u), d = Math.abs(u - k) * 2, tall = ((k % 2) + 2) % 2 === 0; return .5 + (tall ? 1.05 : .62) * Math.pow(1 - d, 1.4); };
  const nx = 960, ny = 40, T = .055, pos = [], idx = []; for (const side of [1, -1]) for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) { const t = i / nx * 2 * Math.PI, y = j / ny * top(t), r = rad(y) + side * T / 2 * (1 - Math.pow(j / ny, 12)); pos.push(Math.sin(t) * r, y, Math.cos(t) * r); }
  const at = (s, i, j) => (s ? (nx + 1) * (ny + 1) : 0) + i * (ny + 1) + j; for (let s = 0; s < 2; s++) for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const A = at(s, i, j), B = at(s, i + 1, j), D = at(s, i, j + 1), E = at(s, i + 1, j + 1); s ? idx.push(A, D, B, B, D, E) : idx.push(A, B, D, B, E, D); }
  const w = new THREE.BufferGeometry(); w.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); w.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); w.setIndex(idx); w.computeVertexNormals(); a(w, gold);
  // a rounded wire along the top edge of the wall
  const pts = []; for (let i = 0; i < 640; i++) { const t = i / 640 * 2 * Math.PI, y = top(t); pts.push(new THREE.Vector3(Math.sin(t) * rad(y), y, Math.cos(t) * rad(y))); } a(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 1600, .05, 12, true), goldD);
  // the band: two heavy rims with rows of beads
  for (const [y, r] of [[.03, .11], [.5, .075]]) a(new THREE.TorusGeometry(rad(y) + .03, r, 24, 220).rotateX(Math.PI / 2), gold, 0, y, 0); for (let i = 0; i < 84; i++) { const t = i / 84 * 6.2832; for (const y of [.155, .405]) a(new THREE.SphereGeometry(.032, 14, 10), gold, Math.sin(t) * (rad(y) + .05), y, Math.cos(t) * (rad(y) + .05)); }
  const on = (t, y, out = .05) => { const g = new THREE.Group(), r = rad(y) + out; g.position.set(Math.sin(t) * r, y, Math.cos(t) * r); g.rotation.y = t; G.add(g); return g; };
  for (let k = 0; k < N; k++) { const t = k / N * 2 * Math.PI, tall = k % 2 === 0, yT = top(t), tip = on(t, yT, 0);
    a(new THREE.SphereGeometry(tall ? .17 : .125, 36, 26), tall ? pearl : gold, 0, tall ? .15 : .1, 0, 0, 0, 0, tip); a(new THREE.TorusGeometry(tall ? .09 : .07, .03, 12, 30).rotateX(1.5708), goldD, 0, .02, 0, 0, 0, 0, tip);
    if (tall && k) { const g = on(t, .88, .06); a(new THREE.OctahedronGeometry(.2, 0).scale(.72, 1.15, .45), gem2, 0, 0, .02, 0, 0, 0, g); a(new THREE.TorusGeometry(.17, .03, 10, 4).scale(.8, 1.3, 1), goldD, 0, 0, 0, 0, 0, 0, g); }
    if (k) { const g = on(t, .28, .04); a(new THREE.SphereGeometry(.125, 32, 22).scale(1.15, .9, .6), k % 2 ? gem : pearl, 0, 0, .03, 0, 0, 0, g); a(new THREE.TorusGeometry(.135, .03, 12, 40).scale(1.12, .88, 1), goldD, 0, 0, .01, 0, 0, 0, g); }
    { const g = on(t + Math.PI / N, .28, .05); a(new THREE.OctahedronGeometry(.085, 0).scale(1, 1, .6), diamond, 0, 0, .02, 0, 0, 0, g); } }
  // the heart in front
  { const g = on(0, .66, .15); a(new THREE.ExtrudeGeometry(heart(.72), { depth: .06, bevelEnabled: true, bevelSize: .07, bevelThickness: .06, bevelSegments: 6, curveSegments: 30 }), gold, 0, 0, -.12, 0, 0, 0, g);
    const h = new THREE.ExtrudeGeometry(heart(.56), { depth: .04, bevelEnabled: true, bevelSize: .1, bevelThickness: .16, bevelSegments: 2, curveSegments: 7 }).toNonIndexed(); h.computeVertexNormals(); a(h, gem, 0, .01, .02, 0, 0, 0, g);
    const E = heart(.72).getSpacedPoints(44); for (const e of E) a(new THREE.SphereGeometry(.036, 14, 10), diamond, e.x * 1.03, e.y * 1.03, .03, 0, 0, 0, g); }
  // the velvet cap, puffed up between the points
  { const v = new THREE.SphereGeometry(1, 160, 80, 0, 6.2832, 0, 1.5708), p = v.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), t = Math.atan2(x, z), r = Math.hypot(x, z), f = 1 + .05 * Math.abs(Math.sin(t * 4)) * r; p.setXYZ(i, x * 1.46 * f, .2 + Math.pow(y, .8) * .95 * (1 - .16 * Math.exp(-r * r * 9)), z * 1.46 * f); } v.computeVertexNormals(); a(v, velvet); a(new THREE.SphereGeometry(.13, 30, 20), gold, 0, 1.08, 0); }
}

// ---------- clouds and light: one full-screen shader, drawn a strip at a time so the graphics driver never waits long ----------
const NOISE = `#version 300 es
precision highp float; out vec4 o; uniform vec2 res; uniform float seed, side;
float h(vec3 p){p=fract(p*.3183099+.1+seed*.137);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p,int k){float s=0.,a=.5;for(int i=0;i<k;i++){s+=a*n(p);p=p*2.03+vec3(1.7,9.2,3.3);a*=.5;}return s;}
`;
const CLOUD = NOISE + `
// x runs from 0 (outside, solid cloud) to 2 (towards the opening); y from -1 to 1
float dens(vec3 p,int k){ vec3 w=p*1.5+vec3(0,0,seed); float big=fbm(w+vec3(0,0,1.3),3); float e=1.40+.13*sin(p.y*2.6+seed); float m=min((e-p.x)*1.3,(p.y+.80)*1.35+(e-p.x)*.10);
  if(m+big*1.5<.55) return 0.; float b1=1.-abs(fbm(p*3.4+7.+big,k)*2.05-1.), b2=1.-abs(n(p*15.+3.)*2.-1.), b3=n(p*34.);
  return clamp((m+big*1.45-1.28+b1*.62+b2*.13+b3*.07-abs(p.z)*.55)*5.,0.,1.); }
void main(){ vec2 uv=gl_FragCoord.xy/res; float X=side>0.?uv.x:1.-uv.x; vec3 ro=vec3(X*2.,(uv.y*2.-1.)*res.y/res.x*1.57,-.85); vec3 L=vec3(2.35,.55,-.10); float T=1.; vec3 col=vec3(0); const int N=170; float dz=1.7/float(N); float j=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
  for(int i=0;i<N;i++){ vec3 p=ro+vec3(0,0,(float(i)+j)*dz); float d=dens(p,5); if(d>.004){ vec3 l=L-p; float D=length(l); l/=D; float s=0.; for(int k=1;k<=10;k++) s+=dens(p+l*float(k)*float(k)*.0085,4)*float(k)*.36; float lit=exp(-s*.85)+.22*exp(-s*.22); lit*=.95/(.16+D*D*1.5);
      float up=dens(p+vec3(0,.09,-.05),3)+dens(p+vec3(0,.2,-.1),3); vec3 amb=mix(vec3(.018,.014,.045),vec3(.17,.15,.33),exp(-up*1.1)); vec3 c=amb+vec3(1.5,.80,.30)*lit;
      float a=1.-exp(-d*dz*42.); col+=T*a*c; T*=1.-a; if(T<.01)break; } }
  float A=1.-T; vec3 c=col/max(A,.001); c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14); c=pow(clamp(c,0.,1.),vec3(1./2.2)); o=vec4(c,A); }`;
const RAYS = NOISE + `
void main(){ vec2 uv=gl_FragCoord.xy/res; vec2 p=vec2((uv.x-.5)*2.*res.x/res.y, 1.12-uv.y); float a=atan(p.x,p.y), r=length(p); float w=smoothstep(.40,.10,abs(a)); float b=fbm(vec3(a*13.+20.,seed,0.),4)*1.2+fbm(vec3(a*42.+60.,seed+4.,0.),3)*.5; b=smoothstep(.45,1.25,b); float fall=smoothstep(1.12,.35,r)*smoothstep(.0,.16,r);
  float A=clamp((b*.95+.20)*w*fall,0.,1.); o=vec4(mix(vec3(1.,.80,.42),vec3(1.,.96,.82),b),A); }`;
async function shade(name, src, W, H, u) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const gl = cv.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' }), mk = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
  const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 v=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(v*2.-1.,0,1);}')); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, src)); gl.linkProgram(p); gl.useProgram(p);
  gl.uniform2f(gl.getUniformLocation(p, 'res'), W, H); for (const k in u) gl.uniform1f(gl.getUniformLocation(p, k), u[k]); gl.viewport(0, 0, W, H); gl.enable(gl.SCISSOR_TEST); const t0 = performance.now();
  for (let y = 0; y < H; y += 32) { gl.scissor(0, y, W, 32); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.finish(); await new Promise(r => setTimeout(r, 0)); }
  const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); const im = new ImageData(W, H); for (let y = 0; y < H; y++) im.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4); const c2 = document.createElement('canvas'); c2.width = W; c2.height = H; c2.getContext('2d').putImageData(im, 0, 0);
  await fetch('/save/' + name + '.png', { method: 'POST', body: await new Promise(r => c2.toBlob(r, 'image/png')) }); await log(name + ' ' + W + 'x' + H + ' ' + ((performance.now() - t0) / 1000).toFixed(1) + 's');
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
  await log('start ' + (navigator.gpu ? (await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }))?.info?.vendor : 'NO WEBGPU')); const res = q('res', 700), n = q('n', 40), k = q('k', 1);
  for (const j of jobs) {
    if (j === 'sets' || j === 'confirms') { crown(j); await shot('crown_' + j, [0, .86, 4.0, 3.0], res, n); }
    if (j === 'sky') { await shade('cloudL', CLOUD, Math.round(1100 * k), Math.round(700 * k), { seed: q('s1', 3), side: 1 }); await shade('cloudR', CLOUD, Math.round(1100 * k), Math.round(700 * k), { seed: q('s2', 8), side: -1 }); }
    if (j === 'rays') { await shade('rays1', RAYS, 600, 800, { seed: 2 }); await shade('rays2', RAYS, 600, 800, { seed: 9 }); }
  }
  await log('DONE'); await fetch('/done');
})();
