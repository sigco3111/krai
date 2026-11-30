// Сборка игры в один файл: ../index.html. Его и раздаёт Vercel.
// Запуск: cd game && npm install && npm run build
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const res = await build({ entryPoints: [join(here, 'src/main.js')], bundle: true, format: 'iife', minify: true, target: 'es2020', write: false, logLevel: 'warning',
  define: { 'import.meta.url': 'document.baseURI' },
  loader: { '.glb': 'base64', '.jpg': 'base64' } });   // модели и текстуры из embed.js - строками base64 внутрь файла (условие Mixamo для GamesUp42)   // в одном файле import.meta пуст: DRACOLoader строит от него адреса по умолчанию (мы задаём свой путь)
const js = res.outputFiles[0].text.replaceAll('</script', '<\\/script');
const html = readFileSync(join(here, 'src/index.html'), 'utf8');
// в шаблоне стоит загрузчик отдельного app.js - заменяем его на сам код
const i = html.indexOf('<script>requestAnimationFrame'), j = html.indexOf('</script>', i) + 9;
if (i < 0) throw new Error('в src/index.html не найден загрузчик');
const out = html.slice(0, i) + '<script>window.__boot=function(){' + js + '};requestAnimationFrame(function(){setTimeout(window.__boot,40);});</script>' + html.slice(j);
writeFileSync(join(here, '../index.html'), out);
console.log('index.html', (out.length / 1024).toFixed(0), 'КБ');
