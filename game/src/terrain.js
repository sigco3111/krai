// Рельеф острова. Чистые функции: одна и та же высота у земли, воды, домов и жителей.
// Остров - сумма мягких пятен. Три дополнительных пятна поднимаются из моря: levels[i] от 0 до 1.
import { LAY } from './layout.js';
export const lerp = (a, b, k) => a + (b - a) * k;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const hash2 = (a, b) => { const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return n - Math.floor(n); };
export function noise2(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  return lerp(lerp(hash2(xi, zi), hash2(xi + 1, zi), u), lerp(hash2(xi, zi + 1), hash2(xi + 1, zi + 1), u), v);
}
export const fbm2 = (x, z) => noise2(x, z) * 0.5 + noise2(x * 2.1 + 5, z * 2.1 + 3) * 0.3 + noise2(x * 4.3 + 9, z * 4.3 + 1) * 0.2;

// В начале игры из моря торчит только клочок земли на севере (бывшая гора с пещерой).
// Раскладка 2 (2026-11-25): земли и заливы отодвинуты от костра в 1.15 раза, пятна земель шире в 1.12 раза
// (площадь в 1.25 раза больше), святыни - в 1.1. Стартовый клочок на севере не двигался: с него начинается игра.
const BASE = [[0.4, -10.4, 5.4], [0.6, -6.4, 2.7],
  // заливы: вычитаем сушу, чтобы берег не был ровным
  [-15.9, 3.0, 2.64, -0.6], [14.8, 3.9, 2.53, -0.55], [5.3, -16.8, 2.86, -0.5], [-5.06, -15.2, 2.64, -0.45], [-2.0, 12.1, 2.6, -0.85]];
