// Постройки и существа, собранные кодом: частокол, ворота, изба, чудики.
// Всё из простых тел (цилиндр, коробка, шар). Текстуры построек свои, рисуются кодом (textures.js): брёвна, тёс, рама,
// дверь, кирпич, камень, железо. Прежние из набора (assets/castle/tex) больше не грузятся. Чудики красятся по вершинам.
// Вес задаём сами: с высоты диорамы изба занимает на экране пару сантиметров, и двадцать тысяч треугольников ей ни к чему.
// Раз это код, у каждой вещи есть параметры: уровень частокола, насколько открыты ворота, на какой стадии стройка избы.
import * as THREE from 'three';
import { lit } from './quality.js';
import { paint, xf, merge, sph, tube, V, mulberry32, noise3 } from './util.js';
import { ownTex } from './textures.js';

export const matCoded = lit({ vertexColors: true, roughness: 0.88, envMapIntensity: 0.3 });
const matGlow = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(1.9, 1.8, 1.3) });   // белки глаз: светятся, ночью их видно
const matAmber = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(3.0, 1.5, 0.3) });  // угольки лесных чудиков
const matInk = new THREE.MeshBasicMaterial({ color: 0x0b0a09 });
// Материалы построек: по одному на текстуру, общие для всех изб и стен. Цвет вершин умножается на текстуру,
// поэтому у каждого бревна и доски остаётся свой оттенок. Текстура дорисовывается кусками в первые кадры (textures.js).
export const mats = {};
for (const k of ['logs', 'planks', 'frame', 'door', 'brick', 'stonebase', 'metal']) {
  const m = lit({ vertexColors: true, roughness: 0.85, envMapIntensity: 0.4, side: THREE.DoubleSide }); mats[k] = m;
  m.map = ownTex(k);
}

const M = (geo, mat = matCoded, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = true; return m; };
const box = (w, h, d, sx = 1, sy = 1, sz = 1) => new THREE.BoxGeometry(w, h, d, sx, sy, sz);
const pipe = (rt, rb, h, seg = 6) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, true);   // цилиндр без крышек
const disc = (r, seg = 6) => new THREE.CircleGeometry(r, seg);
const hsh = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

// сколько треугольников в объекте со всеми детьми
export function tris(o) {
  let n = 0;
  o.traverse((m) => { if (!m.isMesh) return; const g = m.geometry; n += (g.index ? g.index.count : g.attributes.position.count) / 3 * (m.isInstancedMesh ? m.count : 1); });
  return Math.round(n);
}

// Красим по граням, а не по вершинам: у каждой доски свой ровный тон и чёткая граница с соседней.
// fn(color, cx, cy, cz) получает середину треугольника.
const _c = new THREE.Color();
function paintFaces(geo, hex, fn) {
  const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, col = new Float32Array(p.count * 3), base = new THREE.Color(hex);
  for (let i = 0; i < p.count; i += 3) {
    _c.copy(base);
    if (fn) fn(_c, (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3);
    for (let k = 0; k < 3; k++) { col[(i + k) * 3] = _c.r; col[(i + k) * 3 + 1] = _c.g; col[(i + k) * 3 + 2] = _c.b; }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(p.count * 2), 2));
  return g;
}
// доски: тон меняется от полосы к полосе вдоль оси axis
const planks = (geo, hex, axis, size, n, seed = 0, amp = 0.36) => paintFaces(geo, hex, (c, x, y, z) => {
  const v = axis === 'x' ? x : axis === 'y' ? y : z, k = Math.floor((v / size + 0.5) * n);
  c.multiplyScalar(1 - amp / 2 + amp * hsh(k * 7.3 + seed));
});

// ---------------------------------------------------------------- развёртка и сборка по материалам

