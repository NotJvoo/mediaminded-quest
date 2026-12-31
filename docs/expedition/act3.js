// Act III of the Expedition: The Dead Air Peaks. Its creatures, the backdrop, the fights you play with more than your abilities,
// and the sizing of every fight to the hero in it. index.html passes in what it shares with the other acts (G).
const ACT3 = G => {
const { MON, ART, IMG, HF, W, H } = G, rnd = G.rnd, pick = G.pick, shuffle = G.shuffle, sin = Math.sin, cos = Math.cos, clamp = (x, a, b) => Math.min(b, Math.max(a, x));
// ---------- creatures (modelled in art/act3) ----------
Object.assign(ART, {"lead":{"anims":{"idle":8,"attack":10,"hit":3,"death":8},"fr":false,"fw":104,"fh":88,"bb":[21,12,78,83]},"hound":{"anims":{"idle":8,"attack":11,"hit":3,"death":8},"fr":false,"fw":136,"fh":88,"bb":[21,15,122,82]},"caller":{"anims":{"idle":10,"attack":10,"hit":3,"death":8},"fr":false,"fw":112,"fh":116,"bb":[22,17,79,106]},"yeti":{"anims":{"idle":8,"attack":14,"guard":6,"hit":3,"death":10},"fr":false,"fw":190,"fh":150,"bb":[27,27,146,144]},"banshee":{"anims":{"idle":10,"attack":14,"hit":3,"death":10},"fr":false,"fw":146,"fh":156,"bb":[34,24,108,151]},"wyrm":{"anims":{"idle":10,"attack":14,"attack2":14,"roar":8,"stun":8,"hit":3,"death":14},"fr":false,"fw":240,"fh":176,"bb":[46,15,195,173]},"phone":{"anims":{"idle":8},"fr":false,"fw":52,"fh":52,"bb":[0,0,52,52]},"spike":{"anims":{"idle":1},"fr":false,"fw":34,"fh":84,"bb":[8,0,29,71]},"gem":{"anims":{"idle":1},"fr":false,"fw":72,"fh":72,"bb":[4,1,70,71]},"block":{"anims":{"idle":1},"fr":false,"fw":84,"fh":84,"bb":[8,4,81,83]}});
Object.assign(MON, {
  // secs: how long the hero needs to beat it on their own damage · bite: share of the hero's health each hit takes. size() turns them into numbers.
  lead: { n: 'Cold Lead', secs: 5.2, bite: .040, iv: 1.7, c: '#dfeaf6', art: 'lead', sc: 2, a3: 1 },
  hound: { n: 'Static Hound', secs: 4.2, bite: .031, iv: 1.15, c: '#8fb4e8', art: 'hound', sc: 2, a3: 1 },
  caller: { n: 'Cold Caller', secs: 4.8, bite: .034, iv: 1.6, c: '#4a5cb0', art: 'caller', sc: 2, fly: 1, a3: 1, cast: { name: 'Cold Call', every: 7, dur: .9, kind: 'a3', run: 'mark', unstop: 1, hint: 'step off the marked spot' } },
  yeti: { n: 'Gatekeeper Yeti', secs: 15, bite: .052, iv: 2, c: '#e6edf6', art: 'yeti', sc: 1.75, a3: 1, elite: 1,
    casts: [{ name: 'Gate’s Closed', every: 6.5, dur: .8, kind: 'a3', run: 'gate', unstop: 1, hint: 'smash the padlock' }, { name: 'Not Today', every: 5.5, dur: 2, kind: 'slam', pct: .3, aim: 1, hint: 'step aside, stun or shield' }] },
  banshee: { n: 'Do-Not-Call Banshee', secs: 14, bite: .044, iv: 1.6, c: '#bfe6ea', art: 'banshee', sc: 1.75, a3: 1, elite: 1,
    casts: [{ name: 'Phone Tag', every: 6, dur: 1, kind: 'a3', run: 'tag', n: 1, unstop: 1, hint: 'hit it back when it reaches the ring' }, { name: 'Last Notice', every: 5.5, dur: 1.9, kind: 'slam', pct: .28, aim: 2, hint: 'find the safe spot' }] },
  boss3: { n: 'Hrimvoss, the Voice on Hold', secs: 80, bite: .018, iv: 1.9, c: '#8fd0ff', art: 'wyrm', sc: 1.7, a3: 1, boss: 1, gold: 150, auto: 'attack2', rank: '  ·  LAST CALL', cast: { name: 'Frozen Breath', every: 99, dur: 2.4, kind: 'slam', pct: .42 } },
});
const MAP = { name: 'The Dead Air Peaks', boss: 'boss3', first: ['lead', 'hound'], trash: ['lead', 'hound', 'caller'], elites: ['yeti', 'banshee'], adds: ['lead', 'hound', 'caller'], gold: 2.2, mimic: 0, foes: 'the cold ones',
  act: 'III', win: 'hrimvoss', story: 'Every call that ever dropped ended up on this mountain, and something is still waiting on the line. The Peaks measure whoever climbs them: the stronger your hero, the stronger everything up here.' };
const files = Object.keys(ART).filter(k => ['lead', 'hound', 'caller', 'yeti', 'banshee', 'wyrm', 'phone', 'spike', 'gem', 'block'].includes(k)); let loaded = false;
function load() { if (loaded) return; loaded = true; files.forEach(k => Object.keys(ART[k].anims).forEach(a => { const im = new Image(); im.src = `art/${k}_${a}.png`; IMG[k + '_' + a] = im; })); IMG.pass = Object.assign(new Image(), { src: 'art/pass.webp' }); }

// ---------- how strong is this hero? ----------
// Damage per second on one target, from their level, class, gear and the abilities they picked. Every fight in the Peaks is built from it.
function power(R) {
  const m = R.m, base = R.atk * m.dmg * (1 + m.crit); let per = m.spd / R.iv, mult = 1, mend = 0, safe = 0;
  R.abil.forEach(k => { const a = G.AB[k], x = G.MULT[a[1]] * m.pow, cd = G.CD[a[1]] * m.cdr, u = G.UTIL[a[2]]; if (['shield', 'heal', 'stun', 'stunall'].includes(a[5]) || (u && u.heal) || (u && ['evade', 'hide', 'blind', 'disarm', 'redeem', 'guard', 'soul', 'spirit', 'ward'].includes(u.m))) safe += a[5] === 'shield' || a[5] === 'heal' || u ? 1 : .5;
    if (u) { if (u.m === 'ambush' || u.m === 'hide') per += (u.x - 1) * .8 / cd; if (u.m === 'expose' || u.m === 'track') mult += u.x * Math.min(1, u.t / cd); return; }
    if (a[5] === 'heal') mend += .18 * x / cd; const hit = { nuke: 6.5, execute: 4.4, aoe: 5.5, dot: 8, stun: 1.8, stunall: .6, summon: .55 * 12 }[a[5]]; if (hit) per += hit * x / cd;
    if (a[5] === 'buff') { const up = Math.min(1, 7 / cd); mult += up * .6 * Math.sqrt(x); per += up * .35 * m.spd / R.iv; } });
  const dps = base * per * mult, regen = m.leech * dps / R.max + (m.wind ? .003 : 0) + mend * .8; const kit = [.74, .82, .9, .97, 1.03, 1.08, 1.1][Math.min(6, Math.round(safe * 2))] * clamp(Math.pow(dps / 70, .16), .96, 1.28) * 1.05; return { dps, regen, kit, grit: (.86 + Math.min(.4, regen * 12)) * kit };   // kit: a hero with nothing to shield, heal or evade with takes softer hits
}
const REF = 62;   // the damage of a level 10 hero in plain gear: a stronger one still wins a little sooner, never a lot
function size(t, d) {
  const R = G.R, p = R.pw || (R.pw = power(R)), edge = Math.pow(REF / p.dps, .05), row = t.boss ? 1 : 1 + .07 * (d - 1);
  return { hp: Math.round(p.dps * t.secs * edge * row), atk: R.max * t.bite * p.kit * row * (1 + Math.min(1.7, p.regen * 42)) };
}

// ---------- the ground you can move on ----------
const SPOT = [92, 195, 298], near = x => SPOT.reduce((b, s, i) => Math.abs(s - x) < Math.abs(SPOT[b] - x) ? i : b, 0);
function begin() { const B = G.B; G.HX = SPOT[1]; B.a3 = { spot: 1, hop: 0, mx: [], frost: null, said: '', sayT: 0, sayC: '', aur: 0, sc: 0, calm: 3.2, seq: 0, gates: [.7, .35], hurt: {}, lock: 0, ptr: null }; }
function go(i) { const A = G.B.a3; i = clamp(i, 0, 2); if (A.ice || G.B.over || i === A.spot) return; A.spot = i; A.hop = .22; G.snd('hop'); }
const say = (t, c = '#ffe07a', s = 1.6) => { const A = G.B.a3; A.said = t; A.sayC = c; A.sayT = s; };
const boss = () => G.B.foes.find(e => e.t.boss && !e.dead);
const hurt = (pct, src, why) => { const B = G.B, was = G.R.hp; G.hitHero(G.R.max * pct * G.R.pw.grit, src, true); if (G.R.hp < was) B.a3.hurt[why] = (B.a3.hurt[why] || 0) + 1; };
const bits = (x, y, n = 14, c = ['#d8f6ff', '#8fd6ff', '#3f8fd8']) => { for (let i = 0; i < n; i++) G.burst(x, y, pick(c), 1, 230); };
const pic = (c, k, x, y, sc, f = 0, foot, o = {}) => { const A = ART[k], im = IMG[k + '_idle'], b = A.bb; if (!im || !im.complete || !im.naturalWidth) return; c.save(); c.imageSmoothingEnabled = false; if (o.a != null) c.globalAlpha = o.a; if (o.glow) { c.shadowColor = o.glow; c.shadowBlur = o.blur || 18; } c.drawImage(im, f * A.fw, 0, A.fw, A.fh, Math.round(x - (b[0] + b[2]) / 2 * sc), Math.round(foot ? y - b[3] * sc : y - (b[1] + b[3]) / 2 * sc), A.fw * sc, A.fh * sc); c.restore(); };
const label = (c, t, x, y, s, col, w = 4) => { c.font = `800 ${s}px Cinzel`; c.textAlign = 'center'; c.lineWidth = w; c.strokeStyle = '#04081c'; c.strokeText(t, x, y); c.fillStyle = col; c.fillText(t, x, y); };

// ---------- the mechanics ----------
// Each one lives in B.a3.mx: step(dt) returns false when it's over, draw(c) paints it, tap(x, y) answers a click and key() the space bar.
const botOK = () => G.BOT != null && Math.random() < G.BOT;
// Icicles fall on marked spots: be somewhere else.
function icefall(src, spots, warn, pct) {
  const A = G.B.a3, good = botOK(), safe = [0, 1, 2].filter(i => !spots.includes(i)); let moved = false;
  A.mx.push({ k: 'ice', t: 0, spots, step(dt) { this.t += dt; if (good && !moved && this.t > warn * .45 && spots.includes(A.spot) && !A.ice) { moved = true; go(safe.reduce((b, i) => Math.abs(i - A.spot) < Math.abs(b - A.spot) ? i : b, safe[0])); }
      if (this.t < warn) return true; G.B.shake = .28; G.snd('crash'); spots.forEach(i => { bits(SPOT[i], HF - 12, 16); G.ring(SPOT[i], HF - 6, '#8fd6ff', 70, .4); }); if (spots.some(i => Math.abs(SPOT[i] - G.HX) < 50)) hurt(pct, src, 'ice'); return false; },
    under(c) { spots.forEach(i => zone(c, i, this.t / warn, this.t)); },
    draw(c) { const f = clamp((this.t - warn + .34) / .34, 0, 1); spots.forEach(i => { const y = f ? -30 + (HF + 26) * f * f : 34 + Math.min(1, this.t * 3) * 14 - 40 + sin(this.t * 40) * 1.5; pic(c, 'spike', SPOT[i], y + 60, 1.7, 0, true, { glow: '#3fa8ff', blur: 10 }); }); } });
}
// Phone Tag: a frozen receiver flies back and forth, faster every time. Hit it when it's inside the ring.
function tag(src, n, pct) {
  const A = G.B.a3, y0 = src.t.boss ? 150 : src.y - 20; let left = n, dir = -1, x = src.x - 60, sp = 235, miss = 0, spin = 0, good = botOK();
  const ringX = () => G.HX + 66, win = () => 34 + sp * .045, back = () => { G.snd('bat'); dir = 1; sp *= 1.28; left--; G.heroAnim('atk', .35); bits(x, 240, 8); say('RETURNED!', '#ffe07a', .7); };
  const swing = () => { if (dir > 0 || miss > 0) return; if (Math.abs(x - ringX()) < win()) back(); else { miss = .4; G.float(ringX(), 196, x > ringX() ? 'TOO SOON' : 'TOO LATE', '#ff9a8a', 17); } };
  A.mx.push({ k: 'tag', t: 0, step(dt) { this.t += dt; miss = Math.max(0, miss - dt); spin += dt * (10 + sp * .02); x += dir * sp * dt;
      if (good && dir < 0 && x - ringX() < 6) swing();
      if (dir < 0 && x < G.HX - 6) { bits(G.HX, 250, 16); G.snd('crash'); hurt(pct, src, 'tag'); return false; }
      if (dir > 0 && x > src.x - 50) { if (src.dead) return false; if (left > 0) { dir = -1; sp *= 1.12; good = botOK(); G.snd('bat'); G.burst(x, y0, '#ff5a4a', 10); src.anim = 'attack2' in ART[src.t.art].anims ? 'attack2' : 'attack'; src.animT = .5; return true; }
        G.burst(x, y0, '#ffd21f', 30, 300); G.B.shake = .35; G.snd('win'); say('WRONG NUMBER!', '#ffd21f', 1.4); src.stun = Math.max(src.stun, 2.6); src.cast = null; src.anim = 'stun' in ART[src.t.art].anims ? 'stun' : 'hit'; G.hitFoe(src, G.R.atk * (src.t.boss ? 14 : 9), {}); return false; }
      return !src.dead; },
    draw(c) { const y = 236 + (y0 - 236) * clamp((x - ringX()) / Math.max(60, src.x - 60 - ringX()), 0, 1) - sin(clamp((x - ringX()) / (src.x - ringX()), 0, 1) * 3.14) * 34, near = Math.abs(x - ringX()) < win() && dir < 0; c.save(); c.lineWidth = near ? 6 : 3; c.strokeStyle = near ? '#ffe07a' : miss ? '#ff6b52' : '#9fe6ffcc'; c.setLineDash(near ? [] : [9, 7]); c.lineDashOffset = -this.t * 30; c.beginPath(); c.arc(ringX(), 236, 36, 0, 6.28); c.stroke(); c.restore(); c.strokeStyle = '#8fd6ff55'; c.lineWidth = 10; c.beginPath(); c.moveTo(x, y); c.lineTo(x - dir * 46, y - 4); c.stroke(); pic(c, 'phone', x, y, 1.5, Math.floor(spin) % 8, false, { glow: dir < 0 ? '#ff5a4a' : '#ffe07a', blur: 22 }); if (near) label(c, 'NOW!', ringX(), 188, 20, '#ffe07a'); },
    tap(px, py) { swing(); return true; }, key() { swing(); } });
}
// The yeti hides behind his gate: smash the padlock before he shoves it at you.
function gate(src) {
  const A = G.B.a3, need = 7; let got = 0, t = 0, bot = 0, good = botOK(), shake = 0; src.ward = .1; src.hold = 'guard';
  const hit = () => { got++; shake = .12; const x = src.x - 64, y = src.fy - 92; G.burst(x, y, '#ffd21f', 9, 200); G.snd('clang'); if (got >= need) { src.ward = 0; src.hold = null; src.exposeT = 5; src.exposeX = .4; src.stun = 3; bits(x, y, 20, ['#e2a83a', '#8793a6', '#fff']); G.B.shake = .3; G.snd('win'); say('GATE’S OPEN!', '#ffd21f'); } };
  A.mx.push({ k: 'gate', step(dt) { t += dt; shake = Math.max(0, shake - dt); if (src.dead) return false; if (good && (bot += dt) > .3) { bot = 0; hit(); } if (got >= need) return false; if (t > 6.2) { src.ward = 0; src.hold = null; src.anim = 'attack'; src.animT = .5; G.ring(G.HX, HF - 40, '#ff5a3c', 150, .5); hurt(.36, src, 'gate'); return false; } return true; },
    draw(c) { const x = src.x - 64 + sin(shake * 90) * 4, y = src.fy - 92, k = 1 - t / 6.2; c.save(); c.lineWidth = 5; c.strokeStyle = '#04081caa'; c.beginPath(); c.arc(x, y, 34, 0, 6.28); c.stroke(); c.strokeStyle = k < .35 ? '#ff5a3c' : '#ffd21f'; c.beginPath(); c.arc(x, y, 34, -1.57, -1.57 + 6.28 * k); c.stroke(); c.restore(); for (let i = 0; i < need; i++) { c.fillStyle = i < got ? '#ffd21f' : '#0a1230'; c.strokeStyle = '#ffe9a0'; c.lineWidth = 1.5; c.beginPath(); c.arc(x + (i - 3) * 13, y + 50, 4.5, 0, 6.28); c.fill(); c.stroke(); } label(c, 'SMASH THE LOCK', x, y - 44, 15, '#ffe07a'); },
    tap(x, y) { if (Math.hypot(x - (src.x - 64), y - (src.fy - 92)) < 74) { hit(); return true; } }, key: hit });
}
// On Hold: the hero is frozen solid. Tap to crack the ice; it hurts while it lasts.
function hold(src) {
  const B = G.B, h = B.hero, A = B.a3; if (h.evadeT > 0 || h.hideT > 0 || src.blindT > 0) { G.float(G.HX, 180, 'MISSED', '#bfe6ff', 24); return; }
  if (h.shield > 0) { h.shield = 0; h.shieldT = 0; G.float(G.HX, 170, 'SHIELD FROZE INSTEAD', '#8fd0ff', 18); bits(G.HX, 260, 18); return; }
  const need = 9; let got = 0, acc = 0, bot = 0, t = 0, wob = 0; const speed = G.BOT == null ? 0 : .16 + (1 - G.BOT) * .3; A.ice = true; G.snd('freeze'); bits(G.HX, 260, 20); A.hurt.hold = (A.hurt.hold || 0) + 1; say('ON HOLD! TAP TO BREAK FREE', '#9fe6ff', 9);
  const crack = () => { got++; wob = .12; G.snd('clang'); bits(G.HX + rnd(-30, 30), rnd(220, 300), 6); if (got >= need) { A.ice = false; A.sayT = 0; bits(G.HX, 260, 34); B.shake = .3; G.snd('crash'); say('BACK ON THE LINE!', '#ffe07a', 1); } };
  A.mx.push({ k: 'hold', step(dt) { t += dt; wob = Math.max(0, wob - dt); if (speed && (bot += dt) > speed) { bot = 0; crack(); } if (got >= need) return false; acc += dt; if (acc >= 1) { acc -= 1; G.hitHero(G.R.max * .035, null, false); } if (t > 9) { A.ice = false; return false; } return true; },
    draw(c) { const x = G.HX + sin(wob * 120) * 4; pic(c, 'block', x, HF + 8, 1.9, 0, true, { a: .6 - got / need * .2, glow: '#7fd8ff', blur: 16 }); c.save(); c.strokeStyle = '#f2fdff'; c.lineWidth = 2.5; for (let i = 0; i < got; i++) { const a = i * 2.4, s = 14 + i * 5; c.beginPath(); c.moveTo(x, 262); c.lineTo(x + cos(a) * s, 262 + sin(a) * s); c.lineTo(x + cos(a + .35) * s * 1.7, 262 + sin(a + .35) * s * 1.6); c.stroke(); } c.restore(); c.fillStyle = '#04081ccc'; c.fillRect(x - 52, 160, 104, 12); c.fillStyle = '#9fe6ff'; c.fillRect(x - 50, 162, 100 * got / need, 8); },
    tap() { crack(); return true; }, key: crack });
}
// Do Not Disturb: nothing gets through until you dial the number. Every right digit rings; a wrong one bites.
const DTMF = { 1: [697, 1209], 2: [697, 1336], 3: [697, 1477], 4: [770, 1209], 5: [770, 1336], 6: [770, 1477], 7: [852, 1209], 8: [852, 1336], 9: [852, 1477], 0: [941, 1336] };
function dial(src, len, time, swap) {
  const B = G.B, A = B.a3, PLACE = [[96, 118], [226, 96], [356, 118], [96, 222], [226, 206], [356, 222]]; let num, keys, at, t, jam = 0, bot = 0, sw = 0, tries = 0; src.ward = 1; src.hold = 'roar'; src.cast = null; A.mx = A.mx.filter(m => m.k !== 'ice' && m.k !== 'tag'); B.shake = .4; G.snd('roar'); say('DO NOT DISTURB', '#ff9a8a', 1.6);
  const deal = () => { const d = shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]).slice(0, 6); num = d.slice(0, len); at = 0; t = 0; sw = 0; const pl = shuffle([0, 1, 2, 3, 4, 5]); keys = d.map((v, i) => ({ v, p: pl[i], x: 560, y: 150, ok: false, r: rnd(0, 6) })); }; deal();
  const press = k => { if (jam > 0 || k.ok) return; if (k.v === num[at]) { k.ok = true; at++; G.tone(DTMF[k.v]); G.burst(k.x, k.y, '#ffe07a', 14); if (at === len) { src.ward = 0; src.hold = null; src.stun = 5; src.exposeT = 5; src.exposeX = .5; src.anim = 'stun'; B.shake = .5; G.snd('win'); keys.forEach(q => bits(q.x, q.y, 10)); G.burst(src.x, 200, '#ffd21f', 46, 380); say('CALL CONNECTED!', '#ffd21f', 2); A.calm = 5.6; } }
    else { jam = .7; G.snd('bad'); bits(k.x, k.y, 10, ['#ff6b52', '#ffb3a0']); hurt(.09, src, 'dial'); say('WRONG NUMBER', '#ff9a8a', .8); } };
  A.mx.push({ k: 'dial', step(dt) { if (at === len || src.dead) return false; t += dt; jam = Math.max(0, jam - dt); keys.forEach(k => { const [px, py] = PLACE[k.p], s = Math.min(1, dt * 7); k.x += (px - k.x) * s; k.y += (py + sin(t * 1.7 + k.r) * 5 - k.y) * s; });
      if (swap && t > 1 && (sw += dt) > 3.4) { sw = 0; const pl = shuffle(keys.map(k => k.p)); keys.forEach((k, i) => k.p = pl[i]); G.snd('hop'); }
      if (G.BOT != null && t > .9 && (bot += dt) > .75) { bot = 0; press(Math.random() < .45 + G.BOT * .55 ? keys.find(k => k.v === num[at]) : pick(keys.filter(k => !k.ok))); }
      if (t > time) { tries++; G.snd('crash'); B.shake = .4; bits(G.HX, 240, 26); hurt(.3, src, 'dial'); say('CALL FAILED. NEW NUMBER', '#ff9a8a', 1.4); deal(); } return true; },
    draw(c) { const w = 60 + len * 46, x0 = 226 - w / 2; c.fillStyle = '#04081ce0'; c.strokeStyle = '#9fe6ff'; c.lineWidth = 2; c.beginPath(); c.roundRect(x0, 8, w, 44, 10); c.fill(); c.stroke(); num.forEach((d, i) => label(c, i < at ? '✓' : d, 226 + (i - (len - 1) / 2) * 46, 40, 30, i < at ? '#7fd65a' : i === at ? '#ffe07a' : '#cfe6ff')); c.fillStyle = '#04081c'; c.fillRect(x0 + 10, 55, w - 20, 7); c.fillStyle = t / time > .65 ? '#ff5a3c' : '#9fe6ff'; c.fillRect(x0 + 11, 56, (w - 22) * (1 - t / time), 5);
      keys.forEach(k => { if (k.ok) return; pic(c, 'gem', k.x, k.y, 1.3, 0, false, { a: jam ? .55 : 1, glow: '#4fb8ff', blur: 16 }); label(c, k.v, k.x, k.y + 13, 36, jam ? '#ffb3a0' : '#fff', 6); });
      c.save(); c.globalAlpha = .28 + sin(t * 5) * .06; const g = c.createRadialGradient(src.x, 200, 60, src.x, 200, 160); g.addColorStop(0, '#8fd6ff22'); g.addColorStop(.85, '#8fd6ffaa'); g.addColorStop(1, '#fff'); c.fillStyle = g; c.beginPath(); c.ellipse(src.x, 206, 158, 142, 0, 0, 6.28); c.fill(); c.restore(); },
    tap(x, y) { let b = null, bd = 60; keys.forEach(k => { const d = Math.hypot(k.x - x, k.y - y); if (!k.ok && d < bd) { bd = d; b = k; } }); if (b) press(b); return true; },
    digit(v) { const k = keys.find(q => q.v === v && !q.ok); k ? press(k) : (jam = Math.max(jam, .3)); } });
}
// Whiteout: frost creeps over the whole view. Wipe it off to see what's coming.
function whiteout() {
  const A = G.B.a3; if (!A.fc) { A.fc = Object.assign(document.createElement('canvas'), { width: 400, height: 190 }); A.fx = A.fc.getContext('2d'); }
  const x = A.fx; x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, 400, 190); const g = x.createLinearGradient(0, 0, 400, 190); g.addColorStop(0, '#dff3ff'); g.addColorStop(.5, '#a9d3f2'); g.addColorStop(1, '#e8f8ff'); x.fillStyle = g; x.fillRect(0, 0, 400, 190);
  for (let i = 0; i < 70; i++) { x.save(); x.translate(rnd(0, 400), rnd(0, 190)); x.rotate(rnd(0, 6)); x.strokeStyle = pick(['#ffffffcc', '#ffffff88', '#7fb8e6aa']); x.lineWidth = rnd(.5, 1.6); const l = rnd(10, 34); for (let a = 0; a < 6; a++) { x.rotate(1.047); x.beginPath(); x.moveTo(0, 0); x.lineTo(l, 0); for (let b = .35; b < 1; b += .25) { x.moveTo(l * b, 0); x.lineTo(l * b + l * .16, l * .16); x.moveTo(l * b, 0); x.lineTo(l * b + l * .16, -l * .16); } x.stroke(); } x.restore(); }
  A.frost = { t: 0, a: 0 }; G.snd('freeze'); say('WHITEOUT! WIPE THE FROST AWAY', '#fff', 1.8);
}
function wipe(x, y) { const A = G.B && G.B.a3; if (!A || !A.frost) return; const c = A.fx, p = A.ptr || [x, y]; c.globalCompositeOperation = 'destination-out'; c.lineCap = 'round'; c.lineWidth = 44; c.strokeStyle = '#000'; c.beginPath(); c.moveTo(p[0] / 2, p[1] / 2); c.lineTo(x / 2 + .1, y / 2); c.stroke(); A.ptr = [x, y]; }

