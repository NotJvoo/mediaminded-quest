// The raid fight: lobby, boss, party mechanics. No networking and no database, so it can be simulated (see raid/sim.mjs).
// The server (index.mjs) feeds it player messages with input() and time with tick(); it answers through send(pid, msg),
// where pid null means everyone connected.
import KINDS from './kinds.mjs';            // ability key -> [tier, kind, name]; built from docs/expedition/skills.js

export const BOSS = { key: 'quotagor', n: 'Quotagor, the End of Quarter' };
export const MAX_PARTY = 5, TRIES = 2;   // attempts per hero per day; the database keeps the count (quest.raid_today)
const GATHER = 60;                          // the first fight of a raid waits this long for people to arrive, unless the party is full
const CD = { 1: 8, 5: 12, 10: 20 }, MULT = { 1: 1, 5: 1.25, 10: 1.6 };
const ROLE = { warrior: 'Tank', paladin: 'Bruiser', monk: 'Bruiser', priest: 'Healer', druid: 'Healer', shaman: 'Support' };
const RANGED = new Set(['mage', 'ranger', 'priest', 'druid', 'shaman', 'warlock']);
const KEYS = ['W', 'A', 'S', 'D'], OPP = { W: 'S', S: 'W', A: 'D', D: 'A' };
export const COLS = 5, ROWS = 4;
// One twist per attempt, so no two raids play the same.
export const TWISTS = {
  mirrored: { n: 'Mirrored', d: 'Rune Rush is backwards: press the opposite key (W for S, A for D).' },
  blackout: { n: 'Blackout', d: 'Runes show for a moment, then go dark. Remember them.' },
  overclock: { n: 'Overclocked', d: 'Every mechanic gives you 20% less time.' },
  bloodmoon: { n: 'Blood Moon', d: 'The boss hits 40% harder, and so do you: 20% more damage.' },
  brittle: { n: 'Brittle Armor', d: 'Breaks last longer and hit 50% harder.' },
};
// How the fight is tuned. Damage the boss deals is a share of a hero's health before gear, so health gear always helps.
export const TUNE = {
  hpSecs: 640, perAbil: .3,         // boss health = this many seconds of the party's plain attacks, +30% for each ability a hero has learned
  auto: .045, autoEvery: 2.2, regen: .004, cleanHeal: .14,
  runeHit: .7, codeHit: .4, codeSlip: .1, floorHit: .5, meltdown: .16,
  gap: [15, 13, 11], enrage: 600,
};

// Same hero maths as the Expedition (heroBase and applyGear in docs/expedition/index.html).
export function heroStats(p) {
  const role = ROLE[p.cls], L = p.L || 1; let hp = 300 + 45 * (L - 1), atk = 12 + 3 * (L - 1);
  if (role === 'Tank') { hp *= 1.25; atk *= .9; } else if (role === 'Bruiser') hp *= 1.12; else if (role === 'Healer') hp *= 1.1;
  else if (role === 'Support') { hp *= 1.05; atk *= 1.05; } else atk *= 1.15;
  const iv = RANGED.has(p.cls) ? 1.3 : 1.1, t = {}, sp = new Set();
  for (const g of p.gear || []) { for (const [k, v] of Object.entries(g.stats || {})) t[k] = (t[k] || 0) + +v; if (g.special) sp.add(g.special); }
  return { base: hp, max: Math.round(hp * (1 + (t.hp || 0) / 100)), atk, iv, plain: atk / iv,
    dmg: (1 + (t.atk || 0) / 100) * (sp.has('giant') ? 1.25 : 1) * (sp.has('cleave') ? 1.1 : 1), spd: 1 + (t.spd || 0) / 100, cdr: Math.max(.5, 1 - (t.cdr || 0) / 100),
    crit: .05 + (t.crit || 0) / 100, leech: (t.leech || 0) / 100 + (sp.has('vampire') ? .08 : 0), sp };
}