const TILE = 0.55;   // сторона плитки текстуры в единицах мира
// Развёртка коробкой: каждая грань смотрит на текстуру вдоль своей главной оси, плотность везде одна.
// swap поворачивает рисунок на четверть оборота (волокна вдоль, а не поперёк).
function boxUV(geo, tile = TILE, swap = false) {
  const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i += 3) {
    const ax = Math.abs(n.getX(i) + n.getX(i + 1) + n.getX(i + 2)), ay = Math.abs(n.getY(i) + n.getY(i + 1) + n.getY(i + 2)), az = Math.abs(n.getZ(i) + n.getZ(i + 1) + n.getZ(i + 2));
    for (let k = i; k < i + 3; k++) {
      let u, v;
      if (ay >= ax && ay >= az) { u = p.getX(k); v = p.getZ(k); } else if (ax >= az) { u = p.getZ(k); v = p.getY(k); } else { u = p.getX(k); v = p.getY(k); }
      uv[k * 2] = (swap ? v : u) / tile; uv[k * 2 + 1] = (swap ? u : v) / tile;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}
// Развёртка цилиндра и конуса: родная (вокруг и вдоль), растянутая под размер. swap кладёт волокна вдоль оси.
function cylUV(geo, r, len, swap = true, tile = TILE) {
  const uv = geo.attributes.uv, su = 2 * Math.PI * r / tile, sv = len / tile;
  for (let i = 0; i < uv.count; i++) { const u = uv.getX(i) * su, v = uv.getY(i) * sv; uv.setXY(i, swap ? v : u, swap ? u : v); }
  return geo;
}
const tone = (k = 1, amp = 0.24, f = 30, seed = 0) => (c, x, y, z) => c.multiplyScalar(k * (1 - amp / 2 + noise3(x * f + seed, y * f * 0.2 + seed, z * f) * amp));
// части копятся по материалам; в конце каждая куча сливается в одну геометрию: один материал - один вызов отрисовки
const bucket = () => ({});
const put = (b, key, geo) => { (b[key] = b[key] || []).push(geo); return geo; };
const moveAll = (b, o) => { for (const k in b) for (const g of b[k]) xf(g, o); return b; };
const pour = (into, from) => { for (const k in from) (into[k] = into[k] || []).push(...from[k]); return into; };
function assemble(b, g = new THREE.Group()) { for (const k in b) if (b[k].length) g.add(M(merge(b[k]), mats[k])); return g; }

// ---------------------------------------------------------------- частокол

// один кол: ствол без крышек и затёсанное остриё. Низ темнее (сырость у земли), срез светлый.
function pike(b, x, z, h, r, shade, lean) {
  const tip = r * 2.4, o = { p: [x, 0, z], r: lean };
  const shaft = cylUV(pipe(r * 0.9, r, h - tip, 6), r, h - tip); shaft.translate(0, (h - tip) / 2, 0);
  const cone = cylUV(new THREE.ConeGeometry(r * 0.9, tip, 6, 1, true), r, tip); cone.translate(0, h - tip / 2, 0);
  put(b, 'frame', xf(paint(shaft, 0xffffff, (c, px, py, pz) => c.multiplyScalar(shade * (0.55 + 0.45 * Math.min(1, py / 0.16)) * (0.88 + noise3(px * 30 + x * 9, py * 6, pz * 30) * 0.24))), o));
  put(b, 'planks', xf(paint(cone, 0xffffff, (c, px, py) => c.multiplyScalar(shade * (1.0 + 0.25 * (py - (h - tip)) / tip))), o));
}

// Секция частокола длиной len вдоль X. Наружу смотрит +Z, с внутренней стороны две жерди-стяжки.
// level 2 - усиленный: выше, толще, с третьей стяжкой и кольями наружу.
function stockadeParts(len = 1, { h = 0.62, r = 0.062, seed = 1, level = 1 } = {}) {
  const rnd = mulberry32(seed * 7919 + 13), R = (a, b) => a + (b - a) * rnd(), b = bucket();
  if (level >= 2) { h *= 1.3; r *= 1.12; }
  const n = Math.max(2, Math.round(len / (r * 2.05))), step = len / n;
  for (let i = 0; i < n; i++) pike(b, -len / 2 + (i + 0.5) * step, R(-0.008, 0.008), h * R(0.9, 1.08), r * R(0.92, 1.06), R(0.84, 1.14), [R(-0.03, 0.03), R(0, 6.28), R(-0.03, 0.03)]);
  const rail = (y) => put(b, 'logs', xf(paint(boxUV(box(len, 0.045, 0.035)), 0xffffff, tone(1.0, 0.2, 6, seed)), { p: [0, y, -r * 0.98] }));
  rail(h * 0.3); rail(h * 0.7);
  if (level >= 2) {
    rail(h * 0.5);
    for (let i = 0; i < Math.max(2, Math.round(len / 0.3)); i++) {   // колья под углом наружу
      const sp = cylUV(new THREE.ConeGeometry(0.024, 0.36, 4), 0.024, 0.36); sp.translate(0, 0.18, 0);
      put(b, 'planks', xf(paint(sp, 0xffffff, tone(0.95)), { p: [-len / 2 + (i + 0.5) * 0.3 + R(-0.04, 0.04), 0.02, r * 0.6], r: [R(0.95, 1.15), 0, R(-0.12, 0.12)] }));
    }
  }
  return b;
}
export const stockade = (len, o) => assemble(stockadeParts(len, o));

// Тест руками 7, В3 (поправка Лёши 11:37): ворота 3-го уровня меняют частокол своей половины кольца на каменную стену.
// Секция каменной стены длиной len вдоль X, наружу +Z: цоколь уходит в землю (на склоне нет щели), четыре ряда кладки
// вперевязку (каждый камень своего размера и тона), плита-перекрытие и зубцы снаружи. Та же текстура, что у столбов ворот 3.
// pierA / pierB - столб на торце -X / +X: там, где каменная стена кончается (стык с частоколом, берег, недостроенный участок)
const STONE_T = 0.45;
function pierParts(b, x, h, rnd) {
  const R = (a, c) => a + (c - a) * rnd(), ps = 0.27, top = h + 0.24, courses = 5, ch = (top - 0.06) / courses;
  put(b, 'stonebase', xf(paint(boxUV(box(ps + 0.08, 0.26, ps + 0.08), STONE_T), 0xffffff, tone(0.82, 0.2, 9)), { p: [x, -0.07, 0] }));
  for (let k = 0; k < courses; k++) put(b, 'stonebase', xf(paint(boxUV(box(ps + 0.02 * (1 - k / courses) + R(-0.01, 0.01), ch - 0.012, ps + R(-0.01, 0.01)), STONE_T), 0xffffff, tone(R(0.9, 1.15), 0.22, 9, k * 5)), { p: [x + R(-0.005, 0.005), 0.06 + k * ch + ch / 2, 0], r: [0, R(-0.04, 0.04), 0] }));
  put(b, 'stonebase', xf(paint(boxUV(box(ps + 0.06, 0.045, ps + 0.06), STONE_T), 0xffffff, tone(1.1, 0.15, 9)), { p: [x, top + 0.02, 0] }));
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(b, 'stonebase', xf(paint(boxUV(box(0.08, 0.09, 0.08), STONE_T), 0xffffff, tone(R(0.9, 1.1), 0.2, 9)), { p: [x + dx * (ps / 2 - 0.01), top + 0.085, dz * (ps / 2 - 0.01)] }));
}
function stoneWallParts(len = 1, { h = 0.7, seed = 1, pierA = false, pierB = false } = {}) {
  const rnd = mulberry32(seed * 4513 + 29), R = (a, c) => a + (c - a) * rnd(), b = bucket(), d = 0.2, y0 = 0.06, courses = 4, ch = (h - y0) / courses;
  put(b, 'stonebase', xf(paint(boxUV(box(len + 0.02, 0.26, d + 0.06), STONE_T), 0xffffff, tone(0.82, 0.2, 9, seed)), { p: [0, -0.07, 0] }));   // цоколь
  for (let k = 0; k < courses; k++) {   // ряды вперевязку: у нечётных первый камень короче
    let x = -len / 2;
    const first = (k % 2 ? 0.13 : 0.26) + R(-0.03, 0.03);
    for (let j = 0; x < len / 2 - 0.02; j++) {
      const bw = Math.min(j ? R(0.24, 0.34) : first, len / 2 - x), cx = x + bw / 2;
      put(b, 'stonebase', xf(paint(boxUV(box(bw - 0.012, ch - 0.012, d + R(-0.012, 0.012)), STONE_T), 0xffffff, tone(R(0.88, 1.16), 0.22, 9, k * 7 + j)), { p: [cx, y0 + k * ch + ch / 2, R(-0.006, 0.006)] }));
      x += bw;
    }
  }
  put(b, 'stonebase', xf(paint(boxUV(box(len + 0.01, 0.04, d + 0.05), STONE_T), 0xffffff, tone(1.08, 0.15, 9, seed)), { p: [0, h + 0.02, 0] }));   // плита
  const n = Math.max(1, Math.round(len / 0.32));
  for (let i = 0; i < n; i++) put(b, 'stonebase', xf(paint(boxUV(box(0.13, 0.11, 0.08), STONE_T), 0xffffff, tone(R(0.9, 1.1), 0.2, 9)), { p: [-len / 2 + (i + 0.5) * len / n, h + 0.095, d / 2 - 0.02] }));   // зубцы снаружи
  if (pierA) pierParts(b, -len / 2, h, rnd);
  if (pierB) pierParts(b, len / 2, h, rnd);
  return b;
}
export const stoneWall = (len, o) => assemble(stoneWallParts(len, o));
// секция стены по месту: каменная (q.stone) или частокол; q.seedI - номер секции на участке (тон и рисунок не зависят
// от того, собрана секция одна или вместе со всей стеной)
const sectionParts = (q, i, seed, level) => (q.stone ? stoneWallParts(q.len, { seed: seed * 17 + i, pierA: q.pierA, pierB: q.pierB }) : stockadeParts(q.len, { seed: seed * 17 + i, level }));
// одна секция своей группой (волна смены частокола на камень в siege.js): группа стоит на месте секции, её можно двигать
export function wallSection(q, { level = 1, seed = 1 } = {}) {
  const g = assemble(sectionParts(q, q.seedI ?? 0, seed, level)); g.position.set(q.x, q.y, q.z); g.rotation.y = q.ry; return g;
}
// Стена по списку мест: places = [{ x, y, z, ry, len, stone?, pierA?, pierB?, seedI? }], y - высота земли в этой точке, ry - поворот секции.
// Все секции сливаются по материалам, поэтому длинная стена по неровной земле - два-три вызова отрисовки.
export function stockadeRun(places, { level = 1, seed = 1 } = {}) {
  const all = bucket();
  places.forEach((q, i) => pour(all, moveAll(sectionParts(q, q.seedI ?? i, seed, level), { p: [q.x, q.y, q.z], r: [0, q.ry, 0] })));
  return assemble(all);
}

// Ворота: два столба с навершиями, перекладина, двускатный навес и две створки из досок на своих петлях.
// userData.setOpen(k): 0 - закрыто, 1 - распахнуто внутрь двора (-Z).
// level (тест руками 5, В4): 1 - деревянные (как были), 2 - выше, с площадкой, навесом и железными полосами на створках,
// 3 - каменные столбы-башенки с зубцами и флагами, площадка с каменным парапетом. siege.js меняет модель при апгрейде
export function gate({ w = 0.86, h = 0.62, open = 0, seed = 5, level = 1 } = {}) {
  if (level >= 2) return gateHigh({ w, h, open, seed, level });
  const g = new THREE.Group(), b = bucket(), postH = h * 1.55, pr = 0.085, span = w + pr * 4 + 0.1;
  for (const s of [-1, 1]) {
    const x = s * (w / 2 + pr);
    const post = cylUV(pipe(pr * 0.92, pr, postH, 8), pr, postH); post.translate(x, postH / 2, 0);
    put(b, 'logs', paint(post, 0xffffff, (c, px, py, pz) => c.multiplyScalar(1.05 * (0.6 + 0.4 * Math.min(1, py / 0.2)) * (0.88 + noise3(px * 25, py * 5, pz * 25) * 0.24))));
    const top = cylUV(new THREE.ConeGeometry(pr * 1.2, 0.15, 8), pr, 0.15); top.translate(x, postH + 0.075, 0);
    put(b, 'logs', paint(top, 0xffffff, tone(0.9)));
  }
  put(b, 'logs', xf(paint(boxUV(box(span, 0.07, 0.1)), 0xffffff, tone(1.0)), { p: [0, postH - 0.1, 0] }));
  for (const s of [-1, 1]) put(b, 'planks', xf(planks(boxUV(box(span + 0.2, 0.028, 0.26, 7, 1, 1)), 0xffffff, 'x', span + 0.2, 7, seed, 0.2), { p: [0, postH + 0.07, s * 0.085], r: [s * 0.85, 0, 0] }));
  put(b, 'logs', xf(paint(boxUV(box(span + 0.24, 0.04, 0.04)), 0xffffff), { p: [0, postH + 0.17, 0] }));
  assemble(b, g);
  const leaves = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(s * w / 2, 0, 0);
    const lw = w / 2 - 0.012, lh = h * 1.12, cx = -s * lw / 2, lb = bucket();
    put(lb, 'door', xf(planks(boxUV(box(lw, lh, 0.03, 4, 1, 1)), 0xffffff, 'x', lw, 4, seed + s, 0.2), { p: [cx, lh / 2 + 0.03, 0] }));
    // пункт 23 теста руками 2: косая доска между двумя поперечинами читалась буквой Z - убрана, поперечин три
    for (const y of [0.2, 0.52, 0.84]) put(lb, 'logs', xf(paint(boxUV(box(lw, 0.045, 0.014)), 0xffffff), { p: [cx, lh * y + 0.03, 0.022] }));
    assemble(lb, pivot); g.add(pivot); leaves.push(pivot);
  }
  g.userData.setOpen = (k) => { leaves[0].rotation.y = k * 1.75; leaves[1].rotation.y = -k * 1.75; };
  g.userData.setOpen(open);
  return g;
}

