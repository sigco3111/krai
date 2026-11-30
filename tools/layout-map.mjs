// Раскладка острова на бумаге: карта сверху и замеры. Только читает terrain.js, layout.js, siege-rules.js.
// Запуск из папки island-check: node tools/layout-map.mjs  ->  shots/layout-map-all.png, shots/layout-map-valley.png и замеры в консоль.
// Зачем: увидеть раскладку и проверить правила (кольцо 5.0 на суше, избы не задевают кольцо и дороги,
// места построек между кольцами и на своей земле, логова в конце дорог) без браузера.
import { writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { PATHS, height, levels, regIndex, REGIONS, landPair, withAll, pathDist } from '../game/src/terrain.js';
import { LAY, WORLD } from '../game/src/layout.js';
import { joinPaths, ringCross, makePlots, landShareOf, RULES } from '../game/src/siege-rules.js';

const X0 = -27, X1 = 27, Z0 = -22, Z1 = 21, S = 16, W = (X1 - X0) * S, H = (Z1 - Z0) * S;
const lines = joinPaths(PATHS), R1 = LAY.ring1.R, R2 = LAY.ring2.R;
const f = (v, n = 1) => (v === null || v === undefined || Number.isNaN(v) ? '-' : v.toFixed(n));
const set = (keys) => { levels.fill(0); for (const k of keys) levels[regIndex(k)] = 1; };
const LANDS = ['village', 'forestE', 'forestW', 'pond', 'beach', 'east'];

// ---------------------------------------------------------------- рисование
function canvas() { return { px: new Uint8Array(W * H * 3) }; }
const toPx = (x, z) => [Math.round((x - X0) * S), Math.round((z - Z0) * S)];
function put(c, i, j, col, a = 1) { if (i < 0 || j < 0 || i >= W || j >= H) return; const k = (j * W + i) * 3; for (let q = 0; q < 3; q++) c.px[k + q] = c.px[k + q] * (1 - a) + col[q] * a; }
function disc(c, x, z, r, col, a = 1) { const [ci, cj] = toPx(x, z), rp = r * S; for (let j = Math.floor(cj - rp); j <= cj + rp; j++) for (let i = Math.floor(ci - rp); i <= ci + rp; i++) if ((i - ci) ** 2 + (j - cj) ** 2 <= rp * rp) put(c, i, j, col, a); }
function ring(c, x, z, r, col, w = 1.5, dash = 0) { const n = Math.ceil(r * S * 7); for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2; if (dash && Math.floor(k / dash) % 2) continue; const [i, j] = toPx(x + Math.cos(a) * r, z + Math.sin(a) * r); const wi = Math.ceil(w); for (let dj = -wi; dj <= wi; dj++) for (let di = -wi; di <= wi; di++) if (di * di + dj * dj <= w * w) put(c, i + di, j + dj, col); } }
function seg(c, ax, az, bx, bz, col, w = 1) { const L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L * S * 2); for (let k = 0; k <= n; k++) { const [i, j] = toPx(ax + (bx - ax) * k / n, az + (bz - az) * k / n); for (let dj = -w; dj <= w; dj++) for (let di = -w; di <= w; di++) put(c, i + di, j + dj, col); } }
// изба: прямоугольник 1.68s x 1.42s, повёрнутый на rot (дверь в сторону (sin rot, cos rot))
function box(c, x, z, rot, w, d, col, a = 1) { const ux = Math.cos(rot), uz = -Math.sin(rot), vx = Math.sin(rot), vz = Math.cos(rot), rr = Math.hypot(w, d) / 2 + 0.1;
  const [ci, cj] = toPx(x, z); for (let j = Math.floor(cj - rr * S); j <= cj + rr * S; j++) for (let i = Math.floor(ci - rr * S); i <= ci + rr * S; i++) { const px = (i / S + X0) - x, pz = (j / S + Z0) - z, u = px * ux + pz * uz, v = px * vx + pz * vz; if (Math.abs(u) <= w / 2 && Math.abs(v) <= d / 2) put(c, i, j, col, a); } }
