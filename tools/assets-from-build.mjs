// Достаёт вшитые модели и текстуры из собранного index.html обратно в assets/ (папка в .gitignore): так сборка идёт и там,
// где исходной папки assets/ нет. Запуск: node tools/assets-from-build.mjs index.html assets
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const [,, html, out] = process.argv;
const s = readFileSync(html, 'utf8');
const re = /"((?:Z2xURg|\/9j\/)[A-Za-z0-9+\/=]{2000,})"/g;
const found = []; let m;
while ((m = re.exec(s))) found.push(m[1]);
console.log('строк base64:', found.length, found.map((b) => b.slice(0, 6) + ' ' + b.length));
const names = ['anim/villager.game.glb', 'anim/chudik.game.glb', 'chudik2/chudik.jpg', 'peasant/blue.jpg', 'peasant/brown.jpg', 'peasant/green.jpg', 'peasant/yellow.jpg'];
if (found.length !== names.length) throw new Error('ждал ' + names.length);
names.forEach((n, i) => { const p = out + '/' + n; mkdirSync(p.slice(0, p.lastIndexOf('/')), { recursive: true }); writeFileSync(p, Buffer.from(found[i], 'base64')); });
