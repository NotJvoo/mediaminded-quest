// node render.mjs "who=wyrm&an=idle" (or no names, for all of them): bundles the scene, opens it in headless Edge and saves what it draws
import http from 'http'; import fs from 'fs'; import { spawn, spawnSync } from 'child_process'; 
import esb from 'esbuild'; const dir = import.meta.dirname; fs.mkdirSync(dir + '/out', { recursive: true });
await esb.build({ entryPoints: [dir + '/scene.js'], bundle: true, format: 'esm', outfile: dir + '/bundle.js', nodePaths: [dir + '/node_modules'], logLevel: 'error', loader: { '.png': 'dataurl' }, target: 'esnext' });
const limit = +(process.env.LIMIT || 560), port = 5190 + (process.pid % 400); let finish; const fin = new Promise(r => finish = r);
const s = http.createServer((q, r) => { const b = []; q.on('data', d => b.push(d)); q.on('end', () => { const body = Buffer.concat(b), u = new URL(q.url, 'http://x').pathname;
  if (u === '/log') { console.log(String(body).slice(0, 900)); if (/ERR|REJ|NO WEBGPU/.test(body)) setTimeout(finish, 300); return r.end(); } if (u === '/done') { r.end(); return finish(); }
  if (u.startsWith('/save/')) { fs.writeFileSync(dir + '/out/' + u.slice(6).replace(/[^\w.-]/g, ''), body); return r.end(); }
  if (u === '/') { r.setHeader('content-type', 'text/html'); return r.end('<!doctype html><body style="margin:0;background:#222"><script type="module" src="/bundle.js"></script>'); }
  try { const f = fs.readFileSync(dir + u.replace(/\.\./g, '')); r.setHeader('content-type', u.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'); r.end(f); } catch (e) { r.statusCode = 404; r.end(); } }); }).listen(port, '127.0.0.1');
const e = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', '--enable-unsafe-webgpu', '--enable-features=WebGPU', '--force-high-performance-gpu', '--no-first-run', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', `--user-data-dir=${dir}/prof${port}`, '--window-size=1500,1400', `http://127.0.0.1:${port}/?${process.argv[2]}`], { stdio: 'ignore' });
await Promise.race([fin, new Promise(r => setTimeout(() => { console.log('timeout'); r(); }, limit * 1000))]); spawnSync('taskkill',['/PID',String(e.pid),'/T','/F'],{stdio:'ignore'}); s.close(); setTimeout(() => { try { fs.rmSync(`${dir}/prof${port}`, { recursive: true, force: true }); } catch (x) {} process.exit(); }, 800);
