// Житель на скелете Mixamo (assets/anim/villager.glb): одна модель, 58 клипов и замены, у каждого жителя свой микшер.
// Здесь всё, что нужно игре и пробе (lab-anim.js): загрузка один раз, житель по типу (крестьянин, женщина, ребёнок, бродяга),
// смена клипа с плавным переходом, шаг в ногу с землёй, доворот костей поверх клипа и редкое обновление дальних жителей.
// Таблица клипов и заметки - assets/anim/villager-clips.md.
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { loadGLB, loadTex } from './assets.js';
import { spearPose, boatPose } from './rig-poses.js';

export const COLORS = ['green', 'blue', 'brown', 'yellow'];
// клипы ходьбы: у них в метаданных есть путь за цикл (stride), скорость клипа подгоняется под скорость жителя
const LOCO = new Set(['walk', 'run', 'kid_run', 'carry_walk', 'sad_walk', 'patrol', 'cart_walk']);

// ---------- текстуры и волосы (их же берёт проба lab-anim.js) ----------
// светлые волосы женщины: перекрашиваем остров волос в атласе крестьянина (слева посередине) из каштанового в пшеничный
export function blondeTexture(img) {
  const w = img.width, h = img.height, c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, w, h);
  const x1 = Math.round(w * 0.39), y0 = Math.round(h * 0.29), y1 = Math.round(h * 0.76), d = g.getImageData(0, y0, x1, y1 - y0), P = d.data;
  for (let i = 0; i < P.length; i += 4) {
    if (P[i] - P[i + 2] < 14) continue;   // серый фон атласа не трогаем
    const t = Math.min(1, (0.3 * P[i] + 0.59 * P[i + 1] + 0.11 * P[i + 2]) / 125);
    P[i] = 150 + 98 * t; P[i + 1] = 108 + 112 * t; P[i + 2] = 52 + 98 * t;
  }
  g.putImageData(d, 0, y0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; return t;
}

// грязная одежда бродяги: где атласы зелёного и коричневого крестьянина различаются - там ткань; её серим и темним, кожу не трогаем
export function dirtyTexture(brown, green) {
  const w = brown.width, h = brown.height, c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(green, 0, 0, w, h); const G = g.getImageData(0, 0, w, h).data;
  g.drawImage(brown, 0, 0, w, h); const img = g.getImageData(0, 0, w, h), P = img.data;
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const GW = 17, blot = new Float32Array(GW * GW).map(() => rnd());   // крупные пятна грязи, плавные (сетка 16x16 с интерполяцией)
  const noise = (x, y) => { const fx = x / w * (GW - 1), fy = y / h * (GW - 1), ix = Math.min(GW - 2, fx | 0), iy = Math.min(GW - 2, fy | 0), u = fx - ix, v = fy - iy;
    const a = blot[iy * GW + ix], b = blot[iy * GW + ix + 1], c = blot[(iy + 1) * GW + ix], d = blot[(iy + 1) * GW + ix + 1]; return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, d = Math.abs(P[i] - G[i]) + Math.abs(P[i + 1] - G[i + 1]) + Math.abs(P[i + 2] - G[i + 2]);
    const cloth = Math.min(1, Math.max(0, (d - 18) / 30)); if (!cloth) continue;
    const l = 0.3 * P[i] + 0.59 * P[i + 1] + 0.11 * P[i + 2], b = 0.8 + 0.3 * noise(x, y);
    const r = (l * 0.5 + P[i] * 0.5) * 0.92 * b + 6, gg = (l * 0.5 + P[i + 1] * 0.5) * 0.88 * b + 5, bb = (l * 0.5 + P[i + 2] * 0.5) * 0.8 * b + 3;
    P[i] += (r - P[i]) * cloth; P[i + 1] += (gg - P[i + 1]) * cloth; P[i + 2] += (bb - P[i + 2]) * cloth;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; return t;
}

// Цвета ролей (решение Лёши 17:00, правило 12): ткань - там, где атласы зелёного и коричневого крестьянина различаются
// (как у грязной одежды бродяги). Остров волос (слева посередине атласа) не трогаем.
function clothMask(a, b, w, h) {
  const m = new Float32Array(w * h), x1 = w * 0.39, y0 = h * 0.29, y1 = h * 0.76;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (x < x1 && y > y0 && y < y1) continue;
    const i = (y * w + x) * 4, d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    m[y * w + x] = Math.min(1, Math.max(0, (d - 18) / 30));
  }
  return m;
}
function atlas(img, other) {
  const w = img.width, h = img.height, c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(other, 0, 0, w, h); const O = g.getImageData(0, 0, w, h).data;
  g.drawImage(img, 0, 0, w, h); const d = g.getImageData(0, 0, w, h);
  return { c, g, d, P: d.data, w, h, mask: clothMask(d.data, O, w, h) };
}
const texOf = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; return t; };
// работник: бирюзовая, голубоватая одежда - синий атлас, ткань сдвинута к бирюзе и чуть светлее
export function tealTexture(blue, brown) {
  const A = atlas(blue, brown), P = A.P;
  for (let k = 0; k < A.mask.length; k++) { const m = A.mask[k]; if (!m) continue; const i = k * 4, l = 0.3 * P[i] + 0.59 * P[i + 1] + 0.11 * P[i + 2];
    const r = l * 0.55, g = l * 1.18 + 18, b = l * 1.12 + 22; P[i] += (r - P[i]) * m; P[i + 1] += (Math.min(255, g) - P[i + 1]) * m; P[i + 2] += (Math.min(255, b) - P[i + 2]) * m; }
  A.g.putImageData(A.d, 0, 0); return texOf(A.c);
}
// безработный: коричневая одежда с красным поясом. Пояс в коричневом атласе уже красноватый - делаем его ярко-красным:
// красная полоса на тунике (верхняя правая часть атласа), где красного заметно больше зелёного и синего
export function beltTexture(brown) {
  const w = brown.width, h = brown.height, c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(brown, 0, 0, w, h);
  const x0 = Math.round(w * 0.5), y1 = Math.round(h * 0.4), d = g.getImageData(x0, 0, w - x0, y1), P = d.data;
  for (let i = 0; i < P.length; i += 4) { const red = P[i] - Math.max(P[i + 1], P[i + 2]); if (red < 40) continue; const k = Math.min(1, (red - 40) / 30);
    P[i] += (Math.min(255, P[i] * 1.35 + 20) - P[i]) * k; P[i + 1] += (P[i + 1] * 0.45 - P[i + 1]) * k; P[i + 2] += (P[i + 2] * 0.45 - P[i + 2]) * k; }
  g.putImageData(d, x0, 0); return texOf(c);
}

