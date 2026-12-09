// MediaMinded Quest API (Neon Function). All game logic lives in Postgres: quest.api() in db/logic.sql.
const DB = process.env.DATABASE_URL;
const SQL_URL = 'https://' + new URL(DB).hostname.replace(/^[^.]+\./, 'api.') + '/sql';

const cors = r => ({
  'Access-Control-Allow-Origin': r.headers.get('origin') || '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Max-Age': '600',
  'Vary': 'Origin',
});

async function call(token, method, path, body) {
  const res = await fetch(SQL_URL, {
    method: 'POST',
    headers: { 'Neon-Connection-String': DB, 'Neon-Raw-Text-Output': 'true', 'Neon-Array-Mode': 'true', 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: 'select quest.api($1, $2, $3, $4::jsonb)', params: [token, method, path, JSON.stringify(body || {})] }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const m = /^\[(\d{3})\] ([\s\S]*)$/.exec(j.message || '');
    if (m) return { status: +m[1], data: { error: m[2] } };
    console.error('db error', j.message || res.status);
    return { status: 500, data: { error: 'Something went wrong on the server' } };
  }
  const data = JSON.parse(j.rows[0][0]);
  if (data && data._status) return { status: data._status, data: { error: data.error } };
  return { status: 200, data };
}

export default {
  async fetch(req) {
    const h = cors(req);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    try {
      const url = new URL(req.url);
      const auth = req.headers.get('authorization') || '';
      const token = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : null;
      const body = req.method === 'GET' ? {} : await req.json().catch(() => ({}));
      const { status, data } = await call(token, req.method, url.pathname, body);
      return Response.json(data, { status, headers: h });
    } catch (e) {
      console.error(e);
      return Response.json({ error: 'Something went wrong on the server' }, { status: 500, headers: h });
    }
  },
};
