// The live raid server (Neon Function "raid"). Players connect with a WebSocket; the fight itself is in core.mjs.
// - The official raid (7:30 to 8 am and 9 to 10 pm Eastern) is one shared room. Nobody new gets in after that, but the people inside can stay 30 more minutes for their second attempt. Two attempts a day each, one win. The function can run as several copies, so one copy
//   holds a lease in Postgres and runs the fight; the others pass messages through quest.raid_bus (see db/raid.sql).
// - Practice is a private room with bot partners, run by whichever copy the player landed on. No loot.
// Deploy: see raid/deploy.mjs.
import { upgradeWebSocket } from '@neon/functions';
import { Raid, Bot, BOSS } from './core.mjs';
import KINDS from './kinds.mjs';

const DB = process.env.DATABASE_URL, SQL_URL = DB && 'https://' + new URL(DB).hostname.replace(/^[^.]+\./, 'api.') + '/sql';
export const db = { async q(query, params) {
  const res = await fetch(SQL_URL, { method: 'POST', headers: { 'Neon-Connection-String': DB, 'Neon-Raw-Text-Output': 'true', 'Neon-Array-Mode': 'true', 'Content-Type': 'application/json' }, body: JSON.stringify({ query, params }) });
  const j = await res.json().catch(() => ({})); if (!res.ok) throw new Error(j.message || 'db ' + res.status);
  const v = j.rows?.[0]?.[0]; return v ? JSON.parse(v) : null;
} };

const ME = crypto.randomUUID(), TICK = 100;
const local = new Map();            // player id -> Set of sockets on this copy, for the official raid
const rooms = new Set();            // practice rooms on this copy
let raid = null, lead = false, owner = '', out = [], remote = new Map(), win = null, skew = 0, syncing = false, nextSync = 0, timer = null, last = 0, idle = 0, closing = 0, stepT = 0;
const now = () => Date.now() + skew;
const put = (ws, s) => { try { if (ws.readyState === 1) ws.send(s); } catch (e) {} };
const toLocal = (pid, s) => { if (pid == null) for (const set of local.values()) for (const ws of set) put(ws, s); else for (const ws of local.get(pid) || []) put(ws, s); };

function makeRaid() {
  const slot = () => win?.starts_at;
  return new Raid({ now,
    send: (pid, m) => { const s = JSON.stringify(m); toLocal(pid, s);
      if (pid == null) for (const iso of new Set([...remote.values()].map(r => r.iso))) out.push({ dst: iso, body: { to: null, s } }); else if (remote.has(pid)) out.push({ dst: remote.get(pid).iso, body: { to: pid, s } }); },
    onStart: async pids => { const a = [raid.slot || slot(), '{' + pids.join(',') + '}']; for (let i = 0; i < 4; i++) { try { return await db.q('select quest.raid_start($1::timestamptz, $2::uuid[])::text', a); } catch (e) { console.error('start', e.message); await new Promise(r => setTimeout(r, 500 * (i + 1))); } } },
    onWin: async ({ pids, quality }) => { try { const r = raid.slot, items = await db.q('select quest.raid_win($1::timestamptz, $2::uuid[], $3::numeric, $4)', [r, '{' + pids.join(',') + '}', String(quality), BOSS.n.split(',')[0]]); raid?.send(null, { t: 'loot', items }); } catch (e) { console.error('loot', e.message); raid?.send(null, { t: 'loot', error: 1 }); } },
    onWipe: () => db.q('select quest.raid_wipe($1::timestamptz)::text', [raid.slot || slot()]).catch(e => console.error('wipe', e.message)),
  });
}
// Lease, relay and schedule in one database call. Every 2 s normally; while messages need relaying, about every 60 ms.
async function sync() {
  if (syncing) return; syncing = true; let bad = false; const batch = out; out = [];
  try {
    const r = await db.q('select quest.raid_sync($1, $2::jsonb, $3::boolean)', [ME, JSON.stringify(batch), String(local.size > 0 || (lead && remote.size > 0))]);
    skew = Date.parse(r.now) - Date.now(); win = r.window; const was = lead, ownerWas = owner; lead = r.lead; owner = r.owner;
    if (lead && !raid) { raid = makeRaid(); raid.wipes = r.wipes; raid.slot = win.starts_at; for (const pid of local.keys()) add(pid); out.push({ dst: 'all', body: {} }); }
    if (!lead && raid) { raid = null; remote.clear(); }
    if (raid) { if (raid.slot !== win.starts_at && !raid.F) { raid.slot = win.starts_at; raid.wipes = 0; } raid.window = raid.F ? raid.window : win; }
    out = out.filter(m => m.dst !== 'all');
    if (!lead && owner && owner !== ownerWas) for (const pid of local.keys()) out.push({ dst: 'lead', body: { iso: ME, pid, join: 1 } });   // a new copy runs the fight: introduce our players
    for (const b of r.box) {
      if ('s' in b) toLocal(b.to, b.s);
      else if (lead && b.pid) { if (b.gone) { remote.delete(b.pid); if (!local.has(b.pid)) raid.leave(b.pid); } else { const known = remote.has(b.pid); remote.set(b.pid, { iso: b.iso, at: Date.now() }); if (b.join || !known) await add(b.pid); for (const m of b.ms || []) raid.input(b.pid, m); } }
    }
    for (const [pid, x] of remote) if (Date.now() - x.at > 15000) { remote.delete(pid); if (!local.has(pid)) raid?.leave(pid); }
  } catch (e) { bad = true; console.error('sync', e.message); if (batch.length < 500) out = batch.concat(out); } finally { syncing = false; if (timer && relaying()) { clearTimeout(stepT); stepT = setTimeout(step, bad ? 500 : out.length ? 5 : 40); } }
}
const relaying = () => out.length > 0 || (lead ? remote.size > 0 : local.size > 0 && !!owner && owner !== ME);
function step() { if (timer && !syncing && (local.size || remote.size)) { nextSync = Date.now() + 1000; sync(); } }
async function add(pid) { const h = await db.q('select quest.raid_hero($1::uuid)', [pid]).catch(() => null); if (h && raid && (local.has(pid) || remote.has(pid))) raid.join(h); }

