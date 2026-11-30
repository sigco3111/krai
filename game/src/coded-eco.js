// Модели экономики, собранные кодом: поле, мельница, лесопилка, рыбацкий навес, стойки с инструментами,
// инструменты и грузы, лагерь бродяг, логова чудиков.
// Стиль тот же, что у избы и частокола в coded.js, и функции те же: части копятся по материалам (bucket / put),
// в конце каждая куча сливается в одну геометрию - один материал, один вызов отрисовки. Дерево и камень носят
// текстуры избы (mats: logs, planks, frame, door, stonebase, metal), всё остальное (ткань, рыба, зерно, вода,
// земля) красится по вершинам. Каждая постройка стоит на y = 0 и смотрит фасадом на +Z.
// Важно для встраивания: Object3D.clone() копирует userData через JSON и теряет функции (update, setGrowth...).
// Если нужна копия с поведением - зови функцию-конструктор ещё раз, а не clone().
import * as THREE from 'three';
import { lit } from './quality.js';
import { paint, xf, merge, sph, tube, V, mulberry32, noise3, canvasTex } from './util.js';
import { mats, matCoded, M, box, pipe, disc, hsh, paintFaces, planks, TILE, boxUV, cylUV, tone, bucket, put, moveAll, pour, windowParts, matGlow, matAmber, matInk } from './coded.js';

const W = 0xffffff, PI = Math.PI;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, v) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k); };

// ---------------------------------------------------------------- материалы

// ткань, флажки, паруса крыльев: цвет по вершинам, видно с обеих сторон
const matCloth = lit({ vertexColors: true, roughness: 0.95, envMapIntensity: 0.25, side: THREE.DoubleSide });
// Сеть: рисунок ячеек с прозрачными дырами. Вблизи видна сетка, издали дыры сливаются и сеть читается пятном цвета
// (порог прозрачности ниже средней заполненности рисунка, поэтому на мелких уровнях текстуры сеть не исчезает).
const netTex = typeof document === 'undefined' ? null : canvasTex(64, 64, (g, w, h) => {
  g.clearRect(0, 0, w, h); g.strokeStyle = '#fff'; g.lineWidth = 5;
  for (let i = -64; i <= 128; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 64, 64); g.stroke(); g.beginPath(); g.moveTo(i, 64); g.lineTo(i + 64, 0); g.stroke(); }
}, { srgb: true });
const matNet = lit({ vertexColors: true, roughness: 0.95, envMapIntensity: 0.2, side: THREE.DoubleSide, map: netTex, alphaTest: 0.3 });
// огонь и угли: цвет ярче единицы, постобработка даёт вокруг них свечение
const matFlame = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(3.2, 1.25, 0.22) });
const matFlameCore = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(3.4, 2.7, 0.8) });
// вода омута: цвет и прозрачность по вершинам (край растворяется в воде острова), гладкая - блестит
const matWhirl = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 0.22, envMapIntensity: 0.7, depthWrite: false });

// какой материал у какой кучи: свои ключи здесь, остальные - текстуры построек из coded.js
const extra = { paint: matCoded, cloth: matCloth, net: matNet, ink: matInk };
function build(b, g = new THREE.Group()) {
  for (const k in b) if (b[k].length) g.add(M(merge(b[k]), extra[k] || mats[k], k !== 'net'));   // сеть тени не бросает: тень не знает про дыры
  return g;
}

// цвета ролей: флажок на стойке и всё, что должно узнаваться сверху
// Тест руками 5, В5: стойка лучников (кузня: луки и копья) - спокойный лесной зелёный, темнее и холоднее, чем у жнеца (коса).
// Было фиолетовым, как у сторожа. ARCHER_GREEN = false - как было
export const ARCHER_GREEN = true;
const ARCHER_HUE = ARCHER_GREEN ? 0x4a8656 : 0x8d5bc4;
export const ROLE_COLOR = { hammer: 0xc8402f, saw: 0xe8c230, net: 0x3b82c4, scythe: 0x5aa83a, sling: 0x8d5bc4, bow: ARCHER_HUE, spear: ARCHER_HUE };   // кузня (лук и копьё) - цвет сторожа
const WOOD = 0x9c6b3e, STEEL = 0xc4ced6, IRON = 0x5a5e66, STRAW = 0xdcb95a, EARTH = 0x6b4a2e, GRASS = 0x5f8f38;

// ---------------------------------------------------------------- помощники сборки

// брус или доска: коробка с развёрткой и лёгким шумом тона. sw кладёт волокна вдоль высоты.
const beam = (b, key, w, h, d, o, k = 1, sw = false) => put(b, key, xf(paint(boxUV(box(w, h, d), TILE, sw), W, tone(k, 0.2, 9, w * 31 + h * 17)), o));
// крашеная деталь без текстуры
const pt = (b, geo, hex, o, fn, key = 'paint') => put(b, key, xf(paint(geo, hex, fn), o || {}));
const mottle = (amp = 0.25, f = 22, s = 0) => (c, x, y, z) => c.multiplyScalar(1 - amp / 2 + noise3(x * f + s, y * f + s, z * f) * amp);

// Жердь или бревно от точки a до точки c. r - радиус у a, r2 - у c. ends: 1 - торец у c, 2 - оба торца.
// Торцы у текстурного дерева уходят в 'planks' (светлый срез), как у брёвен избы.
const _up = new THREE.Vector3(0, 1, 0), _dv = new THREE.Vector3(), _qq = new THREE.Quaternion();
function pole(b, key, a, c, r, { k = 1, r2 = r, seg = 6, ends = 0, hex = W, endHex = null } = {}) {
  _dv.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]); const len = _dv.length(), q = _qq.setFromUnitVectors(_up, _dv.normalize()).clone();
  const mx = (a[0] + c[0]) / 2, my = (a[1] + c[1]) / 2, mz = (a[2] + c[2]) / 2;
  const place = (g) => { g.applyQuaternion(q); g.translate(mx, my, mz); return g; };
  const flat = key === 'paint' || key === 'cloth';
  put(b, key, place(paint(cylUV(pipe(r2, r, len, seg), r, len), hex, tone(k, 0.22, 25, hsh(mx * 13.7 + mz * 7.1 + my * 3.3 + len) * 50))));
  const end = (top) => {
    const e = disc(top ? r2 : r, seg), u = e.attributes.uv, rr = top ? r2 : r;
    for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 0.1, u.getY(i) * 0.1);
    e.rotateX(top ? -PI / 2 : PI / 2); e.translate(0, top ? len / 2 : -len / 2, 0);
    put(b, flat ? key : 'planks', place(paint(e, endHex ?? hex, (col, x, y, z) => col.multiplyScalar((flat && endHex === null ? 1.3 : 1) * (0.75 + 0.35 * Math.min(1, Math.hypot(x, z) / rr))))));
  };
  if (ends >= 1) end(true); if (ends >= 2) end(false);
}

// Гранёная башня или шатёр: sides граней, каждая из strips досок своего тона. Грань смотрит ровно на +Z.
// r0, y0 - низ, r1, y1 - верх (r1 около нуля даёт остриё). Нормали плоские: грани читаются чётко.
function drum(r0, r1, y0, y1, { sides = 8, strips = 2, seed = 0, amp = 0.2, k = 1, tile = TILE } = {}) {
  const pos = [], col = [], st = PI * 2 / sides, at = (a, r, y) => [Math.sin(a) * r, y, Math.cos(a) * r];
  for (let s = 0; s < sides; s++) {
    const a0 = (s - 0.5) * st, a1 = (s + 0.5) * st, B0 = at(a0, r0, y0), B1 = at(a1, r0, y0), T0 = at(a0, r1, y1), T1 = at(a1, r1, y1);
    const mix = (P, Q, u) => [lerp(P[0], Q[0], u), lerp(P[1], Q[1], u), lerp(P[2], Q[2], u)];
    for (let j = 0; j < strips; j++) {
      const u0 = j / strips, u1 = (j + 1) / strips, q = [mix(B0, B1, u0), mix(B0, B1, u1), mix(T0, T1, u1), mix(T0, T1, u0)], c = k * (1 - amp / 2 + amp * hsh(seed + s * 7.3 + j * 1.7));
      for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...q[i]); col.push(c, c, c); }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals(); return boxUV(g, tile);
}

// Полотно между четырьмя углами A-B-C-D (A-B низ, D-C верх), nu на nv лоскутов. color(i, j) - цвет лоскута,
// sag(u, v) - прогиб [dx, dy, dz]. uv - сколько плиток текстуры на всё полотно (для сети).
const _col = new THREE.Color();
function sheet(A, B, C, D, nu, nv, { color = () => W, sag = null, uv = [1, 1] } = {}) {
  const pos = [], col = [], uvs = [];
  const P = (u, v) => { const o = [0, 1, 2].map((i) => lerp(lerp(A[i], B[i], u), lerp(D[i], C[i], u), v)); if (sag) { const s = sag(u, v); o[0] += s[0]; o[1] += s[1]; o[2] += s[2]; } return o; };
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const u0 = i / nu, u1 = (i + 1) / nu, v0 = j / nv, v1 = (j + 1) / nv, q = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]; _col.set(color(i, j));
    for (const n of [0, 1, 2, 0, 2, 3]) { pos.push(...P(q[n][0], q[n][1])); col.push(_col.r, _col.g, _col.b); uvs.push(q[n][0] * uv[0], q[n][1] * uv[1]); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals(); return g;
}

// скат из тёса, как у избы: доски идут вдоль ската (ось X плиты), тон меняется от доски к доске (ось Z плиты)
const slab = (b, slope, depth, o, seed, n = 8, th = 0.045) => put(b, 'planks', xf(planks(boxUV(box(slope, th, depth, 1, 1, n), 0.7, true), W, 'z', depth, n, seed, 0.16), o));
// стенка из досок толщиной th: n досок вдоль axis
const wallX = (b, key, w, h, o, seed, n = 5, th = 0.025) => put(b, key, xf(planks(boxUV(box(w, h, th, n, 1, 1), TILE, true), W, 'x', w, n, seed, 0.22), o));
const wallZ = (b, key, d, h, o, seed, n = 5, th = 0.025) => put(b, key, xf(planks(boxUV(box(th, h, d, 1, 1, n), TILE, true), W, 'z', d, n, seed, 0.22), o));
// камень-валун: приплюснутый шар с неровным тоном
const rock = (b, r, o, hex = 0x8d8a82, s = 0) => pt(b, sph(r, 6, 4), hex, o, mottle(0.3, 14, s));

// Рыбка длиной len вдоль Y: голова вниз, хвост вверх (так она висит на вешалах). Спинка темнее брюшка.
function fishGeo(len = 0.1, hex = 0x6f8798) {
  const body = xf(new THREE.OctahedronGeometry(1), { s: [len * 0.2, len * 0.42, len * 0.085] });
  const tail = new THREE.ConeGeometry(len * 0.17, len * 0.2, 3, 1, true); tail.rotateX(PI); xf(tail, { s: [1, 1, 0.3], p: [0, len * 0.46, 0] });
  return merge([paint(body, hex, (c, x) => c.multiplyScalar(x < -len * 0.05 ? 0.62 : x > len * 0.05 ? 1.12 : 0.9)), paint(tail, hex, (c) => c.multiplyScalar(0.7))]);
}

// ---------------------------------------------------------------- 1. поле

// Поле: борозды, вдоль них пучки колосьев, по краю низкий плетень с проходом спереди, в углу пугало.
// Колосья - два InstancedMesh (стебли и колоски) на всё поле: рост меняет высоту и цвет сразу у всех, без пересборки.
// userData.setGrowth(k) 0..1: 0 - пашня, дальше зелёные всходы, к 1 - высокие и золотые, с колосками.
// userData.setHarvested(true): стерня и снопы. userData.update(t): колосья качает ветер (необязательно).
export function field({ w = 2.4, d = 1.8, seed = 1, growth = 0, harvested = false, scarecrow = true, fence = true } = {}) {
  const rnd = mulberry32(seed * 53 + 3), R = (a, b) => a + (b - a) * rnd(), g = new THREE.Group(), b = bucket();
  const rows = Math.max(3, Math.round(d / 0.2)), step = d / rows;
  // пашня: плита и гребни борозд (треугольный вал вдоль X), верх вала суше и светлее
  pt(b, box(w, 0.03, d), 0x4f3520, { p: [0, 0.015, 0] }, mottle(0.2, 6, seed));
  const pos = [], nx = 4;
  for (let r = 0; r < rows; r++) {
    const zc = -d / 2 + (r + 0.5) * step, hw = step * 0.44, x0 = -w / 2 + 0.03, L = w - 0.06;
    for (let i = 0; i < nx; i++) {
      const xa = x0 + L * i / nx, xb = x0 + L * (i + 1) / nx, ya = 0.03 + 0.055 * (0.8 + 0.4 * hsh(r * 9.1 + i + seed)), yb = 0.03 + 0.055 * (0.8 + 0.4 * hsh(r * 9.1 + i + 1 + seed));
      pos.push(xa, 0.03, zc + hw, xb, 0.03, zc + hw, xb, yb, zc, xa, 0.03, zc + hw, xb, yb, zc, xa, ya, zc);   // скат к нам
      pos.push(xb, 0.03, zc - hw, xa, 0.03, zc - hw, xa, ya, zc, xb, 0.03, zc - hw, xa, ya, zc, xb, yb, zc);   // скат от нас
    }
  }
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); rg.computeVertexNormals();
  pt(b, rg, 0x6a4729, null, (c, x, y, z) => c.multiplyScalar((0.72 + 5.5 * (y - 0.03)) * (0.9 + noise3(x * 9 + seed, 0, z * 9) * 0.2)));
  if (fence) {   // плетень: колышки и две жерди, спереди посередине проход
    const fh = 0.17, gap = 0.5, ring = [];
    const side = (ax, az, bx, bz) => { const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 0.3)); for (let i = 0; i <= n; i++) ring.push([lerp(ax, bx, i / n), lerp(az, bz, i / n)]); for (const y of [0.07, 0.135]) pole(b, 'logs', [ax, y, az], [bx, y + R(-0.01, 0.01), bz], 0.011, { seg: 4 }); };
    const X = w / 2 + 0.05, Z = d / 2 + 0.05;
    side(-X, -Z, X, -Z); side(-X, -Z, -X, Z); side(X, -Z, X, Z); side(-X, Z, -gap / 2, Z); side(gap / 2, Z, X, Z);
    for (const [x, z] of ring) pole(b, 'frame', [x, 0, z], [x + R(-0.012, 0.012), fh * R(0.9, 1.15), z + R(-0.012, 0.012)], 0.016, { seg: 4, r2: 0.012 });
  }
  if (scarecrow) {   // пугало: крест из жердей, рубаха, голова-мешок и шляпа
    const sx = -w / 2 + 0.35, sz = -d / 2 + 0.3, sb = bucket();
    pole(sb, 'frame', [0, 0, 0], [0, 0.62, 0], 0.016, { seg: 4 }); pole(sb, 'frame', [-0.2, 0.43, 0], [0.2, 0.45, 0], 0.013, { seg: 4 });
    pt(sb, box(0.2, 0.2, 0.05), 0xb5483a, { p: [0, 0.36, 0] }, (c, x, y) => { if (y < 0.3 && x > 0.02) c.set(0xd9a441); }, 'cloth');
    pt(sb, sph(0.06, 6, 4), 0xd9c9a0, { p: [0, 0.54, 0] }, mottle(0.2, 30));
    pt(sb, new THREE.ConeGeometry(0.1, 0.09, 7), STRAW, { p: [0, 0.615, 0] }, mottle(0.2, 30));
    pour(b, moveAll(sb, { p: [sx, 0, sz], r: [0, 0.5, 0.06] }));
  }
  build(b, g);
  // пучок: три стебля-былинки веером и по колоску на каждом. Геометрия одна, по полю её разносят матрицы экземпляров.
  const TH = 0.3, stalkParts = [], earParts = [];
  for (let i = 0; i < 3; i++) {
    const a = i / 3 * PI * 2 + 0.4, lean = 0.24, o = { r: [Math.cos(a) * lean, 0, Math.sin(a) * lean] };
    const st = new THREE.ConeGeometry(0.016, TH, 3, 1, true); st.translate(0, TH / 2, 0);
    stalkParts.push(xf(paint(st, W, (c, x, y) => c.multiplyScalar(0.62 + 0.5 * y / TH)), o));
    const ear = new THREE.ConeGeometry(0.03, 0.1, 3, 1, true); ear.translate(0, TH - 0.01, 0);   // колосок: толстый, чтобы сверху поле читалось зерном
    earParts.push(xf(paint(ear, W, (c, x, y) => c.multiplyScalar(0.8 + 0.3 * (y - TH + 0.06) / 0.1)), o));
  }
  const per = Math.max(2, Math.min(Math.floor((w - 0.2) / 0.18), Math.floor(108 / rows))), n = rows * per;
  const stalkMat = lit({ vertexColors: true, roughness: 0.9, envMapIntensity: 0.3, side: THREE.DoubleSide }), earMat = lit({ vertexColors: true, roughness: 0.85, envMapIntensity: 0.3, side: THREE.DoubleSide });
  const stalks = new THREE.InstancedMesh(merge(stalkParts), stalkMat, n), ears = new THREE.InstancedMesh(merge(earParts), earMat, n);
  // Валок на каждой гряде: сплошная масса стеблей с неровным верхом. Пучков на густое поле не хватит по бюджету,
  // а валок закрывает просветы: издали гряда читается плотной полосой, пучки дают ей живой край.
  const hp = [], HH = 0.17, hx = 6;
  for (let r = 0; r < rows; r++) {
    const zc = -d / 2 + (r + 0.5) * step, hw = step * 0.22, x0 = -w / 2 + 0.08, L = w - 0.16, top = (i) => HH * (0.78 + 0.34 * hsh(r * 5.3 + i * 1.7 + seed));
    for (let i = 0; i < hx; i++) {
      const xa = x0 + L * i / hx, xb = x0 + L * (i + 1) / hx, ya = top(i), yb = top(i + 1), t = hw * 0.55;
      hp.push(xa, 0, zc + hw, xb, 0, zc + hw, xb, yb, zc + t, xa, 0, zc + hw, xb, yb, zc + t, xa, ya, zc + t);
      hp.push(xb, 0, zc - hw, xa, 0, zc - hw, xa, ya, zc - t, xb, 0, zc - hw, xa, ya, zc - t, xb, yb, zc - t);
      hp.push(xa, ya, zc + t, xb, yb, zc + t, xb, yb, zc - t, xa, ya, zc + t, xb, yb, zc - t, xa, ya, zc - t);
    }
  }
  const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3)); hg.computeVertexNormals();
  const hedge = M(paint(hg, W, (c, x, y, z) => c.multiplyScalar((0.4 + 1.9 * y) * (0.82 + noise3(x * 8 + seed, 0, z * 8) * 0.24))), stalkMat); hedge.position.y = 0.07;
  const dummy = new THREE.Object3D(), tint = new THREE.Color(); let k = 0;
  for (let r = 0; r < rows; r++) for (let i = 0; i < per; i++, k++) {
    dummy.position.set(-w / 2 + 0.12 + (w - 0.24) * (i + 0.5) / per + R(-0.03, 0.03), 0.07, -d / 2 + (r + 0.5) * step + R(-0.025, 0.025));
    dummy.rotation.set(R(-0.08, 0.08), R(0, 6.28), R(-0.08, 0.08)); const s = R(0.85, 1.15); dummy.scale.set(s, s * R(0.85, 1.12), s); dummy.updateMatrix();
    stalks.setMatrixAt(k, dummy.matrix); ears.setMatrixAt(k, dummy.matrix);
    tint.setScalar(R(0.84, 1.1)); stalks.setColorAt(k, tint); ears.setColorAt(k, tint);
  }
  const crops = new THREE.Group(); crops.add(hedge, stalks, ears); g.add(crops);
  for (const m of [stalks, ears]) { m.castShadow = true; m.receiveShadow = true; m.computeBoundingSphere(); }
  // снопы: видны только на убранном поле
  const shb = bucket();
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * w * 0.22 + R(-0.1, 0.1), z = R(-d * 0.3, d * 0.3), o = { p: [x, 0.05, z], r: [R(-0.1, 0.1), R(0, 6), R(-0.1, 0.1)] };
    pt(shb, pipe(0.032, 0.075, 0.17, 6), STRAW, { ...o, p: [x, 0.135, z] }, mottle(0.25, 40, i));
    pt(shb, new THREE.ConeGeometry(0.085, 0.15, 6).rotateX(PI), 0xe9c768, { ...o, p: [x, 0.295, z] }, mottle(0.25, 40, i));
  }
  const sheaves = build(shb); g.add(sheaves);
  const cGreen = new THREE.Color(0x5fae3c), cGold = new THREE.Color(0xc9982f), cEar0 = new THREE.Color(0xa9c452), cEar1 = new THREE.Color(0xeebb45), cStub = new THREE.Color(0xcfae62);
  let grow = growth, cut = harvested;
  function apply() {
    sheaves.visible = cut; crops.visible = cut || grow > 0.02;
    if (cut) { crops.scale.y = 0.1; stalkMat.color.copy(cStub); ears.visible = false; return; }
    crops.scale.y = 0.14 + 0.86 * smooth(0, 0.85, grow);
    stalkMat.color.lerpColors(cGreen, cGold, smooth(0.55, 1, grow)); earMat.color.lerpColors(cEar0, cEar1, smooth(0.55, 0.95, grow)); ears.visible = grow > 0.45;
  }
  g.userData.setGrowth = (v) => { grow = clamp(v); apply(); };
  g.userData.setHarvested = (v) => { cut = !!v; apply(); };
  g.userData.update = (t) => { const a = cut ? 0 : 0.045 * grow; crops.rotation.z = Math.sin(t * 1.3 + seed) * a; crops.rotation.x = Math.sin(t * 0.9 + seed * 2) * a * 0.6; };
  g.userData.size = { w, d };
  apply();
  return g;
}