// Ворота 2-го и 3-го уровня (тест руками 5, В4). Створки на своих петлях, setOpen - как у деревянных.
// 2: столбы выше и толще, над проёмом площадка из тёса на двух балках, снаружи парапет из кольев, сверху двускатный навес;
//    на створках железные полосы, петли и заклёпки.
// 3: каменные столбы-башенки из рядов кладки на цоколе, наверху зубцы и флаги; над проёмом каменная перемычка
//    и парапет с зубцами; створки окованы, с заклёпками.
// В1 (тест руками 7): флажки ворот развеваются, как у стоек мастерских. GATE_FLAGS_WIND = false - как было (вшиты в ткань)
const GATE_FLAGS_WIND = true;
function gateHigh({ w, h, open, seed, level }) {
  const g = new THREE.Group(), b = bucket(), rnd = mulberry32(seed * 131 + level), R = (a, c) => a + (c - a) * rnd(), stone = level >= 3;
  const STONE_T = 0.45, cloth = [], flags = [];   // flags: { geo, p, s } - вымпелы своими сетками (В1, тест руками 7: качаются на ветру)
  let yd, side;   // yd - пол площадки (верх перемычки), side - полуширина проёма с опорами
  if (!stone) {
    const pr = 0.1, postH = h * 2.0; yd = h * 1.32;
    const span = w + pr * 4 + 0.16; side = span / 2;
    for (const s of [-1, 1]) {
      const x = s * (w / 2 + pr);
      const post = cylUV(pipe(pr * 0.92, pr, postH, 8), pr, postH); post.translate(x, postH / 2, 0);
      put(b, 'logs', paint(post, 0xffffff, (c, px, py, pz) => c.multiplyScalar(1.05 * (0.6 + 0.4 * Math.min(1, py / 0.2)) * (0.88 + noise3(px * 25, py * 5, pz * 25) * 0.24))));
      // железные хомуты на столбах
      for (const y of [0.18, yd - 0.16]) put(b, 'metal', xf(paint(cylUV(pipe(pr * 1.06, pr * 1.06, 0.035, 10), pr, 0.035), 0x5a5650), { p: [x, y, 0] }));
      // укосины от столбов к балкам площадки
      for (const z of [-0.17, 0.17]) put(b, 'logs', xf(paint(boxUV(box(0.045, 0.26, 0.045)), 0xffffff, tone(0.95)), { p: [x - s * 0.08, yd - 0.2, z], r: [0, 0, s * 0.6] }));
    }
    // площадка: две балки и настил из тёса поперёк
    for (const z of [-0.17, 0.17]) put(b, 'logs', xf(paint(boxUV(box(span + 0.06, 0.075, 0.085)), 0xffffff, tone(1.0)), { p: [0, yd - 0.055, z] }));
    put(b, 'planks', xf(planks(boxUV(box(span, 0.035, 0.48, 9, 1, 1)), 0xffffff, 'x', span, 9, seed, 0.22), { p: [0, yd, 0] }));
    // снаружи - парапет из заострённых кольев, изнутри - перила
    { const pb = bucket(), n = Math.round(span / 0.078); for (let i = 0; i < n; i++) pike(pb, -span / 2 + (i + 0.5) * span / n, 0.215, R(0.22, 0.27), 0.034, R(0.85, 1.12), [R(-0.04, 0.04), R(0, 6), 0]); pour(b, moveAll(pb, { p: [0, yd + 0.015, 0] })); }
    put(b, 'logs', xf(paint(boxUV(box(span, 0.035, 0.035)), 0xffffff, tone(1.0)), { p: [0, yd + 0.17, -0.21] }));
    for (const x of [-span / 2 + 0.06, 0, span / 2 - 0.06]) put(b, 'logs', xf(paint(boxUV(box(0.03, 0.17, 0.03)), 0xffffff, tone(0.9)), { p: [x, yd + 0.09, -0.21] }));
    // навес над площадкой: стойки на столбах и двускатная крыша из тёса
    const ry = postH + 0.05;
    put(b, 'logs', xf(paint(boxUV(box(span + 0.1, 0.06, 0.08)), 0xffffff, tone(1.0)), { p: [0, postH - 0.03, 0] }));
    for (const s of [-1, 1]) put(b, 'planks', xf(planks(boxUV(box(span + 0.3, 0.028, 0.38, 8, 1, 1)), 0xffffff, 'x', span + 0.3, 8, seed + s, 0.2), { p: [0, ry + 0.1, s * 0.13], r: [s * 0.62, 0, 0] }));
    put(b, 'logs', xf(paint(boxUV(box(span + 0.34, 0.045, 0.045)), 0xffffff), { p: [0, ry + 0.215, 0] }));
    // флажок на коньке
    put(b, 'frame', xf(paint(cylUV(pipe(0.007, 0.008, 0.3, 5), 0.008, 0.3), 0xffffff), { p: [side + 0.1, ry + 0.33, 0] }));
    if (GATE_FLAGS_WIND) flags.push({ geo: flagGeo(0.16, 0.1, 0x9c2f24, 0xe0b54a), p: [side + 0.1 + 0.008, ry + 0.41, 0], s: 1 });   // у древка, а не в 0.08 от него
    else cloth.push(flagGeo(0.16, 0.1, 0x9c2f24, 0xe0b54a).translate(side + 0.1 + 0.08, ry + 0.41, 0));
  } else {
    const ps = 0.27, ph = h * 2.35, courses = 6, ch = ph / courses; yd = h * 1.45;
    side = w / 2 + ps;
    for (const s of [-1, 1]) {
      const x = s * (w / 2 + ps / 2 - 0.01);
      put(b, 'stonebase', xf(paint(boxUV(box(ps + 0.09, 0.1, ps + 0.09), STONE_T), 0xffffff, tone(0.85, 0.2, 9)), { p: [x, 0.05, 0] }));   // цоколь
      for (let k = 0; k < courses; k++) {   // ряды кладки: каждый камень чуть своего размера и тона, книзу шире
        const bw = ps + 0.035 * (1 - k / courses) + R(-0.012, 0.012);
        put(b, 'stonebase', xf(paint(boxUV(box(bw, ch - 0.012, bw), STONE_T), 0xffffff, tone(R(0.9, 1.15), 0.22, 9, k * 3 + s)), { p: [x + R(-0.006, 0.006), 0.1 + k * ch - 0.1 * k / courses + ch / 2, R(-0.006, 0.006)], r: [0, R(-0.04, 0.04), 0] }));
      }
      const top = 0.1 + ph - 0.1;
      put(b, 'stonebase', xf(paint(boxUV(box(ps + 0.07, 0.045, ps + 0.07), STONE_T), 0xffffff, tone(1.1, 0.15, 9)), { p: [x, top + 0.02, 0] }));
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(b, 'stonebase', xf(paint(boxUV(box(0.085, 0.1, 0.085), STONE_T), 0xffffff, tone(R(0.9, 1.1), 0.2, 9)), { p: [x + dx * (ps / 2 - 0.01), top + 0.09, dz * (ps / 2 - 0.01)] }));   // зубцы
      // флаг на каждом столбе, полотнище наружу от проёма
      put(b, 'frame', xf(paint(cylUV(pipe(0.008, 0.01, 0.46, 5), 0.01, 0.46), 0xffffff, tone(0.8)), { p: [x, top + 0.27, 0] }));
      put(b, 'metal', xf(paint(sph(0.016, 6, 4), 0xc9a441), { p: [x, top + 0.51, 0] }));
      const fg = flagGeo(0.24, 0.15, 0x9c2f24, 0xe0b54a); if (s < 0) fg.scale(-1, 1, 1);
      if (GATE_FLAGS_WIND) flags.push({ geo: fg, p: [x + s * 0.01, top + 0.41, 0], s }); else cloth.push(fg.translate(x + s * 0.125, top + 0.41, 0));
    }
    // каменная перемычка над проёмом и парапет с зубцами снаружи
    put(b, 'stonebase', xf(paint(boxUV(box(w + 0.04, 0.15, 0.3), STONE_T), 0xffffff, tone(1.0, 0.2, 9)), { p: [0, yd - 0.075, 0] }));
    put(b, 'planks', xf(planks(boxUV(box(w + 0.02, 0.025, 0.28, 6, 1, 1)), 0xffffff, 'x', w, 6, seed, 0.2), { p: [0, yd + 0.012, 0] }));
    put(b, 'stonebase', xf(paint(boxUV(box(w + 0.04, 0.1, 0.07), STONE_T), 0xffffff, tone(0.95, 0.2, 9)), { p: [0, yd + 0.05, 0.12] }));
    for (let i = 0; i < 4; i++) put(b, 'stonebase', xf(paint(boxUV(box(0.1, 0.085, 0.07), STONE_T), 0xffffff, tone(R(0.9, 1.1), 0.2, 9)), { p: [-w / 2 + 0.1 + i * (w - 0.2) / 3, yd + 0.14, 0.12] }));
    // замковый камень и щит с гербом над проёмом снаружи
    put(b, 'stonebase', xf(paint(boxUV(box(0.13, 0.17, 0.05), STONE_T), 0xffffff, tone(1.2, 0.1, 9)), { p: [0, yd - 0.08, 0.165] }));
    cloth.push(paint(xf(box(0.09, 0.11, 0.012), { p: [0, yd - 0.08, 0.195] }), 0x9c2f24), paint(xf(box(0.02, 0.09, 0.006), { p: [0, yd - 0.08, 0.203] }), 0xe0b54a), paint(xf(box(0.07, 0.02, 0.006), { p: [0, yd - 0.07, 0.203] }), 0xe0b54a));
  }
  assemble(b, g);
  if (cloth.length) g.add(M(merge(cloth), matCoded));
  // вымпелы на ветру - как флажки стоек мастерских (coded-eco.js toolRack: качание вокруг древка sin(t * 2.3) * 0.3 - 0.15).
  // Полотно к древку (x = 0) - вращаем вокруг древка; зеркальный (s < 0) качается в зеркало. Фаза своя у каждых ворот
  const fl = flags.map((q, k) => { const m = M(q.geo, matCoded); m.position.set(...q.p); m.userData.s = q.s; m.userData.ph = seed * 1.7 + k * 2.1; g.add(m); return m; });
  g.userData.flags = fl;
  g.userData.update = (t) => { for (const m of fl) m.rotation.y = m.userData.s * (Math.sin(t * 2.3 + m.userData.ph) * 0.3 - 0.15); };
  // створки: под перемычку, окованы железом
  const leaves = [], lh = yd - (stone ? 0.17 : 0.12) - 0.03;
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(s * w / 2, 0, 0);
    const lw = w / 2 - 0.012, cx = -s * lw / 2, lb = bucket();
    put(lb, 'door', xf(planks(boxUV(box(lw, lh, 0.035, 4, 1, 1)), 0xffffff, 'x', lw, 4, seed + s, 0.2), { p: [cx, lh / 2 + 0.03, 0] }));
    const bands = stone ? [0.12, 0.38, 0.62, 0.88] : [0.18, 0.5, 0.82];
    for (const y of bands) {
      put(lb, 'metal', xf(paint(boxUV(box(lw, 0.04, 0.012)), 0x4a4742), { p: [cx, lh * y + 0.03, 0.024] }));
      for (let k = 0; k < 4; k++) put(lb, 'metal', xf(paint(box(0.014, 0.014, 0.01), 0x8a857c), { p: [cx - lw / 2 + 0.04 + k * (lw - 0.08) / 3, lh * y + 0.03, 0.032] }));   // заклёпки
      put(lb, 'metal', xf(paint(boxUV(box(0.12, 0.05, 0.016)), 0x3c3a36), { p: [-s * 0.05, lh * y + 0.03, 0.03] }));   // петля у столба
    }
    if (stone) put(lb, 'metal', xf(paint(new THREE.TorusGeometry(0.03, 0.006, 4, 10), 0x2e2c29), { p: [-s * (lw - 0.06), lh * 0.5 + 0.03, 0.04] }));   // кольцо-ручка
    assemble(lb, pivot); g.add(pivot); leaves.push(pivot);
  }
  g.userData.setOpen = (k) => { leaves[0].rotation.y = k * 1.75; leaves[1].rotation.y = -k * 1.75; };
  g.userData.setOpen(open); g.userData.level = level;
  return g;
}
// Флаг-вымпел: сужается к концу, изогнут волной, древко на x = 0, полотно уходит в +x. У древка полоса другого цвета
// (полосы вдоль полотна читались чужим государственным флагом - убраны)
function flagGeo(fw, fh, hex, stripe) {
  const geo = box(fw, fh, 0.006, 12, 1, 1); geo.translate(fw / 2, 0, 0);
  const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const u = p.getX(i) / fw; p.setY(i, p.getY(i) * (1 - 0.75 * u) - 0.02 * u * u); p.setZ(i, p.getZ(i) + Math.sin(u * 5.2) * 0.022 * u); }
  geo.computeVertexNormals();
  return paint(geo, hex, (c, x) => { if (x < fw * 0.04) c.set(stripe); });
}