function loop() {
  const t = Date.now(), dt = Math.min(.5, (t - last) / 1000); last = t;
  if (raid) { try { raid.tick(dt); } catch (e) { console.error('tick', e); const ids = raid.F && !raid.F.over ? [...raid.F.heroes.keys()] : []; raid.F = null; raid.phase = 'lobby'; raid.lobbyDirty = true;
    if (ids.length) { for (const id of ids) { const p = raid.players.get(id); if (p) p.left++; } db.q('select quest.raid_void($1::timestamptz, $2::uuid[])::text', [raid.slot, '{' + ids.join(',') + '}']).catch(x => console.error('void', x.message)); } } }
  for (const r of rooms) { try { r.raid.tick(dt); r.bots.forEach(b => b.tick()); } catch (e) { console.error('practice', e); r.raid.F = null; r.raid.lobbyDirty = true; } }
  // the extra time after closing is over too and no fight is running: send everyone home
  if (raid && !raid.F && win && now() >= Date.parse(win.stay_until || win.ends_at)) nextSync = Math.min(nextSync, t);
  if (raid && !raid.F && win && !win.open && now() < Date.parse(win.opens_at)) { if (!closing) { raid.send(null, { t: 'closed', window: win, now: now() }); closing = setTimeout(() => { closing = 0; for (const set of local.values()) for (const ws of set) { try { ws.close(); } catch (e) {} } }, 1500); } }
  if ((local.size || lead) && t >= nextSync) { nextSync = t + (relaying() ? 1000 : lead ? 800 : 2000); if (local.size || remote.size || raid) sync(); }
  if (!local.size && !remote.size && !rooms.size) { if (++idle > 50) { clearInterval(timer); timer = null; raid = null; if (lead) { lead = false; db.q('select quest.raid_sync($1, $2::jsonb, $3::boolean)', [ME, '[]', 'false']).catch(() => {}); } owner = ''; } } else idle = 0;
}
function wake() { if (!timer) { last = Date.now(); idle = 0; nextSync = 0; timer = setInterval(loop, TICK); } }