// ---------------------------------------------------------------- 2. мельница

// Ветряная мельница: восьмигранное каменное основание, сужающаяся башня из тёса с угловыми стойками, шатёр с полицей,
// вал с четырьмя решётчатыми крыльями на +Z, сзади "воротило" - жердь, которой шатёр поворачивают к ветру.
// progress 0..1: камень растёт (до 0.3), стойки и обшивка (до 0.6), стропила шатра (до 0.8), шатёр, дверь и окно, на 1 - крылья.
// userData.update(t) крутит крылья; userData.rotor - их группа, если нужна своя скорость.
export function mill({ progress = 1, seed = 2 } = {}) {
  const p = progress, b = bucket(), g = new THREE.Group(), ca = Math.cos(PI / 8);
  const bH = 0.5, R0 = 0.6, R1 = 0.55, tY = 1.6, tR0 = 0.5, tR1 = 0.34, apex = 2.32, hubY = 1.36, hubZ = 0.64;
  const kb = clamp(p / 0.28, 0.2, 1), topR = lerp(R0, R1, kb), topY = bH * kb;
  put(b, 'stonebase', drum(R0, topR, 0, topY, { strips: 2, seed, amp: 0.22, k: 1.05, tile: 0.45 }));
  put(b, 'stonebase', xf(paint(boxUV(new THREE.CylinderGeometry(topR, topR, 0.02, 8).rotateY(PI / 8), 0.45), W, tone(0.85, 0.2, 9)), { p: [0, topY - 0.01, 0] }));
  if (p < 0.3) for (let i = 0; i < 5; i++) rock(b, 0.07, { p: [0.85 + (i % 3) * 0.12, 0.04 + (i > 2 ? 0.07 : 0), 0.25 + (i % 2) * 0.1 + (i > 2 ? 0.05 : 0)], s: [1, 0.7, 0.9] }, 0xb0aaa0, i);
  if (p < 1) for (let i = 0; i < 4; i++) beam(b, 'planks', 0.7, 0.03, 0.09, { p: [-0.95, 0.02 + (i >> 1) * 0.035, -0.1 + (i % 2) * 0.1 + (i >> 1) * 0.04], r: [0, 1.5 + i * 0.05, 0] }, 1 + (i % 2) * 0.1);   // доски ждут своей очереди
  const rAt = (y) => lerp(tR0, tR1, (y - bH) / (tY - bH));
  if (p >= 0.3) {
    const kw = clamp((p - 0.3) / 0.3), wy = lerp(bH, tY, kw);
    for (let s = 0; s < 8; s++) { const a = (s + 0.5) * PI / 4; pole(b, 'frame', [Math.sin(a) * tR0, bH, Math.cos(a) * tR0], [Math.sin(a) * tR1, tY + 0.02, Math.cos(a) * tR1], 0.03, { seg: 4, k: 0.95 }); }
    if (kw > 0.05) put(b, 'planks', drum(tR0 - 0.012, rAt(wy) - 0.012, bH, wy, { strips: 3, seed: seed + 5, amp: 0.2, k: 0.96 }));
    put(b, 'logs', drum(R1 + 0.035, R1 + 0.035, bH - 0.02, bH + 0.045, { strips: 1, seed, amp: 0.15 }));   // обвязка по камню
    if (kw >= 1) put(b, 'logs', drum(tR1 + 0.03, tR1 + 0.06, tY - 0.05, tY + 0.02, { strips: 1, seed: seed + 2, amp: 0.15 }));
    if (p < 0.8) {   // лестница строителей
      const lb = bucket(); for (const s of [-1, 1]) pole(lb, 'planks', [s * 0.09, 0, 0], [s * 0.09, 1.25, 0], 0.013, { seg: 4 });
      for (let i = 0; i < 6; i++) pole(lb, 'planks', [-0.09, 0.15 + i * 0.19, 0], [0.09, 0.15 + i * 0.19, 0], 0.01, { seg: 4 });
      pour(b, moveAll(lb, { p: [0.42, 0, 0.72], r: [-0.34, 0.5, 0] }));
    }
  }
  if (p >= 0.6 && p < 0.8) for (let s = 0; s < 8; s++) { const a = (s + 0.5) * PI / 4; pole(b, 'planks', [Math.sin(a) * 0.5, tY - 0.03, Math.cos(a) * 0.5], [0, apex, 0], 0.016, { seg: 4 }); }
  if (p >= 0.8) {
    // шатёр в два уклона: пологая полица внизу и крутой верх
    put(b, 'planks', drum(0.6, 0.37, tY - 0.06, tY + 0.2, { strips: 3, seed: seed + 9, amp: 0.16 }));
    put(b, 'planks', drum(0.37, 0.02, tY + 0.2, apex, { strips: 2, seed: seed + 13, amp: 0.16, k: 0.97 }));
    for (let s = 0; s < 8; s++) { const a = (s + 0.5) * PI / 4; pole(b, 'frame', [Math.sin(a) * 0.375, tY + 0.2, Math.cos(a) * 0.375], [0, apex + 0.01, 0], 0.014, { seg: 4, r2: 0.008, k: 1.15 }); }
    // дверь в каменном основании: тот же набор, что у избы - створка, косяки, светлая притолока, каменная ступень
    const zf = R0 * ca - 0.012, dh = 0.44, dw = 0.26;
    put(b, 'door', xf(planks(boxUV(box(dw, dh, 0.03, 3, 1, 1)), W, 'x', dw, 3, seed, 0.16), { p: [0, dh / 2 + 0.02, zf] }));
    for (const s of [-1, 1]) beam(b, 'frame', 0.04, dh + 0.04, 0.09, { p: [s * (dw / 2 + 0.02), dh / 2 + 0.02, zf - 0.02] }, 0.9, true);
    beam(b, 'frame', dw + 0.12, 0.045, 0.1, { p: [0, dh + 0.045, zf - 0.02] }, 1.3);
    pt(b, box(0.022, 0.05, 0.022), 0x4a4640, { p: [dw * 0.32, dh * 0.5, zf + 0.022] }, null, 'metal');
    put(b, 'stonebase', xf(paint(boxUV(box(dw + 0.16, 0.05, 0.2), 0.45), W, tone(1.05, 0.2, 9)), { p: [0, 0.025, zf + 0.09] }));
    // окошко со ставнями на передней грани, наклонено вместе со стеной
    const wy = 0.92, lean = Math.atan2((tR0 - tR1) * ca, tY - bH);
    pour(b, moveAll(windowParts(0.13, 0.17, 0.05), { p: [0, wy, rAt(wy) * ca - 0.01], r: [-lean, 0, 0] }));
  }
  build(b, g);
  let rotor = null;
  if (p >= 1) {
    const tb = bucket();
    pt(tb, sph(0.04, 6, 4), 0xe2b53c, { p: [0, apex + 0.17, 0] }); pole(tb, 'frame', [0, apex - 0.03, 0], [0, apex + 0.15, 0], 0.012, { seg: 4 });
    put(tb, 'cloth', sheet([0.01, apex + 0.02, 0], [0.2, apex + 0.07, 0], [0.2, apex + 0.07, 0], [0.01, apex + 0.12, 0], 2, 1, { color: () => 0xc8402f }));   // вымпел на шпиле
    pole(tb, 'logs', [0, hubY, 0.2], [0, hubY, hubZ + 0.03], 0.045, { seg: 6 });   // вал
    // воротило: жердь от шатра к земле и два подкоса
    pole(tb, 'logs', [0, tY - 0.02, -0.34], [0, 0.06, -1.2], 0.03, { seg: 5, ends: 1 });
    for (const s of [-1, 1]) pole(tb, 'frame', [s * 0.24, tY - 0.02, -0.26], [0, 0.72, -0.82], 0.018, { seg: 4 });
    pole(tb, 'logs', [0, 0, -1.2], [0, 0.2, -1.2], 0.04, { seg: 5, ends: 1 });
    build(tb, g);
    // крылья: брус-мах, решётка из реек и парус на каждом. Вся четвёрка - одна группа, её и крутим.
    const rb = bucket(), L = 0.92;
    for (let i = 0; i < 4; i++) {
      const wb = bucket();
      beam(wb, 'logs', 0.04, L, 0.032, { p: [0, L / 2, 0] }, 1, true);
      beam(wb, 'frame', 0.016, 0.72, 0.016, { p: [0.215, 0.55, 0] }, 1.1, true);
      for (let j = 0; j < 5; j++) beam(wb, 'frame', 0.21, 0.016, 0.016, { p: [0.115, 0.21 + j * 0.17, 0] }, 1.1);
      put(wb, 'cloth', sheet([0.025, 0.2, -0.012], [0.21, 0.2, -0.012], [0.21, 0.89, -0.012], [0.025, 0.89, -0.012], 1, 4, { color: (u, v) => [0xeee4c8, 0xe3d6b4, 0xf3ead2, 0xe8dcbc][(v + i) % 4] }));
      pour(rb, moveAll(wb, { r: [0, 0, i * PI / 2] }));
    }
    beam(rb, 'logs', 0.1, 0.1, 0.07, { r: [0, 0, PI / 4] }, 0.9);
    rotor = build(rb); rotor.position.set(0, hubY, hubZ); g.add(rotor);
  }
  g.userData.rotor = rotor;
  g.userData.update = (t, speed = 0.8) => { if (rotor) rotor.rotation.z = -t * speed; };
  g.userData.height = apex + 0.2; g.userData.footprint = { w: 1.3, d: 2.0 };
  return g;
}

// ---------------------------------------------------------------- 3. лесопилка

// Лесопилка: односкатный навес на четырёх столбах (скат падает назад, перед открыт), под ним штабель брёвен торцами
// к нам и стопка досок, перед навесом козлы с бревном, двуручная пила в пропиле, куча опилок, колода с топором.
// progress: столбы и подвезённые брёвна (до 0.3), обвязка и подкосы (до 0.55), стропила (до 0.8), кровля, на 1 - козлы, пила, доски.
export function sawmill({ progress = 1, seed = 4 } = {}) {
  const p = progress, b = bucket(), hf = 1.06, hb = 0.72, zf = 0.1, zb = -0.66, px = 0.82, ang = Math.atan2(hf - hb, zf - zb);
  const kp = clamp(p / 0.3, 0.3, 1);
  for (const sx of [-1, 1]) for (const [z, h] of [[zf, hf], [zb, hb]]) {
    pole(b, 'logs', [sx * px, 0, z], [sx * px, h * kp, z], 0.048, { r2: 0.042, ends: p < 0.3 ? 1 : 0 });
    put(b, 'stonebase', xf(paint(boxUV(box(0.17, 0.045, 0.17), 0.45), W, tone(1.05, 0.2, 9)), { p: [sx * px, 0.022, z] }));
  }
  // штабель брёвен пирамидой: привезён с самого начала стройки
  const lr = 0.078, lx = -0.36;
  [[-1, 0], [0, 0], [1, 0], [-0.5, 1], [0.5, 1], [0, 2]].forEach(([i, j], n) => pole(b, 'logs', [lx + i * lr * 2.04, lr + 0.03 + j * lr * 1.76, -0.62 + hsh(n + seed) * 0.05], [lx + i * lr * 2.04, lr + 0.03 + j * lr * 1.76, -0.02 + hsh(n * 3 + seed) * 0.06], lr, { seg: 7, ends: 2, k: 0.9 + hsh(n * 5.1 + seed) * 0.25 }));
  for (const z of [-0.5, -0.14]) beam(b, 'frame', 0.56, 0.03, 0.05, { p: [lx, 0.015, z] }, 0.8);
  for (const s of [-1, 1]) pole(b, 'frame', [lx + s * 0.27, 0, -0.32], [lx + s * 0.27, 0.3, -0.32], 0.018, { seg: 4 });
  if (p >= 0.3) {
    for (const [z, h] of [[zf, hf], [zb, hb]]) pole(b, 'logs', [-px - 0.14, h + 0.035, z], [px + 0.14, h + 0.035, z], 0.04, { ends: 2 });
    for (const sx of [-1, 1]) { pole(b, 'frame', [sx * px, hf - 0.3, zf], [sx * (px - 0.28), hf, zf], 0.02, { seg: 4 }); pole(b, 'frame', [sx * px, hb + 0.02, zb], [sx * px, hf + 0.02, zf], 0.03, { seg: 4 }); }
  }
  const z0 = zb - 0.2, z1 = zf + 0.24, y0 = hb + 0.075 - 0.2 * Math.tan(ang), y1 = hf + 0.075 + 0.24 * Math.tan(ang), sl = Math.hypot(z1 - z0, y1 - y0);
  if (p >= 0.55 && p < 0.8) for (const x of [-0.55, 0, 0.55]) pole(b, 'planks', [x, y0, z0], [x, y1, z1], 0.018, { seg: 4 });
  if (p >= 0.8) {
    slab(b, sl, px * 2 + 0.36, { p: [0, (y0 + y1) / 2 + 0.03, (z0 + z1) / 2], r: [0, -PI / 2, ang] }, seed + 3, 10);
    for (const sx of [-1, 1]) beam(b, 'frame', sl, 0.065, 0.025, { p: [sx * (px + 0.175), (y0 + y1) / 2 + 0.005, (z0 + z1) / 2], r: [0, -PI / 2, ang] }, 1.1);   // причелины, как у избы
    beam(b, 'frame', px * 2 + 0.36, 0.06, 0.025, { p: [0, y1 + 0.012, z1 + 0.005] }, 1.25);
  }
  if (p >= 1) {
    // Тест руками 3, п.7 (исполнитель В): лесоруб колет дрова топором, а не пилит. Перед ним (место работы 0.08, 0.9) - колода
    // с чуркой; козлы с бревном короче и сдвинуты влево, пила на них - в масштабе жителя (полотно 0.36, было 0.66).
    // Прежние козлы поперёк перед навесом и большая пила - SAW_OLD = true
    const SAW_OLD = false, ly = 0.437, lr2 = 0.085;
    if (SAW_OLD) {
      const tz = 0.52;
      for (const x of [-0.42, 0.48]) { for (const s of [-1, 1]) pole(b, 'frame', [x, 0, tz - s * 0.2], [x, 0.47, tz + s * 0.12], 0.024, { seg: 5, ends: 1 }); }
      pole(b, 'frame', [-0.42, 0.14, tz - 0.11], [0.48, 0.14, tz - 0.11], 0.016, { seg: 4 }); pole(b, 'frame', [-0.42, 0.14, tz + 0.11], [0.48, 0.14, tz + 0.11], 0.016, { seg: 4 });
      pole(b, 'logs', [-0.78, ly, tz], [0.74, ly, tz], lr2, { seg: 8, ends: 2 });
      const sb = bucket();
      pt(sb, box(0.012, 0.1, 0.66), STEEL, { p: [0, 0, 0] }, (c, x, y) => c.multiplyScalar(y < -0.03 ? 0.7 : 1));
      for (const s of [-1, 1]) pole(sb, 'frame', [0, -0.03, s * 0.33], [0, 0.13, s * 0.33], 0.016, { seg: 5, ends: 1 });
      pour(b, moveAll(sb, { p: [0.08, ly + 0.045, tz], r: [0.32, 0, 0] }));
      pt(b, new THREE.ConeGeometry(0.2, 0.08, 7), 0xe6cd92, { p: [0.08, 0.04, tz + 0.03], s: [1, 1, 0.8] }, mottle(0.15, 30));   // опилки
    } else {
      // козлы короче и левее: бревно от -0.85 до -0.17, справа от него свободно место для колоды
      const tz = 0.52;
      for (const x of [-0.72, -0.3]) { for (const s of [-1, 1]) pole(b, 'frame', [x, 0, tz - s * 0.2], [x, 0.47, tz + s * 0.12], 0.024, { seg: 5, ends: 1 }); }
      for (const s of [-1, 1]) pole(b, 'frame', [-0.72, 0.14, tz + s * 0.11], [-0.3, 0.14, tz + s * 0.11], 0.016, { seg: 4 });
      pole(b, 'logs', [-0.88, ly, tz], [-0.17, ly, tz], lr2, { seg: 8, ends: 2 });
      // лучковая пила в пропиле поперёк бревна: полотно 0.36 x 0.05, две ручки
      const sb = bucket();
      pt(sb, box(0.008, 0.05, 0.36), STEEL, { p: [0, 0, 0] }, (c, x, y) => c.multiplyScalar(y < -0.012 ? 0.7 : 1));
      for (const s of [-1, 1]) pole(sb, 'frame', [0, -0.015, s * 0.18], [0, 0.06, s * 0.18], 0.011, { seg: 5, ends: 1 });
      pour(b, moveAll(sb, { p: [-0.5, ly + 0.06, tz], r: [0.28, 0, 0] }));
      pt(b, new THREE.ConeGeometry(0.13, 0.05, 7), 0xe6cd92, { p: [-0.5, 0.025, tz + 0.03], s: [1, 1, 0.8] }, mottle(0.15, 30));   // опилки
      // колода перед лесорубом и чурка на ней; рядом колотые поленья и щепа
      pole(b, 'logs', [0.06, 0, 0.6], [0.06, 0.15, 0.6], 0.085, { seg: 8, ends: 1 });
      pole(b, 'logs', [0.06, 0.15, 0.6], [0.06, 0.24, 0.6], 0.045, { seg: 7, ends: 1 });
      [[0.42, 0.72, 0.3], [0.5, 0.62, 1.4], [0.47, 0.8, 2.2], [0.56, 0.71, 0.9], [0.49, 0.7, 2.8]].forEach(([x, z, a], n) => pole(b, 'logs', [x - Math.cos(a) * 0.06, 0.03 + (n > 2 ? 0.045 : 0), z - Math.sin(a) * 0.06], [x + Math.cos(a) * 0.06, 0.03 + (n > 2 ? 0.045 : 0), z + Math.sin(a) * 0.06], 0.028, { seg: 3, ends: 2 }));
      pt(b, new THREE.ConeGeometry(0.12, 0.025, 7), 0xd8b47a, { p: [0.18, 0.012, 0.7], s: [1, 1, 0.8] }, mottle(0.2, 30));   // щепа
    }
    // стопка досок под навесом: три ряда на прокладках
    for (let j = 0; j < 3; j++) { for (let i = 0; i < 3; i++) beam(b, 'planks', 0.74, 0.028, 0.115, { p: [0.4 + hsh(j * 3 + i + seed) * 0.05, 0.05 + j * 0.052, -0.42 + i * 0.125] }, 1.02 + hsh(i * 7 + j) * 0.16); if (j < 2) for (const sx of [-1, 1]) beam(b, 'frame', 0.03, 0.022, 0.38, { p: [0.4 + sx * 0.26, 0.076 + j * 0.052, -0.3] }, 0.8); }
    for (const sx of [-1, 1]) beam(b, 'frame', 0.04, 0.035, 0.4, { p: [0.4 + sx * 0.26, 0.018, -0.3] }, 0.8);
    // колода и топор (п.7: топор теперь в руках у лесоруба - на старой колоде его нет)
    pole(b, 'logs', [1.12, 0, 0.5], [1.12, 0.17, 0.5], 0.1, { seg: 8, ends: 1 });
    if (SAW_OLD) { const ab = bucket(); pole(ab, 'frame', [0, 0, 0], [0, 0.26, 0], 0.012, { seg: 4 }); pt(ab, box(0.09, 0.055, 0.016), IRON, { p: [0.035, 0.035, 0] }, (c, x) => { if (x > 0.06) c.set(STEEL); });
    pour(b, moveAll(ab, { p: [1.1, 0.14, 0.5], r: [0, 0.6, 0.5] })); }
  }
  const g = build(b);
  g.userData.height = hf + 0.3; g.userData.footprint = { w: 2.4, d: 1.7 };
  g.userData.work = { x: 0.08, y: 0, z: 0.9 };   // где встать лесорубу: перед колодой (было - перед козлами)
  return g;
}

