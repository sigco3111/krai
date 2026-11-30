// Свои текстуры построек: рисуются кодом при запуске, файлов нет. Те же ключи, что были у текстур из набора
// (assets/castle/tex): logs - брёвна сруба, planks - тёс (доски фронтонов и крыши), frame - рама, причелины, колья,
// door - дверь, бочки, лодка, brick - кирпич трубы, stonebase - камень цоколя, metal - железо (почти ровный тон).
// Масштаб тот же: одна плитка 512 точек = TILE (0.55 ед. мира) в coded.js, волокна у logs и frame идут по горизонтали
// (вдоль u - вдоль бревна), у planks и door - по вертикали. Средний цвет каждой подогнан к старой текстуре,
// поэтому свет и цвета вершин (coded.js умножает их на текстуру) остаются как были.
// Стиль - тёплый, чуть рисованный: мягкие полосы, тёмные швы со светлой кромкой, немного ступенчатый тон.
// Всё бесшовно: шум и раскладка досок, кирпичей и камней повторяются с периодом плитки.
import * as THREE from 'three';

// ---------------------------------------------------------------- шум с периодом плитки

function hash(x, y, s) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
// Шум по ячейкам с периодом плитки: F(fu, fv, seed, oct) - заготовка fbm, fu x fv ячеек на плитку по u и v
// (целые - края плитки сходятся), oct октав. Узлы решёток считаются один раз, при заготовке.
function lattice(px, py, s) { const L = new Float32Array(px * py); for (let y = 0; y < py; y++) for (let x = 0; x < px; x++) L[y * px + x] = hash(x, y, s); return L; }
function F(fu, fv, s, oct = 3) {
  const oc = [];
  for (let o = 0, a = 0.5, k = 1; o < oct; o++, a *= 0.5, k *= 2) oc.push({ px: fu * k, py: fv * k, a, L: lattice(fu * k, fv * k, s + o * 17) });
  const norm = oc.reduce((n, o) => n + o.a, 0);
  return (u, v) => {
    let f = 0;
    for (let i = 0; i < oc.length; i++) {
      const { px, py, a, L } = oc[i], x = u * px, y = v * py, xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
      const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
      const x0 = ((xi % px) + px) % px, x1 = (x0 + 1) % px, yy = ((yi % py) + py) % py, y0 = yy * px, y1 = ((yy + 1) % py) * px;
      const p = L[y0 + x0], q = L[y0 + x1], c = L[y1 + x0], d = L[y1 + x1];
      f += a * (p + (q - p) * ux + (c - p) * uy + (p - q - c + d) * ux * uy);
    }
    return f / norm;
  };
}
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const wrapD = (d) => d - Math.round(d);   // разница координат на плитке с переносом через край
const rng = (seed) => { let k = seed; return () => hash(k++, seed, 977); };
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// ---------------------------------------------------------------- дерево