// размер головы по вершинам, которые держит кость головы (в её координатах): по нему кроятся волосы
export function headBox(skin, head) {
  const sk = skin.skeleton, hi = sk.bones.indexOf(head), inv = sk.boneInverses[hi], g = skin.geometry;
  const p = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, v = new THREE.Vector3(), box = new THREE.Box3();
  for (let i = 0; i < p.count; i++) for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === hi && sw.getComponent(i, k) > 0.6) box.expandByPoint(v.fromBufferAttribute(p, i).applyMatrix4(inv));
  return box;
}
// распущенные волосы и две пряди спереди: низкополигональные, вешаются на кость головы
// Пункт 16 теста руками 2 ("волосы деревянные"): было - плоская заливка гранями и блик, как у доски. Стало - гладкие нормали,
// матовый материал без отражения неба, пряди тоном (светлее-темнее полосами сверху вниз), низ рваный; распущенные волосы
// и пряди висят на шарнире у макушки и покачиваются (hairSway, каждый кадр в update), отставая от поворота головы.
let hairMat = null;
export function makeHair(box, color) {
  const g = new THREE.Group();
  const mat = hairMat || (hairMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, envMapIntensity: 0.12, side: THREE.DoubleSide }));
  const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3()), base = new THREE.Color(color);
  // пряди: тон по углу (полосы вдоль волос) и чуть темнее к низу и у корней
  const strands = (geo, len, seed) => { const p = geo.attributes.position, col = new Float32Array(p.count * 3), q = new THREE.Color();
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(x, z);
      const band = 0.8 + 0.22 * Math.abs(Math.sin(a * 19 + seed)) * (0.6 + 0.4 * Math.sin(a * 5 + seed * 2)), v = -y / len;
      q.copy(base).multiplyScalar(band * (0.95 - 0.12 * Math.max(0, v - 0.6)) * (y > -len * 0.06 ? 0.9 : 1)); col[i * 3] = q.r; col[i * 3 + 1] = q.g; col[i * 3 + 2] = q.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); return geo; };
  // распущенные волосы сзади: полуцилиндр от макушки до лопаток, книзу шире, низ рваный. Шарнир - у макушки
  const len = s.y * 1.95, back = new THREE.CylinderGeometry(s.x * 0.54, s.x * 0.6, len, 24, 6, true, Math.PI * 0.6, Math.PI * 0.8);
  back.translate(0, -len / 2, 0);
  const bp = back.attributes.position;
  for (let i = 0; i < bp.count; i++) { const y = bp.getY(i); if (y < -len * 0.93) bp.setY(i, y - Math.abs(Math.sin(i * 2.7)) * s.y * 0.2); }
  back.computeVertexNormals(); strands(back, len, 1);
  const mane = new THREE.Mesh(back, mat); mane.position.set(c.x, c.y + s.y * 0.35, c.z - s.z * 0.02); mane.rotation.x = -0.06; g.add(mane);
  // две пряди спереди по бокам лица, до груди
  const locks = [];
  for (const k of [-1, 1]) {
    const lg = new THREE.CylinderGeometry(s.x * 0.08, s.x * 0.035, s.y * 1.4, 7, 3); lg.translate(0, -s.y * 0.775, 0); strands(lg, s.y * 1.55, k * 3);
    const lk = new THREE.Mesh(lg, mat);
    lk.position.set(c.x + k * s.x * 0.5, c.y + s.y * 0.22, c.z + s.z * 0.1); lk.rotation.z = k * 0.12; lk.rotation.x = 0.18; g.add(lk); locks.push(lk);
  }
  g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  g.userData.sway = { mane, locks, ph: Math.random() * 6, last: null, lag: 0 };
  return g;
}
// покачивание: лёгкое дыхание плюс отставание от поворота головы (волосы догоняют)
const _hq = new THREE.Quaternion();
export function hairSway(hair, head, dt, time) {
  const w = hair.userData.sway; if (!w) return;
  head.getWorldQuaternion(_hq);
  if (w.last) { const turn = 2 * Math.acos(Math.min(1, Math.abs(w.last.dot(_hq)))); w.lag += (Math.min(0.5, turn / Math.max(dt, 1e-3) * 0.04) - w.lag) * Math.min(1, dt * 4); } else w.last = new THREE.Quaternion();
  w.last.copy(_hq);
  const t = time + w.ph, a = Math.sin(t * 2.1) * 0.035 + w.lag * 0.5, b = Math.sin(t * 1.6 + 1) * 0.04;
  w.mane.rotation.x = -0.06 + a; w.mane.rotation.z = b;
  w.locks.forEach((l, i) => { l.rotation.x = 0.08 + a * 0.8 + Math.sin(t * 2.6 + i) * 0.03; l.rotation.z = (i ? 0.12 : -0.12) + b * 0.6; });
}

// ---------- инструменты в правой руке ----------
// Заглушки: черенок вдоль оси X кисти (сквозь кулак). Геометрия и материалы общие, у жителя - только своя группа.
// кузня (решение Лёши 21:51): рогатку заменили лук и копьё. shoot / bow_shoot - лук, spear_stab - копьё (клип hit, удар вперёд)
export const TOOL = { scythe: 'scythe', sweep: 'broom', chop: 'axe', chop2: 'axe', split: 'axe', hammer: 'hammer', forge: 'hammer', saw: 'saw', shoot: 'bow', bow_shoot: 'bow', sling: 'sling', spear_stab: 'spear_thrust', spear_hold: 'spear' };
// в какой руке: лук - в левой (в клипе "Shooting Arrow" левая держит лук, правая тянет тетиву), остальное - в правой
export const TOOL_HAND = { bow: 'LeftHand' };
// Хват (поворот заготовки в кисти). Ось Y кисти идёт к пальцам; рукоять должна идти поперёк пальцев, сквозь кулак.
// Пункт 10 теста руками: молот лежал вдоль оси X кисти - в замахе головой вниз и вбок, удар выглядел как рубка сбоку.
// Поворот вокруг X ставит рукоять вдоль оси Z кисти: в замахе голова вверху, удар клипом hammer идёт сверху вниз
// (подобрано по снимкам lab-anim, /shots/p1-hammer-grip.png)
// Копьё: в стойке древко вдоль руки остриём вверх (ось -Y кисти), в выпаде - вдоль кисти остриём вперёд (spear_thrust).
// Лук - вдоль оси X кисти, как прежние инструменты: в клипе выстрела стоит вертикально
// Пункт 9 и 17 теста руками 2 (хват): лук лежал плашмя - тетива смотрела в тыльную сторону кисти. Теперь хват задаётся
// базисом: куда в кисти идут оси X, Y, Z заготовки. Лук: плечи вдоль оси X кисти (сквозь кулак, в выстреле - вертикально),
// тетива - к лучнику (ось -Y кисти, к запястью). Коса: лезвие внизу, у земли. Копьё сторожа - двумя руками (rig-poses.js).
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1], NX = [-1, 0, 0], NY = [0, -1, 0], NZ = [0, 0, -1];
const GRIP = { hammer: [Math.PI / 2, 0, 0], spear: [0, 0, Math.PI], spear_thrust: [0, 0, 0],
  bow: { basis: [Z, X, Y] }, scythe: { basis: [NY, X, NZ] }, axe: { basis: [Y, X, NZ] } };