// ---------------------------------------------------------------- 3б. мастерские: плотницкая и кузня (пункт 27 теста руками 2)

// Мастерская не похожа на жилую избу: передней стены нет, видно рабочее место внутри; крыша односкатная - высокая
// над входом (+Z), низкая сзади, вода стекает назад. Сзади и с боков - стены из досок на столбах, внизу - каменные пяты.
// Плотницкая: верстак с доской и рубанком, козлы с бревном, доски у задней стены, на стене пила и молоток.
// Кузня: внутри точило, бочка для закалки, клещи и молоты на стене; сам горн (econ.js forge) стоит справа под
// пристроенным навесом из того же тёса. kind: 'carpentry' | 'smithy'. progress 0..1 - стройка, как у избы.
// Ширина 1.5 и глубина 1.2 - тот же след, что у избы в 0.85 (econ.js makeView), фасад на +Z.
function workshopParts({ kind = 'carpentry', progress = 1, seed = 3 } = {}) {
  const p = progress, b = bucket(), px = 0.72, zf = 0.55, zb = -0.55, hf = 1.0, hb = 0.66, ang = Math.atan2(hf - hb, zf - zb);
  const kp = clamp(p / 0.3, 0.25, 1);
  // столбы и каменные пяты
  for (const sx of [-1, 1]) for (const [z, h] of [[zf, hf], [zb, hb]]) {
    pole(b, 'logs', [sx * px, 0, z], [sx * px, h * kp, z], 0.05, { r2: 0.044, ends: p < 0.3 ? 1 : 0 });
    put(b, 'stonebase', xf(paint(boxUV(box(0.17, 0.05, 0.17), 0.45), W, tone(1.05, 0.2, 9)), { p: [sx * px, 0.025, z] }));
  }
  // настил пола: утоптанная земля с опилками / окалиной
  pt(b, disc(0.7, 10).rotateX(-PI / 2), kind === 'smithy' ? 0x6e6156 : 0x8a6a46, { p: [0, 0.006, 0], s: [1.05, 1, 0.82] }, mottle(0.3, 9, seed));
  // стены: сзади во всю ширину, по бокам - до середины глубины снизу и под скат сверху
  if (p >= 0.3) {
    const wh = (p >= 0.55 ? hb : hb * 0.5);
    wallX(b, 'logs', px * 2, wh, { p: [0, wh / 2, zb - 0.01] }, seed, 7, 0.035);
    for (const sx of [-1, 1]) {
      const sh = p >= 0.55 ? hb : hb * 0.5;
      wallZ(b, 'logs', zf - zb, sh, { p: [sx * px, sh / 2, 0] }, seed + sx, 6, 0.035);
      // треугольник под скатом: доски по высоте от hb (сзади) до hf (спереди)
      if (p >= 0.7) for (let i = 0; i < 6; i++) { const z0 = zb + (zf - zb) * i / 6, z1 = zb + (zf - zb) * (i + 1) / 6, h = hb + (hf - hb) * ((i + 0.5) / 6) - hb; if (h > 0.02) beam(b, 'planks', 0.03, h, (z1 - z0) * 0.96, { p: [sx * px, hb + h / 2, (z0 + z1) / 2] }, 0.95 + hsh(i + sx + seed) * 0.15); }
    }
    for (const [z, h] of [[zf, hf], [zb, hb]]) pole(b, 'logs', [-px - 0.12, h + 0.035, z], [px + 0.12, h + 0.035, z], 0.042, { ends: 2 });   // прогоны
  }
  // односкатная крыша: тёс от переднего прогона к заднему, свес сзади больше - вода уходит за стену
  const z0 = zb - 0.26, z1 = zf + 0.2, y0 = hb + 0.08 - 0.26 * Math.tan(ang), y1 = hf + 0.08 + 0.2 * Math.tan(ang), sl = Math.hypot(z1 - z0, y1 - y0);
  if (p >= 0.7 && p < 0.9) for (const x of [-0.5, 0, 0.5]) pole(b, 'planks', [x, y0, z0], [x, y1, z1], 0.018, { seg: 4 });
  if (p >= 0.9) {
    slab(b, sl, px * 2 + 0.34, { p: [0, (y0 + y1) / 2 + 0.03, (z0 + z1) / 2], r: [0, -PI / 2, ang] }, seed + 3, 10);
    for (const sx of [-1, 1]) beam(b, 'frame', sl, 0.065, 0.025, { p: [sx * (px + 0.17), (y0 + y1) / 2 + 0.005, (z0 + z1) / 2], r: [0, -PI / 2, ang] }, 1.1);
    beam(b, 'frame', px * 2 + 0.34, 0.06, 0.025, { p: [0, y1 + 0.012, z1 + 0.005] }, 1.25);
    // жёлоб сзади - видно, куда уходит вода
    pole(b, 'frame', [-px - 0.17, y0 - 0.02, z0 - 0.02], [px + 0.17, y0 - 0.035, z0 - 0.02], 0.022, { seg: 5, ends: 2 });
  }
  if (p >= 1 && kind === 'carpentry') {
    // верстак: столешница из толстой доски на четырёх ногах, на нём доска и рубанок
    const by = 0.3, bz = 0.05;
    beam(b, 'planks', 0.78, 0.04, 0.24, { p: [0.02, by, bz] }, 1.15);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) beam(b, 'frame', 0.04, by - 0.02, 0.04, { p: [0.02 + sx * 0.33, (by - 0.02) / 2, bz + sz * 0.09] }, 0.85);
    beam(b, 'frame', 0.7, 0.03, 0.03, { p: [0.02, 0.1, bz] }, 0.8);
    beam(b, 'planks', 0.5, 0.018, 0.1, { p: [0.08, by + 0.03, bz + 0.02], r: [0, 0.08, 0] }, 1.3);
    pt(b, box(0.08, 0.035, 0.03), WOOD, { p: [-0.18, by + 0.04, bz - 0.04], r: [0, 0.3, 0] });
    pt(b, new THREE.ConeGeometry(0.09, 0.035, 7), 0xe6cd92, { p: [0.05, 0.018, bz + 0.2], s: [1.3, 1, 0.8] }, mottle(0.15, 30));   // стружка
    // козлы с бревном слева
    for (const x of [-0.6, -0.3]) for (const sg of [-1, 1]) pole(b, 'frame', [x, 0, -0.18 - sg * 0.1], [x, 0.24, -0.18 + sg * 0.06], 0.016, { seg: 4, ends: 1 });
    pole(b, 'logs', [-0.68, 0.24, -0.18], [-0.2, 0.24, -0.18], 0.05, { seg: 7, ends: 2 });
    // доски у задней стены
    for (let i = 0; i < 4; i++) beam(b, 'planks', 0.1, 0.6, 0.02, { p: [0.3 + i * 0.1, 0.3, zb + 0.06 + (i % 2) * 0.01], r: [-0.12, 0, 0] }, 1 + hsh(i + seed) * 0.2);
    // на стене: пила и молоток
    pt(b, box(0.32, 0.06, 0.006), STEEL, { p: [-0.25, 0.5, zb + 0.035] }, (c, x, y) => c.multiplyScalar(y < -0.02 ? 0.75 : 1), 'metal');
    beam(b, 'frame', 0.05, 0.08, 0.02, { p: [-0.07, 0.5, zb + 0.04] }, 0.9);
    pole(b, 'frame', [0.05, 0.4, zb + 0.04], [0.05, 0.56, zb + 0.04], 0.008, { seg: 4 }); pt(b, box(0.06, 0.025, 0.025), IRON, { p: [0.05, 0.57, zb + 0.045] }, null, 'metal');
  }
  if (p >= 1 && kind === 'smithy') {
    // точило: каменный круг на станине, бочка с водой для закалки, на стене клещи и молоты, ящик с углём
    for (const sg of [-1, 1]) beam(b, 'frame', 0.03, 0.22, 0.03, { p: [-0.45 + sg * 0.07, 0.11, 0.0] }, 0.85);
    pt(b, new THREE.CylinderGeometry(0.11, 0.11, 0.035, 12).rotateZ(PI / 2), 0x9a958c, { p: [-0.45, 0.24, 0.0] }, mottle(0.2, 20));
    pole(b, 'frame', [-0.56, 0.24, 0], [-0.34, 0.24, 0], 0.01, { seg: 4 });
    barrel(b, 0.3, -0.25, 0.11, 0.24, 0x2f4652);
    for (let i = 0; i < 3; i++) { const x = -0.3 + i * 0.16; pole(b, 'metal', [x, 0.36, zb + 0.04], [x + (i - 1) * 0.02, 0.56, zb + 0.04], 0.007, { seg: 4, hex: 0x5a5e66 }); }
    pt(b, box(0.07, 0.03, 0.03), IRON, { p: [-0.3, 0.57, zb + 0.045] }, null, 'metal');
    beam(b, 'door', 0.3, 0.12, 0.2, { p: [-0.42, 0.06, -0.33] }, 0.8);
    for (let i = 0; i < 6; i++) pt(b, sph(0.03, 5, 4), 0x1d1b1a, { p: [-0.5 + (i % 3) * 0.07, 0.13, -0.38 + (i >> 1 & 1) * 0.08] });
    // навес над горном справа: два столба и скат от стены вниз наружу
    const nx0 = px, nx1 = px + 0.95, nz0 = -0.15, nz1 = 0.92, hy0 = hb + 0.02, hy1 = 0.6;
    for (const z of [nz0, nz1]) { pole(b, 'logs', [nx1, 0, z], [nx1, hy1, z], 0.04, { r2: 0.036 }); put(b, 'stonebase', xf(paint(boxUV(box(0.13, 0.04, 0.13), 0.45), W, tone(1.05, 0.2, 9)), { p: [nx1, 0.02, z] })); }
    pole(b, 'logs', [nx1, hy1 + 0.03, nz0 - 0.08], [nx1, hy1 + 0.03, nz1 + 0.08], 0.035, { ends: 2 });
    pole(b, 'logs', [nx0 + 0.02, hy0, nz0], [nx1, hy1 + 0.03, nz0], 0.03, {}); pole(b, 'logs', [nx0 + 0.02, hy0, nz1 - 0.2], [nx1, hy1 + 0.03, nz1], 0.03, {});
    const na = Math.atan2(hy0 - hy1, nx1 - nx0), nl = Math.hypot(nx1 - nx0 + 0.12, hy0 - hy1);
    slab(b, nl, nz1 - nz0 + 0.24, { p: [(nx0 + nx1) / 2 + 0.06, (hy0 + hy1) / 2 + 0.06, (nz0 + nz1) / 2], r: [0, 0, -na] }, seed + 9, 8);
  }
  return b;
}
const shopCache = new Map();
export function workshop({ kind = 'carpentry', seed = 3 } = {}) {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body); g.userData.body = body;
  const STG = [0.2, 0.4, 0.7, 0.9, 1], v = seed % 2;
  const stages = STG.map((p) => { const key = kind + v + '|' + p; if (!shopCache.has(key)) shopCache.set(key, build(workshopParts({ kind, progress: p, seed: 3 + v * 5 }))); const m = shopCache.get(key).clone(); m.visible = false; body.add(m); return m; });
  stages[stages.length - 1].visible = true;
  g.userData.smoke = { x: 0, y: 1.1, z: 0 };
  g.userData.setStage = (kk) => { const n = kk <= 0 ? -1 : Math.min(stages.length - 1, Math.floor(kk * stages.length)); stages.forEach((m, i) => { m.visible = i === n; }); };
  return g;
}

// ---------------------------------------------------------------- 4. рыбацкий навес

// Бочка: клёпки из тёса с пузом, два железных обруча, сверху вода или улов.
function barrel(b, x, z, r = 0.12, h = 0.26, topHex = 0x3d6f86) {
  const body = new THREE.CylinderGeometry(r * 0.88, r * 0.88, h, 8, 2, true), q = body.attributes.position;
  for (let i = 0; i < q.count; i++) if (Math.abs(q.getY(i)) < 0.01) q.setXYZ(i, q.getX(i) * 1.14, 0, q.getZ(i) * 1.14);
  body.computeVertexNormals();
  put(b, 'door', xf(paint(cylUV(body, r, h), W, tone(1.0, 0.25, 30)), { p: [x, h / 2, z] }));
  for (const y of [0.24, 0.76]) pt(b, pipe(r * 0.97, r * 0.97, 0.022, 8), 0x4d4a48, { p: [x, h * y, z] }, null, 'metal');
  pt(b, disc(r * 0.84, 8).rotateX(-PI / 2), topHex, { p: [x, h - 0.025, z] });
}
// Лодка-плоскодонка длиной len: обшивка между пятью шпангоутами, две банки. Нос на +Z.
function boat(b, len = 0.62, wd = 0.26, h = 0.12, o = {}) {
  const pos = [], sec = [];
  for (let i = 0; i <= 4; i++) { const t = i / 4 * 2 - 1, k = 1 - 0.85 * Math.pow(Math.abs(t), 2.2) * (t > 0 ? 1 : 0.45), up = 0.05 * t * t; sec.push({ z: t * len / 2, pts: [[-wd / 2 * k, h + up], [-wd / 2 * k * 0.7, 0.012 + up * 0.8], [wd / 2 * k * 0.7, 0.012 + up * 0.8], [wd / 2 * k, h + up]] }); }
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
    const a = sec[i], c = sec[i + 1], q = [[a.pts[j][0], a.pts[j][1], a.z], [a.pts[j + 1][0], a.pts[j + 1][1], a.z], [c.pts[j + 1][0], c.pts[j + 1][1], c.z], [c.pts[j][0], c.pts[j][1], c.z]];
    for (const n of [0, 2, 1, 0, 3, 2]) pos.push(...q[n]);
  }
  const s0 = sec[0]; for (const n of [0, 1, 2, 0, 2, 3]) pos.push(s0.pts[n][0], s0.pts[n][1], s0.z);   // транец на корме
  const hull = new THREE.BufferGeometry(); hull.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); hull.computeVertexNormals();
  const hb = bucket(); put(hb, 'door', paint(boxUV(hull, 0.4), W, (c, x, y) => c.multiplyScalar(0.8 + 2.2 * y)));
  for (const z of [-0.12, 0.1]) beam(hb, 'planks', wd * 0.86, 0.014, 0.06, { p: [0, h * 0.8, z * len / 0.62] }, 1.1);
  pour(b, moveAll(hb, o));
}

