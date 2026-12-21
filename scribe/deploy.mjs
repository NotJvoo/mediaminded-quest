// Builds the quest writer:  node scribe/deploy.mjs <out dir> <folder with esbuild and pg> <folder with @anthropic-ai/sdk> [dev]
// Same as raid/deploy.mjs: the bundle goes into quest.raid_code (which holds any server's code by SHA-256; DATABASE_URL must be set)
// and <out dir>/fn.b64 is raid/loader.mjs naming it, to deploy as function "scribe" (nodejs24).
import { createRequire } from 'module'; import path from 'path'; import fs from 'fs'; import zlib from 'zlib'; import { createHash } from 'crypto'; import { fileURLToPath } from 'url';
const [, , out, deps, sdk, dev] = process.argv, here = path.dirname(fileURLToPath(import.meta.url)), req = createRequire(path.resolve(deps, 'package.json')), esb = req('esbuild');
const opt = { bundle: true, format: 'esm', platform: 'node', target: 'node24', write: false, nodePaths: [path.resolve(sdk, 'node_modules'), path.resolve(deps, 'node_modules')] };
const src = (await esb.build({ ...opt, entryPoints: [path.join(here, 'index.mjs')], minify: !dev })).outputFiles[0].text; fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'index.mjs'), src); console.log('server', src.length, 'bytes');
if (!dev) {
  const sha = createHash('sha256').update(src).digest('hex'), db = new (req('pg').Client)({ connectionString: process.env.DATABASE_URL }); await db.connect();
  await db.query('insert into quest.raid_code(sha, src) values ($1, $2) on conflict do nothing', [sha, src]); await db.end();
  const code = Buffer.from((await esb.transform(fs.readFileSync(path.join(here, '..', 'raid', 'loader.mjs'), 'utf8').replace('__SHA__', sha), { minify: true, format: 'esm', target: 'node24' })).code), z = zlib.deflateRawSync(code, { level: 9 }), name = Buffer.from('index.mjs');
  const h = Buffer.alloc(26); h.writeUInt16LE(20, 0); h.writeUInt16LE(8, 4); h.writeUInt16LE(0x5c21, 8); h.writeUInt32LE(zlib.crc32(code), 10); h.writeUInt32LE(z.length, 14); h.writeUInt32LE(code.length, 18); h.writeUInt16LE(name.length, 22);
  const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), h, name, z]), cen = Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), h, Buffer.alloc(14), name]), end = Buffer.alloc(22); cen.writeUInt32LE((0o100644 << 16) >>> 0, 38);
  end.write('PK\x05\x06', 'latin1'); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(cen.length, 12); end.writeUInt32LE(local.length, 16);
  fs.writeFileSync(path.join(out, 'fn.zip'), Buffer.concat([local, cen, end])); fs.writeFileSync(path.join(out, 'fn.b64'), Buffer.concat([local, cen, end]).toString('base64')); console.log('sha', sha);
}