const _gm = new THREE.Matrix4(), _gv = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
let toolMats = null; const toolGeo = {};
export function makeTool(kind) {
  if (!toolMats) toolMats = { wood: new THREE.MeshStandardMaterial({ color: 0x8a6238, roughness: 0.9, flatShading: true }), iron: new THREE.MeshStandardMaterial({ color: 0x8d9298, roughness: 0.5, metalness: 0.6, flatShading: true }), straw: new THREE.MeshStandardMaterial({ color: 0xc9a45a, roughness: 1, flatShading: true }) };
  const parts = toolGeo[kind] || (toolGeo[kind] = (() => {
    const P = [], stick = (len, r, off) => P.push([new THREE.CylinderGeometry(r, r, len, 6).translate(0, off, 0), 'wood']);
    const head = (geo, mat, x, y, z, ry = 0) => P.push([geo.rotateY(ry).translate(x, y, z), mat]);
    if (kind === 'scythe') { stick(0.36, 0.006, -0.06); head(new THREE.BoxGeometry(0.16, 0.004, 0.022), 'iron', 0.075, -0.235, 0, 0.25); }
    if (kind === 'broom') { stick(0.3, 0.006, -0.06); head(new THREE.ConeGeometry(0.035, 0.09, 7), 'straw', 0, -0.24, 0); }
    if (kind === 'axe') { stick(0.16, 0.005, 0.02); head(new THREE.BoxGeometry(0.012, 0.04, 0.045), 'iron', 0, 0.09, 0.02); }
    if (kind === 'hammer') { stick(0.12, 0.005, 0.01); head(new THREE.BoxGeometry(0.022, 0.022, 0.05), 'iron', 0, 0.07, 0); }
    if (kind === 'saw') head(new THREE.BoxGeometry(0.004, 0.035, 0.2), 'iron', 0, 0, 0.1);
    // рогатка сторожа: рукоять в кулаке и развилка из двух рожек, между ними - ремешок
    if (kind === 'sling') { stick(0.07, 0.006, 0.0); for (const sz of [-1, 1]) head(new THREE.CylinderGeometry(0.005, 0.006, 0.06, 5).rotateX(sz * 0.45), 'wood', 0, 0.06, sz * 0.013); head(new THREE.BoxGeometry(0.004, 0.006, 0.04), 'straw', 0, 0.088, 0); }
    // лук: дуга из двух плеч через кулак (вдоль Y заготовки), тетива по хорде чуть позади
    if (kind === 'bow') { for (const sy of [-1, 1]) { P.push([new THREE.CylinderGeometry(0.004, 0.006, 0.12, 5).rotateX(sy * -0.38).translate(0, sy * 0.058, -0.022), 'wood']); } P.push([new THREE.CylinderGeometry(0.0015, 0.0015, 0.225, 3).translate(0, 0, -0.046), 'straw']); }
    // копьё: длинное древко (вперёд от кулака 0.34, назад 0.2) и железный наконечник
    if (kind === 'spear' || kind === 'spear_thrust' || kind === 'spear2') { stick(0.54, 0.0055, 0.07); head(new THREE.ConeGeometry(0.012, 0.06, 5), 'iron', 0, 0.37, 0); }
    // весло рыбака: черенок и лопасть; острога: древко и три зубца
    if (kind === 'oar') { stick(0.4, 0.005, 0.08); head(new THREE.BoxGeometry(0.004, 0.11, 0.035), 'wood', 0, 0.3, 0); }
    if (kind === 'gig') { stick(0.46, 0.005, 0.1); for (const sx of [-1, 0, 1]) head(new THREE.ConeGeometry(0.0035, 0.045, 4), 'iron', sx * 0.009, 0.35, 0); head(new THREE.BoxGeometry(0.024, 0.005, 0.005), 'iron', 0, 0.33, 0); }
    return P;
  })());
  const g = new THREE.Group();
  for (const [geo, m] of parts) { const mesh = new THREE.Mesh(geo, toolMats[m]); mesh.castShadow = true; g.add(mesh); }
  g.rotation.z = Math.PI / 2;   // ось Y заготовки -> ось X кисти (пила, метла - как было)
  const gr = GRIP[kind];
  if (gr && gr.basis) { _gm.makeBasis(..._gv.map((v, i) => v.fromArray(gr.basis[i]))); g.rotation.setFromRotationMatrix(_gm); }
  else if (gr) g.rotation.set(...gr);
  return g;
}

// ---------- одежда по профессиям (пункт 17 теста руками 2) ----------
// Шляпа подходит только жнецу (фермеру); у остальных - свой головной убор на кости головы и свой цвет ткани (атлас
// перекрашен по маске ткани, как у бродяги), плюс накладки: фартук, колчан, лук за спиной. Всё - жёсткие детали на костях.
// hat - соломенная шляпа из файла; tint - цвет ткани (RGB 0..255, на яркость атласа); cap - головной убор; gear - накладки.
// glow - доля собственного свечения убора (читается в тени и издалека).
export const ARCHER_ACCENT = true, ARCHER_BRIGHT = false, ARCHER_CAPE = 0x9e3a2b;   // В1 раунда 6: плащ лучника, кирпичный
// В раунда 6 (Лёша 27.11 08:20): чёлка проступала сквозь капюшон. true - глубокий замкнутый капюшон, вырез только под лицо (capMesh);
// false - прежний капюшон с клином выреза до макушки
export const ARCHER_HOOD_DEEP = true;
export const PROFS = {
  carpenter: { tint: [176, 112, 52], cap: 'cap', capHex: 0x7a3f22, gear: ['apron'] },
  // тест руками 6, В1: лучник в зелёном сливался с травой. Решение Лёши 27.11 08:11: плащ-накидка на плечи и спину,
  // приглушённый красновато-кирпичный (не ярко-красный), чуть качается при ходьбе; капюшон и колчан - как были.
  // Сверху, с высоты игры, видна спина - плащ её закрывает. ARCHER_ACCENT = false - лучник без плаща, как было.
  // Первый вариант (ярко-оранжевые капюшон и плащ, жёлтый колчан): ARCHER_BRIGHT = true.
  archer: !ARCHER_ACCENT ? { tint: [78, 120, 58], cap: 'hood', capHex: 0x3f6a33, gear: ['quiver'] }
    : ARCHER_BRIGHT ? { tint: [70, 112, 52], cap: 'hood', capHex: 0xff6a10, capeHex: 0xff6a10, glow: 0.22, gear: ['cape', 'quiver_bright'] }
    : { tint: [78, 120, 58], cap: 'hood', capHex: 0x3f6a33, capeHex: ARCHER_CAPE, capeGlow: 0.1, gear: ['cape', 'quiver'] },
  hunter: { tint: [120, 92, 60], cap: 'fur', capHex: 0x6b4a2e, gear: ['quiver'] },
  spear: { tint: [150, 52, 44], cap: 'helmet', capHex: 0x8d9298, gear: ['belt'] },
  fisher: { tint: [70, 104, 140], cap: 'beanie', capHex: 0x2f4a66, gear: [] },
  sawyer: { tint: [168, 60, 48], cap: 'bandana', capHex: 0x2d4a2a, gear: [] },
  reaper: { tint: [196, 170, 110], hat: true, gear: [] },
  smith: { tint: [70, 66, 62], cap: 'band', capHex: 0x3a2a1e, gear: ['apron_dark'] },
};
// атлас с перекрашенной тканью: цвет rgb на яркость исходной ткани
export function tintTexture(base, other, rgb) {
  const A = atlas(base, other), P = A.P;
  for (let k = 0; k < A.mask.length; k++) { const m = A.mask[k]; if (!m) continue; const i = k * 4, l = (0.3 * P[i] + 0.59 * P[i + 1] + 0.11 * P[i + 2]) / 128;
    P[i] += (Math.min(255, rgb[0] * l) - P[i]) * m; P[i + 1] += (Math.min(255, rgb[1] * l) - P[i + 1]) * m; P[i + 2] += (Math.min(255, rgb[2] * l) - P[i + 2]) * m; }
  A.g.putImageData(A.d, 0, 0); return texOf(A.c);
}
const gearMats = {};
const gmat = (hex, o = {}) => { const key = hex + (o.metal ? 'm' : '') + (o.glow ? 'g' + o.glow : '');
  return gearMats[key] || (gearMats[key] = new THREE.MeshStandardMaterial({ color: hex, roughness: o.metal ? 0.45 : 0.95, metalness: o.metal ? 0.6 : 0, flatShading: true, envMapIntensity: o.metal ? 0.8 : 0.25,
    ...(o.glow ? { emissive: new THREE.Color(hex).multiplyScalar(o.glow) } : {}) })); };