// сучки: центр, размер; вытянуты вдоль волокон
function knotsOf(n, seed, r0, r1) {
  const R = rng(seed), out = [];
  for (let i = 0; i < n; i++) out.push({ a: R(), c: R(), r: r0 + (r1 - r0) * R(), s: R() < 0.5 ? -1 : 1 });
  return out;
}
// Тёмность волокон в точке: along - вдоль волокон, across - поперёк (доли плитки).
// rings - колец (тёмных линий) на плитку поперёк, warp - насколько линии гуляют, fib - сила мелких прожилок.
// Возвращает [тёмность 0..1, сучок 0..1].
const woodNoise = (seed) => ({ a: F(2, 4, seed, 3), b: F(1, 8, seed + 5, 2), f: F(3, 96, seed + 9, 2) });
function grain(along, across, { rings = 9, warp = 1.6, fib = 0.35, n, knots = [] }) {
  let t = across * rings + (n.a(along, across) - 0.5) * warp * 2 + (n.b(along, across) - 0.5) * warp;
  let knot = 0;
  for (let i = 0; i < knots.length; i++) {
    const k = knots[i], da = wrapD(along - k.a) / (k.r * 2.6), dc = wrapD(across - k.c) / k.r, d2 = da * da + dc * dc;
    if (d2 > 9) continue;
    t += k.s * 1.4 * Math.exp(-d2 * 0.7);              // линии обтекают сучок
    if (d2 < 1) knot = Math.max(knot, 1 - Math.sqrt(d2));
  }
  const p = t - Math.floor(t);
  const line = sstep(0.62, 0.9, p) * (1 - sstep(0.93, 1.0, p));   // поздняя древесина: тёмная полоска в конце кольца
  const f = n.f(along, across);           // прожилки: длинные вдоль, частые поперёк
  return [clamp01(line * 0.75 + (f - 0.5) * fib * 2 + 0.12), knot];
}
// цвет дерева: светлая и тёмная древесина, сучок ещё темнее с кольцами
function woodCol(light, dark, g, tone = 1) {
  let c = mix(light, dark, g[0]);
  if (g[1] > 0) { const k = sstep(0, 0.35, g[1]); c = mix(c, mix(dark, [dark[0] * 0.55, dark[1] * 0.5, dark[2] * 0.45], 0.5 + 0.5 * Math.sin(g[1] * 22)), k * 0.9); }
  return [c[0] * tone, c[1] * tone, c[2] * tone];
}
// раскладка полос (доски, ряды): ширины w0..w1 точек, сумма ровно size; возвращает границы
function strips(size, w0, w1, seed) {
  const R = rng(seed), ws = []; let sum = 0;
  while (sum < size) { const w = w0 + (w1 - w0) * R(); ws.push(w); sum += w; }
  const k = size / sum, cuts = [0]; let acc = 0;
  for (const w of ws) { acc += w * k; cuts.push(acc); }
  cuts[cuts.length - 1] = size;
  return cuts;
}
function stripAt(cuts, x) { let i = 0; while (i < cuts.length - 2 && x >= cuts[i + 1]) i++; return i; }

// ---------------------------------------------------------------- сами текстуры
// Каждая - функция (x, y, size) -> [r, g, b] в 0..255 (sRGB). x - по u, y - по v.

const N = { logs: woodNoise(3), planks: woodNoise(7), frame: woodNoise(13), door: woodNoise(17), doorTone: F(4, 1, 19, 1),
  mortar: F(16, 16, 33, 2), brick: F(32, 32, 43, 2), edge: F(12, 12, 51, 2), stone: F(24, 24, 57, 2), metal: F(8, 8, 71, 2) };
const LOGS_K = knotsOf(5, 31, 0.018, 0.03);
const FRAME_K = knotsOf(3, 47, 0.016, 0.026);
const DOOR_K = knotsOf(3, 53, 0.016, 0.026);