export class Raid {
  constructor({ send, rnd = Math.random, now = Date.now, practice = false, onStart, onWin, onWipe }) {
    Object.assign(this, { send, rnd, now, practice, onStart, onWin, onWipe });
    this.players = new Map(); this.phase = 'lobby'; this.window = null; this.wipes = 0; this.T = 0; this.F = null; this.countAt = null; this.lobbyDirty = true; this.readyN = 0; this.mid = 0;
  }
  int(n) { return Math.floor(this.rnd() * n); }
  pick(a) { return a[this.int(a.length)]; }
  shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = this.int(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  // ---------- players ----------
  join(p) {
    const old = this.players.get(p.id), q = old || {}; Object.assign(q, { id: p.id, name: p.name, cls: p.cls, L: p.L, abil: p.abil || [], gear: p.gear || [], looted: !!p.looted, left: p.left ?? TRIES, bot: !!p.bot, conn: true, seen: this.T });
    if (!old) { q.ready = false; this.players.set(p.id, q); }
    this.lobbyDirty = true;
    if (this.F) { const h = this.F.heroes.get(p.id); if (h) h.awayT = 0; this.sendFight(p.id); if (this.F.mech) { this.reassign(); this.sendMech(p.id); } }
    else this.sendLobby(p.id);
  }
  can(p) { return this.practice || (p.left > 0 && !p.looted); }   // may still start a fight today
  leave(pid) {
    const p = this.players.get(pid); if (!p) return;
    p.conn = false; p.ready = false; this.lobbyDirty = true;
    if (!this.F || !this.F.heroes.has(pid)) this.players.delete(pid); else this.reassign();
  }
  // ---------- messages from players ----------
  input(pid, m) {
    const p = this.players.get(pid); if (!p || !m || typeof m !== 'object') return;
    p.seen = this.T; if (!p.conn) { p.conn = true; this.lobbyDirty = true; const h = this.F?.heroes.get(pid); if (h) h.awayT = 0; }
    if (m.t === 'p') return this.send(pid, { t: 'p', c: m.c });
    if (m.t === 'ready') { p.ready = !!m.on && this.can(p); if (p.ready) p.readyAt = ++this.readyN; this.lobbyDirty = true; return; }
    const F = this.F, h = F?.heroes.get(pid); if (!h || F.over) return;
    if (m.t === 'ab') return this.ability(h, +m.i);
    const M = F.mech; if (!M) return;
    // one second of inputs is capped, so a script or a stuck key can't flood the party
    const sec = Math.floor(this.T); if (h.inSec !== sec) { h.inSec = sec; h.inN = 0; } if (++h.inN > 40) return;
    if (m.t === 'shout' && M.k === 'code' && (M.clue.get(pid) || []).length) { const s = +m.s; if (s >= 0 && s < 6 && this.T - (h.shoutT || -9) > .2) { h.shoutT = this.T; this.send(null, { t: 'shout', id: pid, s }); } return; }
    if (m.t === 'ping' && M.k === 'floor' && M.seers.has(pid)) { const c = +m.c; if (c >= 0 && c < COLS * ROWS && this.T - (h.pingT || -9) > .12) { h.pingT = this.T; this.send(null, { t: 'ping', id: pid, c }); } return; }
    if (h.dead || this.T < M.open - .05 || !M.st.has(pid)) return;
    if (m.t === 'k' && M.k === 'rune' && M.st.get(pid) === 'wait') {
      const want = M.need.get(pid), n = M.n.get(pid);
      if (m.k !== want[n]) return this.mark(h, 'fail');
      M.n.set(pid, n + 1); if (n + 1 === want.length) this.mark(h, 'ok'); else this.send(null, { t: 'mp', id: pid, n: n + 1, of: want.length });
    }
    if (m.t === 'c' && M.k === 'code' && M.st.get(pid) === 'wait') {
      const want = M.code.get(pid), n = M.n.get(pid);
      if (+m.s !== want[n]) { M.n.set(pid, 0); M.slip = true; this.send(null, { t: 'mp', id: pid, n: 0, of: want.length, bad: 1 }); this.hurt(h, h.base * TUNE.codeSlip, 'slip'); return; }
      M.n.set(pid, n + 1); if (n + 1 === want.length) this.mark(h, 'ok'); else this.send(null, { t: 'mp', id: pid, n: n + 1, of: want.length });
    }
    if (M.k === 'floor' && m.t === 'm' && KEYS.includes(m.d) && this.T - (h.stepT || -9) > .08) { h.go = null; this.step(h, m.d); }
    if (M.k === 'floor' && m.t === 'go') { const c = +m.c; if (c >= 0 && c < COLS * ROWS) h.go = c; }
    if (M.k === 'break' && m.t === 'b') { const n = Math.max(0, Math.min(5, m.n | 0)), can = Math.min(n, Math.floor(h.mash)); h.mash -= can; M.hits += can; M.by.set(pid, (M.by.get(pid) || 0) + can); if (can) this.hitBoss(h, h.atk * .55 * can * (F.twist === 'brittle' ? 1.5 : 1), { mash: 1 }); }
  }

  // ---------- lobby ----------
  sendLobby(pid = null) {
    this.send(pid, { t: 'lobby', practice: this.practice, window: this.window, now: this.now(), wipes: this.wipes, in: this.countAt == null ? null : Math.max(0, this.countAt - this.T), min: this.practice ? 1 : 2, max: MAX_PARTY,
      fighting: !!this.F, players: [...this.players.values()].filter(p => p.conn).map(p => ({ id: p.id, name: p.name, cls: p.cls, L: p.L, ready: p.ready, looted: p.looted, left: p.left, can: this.can(p), bot: p.bot, abil: p.abil.length })) });
  }
  tickLobby() {
    const on = [...this.players.values()].filter(p => p.conn && this.can(p)), ready = on.filter(p => p.ready).sort((a, b) => a.readyAt - b.readyAt), w = this.window, t = this.now();
    const open = this.practice || (w && t >= Date.parse(w.starts_at) && t < Date.parse(w.stay_until || w.ends_at));   // the gate shuts at ends_at, but whoever is inside can go again until stay_until
    const humans = ready.filter(p => !p.bot).length;
    if (open && (this.practice ? humans >= 1 : ready.length >= 2)) {
      // everyone ready: 5 seconds. Someone still getting ready: they have 30 seconds, then the fight starts without them.
      const all = ready.length >= Math.min(on.length, MAX_PARTY), was = this.countAt; this.firstAt ??= this.T;
      if (all !== this.countAll || was == null) { this.countAll = all; this.countAt = all ? Math.min(this.T + (this.practice ? 3 : 5), was ?? Infinity) : Math.max(this.T + 5, this.firstAt + 30); this.lobbyDirty = true;
        if (!this.practice && ready.length < MAX_PARTY) this.countAt = Math.max(this.countAt, this.T + GATHER - (t - Date.parse(w.starts_at)) / 1000); }
    } else if (this.countAt != null) { this.countAt = this.firstAt = null; this.lobbyDirty = true; }
    if (this.countAt != null && this.T >= this.countAt) return this.begin(ready.slice(0, MAX_PARTY));
    if (this.lobbyDirty || this.T - (this.lobbyT || 0) > 5) { this.lobbyDirty = false; this.lobbyT = this.T; this.sendLobby(); }
  }

  // ---------- fight ----------
  begin(party) {
    this.countAt = this.firstAt = null; let hp = 0;
    const heroes = new Map(party.map(p => { const s = heroStats(p); hp += s.plain * (1 + TUNE.perAbil * p.abil.length); return [p.id, { id: p.id, name: p.name, cls: p.cls, L: p.L, bot: p.bot, ...s, hp: s.max, abil: p.abil.filter(k => KINDS[k]).slice(0, 3), cds: [0, 0, 0],
      atkT: this.rnd(), strikes: 0, dead: false, buffT: 0, buff: 0, shield: 0, shieldT: 0, dodgeT: 0, guardT: 0, soulT: 0, rewT: 0, amb: 0, ambT: 0, trackT: 0, track: 0, dots: [], sum: [], momo: 0, awayT: 0, here: 0, dealt: 0, mash: 0 }]; }));
    const weak = Math.min(.5, this.wipes * .1), max = Math.round(hp * TUNE.hpSecs * (party.length < 3 ? .85 : 1) * (1 - weak));
    this.F = { heroes, t: 0, hp: max, max, ph: 1, twist: this.pick(Object.keys(TWISTS)), weak, streak: 0, best: 0, mech: null, queue: [], bag: [], nextT: 9, gapN: 0, cast: null, castAt: null, autoT: 3, stunT: 0, blindT: 0, expT: 0, exp: 0, ev: [], snapT: 0, ok: 0, checks: 0, floorN: 0, lastK: '', over: false, opened: false };
    this.phase = 'fight'; for (const p of this.players.values()) p.ready = false;
    if (!this.practice) { for (const p of party) p.left = Math.max(0, p.left - 1); this.onStart?.(party.filter(p => !p.bot).map(p => p.id)); }
    for (const p of this.players.values()) if (p.conn) this.sendFight(p.id);
  }
  sendFight(pid) {
    const F = this.F, h = F.heroes.get(pid);
    this.send(pid, { t: 'fight', practice: this.practice, boss: { ...BOSS, max: F.max, hp: F.hp, weak: F.weak }, twist: { k: F.twist, ...TWISTS[F.twist] }, t0: F.t, watch: !h, left: this.players.get(pid)?.left,
      heroes: [...F.heroes.values()].map(x => ({ id: x.id, name: x.name, cls: x.cls, L: x.L, max: x.max, bot: x.bot })), abil: h ? h.abil.map(k => ({ k, n: KINDS[k][2], cd: CD[KINDS[k][0]] * h.cdr })) : [] });
    this.snap(pid);
  }
  live() { return [...this.F.heroes.values()].filter(h => !h.dead); }
  active() { return this.live().filter(h => this.players.get(h.id)?.conn); }
  ev(...e) { this.F.ev.push(e); }
  snap(pid = null) {
    const F = this.F, M = F.mech, r = v => Math.round(v * 10) / 10;
    this.send(pid, { t: 's', ft: r(F.t), hp: Math.round(F.hp), ph: F.ph, st: F.streak, cast: F.cast ? { el: r(F.cast.el), dur: F.cast.dur } : null, stun: F.stunT > 0 ? 1 : 0, ex: F.expT > 0 ? 1 : 0,
      h: [...F.heroes.values()].map(h => [h.id, Math.max(0, Math.round(h.hp)), h.dead ? 1 : 0, h.strikes, h.shield > 0 ? 1 : 0, h.buffT > 0 ? 1 : 0, this.players.get(h.id)?.conn ? 0 : 1, h.cds.map(r)]),
      br: M && M.k === 'break' ? r(M.hits / M.goal * 100) : undefined, ev: pid ? [] : F.ev });
    if (!pid) F.ev = [];
  }
  tick(dt) {
    this.T += dt;
    for (const p of this.players.values()) if (!p.bot && p.conn && this.T - p.seen > 10) this.leave(p.id);
    if (!this.F) return this.tickLobby();
    const F = this.F; F.t += dt;
    if (F.over) { if (this.T > F.overT) this.backToLobby(); return; }
    const A = this.active();
    if (!A.length) { F.emptyT = (F.emptyT || 0) + dt; if (F.emptyT > 20) return this.finish(false, true); } else F.emptyT = 0;
    for (const h of F.heroes.values()) { this.tickHero(h, dt, A.includes(h)); if (F.over) return; }
    if (A.length) this.tickBoss(dt); if (F.over) return;
    if (F.mech) this.tickMech(); if (F.over) return;
    if ((F.snapT -= dt) <= 0) { F.snapT = .25; this.snap(); }
  }
  tickHero(h, dt, on) {
    const F = this.F; if (h.dead) return;
    if (!on) { h.awayT += dt; if (h.awayT > 45) this.ko(h, 'away'); return; }
    h.here += dt; h.mash = Math.min(12, h.mash + 11 * dt);
    for (const k of ['buffT', 'shieldT', 'dodgeT', 'guardT', 'soulT', 'ambT', 'trackT']) if (h[k] > 0) h[k] -= dt;
    if (h.shieldT <= 0) h.shield = 0; if (h.ambT <= 0) h.amb = 0;
    for (let i = 0; i < 3; i++) if (h.cds[i] > 0) h.cds[i] = Math.max(0, h.cds[i] - dt);
    if (h.rewT > 0 && (h.rewT -= dt) <= 0 && h.hp < h.rewHp) this.heal(h, h.rewHp - h.hp);
    h.hp = Math.min(h.max, h.hp + h.base * TUNE.regen * dt);
    h.dots = h.dots.filter(d => { this.hitBoss(h, d.dps * dt, { quiet: 1 }); return (d.t -= dt) > 0; });
    h.sum = h.sum.filter(s => { if ((s.at -= dt) <= 0) { s.at = .8; this.hitBoss(h, s.dmg, { sum: 1 }); } return (s.t -= dt) > 0; });
    if ((h.atkT -= dt) <= 0) { h.atkT += h.iv / h.spd / (h.buffT > 0 ? 1.35 : 1); let d = h.atk; if (!h.opened) { h.opened = true; if (h.sp.has('gambit')) d *= 3; } this.hitBoss(h, d, { auto: 1 }); }
  }
  hitBoss(h, base, o = {}) {
    const F = this.F; if (F.over) return;
    let d = base * h.dmg * (h.buffT > 0 ? 1 + h.buff : 1) * (1 + Math.min(.3, h.momo * .06)) * (1 + Math.min(.25, F.streak * .05)) * (F.expT > 0 ? 1 + F.exp : 1) * (h.trackT > 0 ? 1 + h.track : 1) * (F.twist === 'bloodmoon' ? 1.2 : 1) * (F.mech?.k === 'break' && this.T >= F.mech.open ? 1.25 : 1), crit = false;
    if (h.amb && !o.sum && !o.quiet && !o.mash) { d *= h.amb; h.amb = 0; }
    if (!o.quiet && this.rnd() < h.crit) { d *= 2; crit = true; }
    F.hp -= d; h.dealt += d; if (h.leech) h.hp = Math.min(h.max, h.hp + d * h.leech);
    if (!o.quiet && !o.mash) this.ev(o.auto ? 'a' : o.sum ? 'm' : 'd', h.id, Math.round(d), crit ? 1 : 0);
    if (F.hp <= 0) { F.hp = 0; this.finish(true); }
  }
  heal(h, x) { if (h.dead) return; const g = Math.min(h.max - h.hp, x); if (g > 0) { h.hp += g; this.ev('h', h.id, Math.round(g)); } }
  // Damage from the boss. why: 'auto' and 'melt' can be dodged, 'rune' is the first missed Rune Rush (never kills by itself).
  hurt(h, d, why) {
    const F = this.F; if (h.dead || F.over) return;
    if (why === 'auto' || why === 'melt') { if (h.dodgeT > 0 || F.blindT > 0) return this.ev('miss', h.id); if (F.twist === 'bloodmoon') d *= 1.4; }
    if (h.shield > 0) { const a = Math.min(h.shield, d); h.shield -= a; d -= a; }
    if (why === 'rune') d = Math.min(d, h.hp - h.max * .05);
    if (d <= 0) return this.ev('miss', h.id);
    h.hp -= d; this.ev('x', h.id, Math.round(d), why);
    if (h.sp.has('thorns') && why === 'auto') this.hitBoss(h, h.atk * .5, { quiet: 1 });
    if (F.over) return;
    if (h.sp.has('wind') && !h.wind && h.hp < h.max * .3) { h.wind = true; h.hp = Math.max(h.hp, 1); this.heal(h, h.max * .35); }
    if (h.hp <= 0) { if (h.guardT > 0) h.hp = 1; else if (h.soulT > 0) { h.soulT = 0; h.hp = h.max * .4; this.ev('soul', h.id); } else this.ko(h, why); }
  }
  ko(h, why) {
    const F = this.F; h.dead = true; h.hp = 0; h.dots = []; h.sum = []; this.ev('ko', h.id, why); this.send(null, { t: 'ko', id: h.id, why });
    if (F.mech && F.mech.st.get(h.id) === 'wait') { F.mech.st.set(h.id, 'fail'); F.mech.clean = false; }
    if (F.mech) this.reassign(h.id);
    if (!this.live().length) this.finish(false);
  }
  ability(h, i) {
    const F = this.F, key = h.abil[i]; if (!key || h.dead || h.cds[i] > 0) return;
    const [tier, kind, name] = KINDS[key], m = MULT[tier], all = this.live(), hit = x => this.hitBoss(h, h.atk * x * m);
    h.cds[i] = CD[tier] * h.cdr; if (h.sp.has('momentum')) h.momo++; this.ev('ab', h.id, key);
    const interrupt = (stun) => { if (F.cast) { F.cast = null; F.kicks = (F.kicks || 0) + 1; this.send(null, { t: 'kick', id: h.id, n: name }); } F.stunT = Math.max(F.stunT, stun); };
    switch (kind) {
      case 'nuke': hit(6.5); break;
      case 'execute': hit(F.hp / F.max < .35 ? 7.5 : 3); break;
      case 'aoe': hit(5.5); break;
      case 'stun': hit(1.8); interrupt(2); break;
      case 'stunall': hit(1.2); interrupt(1.5); break;
      case 'dot': h.dots.push({ dps: h.atk * 8 * m / 6, t: 6 }); break;
      case 'summon': h.sum.push({ dmg: h.atk * .55 * m, t: 10, at: .3 }); break;
      case 'buff': h.buffT = 7; h.buff = .6 * Math.sqrt(m); break;
      // in a raid, heals and shields cover the whole party
      case 'heal': all.forEach(x => this.heal(x, x.base * .12 * m * (x === h ? 1.4 : 1))); break;
      case 'shield': all.forEach(x => { x.shield = Math.max(x.shield, x.base * .11 * m * (x === h ? 1.5 : 1)); x.shieldT = 8; if (h.sp.has('bulwark')) this.heal(x, x.base * .06); }); break;
      case 'evade': h.dodgeT = 4; if (name === 'Demonic Gateway') this.heal(h, h.base * .15); break;
      case 'hide': h.dodgeT = 4; h.amb = name === 'Vanish' ? 3 : 2; h.ambT = 8; break;
      case 'ambush': h.amb = 5; h.ambT = 8; break;
      case 'fear': case 'poly': interrupt(2); break;
      case 'blind': F.blindT = 5; break;
      case 'disarm': F.stunT = Math.max(F.stunT, 3); break;
      case 'expose': F.expT = name === 'Mind Vision' ? 6 : 8; F.exp = name === 'Mind Vision' ? .25 : .2; break;   // everyone benefits
      case 'track': h.trackT = 6; h.track = .5; break;
      case 'rewind': h.rewT = 5; h.rewHp = h.hp; break;
      case 'soul': h.soulT = 15; break;
      case 'guard': all.forEach(x => x.guardT = 5); break;
      case 'redeem': h.guardT = 10; break;
      case 'tap': h.hp = Math.max(1, h.hp - h.max * .1); h.cds = h.cds.map((c, j) => j === i ? c : Math.max(0, c - 4)); break;
    }
  }
  tickBoss(dt) {
    const F = this.F, pmul = [1, 1.15, 1.3][F.ph - 1];
    for (const k of ['blindT', 'expT']) if (F[k] > 0) F[k] -= dt;
    const ph = F.hp / F.max > .7 ? 1 : F.hp / F.max > .35 ? 2 : 3;
    if (ph > F.ph) { F.ph = ph; this.send(null, { t: 'phase', ph }); }
    if (F.t > TUNE.enrage && !F.enraged) { F.enraged = true; this.send(null, { t: 'enrage' }); }
    const breaking = F.mech?.k === 'break';
    if (F.stunT > 0) F.stunT -= dt;
    else if (!breaking) {
      if ((F.autoT -= dt) <= 0) { F.autoT = TUNE.autoEvery; const h = this.pick(this.active()); if (h) this.hurt(h, h.base * TUNE.auto * Math.min(1.4, this.live().length / 3) * pmul * (F.enraged ? 2 + (F.t - TUNE.enrage) / 15 : 1), 'auto'); if (F.over) return; }
      if (F.cast) { if ((F.cast.el += dt) >= F.cast.dur) { F.cast = null; this.ev('melt'); for (const h of this.active()) { this.hurt(h, h.base * TUNE.meltdown * pmul, 'melt'); if (F.over) return; } } }
    }
    if (!F.mech) {
      F.nextT -= dt;
      if (F.castAt != null && F.nextT <= F.castAt) { F.castAt = null; if ([...F.heroes.values()].some(h => !h.dead && h.sp.has('kick') && !h.kicked && (h.kicked = true))) this.send(null, { t: 'kick', n: 'Iron Will' }); else F.cast = { el: 0, dur: 3.2 }; }
      if (F.nextT <= 0 && !F.cast) this.nextMech();
    }
  }

  // ---------- mechanics ----------
  // Rune Rush, Split Code and Safe Floor come from a shuffled bag; the last phase runs two back to back.
  draw() { const F = this.F; if (!F.bag.length) { F.bag = this.shuffle(['rune', 'code', 'floor']); if (F.bag[0] === F.lastK) F.bag.push(F.bag.shift()); } return F.lastK = F.bag.shift(); }
  nextMech() { const F = this.F; F.set = { clean: true }; F.queue = [this.draw()]; if (F.ph === 3) F.queue.push(this.draw()); this.startMech(F.queue.shift()); }
  startMech(k) {
    const F = this.F, who = this.active(); if (!who.length) { F.nextT = 3; return; }
    const fast = F.twist === 'overclock' ? .8 : 1, M = F.mech = { k, id: ++this.mid, st: new Map(who.map(h => [h.id, 'wait'])), n: new Map(who.map(h => [h.id, 0])), clean: true };
    let lead, dur, grace = .6;
    if (k === 'rune') {
      const len = 4 + F.ph; M.v = F.twist === 'mirrored' ? 'mirror' : F.twist === 'blackout' ? 'hidden' : F.ph === 1 ? 'normal' : this.pick(F.ph === 2 ? ['normal', 'reverse'] : ['normal', 'reverse', 'hidden']);
      M.seq = new Map(); M.need = new Map();
      for (const h of who) { const s = Array.from({ length: len }, () => this.pick(KEYS)); M.seq.set(h.id, s); M.need.set(h.id, M.v === 'mirror' ? s.map(x => OPP[x]) : M.v === 'reverse' ? s.slice().reverse() : s); }
      lead = 1.8; M.show = M.v === 'hidden' ? 1 + len * .42 : 0; lead += M.show;        // hidden runes: read them first, then type
      dur = (.8 + len * [.85, .75, .68][F.ph - 1]) * fast;
    }
    if (k === 'code') {
      const len = 2 + F.ph; M.code = new Map(who.map(h => [h.id, Array.from({ length: len }, () => this.int(6))])); M.clue = new Map(); M.holder = new Map();
      lead = 1.2; dur = (14 + len * 3) * fast;
    }
    if (k === 'floor') {
      const cells = this.shuffle([...Array(COLS * ROWS).keys()]); M.pos = new Map(who.map((h, i) => [h.id, cells[i]])); M.safe = cells.slice(who.length, who.length * 2);
      const n = who.length > 1 ? Math.floor(who.length / 2) : 1; M.seers = new Set(Array.from({ length: n }, (_, i) => who[(F.floorN + i) % who.length].id)); F.floorN += n;
      for (const h of F.heroes.values()) { h.go = null; if (h.dead) M.seers.add(h.id); }
      lead = 1.2; M.show = (F.ph === 3 ? 3.5 : 4.5) * fast; dur = [10, 9, 8][F.ph - 1] * fast; grace = .25;
    }
    if (k === 'break') { lead = 1.1; dur = F.twist === 'brittle' ? 7 : 5.5; M.hits = 0; M.by = new Map(); M.goal = Math.round(who.length * dur * 5.2); grace = .2; for (const h of who) h.mash = 6; }
    M.open = this.T + lead; M.end = M.open + dur; M.lead = lead; M.dur = dur; M.close = M.end + grace;
    if (k === 'code') this.deal();
    for (const p of this.players.values()) if (p.conn) this.sendMech(p.id);
  }
  // Split Code: your code is on a teammate's screen. Fallen heroes see every code and can shout them too.
  deal() {
    const M = this.F.mech, need = [...M.code.keys()].filter(id => M.st.get(id) === 'wait'), on = this.active().map(h => h.id).filter(id => M.st.has(id)), ghosts = [...this.F.heroes.values()].filter(h => h.dead && this.players.get(h.id)?.conn);
    M.clue = new Map(); M.holder = new Map(); const add = (who, id) => M.clue.set(who, [...(M.clue.get(who) || []), { id, code: M.code.get(id) }]);
    for (const id of need) { const ring = on.length ? on : [id], i = ring.indexOf(id), w = ring[(i + 1) % ring.length]; M.holder.set(id, w === id && ghosts.length ? ghosts[0].id : w); if (w !== id) add(w, id); else if (!ghosts.length) add(id, id); }
    for (const g of ghosts) for (const id of need) add(g.id, id);
  }
  // Someone dropped, came back or was knocked out: hand their clues to whoever is left.
  reassign(pid) {
    const F = this.F, M = F?.mech; if (!M) return;
    if (M.k === 'code') { this.deal(); for (const p of this.players.values()) if (p.conn) this.sendMech(p.id, 1); }
    if (M.k === 'floor') { if (pid) M.seers.add(pid); const on = this.active(); if (on.length && ![...F.heroes.values()].some(h => M.seers.has(h.id) && this.players.get(h.id)?.conn)) M.seers.add(on[0].id); for (const p of this.players.values()) if (p.conn) this.sendMech(p.id, 1); }
  }
  sendMech(pid, again) {
    const F = this.F, M = F.mech, h = F.heroes.get(pid), inIt = M.st.has(pid) && h && !h.dead;
    const m = { t: 'mech', id: M.id, k: M.k, again: again ? 1 : 0, lead: Math.max(0, M.open - this.T), dur: M.dur, left: M.end - this.T, role: inIt ? 'play' : h ? 'ghost' : 'watch', st: Object.fromEntries(M.st), n: Object.fromEntries(M.n) };
    if (M.k === 'rune') { m.v = M.v; m.seq = M.seq.get(pid) || []; m.show = M.show; }
    if (M.k === 'code') { m.len = 2 + F.ph; for (const c of M.code.values()) m.len = c.length; m.clue = M.clue.get(pid) || []; m.holder = M.holder.get(pid) || null; }
    if (M.k === 'floor') { m.cols = COLS; m.rows = ROWS; m.pos = Object.fromEntries(M.pos); m.seers = [...M.seers]; m.show = Math.max(0, M.open + M.show - this.T); m.safe = M.seers.has(pid) && m.show > 0 ? M.safe : null; }
    if (M.k === 'break') m.goal = M.goal;
    this.send(pid, m);
  }
  mark(h, st) {
    const F = this.F, M = F.mech; M.st.set(h.id, st); this.send(null, { t: 'mp', id: h.id, st });
    if (M.k !== 'break') { F.checks++; h.checks = (h.checks || 0) + 1; if (st === 'ok') { F.ok++; h.ok = (h.ok || 0) + 1; } else { M.clean = false; } }
    if (st === 'fail') {
      if (M.k === 'rune') { h.strikes++; if (h.strikes >= 2) this.ko(h, 'rune'); else this.hurt(h, h.max * TUNE.runeHit, 'rune'); }
      if (M.k === 'code') this.hurt(h, h.base * TUNE.codeHit, 'code');
      if (M.k === 'floor') this.hurt(h, h.base * TUNE.floorHit, 'floor');
    }
  }
  step(h, d, hop) {
    const M = this.F.mech, c = M.pos.get(h.id); if (c == null) return false; const x = c % COLS + (d === 'D' ? 1 : d === 'A' ? -1 : 0), y = Math.floor(c / COLS) + (d === 'S' ? 1 : d === 'W' ? -1 : 0);
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return false; const to = y * COLS + x;
    if (!hop && [...M.pos].some(([id, p]) => p === to && id !== h.id && !this.F.heroes.get(id).dead)) return false;
    M.pos.set(h.id, to); h.stepT = this.T; M.moved = true; return true;
  }
  tickMech() {
    const F = this.F, M = F.mech;
    if (M.k === 'floor') {
      // walking to a clicked tile: one tile per tick, passing others on the way but never ending on an occupied tile
      for (const h of this.active()) { if (h.go == null || !M.pos.has(h.id) || this.T < M.open) continue; const c = M.pos.get(h.id); if (c === h.go) { h.go = null; continue; }
        const taken = t => [...M.pos].some(([id, p]) => p === t && id !== h.id && !F.heroes.get(id).dead); if (taken(h.go)) { if (!taken(c)) h.go = null; else h.go = [...Array(COLS * ROWS).keys()].find(t => !taken(t)); continue; }
        const dx = h.go % COLS - c % COLS, dy = Math.floor(h.go / COLS) - Math.floor(c / COLS); this.step(h, Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'D' : 'A') : dy > 0 ? 'S' : 'W', true); }
      if (M.moved) { M.moved = false; this.send(null, { t: 'pos', p: Object.fromEntries(M.pos) }); }
    }
    const waiting = [...M.st].filter(([id, s]) => s === 'wait' && this.players.get(id)?.conn);
    const done = M.k === 'break' ? M.hits >= M.goal : M.k !== 'floor' && !waiting.length;
    if (!done && this.T < M.close) return;
    if (M.k === 'floor') for (const [id] of waiting) { const h = F.heroes.get(id); if (!h.dead) this.mark(h, M.safe.includes(M.pos.get(id)) ? 'ok' : 'fail'); if (F.over) return; }
    if (M.k === 'rune' || M.k === 'code') for (const [id] of waiting) { const h = F.heroes.get(id); if (!h.dead) this.mark(h, 'fail'); if (F.over) return; }
    this.endMech();
  }
  endMech() {
    const F = this.F, M = F.mech, clean = M.k === 'break' ? M.hits >= M.goal : M.clean && [...M.st.values()].some(s => s === 'ok');
    F.mech = null; this.send(null, { t: 'mend', id: M.id, k: M.k, clean, res: Object.fromEntries(M.st), safe: M.safe });
    if (M.k === 'break') {
      if (clean) { const h = this.active()[0]; if (h) { const x = F.max * .02; F.hp -= x; this.ev('shatter', Math.round(x)); if (F.hp <= 0) { F.hp = 0; return this.finish(true); } } }
    } else {
      if (!clean) F.set.clean = false;
      if (F.queue.length) { this.startMech(F.queue.shift()); return; }
      if (F.set.clean) { F.streak++; F.best = Math.max(F.best, F.streak); for (const h of this.live()) this.heal(h, h.base * TUNE.cleanHeal); return this.startMech('break'); }
      F.streak = 0;
    }
    F.nextT = TUNE.gap[F.ph - 1]; F.gapN++; F.castAt = F.gapN % 2 ? F.nextT - 4 : null;
  }