const gearGeo = {};
// головной убор по размеру головы (box - вершины головы в координатах её кости: X - вбок, Y - вверх, Z - вперёд)
function capMesh(kind, hex, box, glow = 0) {
  const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3()), r = Math.max(s.x, s.z) * 0.56, top = c.y + s.y * 0.3;   // верх волос (рамка выше - торчащие пряди)
  const g = new THREE.Group(), add = (geo, m, o = {}) => { const me = new THREE.Mesh(geo, m); if (o.p) me.position.set(...o.p); if (o.r) me.rotation.set(...o.r); if (o.s) me.scale.set(...o.s); me.castShadow = true; g.add(me); return me; };
  const M = gmat(hex, { glow }), dark = gmat(new THREE.Color(hex).multiplyScalar(0.7).getHex(), { glow });
  if (kind === 'hood' && ARCHER_HOOD_DEEP) {
    // Тест руками 6, В (Лёша 27.11 08:20): у прежнего капюшона вырез спереди шёл клином до самой макушки - чёлка и верх волос
    // торчали наружу. Теперь капюшон - замкнутая оболочка чуть больше головы с волосами (все вершины волос внутри, запас ~6%),
    // вырез только под лицо: круг 45 градусов вокруг оси вперёд-вниз (41 градус ниже горизонта), верхний край - на лбу, по бровям
    // (концы чёлки y 0.049 в координатах кости головы - под капюшоном, брови открыты). Изнутри - тёмная подкладка,
    // по краю выреза - валик. Размеры в метрах кости головы, от центра рамки (рамка ~0.095 x 0.11 x 0.10).
    const R = [s.x * 0.61, s.y * 0.585, s.z * 0.655], o = [c.x, c.y - s.y * 0.035, c.z - s.z * 0.03];
    const EL = -0.72, TH = 0.78, ax = new THREE.Vector3(0, Math.sin(EL), Math.cos(EL));   // ось выреза и его полуугол (рад)
    const shell = new THREE.Group(); shell.position.set(...o); shell.scale.set(...R); g.add(shell);
    const rot = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), ax);   // полюс сферы - в лицо
    const sph = (rad, m) => { const me = new THREE.Mesh(new THREE.SphereGeometry(rad, 22, 16, 0, Math.PI * 2, TH, Math.PI - TH), m); me.quaternion.copy(rot); me.castShadow = true; shell.add(me); return me; };
    sph(1, M);
    const lining = gearMats['lining' + hex] || (gearMats['lining' + hex] = new THREE.MeshStandardMaterial({ color: new THREE.Color(hex).multiplyScalar(0.45), roughness: 1, flatShading: true, side: THREE.BackSide, envMapIntensity: 0.1 }));
    sph(0.985, lining).castShadow = false;
    // валик по краю выреза: окружность на сфере (радиус sin TH, на расстоянии cos TH по оси), плоскость - поперёк оси
    const rim = new THREE.Mesh(new THREE.TorusGeometry(Math.sin(TH), 0.055, 5, 26), dark); rim.castShadow = true;
    rim.position.copy(ax).multiplyScalar(Math.cos(TH)); rim.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), ax); shell.add(rim);
    // хвостик капюшона назад-вниз от затылка
    add(new THREE.ConeGeometry(r * 0.32, r * 1.1, 6), M, { p: [c.x, top - s.y * 0.08, c.z - r * 1.12], r: [-2.1, 0, 0] });
  } else if (kind === 'hood') {   // капюшон лучника: колпак до шеи сзади, открыт спереди, хвостик назад
    add(new THREE.SphereGeometry(r * 1.1, 14, 8, Math.PI * 0.85, Math.PI * 1.3, 0, Math.PI * 0.6), M, { p: [c.x, top - s.y * 0.44, c.z - s.z * 0.06], s: [1, 1.1, 1.05] });
    add(new THREE.ConeGeometry(r * 0.32, r * 1.1, 6), M, { p: [c.x, top - s.y * 0.05, c.z - r * 0.95], r: [-2.1, 0, 0] });
    add(new THREE.TorusGeometry(r * 0.95, r * 0.08, 5, 14, Math.PI), dark, { p: [c.x, top - s.y * 0.45, c.z + s.z * 0.1], r: [0.35, 0, 0] });
  } else if (kind === 'helmet') {   // шишак копейщика: конус с ободом и наносником
    const im = gmat(hex, { metal: true });
    add(new THREE.ConeGeometry(r * 1.02, s.y * 0.62, 10, 1, true), im, { p: [c.x, top + s.y * 0.06, c.z] });
    add(new THREE.SphereGeometry(r * 1.02, 10, 4, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.08), im, { p: [c.x, top - s.y * 0.2, c.z] });
    add(new THREE.CylinderGeometry(r * 1.06, r * 1.06, s.y * 0.1, 12, 1, true), gmat(0x5a4a3a), { p: [c.x, top - s.y * 0.2, c.z] });
    add(new THREE.BoxGeometry(r * 0.14, s.y * 0.32, r * 0.08), im, { p: [c.x, top - s.y * 0.38, c.z + r * 1.02] });
    add(new THREE.SphereGeometry(r * 0.09, 5, 4), im, { p: [c.x, top + s.y * 0.38, c.z] });
  } else if (kind === 'cap') {   // плотник: суконная шапка-таблетка с отворотом
    add(new THREE.SphereGeometry(r * 1.04, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), M, { p: [c.x, top - s.y * 0.3, c.z - s.z * 0.02], s: [1.08, 0.75, 1.12], r: [-0.15, 0, 0] });
    add(new THREE.CylinderGeometry(r * 1.1, r * 1.1, s.y * 0.1, 12, 1, true), dark, { p: [c.x, top - s.y * 0.3, c.z - s.z * 0.02], r: [-0.15, 0, 0] });
  } else if (kind === 'beanie') {   // рыбак: вязаная шапка с отворотом и помпоном
    add(new THREE.SphereGeometry(r * 1.04, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), M, { p: [c.x, top - s.y * 0.26, c.z - s.z * 0.03], s: [1, 1.15, 1] });
    add(new THREE.TorusGeometry(r * 1.02, r * 0.13, 5, 14), dark, { p: [c.x, top - s.y * 0.24, c.z - s.z * 0.03], r: [Math.PI / 2 - 0.1, 0, 0] });
    add(new THREE.SphereGeometry(r * 0.2, 6, 5), gmat(0xd8d0c0), { p: [c.x, top + s.y * 0.38, c.z - s.z * 0.06] });
  } else if (kind === 'bandana') {   // лесоруб: косынка, завязанная на затылке, концы висят
    add(new THREE.SphereGeometry(r * 1.03, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.45), M, { p: [c.x, top - s.y * 0.3, c.z - s.z * 0.04], s: [1, 1.1, 1.04] });
    for (const k of [-1, 1]) add(new THREE.ConeGeometry(r * 0.14, r * 0.5, 4), M, { p: [c.x + k * r * 0.12, top - s.y * 0.42, c.z - r * 1.02], r: [2.6, 0, k * 0.4] });
  } else if (kind === 'band') {   // кузнец: кожаный ремешок на лбу
    add(new THREE.TorusGeometry(r * 0.98, r * 0.09, 5, 16), M, { p: [c.x, top - s.y * 0.26, c.z - s.z * 0.02], r: [Math.PI / 2 - 0.12, 0, 0] });
  } else if (kind === 'fur') {   // охотник: меховая шапка
    add(new THREE.CylinderGeometry(r * 1.02, r * 1.1, s.y * 0.42, 9), M, { p: [c.x, top - s.y * 0.04, c.z - s.z * 0.02] });
    add(new THREE.SphereGeometry(r * 1.02, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.5), M, { p: [c.x, top + s.y * 0.17, c.z - s.z * 0.02], s: [1, 0.5, 1] });
  }
  return g;
}
// накладки на туловище (box - вершины кости Spine в её координатах)
let capeMat = null;
// качание плаща: в покое чуть отходит от спины, на ходу и бегу отлетает назад и колышется с шагом (дёшево: один поворот шарнира)
const CAPE_REST = 0.12;
function capeSway(pivot, v, dt) {
  const sp = v.loco ? Math.min(1, v.pace / 2) : 0, st = pivot.userData;   // pace - скорость шага по земле (setPace)
  st.k = (st.k || 0) + (sp - (st.k || 0)) * Math.min(1, dt * 3);
  pivot.rotation.x = CAPE_REST + st.k * 0.32 + (0.03 + st.k * 0.07) * Math.sin(v.time * (2 + st.k * 7));
  pivot.rotation.z = (0.015 + st.k * 0.04) * Math.sin(v.time * (1.3 + st.k * 3.5) + 1.1);
}
function gearMesh(kind, box, P = {}) {
  const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
  const g = new THREE.Group(), add = (geo, m, o = {}) => { const me = new THREE.Mesh(geo, m); if (o.p) me.position.set(...o.p); if (o.r) me.rotation.set(...o.r); me.castShadow = true; g.add(me); return me; };
  if (kind === 'cape') {   // В1 раунда 6: короткий плащ-накидка лучника - от шеи до поясницы, на плечах и спине, цвет капюшона
    const hex = P.capeHex || ARCHER_CAPE, glow = P.capeGlow ?? P.glow ?? 0;
    capeMat = capeMat || new THREE.MeshStandardMaterial({ color: hex, roughness: 0.95, flatShading: true, envMapIntensity: 0.25, side: THREE.DoubleSide, emissive: new THREE.Color(hex).multiplyScalar(glow) });
    // рамка Spine2 - только вершины груди с весом > 0.6 (y 0..0.04), плечи и шея выше и шире: размеры плаща заданы в метрах кости
    // (плечи ~ +-0.055 по X, линия плеч ~ y 0.065, грудь ~ +-0.035 по Z)
    const h = 0.1, top = 0.05, zc = c.z - 0.006;
    // Обхват почти по кругу (спереди щель 0.4 пи у груди): сверху, с высоты игры, плечи кирпичные с любой стороны.
    // Спереди накидка короткая (на плечах и ключицах), сзади - до поясницы
    const geo = new THREE.CylinderGeometry(0.048, 0.068, h, 18, 2, true, Math.PI * 0.2, Math.PI * 1.6);
    const p = geo.attributes.position;   // низ рваный: зубцы по краю, задняя середина длиннее
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y > h / 2 - 1e-4) continue; const a = Math.atan2(p.getX(i), p.getZ(i)), front = Math.max(0, Math.cos(a));
      let ny = h / 2 - (h / 2 - y) * (1 - 0.62 * front);
      if (y < -h / 2 + 1e-4) ny -= 0.03 * Math.max(0, -Math.cos(a)) + (i % 2) * 0.008;
      p.setY(i, ny); }
    geo.computeVertexNormals();
    // шарнир у плеч: плащ качается от него (capeSway в update), низ отходит назад на ходу
    const pivot = new THREE.Group(); pivot.position.set(0, top, zc); pivot.rotation.x = CAPE_REST; pivot.userData.cape = true; g.add(pivot);
    const cape = new THREE.Mesh(geo, capeMat); cape.castShadow = true; cape.position.y = -h / 2; pivot.add(cape);
    pivot.scale.set(1, 1, 0.78);   // туловище плоское: плащ не торчит вперёд-назад
    const col = add(new THREE.TorusGeometry(0.044, 0.007, 5, 18, Math.PI * 1.6).rotateZ(Math.PI * 0.7), gmat(new THREE.Color(hex).multiplyScalar(0.75).getHex(), { glow }), { p: [0, top - 0.002, zc], r: [Math.PI / 2 + 0.12, 0, 0] });
    col.scale.set(1, 0.78, 1);
    return g;
  }
  if (kind === 'quiver_bright') {   // В1 раунда 6: колчан ярко-жёлтый с тёмными поясками, белое и красное оперение крупнее; поверх плаща
    const q = new THREE.Group(); q.position.set(c.x - s.x * 0.12, c.y + 0.02, c.z - s.z * 0.5 - 0.03); q.rotation.z = -0.45; g.add(q);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.013, 0.12, 7), gmat(0xf2b416, { glow: 0.2 })); tube.castShadow = true; q.add(tube);
    for (const y of [-0.04, 0.045]) { const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0175, 0.0175, 0.008, 7), gmat(0x4a2a14)); band.position.y = y; q.add(band); }
    for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.028, 3), gmat(i % 2 ? 0xfaf6ec : 0xd8261a, { glow: 0.15 })); f.position.set((i - 1.5) * 0.007, 0.075, (i % 2 - 0.5) * 0.009); q.add(f); }
    return g;
  }
  if (kind === 'apron' || kind === 'apron_dark') {   // кожаный фартук от груди до колен, лямка на шее
    const M = gmat(kind === 'apron' ? 0x8a5a32 : 0x3b2b20), w = s.x * 0.62, h = 0.12;
    const geo = new THREE.BoxGeometry(w, h, 0.006, 2, 4, 1), p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i), x = p.getX(i); p.setZ(i, p.getZ(i) + (y < 0 ? -y * 0.25 : 0) - x * x * 1.2); p.setX(i, x * (1 + (y < 0 ? -y * 0.9 : 0))); }
    geo.computeVertexNormals();
    add(geo, M, { p: [c.x, c.y - h * 0.32, c.z + s.z * 0.5 + 0.006] });
    add(new THREE.TorusGeometry(s.x * 0.3, 0.003, 4, 12, Math.PI), M, { p: [c.x, c.y + h * 0.18, c.z + s.z * 0.2], r: [-0.4, 0, 0] });
  } else if (kind === 'quiver') {   // колчан за спиной: туба наискось, оперение торчит над плечом
    // поверх плаща (В1 раунда 6) - на 0.016 дальше от спины, иначе колчан тонет в плаще
    const over = P.gear && P.gear.includes('cape') ? 0.016 : 0;
    const q = new THREE.Group(); q.position.set(c.x - s.x * 0.12, c.y + 0.02, c.z - s.z * 0.5 - 0.016 - over); q.rotation.z = -0.45; g.add(q);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.012, 0.12, 7), gmat(0x6b4426)); tube.castShadow = true; q.add(tube);
    for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.ConeGeometry(0.006, 0.022, 3), gmat(i % 2 ? 0xe8e0d0 : 0xb43a2a)); f.position.set((i - 1.5) * 0.006, 0.072, (i % 2 - 0.5) * 0.008); q.add(f); }
  } else if (kind === 'belt') {   // копейщик: кожаный пояс с пряжкой
    add(new THREE.TorusGeometry(Math.max(s.x, s.z) * 0.52, 0.006, 4, 16), gmat(0x3a2a1e), { p: [c.x, c.y - s.y * 0.35, c.z], r: [Math.PI / 2, 0, 0] });
    add(new THREE.BoxGeometry(0.014, 0.012, 0.004), gmat(0xb08a3a, { metal: true }), { p: [c.x, c.y - s.y * 0.35, c.z + Math.max(s.x, s.z) * 0.52] });
  }
  return g;
}