// ---------------------------------------------------------------- башня лучника (правило 35, поправка 3.5)

// Деревянная вышка: четыре бревна-ноги чуть внутрь, косые связи крест-накрест, площадка из тёса на высоте top,
// по краю - низкий частокол из заострённых кольев (как стена, только короче), лестница сзади, на углу - шест с лоскутом.
// Навеса нет: с высоты диорамы он закрыл бы сторожа. Вперёд (к полю) смотрит +Z, лестница - сзади (-Z), к деревне.
// userData.top - высота пола площадки (туда встаёт сторож), userData.setStage(k) - стройка: вышка растёт из земли.
export function watchtower({ seed = 7, top = 0.78, w = 0.62 } = {}) {
  const rnd = mulberry32(seed * 977 + 5), R = (a, b) => a + (b - a) * rnd(), b = bucket(), g = new THREE.Group();
  const lr = 0.045, foot = w / 2 + 0.06, head = w / 2 - 0.02, legH = top + 0.3;
  const log = (x0, y0, z0, x1, y1, z1, r, k = 1) => {   // бревно от точки до точки
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, L = Math.hypot(dx, dy, dz), geo = cylUV(pipe(r * 0.92, r, L, 6), r, L);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / L, dy / L, dz / L));
    geo.applyQuaternion(q); geo.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    put(b, 'logs', paint(geo, 0xffffff, (c, px, py, pz) => c.multiplyScalar(k * (0.6 + 0.4 * Math.min(1, py / 0.2)) * (0.88 + noise3(px * 25 + seed, py * 5, pz * 25) * 0.24))));
  };
  const C = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [sx, sz] of C) log(sx * foot, -0.05, sz * foot, sx * head, legH, sz * head, lr, R(0.9, 1.1));   // ноги - они же угловые столбы ограды
  // связи: по кругу два пояса, на каждой грани крест
  const at = (sx, sz, y) => { const k = y / legH, f = foot + (head - foot) * k; return [sx * f, y, sz * f]; };
  for (let i = 0; i < 4; i++) {
    const [ax, az] = C[i], [bx, bz] = C[(i + 1) % 4];
    log(...at(ax, az, 0.12), ...at(bx, bz, top * 0.62), 0.022, 0.95); log(...at(bx, bz, 0.12), ...at(ax, az, top * 0.62), 0.022, 0.9);
    log(...at(ax, az, top * 0.62), ...at(bx, bz, top * 0.62), 0.025, 1.0);
  }
  // площадка: пол из тёса, чуть шире ног, балки снизу
  const pw = w + 0.18;
  put(b, 'planks', xf(planks(boxUV(box(pw, 0.04, pw, 5, 1, 1)), 0xffffff, 'x', pw, 5, seed, 0.25), { p: [0, top, 0] }));
  for (const s2 of [-1, 1]) put(b, 'logs', xf(paint(boxUV(box(pw + 0.06, 0.05, 0.05)), 0xffffff, tone(0.85)), { p: [0, top - 0.045, s2 * (pw / 2 - 0.05)] }));
  // частокол по краю площадки: колья 0.26, сзади проём под лестницу
  const pikeH = 0.26, pr = 0.028;
  for (let side = 0; side < 4; side++) {
    const n = 6;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n - 0.5, e = pw / 2 - 0.02;
      const [x, z] = side === 0 ? [t * pw, e] : side === 1 ? [e, -t * pw] : side === 2 ? [-t * pw, -e] : [-e, t * pw];
      if (side === 2 && Math.abs(t) < 0.2) continue;   // проём к лестнице
      const sh = cylUV(pipe(pr * 0.9, pr, pikeH, 5), pr, pikeH); sh.translate(0, pikeH / 2, 0);
      const tip = cylUV(new THREE.ConeGeometry(pr * 0.9, 0.06, 5, 1, true), pr, 0.06); tip.translate(0, pikeH + 0.03, 0);
      const o = { p: [x, top + 0.02, z], r: [R(-0.05, 0.05), R(0, 6), R(-0.05, 0.05)] }, k = R(0.85, 1.12);
      put(b, 'frame', xf(paint(sh, 0xffffff, (c) => c.multiplyScalar(k)), o)); put(b, 'planks', xf(paint(tip, 0xffffff, (c) => c.multiplyScalar(k * 1.1)), o));
    }
    // жердь поверх кольев
    const [x, z, ry] = side === 0 ? [0, pw / 2 - 0.02, 0] : side === 1 ? [pw / 2 - 0.02, 0, Math.PI / 2] : side === 2 ? [0, -pw / 2 + 0.02, 0] : [-pw / 2 + 0.02, 0, Math.PI / 2];
    put(b, 'logs', xf(paint(boxUV(box(pw, 0.03, 0.03)), 0xffffff, tone(1.0)), { p: [x, top + 0.17, z], r: [0, ry, 0] }));
  }
  // лестница сзади: две тетивы и перекладины
  const lz = -(pw / 2 + 0.12), lw2 = 0.11;
  for (const sx of [-1, 1]) log(sx * lw2, -0.02, lz - 0.16, sx * lw2, top + 0.12, lz + 0.04, 0.016, 0.95);
  for (let i = 1; i <= 5; i++) { const k = i / 6, y = -0.02 + (top + 0.14) * k, z = lz - 0.16 + 0.2 * k; put(b, 'logs', xf(paint(boxUV(box(lw2 * 2 + 0.03, 0.018, 0.022)), 0xffffff, tone(0.95)), { p: [0, y, z] })); }
  // шест с лоскутом на переднем углу: башню видно издали
  log(head, legH, head, head, legH + 0.42, head, 0.012, 1.05);
  assemble(b, g);
  // лоскут на шесте - отдельной сеткой и колышется на ветру (пункт 11 теста руками): волна бежит от древка к краю,
  // и весь лоскут поворачивается вокруг шеста. Лоскут в своей группе: setStage двигает детей g по высоте целиком
  const fGeo = new THREE.PlaneGeometry(0.18, 0.1, 6, 1); fGeo.translate(0.09, 0, 0);
  const fBase = fGeo.attributes.position.array.slice();
  const flag = new THREE.Mesh(fGeo, new THREE.MeshStandardMaterial({ color: 0xb8432a, roughness: 0.85, side: THREE.DoubleSide, flatShading: true }));
  flag.castShadow = true; flag.position.set(head, legH + 0.36, head); flag.rotation.y = 0.3;
  const fg = new THREE.Group(); fg.add(flag); g.add(fg);
  g.userData.update = (t) => {
    const P = fGeo.attributes.position; for (let i = 0; i < P.count; i++) { const x = fBase[i * 3], k = x / 0.18; P.setZ(i, Math.sin(t * 6.5 - x * 38 + seed) * 0.022 * k + Math.sin(t * 2.3 + seed) * 0.01 * k); P.setY(i, fBase[i * 3 + 1] - k * k * 0.012 * (1 + Math.sin(t * 1.7))); }
    P.needsUpdate = true; fGeo.computeVertexNormals(); flag.rotation.y = 0.3 + Math.sin(t * 0.8 + seed) * 0.35;
  };
  const full = legH + 0.45;
  g.userData.top = top + 0.02; g.userData.height = full; g.userData.footprint = { w: pw, d: pw + 0.3 };
  g.userData.setStage = (k) => { g.children.forEach((m) => { m.position.y = -full * (1 - Math.max(0, Math.min(1, k))); }); };
  return g;
}