function save(c, name) { const ppm = Buffer.concat([Buffer.from(`P6 ${W} ${H} 255\n`), Buffer.from(c.px)]); writeFileSync('/tmp/layout.ppm', ppm); execSync(`convert /tmp/layout.ppm ${name}`); }

function terrainLayer(c) {
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = X0 + (i + 0.5) / S, z = Z0 + (j + 0.5) / S, h = height(x, z); let col;
    if (h < 0) { const d = Math.min(1, -h / 1.4); col = [40 + 60 * (1 - d), 110 + 90 * (1 - d), 160 + 40 * (1 - d)]; }
    else if (h < 0.3) col = [222, 204, 150];
    else { const g = Math.min(1, (h - 0.3) / 1.2); col = [90 - 30 * g, 150 - 30 * g, 60 - 10 * g]; const pd = pathDist(x, z); if (pd < 0.42) col = [150, 115, 75]; }
    put(c, i, j, col);
  }
}
function overlay(c, full) {
  // сетка мира и рамка камеры
  // v3.5: внешнего кольца нет; серый пунктир R2 - граница, за которой растёт лес (veg.js)
  ring(c, 0, 0, R1, [230, 40, 40], 1.4); ring(c, 0, 0, R2, [150, 150, 150], 1, 6);
  for (let i = 0; i < 4; i++) { const xs = [-WORLD.camX, WORLD.camX], zs = [-WORLD.camZ, WORLD.camZ]; seg(c, xs[0], zs[i % 2], xs[1], zs[i % 2], [255, 255, 255], 0); seg(c, xs[i % 2], zs[0], xs[i % 2], zs[1], [255, 255, 255], 0); }
  { const gx = WORLD.sx / 2, z0 = WORLD.oz - WORLD.sz / 2, z1 = WORLD.oz + WORLD.sz / 2; seg(c, -gx, z0, gx, z0, [0, 0, 0], 0); seg(c, -gx, z1, gx, z1, [0, 0, 0], 0); seg(c, -gx, z0, -gx, z1, [0, 0, 0], 0); seg(c, gx, z0, gx, z1, [0, 0, 0], 0); }
  // леса (пятно, где растут деревья), озерцо водопоя
  for (const k of ['forestE', 'forestW']) ring(c, LAY[k].x, LAY[k].z, 3.6, [10, 60, 10], 1.2, 4);
  disc(c, LAY.pond.x, LAY.pond.z, 1.2, [60, 140, 220]);
  for (const l of LAY.roads) for (let i = 1; i < l.length; i++) seg(c, l[i - 1][0], l[i - 1][1], l[i][0], l[i][1], [255, 255, 255], 0);
  for (const t of LAY.trails) for (let i = 1; i < t.length; i++) seg(c, t[i - 1][0], t[i - 1][1], t[i][0], t[i][1], [240, 230, 200], 0);
  // ворота: первое кольцо (4 стороны) и проёмы внешнего; места башен - квадраты 0.6 x 0.6
  for (const g of LAY.ring1.gates) { disc(c, g.x, g.z, 0.43, [230, 40, 40]); box(c, g.tower.x, g.tower.z, Math.atan2(g.tower.x, g.tower.z), 0.6, 0.6, [255, 0, 0]); }
  for (const g of LAY.ring2.gates) for (const d of g.doors) { disc(c, d.x, d.z, 0.43, [255, 150, 20]); box(c, d.tower.x, d.tower.z, Math.atan2(d.tower.x, d.tower.z), 0.6, 0.6, [255, 0, 0]); }
  // круг у костра, где сидят безработные (решение Лёши 16:56): до 2.2 свободно
  ring(c, 0, 0, 2.2, [255, 240, 120], 1, 3);
  // 6 площадок под стройку: рамка избы размера 1.0 (пустые - белые, занятые стартовыми избами - под избой)
  for (const q of LAY.plots.core) { box(c, q.x, q.z, q.rot, 1.68 * q.s + 0.12, 1.42 * q.s + 0.12, [255, 255, 255], 0.9); box(c, q.x, q.z, q.rot, 1.68 * q.s - 0.04, 1.42 * q.s - 0.04, [90, 150, 60], 1); }
  // избы, которые пока вырастают сами (светлые), палатка и лодка старта (коричневые)
  LAY.huts.forEach(([x, z, rot, s]) => box(c, x, z, rot, 1.68 * s, 1.42 * s, [200, 150, 90], 0.9));
  box(c, LAY.tent.x, LAY.tent.z, LAY.tent.rot, 0.86, 1.05, [120, 60, 20], 0.95); box(c, LAY.boat.x, LAY.boat.z, LAY.boat.rot, 0.4, 1.15, [90, 50, 20], 0.95);
  // v3.5: кружки мест под стройку - как в игре (plot-rings.js): площадки у стен (дом - жёлтый, поле с мельницей - больше,
  // светло-зелёный, внутри рамка поля 2.2 x 1.6), лесопилки на опушке (оранжевые), башни (розовые)
  for (const q of LAY.plots.outer) { if (q.kind === 'field') box(c, q.x, q.z, q.rot, 2.2, 1.6, [200, 230, 120], 0.35); ring(c, q.x, q.z, q.rad, q.kind === 'field' ? [200, 240, 120] : [255, 235, 90], 1.6); }
  for (const b of LAY.plots.build) { if (b.kind === 'sawmill') ring(c, b.x, b.z, 1.15, [255, 170, 60], 1.8); else disc(c, b.x, b.z, 1.1, [230, 60, 230], 0.8); disc(c, b.store.x, b.store.z, 0.35, [150, 0, 150]); disc(c, b.rack.x, b.rack.z, 0.22, [0, 220, 220]); }
  for (const t of LAY.towersFar) { box(c, t.x, t.z, Math.atan2(t.x, t.z), 0.6, 0.6, [255, 0, 0]); ring(c, t.x, t.z, 0.55, [255, 150, 150], 1.6); }
  for (const w of LAY.plots.workshop) { box(c, w.x, w.z, w.rot, 1.3, 1.0, w.kind === 'smithy' ? [60, 60, 70] : [170, 110, 40], 0.95); disc(c, w.rack.x, w.rack.z, 0.22, [0, 220, 220]); }
  disc(c, LAY.totem.x, LAY.totem.z, 0.3, [255, 60, 0]);
  for (const k of LAY.camps) { ring(c, k.x, k.z, 0.6, [0, 255, 255], 1.6); }
  for (const l of LAY.lairs) { disc(c, l.x, l.z, 0.55, [20, 0, 0]); ring(c, l.x, l.z, 0.75, [255, 0, 60], 1.6); }
  for (const r of REGIONS) if (r.kind === 'shrine') ring(c, r.x, r.z, 1.5, [255, 255, 255], 1.4, 3);
  disc(c, 0, 0, 0.5, [255, 200, 0]);
  if (full) disc(c, LAY.berry.x, LAY.berry.z, 0.5, [160, 0, 90], 0.7);
}