// Земли, которые бог поднимает из моря за очки веры. Первые три - святыни, остальные - части главного острова.
// lobes - пятна суши [x, z, радиус, сила]; x, z - место, куда нажимать; need - какую землю надо поднять раньше.
// Святыни выключены (2026-11-25, Лёша: пока без замка из набора, круга камней и древа). false - их три земли
// поднимаются как обычные (kind 'land'), без находок (regions.js), без холма замка, звуков святынь и обрядов культа.
// Код святынь не удалён: true вернёт всё как было.
export const SHRINES_ON = false;
// Тест руками 6, П7: водопой - чаша в рельефе ниже уровня моря. Вода в ней - то же море (water.js): песок, пена у кромки и
// цвет по глубине сами, только вода темнее, озёрная (water.js uLake). Глиняный борт и плоский диск пруда убраны (life.js),
// бурого пятна утоптанной земли вокруг нет (surface). Кромка воды - около POND_R от середины, неровная (шум), песок до ~1.3,
// глубина в середине около 0.55. POND_BOWL = false - как было (пруд-диск с бортом на ровной земле)
export const POND_BOWL = true, POND_R = 1.0;
const PB_D = 1.2, PB_R0 = 0.3, PB_R1 = 1.7;
export function pondBowl(x, z) {
  if (!POND_BOWL) return 0;
  const dx = x - LAY.pond.x, dz = z - LAY.pond.z, d0 = Math.hypot(dx, dz); if (d0 > PB_R1 * 1.25) return 0;
  const d = d0 * (1 + (noise2(x * 1.3 + 4, z * 1.3 - 2) - 0.5) * 0.28);
  return PB_D * smooth(PB_R1, PB_R0, d);
}
const SH = SHRINES_ON ? 'shrine' : 'land';
export const REGIONS = [
  { key: 'spring', kind: SH, name: SHRINES_ON ? '성' : '사슴 초원', x: 17.7, z: -3.0, r: 4.07, need: 'east', lobes: [[17.7, -3.0, 5.06, 1.12]] },   // земля шире: на ней холм с замком
  { key: 'stones', kind: SH, name: SHRINES_ON ? '돌의 원' : '호밀 골짜기', x: -19.1, z: -2.07, r: 4.07, need: 'forestW', lobes: [[-19.1, -2.07, 4.07, 1.05]] },
  { key: 'tree', kind: SH, name: SHRINES_ON ? '영혼의 나무' : '오래된 숲', x: 15.2, z: 11.7, r: 4.07, need: 'east', lobes: [[15.2, 11.7, 4.07, 1.05]] },
  { key: 'village', kind: 'land', name: '골짜기', x: 0, z: 0.6, r: 7.4, need: null, lobes: [[0, 0, 7.4]] },
  { key: 'forestE', kind: 'land', name: '동쪽 숲', x: 9.9, z: -9.0, r: 5.4, need: 'village', lobes: [[8.74, -8.28, 5.4]] },
  { key: 'forestW', kind: 'land', name: '서쪽 숲', x: -10.8, z: -6.9, r: 5.5, need: 'village', lobes: [[-9.43, -7.82, 5.5], [-13.2, -0.92, 3.7]] },
  { key: 'pond', kind: 'land', name: '물웅덩이', x: -10.6, z: 7.1, r: 5.9, need: 'village', lobes: [[-10.1, 6.44, 5.9]] },
  // берег - подкова вокруг бухты: рыбацкий стан на северном берегу бухты, дорога и логово - по восточному рогу
  { key: 'beach', kind: 'land', name: '어부의 해안', x: 2.5, z: 10.8, r: 5.3, need: 'village', lobes: [[3.2, 9.6, 4.6], [-2.6, 8.6, 2.8]] },
  { key: 'east', kind: 'land', name: '베리 곶', x: 11.0, z: 3.0, r: 4.8, need: 'village', lobes: [[10.1, 0.46, 4.8], [8.74, 6.9, 4.1]] },
  // поправка 3.6: Отмель с разбитым кораблём - мелководье между стартовым клочком и Западным лесом. Поднимается низкой
  // косой (высота 0.1-0.5): корабль лежит на мели у северного края. Логова нет. Номер земли 9 - последний (шейдеры: uSpot[NREG]).
  // need: Западный лес - коса лежит у его северного края (трава на стыке растёт, когда подняты обе земли; взял пока)
  { key: 'shoal', kind: 'land', name: '여울', x: -8.0, z: -13.3, r: 3.2, need: 'forestW', lobes: [[-7.8, -13.5, 2.8, 0.47], [-4.7, -12.8, 1.7, 0.33]] },
  // Направление "Дух" (решение Лёши 05:02): Мыс Древа - маленькая дальняя земля на юго-западном краю, за Водопоем. Логова нет,
  // на мысу Магическое древо с оленем - первое священное создание (sacred.js, sacred-rules.js). Второе пятно - перешеек от
  // западного края Водопоя: по нему дух доходит пешком. Номер земли 10 - последний (шейдеры: uSpot[NREG])
  { key: 'sacred', kind: 'land', name: '나무의 곶', x: -18.0, z: 13.1, r: 3.0, need: 'pond', lobes: [[-18.2, 13.2, 2.9, 1.05], [-14.8, 11.4, 2.2, 0.75]] },
];
export const NREG = REGIONS.length;
export const regIndex = (key) => REGIONS.findIndex((r) => r.key === key);
export const levels = new Array(NREG).fill(0);
// выполнить fn так, будто подняты все земли: так считаются места домов, деревьев и травы на готовом острове
// Просадка: насколько ниже лежит земля в точке, пока соседняя земля ещё под водой.
// Трава, деревья и камни сажаются по высоте готового острова. У границы с неподнятой землёй настоящая высота меньше,
// и без поправки они висят в воздухе. Возвращает [номер земли, от которой зависит точка сильнее всего, просадка].
export function sagAt(x, z, skipA = -1, skipB = -1) {
  const s = levels.slice(); levels.fill(1); let best = -1, drop = 0;
  try {
    const full = height(x, z);
    for (let k = 0; k < NREG; k++) {
      if (k === skipA || k === skipB) continue;
      if (!REGIONS[k].lobes.some((l) => Math.hypot(x - l[0], z - l[1]) < l[2] * 2.6)) continue;
      levels[k] = 0; const d = full - Math.max(height(x, z), -0.15); levels[k] = 1;
      if (d > drop) { drop = d; best = k; }
    }
  } finally { for (let i = 0; i < NREG; i++) levels[i] = s[i]; }
  return drop > 0.02 ? [best, drop] : [-1, 0];
}
export function withAll(fn) { const s = levels.slice(); levels.fill(1); try { return fn(); } finally { for (let i = 0; i < NREG; i++) levels[i] = s[i]; } }