// Дуга частокола радиуса R от угла a0 до a1 (радианы). Наружу - от центра. gateAt: углы, где вместо секции стоят ворота.
// Все секции сливаются по материалам: вся стена - два-три вызова отрисовки, сколько бы секций в ней ни было.
export function stockadeArc(R, a0, a1, { gateAt = [], seg = 1.0, level = 1, seed = 1, open = 0.35 } = {}) {
  const g = new THREE.Group(), n = Math.max(1, Math.round(R * Math.abs(a1 - a0) / seg)), da = (a1 - a0) / n, chord = 2 * R * Math.sin(Math.abs(da) / 2), all = bucket(), gates = [];
  for (let i = 0; i < n; i++) {
    const a = a0 + (i + 0.5) * da, x = Math.cos(a) * R * Math.cos(da / 2), z = Math.sin(a) * R * Math.cos(da / 2), ry = Math.PI / 2 - a;
    if (gateAt.some((ga) => Math.abs(ga - a) < Math.abs(da) / 2)) {
      const gt = gate({ w: chord - 0.4, h: level >= 2 ? 0.8 : 0.62, open, seed: seed + i }); gt.position.set(x, 0, z); gt.rotation.y = ry; g.add(gt); gates.push(gt);
    } else pour(all, moveAll(stockadeParts(chord * 1.03, { seed: seed * 17 + i, level }), { p: [x, 0, z], r: [0, ry, 0] }));
  }
  assemble(all, g);
  g.userData.gates = gates;
  return g;
}

// ---------------------------------------------------------------- изба

// Окно: настоящий проём в стене, сквозь него видно дом насквозь. Стоит на оси стены, наружу смотрит +Z.
// Короб из досок на толщину сруба закрывает срезы брёвен, в проёме переплёт, снаружи ставни и доска-очелье.
function windowParts(ww, wh, deep = 0.125) {
  const b = bucket(), t = 0.03, F = (geo, sw = false, k = 1.15) => paint(boxUV(geo, TILE, sw), 0xffffff, tone(k, 0.12));
  for (const s of [-1, 1]) {
    put(b, 'frame', xf(F(box(ww + t * 2, t, deep)), { p: [0, s * (wh / 2 + t / 2), 0] }));
    put(b, 'frame', xf(F(box(t, wh, deep), true), { p: [s * (ww / 2 + t / 2), 0, 0] }));
    put(b, 'door', xf(planks(boxUV(box(ww * 0.46, wh + t, 0.02, 2, 1, 1)), 0xffffff, 'x', ww * 0.46, 2, s, 0.2), { p: [s * (ww / 2 + t + ww * 0.25), 0, deep / 2 + 0.006] }));
  }
  put(b, 'frame', F(box(0.014, wh, 0.02), true)); put(b, 'frame', F(box(ww, 0.014, 0.02)));
  put(b, 'frame', xf(F(box(ww + 0.14, 0.05, 0.03), false, 1.3), { p: [0, wh / 2 + t + 0.03, deep / 2 + 0.004] }));
  return b;
}

