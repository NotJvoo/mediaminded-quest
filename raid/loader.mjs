// What is deployed as function "raid": fetches the server's code from the database and runs it only if its SHA-256 matches.
import { createHash } from 'node:crypto';
const SHA = '__SHA__', DB = process.env.DATABASE_URL;
let mod;
async function load() {
  const r = await fetch('https://' + new URL(DB).hostname.replace(/^[^.]+\./, 'api.') + '/sql', { method: 'POST', headers: { 'Neon-Connection-String': DB }, body: JSON.stringify({ query: 'select src from quest.raid_code where sha = $1', params: [SHA] }) });
  const src = (await r.json()).rows[0].src;
  if (createHash('sha256').update(src).digest('hex') !== SHA) throw new Error('raid code does not match');
  return (await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'))).default;
}
export default { async fetch(req) {
  try { return (await (mod ??= load())).fetch(req); } catch (e) { mod = null; console.error('load', e.message); return new Response('unavailable', { status: 503 }); }
} };
