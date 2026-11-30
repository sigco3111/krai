// Проверочный запуск страницы в headless Chrome без ожидания window.__ready (в отличие от shot.mjs):
// node tools/probe.mjs <url-path> <script.mjs> [w] [h]. script.mjs экспортирует async default (pg, log) и сам решает,
// когда снимать и что мерить. Порт 8178, чтобы не мешать shot.mjs.
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = process.cwd();
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end('no'); } }).listen(8178);
const [, , path, script, w = '1100', h = '700'] = process.argv;
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await br.newPage({ viewport: { width: +w, height: +h } });
const logs = []; pg.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(m.type() + ': ' + m.text().slice(0, 300)); }); pg.on('pageerror', (e) => logs.push('pageerror: ' + String(e).slice(0, 400)));
await pg.goto('http://localhost:8178/' + path);
try { const mod = await import(pathToFileURL(resolve(script)).href); await mod.default(pg, console.log); } catch (e) { console.log('script error', e); }
if (logs.length) console.log(logs.filter((l) => !/GPU stall|404/.test(l)).slice(0, 12).join('\n'));
await br.close(); srv.close();