// Изба: сруб "в обло" (концы брёвен торчат за угол), двускатная тесовая крыша, конёк, кирпичная труба, окна со ставнями.
// Дверь смотрит на +Z, как у избы из набора (village.js makeHut). Текстуры те же, что у неё.
// Окна - сквозные проёмы: брёвна в этих венцах разрезаны, окна на противоположных стенах стоят друг против друга.
// progress 0..1 - стадия стройки: венцы растут по одному, потом стропила, потом крыша, в конце труба.
export function izba({ w = 1.5, d = 1.3, progress = 1, seed = 3 } = {}) {
  const rnd = mulberry32(seed * 101 + 7), R = (a, b) => a + (b - a) * rnd();
  const b = bucket(), rl = 0.056, hr = rl * 1.82, rows = 8, over = 0.1, base = 0.07;
  const wallTop = base + rl * 1.7 + (rows - 1) * hr, rise = 0.62, ridgeY = wallTop + rise, ang = Math.atan2(rise, w / 2);
  const shown = Math.max(1, Math.min(rows, Math.ceil(rows * progress / 0.55)));
  put(b, 'stonebase', xf(paint(boxUV(box(w + 0.1, base, d + 0.1), 0.45), 0xffffff, tone(1.05, 0.2, 9)), { p: [0, base / 2, 0] }));
  // бревно вдоль оси X или Z: ствол с волокнами вдоль и два торца (светлый срез, темнее к сердцевине)
  const piece = (len, axis, px, py, pz, shade) => {
    const o = { r: axis === 'x' ? [0, 0, Math.PI / 2] : [Math.PI / 2, 0, 0], p: [px, py, pz] }, a = disc(rl, 6), c2 = disc(rl, 6);
    xf(a, { p: [0, len / 2, 0], r: [-Math.PI / 2, 0, 0] }); xf(c2, { p: [0, -len / 2, 0], r: [Math.PI / 2, 0, 0] });
    for (const e of [a, c2]) { const u = e.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 0.1, u.getY(i) * 0.1); }   // торец берёт маленький кусочек тёса: почти ровный тон
    put(b, 'logs', xf(paint(cylUV(pipe(rl, rl, len, 6), rl, len), 0xffffff, (c, x, y, z) => c.multiplyScalar(shade * (0.88 + noise3(x * 40 + px * 7, y * 5 + py * 31, z * 40) * 0.24))), o));
    for (const e of [a, c2]) put(b, 'planks', xf(paint(e, 0xffffff, (c, x, y, z) => c.multiplyScalar(0.75 + 0.35 * Math.min(1, Math.hypot(x, z) / rl))), o));
  };
  // cut = [от, до] вдоль оси бревна: проём окна. Бревно распадается на два куска по сторонам проёма.
  const log = (len, axis, px, py, pz, cut = null) => {
    const shade = R(0.92, 1.18);
    if (!cut) { piece(len, axis, px, py, pz, shade); return; }
    for (const [a, c2] of [[-len / 2, cut[0]], [cut[1], len / 2]]) { const l = c2 - a, m = (a + c2) / 2; if (l > 0.02) piece(l, axis, axis === 'x' ? px + m : px, py, axis === 'z' ? pz + m : pz, shade); }
  };
  const ww = 0.26, wx = 0.33, wz = -0.05, wh = hr * 3 - 0.012;   // проём окна: три венца в высоту
  const yFront = base + rl + 5 * hr, ySide = base + rl + 4 * hr + hr / 2;   // середина проёма на передней и боковой стене
  for (let i = 0; i < shown; i++) {
    const y = base + rl + i * hr, fb = i >= 4 && i <= 6 ? [wx - ww / 2, wx + ww / 2] : null, sd = i >= 3 && i <= 5 ? [wz - ww / 2, wz + ww / 2] : null;
    for (const s of [-1, 1]) { log(w + over * 2, 'x', 0, y, s * d / 2, fb); log(d + over * 2, 'z', s * w / 2, y + hr / 2, 0, sd); }
  }
  put(b, 'planks', xf(paint(boxUV(box(w - 0.08, 0.02, d - 0.08), 0.7), 0xffffff, tone(0.55, 0.15)), { p: [0, base + 0.01, 0] }));   // пол
  if (shown >= 7) {   // короба окон встают, когда сруб поднялся выше проёмов
    for (const s of [-1, 1]) pour(b, moveAll(windowParts(ww, wh), { p: [wx, yFront, s * d / 2], r: [0, s > 0 ? 0 : Math.PI, 0] }));
    for (const s of [-1, 1]) pour(b, moveAll(windowParts(ww, wh), { p: [s * w / 2, ySide, wz], r: [0, s * Math.PI / 2, 0] }));
  }
  if (progress >= 0.4) {   // дверь
    const zf = d / 2 + rl + 0.012, dx = -0.36, dh = 0.58, dw = 0.3;
    put(b, 'door', xf(planks(boxUV(box(dw, dh, 0.03, 3, 1, 1)), 0xffffff, 'x', dw, 3, seed, 0.16), { p: [dx, base + dh / 2 + 0.02, zf] }));
    for (const s of [-1, 1]) put(b, 'frame', xf(paint(boxUV(box(0.04, dh + 0.04, 0.05), TILE, true), 0xffffff, tone(0.9, 0.1)), { p: [dx + s * (dw / 2 + 0.02), base + dh / 2 + 0.02, zf] }));
    put(b, 'frame', xf(paint(boxUV(box(dw + 0.12, 0.045, 0.055)), 0xffffff, tone(1.3, 0.1)), { p: [dx, base + dh + 0.045, zf] }));
    put(b, 'metal', xf(paint(boxUV(box(0.022, 0.05, 0.022)), 0x4a4640), { p: [dx + dw * 0.32, base + dh * 0.5, zf + 0.022] }));
    put(b, 'stonebase', xf(paint(boxUV(box(dw + 0.16, 0.05, 0.18), 0.45), 0xffffff, tone(1.05, 0.2, 9)), { p: [dx, 0.025, zf + 0.07] }));
  }
  const ovz = 0.14, depth = d + ovz * 2;
  if (progress > 0.55) {
    // фронтоны: вертикальные доски под скатами, каждая полоса - своя доска
    const strips = 8, roofY = (x) => ridgeY - Math.abs(x) / (w / 2) * rise;
    for (const s of [-1, 1]) {
      const pos = [], z = s * d / 2;
      for (let k = 0; k < strips; k++) {
        const x0 = -w / 2 + k * w / strips, x1 = x0 + w / strips, q = [[x0, wallTop], [x1, wallTop], [x1, roofY(x1)], [x0, roofY(x0)]];
        const tri = (i0, i1, i2) => { for (const v of s > 0 ? [i0, i1, i2] : [i0, i2, i1]) pos.push(q[v][0], q[v][1], z); };
        tri(0, 1, 2); tri(0, 2, 3);
        const back = (i0, i1, i2) => { for (const v of s > 0 ? [i0, i2, i1] : [i0, i1, i2]) pos.push(q[v][0], q[v][1], z - s * 0.03); };
        back(0, 1, 2); back(0, 2, 3);
      }
      const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gg.computeVertexNormals();
      put(b, 'planks', planks(boxUV(gg), 0xffffff, 'x', w, strips, seed + s * 3, 0.18));
    }
    // слуховое окошко на переднем фронтоне
    const ay = wallTop + rise * 0.36, zf = d / 2 + 0.012;
    put(b, 'metal', xf(paint(boxUV(box(0.12, 0.12, 0.02)), 0x1b2430), { p: [0, ay, zf] }));
    for (const s of [-1, 1]) { put(b, 'frame', xf(paint(boxUV(box(0.18, 0.026, 0.03)), 0xffffff, tone(1.2, 0.1)), { p: [0, ay + s * 0.073, zf] })); put(b, 'frame', xf(paint(boxUV(box(0.026, 0.12, 0.03), TILE, true), 0xffffff, tone(1.2, 0.1)), { p: [s * 0.073, ay, zf] })); }
  }
  const run = w / 2 + 0.16, slope = run / Math.cos(ang), midY = ridgeY - run / 2 * Math.tan(ang);
  if (progress > 0.55 && progress < 0.8) {   // стропила, пока крыши нет
    for (const z of [-d / 2, 0, d / 2]) for (const s of [-1, 1]) put(b, 'planks', xf(paint(boxUV(box(slope, 0.04, 0.04)), 0xffffff), { p: [s * run / 2, midY + 0.02, z], r: [0, 0, -s * ang] }));
  }
  if (progress >= 0.8) {
    for (const s of [-1, 1]) {   // два ската из тёса: доски идут вдоль ската (развёртка повёрнута), тон меняется от доски к доске
      const slab = planks(boxUV(box(slope, 0.045, depth, 1, 1, 10), 0.7, true), 0xffffff, 'z', depth, 10, seed + s * 11, 0.16);
      put(b, 'planks', xf(slab, { p: [s * run / 2, midY + 0.035, 0], r: [0, 0, -s * ang] }));
    }
    put(b, 'logs', xf(paint(boxUV(box(0.07, 0.07, depth + 0.06)), 0xffffff, tone(1.0)), { p: [0, ridgeY + 0.055, 0] }));
    // конёк: шея и голова коня на переднем конце охлупня
    put(b, 'logs', xf(paint(boxUV(box(0.04, 0.16, 0.055)), 0xffffff, tone(1.0)), { p: [0, ridgeY + 0.14, depth / 2 + 0.03], r: [0.5, 0, 0] }));
    put(b, 'logs', xf(paint(boxUV(box(0.04, 0.055, 0.12)), 0xffffff, tone(1.0)), { p: [0, ridgeY + 0.2, depth / 2 + 0.11], r: [0.35, 0, 0] }));
    // причелины: доски по краю скатов на обоих фронтонах, и "полотенце" под коньком
    for (const sz of [-1, 1]) for (const s of [-1, 1]) put(b, 'frame', xf(paint(boxUV(box(slope, 0.065, 0.025)), 0xffffff, tone(1.1, 0.1)), { p: [s * run / 2, midY - 0.012, sz * (depth / 2 - 0.004)], r: [0, 0, -s * ang] }));
    put(b, 'frame', xf(paint(boxUV(box(0.07, 0.17, 0.028), TILE, true), 0xffffff, tone(1.25, 0.1)), { p: [0, ridgeY - 0.1, depth / 2 + 0.002] }));
  }
  if (progress >= 1) {   // печная труба из кирпича, как у избы из набора
    const cx = 0.3, cz = -0.26, ry = ridgeY - cx * Math.tan(ang);
    put(b, 'brick', xf(paint(boxUV(box(0.17, 0.44, 0.17), 0.4), 0xffffff, tone(1.05, 0.12)), { p: [cx, ry + 0.1, cz] }));
    put(b, 'brick', xf(paint(boxUV(box(0.215, 0.04, 0.215), 0.4), 0xffffff, tone(0.8, 0.1)), { p: [cx, ry + 0.34, cz] }));
    put(b, 'metal', xf(paint(boxUV(box(0.11, 0.012, 0.11)), 0x15110e), { p: [cx, ry + 0.366, cz] }));
  }
  const g = assemble(b);
  g.userData.smoke = { x: 0.3, y: ridgeY + 0.2, z: -0.26 };   // откуда идёт дым
  return g;
}

