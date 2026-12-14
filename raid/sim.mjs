// Balance check: simulated parties of bots fight the raid.  node raid/sim.mjs [runs] [skill,skill,...]
import { Raid, Bot, TUNE } from './core.mjs';
import KINDS from './kinds.mjs';
const runs = +process.argv[2] || 40, skills = (process.argv[3] || '.7,.8,.9,.97').split(',').map(Number);
const classes = [...new Set(Object.keys(KINDS).map(k => k.split('.')[0]))], pick = a => a[Math.floor(Math.random() * a.length)];
const abil = (cls, L) => [1, 5, 10].filter(t => t <= L).map(t => pick(Object.keys(KINDS).filter(k => k.startsWith(cls + '.') && KINDS[k][0] === t)));
export function fight({ party, skill, wipes = 0 }) {
  let t = 0; const bots = [], raid = new Raid({ practice: false, now: () => 1e12 + t * 1000, send: (pid, m) => { const s = JSON.parse(JSON.stringify(m)); for (const b of bots) if (pid == null || b.id === pid) b.on(s); } });
  raid.window = { starts_at: new Date(1e12 - 1000).toISOString(), ends_at: new Date(1e12 + 1.8e6).toISOString() }; raid.wipes = wipes; const marks = {}; let last = null;
  party.forEach((h, i) => { const orig = raid.send; bots.push(Object.assign(Object.create(Bot.prototype), { raid, id: h.id, skill, abil: .8, ready: true, q: [], cds: [] })); raid.join({ ...h, bot: true }); });
  while (t < 1500 && !raid.result) { t += .1; raid.tick(.1); bots.forEach(b => b.tick()); if (raid.F?.mech && raid.F.mech !== last) { last = raid.F.mech; marks[last.k] = (marks[last.k] || 0) + 1; } }
  return { ...(raid.result || { won: false, secs: 1500, left: 1, stuck: true }), marks };
}
if (process.argv[1]?.endsWith('sim.mjs')) {
  const avg = (a, f) => a.reduce((s, x) => s + f(x), 0) / a.length;
  for (const [label, Ls, ids] of [['lv 2+2', [2, 2]], ['lv 2+2+10', [2, 2, 10]], ['lv 10 x3', [10, 10, 10]], ['lv 5 x5', [5, 5, 5, 5, 5]]]) for (const skill of skills) {
    const rs = Array.from({ length: runs }, () => fight({ skill, party: Ls.map((L, i) => { const cls = pick(classes); return { id: 'p' + i, name: 'P' + i, cls, L, abil: abil(cls, L), gear: [] }; }) }));
    const w = rs.filter(r => r.won);
    console.log(label.padEnd(10), 'skill', String(skill).padEnd(5), 'win', String(Math.round(w.length / runs * 100) + '%').padEnd(5), 'mins', (avg(rs, r => r.secs) / 60).toFixed(1), 'win mins', w.length ? (avg(w, r => r.secs) / 60).toFixed(1) : '-', 'boss left on loss', rs.length - w.length ? Math.round(avg(rs.filter(r => !r.won), r => r.left) * 100) + '%' : '-', 'checks ok', Math.round(avg(rs, r => r.q) * 100) + '%', rs.some(r => r.stuck) ? 'STUCK' : '', JSON.stringify(rs[0].marks));
  }
}