// Рыбацкий навес: домик-сушильня без передней стены (в щипце висит резная рыба-вывеска), рядом вешала с вяленой рыбой
// и сеть на просушке, бочка, корзина с уловом, сзади мостки на сваях и лодка.
// Фасад смотрит на +Z (к деревне), ВОДА СЗАДИ, на -Z: мостки уходят от z = -0.55 до z = -1.65, сваи идут ниже земли до y = -0.4.
// progress: сваи и столбы (до 0.3), настил, стены и обвязка (до 0.55), стропила (до 0.8), кровля, на 1 - вешала, сеть, рыба, бочка, лодка.
export function fishery({ progress = 1, seed = 6 } = {}) {
  const p = progress, b = bucket(), cx = -0.52, cz = -0.1, w = 0.92, d = 0.74, wt = 0.58, rise = 0.36, ang = Math.atan2(rise, w / 2), ridge = wt + rise;
  const kp = clamp(p / 0.3, 0.3, 1), jx = 0.6;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) pole(b, 'logs', [cx + sx * w / 2, 0, cz + sz * d / 2], [cx + sx * w / 2, wt * kp, cz + sz * d / 2], 0.042, { ends: p < 0.3 ? 1 : 0 });
  for (const sx of [-1, 1]) [-0.62, -1.12, -1.6].forEach((z, i) => pole(b, 'logs', [jx + sx * 0.22, -0.4, z], [jx + sx * 0.22, lerp(-0.1, i === 2 ? 0.36 : 0.19, kp), z], 0.04, { ends: 1, k: 0.85 }));
  if (p >= 0.3) {
    put(b, 'planks', xf(planks(boxUV(box(0.5, 0.03, 1.14, 1, 1, 9), TILE), W, 'z', 1.14, 9, seed, 0.25), { p: [jx, 0.2, -1.1] }));   // настил мостков
    for (const sx of [-1, 1]) beam(b, 'frame', 0.035, 0.05, 1.14, { p: [jx + sx * 0.22, 0.165, -1.1] }, 0.85);
    wallX(b, 'frame', w, wt - 0.06, { p: [cx, (wt - 0.06) / 2 + 0.04, cz - d / 2] }, seed, 6);
    for (const sx of [-1, 1]) wallZ(b, 'frame', d, wt - 0.06, { p: [cx + sx * w / 2, (wt - 0.06) / 2 + 0.04, cz] }, seed + sx, 5);
    for (const sx of [-1, 1]) pole(b, 'logs', [cx + sx * w / 2, wt + 0.03, cz - d / 2 - 0.1], [cx + sx * w / 2, wt + 0.03, cz + d / 2 + 0.1], 0.036, { ends: 2 });
    for (const sz of [-1, 1]) pole(b, 'logs', [cx - w / 2 - 0.08, wt + 0.03, cz + sz * d / 2], [cx + w / 2 + 0.08, wt + 0.03, cz + sz * d / 2], 0.032, { ends: 2 });
  }
  const run = w / 2 + 0.14, slope = run / Math.cos(ang), midY = ridge + 0.06 - run / 2 * Math.tan(ang), depth = d + 0.3;
  if (p >= 0.55 && p < 0.8) for (const z of [cz - d / 2, cz, cz + d / 2]) for (const s of [-1, 1]) pole(b, 'planks', [cx + s * run, ridge + 0.07 - run * Math.tan(ang), z], [cx, ridge + 0.07, z], 0.017, { seg: 4 });
  if (p >= 0.8) {
    for (const s of [-1, 1]) slab(b, slope, depth, { p: [cx + s * run / 2, midY + 0.03, cz], r: [0, 0, -s * ang] }, seed + s * 11, 7);
    beam(b, 'logs', 0.06, 0.06, depth + 0.05, { p: [cx, ridge + 0.11, cz] });
    for (const sz of [-1, 1]) for (const s of [-1, 1]) beam(b, 'frame', slope, 0.06, 0.022, { p: [cx + s * run / 2, midY - 0.01, cz + sz * (depth / 2 - 0.004)], r: [0, 0, -s * ang] }, 1.1);
    // задний щипец зашит досками, передний открыт: в нём висит рыба-вывеска
    const gp = []; for (const [x0, x1] of [[-w / 2, 0], [0, w / 2]]) { const y = (x) => wt + 0.06 + rise * (1 - Math.abs(x) / (w / 2)); gp.push(x0, wt + 0.06, 0, x1, wt + 0.06, 0, x1, y(x1), 0, x0, wt + 0.06, 0, x1, y(x1), 0, x0, y(x0), 0); }
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3)); gg.computeVertexNormals();
    put(b, 'planks', xf(paint(boxUV(gg), W, tone(0.9, 0.15)), { p: [cx, 0, cz - d / 2] }));
    put(b, 'paint', xf(fishGeo(0.34, 0x4f8fc0), { p: [cx, wt + 0.17, cz + d / 2 + 0.03], r: [0, 0, PI / 2], s: [1, 1, 1.6] }));
    for (const s of [-1, 1]) pole(b, 'frame', [cx + s * 0.1, wt + 0.2, cz + d / 2 + 0.03], [cx + s * 0.1, wt + 0.33 - 0.1 * 0.8, cz + d / 2 + 0.03], 0.006, { seg: 3 });
  }
  if (p >= 1) {
    // вешала с рыбой: два столба с развилками и жердь, на ней рыба хвостами вверх
    const rack = (x0, x1, z, h) => { for (const x of [x0, x1]) { pole(b, 'frame', [x, 0, z], [x, h, z], 0.026, { seg: 5, r2: 0.02 }); for (const s of [-1, 1]) pole(b, 'frame', [x, h - 0.01, z], [x + s * 0.035, h + 0.07, z], 0.012, { seg: 4 }); } pole(b, 'logs', [x0 - 0.1, h + 0.012, z], [x1 + 0.1, h + 0.012, z], 0.016, { seg: 5, ends: 2 }); };
    rack(0.2, 1.02, 0.34, 0.66);
    for (let i = 0; i < 7; i++) { const len = 0.12 + hsh(i + seed) * 0.05; put(b, 'paint', xf(fishGeo(len, [0x6f8798, 0xa08a66, 0x7d93a0][i % 3]), { p: [0.27 + i * 0.113, 0.66 - len * 0.5, 0.34], r: [0, 0.4 + hsh(i * 3) * 0.8, (hsh(i * 5) - 0.5) * 0.2] })); }
    // сеть на просушке: с жерди до земли, по нижнему краю поплавки
    rack(0.22, 1.0, -0.3, 0.78);
    put(b, 'net', sheet([0.2, 0.02, 0.12], [1.02, 0.02, 0.12], [0.98, 0.79, -0.3], [0.24, 0.79, -0.3], 5, 3, { color: (i, j) => [0x8fc2b4, 0x7fb3a6, 0x9acbbb][(i + j) % 3], sag: (u, v) => [0, -0.07 * Math.sin(v * PI) * (0.7 + 0.3 * Math.sin(u * 9)), 0.04 * Math.sin(u * PI * 3) * Math.sin(v * PI)], uv: [9, 9] }));
    for (let i = 0; i < 5; i++) pt(b, box(0.035, 0.03, 0.035), i % 2 ? 0xc8402f : 0xe9dcc0, { p: [0.28 + i * 0.165, 0.035, 0.13], r: [0, i, 0] });
    barrel(b, cx - 0.12, cz + d / 2 + 0.26, 0.125, 0.27, 0x3d6f86);
    put(b, 'paint', xf(cargoGeo('fish').clone(), { p: [cx + 0.24, 0, cz + d / 2 + 0.3], s: 1.25, r: [0, 0.6, 0] }));
    boat(b, 0.66, 0.27, 0.12, { p: [jx - 0.52, -0.03, -1.22], r: [0.03, 0.25, 0.06] });
    pole(b, 'frame', [jx - 0.46, 0.13, -1.0], [jx - 0.3, 0.3, -1.52], 0.012, { seg: 4 });   // весло в лодке
  }
  const g = build(b);
  g.userData.height = ridge + 0.2; g.userData.footprint = { w: 2.3, d: 2.4 }; g.userData.waterSide = '-z';
  g.userData.work = { x: 0.6, y: 0.22, z: -1.5 };   // край мостков: здесь стоит рыбак
  return g;
}

// ---------------------------------------------------------------- 6. инструмент в руку

// Инструмент около 0.2 в длину. Начало координат - место хвата, рукоять идёт вдоль +Y, рабочая часть вверху,
// лезвие или зев смотрит на +X. Один меш, одна крашеная геометрия на вид: tool() можно звать сколько угодно раз.
const toolCache = {};
function toolGeo(kind) {
  if (toolCache[kind]) return toolCache[kind];
  const b = bucket(), stick = (a, c, r, hex = WOOD) => pole(b, 'paint', a, c, r, { hex, seg: 5, ends: 1 });
  if (kind === 'hammer') {   // молот-киянка: толстая рукоять и тяжёлая железная голова
    stick([0, -0.04, 0], [0, 0.15, 0], 0.011);
    pt(b, box(0.09, 0.052, 0.052), IRON, { p: [0, 0.15, 0] }, (c, x) => { if (Math.abs(x) > 0.03) c.multiplyScalar(1.5); });
  } else if (kind === 'saw') {   // ножовка: ручка-скоба и клин полотна, зубья по краю -X
    pt(b, box(0.05, 0.055, 0.018), WOOD, { p: [0, 0, 0] });
    const bl = box(0.062, 0.18, 0.005), q = bl.attributes.position; for (let i = 0; i < q.count; i++) if (q.getY(i) > 0) q.setX(i, q.getX(i) * 0.4 - 0.018);
    pt(b, bl, STEEL, { p: [0, 0.115, 0] }, (c, x) => { if (x < -0.022) c.multiplyScalar(0.6); });
  } else if (kind === 'net') {   // сачок: обруч на палке и мешок из сети
    stick([0, -0.04, 0], [0, 0.17, 0], 0.009);
    pt(b, new THREE.TorusGeometry(0.052, 0.007, 4, 8), 0x7a5230, { p: [0, 0.222, 0] });
    for (const sd of [1, -1]) { const bag = new THREE.ConeGeometry(0.05, 0.11, 6, 2, true).rotateX(-PI / 2); if (sd < 0) { bag.scale(-1, 1, 1); bag.computeVertexNormals(); }   // вторая копия вывернута: мешок виден и изнутри
      put(b, 'paint', xf(paintFaces(bag, 0x6fb5a4, (c, x, y, z) => c.multiplyScalar(Math.round(z * 60 + Math.atan2(y, x) * 2) % 2 ? 0.7 : 1.1)), { p: [0, 0.222, -0.055] })); }
  } else if (kind === 'scythe') {   // коса: длинное косовище с ручкой и изогнутое лезвие
    stick([0, -0.07, 0], [0.015, 0.2, 0], 0.009); stick([0.003, 0.02, 0], [0.003, 0.02, 0.04], 0.007);
    let x = 0.015, y = 0.2;
    for (let j = 0; j < 3; j++) { const a = -0.15 - j * 0.42, len = 0.062, w = 0.03 - j * 0.008, nx = x + Math.cos(a) * len, ny = y + Math.sin(a) * len; pt(b, box(len * 1.1, w, 0.005), STEEL, { p: [(x + nx) / 2, (y + ny) / 2, 0], r: [0, 0, a] }, (c, px, py) => { if (py < 0) c.multiplyScalar(1.15); }); x = nx; y = ny; }
  } else if (kind === 'bow') {   // лук: два изогнутых плеча из трёх кусков и тетива; рукоять в месте хвата
    for (const sy of [-1, 1]) for (let j = 0; j < 3; j++) { const y0 = sy * j * 0.045, y1 = sy * (j + 1) * 0.045, z0 = -0.012 * j * j, z1 = -0.012 * (j + 1) * (j + 1); stick([0, y0, z0], [0, y1, z1], 0.008 - j * 0.0015); }
    pole(b, 'paint', [0, -0.135, -0.108], [0, 0.135, -0.108], 0.0025, { hex: 0xe9dcc0, seg: 3 });
    pt(b, box(0.02, 0.04, 0.02), 0x4a3526, { p: [0, 0, 0] });
  } else if (kind === 'spear') {   // копьё: длинное древко и железный листовидный наконечник
    stick([0, -0.12, 0], [0, 0.3, 0], 0.008);
    pt(b, new THREE.ConeGeometry(0.02, 0.07, 5), IRON, { p: [0, 0.335, 0] }); pt(b, box(0.03, 0.012, 0.012), 0x4a3526, { p: [0, 0.295, 0] });
  } else {   // рогатка: развилка, красная резинка и кожанка
    stick([0, -0.04, 0], [0, 0.07, 0], 0.012);
    for (const s of [-1, 1]) { stick([0, 0.06, 0], [s * 0.048, 0.15, 0], 0.009); pole(b, 'paint', [s * 0.048, 0.142, 0], [0, 0.12, -0.05], 0.004, { hex: 0xb5352c, seg: 3 }); }
    pt(b, box(0.034, 0.024, 0.008), 0x4a3526, { p: [0, 0.12, -0.052] });
  }
  return (toolCache[kind] = merge(b.paint));
}
export const TOOL_KINDS = ['hammer', 'saw', 'net', 'scythe', 'sling', 'bow', 'spear'];
export function tool(kind = 'hammer') { const m = M(toolGeo(kind), matCoded); m.userData.kind = kind; return m; }

// ---------------------------------------------------------------- 7. грузы

// Груз носильщика, около 0.2. Начало координат - низ посередине: ставится на голову или плечо как есть.
const cargoCache = {};
function cargoGeo(kind) {
  if (cargoCache[kind]) return cargoCache[kind];
  const b = bucket();
  if (kind === 'logs') {   // вязанка: три полена и две верёвки
    for (const [z, y] of [[-0.037, 0.036], [0.037, 0.036], [0, 0.1]]) pole(b, 'paint', [-0.12 + z * 0.3, y, z], [0.12 + z * 0.3, y, z], 0.036, { hex: 0x8a5a34, endHex: 0xe6c690, ends: 2 });
    for (const x of [-0.06, 0.06]) pt(b, pipe(0.079, 0.079, 0.014, 6).rotateZ(PI / 2), 0xd9cba4, { p: [x, 0.062, 0], s: [1, 0.9, 1] });
  } else if (kind === 'fish') {   // плетёная корзина, из неё торчат хвосты
    put(b, 'paint', xf(paintFaces(new THREE.CylinderGeometry(0.085, 0.06, 0.1, 8, 3, true), 0xb8894a, (c, x, y, z) => c.multiplyScalar((Math.floor((y + 0.05) / 0.0334) + Math.round(Math.atan2(z, x) / (PI / 4))) % 2 ? 0.72 : 1.08)), { p: [0, 0.05, 0] }));
    pt(b, pipe(0.092, 0.092, 0.014, 8), 0x8f6a3a, { p: [0, 0.1, 0] });
    pt(b, disc(0.082, 8).rotateX(-PI / 2), 0x4f6a80, { p: [0, 0.088, 0] });
    for (let i = 0; i < 4; i++) { const a = i * 1.7 + 0.3; put(b, 'paint', xf(fishGeo(0.11, i % 2 ? 0x6f8798 : 0x7d93a0), { p: [Math.cos(a) * 0.035, 0.105, Math.sin(a) * 0.035], r: [Math.sin(a) * 0.5, a, -Math.cos(a) * 0.5] })); }
  } else if (kind === 'oak') {   // дубовая колода (поправка 3.6): толстый короткий чурбак, кора тёмная, срез светлый с кольцами
    pole(b, 'paint', [-0.1, 0.07, 0], [0.1, 0.07, 0], 0.07, { hex: 0x5e4630, endHex: 0xd9b57c, ends: 2, seg: 8 });
    pt(b, new THREE.RingGeometry(0.03, 0.036, 8).rotateY(PI / 2), 0x9c7a4a, { p: [0.102, 0.07, 0] });
  } else if (kind === 'deer') {   // туша оленя: тело на боку, ноги связаны, голова с рожками
    pt(b, sph(0.1, 8, 6), 0x8a5a36, { s: [1.35, 0.62, 0.7], p: [0, 0.065, 0] }, (c, x, y) => c.multiplyScalar(y > 0.07 ? 1.0 : 0.82));
    pt(b, sph(0.045, 6, 4), 0x8f6040, { s: [1.3, 0.8, 0.8], p: [0.16, 0.06, 0.02] });
    for (const s2 of [-1, 1]) pole(b, 'paint', [0.18, 0.09, s2 * 0.02], [0.21, 0.17, s2 * 0.05], 0.006, { hex: 0xd9c49a, seg: 3 });
    for (const [x, z] of [[-0.08, -0.04], [-0.06, 0.04], [0.06, -0.04], [0.08, 0.04]]) pole(b, 'paint', [x, 0.04, z], [x * 0.3, 0.03, z * 2.6], 0.009, { hex: 0x6e4a30, seg: 3 });
  } else if (kind === 'berries') {   // корзина ягод: плетёная, с горкой красных ягод
    put(b, 'paint', xf(paintFaces(new THREE.CylinderGeometry(0.075, 0.055, 0.08, 8, 2, true), 0xb8894a, (c, x, y, z) => c.multiplyScalar((Math.floor((y + 0.04) / 0.04) + Math.round(Math.atan2(z, x) / (PI / 4))) % 2 ? 0.72 : 1.08)), { p: [0, 0.04, 0] }));
    pt(b, pipe(0.08, 0.08, 0.012, 8), 0x8f6a3a, { p: [0, 0.08, 0] });
    for (let i = 0; i < 9; i++) { const a = i * 2.4, r = i ? 0.04 : 0; pt(b, sph(0.022, 5, 4), i % 3 ? 0xb3202e : 0x6a1a5a, { p: [Math.cos(a) * r, 0.085 + (i ? 0 : 0.02), Math.sin(a) * r] }); }
  } else if (kind === 'debris') {   // обломки корабля: три доски крест-накрест и кусок шпангоута
    for (let i = 0; i < 3; i++) pt(b, box(0.24, 0.018, 0.05), [0x7a5a3a, 0x8a6a46, 0x6a4c30][i], { p: [0, 0.012 + i * 0.019, 0], r: [0, i * 1.1, 0] }, mottle(0.25, 30, i));
    pole(b, 'paint', [-0.06, 0.06, 0.03], [0.07, 0.11, -0.02], 0.014, { hex: 0x5a4028, seg: 4 });
  } else {   // мешок муки: пузатый холщовый, горловина перевязана и распушена, на боках синие заплаты-клейма
    if (kind === 'flour') { pt(b, sph(0.088, 8, 6), 0xece4d0, { s: [1, 0.86, 0.82], p: [0, 0.072, 0] }, (c, x, y, z) => c.multiplyScalar((0.85 + noise3(x * 25, y * 25, z * 25) * 0.2) * (0.86 + 1.6 * y))); pt(b, pipe(0.042, 0.02, 0.045, 6), 0xe0d6bc, { p: [0, 0.165, 0] }); pt(b, pipe(0.023, 0.023, 0.014, 6), 0x9a4a32, { p: [0, 0.142, 0] }); for (const s2 of [-1, 1]) pt(b, disc(0.026, 6), 0xc8402f, { p: [0, 0.075, s2 * 0.072], r: [0, s2 > 0 ? 0 : PI, 0] }); return (cargoCache[kind] = merge(b.paint)); }   // мука (поправка 3.6): белёный мешок с красным клеймом мельницы
    pt(b, sph(0.088, 8, 6), 0xd8c8a2, { s: [1, 0.86, 0.82], p: [0, 0.072, 0] }, (c, x, y, z) => c.multiplyScalar((0.8 + noise3(x * 25, y * 25, z * 25) * 0.25) * (0.82 + 2.2 * y)));
    pt(b, pipe(0.042, 0.02, 0.045, 6), 0xcbb98f, { p: [0, 0.165, 0] });
    pt(b, pipe(0.023, 0.023, 0.014, 6), 0x9a4a32, { p: [0, 0.142, 0] });
    for (const s of [-1, 1]) pt(b, box(0.05, 0.045, 0.006), 0x4f74b0, { p: [0, 0.075, s * 0.071] });
  }
  return (cargoCache[kind] = merge(b.paint));
}
export const CARGO_KINDS = ['logs', 'fish', 'sack', 'flour', 'oak', 'deer', 'berries', 'debris'];
export function cargo(kind = 'logs') { const m = M(cargoGeo(kind), matCoded); m.userData.kind = kind; return m; }