// ---------- Hrimvoss ----------
const MOVE = {
  breath: { name: 'Frozen Breath', dur: 2.3, kind: 'slam', pct: .4, anim: 'attack', every: 0, aim: 2, hint: 'find the safe spot, stun or shield' },
  claw: { name: 'Disconnect', dur: 1.9, kind: 'slam', pct: .26, anim: 'attack2', unstop: 1, every: 0, aim: 1, hint: 'step aside' },
  ice: { name: 'Icefall', dur: .9, kind: 'a3', run: 'ice', anim: 'attack2', unstop: 1, every: 0, hint: 'move off the red spots' },
  tag: { name: 'Phone Tag', dur: 1, kind: 'a3', run: 'tag', anim: 'attack', unstop: 1, every: 0, hint: 'hit it back when it reaches the ring' },
  hold: { name: 'Please Hold', dur: 1.5, kind: 'a3', run: 'hold', anim: 'attack', unstop: 1, every: 0, hint: 'shield or evade, or tap to break free' },
};
const PLAN = [['ice', 'tag', 'breath'], ['ice', 'hold', 'tag', 'breath', 'claw'], ['ice', 'tag', 'hold', 'ice', 'breath', 'claw']];
const run = {
  mark: e => icefall(e, [G.B.a3.spot], 1.35, .17), gate, hold: e => { hold(e); const A = G.B.a3; if (A.ice) G.B.pend.push({ t: 1.2, f: () => { if (!e.dead && !G.B.over) icefall(e, [A.spot], 2.5, .2); } }); },
  tag: (e, c) => tag(e, c.n || e.phase + 1, e.t.boss ? .25 : .22),
  ice: e => { const p = e.phase, A = G.B.a3, waves = [2, 2, 3][p], gap = [1.75, 1.5, 1.2][p]; for (let i = 0; i < waves; i++) G.B.pend.push({ t: i * gap + .01, f: () => { if (e.dead || G.B.over) return; const s = A.spot, o = [0, 1, 2].filter(j => j !== s); icefall(e, p === 0 && i === 0 ? [s] : [s, pick(o)], [1.5, 1.3, 1.08][p], .2); } }); A.calm = waves * gap + 1; },
};
function wyrm(e, dt) {
  const B = G.B, A = B.a3; e.floor = A.gates.length ? Math.ceil(e.max * A.gates[0]) : 0; if (e.ward) return;
  if (A.gates.length && e.hp <= e.floor + 1) { A.gates.shift(); e.phase++; e.floor = A.gates.length ? Math.ceil(e.max * A.gates[0]) : 0; A.seq = 0; e.stun = 0; if (e.phase === 2) { e.iv *= .78; A.angry = 1; } dial(e, e.phase === 1 ? 4 : 5, e.phase === 1 ? 14 : 15, e.phase === 2); return; }
  if (e.stun > 0 || e.cast || A.mx.length) return; A.calm -= dt; if (A.calm > 0) return;
  if (e.phase === 2 && !A.frost && A.seq % 4 === 0 && A.white !== A.seq) { A.white = A.seq; whiteout(); }
  const p = PLAN[e.phase], m = MOVE[p[A.seq++ % p.length]]; A.calm = [2.7, 2.1, 1.5][e.phase]; G.startCast(e, m);
}
// ---------- every frame ----------
function step(dt) {
  const B = G.B, A = B.a3, tx = SPOT[A.spot], d = tx - G.HX; A.hop = Math.max(0, A.hop - dt); A.sayT = Math.max(0, A.sayT - dt); G.HX = Math.abs(d) < 6 ? tx : G.HX + Math.sign(d) * Math.min(Math.abs(d), 620 * dt); A.aur += ((A.angry ? 1 : 0) - A.aur) * dt;
  if (B.over) { A.mx = []; A.frost = null; A.ice = false; return; }
  A.mx = A.mx.filter(m => m.done !== 1 && m.step(dt) !== false);
  if (A.frost) { A.frost.t += dt; A.frost.a = Math.min(1, A.frost.t * 1.2) * clamp((13 - A.frost.t) / 2, 0, 1); if (G.BOT != null && A.frost.t > 1.5) A.frost.a *= .3; if (A.frost.t > 13) A.frost = null; }
  if (G.BOT != null) B.foes.forEach(e => { const q = e.cast; if (q && q.good && q.el > q.dur * .5 && q.spots.includes(A.spot) && !A.ice) { q.good = false; go([1, 0, 2].find(i => !q.spots.includes(i))); } });
  const e = boss(); if (e && e.key === 'boss3') wyrm(e, dt);
}
const resolve = (e, c) => run[c.run](e, c);
// An aimed attack marks one spot (where the hero stands) or two; caught() says whether the hero is still there when it lands.
function aim(e, c) { if (!c.aim || !G.B.a3) return; const s = G.B.a3.spot, o = [0, 1, 2].filter(i => i !== s); e.cast.spots = c.aim === 2 ? [s, pick(o)] : [s]; e.cast.good = botOK(); }
function caught(e, c) { if (c.spots.some(i => Math.abs(SPOT[i] - G.HX) < 50)) { G.B.a3.hurt.aim = (G.B.a3.hurt.aim || 0) + 1; return true; } c.spots.forEach(i => { bits(SPOT[i], HF - 14, 14); G.ring(SPOT[i], HF - 8, '#8fd6ff', 80, .4); }); G.B.shake = .2; G.snd('crash'); G.float(G.HX, 180, 'DODGED!', '#bfe6ff', 20); return false; }
const zone = (c, i, k, t, col = '#ff2f2f', rim = '#ffd0c8') => { c.save(); c.translate(SPOT[i], HF + 2); c.shadowColor = col; c.shadowBlur = 18; c.globalAlpha = .62 + .3 * k + sin(t * 22) * .08; c.fillStyle = col; c.beginPath(); c.ellipse(0, 0, 46, 12, 0, 0, 6.28); c.fill(); c.shadowBlur = 0; c.globalAlpha = 1; c.lineWidth = 2.5; c.strokeStyle = rim; c.stroke(); c.fillStyle = '#1a0510'; c.globalAlpha = .5; c.beginPath(); c.ellipse(0, 0, 46 * k, 12 * k, 0, 0, 6.28); c.fill(); c.restore(); };
// a stopped or guarded foe takes less, and Hrimvoss can't be pushed past a phone call
function armor(e, d) { if (e.ward === 1) { if (!e.wardT || G.B.t - e.wardT > .7) { e.wardT = G.B.t; G.float(e.x, 120, 'DO NOT DISTURB', '#9fe6ff', 15); } return 0; } if (e.ward) d *= e.ward; if (e.floor) d = Math.min(d, Math.max(0, e.hp - e.floor)); return d; }
function tap(x, y) { const A = G.B.a3; if (G.B.over) return; A.ptr = [x, y]; if (A.frost) wipe(x, y); for (const k of ['hold', 'dial', 'gate']) for (const m of A.mx) if (m.k === k && m.tap(x, y)) return; const tg = A.mx.find(m => m.k === 'tag'); if (tg && Math.abs(x - G.HX - 60) < 120 && y > 130) { tg.tap(x, y); return; } if (x < 370 && y > 90) go(near(x)); else if (tg) tg.tap(x, y); }
function key(e) {
  const A = G.B.a3, k = e.key; if (G.B.over) return false; if (k === 'ArrowLeft' || k === 'a' || k === 'A') { go(A.spot - 1); return true; } if (k === 'ArrowRight' || k === 'd' || k === 'D') { go(A.spot + 1); return true; }
  const dl = A.mx.find(m => m.k === 'dial'); if (dl && /^[0-9]$/.test(k)) { dl.digit(+k); return true; }
  if (k === ' ') { if (e.repeat) return true; const m = ['hold', 'tag', 'gate'].map(n => A.mx.find(q => q.k === n)).find(Boolean); if (m) m.key(); return true; } return false; }