// ---------------------------------------------------------------- замеры
// длина по дороге от костра до точки на ней (или до ближайшей точки дороги) и до радиуса R
function along(line, test) { const pts = [[0, 0], ...line.filter((p) => Math.hypot(p[0], p[1]) > 0.05)]; let d = 0;
  for (let i = 1; i < pts.length; i++) { const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 0.02);
    for (let k = 1; k <= n; k++) { const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n; if (test(x, z)) return d + L * k / n; } d += L; } return null; }
const roadLen = (line) => { const pts = [[0, 0], ...line.filter((p) => Math.hypot(p[0], p[1]) > 0.05)]; let d = 0; for (let i = 1; i < pts.length; i++) d += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return d; };
const nearOnRoad = (line, x, z) => { let best = 1e9, at = null; const pts = [[0, 0], ...line]; let d = 0;
  for (let i = 1; i < pts.length; i++) { const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az); for (let k = 0; k <= 50; k++) { const t = k / 50, px = ax + (bx - ax) * t, pz = az + (bz - az) * t, q = Math.hypot(px - x, pz - z); if (q < best) { best = q; at = d + L * t; } } d += L; }
  return { off: best, along: at }; };
const roadDist = (x, z) => { let m = 1e9; for (const p of PATHS) { const vx = p[2] - p[0], vz = p[3] - p[1], t = Math.max(0, Math.min(1, ((x - p[0]) * vx + (z - p[1]) * vz) / (vx * vx + vz * vz))); m = Math.min(m, Math.hypot(x - p[0] - vx * t, z - p[1] - vz * t)); } return m; };
const waterDist = (x, z) => { for (let r = 0.1; r < 6; r += 0.1) for (let a = 0; a < 24; a++) if (height(x + Math.cos(a / 24 * 6.283) * r, z + Math.sin(a / 24 * 6.283) * r) < 0) return r; return 9; };