// ---------------------------------------------------------------- чудики

// Чудик: вытянутый серый человечек, который ночью лезет в деревню из воды или из леса.
// Пропорции сняты с модели Лёши (character_.max): маленькая узкая голова, длинное тонкое туловище, мешковатые шорты
// до колен, тонкие голени, плоские ступни. Здесь он собран заново из труб и шаров и стоит около 500 треугольников.
// Каждый чудик немного свой: рост, длина рук, размер головы и сутулость берутся из seed - отсюда "странная форма".
// kind 'water' - мокрый, синеватый, в водорослях; 'forest' - серо-зелёный, с сучками на голове.
// Анимация тоже кодом: update(t, moving) каждый кадр ставит позу - шаг, сутулость, болтающиеся руки, поворот головы.
// carry: тащит над головой украденный мешок.
export function chudik({ kind = 'water', seed = 1, carry = false, scale = 1 } = {}) {
  const rnd = mulberry32(seed * 31 + 5), R = (a, b) => a + (b - a) * rnd();
  const W = kind === 'water';
  const H = 0.66 * R(0.84, 1.18), armK = R(0.92, 1.2), headK = R(0.85, 1.3), hunch = R(0.2, 0.46), lean = R(-0.06, 0.06), asym = R(0.9, 1.15);
  const skinHex = W ? [0x7f8d98, 0x8a959c, 0x74838f][seed % 3] : [0x8c9184, 0x969488, 0x7f877a][seed % 3];
  const clothHex = W ? [0x3f4a55, 0x35434a][seed % 2] : [0x4f463c, 0x45493a][seed % 2];
  const skin = (dark = 1) => (c, x, y, z) => c.multiplyScalar(dark * (0.86 + noise3(x * 40 + seed, y * 12, z * 40) * 0.28));
  const g = new THREE.Group(), rig = new THREE.Group(); g.add(rig); g.scale.setScalar(scale);
  const thigh = 0.25 * H, shin = 0.29 * H, legL = thigh * 0.96 + shin + 0.027 * H, hipY = legL * 0.995;
  const pelvis = M(paint(xf(sph(1, 7, 4), { s: [0.088 * H, 0.062 * H, 0.068 * H] }), clothHex, skin()));
  pelvis.position.y = hipY; rig.add(pelvis);
  const legs = [], arms = [];
  for (const s of [-1, 1]) {   // нога: шорты колоколом, колено, тонкая голень и плоская ступня
    const hip = new THREE.Group(); hip.position.set(s * 0.05 * H, hipY, 0); hip.rotation.z = s * 0.1;
    hip.add(M(paint(xf(pipe(0.056 * H, 0.072 * H, thigh, 6), { p: [0, -thigh / 2, 0] }), clothHex, skin())));
    const knee = new THREE.Group(); knee.position.y = -thigh * 0.96; hip.add(knee);
    knee.add(M(merge([
      paint(xf(pipe(0.024 * H, 0.018 * H, shin, 5), { p: [0, -shin / 2, 0] }), skinHex, skin(W ? 0.8 : 0.92)),
      paint(xf(box(0.05 * H, 0.03 * H, 0.12 * H), { p: [0, -shin - 0.012 * H, 0.03 * H] }), skinHex, skin(0.8)),
    ])));
    rig.add(hip); legs.push({ hip, knee, s });
  }
  // туловище: трубка с талией, сплюснутая спереди назад; сверху плечи, шея и голова
  const torso = new THREE.Group(); torso.position.y = hipY; rig.add(torso);
  const tl = 0.3 * H * R(0.92, 1.12);
  const rad = (t) => H * (t < 0.4 ? 0.072 - 0.022 * t / 0.4 : 0.05 + 0.017 * (t - 0.4) / 0.6);
  const tparts = [
    paint(xf(tube([V(0, 0, 0), V(0, tl * 0.35, -0.006 * H), V(0, tl * 0.7, 0), V(0, tl, 0)], rad, 7, 6), { s: [1, 1, 0.72] }), skinHex, (c, x, y, z) => { skin()(c, x, y, z); if (z > 0.01 * H) c.multiplyScalar(1.08); }),
    paint(xf(sph(1, 7, 4), { s: [0.094 * H, 0.036 * H, 0.056 * H], p: [0, tl, 0] }), skinHex, skin()),
    paint(xf(pipe(0.016 * H, 0.021 * H, 0.06 * H, 5), { p: [0, tl + 0.045 * H, 0] }), skinHex, skin(0.9)),
  ];
  if (W) for (let i = 0; i < 3; i++) { const c = new THREE.ConeGeometry(0.016 * H, R(0.12, 0.2) * H, 4); c.translate(0, -0.07 * H, 0); tparts.push(paint(xf(c, { p: [R(-0.08, 0.08) * H, tl + 0.02 * H, (i % 2 ? 1 : -1) * 0.045 * H], r: [(i % 2 ? -1 : 1) * 0.25, 0, R(-0.3, 0.3)] }), 0x4f9a52)); }
  else tparts.push(paint(xf(sph(1, 6, 3), { s: [0.05 * H, 0.012 * H, 0.03 * H], p: [-0.07 * H, tl + 0.035 * H, 0.01 * H], r: [0, 0.5, 0.35] }), 0x6aa64b));
  torso.add(M(merge(tparts)));
  const head = new THREE.Group(); head.position.set(0, tl + 0.07 * H, 0.004 * H); torso.add(head);
  const hk = H * headK, sg = sph(1, 8, 6), hp = sg.attributes.position;
  for (let i = 0; i < hp.count; i++) { const y = hp.getY(i), k = y < 0 ? 1 + 0.42 * y : 1; hp.setXYZ(i, hp.getX(i) * k, y, hp.getZ(i) * k); }   // череп сужается к подбородку
  const hparts = [paint(xf(sg, { s: [0.036 * hk, 0.06 * hk, 0.05 * hk], p: [0, 0.05 * hk, 0] }), skinHex, (c, x, y, z) => { skin()(c, x, y, z); c.multiplyScalar(0.92 + 2.2 * y / H); })];
  if (!W) for (const s of [-1, 1]) { const tw = new THREE.ConeGeometry(0.007 * hk, R(0.07, 0.13) * hk, 4); tw.translate(0, 0.045 * hk, 0); hparts.push(paint(xf(tw, { p: [s * 0.02 * hk, 0.095 * hk, -0.005 * hk], r: [-0.2, 0, -s * R(0.3, 0.8)] }), 0x5a4630)); }
  else { const sw = new THREE.ConeGeometry(0.014 * hk, 0.11 * hk, 4); sw.translate(0, -0.05 * hk, 0); hparts.push(paint(xf(sw, { p: [0.012 * hk, 0.105 * hk, -0.02 * hk], r: [0.5, 0, -0.5] }), 0x4f9a52)); }
  head.add(M(merge(hparts)));
  const glows = [];
  for (const s of [-1, 1]) {   // глазницы-провалы и огонёк в каждой
    const hole = M(sph(1, 5, 4), matInk, false); hole.scale.set(0.011 * hk, 0.015 * hk, 0.006 * hk); hole.position.set(s * 0.015 * hk, 0.06 * hk, 0.044 * hk); head.add(hole);
    const eye = M(new THREE.OctahedronGeometry(0.0062 * hk), W ? matGlow : matAmber, false); eye.position.set(s * 0.015 * hk, 0.06 * hk, 0.05 * hk); head.add(eye); glows.push(eye);
  }
  const mouth = M(box(0.022 * hk, 0.004 * hk, 0.004 * hk), matInk, false); mouth.position.set(0, 0.022 * hk, 0.036 * hk); head.add(mouth);
  for (const s of [-1, 1]) {   // рука: плечо, локоть, три длинных пальца
    const k = armK * (s > 0 ? asym : 1), ua = 0.19 * H * k, fa = 0.2 * H * k;
    const sh = new THREE.Group(); sh.position.set(s * 0.088 * H, tl - 0.004 * H, 0); torso.add(sh);
    sh.add(M(paint(xf(pipe(0.019 * H, 0.014 * H, ua, 5), { p: [0, -ua / 2, 0] }), skinHex, skin())));
    const el = new THREE.Group(); el.position.y = -ua; sh.add(el);
    const fparts = [paint(xf(pipe(0.014 * H, 0.011 * H, fa, 5), { p: [0, -fa / 2, 0] }), skinHex, skin(0.95))];
    for (const a of [-0.35, 0, 0.35]) { const f = new THREE.ConeGeometry(0.006 * H, 0.065 * H, 4); f.rotateX(Math.PI); f.translate(0, -0.032 * H, 0); fparts.push(paint(xf(f, { r: [0, 0, a], p: [0, -fa, 0] }), skinHex, skin(0.8))); }
    el.add(M(merge(fparts))); arms.push({ sh, el, s });
  }
  // мешок с добычей над головой: есть у каждого, виден, пока чудик что-то несёт (userData.setCarry)
  const sack = M(merge([paint(xf(sph(0.11, 7, 5), { s: [1, 0.82, 0.9] }), 0xcbb48a, (c, x, y, z) => c.multiplyScalar(0.82 + noise3(x * 20, y * 20, z * 20) * 0.3)), paint(xf(new THREE.ConeGeometry(0.038, 0.075, 5), { p: [0, 0.105, 0] }), 0xb39a6e)]));
  sack.position.set(0, tl + 0.4 * H * armK, 0.02 * H); torso.add(sack);
  let carrying = carry; sack.visible = carrying;
  function update(t, moving = true) {
    const ph = t * (moving ? 5.2 : 1.4) + seed * 1.7, sn = Math.sin(ph), cs = Math.cos(ph), amp = moving ? 0.5 : 0;
    rig.position.y = -legL * (1 - Math.cos(sn * amp));   // таз опускается, когда ноги разведены: ступни остаются на земле
    legs.forEach((L, i) => {
      const a = (i ? -1 : 1) * sn * amp, fwd = (i ? -cs : cs) > 0;   // эта нога сейчас идёт вперёд - сгибаем колено
      L.hip.rotation.x = -a; L.knee.rotation.x = moving ? (fwd ? 0.95 * Math.abs(cs) : 0.06) : 0.04;
    });
    torso.rotation.set(hunch + (moving ? 0.1 : 0) + Math.sin(t * 1.7 + seed) * 0.03, moving ? sn * 0.16 : Math.sin(t * 0.6 + seed) * 0.2, lean + (moving ? sn * 0.06 : 0));
    head.rotation.set(-hunch * 0.75 + Math.sin(t * 1.3 + seed) * 0.08, Math.sin(t * 0.8 + seed * 2) * 0.45, Math.sin(t * 2.1 + seed) * 0.07);
    arms.forEach((A, i) => {
      const a = (i ? -1 : 1) * sn * amp, f = -a * 1.1;   // рука идёт вперёд, когда нога с той же стороны уходит назад
      if (carrying) { A.sh.rotation.set(-hunch * 0.6, 0, A.s * (2.9 + Math.sin(ph + i) * 0.05)); A.el.rotation.x = -0.2; }
      else { A.sh.rotation.set(-hunch * 0.9 - f + Math.sin(t * 1.1 + i + seed) * 0.05, 0, A.s * 0.12); A.el.rotation.x = -(0.22 + 0.4 * Math.max(0, f)); }
    });
    const pulse = 1 + 0.3 * Math.sin(t * 6 + seed); glows.forEach((e) => e.scale.setScalar(pulse));
  }
  update(0, false);
  g.userData.setCarry = (v) => { carrying = !!v; sack.visible = carrying; };
  // Поза для авториггера Mixamo: прямо, руки в стороны, ноги прямые, без мешка. Нужна только для выгрузки модели.
  g.userData.tpose = () => {
    rig.position.y = 0; rig.rotation.set(0, 0, 0); torso.rotation.set(0, 0, 0); head.rotation.set(0, 0, 0);
    legs.forEach((L) => { L.hip.rotation.x = 0; L.knee.rotation.x = 0; });
    arms.forEach((A) => { A.sh.rotation.set(0, 0, A.s * Math.PI / 2); A.el.rotation.x = 0; });
    carrying = false; sack.visible = false; glows.forEach((e) => e.scale.setScalar(1));
  };
  g.userData.update = update; g.userData.height = H; g.userData.speed = 4 * legL * Math.sin(0.5) * 5.2 / (2 * Math.PI);   // шагов в секунду на длину шага
  return g;
}

// Внутренние помощники наружу: ими собираются модели экономики в coded-eco.js (тот же стиль, те же текстуры).
export { M, box, pipe, disc, hsh, paintFaces, planks, TILE, boxUV, cylUV, tone, bucket, put, moveAll, pour, assemble, windowParts, matGlow, matAmber, matInk };