// ---------- загрузка ----------
// Шляпа в файле - отдельная сетка на кости головы: это второй вызов отрисовки на каждого жителя.
// Мы вклеиваем её в тело как жёсткий кусок с весом 1 на кости головы: одна сетка, шляпа держится на голове в любом клипе.
// Получаются две общие геометрии: тело со шляпой и тело без неё (женщины, дети, вождь со своим убором).
function hatInBody(body, hat, head) {
  const sk = body.skeleton, hi = sk.bones.indexOf(head);
  // вершина шляпы в покое: голова (её мир при привязке) * место шляпы на голове; в координаты тела при привязке
  const m = new THREE.Matrix4().copy(body.bindMatrixInverse).multiply(new THREE.Matrix4().copy(sk.boneInverses[hi]).invert()).multiply(hat.matrix);
  const hg = hat.geometry.clone().applyMatrix4(m), bg = body.geometry, names = ['position', 'normal', 'uv'];
  const nb = bg.attributes.position.count, nh = hg.attributes.position.count, out = new THREE.BufferGeometry();
  for (const k of names) {
    const a = bg.attributes[k], b = hg.attributes[k], arr = new Float32Array((nb + nh) * a.itemSize);
    for (let i = 0; i < nb; i++) for (let c = 0; c < a.itemSize; c++) arr[i * a.itemSize + c] = a.getComponent(i, c);
    for (let i = 0; i < nh; i++) for (let c = 0; c < a.itemSize; c++) arr[(nb + i) * a.itemSize + c] = b ? b.getComponent(i, c) : 0;
    out.setAttribute(k, new THREE.BufferAttribute(arr, a.itemSize));
  }
  const si = new Uint16Array((nb + nh) * 4), sw = new Float32Array((nb + nh) * 4), bsi = bg.attributes.skinIndex, bsw = bg.attributes.skinWeight;
  for (let i = 0; i < nb; i++) for (let c = 0; c < 4; c++) { si[i * 4 + c] = bsi.getComponent(i, c); sw[i * 4 + c] = bsw.getComponent(i, c); }
  for (let i = 0; i < nh; i++) { si[(nb + i) * 4] = hi; sw[(nb + i) * 4] = 1; }
  out.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); out.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  const idx = [], bi = bg.index, hiX = hg.index;
  for (let i = 0; i < bi.count; i++) idx.push(bi.getX(i));
  if (hiX) for (let i = 0; i < hiX.count; i++) idx.push(nb + hiX.getX(i)); else for (let i = 0; i < nh; i++) idx.push(nb + i);
  out.setIndex(idx);
  return out;
}