// Груда у постройки: поддон из жердей и до шести предметов, userData.setCount(n) 0..6 показывает первые n.
// Брёвна лежат пирамидой 3-2-1, мешки так же, корзины - четыре на земле и две сверху.
export function cargoPile(kind = 'logs', count = 0) {
  const g = new THREE.Group(), b = bucket(), items = [];
  for (const z of [-0.12, 0.12]) beam(b, 'frame', 0.5, 0.025, 0.04, { p: [0, 0.012, z], r: [0, 0.03, 0] }, 0.8);
  build(b, g);
  let geo, slots;
  if (kind === 'oak') {   // дубовые колоды: три толстых чурбака рядом на поддоне (поправка 3.6)
    geo = cargoGeo('oak');
    slots = [[0, 0, -0.16], [0, 0, 0], [0, 0, 0.16], [0, 0.13, -0.08], [0, 0.13, 0.08], [0, 0.26, 0]].map(([x, y, z], n) => ({ p: [x, 0.025 + y, z], ry: PI / 2 + (hsh(n) - 0.5) * 0.1, s: 1.15 }));
  } else if (kind === 'logs') {
    const lb = bucket(), r = 0.055; pole(lb, 'paint', [-0.26, 0, 0], [0.26, 0, 0], r, { hex: 0x8a5a34, endHex: 0xe6c690, ends: 2, seg: 7 }); geo = merge(lb.paint);
    slots = [[-1, 0], [0, 0], [1, 0], [-0.5, 1], [0.5, 1], [0, 2]].map(([i, j], n) => ({ p: [(hsh(n * 3.3) - 0.5) * 0.06, 0.025 + r + j * r * 1.76, i * r * 2.04], ry: (hsh(n) - 0.5) * 0.08, s: 1 }));
  } else if (kind === 'fish') {
    geo = cargoGeo('fish');
    slots = [[-0.11, 0, -0.1], [0.11, 0, -0.1], [-0.11, 0, 0.1], [0.11, 0, 0.1], [0, 0.11, -0.09], [0, 0.11, 0.1]].map(([x, y, z], n) => ({ p: [x, 0.025 + y, z], ry: n * 1.3, s: 1.15 }));
  } else {
    geo = cargoGeo(kind === 'flour' ? 'flour' : 'sack');
    slots = [[-0.16, 0, 0], [0, 0, 0.02], [0.16, 0, 0], [-0.08, 0.115, 0], [0.08, 0.115, 0.01], [0, 0.23, 0]].map(([x, y, z], n) => ({ p: [x, 0.025 + y, z], ry: (hsh(n * 2.1) - 0.5) * 0.8, s: 1.1 }));
  }
  for (const s of slots) { const m = M(geo, matCoded); m.position.set(...s.p); m.rotation.y = s.ry; m.scale.setScalar(s.s); g.add(m); items.push(m); }
  g.userData.setCount = (n) => items.forEach((m, i) => { m.visible = i < n; });
  g.userData.kind = kind; g.userData.setCount(count);
  return g;
}

// ---------------------------------------------------------------- 5. стойка с инструментами

// Стойка у костра: два столба, жердь, подкосы сзади, на высоком столбе флажок цвета роли (ROLE_COLOR).
// Инструменты стоят, прислонённые к жерди; setCount(n) 0..4 показывает первые n.
// Рядом примета, по которой стойка узнаётся сверху: молот - колода с наковальней, пила - бревно с пропилом и опилки,
// сеть - растянутая сеть с поплавками, коса - копна сена, рогатка - мишень и кучка камней.
// userData.update(t) качает флажок (необязательно).
export function toolRack({ kind = 'hammer', count = 0 } = {}) {
  const g = new THREE.Group(), b = bucket(), hw = 0.3, rail = 0.34, hue = ROLE_COLOR[kind] ?? 0xcccccc, fy = 0.86;
  pole(b, 'logs', [-hw, 0, 0], [-hw, 1.0, 0], 0.026, { r2: 0.016, seg: 5 });
  pole(b, 'logs', [hw, 0, 0], [hw, 0.44, 0], 0.026, { seg: 5, ends: 1 });
  pole(b, 'frame', [-hw - 0.07, rail, 0.012], [hw + 0.07, rail, 0.012], 0.018, { seg: 5, ends: 2, k: 1.1 });
  pole(b, 'frame', [-hw, 0.1, 0.012], [hw, 0.1, 0.012], 0.014, { seg: 4 });
  for (const s of [-1, 1]) pole(b, 'frame', [s * hw, 0.36, 0], [s * hw, 0, -0.2], 0.016, { seg: 4 });
  pt(b, sph(0.03, 6, 4), hue, { p: [-hw, 1.01, 0] });
  pt(b, box(0.5, 0.05, 0.012), hue, { p: [0, rail + 0.065, -0.004] }, mottle(0.12, 20), 'cloth');   // крашеная доска того же цвета: видна и без флажка
  beam(b, 'frame', 0.03, 0.09, 0.02, { p: [-0.2, rail + 0.03, -0.004] }); beam(b, 'frame', 0.03, 0.09, 0.02, { p: [0.2, rail + 0.03, -0.004] });
  const px = hw + 0.3;   // примета справа от стойки
  if (kind === 'hammer') {
    pole(b, 'logs', [px, 0, 0.02], [px, 0.17, 0.02], 0.1, { seg: 8, ends: 1 });
    pt(b, box(0.09, 0.03, 0.07), IRON, { p: [px, 0.185, 0.02] }); pt(b, box(0.05, 0.035, 0.045), IRON, { p: [px, 0.215, 0.02] });
    pt(b, box(0.15, 0.04, 0.07), 0x6a6f78, { p: [px - 0.01, 0.25, 0.02] }); pt(b, new THREE.ConeGeometry(0.03, 0.09, 5).rotateZ(-PI / 2), 0x6a6f78, { p: [px + 0.1, 0.252, 0.02] });
  } else if (kind === 'saw') {
    pole(b, 'logs', [px - 0.17, 0.065, 0.05], [px + 0.1, 0.065, -0.02], 0.065, { seg: 7, ends: 2 });
    pole(b, 'logs', [px + 0.16, 0, 0.12], [px + 0.16, 0.08, 0.12], 0.065, { seg: 7, ends: 2 });
    pt(b, new THREE.ConeGeometry(0.12, 0.06, 6), 0xe6cd92, { p: [px, 0.03, 0.17] }, mottle(0.15, 30));
  } else if (kind === 'net') {
    for (const s of [-1, 1]) pole(b, 'frame', [px + s * 0.2, 0, -0.05], [px + s * 0.2, 0.36, -0.05], 0.016, { seg: 4 });
    put(b, 'net', sheet([px - 0.24, 0.01, 0.2], [px + 0.24, 0.01, 0.2], [px + 0.2, 0.36, -0.05], [px - 0.2, 0.36, -0.05], 3, 2, { color: (i, j) => [0x79b7e0, 0x5d9fd0][(i + j) % 2], sag: (u, v) => [0, -0.05 * Math.sin(v * PI), 0], uv: [6, 5] }));
    for (let i = 0; i < 4; i++) pt(b, box(0.035, 0.03, 0.035), i % 2 ? 0xc8402f : 0xe9dcc0, { p: [px - 0.2 + i * 0.13, 0.03, 0.21] });
  } else if (kind === 'scythe') {
    pt(b, new THREE.ConeGeometry(0.17, 0.24, 7), STRAW, { p: [px, 0.12, 0] }, mottle(0.3, 26));
    pt(b, new THREE.ConeGeometry(0.1, 0.12, 7), 0xe9c768, { p: [px, 0.27, 0] }, mottle(0.3, 26));
    pole(b, 'frame', [px, 0.2, 0], [px + 0.02, 0.42, 0], 0.01, { seg: 4 });
  } else {
    const tb = bucket();   // мишень: кольца красное - белое - красное на трёх жердях, лицом вверх и к нам
    [[0, 0.05, 0xc8402f], [0.05, 0.1, 0xf1ead8], [0.1, 0.145, 0xc8402f]].forEach(([r0, r1, hex]) => pt(tb, new THREE.RingGeometry(r0, r1, 10, 1), hex, { p: [0, 0, 0.012] }, null, 'cloth'));
    pt(tb, new THREE.CylinderGeometry(0.15, 0.15, 0.02, 10).rotateX(PI / 2), STRAW, {});
    pour(b, moveAll(tb, { p: [px, 0.24, 0], r: [-0.75, 0, 0] }));
    for (const [x, z] of [[-0.1, -0.12], [0.1, -0.12], [0, 0.1]]) pole(b, 'frame', [px + x, 0, z], [px + x * 0.3, 0.25, z * 0.2 - 0.02], 0.012, { seg: 4 });
    for (let i = 0; i < 4; i++) rock(b, 0.035, { p: [px - 0.27 + (i % 2) * 0.06, 0.02 + (i > 2 ? 0.04 : 0), 0.2 + (i >> 1) * 0.05], s: [1, 0.75, 1] }, 0x9a968e, i);
  }
  build(b, g);
  // флажок: клин из трёх лоскутов, вращается вокруг столба
  const flag = M(sheet([0, -0.1, 0], [0.34, -0.01, 0], [0.34, 0.01, 0], [0, 0.1, 0], 3, 1, { color: (i) => new THREE.Color(hue).multiplyScalar(1 - i * 0.12).getHex(), sag: (u) => [0, 0, Math.sin(u * 5) * 0.025] }), matCloth);
  flag.position.set(-hw, fy, 0); g.add(flag);
  // инструменты крупнее ручных: стойку должно быть видно с высоты диорамы
  const FIT = { hammer: [0.068, -0.3, 0], saw: [0.05, -0.33, 0], net: [0.068, -0.3, 0], scythe: [0.12, -0.25, 0], sling: [0.2, -0.1, 0], bow: [0.2, -0.2, 0], spear: [0.2, -0.22, 0] };
  // место i на жерди - модель нужного вида (на стойке кузни луки и копья вперемешку): заводится при первом спросе
  const slots = [0, 1, 2, 3].map(() => ({})), place = (i, k) => {
    const fit = FIT[k] || [0.07, -0.3, 0], m = tool(k); m.scale.setScalar(1.7); m.position.set(-0.19 + i * 0.127, fit[0], k === 'sling' ? 0.04 : 0.11);
    m.rotation.set(fit[1], k === 'saw' ? PI / 2 : 0, fit[2] + (hsh(i * 3.1) - 0.5) * 0.12); m.castShadow = false; g.add(m); return m;
  };
  const show = (list) => slots.forEach((sl, i) => { const k = list[i] || ''; for (const kk in sl) sl[kk].visible = kk === k; if (k && !sl[k]) sl[k] = place(i, k); });
  g.userData.setItems = (list) => show(list.slice(0, 4));
  g.userData.setCount = (n) => show(Array.from({ length: Math.min(4, n) }, () => kind));
  g.userData.update = (t) => { flag.rotation.y = Math.sin(t * 2.3) * 0.3 - 0.15; };
  g.userData.kind = kind; g.userData.color = hue; g.userData.setCount(count);
  return g;
}

// ---------------------------------------------------------------- 8. лагерь бродяг

// Лагерь бродяг: шалаш из жердей под латаным полотном (вход на +Z), костерок в камнях с котелком на треноге,
// бревно-лавка, узелок на палке. userData.update(t) - огонь мерцает; userData.fire и userData.smoke - где огонь и откуда дым.
export function camp({ seed = 1 } = {}) {
  const rnd = mulberry32(seed * 71 + 9), R = (a, b) => a + (b - a) * rnd(), g = new THREE.Group(), b = bucket();
  // шалаш: конёк падает назад, спереди две скрещённые жерди, сзади одна
  const fz = 0.38, bz = -0.6, fh = 0.66, bh = 0.42, hw = 0.5, tx = -0.35;
  const tb = bucket();
  pole(tb, 'frame', [0, bh - 0.03, bz - 0.12], [0, fh + 0.06, fz + 0.14], 0.02, { seg: 5, ends: 1 });
  for (const s of [-1, 1]) pole(tb, 'frame', [s * (hw + 0.04), 0, fz], [-s * 0.1, fh + 0.2, fz], 0.02, { seg: 5, ends: 1 });
  pole(tb, 'frame', [0, 0, bz - 0.05], [0, bh + 0.08, bz + 0.02], 0.018, { seg: 4 });
  const pal = [0xa9735a, 0xc9a56a, 0x7f8d92, 0xb8a98c, 0x8d6a4a, 0xa94f3c, 0xd0c2a0, 0x6f7f5a];
  for (const s of [-1, 1]) put(tb, 'cloth', sheet([s * hw, 0.01, fz], [s * (hw - 0.06), 0.01, bz], [0, bh, bz], [0, fh, fz], 3, 3, { color: (i, j) => pal[Math.floor(hsh(i * 3.1 + j * 7.7 + s * 2 + seed) * pal.length)], sag: (u, v) => [-s * 0.035 * Math.sin(v * PI) * Math.sin(u * PI), -0.02 * Math.sin(u * PI), 0] }));
  put(tb, 'cloth', sheet([hw - 0.06, 0.01, bz], [-hw + 0.06, 0.01, bz], [0, bh, bz], [0, bh, bz], 2, 1, { color: (i) => pal[(i + seed) % pal.length] }));
  put(tb, 'cloth', sheet([-hw, 0.01, fz + 0.01], [-0.12, 0.01, fz + 0.01], [-0.02, fh, fz + 0.01], [-0.02, fh, fz + 0.01], 1, 2, { color: (i, j) => pal[(j + 2 + seed) % pal.length] }));   // пола входа, вторая откинута
  // яркие заплаты поверх полотна
  for (const [u, v, hex] of [[0.3, 0.35, 0xd7b24a], [0.7, 0.6, 0x4f7fa8], [0.55, 0.2, 0xc8402f]]) { const z = lerp(fz, bz, u), y = lerp(0.02, lerp(fh, bh, u), v), x = (hw - 0.03) * (1 - v) + 0.012; put(tb, 'cloth', xf(paint(box(0.13, 0.11, 0.004), hex), { p: [x, y, z], r: [0, PI / 2, 0.95] })); }
  pt(tb, box(0.6, 0.02, 0.7), 0xb59a62, { p: [0, 0.012, -0.12] }, mottle(0.3, 20));   // подстилка из соломы
  pour(b, moveAll(tb, { p: [tx, 0, -0.1], r: [0, 0.18, 0] }));
  // костёр: кольцо камней, поленья шалашиком, над огнём котелок на треноге
  const fx = 0.5, fzz = 0.55;
  for (let i = 0; i < 7; i++) { const a = i / 7 * PI * 2; rock(b, R(0.04, 0.055), { p: [fx + Math.cos(a) * 0.15, 0.022, fzz + Math.sin(a) * 0.15], s: [1, 0.7, 1], r: [0, R(0, 6), 0] }, [0x8d8a82, 0x9a948a, 0x7d7a76][i % 3], i); }
  pt(b, disc(0.13, 8).rotateX(-PI / 2), 0x1c1512, { p: [fx, 0.012, fzz] });
  for (let i = 0; i < 4; i++) { const a = i / 4 * PI * 2 + 0.5; pole(b, 'logs', [fx + Math.cos(a) * 0.11, 0.015, fzz + Math.sin(a) * 0.11], [fx - Math.cos(a) * 0.02, 0.13, fzz - Math.sin(a) * 0.02], 0.02, { seg: 5, ends: 1, k: 0.7 }); }
  for (let i = 0; i < 3; i++) { const a = i / 3 * PI * 2 + 0.2; pole(b, 'frame', [fx + Math.cos(a) * 0.24, 0, fzz + Math.sin(a) * 0.24], [fx - Math.cos(a) * 0.015, 0.5, fzz - Math.sin(a) * 0.015], 0.011, { seg: 4 }); }
  pt(b, new THREE.SphereGeometry(0.06, 7, 4, 0, PI * 2, PI / 2, PI / 2), 0x34312f, { p: [fx, 0.3, fzz] }); pt(b, pipe(0.062, 0.062, 0.02, 7), 0x45413e, { p: [fx, 0.305, fzz] });
  pole(b, 'paint', [fx, 0.31, fzz], [fx, 0.47, fzz], 0.004, { hex: 0x2a2725, seg: 3 });
  // лавка: бревно на двух чурбаках, рядом узелок на палке
  const lb = bucket();
  pole(lb, 'logs', [-0.36, 0.12, 0], [0.36, 0.12, 0], 0.062, { seg: 7, ends: 2 });
  for (const s of [-1, 1]) pole(lb, 'logs', [s * 0.24, 0, 0], [s * 0.24, 0.07, 0], 0.055, { seg: 6, k: 0.8 });
  pole(lb, 'frame', [0.3, 0, 0.1], [0.42, 0.42, 0.02], 0.01, { seg: 4 });
  pt(lb, sph(0.055, 6, 4), 0xb5483a, { p: [0.4, 0.36, 0.03] }, (c, x, y, z) => { if (noise3(x * 60, y * 60, z * 60) > 0.62) c.set(0xf0e6d0); });
  pour(b, moveAll(lb, { p: [0.62, 0, 0.02], r: [0, -1.05, 0] }));
  build(b, g);
  // огонь: два языка, каждый кадр меняют рост и наклон
  const fl = [];
  [[0.075, 0.2, matFlame], [0.042, 0.13, matFlameCore]].forEach(([r, h, mat]) => { const c = new THREE.ConeGeometry(r, h, 6, 1, true); c.translate(0, h / 2, 0); const m = M(c, mat, false); m.position.set(fx, 0.03, fzz); m.receiveShadow = false; g.add(m); fl.push(m); });
  g.userData.update = (t) => fl.forEach((m, i) => { const k = 0.8 + 0.3 * Math.sin(t * 9 + i * 2 + seed) + 0.15 * Math.sin(t * 23 + i); m.scale.set(1 + 0.12 * Math.sin(t * 13 + i), k, 1); m.rotation.z = Math.sin(t * 7 + i) * 0.12; m.rotation.x = Math.cos(t * 5.3 + i) * 0.1; });
  g.userData.fire = { x: fx, y: 0.15, z: fzz }; g.userData.smoke = { x: fx, y: 0.5, z: fzz };
  g.userData.seat = { x: 0.62, y: 0.18, z: 0.02 }; g.userData.footprint = { w: 2.0, d: 1.7 };
  g.userData.update(0);
  return g;
}

