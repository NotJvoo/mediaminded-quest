// The Raid: lobby, fight screen, mechanics and loot. The fight itself runs on the raid server (raid/ in the repo).
(() => {
const API = 'https://br-delicate-truth-be1xby56-api.compute.c-9.us-east-2.aws.neon.tech', LIVE = 'wss://br-delicate-truth-be1xby56-raid.compute.c-9.us-east-2.aws.neon.tech';
const { AB, abTxt } = SKILLS, { CLASSES, ICONS, icon, SND, snd, ART, IMG, FXL, AFX, FX_DEFAULT, fxImg, heroScale } = GAME;
// Local testing only: ?dev=<name>:<class>:<level> talks to a raid server on this machine and never sends the real sign-in.
const DEV = location.hostname === 'localhost' && new URLSearchParams(location.search).get('dev');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (q, el = document) => el.querySelector(q), view = $('#view'), rnd = (a, b) => a + Math.random() * (b - a);
const SYM = [['Flame', 'flame', '#ff7a3c'], ['Leaf', 'leaf', '#6fd35a'], ['Bolt', 'bolt', '#ffd21f'], ['Skull', 'skull', '#e8e0d0'], ['Eye', 'eye', '#5fc8ff'], ['Key', 'key', '#e58cff']];
const OPP = { W: 'S', S: 'W', A: 'D', D: 'A' }, ARROW = { ArrowUp: 'W', ArrowLeft: 'A', ArrowDown: 'S', ArrowRight: 'D' }, ARR = { W: '↑', A: '←', S: '↓', D: '→' };
const STATN = { hp: 'max health', atk: 'damage', spd: 'attack speed', cdr: 'faster cooldowns', crit: 'crit chance', leech: 'lifesteal', gold: 'Expedition gold' };
const SLOTN = { weapon: 'weapon', offhand: 'off-hand', head: 'helmet', chest: 'chest piece', legs: 'leg armor', hands: 'gloves', feet: 'boots', neck: 'necklace', ring: 'ring' };
const SPEC = { cleave: 'Cleave', thorns: 'Thorns', kick: 'Iron Will', wind: 'Second Wind', bulwark: 'Bulwark', gambit: 'Gambit', momentum: 'Momentum', giant: 'Giant Slayer', vampire: 'Vampire' };
let ws = null, me = null, mode = null, F = null, M = null, B = null, lobby = null, win = null, skew = 0, drops = 0, want = false, screen = 'home', endInfo = null, err = '', raf = 0, loading = false, homeCan = false, today = { left: 2, looted: false, next: null, back: false };   // today: what this hero may still do
const token = () => { try { return JSON.parse(localStorage.getItem('mmq-token') || '""'); } catch (e) { return ''; } };
const tell = m => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };
const nowS = () => Date.now() + skew;
const clock = iso => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const span = ms => { const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, p = n => String(n).padStart(2, '0'); return h ? `${h}:${p(m)}:${p(s % 60)}` : `${m}:${p(s % 60)}`; };
const done = () => today.looted || today.left <= 0, tries = n => n === 1 ? '1 attempt' : n + ' attempts';
const doneMsg = () => today.looted ? 'You already beat him today.' : 'You’ve used both of today’s attempts.';
let gm = /^GM\b/.test(DEV || '');   // practice is only for the Guildmaster; the server checks it too
const canJoin = () => isOpen() && !done();
// the next raid time this hero can join; null when they're done for today and the server hasn't said yet
const nextAt = () => !done() ? win?.starts_at : Date.parse(today.next || 0) > nowS() ? today.next : null;
const isOpen = () => !!win && nowS() >= Date.parse(win.opens_at) && nowS() < Date.parse(win.ends_at);

// ---------- connection ----------
function connect(m) {
  mode = m; want = true; if (ws) { ws.onclose = null; ws.close(); }
  ws = new WebSocket(DEV ? 'ws://localhost:5199' : LIVE);
  ws.onopen = () => tell({ t: 'hi', token: DEV ? 'dev:' + DEV : token(), mode: m });
  ws.onmessage = e => { let d; try { d = JSON.parse(e.data); } catch (x) { return; } try { on(d); } catch (x) { console.error(x); } };
  ws.onclose = () => {
    ws = null; if (!want) return;
    if (mode === 'practice') { want = false; if (screen === 'end') return endButtons(); F = M = lobby = null; return go('home', 'The practice fight lost its connection.'); }
    if (++drops > 8) { want = false; F = M = lobby = null; return go('home', 'Can’t reach the raid. Check your connection and try again.'); }
    say('Connection lost. Getting you back in…'); setTimeout(() => want && connect(mode), Math.min(4000, 500 * drops));
  };
}
function leave() { want = false; if (ws) ws.close(); ws = null; F = M = lobby = null; go('home', ''); if (!DEV) loadState(); }
setInterval(() => tell({ t: 'p' }), 3000);

function on(d) {
  if (d.t === 'hi') { me = d.id; drops = 0; err = ''; if (screen === 'home') go('lobby'); return; }
  if (d.t === 'err') { want = false; F = M = lobby = null; return go('home', d.m); }
  if (d.t === 'closed') { want = false; win = d.window; skew = d.now - Date.now(); lobby = null; if (screen === 'end') return endButtons(); F = M = null; today.back = false; go('home', 'The raid is closed for now.'); if (!DEV) loadState(); return; }
  if (d.t === 'lobby') { lobby = { ...d, at: performance.now() }; if (d.window) win = d.window; const mine = !d.practice && d.players.find(p => p.id === me); if (mine) today = { ...today, left: mine.left, looted: mine.looted }; if (d.now) skew = d.now - Date.now(); if (screen === 'end') return endButtons(); if (F && !F.over && !d.fighting) F = null; if (!F) go('lobby'); return; }
  if (d.t === 'fight') return startFight(d);
  if (d.t === 'loot') { if (d.items?.[me]) today = { ...today, left: 0, looted: true }; F && (F.loot = d); if (endInfo) { endInfo.loot = d; showLoot(); } try { if (window.parent !== window) window.parent.postMessage('mmq-refresh', location.origin); } catch (e) {} return; }
  if (!F) return;
  if (d.t === 's') return snap(d);
  if (d.t === 'mech') return mech(d);
  if (d.t === 'mp') return progress(d);
  if (d.t === 'shout') return heard(d);
  if (d.t === 'ping') { if (M && M.k === 'floor') { M.pings[d.c] = performance.now() + 7000; if (d.id !== me) snd('coin'); drawFloor(); } return; }
  if (d.t === 'pos') { if (M && M.k === 'floor') { M.pos = d.p; drawFloor(); } return; }
  if (d.t === 'mend') return endMech(d);
  if (d.t === 'phase') { banner(d.ph === 3 ? 'FINAL PHASE: two in a row!' : 'PHASE 2: faster and longer', '#ff9a6b'); B.shake = .6; snd('warn'); return; }
  if (d.t === 'enrage') return banner('THE QUARTER IS OVER! He hits harder and harder!', '#ff4a2a');
  if (d.t === 'kick') { banner('INTERRUPTED by ' + (d.id ? nameOf(d.id) : d.n) + '!', '#ffd21f'); B.anim = 'hit'; B.at = 0; return snd('kick'); }
  if (d.t === 'ko') {
    const h = F.h[d.id], mine = d.id === me; if (h) { h.dead = true; h.at = 0; }
    say(mine ? 'You’re down! You’re a ghost now: you can see the clues, so call them out for your team.' : `${nameOf(d.id)} is down!`); banner(mine ? 'YOU ARE DOWN' : nameOf(d.id).toUpperCase() + ' IS DOWN', '#ff6b52'); snd('lose'); frames(); return;
  }
  if (d.t === 'win' || d.t === 'wipe') {
    F.over = true; closeMech(); B.over = d.t; if (lobby) lobby.wipes = d.t === 'win' ? 0 : (lobby.wipes || 0) + 1; snd(d.t === 'win' ? 'win' : 'lose'); const f = F;
    setTimeout(() => { if (F !== f) return; endInfo = { ...d, practice: f.practice, watch: f.watch, heroes: f.h, loot: f.loot }; F = null; go('end'); }, d.t === 'win' ? 2600 : 1800);
  }
}
const nameOf = id => F?.h[id]?.name || lobby?.players.find(p => p.id === id)?.name || 'A hero';
function say(t) { const el = $('.say'); if (el) el.textContent = t; }

// ---------- home and lobby ----------
function go(s, msg) { screen = s; if (msg !== undefined) err = msg; cancelAnimationFrame(raf); if (s === 'home') home(); else if (s === 'lobby') drawLobby(); else if (s === 'end') drawEnd(); }
// what he does is kept secret on purpose: nothing before the fight may explain a mechanic
function home() {
  const can = homeCan = canJoin(), back = !can && today.back && !isOpen(), next = nextAt(), tmrw = next && new Date(next).toDateString() !== new Date(nowS()).toDateString();
  view.innerHTML = `<h1 class="h1">The Raid</h1><p class="sub">Every day from 7:30 to 8 am and 9 to 10 pm Eastern. Two to five heroes, one boss, and loot straight from his hands.</p>
    ${err ? `<p class="note" role="alert" style="color:var(--bad);margin-bottom:12px">${esc(err)}</p>` : ''}
    <div class="panel gatecard"><div><h2 style="font-size:24px;color:#e6d4ff">Quotagor, the End of Quarter</h2>
      <p class="sub" style="margin-bottom:8px">${can ? `The gate is open until <b>${clock(win.ends_at)}</b> your time. You have <b>${tries(today.left)}</b> left today.` : win ? `${done() ? doneMsg() + ' You can raid again' : 'The gate opens'} ${next ? `${tmrw ? 'tomorrow ' : ''}at <b>${clock(next)}</b> your time.` : 'tomorrow.'}` : 'Checking the next raid…'}</p>
      ${can || (win && !next) ? '' : `<div class="count" id="count">${win ? span(Date.parse(next) - nowS()) : '-:--'}</div>`}
      ${back ? '<p class="note">The gate is shut, but you were in this raid. You can still get back in.</p>' : ''}<div class="row" style="margin-top:14px">${can || back ? `<button class="btn big" data-join type="button">${can ? 'Join the raid' : 'Get back in'}</button>` : ''}${gm ? `<button class="btn ${can ? 'dark' : ''}" data-practice type="button">Practice with bots</button>` : ''}</div>
      ${gm ? '<p class="note" style="margin-top:10px">Only you, the Guildmaster, can practice. It’s open any time, gives no loot and doesn’t use an attempt.</p>' : ''}</div>
      <canvas id="bossart" width="300" height="230" aria-hidden="true"></canvas></div>
    <h2 style="font-size:22px;color:var(--gold2);margin-top:22px">What you’ll face</h2>
    <p class="sub">You’ll find out when you walk in. Read what’s on your screen, and talk to each other.</p>
    <p class="note" style="margin-top:12px">You get two attempts a day, and one win ends your raiding for the day. Every time a party falls, he’s 10% weaker for the next fight of that raid. Beat him and everyone gets a piece of gear. The fewer mistakes, the better the odds. <a href="../news/raids/" target="_top">Read all about raids</a></p>`;
  const c = $('#bossart').getContext('2d'), t0 = performance.now(); cancelAnimationFrame(raf);
  const spin = () => { if (screen !== 'home') return; c.clearRect(0, 0, 300, 230); drawBoss(c, 150, 222, 1.9, 'idle', (performance.now() - t0) / 1000); raf = requestAnimationFrame(spin); }; spin();
}
setInterval(() => {
  if (screen === 'home' && win) { const el = $('#count'); if (homeCan !== canJoin()) home(); else if (el && nextAt()) el.textContent = span(Date.parse(nextAt()) - nowS()); if (nowS() > Date.parse(win.ends_at) && !loading) loadState(); }
  if (screen === 'lobby') lobbyClock();
}, 500);
async function loadState() {
  loading = true; setTimeout(() => { loading = false; }, 15000); const had = err;
  try {
    if (DEV) win = { starts_at: new Date(Date.now() - 1000).toISOString(), opens_at: new Date(Date.now() - 1000).toISOString(), ends_at: new Date(Date.now() + 1.8e6).toISOString() };
    else {
      const r = await fetch(API + '/state', { headers: { authorization: 'Bearer ' + token() } }); if (!r.ok) throw new Error(r.status === 401 ? 'Please sign in on the main page first.' : 'The server had a problem. Try again in a moment.');
      const s = await r.json(); win = s.raid; gm = s.me?.role === 'admin'; today = { left: s.raid.left ?? 2, looted: !!s.raid.looted, next: s.raid.next, back: !!s.raid.back }; skew = Date.parse(s.now) - Date.now();
    }
    err = had;
  } catch (e) { err = e instanceof TypeError ? 'Can’t reach the server. Check your connection.' : e.message; }
  if (screen === 'home') home();
}
function drawLobby() {
  if (!lobby) { view.innerHTML = '<p class="sub">Entering the gate…</p>'; return; }
  const L = lobby, mine = L.players.find(p => p.id === me), seated = L.players.filter(p => p.can !== false), n = seated.length;
  view.innerHTML = `<div class="row" style="justify-content:space-between"><h1 class="h1">${L.practice ? 'Practice raid' : 'Raid lobby'}</h1><button class="mini" data-leave type="button">Leave</button></div>
    <p class="sub" id="lobmsg" role="status"></p>
    <div class="seats">${seated.map(p => { const C = CLASSES[p.cls]; return `<div class="seat ${p.ready ? 'rdy' : ''}" style="--c:${C.c}"><div class="p"><svg viewBox="0 0 64 64" aria-hidden="true"><path d="${C.s}"/></svg></div><b>${esc(p.name)}</b><small>Level ${p.L} ${C.n}${p.bot ? ' · bot' : ''}</small><span class="st">${p.ready ? 'Ready' : 'Getting ready'}</span>${L.practice ? '' : `<small>${p.left === 1 ? 'Last attempt today' : tries(p.left) + ' left'}</small>`}</div>`; }).join('')}
      ${Array.from({ length: Math.max(0, (L.practice ? 3 : L.max) - n) }, () => '<div class="seat empty" style="--c:#555"><span class="st">Open spot</span></div>').join('')}</div>
    <div class="row">${L.fighting || (mine && mine.can === false) ? '' : `<button class="btn big ${mine?.ready ? 'dark' : ''}" data-ready type="button">${mine?.ready ? 'Not ready' : 'I’m ready'}</button>`}<button class="mini" data-mute type="button">${SND.muted ? 'Sound off' : 'Sound on'}</button></div>
    ${mine && !mine.abil ? '<p class="note" style="margin-top:10px">You haven’t learned an ability yet. Pick one on the Hero page to hit harder.</p>' : ''}`;
  lobbyClock();
}
function lobbyClock() {
  const el = $('#lobmsg'); if (!el || !lobby) return; const L = lobby, on = L.players.filter(p => p.can !== false), ready = on.filter(p => p.ready).length, can = L.players.find(p => p.id === me)?.can !== false;
  const weak = L.wipes ? ` He’s ${Math.min(50, L.wipes * 10)}% weaker after ${L.wipes === 1 ? 'the last try' : L.wipes + ' tries'}.` : '';
  const shut = !L.practice && L.window?.stay_until && nowS() >= Date.parse(L.window.ends_at) ? ` The gate is shut, but you’re already in. You can start another fight until ${clock(L.window.stay_until)}.` : '';
  el.textContent = !can ? doneMsg() + ' You can’t join another fight today.' : L.fighting ? 'A fight is under way. You can join the next one.'
    : L.in != null ? `The fight starts in ${Math.max(0, Math.ceil(L.in - (performance.now() - L.at) / 1000))}…${ready < on.length ? ' Ready up or you’ll sit this one out.' : ''}${weak}`
    : L.practice ? 'Two bots are ready to fight beside you.' + weak
    : on.length < L.min ? 'You need at least two heroes. Call a friend!' + weak + shut : 'Waiting for at least two heroes to be ready.' + weak + shut;
}

// ---------- the fight ----------
function startFight(d) {
  const spots = [[250, 372], [150, 352], [305, 322], [195, 302], [90, 322]]; endInfo = null; if (!d.practice && !d.watch && d.left != null) today = { ...today, left: d.left }; if (lobby) lobby = { ...lobby, in: null, fighting: false, players: lobby.players.map(p => ({ ...p, ready: p.bot })) };   // the old countdown is over
  F = { ...d, h: Object.fromEntries(d.heroes.map((h, i) => [h.id, { ...h, hp: h.max, x: spots[i][0], y: spots[i][1], anim: 'idle', at: Math.random() * 2, st: 0 }])), ids: d.heroes.map(h => h.id), s: null }; M = null;
  B = { t: 0, fx: [], fl: [], vfx: [], proj: [], anim: 'idle', at: 0, shake: 0, hp: d.boss.hp, show: d.boss.hp, banner: null, over: null }; screen = 'fight';
  view.innerHTML = `<div class="frames">${F.ids.map(id => { const h = F.h[id]; return `<div class="fr ${id === me ? 'me' : ''}" data-f="${esc(id)}" style="--c:${CLASSES[h.cls].c}"><div class="n"><span>${esc(h.name)}</span><span class="sk" title="Rune Rush misses"></span></div><div class="hb"><i></i></div></div>`; }).join('')}</div>
    <div class="arena"><div class="stage"><span class="twist" title="${esc(d.twist.d)}">Twist: ${esc(d.twist.n)}</span><canvas class="cv" width="1600" height="800"></canvas></div><div class="mech" hidden></div></div>
    <div class="say" role="status">${d.watch ? 'You’re watching this one. Join the next attempt from the lobby.' : esc(d.twist.d)}</div>
    <div class="bar">${d.abil.map((a, i) => `<button class="ab" type="button" data-ab="${i}" style="--c:${CLASSES[F.h[me].cls].c}"><span class="ai">${icon(AB[a.k][3])}</span><b>${esc(a.n)}</b><small>${esc(abilTxt(a.k))}</small><span class="ky">${i + 1}</span><span class="cd" hidden></span></button>`).join('')}</div>
    <div class="row" style="margin-top:10px;justify-content:space-between"><button class="mini" data-mute type="button">${SND.muted ? 'Sound off' : 'Sound on'}</button><button class="mini" data-leave type="button">${d.practice ? 'End practice' : 'Leave the raid'}</button></div>`;
  cancelAnimationFrame(raf); let last = performance.now(); const c = $('canvas.cv').getContext('2d');
  const loop = now => { if (screen !== 'fight') return; const dt = Math.min(.05, Math.max(0, now - last) / 1000); last = now; raf = requestAnimationFrame(loop); step(dt); draw(c); tickMech(); }; raf = requestAnimationFrame(loop);
  if (d.t0 < 2) { banner('QUOTAGOR AWAKENS', '#d9a8ff'); snd('warn'); } focusMe(); frames();
}
// In a raid, heals and shields cover the whole party.
const abilTxt = k => { const kind = AB[k][5]; return SKILLS.UTIL[AB[k][2]] ? abTxt(AB[k]) : kind === 'heal' ? 'Heals the whole party' : kind === 'shield' ? 'Shields the whole party' : kind === 'aoe' ? 'Big hit' : abTxt(AB[k]); };
function focusMe() { try { window.focus(); } catch (e) {} }
function banner(t, col) { if (B) B.banner = { t, col, life: 2.2 }; }
function frames() {
  if (!F) return;
  for (const id of F.ids) {
    const h = F.h[id], el = $(`[data-f="${CSS.escape(id)}"]`); if (!el) continue; const s = M?.st?.[id]; el.querySelector('i').style.width = Math.max(0, h.hp / h.max * 100) + '%';
    el.classList.toggle('low', h.hp < h.max * .35); el.classList.toggle('dead', !!h.dead); el.classList.toggle('off', !!h.off); el.classList.toggle('shd', !!h.shield); el.querySelector('.sk').textContent = h.dead ? 'DOWN' : h.st ? '☠' : ''; el.classList.toggle('ok', s === 'ok'); el.classList.toggle('fail', s === 'fail');
  }
}
const STOPS = ['stun', 'stunall', 'fear', 'poly'];   // what can stop Closing Bell
function snap(d) {
  F.s = d; B.hp = d.hp; if (M && M.k === 'break' && d.br != null) { const i = $('.meter i'); if (i) i.style.width = Math.min(100, d.br) + '%'; }
  for (const [id, hp, dead, st, sh, buff, off, cds] of d.h) { const h = F.h[id]; if (!h) continue; h.hp = hp; if (dead && !h.dead) h.at = 0; h.dead = !!dead; h.st = st; h.shield = sh; h.buff = buff; h.off = off; if (id === me) h.cds = cds; }
  for (const [e, ...a] of d.ev) {
    const h = F.h[a[0]];
    if (e === 'a' && h) { act(h, 'atk'); hitBoss(a[1], a[2], 17); }
    if (e === 'd' || e === 'm') hitBoss(a[1], a[2], e === 'd' ? 26 : 15);
    if (e === 'ab' && h) { const kind = AB[a[1]][5]; act(h, kind === 'shield' ? 'def' : kind === 'heal' ? 'heal' : 'sp'); float(h.x, h.y - 120, AB[a[1]][2], CLASSES[h.cls].c, 16); cast(h, a[1]); if (a[0] === me) snd('ab'); }
    if (e === 'x' && h) {
      const big = a[1] > h.max * .25; if (!h.dead) act(h, 'hit'); float(h.x, h.y - 80, '-' + a[1], '#ff6b52', big ? 30 : 17); if (a[0] === me) snd('hurt');
      if (a[2] === 'auto') { if (B.anim === 'idle') { B.anim = 'attack'; B.at = .45; } B.proj.push({ x: 560, y: 210, tx: h.x, ty: h.y - 50, t: 0 }); }
      if (big) { B.shake = .4; ring(h.x, h.y - 40, '#ff5a3c', 130); }
    }
    if (e === 'h' && h && a[1] > h.max * .03) float(h.x + 20, h.y - 100, '+' + a[1], '#7fd65a', 18);
    if (e === 'miss' && h) float(h.x, h.y - 90, 'MISSED', '#bfe6ff', 16);
    if (e === 'soul' && h) float(h.x, h.y - 110, 'SOULSTONE!', '#c08cff', 20);
    if (e === 'melt') { B.shake = .5; ring(300, 340, '#ff7a2a', 420); snd('warn'); }
    if (e === 'shatter') { banner('SHATTERED! -' + Number(a[0]).toLocaleString('en-US'), '#ffd21f'); B.shake = .8; ['#ffd21f', '#fff', '#ff9d2a', '#b58cff'].forEach((c, i) => ring(BX, 240, c, 160 + i * 60)); snd('win'); }
  }
  frames();
  document.querySelectorAll('[data-ab]').forEach(b => { const i = +b.dataset.ab, h = F.h[me], cd = h?.cds?.[i] || 0, o = b.querySelector('.cd'), k = F.abil[i].k, kind = SKILLS.UTIL[AB[k][2]]?.m || AB[k][5]; o.hidden = cd <= 0; o.textContent = Math.ceil(cd); b.disabled = !!h?.dead; b.classList.toggle('hot', cd <= 0 && !!d.cast && (STOPS.includes(kind) || kind === 'shield')); });
}
function act(h, a) { const n = ART['h_' + h.cls].anims; if (!n[a]) a = n.sp && a !== 'hit' ? 'sp' : 'atk'; if (h.anim !== 'idle' && !['sp', 'heal', 'def'].includes(a)) return; h.anim = a; h.at = 0; }
const BX = 610, BY = 372;
function float(x, y, t, c, s) { if (B.fl.length < 60) B.fl.push({ x: x + rnd(-14, 14), y, t, c, s, life: 1.1 }); }
function hitBoss(n, crit, size) { float(BX + rnd(-50, 50), 190 + rnd(-40, 40), crit ? n + '!' : n, crit ? '#ffd21f' : '#fff', crit ? size + 7 : size); B.flash = .08; }
function ring(x, y, c, max) { B.fx.push({ x, y, c, max, l: .55 }); }
function cast(h, k) {
  const a = AB[k], kind = a[5], util = SKILLS.UTIL[a[2]], f = AFX[a[2]] || FX_DEFAULT[kind]; if (!f) return;
  const [fk, hue, sc, how, imp] = f, party = ['heal', 'shield'].includes(kind) && !util, foe = util ? ['target', 'all', 'rand', 'weak'].includes(util.at) : !['heal', 'shield', 'buff', 'summon'].includes(kind);
  const play = (x, feet, mid) => { const X = FXL[fk]; if (X) B.vfx.push({ k: fk, hue, sc: X.sc * (sc || 1), x, y: X.a === 'b' ? feet : mid, t: 0 }); };
  if (how === 'proj' || how === 'beam') B.proj.push({ x: h.x + 30, y: h.y - 60, tx: BX, ty: 250, t: 0, fk, hue, sc, imp });
  else if (foe) play(BX, BY, 260); else if (party) F.ids.forEach(id => { const t = F.h[id]; if (!t.dead) play(t.x, t.y, t.y - 55); }); else play(h.x, h.y, h.y - 55);
}
function step(dt) {
  B.t += dt; B.at += dt; if (B.flash > 0) B.flash -= dt; if (B.shake > 0) B.shake = Math.max(0, B.shake - dt); B.show += (B.hp - B.show) * Math.min(1, dt * 8);
  for (const id of F.ids) F.h[id].at += dt; B.fl.forEach(f => { f.life -= dt; f.y -= 42 * dt; }); B.fl = B.fl.filter(f => f.life > 0); B.fx.forEach(f => { f.l -= dt; }); B.fx = B.fx.filter(f => f.l > 0);
  B.vfx.forEach(v => { v.t += dt; }); B.vfx = B.vfx.filter(v => v.t * FXL[v.k].fps < FXL[v.k].n); if (B.banner && (B.banner.life -= dt) <= 0) B.banner = null;
  B.proj = B.proj.filter(p => { p.t += dt / .35; if (p.t < 1) return true; if (p.imp && FXL[p.imp]) B.vfx.push({ k: p.imp, hue: p.hue, sc: FXL[p.imp].sc * (p.sc || 1), x: p.tx, y: FXL[p.imp].a === 'b' ? BY : p.ty, t: 0 }); else if (!p.fk) ring(p.tx, p.ty, '#b04aff', 50); return false; });
}
// Quotagor is the Demon Slime boss recoloured violet. Each sheet is recoloured once and kept.
const TINT = {};
function bossImg(an) {
  if (TINT[an]) return TINT[an]; const im = IMG['demon_' + an]; if (!im || !im.complete || !im.naturalWidth) return null;
  const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const x = c.getContext('2d'); x.filter = 'hue-rotate(235deg) saturate(1.25) brightness(1.12)'; x.drawImage(im, 0, 0); return TINT[an] = c;
}
function drawBoss(c, x, y, sc, an, t, o = {}) {
  const A = ART.demon, n = A.anims[an], im = bossImg(an), f = an === 'idle' ? Math.floor(t * 8) % n : Math.min(n - 1, Math.floor(o.k != null ? o.k * n : t * (an === 'death' ? 11 : 14))), [l, , r, b] = A.bb; if (!im) return true;
  c.save(); c.imageSmoothingEnabled = false; c.shadowColor = o.glow || '#8a3aff'; c.shadowBlur = o.glow ? 34 : 16; if (o.flash) c.filter = 'brightness(1.7)'; c.drawImage(im, f * A.fw, 0, A.fw, A.fh, Math.round(x - (l + r) / 2 * sc), Math.round(y - b * sc), A.fw * sc, A.fh * sc); c.restore();
  return an !== 'idle' && f >= n - 1;
}
function txt(c, t, x, y, size, col, w = 4) { c.font = `800 ${size}px Cinzel`; c.textAlign = 'center'; c.lineJoin = 'round'; c.lineWidth = w; c.strokeStyle = '#000'; c.strokeText(t, x, y); c.fillStyle = col; c.fillText(t, x, y); }
function hall(c) {   // the hall at quarter's end: a falling chart, and a clock that nears midnight as he weakens
  const g = c.createLinearGradient(0, 0, 0, 400); g.addColorStop(0, '#1a0b2a'); g.addColorStop(.7, '#35163f'); g.addColorStop(1, '#1b0f1c'); c.fillStyle = g; c.fillRect(-20, -20, 840, 440);
  c.fillStyle = '#26123a'; for (let i = 0; i < 6; i++) { c.fillRect(20 + i * 152, 40, 34, 260); c.fillRect(12 + i * 152, 30, 50, 14); }
  c.strokeStyle = '#ff4a5a66'; c.lineWidth = 3; c.beginPath(); c.moveTo(60, 90); [[130, 70], [200, 120], [260, 105], [330, 170], [400, 160], [470, 225]].forEach(p => c.lineTo(...p)); c.stroke();
  const k = 1 - B.show / F.boss.max; c.fillStyle = '#0d0616'; c.strokeStyle = '#d6a640'; c.lineWidth = 5; c.beginPath(); c.arc(400, 130, 52, 0, 6.3); c.fill(); c.stroke(); for (let i = 0; i < 12; i++) { const a = i * .5236; c.fillStyle = '#d6a640'; c.fillRect(398 + Math.cos(a) * 43, 128 + Math.sin(a) * 43, 4, 4); }
  const hand = (a, l, w) => { c.strokeStyle = '#f3cf6e'; c.lineWidth = w; c.beginPath(); c.moveTo(400, 130); c.lineTo(400 + Math.sin(a) * l, 130 - Math.cos(a) * l); c.stroke(); }; hand(-.5 + k * .5, 24, 5); hand(-6 + k * 6, 38, 3);
  c.fillStyle = '#241326'; c.fillRect(-20, 296, 840, 120); c.fillStyle = '#ffffff09'; for (let i = 0; i < 9; i++) c.fillRect(i * 100 - 20, 296, 50, 120);
}
function hero(c, h, t) {
  const A = ART['h_' + h.cls], n = A.anims, sc = heroScale(h.cls) * .86, [l, tp, r, b] = A.bb, top = h.y - (b - tp) * sc;
  let a = h.dead ? 'death' : B.over === 'win' ? 'idle' : h.anim, f = h.dead ? Math.min(n.death - 1, Math.floor(h.at * 12)) : a === 'idle' ? Math.floor(h.at * 9) % n.idle : Math.floor(h.at * 14); if (!h.dead && a !== 'idle' && f >= n[a]) { h.anim = a = 'idle'; h.at = 0; f = 0; }
  const im = IMG['h_' + h.cls + '_' + a]; c.fillStyle = '#0007'; c.beginPath(); c.ellipse(h.x, h.y + 2, 34, 7, 0, 0, 6.3); c.fill();
  if (im && im.complete && im.naturalWidth) { c.save(); c.imageSmoothingEnabled = false; c.globalAlpha = h.dead ? .45 : h.off ? .4 : 1; if (h.buff) { c.shadowColor = '#ffd21f'; c.shadowBlur = 20; } c.drawImage(im, f * A.fw, 0, A.fw, A.fh, Math.round(h.x - (l + r) / 2 * sc), Math.round(h.y - b * sc), A.fw * sc, A.fh * sc); c.restore(); }
  if (h.dead) { c.save(); c.globalAlpha = .75 + Math.sin(t * 3) * .15; txt(c, 'ghost', h.x, h.y - 70 + Math.sin(t * 2) * 5, 13, '#d9c8ff', 3); c.restore(); }
  if (h.shield && !h.dead) { c.strokeStyle = '#8fd0ff'; c.fillStyle = '#8fd0ff22'; c.lineWidth = 3; c.beginPath(); c.ellipse(h.x, (top + h.y) / 2, 48, (h.y - top) / 2 + 14, 0, 0, 6.3); c.fill(); c.stroke(); }
  txt(c, h.name, h.x, top - 8, 12, h.id === me ? '#ffd21f' : '#f0e2bf', 3);
  if (h.bub && h.bub.till > performance.now()) { const S = SYM[h.bub.s]; c.fillStyle = '#fff'; c.strokeStyle = '#000'; c.lineWidth = 3; c.beginPath(); c.roundRect(h.x - 24, top - 66, 48, 44, 10); c.fill(); c.stroke(); c.save(); c.translate(h.x - 16, top - 61); c.scale(1.35, 1.35); c.fillStyle = S[2]; c.strokeStyle = '#000'; c.lineWidth = .8; const p = new Path2D(ICONS[S[1]]); c.fill(p, 'evenodd'); c.stroke(p); c.restore(); }
}
function draw(c) {
  const t = B.t, s = F.s, bell = s?.cast, dead = B.over === 'win'; c.save(); c.setTransform(2, 0, 0, 2, 0, 0); if (B.shake) c.translate(rnd(-1, 1) * B.shake * 14, rnd(-1, 1) * B.shake * 14); hall(c);
  if (dead && !B.dd) { B.dd = true; B.at = 0; } const an = dead ? 'death' : bell ? 'attack' : B.anim;
  c.fillStyle = '#0008'; c.beginPath(); c.ellipse(BX, BY + 2, 110, 14, 0, 0, 6.3); c.fill();
  const fin = drawBoss(c, BX, BY, 2.3, an, an === 'idle' ? t : B.at, { glow: M?.k === 'break' ? '#ffd21f' : bell ? '#ff4a2a' : s?.ex ? '#ff9a6b' : 0, flash: B.flash > 0, k: bell ? bell.el / bell.dur * .5 : undefined }); if (fin && !dead && !bell) B.anim = 'idle';
  if ((s?.stun || M?.k === 'break') && !dead) { c.fillStyle = '#ffd21f'; for (let i = 0; i < 4; i++) { const a = t * 5 + i * 1.57; c.beginPath(); c.arc(BX + Math.cos(a) * 44, 118 + Math.sin(a) * 10, 5, 0, 6.3); c.fill(); } }
  F.ids.map(id => F.h[id]).sort((a, b) => a.y - b.y).forEach(h => hero(c, h, t));   // back row first
  c.imageSmoothingEnabled = false;
  B.proj.forEach(p => {
    const x = p.x + (p.tx - p.x) * p.t, y = p.y + (p.ty - p.y) * p.t - Math.sin(p.t * 3.14) * 24, X = p.fk && FXL[p.fk], im = X && fxImg(p.fk, p.hue);
    if (im) { const z = X.sc * (p.sc || 1); c.drawImage(im, (Math.floor(t * X.fps) % X.n) * X.fw, 0, X.fw, X.fh, x - X.fw * z / 2, y - X.fh * z / 2, X.fw * z, X.fh * z); }
    else { c.save(); c.fillStyle = '#d08cff'; c.shadowColor = '#b04aff'; c.shadowBlur = 16; c.beginPath(); c.arc(x, y, 9, 0, 6.3); c.fill(); c.restore(); }
  });
  B.vfx.forEach(v => { const X = FXL[v.k], im = fxImg(v.k, v.hue); if (!im) return; const w = X.fw * v.sc, h = X.fh * v.sc; c.drawImage(im, Math.min(X.n - 1, Math.floor(v.t * X.fps)) * X.fw, 0, X.fw, X.fh, Math.round(v.x - w / 2), Math.round(X.a === 'b' ? v.y - h : v.y - h / 2), w, h); });
  B.fx.forEach(f => { const q = 1 - f.l / .55; c.globalAlpha = Math.max(0, 1 - q); c.strokeStyle = f.c; c.lineWidth = 8 * (1 - q) + 1; c.beginPath(); c.arc(f.x, f.y, 10 + f.max * q, 0, 6.3); c.stroke(); });
  B.fl.forEach(f => { c.globalAlpha = Math.min(1, f.life * 2); txt(c, f.t, f.x, f.y, f.s, f.c); }); c.globalAlpha = 1;
  // boss health, with the phase marks
  c.fillStyle = '#000c'; c.fillRect(178, 8, 444, 24); c.fillStyle = '#6a2ab8'; c.fillRect(180, 10, 440 * Math.max(0, B.show / F.boss.max), 20); c.fillStyle = '#fff8'; c.fillRect(180 + 440 * .7, 10, 2, 20); c.fillRect(180 + 440 * .35, 10, 2, 20);
  txt(c, `Quotagor  ·  ${Math.ceil(Math.max(0, B.show) / F.boss.max * 100)}%${s?.st > 1 ? `  ·  ${s.st} clean in a row` : ''}`, 400, 25, 13, '#fff', 3);
  if (bell) { c.fillStyle = '#000c'; c.fillRect(228, 38, 344, 20); c.fillStyle = '#ff6a3c'; c.fillRect(230, 40, 340 * Math.min(1, bell.el / bell.dur), 16); txt(c, 'Closing Bell: stun him or shield up!', 400, 53, 12, '#fff', 3); }
  if (B.banner) { c.globalAlpha = Math.min(1, Math.max(0, B.banner.life * 1.5)); txt(c, B.banner.t, 400, M ? 70 : 235, M || B.banner.t.length > 26 ? 24 : 36, B.banner.col, 7); c.globalAlpha = 1; }
  if (B.over) { c.fillStyle = dead ? '#0005' : '#0009'; c.fillRect(-20, -20, 840, 440); txt(c, dead ? 'VICTORY!' : 'THE PARTY HAS FALLEN', 400, 210, dead ? 62 : 40, dead ? '#ffd21f' : '#ff8a70', 8); }
  c.restore();
}

// ---------- mechanics ----------
const TOUCH = matchMedia('(hover:none),(pointer:coarse)').matches;   // phones get arrow buttons, so show arrows there
const keyHtml = (k, cls) => `<span class="key ${cls}">${TOUCH && ARR[k] || k}</span>`, symHtml = (s, cls = '', tag = 'button', at = '') => `<${tag} ${tag === 'button' ? 'type="button"' : ''} class="sy ${cls}" style="--s:${SYM[s][2]}" ${at}>${icon(SYM[s][1])}${SYM[s][0]}</${tag}>`;
const PAD = '<div class="pad">' + ['W', 'A', 'S', 'D'].map(k => `<button type="button" data-k="${k}" aria-label="${k}">${ARR[k]}</button>`).join('') + '</div>';
function mech(d) {
  const t = performance.now(), keep = d.again && M && M.id === d.id;
  if (keep) { Object.assign(M, { clue: d.clue ?? M.clue, holder: d.holder ?? M.holder, seers: d.seers ?? M.seers, role: d.role, st: d.st, n: d.n }); if (d.safe) { M.safe = d.safe; M.showTill = t + d.show * 1000; } return paint(); }
  M = { ...d, open: t + d.lead * 1000, end: t + d.left * 1000, i: d.n[me] || 0, pings: {}, mashed: 0, got: [], state: d.st[me] };
  if (d.k === 'rune') { M.need = d.v === 'mirror' ? d.seq.map(x => OPP[x]) : d.v === 'reverse' ? d.seq.slice().reverse() : d.seq; M.hideAt = d.show ? t + d.lead * 1000 - 100 : Infinity; }
  if (d.k === 'floor') M.showTill = t + d.show * 1000; snd('warn'); focusMe(); paint(); frames();
  if (innerWidth <= 700) for (const ms of [60, 250]) setTimeout(() => $('.mech')?.scrollIntoView({ block: 'end' }), ms);   // on phones the panel sits under the stage; wait for the page around us to grow first
}
function paint() {
  const el = $('.mech'); if (!el || !M) return; el.hidden = false; el.classList.toggle('low', M.k === 'break'); const play = M.role === 'play', ghost = M.role === 'ghost';
  const box = (h, d, body) => { el.innerHTML = `<div><h2>${h}</h2><p class="d">${d}</p>${M.k === 'break' ? '' : '<div class="tb"><i></i></div>'}${body}</div>`; };
  if (M.k === 'rune') {
    if (!play) return box('Rune Rush', ghost ? 'You’re a ghost, so you can’t be hit. Cheer them on!' : 'The party is typing runes.', '');
    const how = { normal: 'Press the keys in order. <b>One miss hurts. Two and you’re out!</b>', reverse: '<b>REVERSED:</b> press them from right to left!', hidden: '<b>BLACKOUT:</b> memorize them, then type them!', mirror: '<b>MIRRORED:</b> press the opposite! W is S, A is D.' }[M.v];
    box('Rune Rush', how, `<div class="keys" id="keys"></div>${PAD}`); return drawKeys();
  }
  if (M.k === 'code') {
    const others = M.clue.filter(c => c.id !== me), own = M.clue.find(c => c.id === me);
    const boxes = others.map(c => `<div><h3>${esc(nameOf(c.id))}’s code: shout it!</h3><div class="syms" data-for="${esc(c.id)}">${c.code.map((s, i) => symHtml(s, '', 'button', `data-shout="${s}" data-i="${i}"`)).join('')}</div></div>`).join('');
    const mine = play ? `<div><h3>Your code${own ? '' : ` is on ${esc(nameOf(M.holder))}’s screen`}</h3>${own ? `<div class="syms">${own.code.map(s => symHtml(s, 'sl f', 'span')).join('')}</div>` : ''}<div class="syms" id="slots"></div><div class="syms">${SYM.map((_, s) => symHtml(s, '', 'button', `data-c="${s}" title="Key ${s + 1}"`)).join('')}</div><div class="who" id="who"></div></div>` : '';
    box('Split Code', ghost ? 'Ghosts see every code. <b>Click symbols to shout them!</b>' : play ? '<b>Click</b> your teammate’s symbols to shout them. Enter yours as you hear it.' : 'The party is trading codes.', `<div class="two">${boxes}${mine}</div>`); return drawCode();
  }
  if (M.k === 'floor') {
    const seer = M.seers.includes(me), names = M.seers.filter(id => id !== me && F.h[id]).map(nameOf).join(' and ');
    box('Safe Floor', seer && play ? '<b>You’re the Seer!</b> Click the green tiles to mark them, then move to one with W A S D.' : seer ? '<b>Ghost sight:</b> click the green tiles to mark them for the others.' : play ? `<b>${esc(names || 'The Seer')}</b> can see the safe tiles. Get to a marked one. <b>One hero per tile!</b>` : 'The party is looking for safe tiles.', `<div class="fl" id="fl"></div>${play ? PAD : ''}`); return drawFloor();
  }
  if (M.k === 'break') box('BREAK HIM!', play ? 'He’s stunned. Everyone mash <b>Space</b>!' : 'He’s stunned! The party is hitting him with everything.', `<div class="meter"><i></i></div>${play ? '<button class="mash" type="button" data-mash>SPACE!</button>' : ''}`);
}
function drawKeys() {
  const el = $('#keys'); if (!el) return; const t = performance.now(), hid = t > M.hideAt && M.state === 'wait', len = M.seq.length, rev = M.v === 'reverse';
  el.innerHTML = M.seq.map((k, j) => { const at = rev ? len - 1 - j : j, done = at < M.i, cur = at === M.i && M.state === 'wait' && t >= M.open; return keyHtml(hid && !done ? '?' : k, (done ? 'done ' : '') + (cur ? 'on ' : '') + (M.state === 'fail' && at === M.i ? 'bad ' : '') + (hid && !done ? 'hid' : '')); }).join('') + (M.state === 'ok' ? '<p class="res">Perfect!</p>' : M.state === 'fail' ? '<p class="res no">Missed!</p>' : '');
}
function drawCode() {
  const sl = $('#slots'); if (sl) sl.innerHTML = Array.from({ length: M.len }, (_, i) => i < M.i && M.got[i] != null ? symHtml(M.got[i], 'sl f', 'span') : `<span class="sy sl ${i < M.i ? 'f' : ''}" style="--s:#8a6ab8">${i < M.i ? '✓' : i + 1}</span>`).join('');
  document.querySelectorAll('[data-for]').forEach(b => { const id = b.dataset.for, n = M.st[id] === 'ok' ? 99 : M.n[id] || 0; b.querySelectorAll('[data-i]').forEach(x => { x.classList.toggle('past', +x.dataset.i < n); x.classList.toggle('next', +x.dataset.i === n); }); });
  const w = $('#who'); if (w) w.textContent = M.state === 'ok' ? 'Done! Keep shouting for your team.' : M.state === 'fail' ? 'Out of time!' : M.msg || (M.holder && M.holder !== me ? `Listen for ${nameOf(M.holder)}…` : '');
}
function drawFloor() {
  const el = $('#fl'); if (!el || !M) return; const t = performance.now(), see = M.boom || (M.safe && t < M.showTill ? M.safe : null), at = {};
  for (const [id, c] of Object.entries(M.pos)) if (F.h[id] && !F.h[id].dead) (at[c] = at[c] || []).push(id);
  if (!el.children.length) el.innerHTML = Array.from({ length: M.cols * M.rows }, (_, c) => `<button type="button" class="ti" data-t="${c}" aria-label="Tile ${c + 1}"></button>`).join('');
  [...el.children].forEach((b, c) => { b.classList.toggle('safe', !!see && see.includes(c)); b.classList.toggle('ping', M.pings[c] > t); const h = (at[c] || []).map(id => `<i class="${id === me ? 'me' : ''}" style="--c:${CLASSES[F.h[id].cls].c}">${esc(F.h[id].name[0])}</i>`).join(''); if (b.dataset.h !== h) { b.dataset.h = h; b.innerHTML = h; } });
}
function tickMech() {
  if (!M) return; const t = performance.now(), i = $('.tb i'); if (i) i.style.transform = `scaleX(${Math.max(0, Math.min(1, (M.end - t) / (M.dur * 1000)))})`;
  if (M.k === 'rune' && M.role === 'play') { const s = (t > M.hideAt) + '' + (t >= M.open); if (s !== M.last) { M.last = s; drawKeys(); } }
  if (M.k === 'floor') { const s = Math.floor(t / 250); if (s !== M.last) { M.last = s; drawFloor(); } }
  if (M.k === 'break' && M.mashed && t - (M.sent || 0) > 180) { tell({ t: 'b', n: Math.min(5, M.mashed) }); M.mashed = 0; M.sent = t; }
}
function press(k) {
  if (!M || M.role !== 'play') return; const t = performance.now();
  if (M.k === 'rune') { if (M.state !== 'wait' || t < M.open) return; tell({ t: 'k', k }); if (k === M.need[M.i]) { M.i++; snd('coin'); if (M.i === M.need.length) M.state = 'ok'; } else { M.state = 'fail'; snd('hurt'); } return drawKeys(); }
  if (M.k === 'floor') tell({ t: 'm', d: k });
}
function enter(s) { if (!M || M.k !== 'code' || M.state !== 'wait' || M.role !== 'play' || performance.now() < M.open) return; M.got[M.i] = s; tell({ t: 'c', s }); }
function mash() { if (M && M.k === 'break' && M.role === 'play') { M.mashed++; B.shake = Math.max(B.shake, .12); ring(BX + rnd(-60, 60), rnd(180, 320), '#ffd21f', 34); if (performance.now() - (M.snd || 0) > 90) { M.snd = performance.now(); snd('hit'); } } }
function progress(d) {
  if (!M) return; const h = F.h[d.id];
  if (d.st) { M.st[d.id] = d.st; if (h && M.k !== 'break') float(h.x, h.y - 130, d.st === 'ok' ? 'Clean!' : 'Missed!', d.st === 'ok' ? '#7fd65a' : '#ff6b52', 18); } if (d.n != null) M.n[d.id] = d.n;
  if (d.id === me) {
    if (d.st) M.state = d.st;
    if (M.k === 'code') { if (d.n != null) { M.i = d.n; M.msg = d.bad ? 'Wrong symbol! Start your code again.' : 'Good! Next one…'; if (d.bad) M.got = []; snd(d.bad ? 'hurt' : 'coin'); } if (d.st === 'ok') { M.i = M.len; snd('win'); } }
    if (M.k === 'rune') { if (d.n != null) M.i = Math.max(M.i, d.n); drawKeys(); }
  }
  if (M.k === 'code') drawCode(); frames();
}
function heard(d) {
  const h = F.h[d.id]; if (h) h.bub = { s: d.s, till: performance.now() + 2200 }; if (!M || M.k !== 'code' || d.id === me || !(d.id === M.holder || h?.dead)) return;
  M.msg = `${nameOf(d.id)} shouts: ${SYM[d.s][0]}!`; snd('ab'); const b = $(`[data-c="${d.s}"]`);
  if (b && d.id === M.holder) { b.classList.remove('heard'); void b.offsetWidth; b.classList.add('heard'); setTimeout(() => b.classList.remove('heard'), 1100); } drawCode();
}
function endMech(d) {
  if (!M || M.id !== d.id) return; const k = M.k; M.st = d.res; frames(); if (k === 'floor') { M.boom = d.safe; drawFloor(); B.shake = .5; }
  if (k !== 'break') { banner(d.clean ? 'FLAWLESS!' : 'Not clean…', d.clean ? '#7fd65a' : '#ff8a70'); snd(d.clean ? 'win' : 'hurt'); }
  M = null; setTimeout(() => { if (!M && F) closeMech(); }, k === 'floor' ? 900 : k === 'break' ? 100 : 700);
}
function closeMech() { M = null; const el = $('.mech'); if (el) { el.hidden = true; el.innerHTML = ''; } if (F) frames(); }

// ---------- the end ----------
function drawEnd() {
  const e = endInfo, won = e.t === 'win', mine = e.stats.find(s => s.id === me);
  view.innerHTML = `<div class="panel end ${won ? '' : 'lose'}"><h2>${won ? 'Quotagor falls!' : 'The party has fallen'}</h2>
    <p class="sub">${won ? `The quarter is saved in ${span(e.secs * 1000)}, with ${e.clean}% of mechanics clean.` : `He had ${Math.max(1, e.left)}% health left. ${mine && mine.strikes >= 2 ? 'Two missed Rune Rushes take you out, so slow down and get the first key right. ' : ''}${e.practice || !done() ? 'He’ll be weaker next time.' : ''}${e.practice || e.watch ? '' : done() ? ' That was your last attempt today. The gate opens for you again tomorrow at 7:30 am Eastern.' : ` You have ${tries(today.left)} left today.`}`}</p>
    <div id="loot"></div>
    <div class="scroll"><table class="tbl"><tr><th>Hero</th><th>Damage</th><th>Mechanics</th><th>At the end</th></tr>${e.stats.slice().sort((a, b) => b.dealt - a.dealt).map(s => `<tr><td>${esc(e.heroes[s.id]?.name)}</td><td>${s.dealt.toLocaleString('en-US')}</td><td>${s.ok} of ${s.of}</td><td>${s.dead ? 'Fell' : 'Standing'}</td></tr>`).join('')}</table></div>
    <div class="row" id="endbtn" style="justify-content:center"></div></div>`;
  showLoot(); endButtons();
}
function endButtons() { const el = $('#endbtn'); if (el) el.innerHTML = want && (endInfo.practice || !done()) ? `<button class="btn" data-again type="button">${endInfo.t === 'win' ? 'Back to the lobby' : 'Try again'}</button><button class="btn dark" data-leave type="button">Leave</button>` : '<button class="btn" data-leave type="button">Done</button>'; }
function showLoot() {
  const el = $('#loot'), e = endInfo; if (!el || e.t !== 'win') return; const note = (t, bad) => { el.innerHTML = `<p class="note"${bad ? ' style="color:var(--bad)"' : ''}>${t}</p>`; };
  if (e.practice) return note('Practice fights don’t drop loot. Join the real raid at 7:30 am or 9 pm Eastern.');
  if (!e.loot) return note('Looting the hoard…');
  if (e.loot.error) return note('The loot didn’t save. Tell the Guildmaster so it can be put right.', true);
  const g = e.loot.items[me], rest = Object.entries(e.loot.items).filter(([id]) => id !== me);
  el.innerHTML = (g ? `<div class="drop r-${esc(g.rarity)}"><div class="sparks">${Array.from({ length: 26 }, () => { const a = rnd(0, 6.3), d = rnd(90, 260); return `<i style="--x:${Math.cos(a) * d}px;--y:${Math.sin(a) * d}px"></i>`; }).join('')}</div><div class="rt">${esc(g.name)}</div><small>${esc(g.rarity[0].toUpperCase() + g.rarity.slice(1))} ${SLOTN[g.slot] || esc(g.slot)}</small><ul>${Object.entries(g.stats).map(([k, v]) => `<li>+${+v}% ${STATN[k] || esc(k)}</li>`).join('')}</ul>${g.special ? `<p class="sp">Special: ${SPEC[g.special] || ''}</p>` : ''}</div><p class="note">It’s in your Armory in the Shop tab. Put it on there. You can raid again tomorrow at 7:30 am Eastern.</p>` : `<p class="note">${e.watch ? 'You watched this one, so there’s no loot for you.' : 'You already have today’s loot. Come back tomorrow!'}</p>`)
    + (rest.length ? `<p class="note" style="margin-top:8px">${rest.map(([id, x]) => `${esc(e.heroes[id]?.name || 'A hero')} got <b class="r-${esc(x.rarity)}" style="color:var(--r)">${esc(x.name)}</b>`).join(' · ')}</p>` : '');
  if (g) { const f = document.createElement('div'); f.className = 'flash r-' + g.rarity; document.body.appendChild(f); setTimeout(() => f.remove(), 900); snd('win'); setTimeout(() => snd('coin'), 500); $('.drop').scrollIntoView({ block: 'nearest' }); }
}

// ---------- input ----------
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if ('join' in d) return connect('raid'); if ('practice' in d) return connect('practice'); if ('leave' in d) return leave();
  if ('ready' in d) { const p = lobby?.players.find(p => p.id === me); return tell({ t: 'ready', on: !p?.ready }); }
  if ('again' in d) { const lost = endInfo.t === 'wipe'; endInfo = null; if (lost) tell({ t: 'ready', on: true }); return go('lobby'); }
  if ('mute' in d) { SND.muted = !SND.muted; b.textContent = SND.muted ? 'Sound off' : 'Sound on'; return; }
  if (d.ab) return tell({ t: 'ab', i: +d.ab }); if (d.shout) return tell({ t: 'shout', s: +d.shout }); if (d.c) return enter(+d.c);
  if (d.t && M && M.k === 'floor') { const c = +d.t; if (M.seers.includes(me) && M.safe && M.safe.includes(c) && !(M.pings[c] > performance.now())) return tell({ t: 'ping', c }); if (M.role === 'play') tell({ t: 'go', c }); }
});
// phones: react on touch-down, not on release
document.addEventListener('pointerdown', e => { const b = e.target.closest('[data-k],[data-mash]'); if (!b) return; e.preventDefault(); if ('mash' in b.dataset) mash(); else press(b.dataset.k); });
function onKey(e) {
  if (screen !== 'fight' || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) return;
  const k = ARROW[e.key] || (e.key.length === 1 ? e.key.toUpperCase() : e.key);
  if (e.key === ' ') { e.preventDefault(); if (!e.repeat) mash(); return; }
  if (ARROW[e.key]) e.preventDefault(); if (OPP[k]) { if (!e.repeat || M?.k === 'floor') press(k); return; }
  if (/^[1-6]$/.test(k) && !e.repeat) { if (M && M.k === 'code' && M.role === 'play' && M.state === 'wait') enter(+k - 1); else if (+k <= 3) tell({ t: 'ab', i: +k - 1 }); }
}
document.addEventListener('keydown', onKey);
// inside the board's tab, keys pressed on the surrounding page count too
try { if (window.parent !== window) { const P = window.parent.document; P.addEventListener('keydown', onKey); addEventListener('pagehide', () => P.removeEventListener('keydown', onKey)); } } catch (e) {}

home(); loadState();
})();