  // ---------- the end ----------
  finish(won, empty) {
    const F = this.F; if (F.over) return; F.over = true; F.mech = null; this.snap();
    const q = F.checks ? F.ok / F.checks : 0, quality = Math.max(0, Math.min(1, (q - .5) / .5));
    const stats = [...F.heroes.values()].map(h => ({ id: h.id, dealt: Math.round(h.dealt), ok: h.ok || 0, of: h.checks || 0, dead: h.dead, strikes: h.strikes }));
    this.send(null, { t: won ? 'win' : 'wipe', secs: Math.round(F.t), left: Math.round(F.hp / F.max * 100), clean: Math.round(q * 100), best: F.best, stats });
    F.overT = this.T + (won ? 6 : 4); this.result = { won, secs: F.t, left: F.hp / F.max, q, dead: stats.filter(s => s.dead).length };
    if (won) { this.wipes = 0; const pids = [...F.heroes.values()].filter(h => !h.bot && h.here >= F.t * .5).map(h => h.id); for (const id of pids) { const p = this.players.get(id); if (p) { p.looted = true; p.left = 0; } } this.onWin?.({ pids, quality }); }
    else if (!empty) { this.wipes++; this.onWipe?.(); }
  }
  backToLobby() { this.F = null; this.phase = 'lobby'; this.lobbyDirty = true; for (const [id, p] of this.players) if (!p.conn) this.players.delete(id); }
}

