// Модели из файлов (assets/ рядом с index.html, их раздаёт Vercel) или вшитые в сборку игры (embed.js): жители и чудики
// на скелетах Mixamo, текстуры к ним; замок и ели набора Castle - только при включённых святынях.
// Грузятся, пока на экране заставка (main.js ждёт их до кнопки "Играть"); каждый файл - один раз.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

const BASE = new URL('assets/', document.baseURI).href;
const loader = new GLTFLoader(), draco = new DRACOLoader();
draco.setDecoderPath(BASE + 'draco/'); loader.setDRACOLoader(draco);   // замок и избы сжаты Draco
const cache = new Map();
// Счёт загрузок для экрана загрузки (main.js): сколько файлов запрошено и сколько уже пришло (или не пришло с ошибкой).
// Все модели и текстуры запрашиваются, пока строится сцена, поэтому к концу её сборки список полон.
export const loads = { total: 0, done: 0, list: [] };
const track = (p) => { loads.total++; loads.list.push(p); p.then(() => { loads.done++; }); return p; };
// свои материалы модели (текстуры из набора) остаются; плоские детали видны с обеих сторон, всё отбрасывает тень
export function dressModel(root, s = 1) {
  root.scale.setScalar(s);
  root.traverse((o) => { if (!o.isMesh) return; o.castShadow = o.receiveShadow = true; for (const m of [].concat(o.material)) { m.side = THREE.DoubleSide; m.envMapIntensity = 0.4; } });
  return root;
}
// Файлы, вшитые в сборку (embed.js, только игра - не lab-*): путь как у файла в assets/ -> его байты строкой base64.
// Такие файлы не запрашиваются по сети: модели и клипы Mixamo по условию GamesUp42 лежат только внутри файла игры.
// Строка разбирается в байты при первом спросе, в отдельной задаче после кадра заставки, а не при запуске кода.
const EMB = new Map();
export function embed(path, b64) { EMB.set(path, b64); }
const bytesOf = (b64) => { if (Uint8Array.fromBase64) return Uint8Array.fromBase64(b64); const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
const later = () => new Promise((r) => setTimeout(r, 0));
export function loadGLB(path) {
  if (!cache.has(path)) cache.set(path, track(EMB.has(path)
    ? later().then(() => new Promise((ok) => { const u = bytesOf(EMB.get(path)); loader.parse(u.buffer, BASE, ok, (e) => { console.warn('asset', path, e); ok(null); }); }))
    : new Promise((ok) => loader.load(BASE + path, ok, undefined, (e) => { console.warn('asset', path, e); ok(null); }))));
  return cache.get(path);
}
const texCache = new Map();
export function loadTex(path) {
  if (!texCache.has(path)) texCache.set(path, track(new Promise((ok) => {
    const done = (t) => { t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; ok(t); };
    if (!EMB.has(path)) { new THREE.TextureLoader().load(BASE + path, done, undefined, () => ok(null)); return; }
    // вшитая картинка: байты -> Blob -> адрес blob: (это память страницы, не сеть)
    later().then(() => { const url = URL.createObjectURL(new Blob([bytesOf(EMB.get(path))], { type: /\.png$/i.test(path) ? 'image/png' : 'image/jpeg' }));
      new THREE.TextureLoader().load(url, (t) => { URL.revokeObjectURL(url); done(t); }, undefined, () => { URL.revokeObjectURL(url); console.warn('asset', path); ok(null); }); });
  })));
  return texCache.get(path);
}
