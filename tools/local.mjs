// Run Nightwire Daily locally without Reddit: node tools/local.mjs [port]
// Open http://localhost:8790/splash.html?u=alice (the ?u= user is remembered in a cookie). ?share=g:DAY:user opens a ghost.
// POST /__day?shift=N moves the clock N days (to test streaks, recaps and the vote rolling over).
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'dist/local');
fs.mkdirSync(OUT, { recursive: true });
const alias = (m, external = false) => ({ name: 'mock', setup(b) { b.onResolve({ filter: /^@devvit\/web\/(server|client)$/ }, () => ({ path: path.join(ROOT, 'tools', m), external })); } });
await esbuild.build({ entryPoints: [path.join(ROOT, 'src/client/splash.js'), path.join(ROOT, 'src/nw/game.js')], bundle: true, format: 'esm', outdir: OUT, entryNames: '[name]', plugins: [alias('mock-client.mjs')], logLevel: 'warning' });
await esbuild.build({ entryPoints: [path.join(ROOT, 'src/server/server.ts')], bundle: true, format: 'esm', platform: 'node', outfile: path.join(OUT, 'server.mjs'), plugins: [alias('mock-server.mjs', true)], logLevel: 'warning' });
const srv = await import(path.join(OUT, 'server.mjs'));
const mock = await import(path.join(ROOT, 'tools/mock-server.mjs'));
let shift = 0;
const realNow = Date.now;
Date.now = () => realNow() + shift * 86400000;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.map': 'application/json' };
const port = Number(process.argv[2] || 8790);
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const cookie = Object.fromEntries((req.headers.cookie || '').split(/;\s*/).filter(Boolean).map((c) => c.split('=')));
  let user = url.searchParams.get('u') ?? cookie.u;
  if (url.searchParams.has('u')) res.setHeader('set-cookie', `u=${user}; path=/`);
  if (url.pathname === '/__rt') { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }); res.write(':ok\n\n'); mock.clients.add(res); req.on('close', () => mock.clients.delete(res)); return; }
  if (url.pathname === '/__day') { shift = Number(url.searchParams.get('shift') || 0); res.end(`shift ${shift}`); return; }
  if (url.pathname === '/__log') { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(mock.log)); return; }
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/internal/')) {
    const day = Math.floor(Date.now() / 86400000);
    const store = { username: user || undefined, userId: user ? `t2_${user}` : undefined, subredditName: 'NightwireDaily', postId: `t3_day${day}`, postData: { day: Number(url.searchParams.get('postDay') || cookie.postDay || day) }, snoovatar: undefined };
    return mock.als.run(store, () => srv.onReq(req, res));
  }
  let f = url.pathname === '/' ? '/splash.html' : url.pathname;
  const p = fs.existsSync(path.join(OUT, f)) ? path.join(OUT, f) : path.join(ROOT, 'public', f);
  if (!p.startsWith(ROOT) || !fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
}).listen(port, () => console.log(`Nightwire Daily (local) on http://localhost:${port}/splash.html?u=alice`));