// ---------- bots: partners for practice, and the simulated players in sim.mjs ----------
// A bot only knows what its own messages tell it. skill is the chance it gets each mechanic right.
export class Bot {
  constructor(raid, hero, { skill = .9, abil = .8, ready = true } = {}) { Object.assign(this, { raid, id: hero.id, skill, abil, ready, q: [], hp: {}, cds: [0, 0, 0] }); raid.join({ ...hero, bot: true }); }
  at(s, f) { this.q.push({ t: this.raid.T + s, f }); }
  say(m) { this.raid.input(this.id, m); }
  tick() { const T = this.raid.T, due = this.q.filter(x => x.t <= T); this.q = this.q.filter(x => x.t > T); due.forEach(x => x.f()); }
  on(m) {
    const R = this.raid, r = (a, b) => a + R.rnd() * (b - a);
    if (m.t === 'lobby') { if (this.ready && !m.players.find(p => p.id === this.id)?.ready && !this.asked) { this.asked = true; this.at(.5, () => { this.asked = false; this.say({ t: 'ready', on: true }); }); } }
    if (m.t === 'fight') { this.abils = m.abil; this.M = null; this.q = []; this.max = Object.fromEntries(m.heroes.map(h => [h.id, h.max])); }
    if (m.t === 's') {
      const me = m.h.find(h => h[0] === this.id); if (!me || me[2]) return;
      const low = m.h.filter(h => !h[2]).reduce((a, h) => Math.min(a, h[1] / this.max[h[0]]), 1);
      (this.abils || []).forEach((a, i) => { if (me[7][i] > 0 || R.rnd() > this.abil * .35) return; const kind = KINDS[a.k][1];
        if (['stun', 'stunall', 'fear', 'poly'].includes(kind) && !m.cast) { if (R.rnd() > .04) return; }
        if (['evade', 'hide', 'blind'].includes(kind) && !(m.cast && m.cast.el > 1.5)) return;
        if (kind === 'shield' && !m.cast && low > .6) return; if (['heal', 'guard', 'soul', 'redeem'].includes(kind) && low > .65) return; if (kind === 'tap' && me[1] < this.max[this.id] * .6) return;
        this.say({ t: 'ab', i }); });
    }
    if (m.t === 'mend') this.M = null;
    if (m.t === 'mech') {
      const fresh = !m.again; if (!fresh && this.M) { Object.assign(this.M, { clue: m.clue, holder: m.holder, seers: m.seers, role: m.role }); if (m.safe) this.M.safe = m.safe; return; }
      const M = this.M = m, good = R.rnd() < this.skill; M.good = good; M.pings = [];
      if (m.k === 'rune' && m.role === 'play') { const need = m.v === 'mirror' ? m.seq.map(x => OPP[x]) : m.v === 'reverse' ? m.seq.slice().reverse() : m.seq, per = Math.min(.55, m.dur / (need.length + 2)), bad = good ? -1 : R.int(need.length);
        need.forEach((k, i) => this.at(m.lead + .35 + per * i + r(0, .1), () => this.say({ t: 'k', k: i === bad ? OPP[k] : k }))); }
      if (m.k === 'code') { const call = () => { if (this.M !== M) return; const c = (M.clue || []).find(c => c.id !== this.id && M.st[c.id] === 'wait'); if (c) this.say({ t: 'shout', s: c.code[M.n[c.id] || 0] }); this.at(r(1.3, 1.8), call); };
        if (good || m.role !== 'play') this.at(m.lead + r(1, 2), call); const own = (m.clue || []).find(c => c.id === this.id); if (own && good) own.code.forEach((s, i) => this.at(m.lead + 1 + i * .7, () => this.say({ t: 'c', s }))); }
      if (m.k === 'floor') { if (m.safe) { const i = m.seers.indexOf(this.id), mine = m.safe[m.safe.length - 1 - (i % m.safe.length)]; m.safe.forEach((c, j) => this.at(m.lead + r(.6, 1) + j * .5, () => this.say({ t: 'ping', c }))); if (good && m.role === 'play') { M.target = mine; this.at(m.lead + .6 + m.safe.length * .5, () => this.say({ t: 'go', c: mine })); } } }
      if (m.k === 'break' && m.role === 'play') for (let t = m.lead + .2; t < m.lead + m.dur; t += .25) this.at(t, () => { if (this.M === M) this.say({ t: 'b', n: R.rnd() < .5 + this.skill * .25 ? 2 : 1 }); });
    }
    const M = this.M; if (!M) return;
    if (m.t === 'mp') { if (m.st) M.st[m.id] = m.st; if (m.n != null) M.n[m.id] = m.n; }
    if (m.t === 'shout' && M.k === 'code' && m.id === M.holder && M.role === 'play' && M.st[this.id] === 'wait') { const n = M.n[this.id] || 0; this.at(r(.35, .6), () => { if (this.M === M && M.st[this.id] === 'wait' && (M.n[this.id] || 0) === n) this.say({ t: 'c', s: m.s }); }); }
    if (m.t === 'pos') { M.pos = m.p; }
    if (m.t === 'ping' && M.k === 'floor' && M.role === 'play' && !M.safe && M.good) { if (!M.pings.includes(m.c)) M.pings.push(m.c);
      const go = () => { if (this.M !== M) return; const cur = M.pos[this.id], taken = c => Object.entries(M.pos).some(([id, p]) => p === c && id !== this.id); if (M.pings.includes(cur) && !taken(cur)) return; const c = M.pings.filter(c => !taken(c)); if (c.length) this.say({ t: 'go', c: c[R.int(c.length)] }); this.at(.7, go); };
      if (!M.going) { M.going = true; this.at(r(.4, .8), go); } }
  }
}