// ---------------------------------------------------------------- 8а. старт: палатка и лодка (поправка 3.5)

// Палатка на 2 жильцов: двускатная, полотно на коньковой жерди и двух стойках-рогатках, растяжки к колышкам.
// Полотно ровное, из одного небелёного холста (у бродяг шалаш из лоскутов - палатку легко отличить). Вход на +Z,
// одна пола откинута и подвязана, внутри две скатки. Позже палатку можно улучшить до дома (механика - следующий этап).
// Размер около 0.86 x 1.05, конёк 0.58 - чуть ниже избы. footprint - для мест и препятствий.
export function tent({ seed = 3 } = {}) {
  const b = bucket(), hw = 0.42, fz = 0.5, bz = -0.5, rh = 0.58, rnd = mulberry32(seed * 13 + 1);
  const canvas = (i, j) => [0xd8c9a6, 0xcfbf98, 0xdccfae][(i + j * 2 + seed) % 3];   // полосы холста чуть разного тона
  // скаты: от земли до конька, полотно провисает между стойками
  for (const s of [-1, 1]) put(b, 'cloth', sheet([s * hw, 0.0, fz], [s * hw, 0.0, bz], [0, rh, bz], [0, rh, fz], 4, 3, { color: canvas, sag: (u, v) => [-s * 0.03 * Math.sin(v * PI) * (0.6 + 0.4 * Math.sin(u * PI)), -0.025 * Math.sin(u * PI) * v, 0] }));
  // задняя стенка - треугольник, передние полы: левая закрыта, правая откинута на скат
  put(b, 'cloth', sheet([hw, 0.0, bz], [-hw, 0.0, bz], [0, rh, bz], [0, rh, bz], 3, 1, { color: canvas }));
  put(b, 'cloth', sheet([-hw, 0.0, fz], [-0.02, 0.0, fz + 0.02], [0, rh, fz], [0, rh, fz], 1, 2, { color: () => 0xcab993 }));
  put(b, 'cloth', sheet([0.02, 0.0, fz + 0.02], [hw * 0.72, 0.1, fz - 0.04], [hw * 0.4, rh * 0.6, fz - 0.02], [0, rh, fz], 1, 2, { color: () => 0xc4b28a }));
  pt(b, box(0.05, 0.03, 0.02), 0x8d5a3a, { p: [hw * 0.5, rh * 0.42, fz - 0.03], r: [0, 0, 0.6] });   // подвязка откинутой полы
  // тёмный вход и подстилка: внутри палатки темно, вход читается издали
  { const tri = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.02, 0.005, fz - 0.007), new THREE.Vector3(hw * 0.7, 0.005, fz - 0.007), new THREE.Vector3(0, rh * 0.96, fz - 0.007)]); tri.computeVertexNormals(); tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2)); pt(b, tri, 0x2a2219); }
  pt(b, box(0.7, 0.012, 0.95), 0x9c8456, { p: [0, 0.006, 0] }, mottle(0.3, 18));
  for (const x of [-0.17, 0.17]) { pole(b, 'cloth', [x, 0.05, -0.38], [x, 0.05, -0.1], 0.05, { seg: 7, ends: 2, hex: x < 0 ? 0x7a5c44 : 0x5e6e7a }); }   // скатки
  // стойки-рогатки и коньковая жердь чуть длиннее полотна, растяжки к колышкам
  for (const z of [fz + 0.03, bz - 0.03]) { pole(b, 'frame', [0, 0, z], [0, rh + 0.07, z], 0.017, { seg: 5, ends: 1 }); for (const s of [-1, 1]) pole(b, 'frame', [0, rh + 0.02, z], [s * 0.045, rh + 0.1, z], 0.009, { seg: 4 }); }
  pole(b, 'frame', [0, rh + 0.025, fz + 0.1], [0, rh + 0.025, bz - 0.1], 0.016, { seg: 5, ends: 2 });
  for (const [sz, z] of [[1, fz + 0.03], [-1, bz - 0.03]]) {
    const gx = 0, gz = z + sz * 0.38; pole(b, 'paint', [0, rh + 0.06, z], [gx, 0.03, gz], 0.004, { hex: 0xc9b98f, seg: 3 });
    pole(b, 'frame', [gx, -0.04, gz], [gx + sz * 0.01, 0.07, gz + sz * 0.015], 0.012, { seg: 4, ends: 1 });
  }
  for (const s of [-1, 1]) for (const z of [0.3, -0.3]) { const gx = s * (hw + 0.14); pole(b, 'paint', [s * hw * 0.55, rh * 0.45, z], [gx, 0.02, z], 0.0035, { hex: 0xc9b98f, seg: 3 }); pole(b, 'frame', [gx, -0.04, z], [gx + s * 0.012, 0.06, z], 0.011, { seg: 4, ends: 1 }); }
  // у входа: узел с пожитками и котелок на камнях
  pt(b, sph(0.06, 6, 4), 0x8a4a34, { p: [-0.3, 0.05, fz + 0.18], s: [1, 0.8, 1] }, (c, x, y, z) => { if (noise3(x * 50, y * 50, z * 50) > 0.6) c.set(0xe8dcc0); });
  for (let i = 0; i < 3; i++) { const a = i / 3 * PI * 2 + rnd(); rock(b, 0.035, { p: [0.34 + Math.cos(a) * 0.06, 0.018, fz + 0.24 + Math.sin(a) * 0.06], s: [1, 0.7, 1] }, 0x8d8a82, i); }
  pt(b, new THREE.SphereGeometry(0.045, 7, 4, 0, PI * 2, PI / 2, PI / 2), 0x34312f, { p: [0.34, 0.085, fz + 0.24], r: [PI, 0, 0] });
  const g = build(b);
  g.userData.footprint = { w: 0.86, d: 1.05 }; g.userData.door = { x: 0.1, z: fz + 0.28 };
  return g;
}

// Лодка, на которой приплыли: плоскодонка (та же, что у рыбаков) крупнее, вытащена на песок. В ней вёсла и мешок,
// от носа верёвка к колу на берегу. Нос на +Z. Длина 1.1.
export function rowboat({ seed = 5 } = {}) {
  const b = bucket(), len = 1.1, wd = 0.42, h = 0.16;
  boat(b, len, wd, h);
  for (const s of [-1, 1]) { pole(b, 'frame', [s * 0.11, h * 0.95, -0.38], [s * 0.05, h * 0.9, 0.36], 0.012, { seg: 4, ends: 2 }); pt(b, box(0.05, 0.008, 0.16), W, { p: [s * 0.045, h * 0.9, 0.42], r: [0, s * 0.08, 0] }, null, 'planks'); }
  pt(b, sph(0.08, 7, 5), 0xa58a5c, { p: [0.04, h * 0.85, -0.22], s: [1, 0.75, 1.2] }, mottle(0.3, 30, seed));
  pole(b, 'paint', [0, h + 0.05, len / 2 - 0.02], [0.05, 0.03, len / 2 + 0.42], 0.0045, { hex: 0xb9a57c, seg: 3 });
  pole(b, 'frame', [0.05, -0.05, len / 2 + 0.42], [0.06, 0.16, len / 2 + 0.44], 0.016, { seg: 5, ends: 1 });
  const g = build(b); g.userData.footprint = { w: wd, d: len + 0.45 }; return g;
}

// ---------------------------------------------------------------- 8б. пирс рыбацкого берега

// Пирс у лодки рыбака (life.js), вместо dock.glb из набора Castle Low_Poly (2026-11-25): настил из поперечных досок
// с щелями, две продольные балки, поперечины на сваях, сваи до дна, у морского конца - высокие сваи-столбы,
// две швартовные тумбы, бухта каната и петля на тумбе. Длина вдоль X (len), морской конец на +X, верх настила на y = 0.
// Сваи уходят до y = -0.95 (как низ прежней модели). Два материала: тёс (настил, канат) и рама (балки, сваи, тумбы);
// около 570 треугольников.
export function pier({ len = 2.5, width = 0.78, seed = 8 } = {}) {
  const b = bucket(), rnd = mulberry32(seed * 131 + 7), R = (a, c) => a + (c - a) * rnd(), th = 0.045, hw = width / 2;
  // настил: n досок поперёк, у каждой свой тон, длина и лёгкий перекос
  const n = 14, pitch = len / n;
  for (let i = 0; i < n; i++) {
    const k = R(0.74, 1.04);
    put(b, 'planks', xf(paint(boxUV(box(pitch - 0.018, th, width * R(0.95, 1.02)), TILE), 0xb7a596, (c) => c.multiplyScalar(k)),   // тёс, посеревший от воды
      { p: [-len / 2 + (i + 0.5) * pitch, -th / 2 + R(-0.004, 0.003), R(-0.018, 0.018)], r: [R(-0.02, 0.02), R(-0.03, 0.03), 0] }));
  }
  // продольные балки под настилом и поперечины на сваях
  const yB = -th - 0.035;
  for (const s of [-1, 1]) beam(b, 'frame', len - 0.04, 0.07, 0.06, { p: [0, yB, s * (hw - 0.1)] }, 0.8);
  const xs = [-1.08, -0.36, 0.36, 1.08].map((x) => x * len / 2.5);
  for (const x of xs) beam(b, 'frame', 0.06, 0.06, width + 0.16, { p: [x, yB - 0.065, 0] }, 0.7);
  // сваи по бокам настила: на суше и в середине чуть выше досок, у моря - столбы
  for (const x of xs) for (const s of [-1, 1]) {
    const top = x > len / 2 - 0.3 ? 0.26 : R(0.04, 0.08);
    pole(b, 'frame', [x + R(-0.01, 0.01), -0.95, s * (hw + 0.045)], [x, top, s * (hw + 0.045)], 0.046, { r2: 0.042, seg: 6, ends: 1, k: R(0.75, 0.95) });
  }
  // швартовные тумбы у морского конца: низкий столбик и шляпка
  const bx = len / 2 - 0.3;
  for (const s of [-1, 1]) {
    pole(b, 'frame', [bx, 0, s * 0.2], [bx, 0.1, s * 0.2], 0.042, { r2: 0.036, seg: 6, ends: 0, k: 0.7 });
    pole(b, 'frame', [bx, 0.1, s * 0.2], [bx, 0.128, s * 0.2], 0.06, { seg: 6, ends: 2, k: 0.75 });
  }
  // канат: петля на тумбе (-Z, сторона лодки) и бухта на досках
  const rope = (c) => c.setRGB(1.12, 1.16, 1.22);   // пеньковый: тёс, высветленный к соломенному
  put(b, 'planks', xf(paint(new THREE.TorusGeometry(0.05, 0.011, 3, 8), W, rope), { p: [bx, 0.07, -0.2], r: [PI / 2, 0, 0] }));
  put(b, 'planks', xf(paint(new THREE.TorusGeometry(0.068, 0.022, 3, 10), W, rope), { p: [bx - 0.32, 0.02, -0.16], r: [PI / 2, 0, 0], s: [1, 1, 0.9] }));
  const g = build(b);
  g.userData.deck = 0; g.userData.footprint = { w: len, d: width + 0.2 };
  return g;
}

// ---------------------------------------------------------------- 9. логово чудиков

// Кривой кол, затёсанный сверху: младший брат кольев частокола. o - куда и как воткнут.
function stake(b, h, r, o) {
  const tip = r * 2.6, sh = cylUV(pipe(r * 0.85, r, h - tip, 5), r, h - tip); sh.translate(0, (h - tip) / 2, 0);
  const cone = cylUV(new THREE.ConeGeometry(r * 0.85, tip, 5, 1, true), r, tip); cone.translate(0, h - tip / 2, 0);
  put(b, 'frame', xf(paint(sh, W, (c, x, y) => c.multiplyScalar(0.6 + 0.4 * Math.min(1, y / 0.12))), o)); put(b, 'planks', xf(paint(cone, W), o));
}
// Диск воды с воронкой: цвет от почти чёрной середины к бирюзовому краю, по нему три пенных рукава спиралью.
// Край прозрачный. Диск чуть вогнут и весь лежит выше y = 0, чтобы не уйти под воду острова.
function whirlGeo(rIn, rOut, rings, seg, rMax, lift = 0) {
  const pos = [], col = [], idx = [], dark = new THREE.Color(0x04070c), teal = new THREE.Color(0x2c7f96), foam = new THREE.Color(0xdff3f4), c = new THREE.Color();
  for (let i = 0; i <= rings; i++) for (let j = 0; j <= seg; j++) {
    const r = lerp(rIn, rOut, i / rings), a = j / seg * PI * 2, q = r / rMax;
    pos.push(Math.cos(a) * r, 0.012 + lift + 0.05 * q * q, Math.sin(a) * r);
    const f = smooth(0.5, 0.95, Math.sin(a * 3 + r * 8.5) * 0.5 + 0.5) * smooth(0.12, 0.4, q) * (1 - smooth(0.85, 1, q) * 0.5);
    c.copy(dark).lerp(teal, Math.pow(smooth(0.1, 0.9, q), 0.8)).lerp(foam, f * 0.85);
    col.push(c.r, c.g, c.b, (1 - smooth(0.78, 1, q)) * (rIn > 0 ? smooth(rIn / rMax, rIn / rMax + 0.08, q) * 0.4 + 0.6 : 1) * (rOut < rMax * 0.99 && rIn === 0 ? 1 - smooth(0.72, 1, r / rOut) : 1));   // у внутреннего диска свой мягкий край
  }
  for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) { const a = i * (seg + 1) + j, d = a + seg + 1; idx.push(a, a + 1, d, d, a + 1, d + 1); }   // обход против часовой, если смотреть сверху: лицо диска вверх
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// пара светящихся глаз: одна группа, моргает сжатием по высоте
function eyes(r, gap, mat) {
  const e = new THREE.Group();
  for (const s of [-1, 1]) { const m = M(new THREE.OctahedronGeometry(r, 1), mat, false); m.receiveShadow = false; m.position.x = s * gap; m.scale.set(1, 1.25, 0.5); e.add(m); const pup = M(new THREE.OctahedronGeometry(r * 0.38), matInk, false); pup.position.set(s * gap, 0, r * 0.5); e.add(pup); }
  return e;
}

