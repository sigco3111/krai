// Деревня: избы (кодом, coded.js), тотем-истукан, костровище, утварь.
import { lit } from './quality.js';
import * as THREE from 'three';
import { height } from './terrain.js';
import { rockGeo, matRock } from './rocks.js';
import { izba } from './coded.js';
import { paint, xf, merge, sph, cyl, mulberry32, noise3, tube, V } from './util.js';

const rnd = mulberry32(1212);
const RR = (a, b) => a + (b - a) * rnd();
export const matVC = lit({ vertexColors: true, roughness: 0.85, envMapIntensity: 0.35 });
const mesh = (geo, mat = matVC) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; return m; };
const wood = (c, x, y, z) => { c.multiplyScalar(0.8 + noise3(x * 40, y * 8, z * 40) * 0.4); };
// палка между двумя точками
function stick(a, b, r0, r1 = r0, seg = 6) {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length(), g = cyl(r1, r0, len, seg);
  g.translate(0, len / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize())); g.translate(a.x, a.y, a.z);
  return g;
}

const pebble = rockGeo(91, 3, { moss: 0.3 });

// Изба кодом (coded.js izba) на месте прежней модели из набора: та же группа, дверь на +Z, размер под радиус R,
// так что стройка, дым, жители у входа и украшения культа встают как раньше. Файл модели больше не грузится.
// Стройка идёт стадиями, а не растяжением: в body заранее лежат пять изб с разным progress (венцы, сруб с дверью,
// стропила, крыша, труба), видна одна. Какую показать, решает setStage(k) - её зовёт life.js hutGrow.
// Одинаковые стадии одного рисунка (variant) делят геометрию: изб на острове десяток, а построек всего 15.
const STAGES = [0.2, 0.4, 0.7, 0.9, 1];
const IZBA_W = 1.7;   // ширина кодовой избы с торцами брёвен (w 1.5 + выпуски 2 x 0.1)
const izbaCache = new Map();
function izbaStage(variant, progress) {
  const key = (variant % 3) + '|' + progress;
  if (!izbaCache.has(key)) izbaCache.set(key, izba({ w: 1.5, d: 1.3, progress, seed: 3 + (variant % 3) * 7 }));
  return izbaCache.get(key).clone();   // clone делит геометрию и материалы, копирует только узлы
}
export function makeHut(R = 0.84, Hh = 1.42, variant = 0, chief = false) {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body); g.userData.body = body;
  // прежняя модель была шириной 2R x 0.98 (у вождя ещё x1.12): подгоняем кодовую избу под тот же след на земле
  const k = (2 * R * 0.98) / IZBA_W * (chief ? 1.12 : 1);
  body.scale.setScalar(k);
  const stages = STAGES.map((p) => { const m = izbaStage(variant, p); m.visible = false; body.add(m); return m; });
  stages[stages.length - 1].visible = true;   // без стройки (избы у пещеры, дом вождя культа) изба сразу готовая
  // точка дыма: верх трубы в координатах группы g (до её поворота и масштаба на острове)
  const sm = stages[stages.length - 1].userData.smoke; g.userData.smoke = { x: sm.x * k, y: sm.y * k, z: sm.z * k };
  // свет в окнах (тест руками 3, п.24): стёкла видны только у готовой избы, где живут (setLit), и только вечером/ночью (matWin)
  const win = new THREE.Mesh(WIN_GEO, matWin); win.visible = false; body.add(win); let litOn = false, done = true;
  const showWin = () => { win.visible = litOn && done; };
  g.userData.setLit = (on) => { if (on !== litOn) { litOn = on; showWin(); } };
  // k 0..1 - ход стройки: 0 - пусто, дальше стадии по порядку, 1 - готовая изба с трубой
  g.userData.setStage = (kk) => { const n = kk <= 0 ? -1 : Math.min(stages.length - 1, Math.floor(kk * stages.length)); stages.forEach((m, i) => { m.visible = i === n; }); done = n === stages.length - 1; showWin(); };
  return g;
}
// Тест руками 3, п.24 (исполнитель В): ночью светятся окна домов, где живут люди. Стёкла - тонкие тёплые пластины в четырёх
// проёмах избы (размеры - как в coded.js izba: окно 0.26 x три венца, перед и бока). Днём материал выключен - проёмы сквозные,
// как раньше. Яркость общая для всех домов: setWindowGlow(k) из main.js по вечернему и ночному свету
const WIN_GEO = (() => {
  const rl = 0.056, hr = rl * 1.82, base = 0.07, ww = 0.26, wx = 0.33, wz = -0.05, wh = hr * 3 - 0.012, w = 1.5, d = 1.3;
  const yF = base + rl + 5 * hr, yS = base + rl + 4 * hr + hr / 2, parts = [];
  for (const s of [-1, 1]) { parts.push(new THREE.BoxGeometry(ww, wh, 0.03).translate(wx, yF, s * d / 2)); parts.push(new THREE.BoxGeometry(0.03, wh, ww).translate(s * w / 2, yS, wz)); }
  return merge(parts);
})();
const WIN_COL = new THREE.Color().setRGB(2.6, 1.35, 0.42);
export const matWin = new THREE.MeshBasicMaterial({ color: WIN_COL.clone(), visible: false });
export function setWindowGlow(k) { matWin.visible = k > 0.04; if (matWin.visible) matWin.color.copy(WIN_COL).multiplyScalar(0.25 + 0.75 * Math.min(1, k)); }