// Слагаемые высоты, которые не меняются при подъёме земли. Их считают один раз и хранят,
// поэтому во время подъёма на каждую вершину уходит несколько умножений, а не десятки экспонент.
export function baseField(x, z) {
  let f = 0;
  for (let i = 0; i < BASE.length; i++) { const b = BASE[i], dx = x - b[0], dz = z - b[1]; f += (b[3] || 1) * Math.exp(-(dx * dx + dz * dz) / (b[2] * b[2])); }
  return f + (noise2(x * 0.45 + 3, z * 0.45 + 7) - 0.5) * 0.24 + (noise2(x * 1.3, z * 1.3) - 0.5) * 0.08;
}
export function regionGauss(i, x, z) { const L = REGIONS[i].lobes; let f = 0; for (let k = 0; k < L.length; k++) { const b = L[k], dx = x - b[0], dz = z - b[1]; f += (b[3] || 1) * Math.exp(-(dx * dx + dz * dz) / (b[2] * b[2])); } return f; }
export const EX = { und: 0, mt: 0, hill: 0 };
export const CASTLE_HILL = [0.38, 0.34], CASTLE_TOP = 2.95;   // высоты двух террас холма замка, радиус ровной вершины
export function extras(x, z) {
  // деревня, земля между кольцами частокола, водопой и рыбацкий берег на ровном, остальное слегка холмится.
  // Ровно до внешнего кольца: там места под дома и постройки (раскладка 2)
  const flat = Math.min(smooth(LAY.ring2.R - 3.0, LAY.ring2.R + 1.0, Math.hypot(x, z)), smooth(3.2, 5.0, Math.hypot(x - LAY.pond.x, z - LAY.pond.z)), smooth(2.0, 3.6, Math.hypot(x - LAY.beach.x, z - LAY.beach.z + 1.4)));
  const fe = LAY.forestE, fw = LAY.forestW;
  EX.und = (fbm2(x * 0.5 + 11, z * 0.5 + 5) - 0.5) * 0.55 * flat
    + 0.42 * Math.exp(-((x - fe.x) ** 2 + (z - fe.z) ** 2) / 11) + 0.36 * Math.exp(-((x - fw.x) ** 2 + (z - fw.z) ** 2) / 12); // леса стоят на пологих холмах
  EX.und -= pondBowl(x, z);   // П7 (тест руками 6): чаша водопоя
  EX.mt = 0;   // горы с пещерой больше нет: на её месте ровная поляна с избами
  // холм с двумя террасами под замком (как в Castle Low_Poly.blend): ровная вершина под стенами; растёт вместе со своей
  // землёй, потому что над водой высота умножается на подъём суши
  { const c = REGIONS[0], d = Math.hypot(x - c.x, z - c.z);
    if (SHRINES_ON) EX.mt += CASTLE_HILL[0] * smooth(4.1, 3.6, d) + CASTLE_HILL[1] * smooth(3.35, 3.0, d); }   // без замка холма нет
  // поправка 3.6: без святынь на месте круга камней Ржаной дол - холм ниже (0.2 вместо 0.6), поле лежит полого
  const s = REGIONS[1]; EX.hill = (SHRINES_ON ? 0.6 : 0.2) * Math.exp(-((x - s.x) ** 2 + (z - s.z) ** 2) / 5.5); // холм под кругом камней
  return EX;
}
// высота по заранее посчитанным слагаемым: G[k][i] - вклад земли k в точке i
export function heightFrom(fb, G, i, und, mt, hill) {
  let b = fb - 0.5;
  for (let k = 0; k < NREG; k++) { const l = levels[k]; if (l > 0) b += l * G[k][i]; }
  if (b < 0) return Math.max(-1.7, b * 3.4);
  return (0.6 + und + mt + hill * levels[1]) * (1 - Math.exp(-b * 5.5));
}
export function height(x, z) {
  let b = baseField(x, z) - 0.5;
  for (let i = 0; i < NREG; i++) if (levels[i] > 0) b += levels[i] * regionGauss(i, x, z);
  if (b < 0) return Math.max(-1.7, b * 3.4);
  extras(x, z);
  return (0.6 + EX.und + EX.mt + EX.hill * levels[1]) * (1 - Math.exp(-b * 5.5));
}
// Каким землям принадлежит точка: [a, b]. Трава и деревья в ней появляются, когда подняты обе.
// -1 значит "нужна только гора" (точка сухая с самого начала). Вторая земля нужна на стыках, где одной мало.
export function landPair(x, z) {
  const b0 = baseField(x, z) - 0.5; if (b0 > 0.06) return [-1, -1];
  let a = -1, ga = 0, b = -1, gb = 0;
  for (let i = 0; i < NREG; i++) { const g = regionGauss(i, x, z); if (g > ga) { b = a; gb = ga; a = i; ga = g; } else if (g > gb) { b = i; gb = g; } }
  if (a < 0) return [-1, -1];
  return b0 + ga > 0.06 || b < 0 ? [a, a] : [a, b];
}
// нормаль по высоте: для освещения и чтобы понять, где склон
export function slopeY(x, z, e = 0.14) {
  const nx = height(x - e, z) - height(x + e, z), nz = height(x, z - e) - height(x, z + e), ny = 2 * e;
  return ny / Math.hypot(nx, ny, nz);
}
// Дороги: от костра через ворота частокола к своей земле и до логова (layout.js LAY.roads, по ломаной на дорогу).
// Экспорт нужен частоколу (siege.js): участки кольца и ворота стоят на этих дорогах. Ломаная режется на отрезки
// [x0, z0, x1, z1]; siege-rules.js joinPaths склеивает их обратно по порядку, номер дороги сохраняется.
const segs = (lines) => lines.flatMap((l) => l.slice(1).map((p, i) => [l[i][0], l[i][1], p[0], p[1]]));
export const PATHS = segs(LAY.roads);
// Тропинки к местам построек и домов: только утоптанная земля на картинке, частокол о них не знает
const TRAILS = segs(LAY.trails);
// ветки дорог к дальним землям (поправка 3.6): рисуются как дороги, но это не тропы чудиков (их нет в PATHS)
const FARS = segs((LAY.farRoads || []).map((f) => f.pts));
export const farRoadDist = (x, z) => (FARS.length ? segDist(FARS, x, z) : 1e9);
const segDist = (list, x, z) => {
  let m = 1e9;
  for (const p of list) {
    const ax = p[0], az = p[1], bx = p[2], bz = p[3], vx = bx - ax, vz = bz - az;
    const t = clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz), 0, 1);
    m = Math.min(m, Math.hypot(x - ax - vx * t, z - az - vz * t));
  }
  return m;
};
// расстояние до дороги или тропинки; тропинка вдвое уже дороги (её "расстояние" больше на 0.16)
// far = false - без веток к дальним землям (veg.js: деревья вдоль веток убираются отдельно, чтобы не сдвинуть раскладку леса)
export function pathDist(x, z, far = true) {
  return Math.min(segDist(PATHS, x, z), far && FARS.length ? segDist(FARS, x, z) + 0.06 : 1e9, TRAILS.length ? segDist(TRAILS, x, z) + 0.16 : 1e9) + (noise2(x * 1.7, z * 1.7) - 0.5) * 0.3;
}
// из чего поверхность в этой точке: веса песка, утоптанной земли и камня (остальное трава)
export function surface(x, z, h, ny) {
  const sand = smooth(0.36, 0.13, h);
  const village = smooth(4.3, 2.3, Math.hypot(x, z * 1.15)) * (0.7 + noise2(x * 1.4, z * 1.4) * 0.45);
  const camp = smooth(1.9, 0.8, Math.hypot(x - LAY.beach.x, z - LAY.beach.z + 1.5)) * 0.7 + (POND_BOWL ? 0 : 1) * smooth(3.2, 2.2, Math.hypot((x - LAY.pond.x) / 1.3, z - LAY.pond.z)) * (0.35 + noise2(x * 1.6 + 8, z * 1.6) * 0.5);
  const dirt = clamp(Math.max(village, camp, smooth(0.42, 0.1, pathDist(x, z)) * 0.9), 0, 1);
  let rock = Math.max(smooth(0.9, 0.74, ny), smooth(1.45, 1.8, h));
  if (POND_BOWL) rock *= smooth(PB_R1 + 0.1, PB_R1 + 0.6, Math.hypot(x - LAY.pond.x, z - LAY.pond.z));   // П7: склон чаши водопоя - трава и песок, не камень
  return { sand, dirt, rock };
}
