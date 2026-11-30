// 27.11 perf2: прогон встроенного ЗАМЕРа (main.js runBench) в песочнице - проверить строки и пометки о пересборке шейдеров.
// Миллисекунды здесь (swiftshader) не показательны, смотрим порядок строк, вызовы и треугольники, пометки [+N шейдеров].
// Запуск из island-check после сборки: node tools/perf2-bench.mjs [хвост адреса, например showcase или perf=0]
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8255), Q = process.argv[2] || '';
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': extname(p) === '.html' ? 'text/html' : 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end(); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await br.newPage({ viewport: { width: 960, height: 600 } }); const errs = [];
pg.on('pageerror', (e) => errs.push(String(e).slice(0, 300)));
await pg.goto(`http://localhost:${PORT}/index.html?new&${Q}`, { timeout: 300000 });
await pg.waitForFunction('(() => { const b = document.getElementById("btn-play"); return b && !b.hidden; })()', null, { timeout: 400000 });
await pg.click('#btn-play', { noWaitAfter: true }); await pg.waitForFunction('window.__ready === true', null, { timeout: 120000 });
await pg.keyboard.press('p'); await pg.waitForTimeout(1500);
await pg.evaluate(() => document.getElementById('perf').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
await pg.waitForFunction('!!window.__bench', null, { timeout: 900000, polling: 2000 });
console.log(await pg.evaluate('window.__bench'));
if (errs.length) console.log('ОШИБКИ:\n' + errs.join('\n'));
await br.close(); srv.close();