// Славянский истукан (по просьбе Лёши вместо индейского тотема): дубовый столб с резными поясами, суровый лик
// с надбровьем, носом, усами и бородой, руки сложены на животе, округлая шапка с околышем. Глаза светятся, как прежде.
export function makeTotem(matGlow) {
  const g = new THREE.Group(), parts = [], OAK = 0x7a5232, DARK = 0x4a301c;
  const grain = (c, x, y, z) => { c.multiplyScalar(0.78 + noise3(x * 30, y * 4, z * 30) * 0.44); };
  parts.push(paint(xf(cyl(0.16, 0.19, 0.12, 12), { p: [0, 0.06, 0] }), DARK, wood));                     // комель
  parts.push(paint(xf(cyl(0.135, 0.15, 1.62, 14), { p: [0, 0.93, 0] }), OAK, grain));                       // столб
  for (const y of [0.42, 0.9, 1.28]) parts.push(paint(xf(new THREE.TorusGeometry(0.142, 0.016, 6, 18), { p: [0, y, 0], r: [Math.PI / 2, 0, 0] }), DARK));   // резные пояса
  // зигзаг по нижнему поясу
  for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; parts.push(paint(xf(new THREE.BoxGeometry(0.03, 0.05, 0.01), { p: [Math.sin(a) * 0.15, 0.6, Math.cos(a) * 0.15], r: [0, a, k % 2 ? 0.7 : -0.7] }), DARK)); }
  // руки: плечи к поясу, кисти сложены на животе
  for (const s of [-1, 1]) {
    parts.push(paint(tube([V(s * 0.13, 1.24, 0.03), V(s * 0.15, 1.08, 0.08), V(s * 0.06, 0.98, 0.14)], 0.028, 6, 6), OAK, grain));
    parts.push(paint(xf(sph(1, 8, 6), { p: [s * 0.035, 0.97, 0.145], s: [0.04, 0.03, 0.025] }), OAK, grain));
  }
  // лик: надбровье, нос, щёки, усы, борода
  parts.push(paint(xf(new THREE.BoxGeometry(0.2, 0.035, 0.05), { p: [0, 1.6, 0.125] }), DARK));
  parts.push(paint(xf(new THREE.ConeGeometry(0.03, 0.12, 4), { p: [0, 1.52, 0.15], r: [0.3, Math.PI / 4, 0] }), OAK, grain));
  for (const s of [-1, 1]) {
    parts.push(paint(xf(sph(1, 8, 6), { p: [s * 0.065, 1.5, 0.12], s: [0.04, 0.035, 0.025] }), OAK, grain));
    parts.push(paint(tube([V(0, 1.455, 0.155), V(s * 0.06, 1.44, 0.15), V(s * 0.09, 1.39, 0.13)], (t) => 0.016 * (1 - t * 0.6), 5, 6), DARK));   // усы
  }
  parts.push(paint(xf(sph(1, 10, 8), { p: [0, 1.36, 0.105], s: [0.085, 0.09, 0.05] }), DARK, grain));     // борода
  // шапка: околыш и округлый верх с навершием
  parts.push(paint(xf(cyl(0.165, 0.165, 0.06, 16), { p: [0, 1.76, 0] }), DARK, wood));
  parts.push(paint(xf(sph(1, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), { p: [0, 1.78, 0], s: [0.15, 0.17, 0.15] }), 0x8a2e22, (c, x, y, z) => { c.multiplyScalar(0.85 + noise3(x * 20, y * 20, z * 20) * 0.3); }));
  parts.push(paint(xf(sph(0.03, 8, 6), { p: [0, 1.96, 0] }), 0xd9a441));
  g.add(mesh(merge(parts)));
  const eyes = new THREE.Group();
  for (const s of [-1, 1]) { const e = new THREE.Mesh(sph(0.022, 8, 6), matGlow); e.position.set(s * 0.055, 1.565, 0.13); eyes.add(e); }
  g.add(eyes);
  return { group: g, eyes };
}