const PAINT = {
  // бревно: волокна вдоль, четыре полосы поперёк (на круглом бревне их видно две-три), между ними мягкая тень
  logs(x, y, S) {
    const u = x / S, v = y / S, band = v * 4, bi = Math.floor(band), bf = band - bi;
    const round = 0.74 + 0.32 * Math.pow(Math.sin(Math.PI * bf), 0.55);
    const g = grain(u, v, { rings: 22, warp: 1.3, fib: 0.32, n: N.logs, knots: LOGS_K });
    return woodCol([86, 44, 22], [34, 15, 7], g, round * (0.92 + 0.16 * hash(bi, 1, 11)));
  },
  // тёс: вертикальные доски разной ширины, шов тёмный со светлой кромкой, кое-где стык с двумя гвоздями
  planks(x, y, S) {
    // сдвиг на 4 точки: угол плитки 0..52 (торцы брёвен в coded.js берут uv * 0.1) лежит внутри первой, широкой доски
    const xs = (x + 4) % S, C = PLANK_CUTS, i = stripAt(C, xs), w = C[i + 1] - C[i], lx = xs - C[i], v = y / S;
    let tone = 0.9 + 0.2 * hash(i, 2, 21);
    if (lx < 1.6 || lx > w - 1.2) tone *= 0.52;                 // щель между досками
    else if (lx < 4) tone *= 1.08;                              // светлая кромка
    else if (lx > w - 6) tone *= 0.9 + 0.1 * (w - lx - 1.2) / 4.8;   // тень у правого края
    const jy = hash(i, 3, 23) * S, dj = Math.abs(wrapD((y - jy) / S)) * S;
    if (i > 0 && hash(i, 4, 29) < 0.4) {
      if (dj < 1.3) tone *= 0.55;                               // стык досок
      else for (const nx of [0.3, 0.7]) { const d = Math.hypot(lx - w * nx, dj - 7); if (d < 2.6) tone *= 0.55 + 0.25 * d / 2.6; }
    }
    const g = grain(v + hash(i, 11, 3), (C[i] + lx * 0.85) / S, { rings: 22, warp: 0.5, fib: 0.3, n: N.planks, knots: [] });
    return woodCol([196, 134, 94], [140, 86, 56], g, tone);
  },
  // рама: волокна вдоль, широкие доски с едва заметным швом
  frame(x, y, S) {
    const u = x / S, v = y / S, band = v * 2, bf = band - Math.floor(band);
    const tone = (bf < 0.012 || bf > 0.992 ? 0.62 : 1) * (0.94 + 0.08 * Math.sin(Math.PI * bf));
    const g = grain(u, v, { rings: 16, warp: 1.5, fib: 0.3, n: N.frame, knots: FRAME_K });
    return woodCol([158, 86, 46], [92, 46, 20], g, tone);
  },
  // дверь: волокна поперёк u (по вертикали), выразительный рисунок "шатром"
  door(x, y, S) {
    const u = x / S, v = y / S;
    const g = grain(v, u, { rings: 16, warp: 1.5, fib: 0.3, n: N.door, knots: DOOR_K });
    return woodCol([164, 84, 44], [98, 44, 19], g, 0.97 + 0.06 * N.doorTone(u, v));
  },
  // кирпич: перевязка в полкирпича, тёплая кладка, у каждого кирпича свой тон, светлый верх и тень снизу
  brick(x, y, S) {
    const rows = 20, per = 8, rh = S / rows, ry = Math.floor(y / rh), ly = y - ry * rh;
    const bw = S / per, off = (ry % 2) * bw * 0.5 + (hash(ry, 5, 31) - 0.5) * 6, xx = ((x - off) % S + S) % S, bx = Math.floor(xx / bw), lx = xx - bx * bw;
    const n = N.mortar(x / S, y / S), m = 2.2 + (n - 0.5) * 1.6;
    if (lx < m || ly < m) { const t = 0.92 + 0.16 * n; return [160 * t, 138 * t, 116 * t]; }   // раствор
    const h = hash(bx + ry * 31, 6, 37), k = 0.84 + 0.26 * h, warm = hash(bx + ry * 31, 7, 41);
    let c = mix([140, 68, 46], [160, 90, 54], warm);
    const bev = ly < m + 2.5 ? 1.1 : ly > rh - 2.5 ? 0.82 : lx > bw - 2.5 ? 0.9 : 1;
    const s = k * bev * (0.9 + 0.2 * N.brick(x / S, y / S));
    return [c[0] * s, c[1] * s, c[2] * s];
  },
  // камень цоколя: ряды разной высоты, камни разной длины со скруглёнными неровными краями, раствор темнее
  stonebase(x, y, S) {
    const R = STONE_ROWS, ri = stripAt(R, y), rh = R[ri + 1] - R[ri], ly = y - R[ri];
    const C = STONE_COLS[ri], xs = ((x - C.off) % S + S) % S, si = stripAt(C.cuts, xs), sw = C.cuts[si + 1] - C.cuts[si], lx = xs - C.cuts[si];
    const dx = Math.min(lx, sw - lx), dy = Math.min(ly, rh - ly), rr = 11;
    let d = dx < rr && dy < rr ? rr - Math.hypot(rr - dx, rr - dy) : Math.min(dx, dy);
    d += (N.edge(x / S, y / S) - 0.5) * 9;
    const id = si * 13 + ri * 7, n = N.stone(x / S, y / S);
    if (d < 2.6) { const t = 0.9 + 0.2 * n; return [106 * t, 97 * t, 88 * t]; }
    let c = mix([160, 145, 128], [144, 138, 131], hash(id, 8, 61));
    const k = (0.86 + 0.24 * hash(id, 9, 67)) * (0.8 + 0.2 * sstep(2.6, 10, d)) * (ly < rh * 0.35 ? 1.04 : 1) * (0.9 + 0.2 * n);
    return [c[0] * k, c[1] * k, c[2] * k];
  },
  metal(x, y, S) { const t = 0.985 + 0.03 * N.metal(x / S, y / S); return [151 * t, 140 * t, 120 * t]; },
};
const PLANK_CUTS = [0, ...strips(452, 30, 46, 101).slice(1).map((c) => c + 60)];   // первая доска 60 точек
const STONE_ROWS = strips(512, 44, 72, 103);
const STONE_COLS = STONE_ROWS.slice(0, -1).map((_, i) => ({ off: hash(i, 10, 107) * 512, cuts: strips(512, 56, 118, 109 + i) }));