let lib = null, libP = null;
export const rigLib = () => lib;
// один раз на всю игру: модель, клипы, четыре текстуры одежды. Женская и грязная текстуры делаются при первом спросе
export function loadRig() {
  if (libP) return libP;
  libP = Promise.all([loadGLB('anim/villager.glb'), ...COLORS.map((c) => loadTex('peasant/' + c + '.jpg'))]).then(([g, ...tex]) => {
    if (!g) return null;
    const scene = g.scene; scene.updateMatrixWorld(true);
    let body = null; scene.traverse((o) => { if (o.isSkinnedMesh) body = o; });
    const hat = scene.getObjectByName('hat'), head = scene.getObjectByName('mixamorigHead');
    const geoHat = hatInBody(body, hat, head), geoBare = body.geometry;
    hat.parent.remove(hat);
    // рамка для отсечения за кадром: житель с поднятыми руками и в любой позе помещается в шар у пояса
    body.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.25, 0), 0.42); body.frustumCulled = true;
    const clips = {}, meta = {};
    for (const c of g.animations) { clips[c.name] = c; meta[c.name] = c.userData || {}; }
    const texBy = {}; COLORS.forEach((c, i) => { texBy[c] = tex[i]; });
    lib = { scene, geoHat, geoBare, clips, meta, aliases: (scene.userData.anim || {}).aliases || {}, tex: texBy, mats: {} };
    // выстрел из рогатки (сторож у ворот, на башне, в походе): тот же клип "Shooting Arrow", быстрее - успеть за 6 с перезарядки
    if (!lib.aliases.sling && clips.shoot) lib.aliases.sling = { clip: 'shoot', timeScale: 2.0 };
    // лучник: тот же "Shooting Arrow" в 3.4 раза быстрее файла - тетива отпущена через 1.6 с игры (defense-rules.js aimS), успеть за 3 с;
    // копейщик: "Standing Melee Combo Attack" (hit) - выпад вперёд, быстрее
    if (clips.shoot) lib.aliases.bow_shoot = { clip: 'shoot', timeScale: 3.4 };
    // копейщик (пункт 5 теста руками 2): клип "Melee Combo" махал одной рукой - теперь стойка (idle) и укол двумя руками кодом (rig-poses.js)
    if (clips.idle) lib.aliases.spear_stab = { clip: 'idle', timeScale: 1 };
    // рыбак в лодке (пункт 25): сидит (клип sit, банку даёт лодка), гребля и острога - кодом
    if (clips.sit) { lib.aliases.row = { clip: 'sit', timeScale: 1 }; lib.aliases.gig = { clip: 'sit', timeScale: 1 }; }
    // размеры головы и туловища по вершинам (для головных уборов и накладок по профессиям)
    lib.box = {}; for (const b of ['Head', 'Spine', 'Spine2']) { const bone = scene.getObjectByName('mixamorig' + b); if (bone) lib.box[b] = headBox(body, bone); }
    return lib;
  });
  return libP;
}
// материал на цвет одежды: один на всех жителей этого цвета
function matFor(key) {
  if (lib.mats[key]) return lib.mats[key];
  const T = lib.tex;
  let map = T[key] || T.green;
  if (key === 'blonde' && T.yellow && T.yellow.image) map = blondeTexture(T.yellow.image);
  if (key === 'dirty' && T.brown && T.green && T.brown.image && T.green.image) map = dirtyTexture(T.brown.image, T.green.image);
  if (key === 'teal' && T.blue && T.brown && T.blue.image && T.brown.image) map = tealTexture(T.blue.image, T.brown.image);
  if (key === 'belt' && T.brown && T.brown.image) map = beltTexture(T.brown.image);
  if (key === 'blonde_green' && T.green && T.green.image) map = blondeTexture(T.green.image);   // женщина-декор: светлые волосы, зелёная одежда
  if (key.startsWith('prof_') && T.blue && T.brown && T.blue.image && T.brown.image) map = tintTexture(T.blue.image, T.brown.image, PROFS[key.slice(5)].tint);
  return (lib.mats[key] = new THREE.MeshStandardMaterial({ map, roughness: 0.9, envMapIntensity: 0.4 }));
}