// Логово чудиков. kind 'water' - омут: водоворот с тёмной серединой, вокруг камни в тине и камыш, по кругу плавает
// украденное (ведро, доска). kind 'land' - нора: холмик с чёрным провалом на +Z, корни, кривые колья, краденый мешок,
// табличка с рожей, мухоморы. Смешно и жутковато, не страшно.
// userData.update(t): водоворот крутится (середина быстрее края), из темноты иногда смотрят и моргают глаза.
// userData.setCleared(true): разорено - омут затих и зарос кувшинками, нора завалена камнями и заколочена, колья повалены.
// 27.11 логово: подол под холмиком норы (false - как было)
export const LAIR_SKIRT = true;
export function lair({ kind = 'water', seed = 1, cleared = false } = {}) {
  const rnd = mulberry32(seed * 91 + 17), R = (a, b) => a + (b - a) * rnd(), g = new THREE.Group(), b = bucket(), live = new THREE.Group(), dead = new THREE.Group(), lb = bucket(), db = bucket();
  const pairs = []; let spin = null;
  if (kind === 'water') {
    const RM = 0.9;
    const outer = new THREE.Mesh(whirlGeo(0.34, RM, 4, 28, RM), matWhirl), inner = new THREE.Mesh(whirlGeo(0, 0.4, 3, 28, RM, 0.004), matWhirl);
    outer.renderOrder = 1; inner.renderOrder = 2; outer.receiveShadow = inner.receiveShadow = true; live.add(outer, inner);
    // камни в тине и камыш по краю, с разрывом спереди
    for (let i = 0; i < 5; i++) {
      const a = 0.9 + i * 1.02 + R(-0.15, 0.15), r = RM * R(0.92, 1.05), s = R(0.1, 0.17);
      pt(b, sph(s, 6, 4), 0x7f8580, { p: [Math.cos(a) * r, s * 0.25, -Math.sin(a) * r], s: [1, 0.7, 0.85], r: [0, R(0, 6), 0] }, (c, x, y, z) => { c.multiplyScalar(0.8 + noise3(x * 14 + i, y * 14, z * 14) * 0.4); if (y > s * 0.25) c.lerp(_col.set(0x5c8a3c), 0.7); });
    }
    for (let i = 0; i < 9; i++) { const a = 1.3 + i * 0.37 + R(-0.1, 0.1), r = RM * R(0.98, 1.12), h = R(0.25, 0.45), x = Math.cos(a) * r, z = -Math.sin(a) * r; pole(b, 'paint', [x, 0, z], [x + R(-0.05, 0.05), h, z + R(-0.05, 0.05)], 0.012, { hex: 0x5f9a45, r2: 0.004, seg: 3 }); if (i % 3 === 0) pole(b, 'paint', [x, h * 0.78, z], [x, h * 1.02, z], 0.016, { hex: 0x5a3a24, seg: 4 }); }
    // кривая жердь с драной тряпкой: метка логова, видна издали
    pole(b, 'frame', [0.82, 0, 0.5], [0.95, 0.62, 0.42], 0.022, { seg: 5, r2: 0.014 });
    put(lb, 'cloth', sheet([0.94, 0.36, 0.43], [1.14, 0.3, 0.5], [1.17, 0.5, 0.47], [0.95, 0.58, 0.42], 2, 2, { color: (i, j) => [0x6f7f8a, 0x56656f][(i + j) % 2], sag: (u, v) => [0, u * (v - 0.5) * 0.08, Math.sin(u * 4) * 0.03] }));
    build(lb, live);
    // краденое ходит по кругу: ведро и доска
    spin = new THREE.Group(); const sb = bucket();
    pt(sb, pipe(0.055, 0.042, 0.08, 7), 0xa87444, { p: [0.56, 0.05, 0], r: [0.5, 0, 0.3] }, mottle(0.2, 40)); pt(sb, pipe(0.057, 0.057, 0.012, 7), 0x4d4a48, { p: [0.56, 0.06, 0], r: [0.5, 0, 0.3] });
    pt(sb, box(0.2, 0.014, 0.05), 0xc99b62, { p: [-0.42, 0.03, 0.3], r: [0.05, 0.9, 0.04] });
    pt(sb, box(0.05, 0.04, 0.09), 0x5a3d2a, { p: [-0.2, 0.035, -0.62], r: [0.2, 0.5, 0.3] });   // башмак
    build(sb, spin); live.add(spin);
    const e = eyes(0.02, 0.032, matGlow); e.position.set(0.01, 0.04, 0.02); e.rotation.x = -1.0; live.add(e); pairs.push({ e, ph: seed * 0.37, per: 0.19 });
    // тихая вода после разорения: светлое пятно, кувшинки и доска
    const calm = new THREE.Mesh(whirlGeo(0, RM * 0.9, 3, 20, RM * 0.9), matWhirl); const cc = calm.geometry.attributes.color;
    for (let i = 0; i < cc.count; i++) { cc.setXYZ(i, 0.2, 0.52, 0.6); cc.setW(i, cc.getW(i) * 0.75); }
    calm.renderOrder = 1; dead.add(calm);
    for (let i = 0; i < 5; i++) { const a = R(0, 6.28), r = R(0.1, 0.62), s = R(0.07, 0.11); pt(db, new THREE.CircleGeometry(s, 7, 0.4, 5.5).rotateX(-PI / 2), [0x5ea044, 0x4f9440, 0x6aac4a][i % 3], { p: [Math.cos(a) * r, 0.045 + i * 0.002, Math.sin(a) * r], r: [0, R(0, 6), 0] }); if (i % 2 === 0) pt(db, new THREE.OctahedronGeometry(0.028), 0xf3e9f0, { p: [Math.cos(a) * r, 0.065, Math.sin(a) * r], s: [1, 0.7, 1] }); }
    pt(db, box(0.22, 0.014, 0.05), 0xc99b62, { p: [-0.3, 0.05, 0.3], r: [0, 0.7, 0] });
    build(db, dead);
  } else {
    // холмик: половина шара с неровностями, верх зарос травой, низ - голая земля
    const md = new THREE.SphereGeometry(1, 12, 5, 0, PI * 2, 0, PI / 2), q = md.attributes.position, sx = 0.85, sy = 0.52, sz = 0.72;
    for (let i = 0; i < q.count; i++) { const x = q.getX(i), y = q.getY(i), z = q.getZ(i), k = 1 + (noise3(x * 2.3 + seed, y * 2.3, z * 2.3) - 0.5) * 0.32 * (y > 0.02 ? 1 : 0.3); q.setXYZ(i, x * sx * k, Math.max(0, y * sy * k), z * sz * k); }
    md.computeVertexNormals();
    const earth = (c, x, y, z) => { const n = noise3(x * 6 + seed, y * 6, z * 6); c.set(EARTH).multiplyScalar(0.8 + n * 0.4); if (y > 0.2 + n * 0.14) c.lerp(_col.set(GRASS), 0.85).multiplyScalar(0.85 + n * 0.3); };
    pt(b, md, W, null, earth);
    // 27.11 логово: земляной подол под холмиком - логово на склоне ставится по самой высокой земле под основанием (siege.js
    // placeLair), и с низкой стороны под ним был бы зазор. Подол уходит в землю на 0.7; на ровном месте его не видно
    // Подол расширяется книзу (склон холмика, а не стенка) и зарос травой, как земля вокруг; у верха - голая земля
    if (LAIR_SKIRT) { const sk = new THREE.CylinderGeometry(1, 1.7, 0.7, 16, 2, true).translate(0, -0.34, 0).scale(sx * 0.98, 1, sz * 0.98); pt(b, sk, W, null, (c, x, y, z) => { const n = noise3(x * 6 + seed, y * 6, z * 6); c.set(EARTH).multiplyScalar(0.8 + n * 0.3); if (y < -0.08 - n * 0.1) c.lerp(_col.set(GRASS), 0.85).multiplyScalar(0.85 + n * 0.25); }); }
    // устье норы: земляной вал со срезанным лицом, на срезе чёрный провал
    const zc = 0.84, mouth = sph(1, 9, 5), mq = mouth.attributes.position;
    for (let i = 0; i < mq.count; i++) mq.setXYZ(i, mq.getX(i) * 0.33, Math.max(0, mq.getY(i) * 0.34), Math.min(zc, 0.6 + mq.getZ(i) * 0.3));
    mouth.computeVertexNormals(); pt(b, mouth, W, null, (c, x, y, z) => { earth(c, x, y * 0.4, z); c.multiplyScalar(0.82); });
    put(lb, 'ink', xf(paint(new THREE.CircleGeometry(1, 10), 0x000000), { s: [0.21, 0.24, 1], p: [0, 0.2, zc + 0.004] }));
    put(lb, 'ink', xf(paint(box(0.42, 0.06, 0.004), 0x000000), { p: [0, 0.03, zc + 0.004] }));
    // корни: обнимают устье с боков и сверху
    const root = (pts, r) => pt(b, tube(pts, (t) => r * (1 - 0.6 * t), 5, 6), 0x5a3d28, null, mottle(0.3, 30));
    root([V(-0.34, 0.44, 0.34), V(-0.37, 0.33, 0.68), V(-0.29, 0.12, 0.9), V(-0.38, 0.0, 1.02)], 0.036);
    root([V(0.3, 0.46, 0.36), V(0.36, 0.3, 0.7), V(0.3, 0.14, 0.88), V(0.44, 0.0, 0.98)], 0.032);
    root([V(-0.3, 0.3, 0.74), V(-0.1, 0.44, 0.88), V(0.14, 0.42, 0.88), V(0.3, 0.26, 0.82), V(0.5, 0.05, 0.84)], 0.03);
    // кривые колья: стоят, пока логово живо, и лежат, когда оно разорено
    for (let i = 0; i < 7; i++) {
      const a = (i < 4 ? -1 : 1) * (0.55 + (i % 4) * 0.3) + R(-0.06, 0.06), r = R(0.92, 1.12), x = Math.sin(a) * r, z = Math.cos(a) * r * 0.9 + 0.1, h = R(0.3, 0.5), rr = R(0.026, 0.036);
      stake(lb, h, rr, { p: [x, 0, z], r: [R(-0.3, 0.3) + 0.25 * Math.cos(a), R(0, 6), R(-0.3, 0.3) - 0.25 * Math.sin(a)] });
      stake(db, h, rr, { p: [x * 1.05, rr, z + 0.05], r: [PI / 2 - 0.05, 0, R(0, 6.28)] });
    }
    // табличка с рожей на кривом столбике
    const sg = bucket(); pole(sg, 'frame', [0, 0, 0], [0.03, 0.46, 0], 0.018, { seg: 4 }); beam(sg, 'planks', 0.26, 0.18, 0.02, { p: [0.03, 0.42, 0.015], r: [0, 0, 0.12] }, 1.1);
    const ib = bucket(); for (const s of [-1, 1]) put(ib, 'ink', paint(box(0.03, 0.045, 0.004), 0).translate(s * 0.055, 0.03, 0)); for (let i = 0; i < 4; i++) put(ib, 'ink', xf(paint(box(0.05, 0.012, 0.004), 0), { p: [-0.066 + i * 0.044, -0.04, 0], r: [0, 0, i % 2 ? 0.6 : -0.6] }));
    pour(sg, moveAll(ib, { p: [0.03, 0.42, 0.027], r: [0, 0, 0.12] }));
    pour(b, moveAll(sg, { p: [0.72, 0, 0.82], r: [0, -0.25, 0.08] }));
    put(b, 'paint', xf(cargoGeo('sack').clone(), { p: [-0.62, 0, 0.86], r: [0.2, 0.7, 1.2], s: 1.1 }));   // краденый мешок
    for (const [x, z, s] of [[-0.45, 0.12, 1], [0.2, -0.3, 0.8], [0.55, 0.25, 1.15]]) {   // мухоморы
      const y = sy * Math.sqrt(Math.max(0, 1 - (x / sx) ** 2 - (z / sz) ** 2)) - 0.02;
      pt(b, pipe(0.012 * s, 0.017 * s, 0.07 * s, 5), 0xf0e8d6, { p: [x, y + 0.03 * s, z] }); pt(b, new THREE.ConeGeometry(0.05 * s, 0.04 * s, 7), 0xc8402f, { p: [x, y + 0.085 * s, z] }, (c, px, py, pz) => { if (noise3(px * 70, py * 70, pz * 70) > 0.63) c.set(0xfff4e6); });
    }
    build(lb, live);
    [[0.02, 0.24, 0.03, 0.045, matGlow, 0.13], [-0.07, 0.13, 0.019, 0.03, matAmber, 0.21], [0.1, 0.11, 0.016, 0.026, matGlow, 0.17]].forEach(([x, y, r, gap, mat, per], i) => { const e = eyes(r, gap, mat); e.position.set(x, y, zc + 0.012); live.add(e); pairs.push({ e, ph: seed * 0.37 + i * 0.41, per }); });
    // разорённая нора: провал завален камнями и заколочен крест-накрест
    rock(db, 0.15, { p: [-0.07, 0.11, zc + 0.02], s: [1, 0.85, 0.6] }, 0x8d8a82, 1); rock(db, 0.12, { p: [0.11, 0.09, zc + 0.03], s: [1, 0.8, 0.6] }, 0x9a948a, 2); rock(db, 0.1, { p: [0.03, 0.29, zc], s: [1, 0.8, 0.6] }, 0x7d7a76, 3);
    for (const s of [-1, 1]) beam(db, 'planks', 0.62, 0.07, 0.02, { p: [0, 0.24, zc + 0.1], r: [-0.12, 0, s * 0.62] }, 1.05);
    build(db, dead);
  }
  build(b, g); g.add(live, dead);
  let gone = cleared, awake = true;
  const show = () => { live.visible = !gone; dead.visible = gone; };
  g.userData.setCleared = (v) => { gone = !!v; show(); };
  // знак набега (правило 34): awake - глаза в темноте смотрят и моргают; спит - глаз не видно
  g.userData.setAwake = (v) => { awake = v === 'one' ? 'one' : !!v; };   // 'one' - смотрит одна пара (тест руками 5, Б6: логово живо, знака нет)
  g.userData.update = (t) => {
    if (gone) return;
    if (kind === 'water') { live.children[0].rotation.y = t * 0.7; live.children[1].rotation.y = t * 2.1; spin.rotation.y = t * 0.45; spin.position.y = Math.sin(t * 2.2) * 0.008; }
    // знак набега: глаза смотрят из темноты почти всё время, изредка прячутся и моргают
    for (const q of pairs) { if (!awake || (awake === 'one' && q !== pairs[0])) { q.e.visible = false; continue; } const c = (t * q.per + q.ph) % 1, open = 1 - 0.9 * smooth(0.88, 0.92, c) * (1 - smooth(0.96, 1, c)), blink = Math.sin(t * 2.7 + q.ph * 20) > 0.94 ? 0.12 : 1; q.e.visible = open > 0.02; q.e.scale.set(1, open * blink, 1); }
  };
  g.userData.kind = kind; g.userData.radius = kind === 'water' ? 0.9 : 1.1;
  g.userData.exit = kind === 'water' ? { x: 0, y: 0, z: 0 } : { x: 0, y: 0, z: 1.05 };   // откуда вылезают чудики
  show(); g.userData.update(0);
  return g;
}

// ---------------------------------------------------------------- тачка (заглушка)

// Тачка носильщика, первое приближение: кузов из досок, одно колесо спереди (+Z - куда едет), две ручки назад, две ножки.
// userData.cargoAt - куда класть cargo(kind) (низ груза), userData.grip - где руки, userData.update(t, moving) крутит колесо.
// Потом её пересоберут по модели Лёши; имена в userData стоит сохранить.
export function wheelbarrow({ seed = 1 } = {}) {
  const g = new THREE.Group(), b = bucket(), wr = 0.075, ty = 0.15;
  for (const s of [-1, 1]) {   // оглобли: от оси колеса под кузовом к ручкам
    pole(b, 'frame', [s * 0.05, wr, 0.3], [s * 0.15, 0.24, -0.34], 0.013, { seg: 4, ends: 1 });
    pole(b, 'frame', [s * 0.12, 0, -0.1], [s * 0.12, ty, -0.08], 0.012, { seg: 4 });
  }
  put(b, 'planks', xf(planks(boxUV(box(0.26, 0.016, 0.3, 3, 1, 1)), W, 'x', 0.26, 3, seed, 0.2), { p: [0, ty, 0.02] }));   // дно
  for (const s of [-1, 1]) beam(b, 'planks', 0.016, 0.09, 0.32, { p: [s * 0.145, ty + 0.04, 0.02], r: [0, 0, -s * 0.3] }, 1.05);
  beam(b, 'planks', 0.28, 0.09, 0.016, { p: [0, ty + 0.04, 0.185], r: [0.3, 0, 0] }, 0.95); beam(b, 'planks', 0.28, 0.07, 0.016, { p: [0, ty + 0.03, -0.14], r: [-0.25, 0, 0] }, 0.95);
  build(b, g);
  const wb = bucket();   // колесо: обод, ступица и четыре спицы-доски
  pt(wb, new THREE.CylinderGeometry(wr, wr, 0.028, 9).rotateZ(PI / 2), 0x7a5230, null, (c, x, y, z) => { if (Math.hypot(y, z) > wr * 0.8) c.multiplyScalar(0.55); });
  for (let i = 0; i < 2; i++) pt(wb, box(0.034, wr * 1.5, 0.018), 0xc49a62, { r: [i * PI / 2, 0, 0] });
  pt(wb, box(0.11, 0.018, 0.018), 0x4d4a48);
  const wheel = build(wb); wheel.position.set(0, wr, 0.3); g.add(wheel);
  g.userData.wheel = wheel; g.userData.cargoAt = { x: 0, y: ty + 0.01, z: 0.02 }; g.userData.grip = { x: 0.15, y: 0.24, z: -0.34 };
  g.userData.update = (t, moving = true, speed = 0.6) => { if (moving) wheel.rotation.x = t * speed / wr; };   // speed - скорость хода, колесо катится без проскальзывания
  return g;
}

// ---------------------------------------------------------------- добыча чудика
// То, что чудик несёт над головой или что лежит на земле после него: груз, инструмент, вера (тёплый шар) или шар тотема (белый).
// Вера и шар светятся слабо: вора видно в темноте (поведение чудика, "Читаемость ночью").
const matFaith = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(1.9, 1.35, 0.45) }), matOrb = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(1.8, 1.8, 1.55) });
const orbGeo = new THREE.IcosahedronGeometry(0.05, 1);
export function lootMesh(l = {}) {
  let m;
  if (l.kind === 'cargo') m = cargo(l.cargo || 'sack');
  else if (l.kind === 'tool') m = tool(l.tool || 'hammer');
  else { m = new THREE.Mesh(orbGeo, l.kind === 'orb' ? matOrb : matFaith); m.userData.glow = true; }
  m.castShadow = false; return m;
}

// ---------------------------------------------------------------- 10. поправка 3.6: дальние земли
// Лёгкие модели кодом, тот же набор деталей: валуны на поле Ржаного дола, дубы Старой рощи, засидка Оленьего луга, олень,
// разбитый корабль на Отмели, ягодник Ягодного мыса, телега мельницы. Ветряная мельница дола - mill() выше.

// доска или брус от точки a до точки c: ширина w поперёк, толщина th; up - куда смотрит пласть
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _mm = new THREE.Matrix4();
function slat(b, key, a, c, w, th, up = [0, 1, 0], k = 1) {
  _z.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]); const len = _z.length(); _z.normalize();
  _y.set(...up); _x.crossVectors(_y, _z).normalize(); _y.crossVectors(_z, _x);
  const g = paint(boxUV(box(w, th, len), TILE, true), W, tone(k, 0.22, 25, hsh(a[0] * 7 + c[2] * 3) * 40));
  g.applyMatrix4(_mm.makeBasis(_x, _y, _z)); g.translate((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2); put(b, key, g);
}

// Валуны на поле: семь серых камней кучками, между ними бурьян. Поле расчищают плотники - userData.setLeft(k) 0..1:
// сколько камней ещё лежит (каждый камень - своя сетка, их всего семь). r - радиус поля
export function boulders({ seed = 1, r = 1.3 } = {}) {
  const rnd = mulberry32(seed * 31 + 7), g = new THREE.Group(), stones = [];
  const spots = [[-0.55, 0.3, 0.27], [0.5, -0.38, 0.33], [0.1, 0.58, 0.21], [-0.2, -0.6, 0.24], [0.72, 0.42, 0.19], [-0.82, -0.22, 0.17], [0.22, 0.04, 0.29]];
  spots.forEach(([x, z, sz], i) => {
    const b = bucket(), tint = [0x8d8a82, 0x9a948a, 0x7d7a76][i % 3];
    rock(b, sz, { p: [0, sz * 0.42, 0], s: [1, 0.72, 0.88], r: [0, rnd() * 6, 0] }, tint, i + seed);
    rock(b, sz * 0.45, { p: [sz * 0.85, sz * 0.18, sz * 0.25], s: [1, 0.7, 1] }, 0x8a857c, i + 9);
    if (i % 2) rock(b, sz * 0.32, { p: [-sz * 0.7, sz * 0.12, -sz * 0.4], s: [1, 0.65, 1] }, 0x97928a, i + 17);
    pt(b, new THREE.ConeGeometry(0.07, 0.16, 5), 0x7a8f3e, { p: [sz * 0.2, 0.08, -sz * 0.95] }, mottle(0.3, 30, i));   // бурьян у камня
    const m = build(b); m.position.set(x * r, 0, z * r); g.add(m); stones.push(m);
  });
  g.userData.setLeft = (k) => { const n = Math.ceil(Math.max(0, Math.min(1, k)) * stones.length - 1e-6); stones.forEach((m, i) => { m.visible = i < n; }); };
  g.userData.footprint = { w: 2 * r, d: 2 * r };
  return g;
}