// Bot partners of the same level, so practice works alone.
const BOTN = ['Sparring Sprite', 'Training Golem'];
function practice(ws, hero) {
  const room = { bots: [] }, pick = a => a[Math.floor(Math.random() * a.length)];
  room.raid = new Raid({ practice: true, now, send: (pid, m) => { if (pid == null || pid === hero.id) put(ws, JSON.stringify(m)); if (pid !== hero.id) { const c = JSON.stringify(m); for (const b of room.bots) if (pid == null || b.id === pid) b.on(JSON.parse(c)); } } });
  const classes = [...new Set(Object.keys(KINDS).map(k => k.split('.')[0]))].filter(c => c !== hero.cls);
  BOTN.forEach((name, i) => { const cls = classes.splice(Math.floor(Math.random() * classes.length), 1)[0], abil = [1, 5, 10].filter(t => t <= hero.L).map(t => pick(Object.keys(KINDS).filter(k => k.startsWith(cls + '.') && KINDS[k][0] === t)));
    const h = { id: 'bot' + i, name, cls, L: hero.L, abil, gear: [] }, b = Object.create(Bot.prototype); Object.assign(b, { raid: room.raid, id: h.id, skill: .92, abil: .8, ready: true, q: [], cds: [] }); room.bots.push(b); room.raid.join({ ...h, bot: true }); });
  room.raid.join({ ...hero, looted: false }); rooms.add(room); wake(); return room;
}

// The first message must be {t:'hi', token, mode}. The token never goes in the URL, so it can't end up in logs.
export function serve(ws, auth = token => db.q('select quest.raid_auth($1)', [token])) {
  let pid = null, room = null, busy = false; const bye = why => { put(ws, JSON.stringify(why)); try { ws.close(); } catch (e) {} };
  const late = setTimeout(() => { if (!pid) bye({ t: 'err', m: 'Please sign in again' }); }, 10000);
  ws.addEventListener('message', async e => {
    let m; try { if (String(e.data).length > 4000) return; m = JSON.parse(e.data); } catch (x) { return; }
    if (!pid) {
      if (busy || m.t !== 'hi') return; busy = true; let a; try { a = await auth(m.token); } catch (x) { console.error('auth', x.message); return bye({ t: 'err', m: 'The raid server had a problem. Try again in a moment.' }); }
      if (!a?.hero) return bye({ t: 'err', m: 'Please sign in again' }); if (!a.hero.cls) return bye({ t: 'err', m: 'Pick a class on the Hero page first' });
      if (m.mode === 'practice' && !a.hero.admin) return bye({ t: 'err', m: 'Practice isn’t open to players. See you when the gate opens!' });   // only the Guildmaster may look ahead
      if (ws.readyState !== 1) return; pid = a.hero.id; put(ws, JSON.stringify({ t: 'hi', id: pid }));
      if (m.mode === 'practice') { room = practice(ws, a.hero); return; }
      if (!a.window.open && !a.running) { pid = null; return bye({ t: 'closed', window: a.next || a.window, now: Date.parse(a.now) }); }
      win = win || a.window; const first = !local.has(pid); if (first) local.set(pid, new Set()); local.get(pid).add(ws); wake();
      if (raid) raid.join(a.hero); else if (first) { if (owner && owner !== ME) out.push({ dst: 'lead', body: { iso: ME, pid, join: 1 } }); nextSync = 0; }
      return;
    }
    if (room) return room.raid.input(pid, m);
    if (raid) return raid.input(pid, m);
    out.push({ dst: 'lead', body: { iso: ME, pid, ms: [m] } }); step();
  });
  const gone = () => { clearTimeout(late); if (room) { rooms.delete(room); return; } if (!pid) return; const set = local.get(pid); if (!set) return; set.delete(ws); if (set.size) return; local.delete(pid); if (raid) { if (!remote.has(pid)) raid.leave(pid); } else out.push({ dst: 'lead', body: { iso: ME, pid, gone: 1 } }); };
  ws.addEventListener('close', gone); ws.addEventListener('error', gone);
}

const SITES = ['https://mediaminded.quest', 'https://www.mediaminded.quest'];
export default {
  fetch(req) {
    if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return Response.json({ ok: true, service: 'mediaminded-raid', copy: ME.slice(0, 8) });
    const o = req.headers.get('origin'); if (o && !SITES.includes(o)) return new Response('forbidden', { status: 403 });
    const { socket, response } = upgradeWebSocket(req); serve(socket); return response;
  },
};