// костровище: кольцо камней, поленья шалашом, угли
export function makeBonfire(matEmber) {
  const g = new THREE.Group(), parts = [];
  for (let k = 0; k < 7; k++) { const a = k / 7 * 6.28; parts.push(paint(stick(V(Math.cos(a) * 0.34, 0.02, Math.sin(a) * 0.34), V(-Math.cos(a) * 0.05, 0.5, -Math.sin(a) * 0.05), 0.05, 0.04, 7), 0x3a2618, wood)); }
  parts.push(paint(xf(cyl(0.44, 0.46, 0.03, 16), { p: [0, 0.015, 0] }), 0x1c1512));
  g.add(mesh(merge(parts)));
  const ring = new THREE.InstancedMesh(pebble, matRock, 14), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let k = 0; k < 14; k++) { const a = k / 14 * 6.28, s = RR(0.1, 0.15); e.set(rnd(), rnd() * 6, rnd()); q.setFromEuler(e); m4.compose(V(Math.cos(a) * 0.56, s * 0.4, Math.sin(a) * 0.56), q, V(s, s * 0.8, s)); ring.setMatrixAt(k, m4); }
  ring.castShadow = ring.receiveShadow = true; g.add(ring);
  const coals = new THREE.Mesh(sph(0.2, 10, 6), matEmber); coals.scale.y = 0.3; coals.position.y = 0.06; g.add(coals);
  return g;
}