function report() {
  const out = [];
  out.push('дорог ' + lines.length + ', ворот первого кольца ' + LAY.ring1.gates.length + ' (нужно ' + RULES.plots + '): ' + LAY.ring1.gates.map((g) => g.side + ' ' + g.roads.join('+') + ' ' + g.deg).join(', '));
  // 1. Первое кольцо при одной долине: доля суши по участкам (как в sim/2026-11-25_geo.mjs) и берег на дорогах
  set(['village']);
  for (const R of [4.5, 5.0, 5.5, 6.0]) {
    const ang = LAY.ring1.gates.map((g) => ringCross(lines[g.roads[0]], R).angle), plots = makePlots(ang), sh = plots.map((p) => landShareOf(p, height, { ...RULES, ringR: R }));
    out.push(`кольцо ${R} только долина: доля суши ${sh.map((v) => f(v, 2)).join(' ')} | суша >=0.7: ${sh.filter((v) => v >= 0.7).length} | высота у ворот ${lines.map((l) => { const g = ringCross(l, R); return f(height(g.x, g.z), 2); }).join(' ')}`);
  }
  out.push('только долина: берег на дороге (путь от костра) ' + lines.map((l) => f(along(l, (x, z) => height(x, z) < 0))).join(' '));
  out.push('ворота первого кольца, угол: ' + lines.map((l) => Math.round(ringCross(l, R1).angle * 180 / Math.PI)).join(' '));
  // 2. Все земли подняты
  levels.fill(1);
  out.push('все земли: берег на дороге (путь от костра; - = вся дорога на суше) ' + lines.map((l) => f(along(l, (x, z) => height(x, z) < 0))).join(' '));
  out.push('длина дороги до внешних ворот R2=' + R2 + ': ' + lines.map((l) => f(along(l, (x, z) => Math.hypot(x, z) >= R2))).join(' '));
  out.push('высота у внешних ворот (все земли): ' + lines.map((l) => { const g = ringCross(l, R2); return g ? f(height(g.x, g.z), 2) : '-'; }).join(' '));
  out.push('длина дороги до конца (логово): ' + lines.map((l) => f(roadLen(l))).join(' '));
  // логова
  for (const L of LAY.lairs) {
    const h = height(L.x, L.z), pr = landPair(L.x, L.z), w = waterDist(L.x, L.z), d = L.roads.map((i) => f(roadLen(lines[i])) + (Math.hypot(lines[i][lines[i].length - 1][0] - L.x, lines[i][lines[i].length - 1][1] - L.z) > 0.3 ? '(логово в ' + Math.hypot(lines[i][lines[i].length - 1][0] - L.x, lines[i][lines[i].length - 1][1] - L.z).toFixed(1) + ' за концом дороги)' : ''));
    out.push(`логово ${L.key}: (${L.x}, ${L.z}) r ${f(Math.hypot(L.x, L.z))} высота ${f(h, 2)} земля ${pr.map((k) => (k < 0 ? 'база' : REGIONS[k].key)).join('/')} до воды ${f(w)} | путь по дорогам ${d.join(', ')}`);
  }
  // 3. Избы: кольцо, дороги, ворота, соседи
  const gates = LAY.ring1.gates;
  LAY.huts.forEach(([x, z, rot, s], i) => {
    const rf = 0.95 * s, r = Math.hypot(x, z), rd = roadDist(x, z), gd = Math.min(...gates.map((g) => Math.hypot(g.x - x, g.z - z)));
    const nb = Math.min(...LAY.huts.filter((_, k) => k !== i).map(([x2, z2, , s2]) => Math.hypot(x2 - x, z2 - z) - 0.95 * s2 - rf));
    const ok = r + rf <= R1 - 0.3 && rd >= rf + 0.25 && gd >= rf + 0.8 && nb > 0.3;
    out.push(`изба ${i} (растёт сама до следующего этапа): r ${f(r, 2)} край ${f(r + rf, 2)} (кольцо ${R1}) | до дороги ${f(rd, 2)} - радиус избы ${f(rf, 2)} = ${f(rd - rf, 2)} | до ворот ${f(gd - rf, 2)} | до соседа ${f(nb, 2)} ${ok ? 'ok' : 'ПЛОХО'}`);
  });
  for (const [nm, p, rr] of [['тотем', LAY.totem, 0.3], ...LAY.plots.workshop.map((q) => ['мастерская ' + q.kind, q, 0.65]), ...LAY.plots.workshop.map((q) => ['стойка ' + q.tool, q.rack, 0.2])]) out.push(`${nm}: r ${f(Math.hypot(p.x, p.z), 2)} край ${f(Math.hypot(p.x, p.z) + rr, 2)} | до дороги ${f(roadDist(p.x, p.z) - rr, 2)} | до ближайшей избы ${f(Math.min(...LAY.huts.map(([x, z, , s]) => Math.hypot(x - p.x, z - p.z) - 0.95 * s - rr)), 2)} | до ворот ${f(Math.min(...gates.map((g) => Math.hypot(g.x - p.x, g.z - p.z))) - rr, 2)}`);
  for (const q of LAY.plots.core) { const rf = 0.95 * q.s, r = Math.hypot(q.x, q.z); out.push(`площадка ${q.i} ${q.deg} гр.: r ${f(r, 2)}, от ${f(r - rf, 2)} до ${f(r + rf, 2)} (круг у костра 2.2, кольцо ${R1}) | до оси дороги ${f(roadDist(q.x, q.z) - rf, 2)} | до ворот ${f(Math.min(...gates.map((g) => Math.hypot(g.x - q.x, g.z - q.z))) - rf, 2)}`); }
  for (const g of LAY.ring1.gates) out.push(`башня ${g.side}: (${g.tower.x}, ${g.tower.z}) r ${f(Math.hypot(g.tower.x, g.tower.z), 2)} | до оси дороги ${f(roadDist(g.tower.x, g.tower.z) - 0.3, 2)} | до площадки ${f(Math.min(...LAY.plots.core.map((q) => Math.hypot(q.x - g.tower.x, q.z - g.tower.z) - 0.95 * q.s)) - 0.3, 2)}`);
  for (const t of LAY.towersFar) { set(['village']); const wet = height(t.x, t.z) < 0.3; levels.fill(1); const pr = landPair(t.x, t.z);
    out.push(`башня на второй земле ${t.side} (дорога ${t.road}): (${t.x}, ${t.z}) r ${f(Math.hypot(t.x, t.z), 2)} высота ${f(height(t.x, t.z), 2)} земля ${pr.map((k) => (k < 0 ? 'база' : REGIONS[k].key)).join('/')} | до оси дороги ${f(roadDist(t.x, t.z), 2)} (край ${f(roadDist(t.x, t.z) - 0.3, 2)}) | при одной долине ${wet ? 'под водой' : 'на суше'}`); }
  // площадки у стен снаружи (v3.5)
  for (const q of LAY.plots.outer) { set(['village']); const hv = height(q.x, q.z); levels.fill(1); let lo = 9; for (let a = 0; a < 16; a++) lo = Math.min(lo, height(q.x + Math.cos(a / 16 * 6.283) * q.rad, q.z + Math.sin(a / 16 * 6.283) * q.rad)); const pr = landPair(q.x, q.z);
    out.push(`у стен ${q.i} ${q.kind} ${q.deg} гр.: (${q.x}, ${q.z}) круг ${q.rad}, от ${f(Math.hypot(q.x, q.z) - q.rad, 2)} до ${f(Math.hypot(q.x, q.z) + q.rad, 2)} | до оси дороги ${f(roadDist(q.x, q.z), 2)} (край круга до края дороги ${f(roadDist(q.x, q.z) - q.rad - 0.42, 2)}) | земля ${pr.map((k) => (k < 0 ? 'база' : REGIONS[k].key)).join('/')} | мин. высота по кругу (все земли) ${f(lo, 2)} | при одной долине ${hv < 0.3 ? 'под водой' : 'на суше'}`); }
  out.push(`палатка (${LAY.tent.x}, ${LAY.tent.z}) высота на старте ${(() => { set([]); const h = height(LAY.tent.x, LAY.tent.z); levels.fill(1); return f(h, 2); })()} | лодка (${LAY.boat.x}, ${LAY.boat.z}) высота на старте ${(() => { set([]); const h = height(LAY.boat.x, LAY.boat.z); levels.fill(1); return f(h, 2); })()}, все земли ${f(height(LAY.boat.x, LAY.boat.z), 2)}`);
  // 4. Места между кольцами
  const roadOf = (key) => LAY.lairs.find((l) => l.key === key).roads;
  for (const b of LAY.plots.build) {
    const pr = landPair(b.x, b.z), rs = roadOf(b.key), via = rs.map((i) => { const n = nearOnRoad(lines[i], b.store.x, b.store.z); return { i, ...n }; }).sort((a, c) => a.off - c.off)[0];
    set(['village']); const wet = height(b.x, b.z) < 0; levels.fill(1);
    out.push(`постройка ${b.kind} (${b.key}): r ${f(Math.hypot(b.x, b.z))} высота ${f(height(b.x, b.z), 2)} земля ${pr.map((k) => (k < 0 ? 'база' : REGIONS[k].key)).join('/')} до дороги ${f(roadDist(b.x, b.z))} при одной долине ${wet ? 'под водой' : 'на суше'} | склад r ${f(Math.hypot(b.store.x, b.store.z))}, путь от костра: по дороге ${via.i} ${f(via.along)} + в сторону ${f(via.off)} = ${f(via.along + via.off)}, тачка туда-обратно ${f((via.along + via.off) * (1 / 0.36 + 1 / 0.45))} с`);
  }
  for (const k of LAY.camps) out.push(`лагерь ${k.key} (${k.n}): r ${f(Math.hypot(k.x, k.z))} высота ${f(height(k.x, k.z), 2)} до дороги ${f(roadDist(k.x, k.z))}`);
  // 5. Размер острова: крайние точки суши
  let ex = [1e9, -1e9, 1e9, -1e9]; for (let z = -24; z <= 24; z += 0.2) for (let x = -28; x <= 28; x += 0.2) if (height(x, z) > 0) { ex = [Math.min(ex[0], x), Math.max(ex[1], x), Math.min(ex[2], z), Math.max(ex[3], z)]; }
  out.push(`суша всех земель: x ${f(ex[0])}..${f(ex[1])}, z ${f(ex[2])}..${f(ex[3])} | сетка земли x +-${WORLD.sx / 2}, z ${WORLD.oz - WORLD.sz / 2}..${WORLD.oz + WORLD.sz / 2} | камера x +-${WORLD.camX}, z +-${WORLD.camZ}`);
  // площади земель: точки, где земля поднимает сушу (было/стало сравниваем вручную)
  const area = {}; for (const k of LANDS) { set(LANDS.filter((q) => q !== k)); let n0 = 0; for (let z = -24; z <= 24; z += 0.25) for (let x = -28; x <= 28; x += 0.25) if (height(x, z) > 0) n0++; levels.fill(1); let n1 = 0; for (let z = -24; z <= 24; z += 0.25) for (let x = -28; x <= 28; x += 0.25) if (height(x, z) > 0) n1++; area[k] = (n1 - n0) / 16; }
  out.push('площадь, которую добавляет земля (все остальные подняты): ' + Object.entries(area).map(([k, v]) => k + ' ' + f(v, 0)).join(', '));
  return out;
}

const full = canvas(); levels.fill(1); terrainLayer(full); overlay(full, true); save(full, 'shots/layout-map-all.png');
const val = canvas(); set(['village']); terrainLayer(val); overlay(val, false); save(val, 'shots/layout-map-valley.png');
console.log(report().join('\n'));