// ---------- что видно с камеры ----------
// Раз в кадр игра даёт камеру; житель за кадром не обновляет скелет вовсе, дальний - раз в 2-4 кадра (с накопленным временем).
const _fr = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sp = new THREE.Sphere(), _cp = new THREE.Vector3();
export const rigView = {
  on: false,
  set(camera) { camera.updateMatrixWorld(); _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _fr.setFromProjectionMatrix(_pm); _cp.setFromMatrixPosition(camera.matrixWorld); this.on = true; },
  // как часто обновлять жителя в точке pos (мир) ростом s: 0 - не обновлять, 1 - каждый кадр, 2..4 - реже
  every(pos, s = 1) {
    if (!this.on) return 1;
    _sp.center.set(pos.x, pos.y + 0.25 * s, pos.z); _sp.radius = 0.45 * s;
    if (!_fr.intersectsSphere(_sp)) return 0;
    const d = _cp.distanceTo(_sp.center) / Math.max(0.5, s);
    return d < 9 ? 1 : d < 18 ? 2 : d < 30 ? 3 : 4;
  },
};

// ---------- житель ----------
const _q = new THREE.Quaternion(), _e = new THREE.Euler();
export class Villager {
  // kind: peasant | woman | kid | tramp. opt.color - цвет одежды (green, blue, brown, yellow); opt.hat - шляпа (у крестьянина по умолчанию есть);
  // opt.scale - масштаб модели (рост взрослого запечён: 0.494 без шляпы; ребёнку по умолчанию 0.62)
  constructor(kind = 'peasant', opt = {}) {
    if (!lib) throw new Error('villager.glb가 아직 로드되지 않았습니다: 먼저 loadRig()');
    const o = cloneSkinned(lib.scene); this.root = o; this.kind = kind;
    const bones = {}; let skin = null;
    o.traverse((b) => { if (b.isBone) bones[b.name.replace('mixamorig', '')] = b; if (b.isSkinnedMesh) skin = b; });
    this.bones = bones; this.skin = skin;
    const hat = opt.hat ?? kind === 'peasant';
    skin.geometry = hat ? lib.geoHat : lib.geoBare;
    const key = kind === 'woman' ? (opt.color === 'green' ? 'blonde_green' : 'blonde') : kind === 'tramp' ? 'dirty' : opt.color || 'green';
    skin.material = matFor(key); skin.frustumCulled = true; skin.castShadow = opt.shadow ?? false; skin.receiveShadow = true;
    this.base = null;   // постоянный доворот (сутулость бродяги)
    if (kind === 'woman') {
      this.hair = makeHair(lib.box.Head || headBox(skin, bones.Head), 0xd9b96c); bones.Head.add(this.hair);
      for (const s of ['Left', 'Right']) bones[s + 'Arm'].position.multiplyScalar(0.84);   // плечи уже: сустав плеча ближе к шее, руки той же длины
      o.scale.setScalar(opt.scale ?? 0.96);
    } else if (kind === 'kid') { o.scale.setScalar(opt.scale ?? 0.62); bones.Head.scale.setScalar(1.25); }
    else o.scale.setScalar(opt.scale ?? 1);
    if (kind === 'tramp') this.base = { Spine: [0.08, 0, 0], Spine1: [0.14, 0, 0], Spine2: [0.12, 0, 0], Head: [0.08, 0, 0] };   // сутулый: спина вперёд, голова вниз
    this.stoop = 1; this.stoopTo = 1;   // доля сутулости: при найме бродяга распрямляется за 1.5 с (setLook)
    this.mixer = new THREE.AnimationMixer(o);
    this.action = null; this.name = ''; this.once = false; this.then = null;
    this.ts = 1; this.loco = 0; this.pace = 0; this.tempo = 1;
    this.addFrom = null; this.addTo = null; this.addCur = null; this.addK = 1; this.saved = null;
    this.acc = 0; this.fc = 0;
    this.back = false; this.pose = null;   // 28.11 бумеранг: back - клип ходьбы задом наперёд (пятится); pose(v, dt) - своя поза кодом поверх клипа (rig-poses.js)
    this.tools = opt.tools ?? false; this.tool = null; this.toolKind = ''; this.keep = '';   // keep - оружие в руках всегда (лук, копьё)
    this.prof = ''; this.outfit = []; this.spearMesh = null; this.oarMesh = null; this.boat = ''; this.boatT = 0; this.time = Math.random() * 10;
  }
  // профессия (PROFS): ткань своего цвета, головной убор, накладки. '' - снять (вид снова по роли, setLook)
  setProf(prof) {
    if (prof === this.prof) return;
    for (const g of this.outfit) g.parent.remove(g); this.outfit = []; this.cape = null;
    this.prof = prof; const P = PROFS[prof];
    if (!P || this.kind === 'woman' || this.kind === 'kid') { if (!P && this.look) { const l = this.look; this.look = ''; this.setLook(l); } return; }
    this.skin.geometry = P.hat ? lib.geoHat : lib.geoBare; this.skin.material = matFor('prof_' + prof);
    if (this.base) this.stoopTo = 0;
    const box = lib.box || {};
    if (P.cap && box.Head) { const c = capMesh(P.cap, P.capHex, box.Head, P.glow || 0); this.bones.Head.add(c); this.outfit.push(c); }
    this.cape = null;
    for (const k of P.gear) { const bone = k === 'quiver' || k === 'quiver_bright' || k === 'cape' ? 'Spine2' : 'Spine', b = box[bone]; if (!b || !this.bones[bone]) continue; const g = gearMesh(k, b, P); this.bones[bone].add(g); this.outfit.push(g); if (k === 'cape') this.cape = g.children.find((o) => o.userData.cape) || null; }
  }
  // Вид по роли (правило 12): tramp - бродяга (без шляпы, грязная серо-бурая одежда, сутулится); idle - безработный (без шляпы,
  // коричневая одежда с красным поясом); worker - работник с инструментом (бирюзовая); decor - кузнец и прочий декор (зелёная).
  // Женщины и дети создаются своим видом (kind) и вид не меняют.
  setLook(look) {
    if (this.kind === 'woman' || this.kind === 'kid') return;
    const STOOP = { Spine: [0.08, 0, 0], Spine1: [0.14, 0, 0], Spine2: [0.12, 0, 0], Head: [0.08, 0, 0] };
    // тест руками 3, п.1: безработный (idle) у костра - тоже без шляпы. Шляпа - у работника и декора
    const hat = look !== 'tramp' && look !== 'idle', key = look === 'tramp' ? 'dirty' : look === 'worker' ? 'teal' : look === 'idle' ? 'belt' : 'green';
    this.skin.geometry = hat ? lib.geoHat : lib.geoBare; this.skin.material = matFor(key);
    if (look === 'tramp') { this.base = STOOP; this.stoop = this.stoopTo = 1; } else if (this.base) this.stoopTo = 0;
    this.look = look;
    // вид по роли сбрасывает профессию: её снова наденет people.js (по роли из экономики), если она осталась
    if (this.prof) { const p = this.prof; this.prof = ''; for (const g of this.outfit) g.parent.remove(g); this.outfit = []; this.cape = null; if (look === 'worker' || look === 'decor') this.setProf(p); }
  }
  // имя клипа или замены -> { clip, timeScale, add }
  static resolve(name) {
    const a = lib.aliases[name];
    if (a) return { clip: lib.clips[a.clip], timeScale: a.timeScale ?? 1, add: a.add || null, tool: TOOL[name] || TOOL[a.clip] || '' };
    return { clip: lib.clips[name], timeScale: 1, add: null, tool: TOOL[name] || '' };
  }
  // сменить клип: плавный переход fade секунд; then - что играть после разового клипа; ts - своя скорость клипа
  play(name, fade = 0.3, then = null, ts = 1) {
    const r = Villager.resolve(name); if (!r.clip) return this;
    const act = this.mixer.clipAction(r.clip), once = !lib.meta[r.clip.name].loop;
    act.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); act.clampWhenFinished = once;
    if (this.action !== act) {
      act.reset(); act.setEffectiveWeight(1); act.play();
      if (this.action && fade > 0) this.action.crossFadeTo(act, fade, false); else if (this.action) this.action.stop();
    }
    const m = lib.meta[r.clip.name];
    this.action = act; this.name = name; this.once = once; this.then = then;
    this.ts = r.timeScale * ts; this.loco = LOCO.has(r.clip.name) && m.speed ? m.speed : 0;
    this.addFrom = this.addCur; this.addTo = r.add; this.addK = fade > 0 ? 0 : 1;
    this.setTool(this.tools ? r.tool || this.kept() : '');
    this.rate();
    return this;
  }
  // инструмент в правой руке (молот, топор, пила...): '' - убрать
  // Лук вне выстрела - за спиной (bow_back), копьё сторожа - двумя руками у тела (spear2, rig-poses.js spearPose):
  // в одной руке оно торчало остриём в землю, а клип удара махал рукой (пункты 5, 9 теста руками 2)
  setTool(kind) {
    if (kind === 'spear' || kind === 'spear_thrust') kind = 'spear2';
    if (kind === this.toolKind) return;
    if (this.tool) this.tool.parent.remove(this.tool);
    this.spearMesh = null;
    this.tool = kind ? makeTool(kind === 'bow_back' ? 'bow' : kind) : null; this.toolKind = kind;
    if (!this.tool) return;
    if (kind === 'spear2') { this.tool.rotation.set(0, 0, 0); this.root.add(this.tool); this.spearMesh = this.tool; return; }
    if (kind === 'bow_back') { this.tool.rotation.set(0, Math.PI, 0.7); this.tool.position.set(0.004, 0.0, -0.052); this.bones.Spine2.add(this.tool); return; }
    if (kind === 'bow') this.tool.position.y = 0.028;   // кость кисти - запястье: лук - в кулак
    this.bones[TOOL_HAND[kind] || 'RightHand'].add(this.tool);
  }
  kept() { return this.keep === 'bow' ? 'bow_back' : this.keep; }
  // оружие сторожа видно всегда, не только в выстреле: лучник с луком, копейщик с копьём (пункт 12, читаемость)
  setKeep(kind) { if (kind === this.keep) return; this.keep = kind; if (this.tools && this.action) { const r = Villager.resolve(this.name); this.setTool(r.tool || this.kept()); } }
  // лодка (пункт 25): 'row' - гребёт, 'gig' - бьёт острогой, '' - без лодки
  setBoat(mode) {
    if (mode === this.boat) return; this.boat = mode; this.boatT = 0;
    if (this.oarMesh) { this.oarMesh.parent.remove(this.oarMesh); this.oarMesh = null; }
    if (mode) { this.oarMesh = makeTool(mode === 'row' ? 'oar' : 'gig'); this.oarMesh.rotation.set(0, 0, 0); this.root.add(this.oarMesh); this.play(mode, 0.3); }
  }
  // скорость клипа: ходьба - по скорости жителя (ноги не скользят), остальное - своя скорость замены на общий темп
  rate() {
    if (!this.action) return;
    const k = this.loco ? Math.max(0.2, Math.min(3, this.pace / (this.loco * this.unit()))) : this.ts * this.tempo;
    this.action.setEffectiveTimeScale((this.loco ? k * this.ts : k) * (this.loco && this.back ? -1 : 1));   // 28.11: пятится - тот же клип шага назад во времени
  }
  unit() { return this.root.scale.x * (this.root.parent ? this.root.parent.scale.x : 1); }   // во сколько раз житель больше файла (модель и её родитель)
  // v - скорость жителя по земле, единиц мира в секунду (в том же времени, что dt в update)
  setPace(v) { this.pace = v; if (this.loco) this.rate(); }
  // 28.11 бумеранг: идёт спиной вперёд (дух отходит лицом к чудику). Клипа бега назад в файле нет - играем шаг и бег наоборот
  setBack(on) { on = !!on; if (on !== this.back) { this.back = on; this.rate(); } }
  setTempo(k) { this.tempo = k; if (!this.loco) this.rate(); }
  // доворот костей поверх клипа: постоянная поза плюс доворот замены (плавно, вместе с переходом)
  applyAdd(dt) {
    if (!this.base && !this.addFrom && !this.addTo) return;
    this.addK = Math.min(1, this.addK + dt / 0.3);
    if (this.stoop !== this.stoopTo) { this.stoop = this.stoopTo < this.stoop ? Math.max(this.stoopTo, this.stoop - dt / 1.5) : Math.min(this.stoopTo, this.stoop + dt / 1.5); if (this.stoop === 0 && this.stoopTo === 0) this.base = null; }
    const acc = {};
    const put = (add, w) => { if (add) for (const b in add) { const r = add[b], a = acc[b] || (acc[b] = [0, 0, 0]); a[0] += r[0] * w; a[1] += r[1] * w; a[2] += r[2] * w; } };
    put(this.base, this.stoop); put(this.addFrom, 1 - this.addK); put(this.addTo, this.addK);
    if (this.addK >= 1) { this.addCur = this.addTo; this.addFrom = null; }
    this.saved = [];
    for (const b in acc) { const bone = this.bones[b]; if (!bone) continue; const r = acc[b]; this.saved.push(bone, bone.quaternion.clone()); bone.quaternion.multiply(_q.setFromEuler(_e.set(r[0], r[1], r[2]))); }
  }
  // Важно: микшер пишет в кость, только если значение дорожки изменилось. Поэтому перед mixer.update доворот снимаем,
  // иначе на неподвижной дорожке он копится каждый кадр.
  undoAdd() { const hp = this.savedHips; if (hp) { hp[0].position.y = hp[1]; this.savedHips = null; } const s = this.saved; if (s) for (let i = s.length - 2; i >= 0; i -= 2) s[i].quaternion.copy(s[i + 1]); this.saved = null; }   // с конца: кость могла запомниться дважды
  update(dt) {
    this.undoAdd();
    this.mixer.update(dt);
    if (this.once && this.then && this.action && !this.action.isRunning()) this.play(this.then);
    this.applyAdd(dt);
    this.time += dt;
    if (this.spearMesh) spearPose(this, dt);
    if (this.pose) this.pose(this, dt);
    if (this.oarMesh) { this.boatT += dt; boatPose(this, this.boat, this.boatT); }
    if (this.hair) hairSway(this.hair, this.bones.Head, dt, this.time);
    if (this.cape) capeSway(this.cape, this, dt);
  }
  // обновление пореже: every = 1 - каждый кадр, 2..4 - раз в столько кадров с накопленным временем, 0 - пропустить (время копится)
  tick(dt, every = 1) {
    this.acc = Math.min(this.acc + dt, 2);
    if (!every) return false;
    if (++this.fc < every && this.posed) return false;   // первый показ - сразу, иначе житель кадр-другой стоит в позе привязки (буквой Т)
    this.posed = true;
    this.fc = 0; const d = this.acc; this.acc = 0; this.update(d); return true;
  }
  clipLength() { return this.action ? this.action.getClip().duration : 1; }
}
export const makeVillager = (kind, opt) => new Villager(kind, opt);