// утварь: горшки, корзины, поленницы, вешала с рыбой, растянутые шкуры, сиденья из брёвен
export function makeProps() {
  const pot = (s, col) => { const pr = [[0.02, 0], [0.09, 0.02], [0.12, 0.1], [0.1, 0.19], [0.075, 0.22], [0.085, 0.25]].map((p) => new THREE.Vector2(p[0] * s, p[1] * s)); return paint(new THREE.LatheGeometry(pr, 12), col, (c, x, y) => { if (Math.abs(y - 0.12 * s) < 0.012 * s) c.set(0x2a1c12); c.multiplyScalar(0.85 + noise3(x * 40, y * 40, 1) * 0.3); }); };
  const basket = (s) => paint(xf(cyl(0.1 * s, 0.075 * s, 0.13 * s, 12, 1), { p: [0, 0.065 * s, 0] }), 0xb89a5e, (c, x, y, z) => { if (Math.sin(y * 300 / s) > 0) c.multiplyScalar(0.72); });
  return {
    pots(n = 3) { const parts = []; for (let i = 0; i < n; i++) parts.push(xf(pot(RR(0.8, 1.3), [0x9a5a36, 0x7a4a30, 0xb0764a][i % 3]), { p: [RR(-0.22, 0.22), 0, RR(-0.18, 0.18)] })); parts.push(xf(basket(RR(0.9, 1.2)), { p: [0.3, 0, 0.1] })); return mesh(merge(parts)); },
    woodpile() { const parts = []; let n = 0; for (let row = 0; row < 3; row++) for (let i = 0; i < 4 - row; i++) parts.push(paint(xf(cyl(0.05, 0.055, 0.62, 7), { p: [(i - (3 - row) / 2) * 0.115, 0.055 + row * 0.095, RR(-0.03, 0.03)], r: [Math.PI / 2, 0, 0] }), [0x6a4a2e, 0x5a3f28, 0x7a5636][n++ % 3], wood)); return mesh(merge(parts)); },
    rack() { // вешала: рыба и шкуры сохнут
      const parts = [paint(stick(V(-0.55, 0, 0.1), V(-0.5, 0.72, 0), 0.02), 0x5a3f28, wood), paint(stick(V(-0.55, 0, -0.1), V(-0.5, 0.72, 0), 0.02), 0x5a3f28, wood), paint(stick(V(0.55, 0, 0.1), V(0.5, 0.72, 0), 0.02), 0x5a3f28, wood), paint(stick(V(0.55, 0, -0.1), V(0.5, 0.72, 0), 0.02), 0x5a3f28, wood), paint(stick(V(-0.6, 0.7, 0), V(0.6, 0.7, 0), 0.016), 0x4f3824, wood)];
      for (let i = 0; i < 6; i++) parts.push(paint(xf(sph(1, 8, 6), { p: [-0.42 + i * 0.17, 0.57, 0], s: [0.028, 0.1, 0.045] }), i % 2 ? 0x8f9aa0 : 0x6f7c84));
      return mesh(merge(parts));
    },
    frame() { // шкура растянута на раме
      const parts = [paint(stick(V(-0.42, 0, 0), V(-0.36, 0.9, -0.2), 0.02), 0x5a3f28, wood), paint(stick(V(0.42, 0, 0), V(0.36, 0.9, -0.2), 0.02), 0x5a3f28, wood), paint(stick(V(-0.42, 0.86, -0.19), V(0.42, 0.86, -0.19), 0.016), 0x5a3f28, wood)];
      const hide = new THREE.PlaneGeometry(0.6, 0.66, 4, 4); xf(hide, { p: [0, 0.48, -0.105], r: [-0.22, 0, 0] }); parts.push(paint(hide, 0xb08a5c, (c, x, y, z) => { c.multiplyScalar(0.78 + noise3(x * 8, y * 8, 3) * 0.45); }));
      return mesh(merge(parts));
    },
    seat(len = 0.9) { return mesh(paint(xf(cyl(0.09, 0.1, len, 9), { p: [0, 0.085, 0], r: [0, 0, Math.PI / 2] }), 0x5a3f28, wood)); },
    canoe() { const hull = new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2); return mesh(merge([paint(xf(hull, { s: [0.2, 0.16, 0.75] }), 0x5a3f28, wood), paint(xf(new THREE.CircleGeometry(1, 16), { r: [-Math.PI / 2, 0, 0], s: [0.17, 0.7, 1], p: [0, -0.03, 0] }), 0x2a1c12)]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide })); },
  };
}
export const onGround = (o, x, z, ry = 0) => { o.position.set(x, height(x, z), z); o.rotation.y = ry; return o; };