// ---------- drawing ----------
const flakes = Array.from({ length: 110 }, () => [Math.random() * 900, Math.random() * 420, .4 + Math.random() * 1.6, Math.random() * 6]), stars = Array.from({ length: 70 }, () => [Math.random() * W, Math.random() * 170, Math.random() * 6, Math.random() < .2 ? 2 : 1]);
function back(c, t) {
  const A = G.B.a3, r = A.aur, g = c.createLinearGradient(0, 0, 0, 300); g.addColorStop(0, '#070b26'); g.addColorStop(.6, '#142a5c'); g.addColorStop(1, '#2c5a92'); c.fillStyle = g; c.fillRect(-20, -20, W + 40, H + 40);
  stars.forEach(([x, y, p, s]) => { c.globalAlpha = .45 + sin(t * 2 + p) * .35; c.fillStyle = '#fff'; c.fillRect(x, y, s, s); }); c.globalAlpha = 1;
  c.save(); c.globalCompositeOperation = 'lighter'; for (let b = 0; b < 3; b++) { const hue = (b === 1 ? 175 : b ? 265 : 150) * (1 - r) + (345 + b * 12) * r; for (let x = -10; x < W + 10; x += 10) { const y = 60 + b * 22 + sin(x * .011 + t * .35 + b * 2) * 26 + sin(x * .027 - t * .5) * 10, h = 54 + sin(x * .05 + t * .9 + b) * 22, a = (.12 + .1 * sin(x * .017 + t * .6 + b * 1.7)) * (1 + r * .5), v = c.createLinearGradient(0, y - h, 0, y + 14); v.addColorStop(0, `hsla(${hue},90%,60%,0)`); v.addColorStop(.75, `hsla(${hue},90%,58%,${Math.max(0, a)})`); v.addColorStop(1, `hsla(${hue},95%,70%,0)`); c.fillStyle = v; c.fillRect(x, y - h, 10.5, h + 14); } } c.restore();
  if (IMG.pass && IMG.pass.complete && IMG.pass.naturalWidth) c.drawImage(IMG.pass, 0, 0, W, H);
  if (r > .02) { c.fillStyle = `rgba(150,10,50,${r * .16})`; c.fillRect(-20, -20, W + 40, H + 40); }
  SPOT.forEach((x, i) => { c.globalAlpha = i === A.spot ? .5 : .26; c.fillStyle = '#bfe8ff'; c.beginPath(); c.ellipse(x, HF + 3, 44, 10, 0, 0, 6.28); c.fill(); c.globalAlpha = i === A.spot ? .9 : .5; c.strokeStyle = '#e8faff'; c.lineWidth = 1.5; c.stroke(); }); c.globalAlpha = 1;
  A.mx.forEach(m => m.under && m.under(c)); G.B.foes.forEach(e => { if (!e.dead && e.cast && e.cast.spots) e.cast.spots.forEach(i => zone(c, i, e.cast.el / e.cast.dur, t)); });
}
function front(c, t) {
  const A = G.B.a3; A.mx.forEach(m => m.draw(c));
  c.fillStyle = '#fff'; const wind = 26 + A.aur * 130; flakes.forEach(([x, y, s, p]) => { c.globalAlpha = .3 + s * .3; const px = (((x - t * wind * s + sin(t + p) * 8) % 840) + 840) % 840 - 20, py = (y + t * 34 * s) % 400 - 10; c.fillRect(px, py, s * 1.5, s * 1.5); }); c.globalAlpha = 1;
  if (A.frost) { c.save(); c.globalAlpha = A.frost.a * .93; c.drawImage(A.fc, 0, 0, W, H); c.restore(); }
  // phones: the hint under the cast bar would be tiny, so it's written large
  const small = c.canvas.clientWidth && c.canvas.clientWidth < 520, hint = small && (G.B.foes.find(e => !e.dead && e.cast && e.cast.hint) || {}).cast; if (hint && A.sayT <= 0) label(c, hint.hint.toUpperCase(), 400, 92, hint.hint.length > 30 ? 25 : 30, '#ffe07a', 7);
  if (A.sayT > 0) { c.globalAlpha = Math.min(1, A.sayT * 3); label(c, A.said, 400, 106, small ? 36 : 27, A.sayC, 6); c.globalAlpha = 1; }
}
const TIP = `<p class="tip"><b>Up here you move.</b> Step left and right with <b>A</b> and <b>D</b>, the arrow keys, or by tapping the ground. Get off any spot marked red. When something asks for a hit, tap it or press the <b>space bar</b>. Your abilities still work as always: 1, 2, 3.</p>`;
// what the fight report says about how you fell
function tips(H3) { const o = [], n = k => H3[k] || 0, x = k => `${n(k)} time${n(k) === 1 ? '' : 's'}`; if (n('ice')) o.push([n('ice'), `<b>Icefall</b> caught you ${x('ice')}. One spot is always safe: move as soon as the red marks show.`]); if (n('aim')) o.push([n('aim'), `You stood in <b>a marked attack</b> ${x('aim')}. Step off the red before the bar fills. A stun or a shield works too.`]); if (n('tag')) o.push([n('tag'), `<b>Phone Tag</b> hit you ${x('tag')}. Wait until the receiver is inside the ring and it says NOW, then tap.`]); if (n('dial')) o.push([n('dial') + 1, `<b>Do Not Disturb</b> hurt you ${x('dial')}. Dial the numbers from left to right. You can type them, too.`]); if (n('hold')) o.push([n('hold'), `You were put <b>On Hold</b> ${x('hold')}. A shield or an evade stops it. If it lands, tap fast.`]); if (n('gate')) o.push([n('gate') + 2, `The <b>gate</b> hit you ${x('gate')}. Smash the padlock before the ring runs out.`]); return o.sort((a, b) => b[0] - a[0]).slice(0, 3).map(a => a[1]); }
return { MAP, load, power, size, begin, step, resolve, armor, tap, wipe, key, back, front, TIP, tips, aim, caught };
};