export const TEX_KEYS = ['logs', 'planks', 'frame', 'door', 'brick', 'stonebase', 'metal'];
const SIZE = { metal: 256 };
// Чуть рисованный тон: каждое значение тянется к ближайшей из 14 ступеней (на треть пути).
const POST = 14, POSTK = 0.33;
// Строки y0..y1 текстуры key в data (RGBA, size x size). Без DOM: можно звать и в node (превью, замер).
function fillRows(key, data, size, y0, y1) {
  const fn = PAINT[key], k = 512 / size;   // раскладка задана в точках плитки 512
  for (let y = y0; y < y1; y++) for (let x = 0; x < size; x++) {
    const c = fn(x * k, y * k, 512), o = (y * size + x) * 4;
    for (let j = 0; j < 3; j++) { const v = c[j] / 255; data[o + j] = 255 * (v + (Math.round(v * POST) / POST - v) * POSTK); }
    data[o + 3] = 255;
  }
}
export function texPixels(key, size = SIZE[key] || 512) { const data = new Uint8Array(size * size * 4); fillRows(key, data, size, 0, size); return { data, size }; }

// Текстура three.js: повтор, sRGB, мипмапы, без переворота (как у прежних jpg из GLB). Рисуется один раз.
// Все семь вместе - около полсекунды счёта, поэтому рисуем кусками по ~12 мс между кадрами (пока идёт заставка):
// до готовности текстура залита средним цветом, материал уже с картой и не перестраивает шейдер.
const MEAN = { logs: [66, 33, 16], planks: [177, 118, 82], frame: [137, 74, 37], door: [146, 72, 36], brick: [146, 84, 57], stonebase: [136, 127, 116], metal: [149, 142, 122] };
const cache = {}, queue = [];
let busy = false;
function pump() {
  const t0 = performance.now();
  while (queue.length && performance.now() - t0 < 12) {
    const j = queue[0], y1 = Math.min(j.size, j.y + 16);
    fillRows(j.key, j.data, j.size, j.y, y1); j.y = y1;
    if (j.y >= j.size) { queue.shift(); j.tex.needsUpdate = true; }
  }
  busy = queue.length > 0; if (busy) setTimeout(pump, 0);
  globalThis.__ownTexLeft = queue.length;   // для проверок и снимков: сколько текстур ещё рисуется
}
export function ownTex(key) {
  if (cache[key]) return cache[key];
  const size = SIZE[key] || 512, data = new Uint8Array(size * size * 4), m = MEAN[key];
  for (let i = 0; i < data.length; i += 4) { data[i] = m[0]; data[i + 1] = m[1]; data[i + 2] = m[2]; data[i + 3] = 255; }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  queue.push({ key, size, data, tex: t, y: 0 }); globalThis.__ownTexLeft = queue.length; if (!busy) { busy = true; setTimeout(pump, 0); }
  return (cache[key] = t);
}