// Старый дуб: толстый короткий ствол с корнями, три толстых сука и широкая комковатая крона тёмной зелени. Высота около 2.2
export function oak({ seed = 1 } = {}) {
  const rnd = mulberry32(seed * 17 + 3), R = (a, c) => a + (c - a) * rnd(), b = bucket();
  pole(b, 'logs', [0, -0.05, 0], [0.04, 1.0, 0.02], 0.2, { r2: 0.13, seg: 8 });
  for (let i = 0; i < 4; i++) { const a = i * PI / 2 + R(-0.3, 0.3); pole(b, 'logs', [0, 0.18, 0], [Math.cos(a) * 0.36, -0.03, Math.sin(a) * 0.36], 0.09, { r2: 0.04, seg: 5 }); }   // корни
  const tops = [];
  for (let i = 0; i < 3; i++) { const a = i / 3 * PI * 2 + R(0, 1), tx = Math.cos(a) * R(0.45, 0.62), tz = Math.sin(a) * R(0.45, 0.62), ty = R(1.25, 1.5); pole(b, 'logs', [0.03, 0.85, 0.01], [tx, ty, tz], 0.085, { r2: 0.045, seg: 6 }); tops.push([tx, ty, tz]); }
  const leaf = (x, y, z, r, k) => pt(b, sph(r, 7, 5), 0x4c6d2c, { p: [x, y, z], s: [1, 0.78, 1] }, (c, px, py, pz) => c.multiplyScalar(k * (0.78 + 0.42 * Math.min(1, Math.max(0, (py + r) / (2 * r)))) * (0.85 + noise3(px * 4 + seed, py * 4 + y, pz * 4) * 0.3)));
  leaf(0, 1.75, 0, 0.72, 1.0);
  tops.forEach(([x, y, z], i) => leaf(x * 1.25, y + 0.22, z * 1.25, R(0.46, 0.58), 0.92 + i * 0.05));
  for (let i = 0; i < 3; i++) { const a = R(0, 6.3); leaf(Math.cos(a) * 0.5, R(1.95, 2.15), Math.sin(a) * 0.5, R(0.32, 0.42), 1.08); }
  const g = build(b); g.userData.footprint = { w: 2.2, d: 2.2 }; g.userData.height = 2.6;
  return g;
}

// Засидка охотника на лугу: четыре жерди, площадка на высоте 0.95 с перильцами, на перилах прикрыта ветками, лестница
// приставлена спереди (+Z), крыша-навес из лапника. progress 0..1 - стройка: жерди растут, потом площадка, перила, крыша
export function huntStand({ progress = 1, seed = 7 } = {}) {
  const p = progress, b = bucket(), hw = 0.24, top = 0.95, kp = clamp(p / 0.4, 0.15, 1);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) pole(b, 'logs', [sx * (hw + 0.05), 0, sz * (hw + 0.05)], [sx * hw, (top + 0.42) * kp, sz * hw], 0.032, { r2: 0.026, seg: 5, ends: 1 });
  if (p >= 0.4) {
    for (let i = 0; i < 5; i++) beam(b, 'planks', 2 * hw + 0.1, 0.025, 0.1, { p: [0, top, -hw + 0.05 + i * 0.1] }, 1 + (i % 2) * 0.1);   // настил
    for (const sx of [-1, 1]) pole(b, 'frame', [sx * hw, top - 0.4, -hw], [-sx * hw, top - 0.02, hw], 0.014, { seg: 4 });   // раскосы
  }
  if (p >= 0.65) {
    for (const [a, c] of [[[-hw, top + 0.28, -hw], [hw, top + 0.28, -hw]], [[-hw, top + 0.28, -hw], [-hw, top + 0.28, hw]], [[hw, top + 0.28, -hw], [hw, top + 0.28, hw]]]) pole(b, 'frame', a, c, 0.014, { seg: 4 });
    for (let i = 0; i < 6; i++) pt(b, new THREE.ConeGeometry(0.09, 0.3, 5), 0x4f6a34, { p: [-hw + i * 0.1, top + 0.18, -hw - 0.03], r: [0.25, 0, (i % 2 ? 1 : -1) * 0.25] }, mottle(0.3, 20, i));   // ветки на перилах
    const lb = bucket(); for (const sx of [-1, 1]) pole(lb, 'planks', [sx * 0.08, 0, 0], [sx * 0.08, top + 0.1, 0], 0.012, { seg: 4 });
    for (let i = 0; i < 5; i++) pole(lb, 'planks', [-0.08, 0.15 + i * 0.18, 0], [0.08, 0.15 + i * 0.18, 0], 0.009, { seg: 4 });
    pour(b, moveAll(lb, { p: [0, 0, hw + 0.32], r: [-0.33, 0, 0] }));
  }
  if (p >= 1) {
    for (const s2 of [-1, 1]) put(b, 'cloth', sheet([-hw - 0.06, top + 0.42, s2 * 0.01], [hw + 0.06, top + 0.42, s2 * 0.01], [hw + 0.06, top + 0.34, s2 * (hw + 0.1)], [-hw - 0.06, top + 0.34, s2 * (hw + 0.1)], 3, 1, { color: (i) => [0x4c6a33, 0x587a3a, 0x46602e][i % 3] }));   // навес из лапника
    pt(b, box(0.05, 0.03, 0.3), 0x6b4a2e, { p: [hw - 0.06, top + 0.03, 0], r: [0, 0, 0] });   // колчан на настиле
  }
  const g = build(b); g.userData.footprint = { w: 0.7, d: 1.0 }; g.userData.top = top;
  return g;
}

// Олень: одна геометрия на всех (как зайцы в econ.js): тело, шея, голова, четыре ноги, рога, белое пятно хвоста. Высота около 0.42
const deerCache = {};
export function deerGeo() {
  if (deerCache.g) return deerCache.g;
  const b = bucket(), C = 0x9a6a40;
  pt(b, sph(0.1, 8, 6), C, { s: [0.75, 0.72, 1.45], p: [0, 0.3, 0] }, (c, x, y) => c.multiplyScalar(y < 0.27 ? 1.18 : 1));
  pole(b, 'paint', [0, 0.34, 0.11], [0, 0.46, 0.17], 0.035, { hex: C, seg: 5 });
  pt(b, sph(0.045, 6, 5), 0x8f6040, { s: [0.8, 0.85, 1.5], p: [0, 0.48, 0.21] });
  for (const sx of [-1, 1]) { pole(b, 'paint', [sx * 0.02, 0.51, 0.19], [sx * 0.07, 0.62, 0.16], 0.007, { hex: 0xd9c49a, seg: 3 }); pole(b, 'paint', [sx * 0.05, 0.57, 0.17], [sx * 0.09, 0.6, 0.22], 0.005, { hex: 0xd9c49a, seg: 3 }); pt(b, new THREE.ConeGeometry(0.018, 0.05, 4), C, { p: [sx * 0.04, 0.53, 0.18], r: [0, 0, -sx * 1.0] }); }
  for (const [x, z] of [[-0.045, 0.1], [0.045, 0.1], [-0.045, -0.1], [0.045, -0.1]]) pole(b, 'paint', [x, 0.26, z], [x, 0, z], 0.013, { r2: 0.009, hex: 0x7a5232, seg: 4 });
  pt(b, sph(0.025, 5, 4), 0xf0e8d8, { p: [0, 0.32, -0.15] });
  return (deerCache.g = merge(b.paint));
}

// Разбитый корабль на мели: корпус лежит на боку, нос в песке. Шпангоуты торчат рёбрами, обшивка местами отодрана,
// сломанная мачта с обрывком паруса. Корабль разбирают в три части (корма с мачтой, середина, нос) -
// userData.setParts(n) 0..3: сколько частей уже разобрано (их сетки прячутся). Киль остаётся. Длина около 2.2, нос на +Z
export function wreck({ seed = 9 } = {}) {
  const g = new THREE.Group(), L = 1.1, H = 0.42, rnd = mulberry32(seed * 7 + 1);
  const keel = bucket(); beam(keel, 'logs', 0.07, 0.07, 2 * L + 0.2, { p: [0, 0.03, 0] }, 0.8);
  pole(keel, 'logs', [0, 0.03, L + 0.05], [0, H + 0.25, L + 0.2], 0.04, { seg: 5, ends: 1, k: 0.8 });   // форштевень
  g.add(build(keel));
  // Корпус - три куска полукруглой обшивки (корыто из досок, открытое вверх): корма, середина, нос. Снаружи доски
  // полосами, внутри темнее; в обшивке дыры (тёмные полосы). Сверху торчат рёбра-шпангоуты
  const shell = (r0, r1, z0, z1, k) => {
    const b = bucket(), len = z1 - z0, zc = (z0 + z1) / 2;
    const out = new THREE.CylinderGeometry(r1, r0, len, 10, 3, true, -PI / 2, PI).rotateX(PI / 2);
    out.scale(1, 0.95, 1); out.translate(0, Math.max(r0, r1) * 0.95, zc);
    put(b, 'planks', paintFaces(boxUV(out, 0.45), W, (c, x, y, z) => c.multiplyScalar((Math.floor(y / 0.085) + k) % 4 === 2 && hsh(Math.floor(z * 6) + k) > 0.55 ? 0.28 : (0.75 + 0.35 * hsh(Math.floor(y / 0.085) * 3.1 + k)))));
    const inn = new THREE.CylinderGeometry(r1 * 0.93, r0 * 0.93, len, 10, 1, true, -PI / 2, PI).rotateX(PI / 2); inn.scale(-1, 0.95, 1); inn.computeVertexNormals();   // вывернута: видна изнутри
    inn.translate(0, Math.max(r0, r1) * 0.95 + 0.02, zc); put(b, 'paint', paint(inn, 0x4a3420));
    for (const z of [z0 + 0.08, zc, z1 - 0.08]) { const t = (z - z0) / len, r = r0 + (r1 - r0) * t; for (const sx of [-1, 1]) pole(b, 'frame', [sx * r * 0.95, r * 0.95, z], [sx * r * (1.02 + 0.08 * rnd()), r * 0.95 + 0.14 + 0.12 * rnd(), z], 0.022, { seg: 4, ends: 1 }); }
    return b;
  };
  const parts = [];
  [[0.36, 0.42, -L, -L / 3], [0.42, 0.42, -L / 3, L / 3], [0.42, 0.1, L / 3, L]].forEach(([r0, r1, z0, z1], k) => {
    const b = shell(r0, r1, z0, z1, k);
    if (k === 0) {   // корма: сломанная мачта лежит поперёк, на ней обрывок паруса; кормовая палуба
      pole(b, 'logs', [0, 0.1, -0.25], [0.04, 0.85, -0.32], 0.05, { seg: 6, ends: 1 });
      pole(b, 'logs', [0.12, 0.55, -0.42], [1.15, 0.05, -0.62], 0.045, { seg: 6, ends: 2 });
      put(b, 'cloth', sheet([0.3, 0.45, -0.48], [0.9, 0.12, -0.56], [0.86, 0.02, -0.18], [0.36, 0.22, -0.12], 3, 2, { color: (i, j) => [0xd8ccb0, 0xcabd9c, 0xbdb08e][(i + j) % 3], sag: (u, v) => [0, -0.05 * Math.sin(u * PI) * Math.sin(v * PI), 0] }));
      beam(b, 'planks', 0.62, 0.03, 0.34, { p: [0, H * 0.95, -L + 0.2], r: [0.1, 0, 0] }, 0.85);
    }
    if (k === 2) for (let i = 0; i < 3; i++) rock(b, 0.07 + 0.02 * i, { p: [0.5 - i * 0.32, 0.03, L * 0.7 + i * 0.12], s: [1, 0.6, 1] }, 0xb7a780, i);   // камни у носа
    const m = build(b); g.add(m); parts.push(m);
  });
  // корпус на боку: всё повалено вбок и чуть утоплено (econ.js ставит модель ниже земли)
  for (const o of g.children) { o.rotation.z = -0.42; o.position.y = -0.03; }   // днищем к берегу, пробоиной к морю
  g.userData.setParts = (n) => parts.forEach((m, i) => { m.visible = i >= n; });
  g.userData.footprint = { w: 1.2, d: 2.4 };
  return g;
}

// Ягодник: пять кустов полукругом, на них гроздья ягод, рядом пустая корзина. userData.setRipe(n) 0..4 - на скольких
// кустах висят спелые ягоды (их сетки прячутся, когда корзину унесли)
export function berryPatch({ seed = 5 } = {}) {
  const g = new THREE.Group(), b = bucket(), rnd = mulberry32(seed * 13 + 5), clusters = [];
  const bushes = [[-0.55, -0.1], [-0.25, -0.42], [0.18, -0.48], [0.55, -0.2], [0.1, 0.05]];
  bushes.forEach(([x, z], i) => { for (let k = 0; k < 3; k++) pt(b, sph(0.17 + 0.04 * rnd(), 7, 5), [0x46672c, 0x507533, 0x3f5e28][(i + k) % 3], { p: [x + (k - 1) * 0.1, 0.13 + (k === 1 ? 0.06 : 0), z + 0.05 * (k % 2)], s: [1, 0.8, 1] }, mottle(0.3, 9, i * 3 + k)); });
  // пустая корзина у куста
  put(b, 'paint', xf(paintFaces(new THREE.CylinderGeometry(0.09, 0.065, 0.1, 8, 2, true), 0xb8894a, (c, x, y, z) => c.multiplyScalar((Math.floor((y + 0.05) / 0.05) + Math.round(Math.atan2(z, x) / (PI / 4))) % 2 ? 0.72 : 1.08)), { p: [0.42, 0.05, 0.25] }));
  pt(b, disc(0.065, 8).rotateX(-PI / 2), 0x6b4a2e, { p: [0.42, 0.006, 0.25] });
  build(b, g);
  bushes.slice(0, 4).forEach(([x, z], i) => { const cb = bucket(); for (let k = 0; k < 7; k++) { const a = k * 0.9 + i, r = 0.14 + 0.04 * (k % 2); pt(cb, sph(0.028, 5, 4), k % 3 ? 0xc0202e : 0x7a1a5e, { p: [x + Math.cos(a) * r, 0.16 + 0.07 * Math.sin(k * 1.7), z + Math.sin(a) * r * 0.8] }); } const m = build(cb); m.children.forEach((c) => { c.castShadow = false; }); g.add(m); clusters.push(m); });
  g.userData.setRipe = (n) => clusters.forEach((m, i) => { m.visible = i < n; });
  g.userData.setRipe(0); g.userData.footprint = { w: 1.4, d: 1.0 };
  return g;
}

// Телега мельницы: короб из досок на двух больших колёсах, оглобли вперёд (+Z) - её тянут, а не толкают. Шесть мешков
// в два ряда: userData.slots - куда класть груз (низ мешка), userData.grip - где руки возчика (концы оглобель),
// userData.update(t, moving, speed) крутит колёса. Длина около 1.0
export function telega({ seed = 3 } = {}) {
  const g = new THREE.Group(), b = bucket(), wr = 0.17, by = 0.24, bw = 0.42, bl = 0.62;
  put(b, 'planks', xf(planks(boxUV(box(bw, 0.02, bl, 3, 1, 1)), W, 'x', bw, 3, seed, 0.2), { p: [0, by, 0] }));   // дно
  for (const sx of [-1, 1]) beam(b, 'planks', 0.02, 0.1, bl, { p: [sx * (bw / 2 + 0.01), by + 0.06, 0] }, 1.05);
  for (const sz of [-1, 1]) beam(b, 'planks', bw, 0.08, 0.02, { p: [0, by + 0.05, sz * (bl / 2 + 0.01)] }, 0.95);
  for (const sx of [-1, 1]) pole(b, 'frame', [sx * 0.12, by - 0.03, -bl / 2 + 0.05], [sx * 0.2, 0.32, bl / 2 + 0.42], 0.015, { seg: 4, ends: 1 });   // оглобли
  pole(b, 'frame', [-0.2, 0.32, bl / 2 + 0.36], [0.2, 0.32, bl / 2 + 0.36], 0.012, { seg: 4 });   // поперечина
  pole(b, 'frame', [-bw / 2 - 0.08, wr, 0], [bw / 2 + 0.08, wr, 0], 0.02, { seg: 5, ends: 2 });   // ось
  build(b, g);
  const wheels = [];
  for (const sx of [-1, 1]) {
    const wb = bucket();
    pt(wb, new THREE.TorusGeometry(wr, 0.022, 4, 12).rotateY(PI / 2), 0x6a4a2c);
    for (let i = 0; i < 3; i++) pt(wb, box(0.02, wr * 2, 0.022), 0xa07a4a, { r: [i * PI / 3, 0, 0] });
    pt(wb, new THREE.CylinderGeometry(0.035, 0.035, 0.06, 7).rotateZ(PI / 2), 0x4d4a48);
    const w = build(wb); w.position.set(sx * (bw / 2 + 0.06), wr, 0); g.add(w); wheels.push(w);
  }
  g.userData.slots = [[-0.1, -0.18], [0.1, -0.18], [-0.1, 0.02], [0.1, 0.02], [-0.1, 0.2], [0.1, 0.2]].map(([x, z], i) => ({ x, y: by + 0.01 + (i > 3 ? 0.02 : 0), z }));
  g.userData.cargoAt = g.userData.slots[0]; g.userData.grip = { x: 0, y: 0.32, z: bl / 2 + 0.42 };
  g.userData.update = (t, moving = true, speed = 0.3) => { if (moving) wheels.forEach((w) => { w.rotation.x = t * speed / wr; }); };
  return g;
}

export { cargoGeo, toolGeo, fishGeo, matCloth, matNet };

// ---------------------------------------------------------------- факел (тест руками 3, п.27)
// Маленький факел на жерди: жердь в рост жителя (0.42), обмотка и чаша наверху, пламя - два конуса ярче единицы
// (постобработка даёт свечение). userData.update(t) - пламя дрожит; userData.flame - группа пламени
export function torch({ seed = 1 } = {}) {
  const b = bucket(), H = 0.42;
  pole(b, 'paint', [0, 0, 0], [0, H, 0], 0.016, { r2: 0.013, seg: 5, hex: 0x6e4a2c });   // крашеная жердь: весь факел - одна сетка и пламя
  pt(b, new THREE.CylinderGeometry(0.03, 0.02, 0.05, 7), 0x4a3a2a, { p: [0, H + 0.01, 0] }, mottle(0.3, 40, seed));   // обмотка
  pt(b, new THREE.CylinderGeometry(0.042, 0.026, 0.035, 8, 1, true), IRON, { p: [0, H + 0.04, 0] });                     // чаша
  pt(b, new THREE.ConeGeometry(0.05, 0.03, 6), 0x6b5038, { p: [0, 0.015, 0] }, mottle(0.3));                              // земля у основания
  const g = build(b);
  const flame = new THREE.Group(); flame.position.set(0, H + 0.055, 0); g.add(flame);
  const outer = new THREE.Mesh(new THREE.ConeGeometry(0.034, 0.11, 7).translate(0, 0.05, 0), matFlame), core = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.065, 6).translate(0, 0.03, 0), matFlameCore);
  for (const m of [outer, core]) { m.castShadow = false; flame.add(m); }
  const ph = hsh(seed) * 10;
  g.userData.flame = flame; g.userData.top = H + 0.1;
  g.userData.update = (t) => { const f = 1 + Math.sin(t * 13 + ph) * 0.1 + Math.sin(t * 7.3 + ph * 2) * 0.08; flame.scale.set(1 + (f - 1) * 0.5, f, 1 + (f - 1) * 0.5); flame.rotation.z = Math.sin(t * 5 + ph) * 0.08; };
  return g;
}
