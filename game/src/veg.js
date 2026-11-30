// Растительность: трава из десятков тысяч травинок на ветру, цветы, деревья с кроной из листовых карточек.
// Карточка - маленький прямоугольник с нарисованной веткой листьев; сотни таких дают пышную крону.
import { lit, PHONE } from './quality.js';
import * as THREE from 'three';
import { height, slopeY, surface, noise2, smooth, pathDist, farRoadDist, withAll, landPair, sagAt, NREG, REGIONS, SHRINES_ON } from './terrain.js';
// замок на первой святыне (regions.js): внутри его стен ни деревьев, ни травы. Святыни выключены - земля как везде
const CASTLE = { x: REGIONS[0].x, z: REGIONS[0].z, r: SHRINES_ON ? 3.0 : -1 };
import { LAY, EAST_SAWMILL } from './layout.js';
import { canvasTex, mulberry32, tube, V, merge } from './util.js';
import { PERF, staticDirty, TILT, cocAt, uvdOf } from './perf.js';

let rnd = mulberry32(77);   // let: дубы рощи строятся своим зерном и не сдвигают случайные числа леса (п.4 раунда 4)
const RR = (a, b) => a + (b - a) * rnd();
// uLevel - насколько каждая земля поднялась из воды: по нему растения у границы опускаются вместе с ещё не поднятой землёй
export const windU = { uTime: { value: 0 }, uGrow: { value: new Array(NREG).fill(0) }, uLevel: { value: new Array(NREG).fill(0) } };   // по числу земель (поправка 3.6: 10 с Отмелью)

// ---------- текстуры листвы ----------
const tr = mulberry32(21);
export const texLeaf = canvasTex(256, 256, (g, s) => {
  g.clearRect(0, 0, s, s);
  for (let i = 0; i < 46; i++) {
    const x = 30 + tr() * (s - 60), y = 30 + tr() * (s - 60), a = tr() * 6.28, L = 26 + tr() * 22, W = L * (0.42 + tr() * 0.14);
    g.save(); g.translate(x, y); g.rotate(a);
    const v = 150 + tr() * 105 | 0;
    g.fillStyle = `rgb(${v * 0.86 | 0},${v},${v * 0.62 | 0})`;
    g.beginPath(); g.moveTo(-L / 2, 0); g.quadraticCurveTo(0, -W, L / 2, 0); g.quadraticCurveTo(0, W, -L / 2, 0); g.fill();
    g.strokeStyle = 'rgba(255,255,220,0.35)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(-L / 2, 0); g.lineTo(L / 2, 0); g.stroke();
    g.restore();
  }
}, { srgb: true, wrap: false });
export const texNeedle = canvasTex(128, 256, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  g.strokeStyle = '#5a4630'; g.lineWidth = 3; g.beginPath(); g.moveTo(w / 2, h); g.lineTo(w / 2, 6); g.stroke();
  for (let y = h - 4; y > 4; y -= 2.2) {
    const k = 1 - y / h, len = (0.5 - Math.abs(k - 0.42) * 0.55) * w * (0.75 + tr() * 0.4);
    for (const dir of [-1, 1]) {
      const v = 120 + tr() * 135 | 0;
      g.strokeStyle = `rgb(${v * 0.62 | 0},${v},${v * 0.6 | 0})`; g.lineWidth = 1.5 + tr();
      g.beginPath(); g.moveTo(w / 2, y); g.lineTo(w / 2 + dir * len, y - len * 0.5 + tr() * 6); g.stroke();
    }
  }
}, { srgb: true, wrap: false });
const texBark = canvasTex(128, 256, (g, w, h) => {
  g.fillStyle = '#9a8468'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 300; i++) { const x = tr() * w, y = tr() * h, L = 14 + tr() * 60; g.strokeStyle = tr() > 0.4 ? `rgba(40,26,14,${0.15 + tr() * 0.4})` : `rgba(210,190,160,${0.1 + tr() * 0.2})`; g.lineWidth = 1 + tr() * 2.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (tr() - 0.5) * 6, y + L); g.stroke(); }
}, { srgb: true, repeat: 1 });

function windy(mat, strength, flutter) {
  mat.userData.wind = [strength, flutter];
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = windU.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 wp = instanceMatrix[3].xyz;
      #else
        vec3 wp = modelMatrix[3].xyz;
      #endif
      float hh = max(position.y, 0.0);
      float sw = sin(uTime * 1.3 + wp.x * 0.7 + wp.z * 0.5) * ${strength.toFixed(3)} * hh;
      float fl = sin(uTime * 4.3 + position.x * 9.0 + position.z * 7.0 + position.y * 5.0) * ${flutter.toFixed(3)};
      transformed.x += sw + fl; transformed.z += sw * 0.6 + fl * 0.7;`);
  };
  return mat;
}
export const matLeaf = windy(lit({ map: texLeaf, alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide, vertexColors: true, roughness: 0.82, envMapIntensity: 0.45 }), 0.035, 0.012);
export const matNeedle = windy(lit({ map: texNeedle, alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide, vertexColors: true, roughness: 0.85, envMapIntensity: 0.35 }), 0.022, 0.006);
export const matBark = lit({ map: texBark, bumpMap: texBark, bumpScale: 2.5, color: 0x6b513a, roughness: 0.95, envMapIntensity: 0.3 });
export const depthLeaf = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: texLeaf, alphaTest: 0.45, side: THREE.DoubleSide });
export const depthNeedle = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: texNeedle, alphaTest: 0.4, side: THREE.DoubleSide });

// ---------- геометрия из карточек ----------
class Cards {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  // c - центр, t и b - полуоси карточки, n - общая нормаль (мягкий свет), col - цвет
  quad(c, t, b, n, col) {
    const k = this.p.length / 3;
    const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]], uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (let q = 0; q < 4; q++) {
      this.p.push(c.x + t.x * pts[q][0] + b.x * pts[q][1], c.y + t.y * pts[q][0] + b.y * pts[q][1], c.z + t.z * pts[q][0] + b.z * pts[q][1]);
      this.n.push(n.x, n.y, n.z); this.u.push(uvs[q][0], uvs[q][1]); this.c.push(col.r, col.g, col.b);
    }
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    return g;
  }
}
const up = V(0, 1, 0);
function randDir() { const u = rnd() * 2 - 1, a = rnd() * 6.2832, s = Math.sqrt(1 - u * u); return V(Math.cos(a) * s, u, Math.sin(a) * s); }

// лиственная крона: карточки на неровном эллипсоиде, нормали смотрят наружу от центра
export function broadleaf({ crownR = 0.55, crownH = 0.5, trunkH = 0.7, cards = 150, dark = 0x2f5220, light = 0x86b043, size = 0.3, trunkR = 0.075, radial = 7 } = {}) {
  const cs = new Cards(), cd = new THREE.Color(dark), cl = new THREE.Color(light), col = new THREE.Color();
  const center = V(0, trunkH + crownH * 0.75, 0);
  // крона из нескольких комков, чтобы силуэт не был шаром
  const lobes = [{ o: V(0, 0, 0), k: 1 }];
  for (let i = 0; i < 4; i++) lobes.push({ o: V(RR(-0.5, 0.5) * crownR, RR(-0.25, 0.35) * crownH, RR(-0.5, 0.5) * crownR), k: RR(0.55, 0.8) });
  for (let i = 0; i < cards; i++) {
    const lb = lobes[i % lobes.length], d = randDir(); if (d.y < -0.55) d.y *= -0.5;
    const f = 0.62 + 0.38 * Math.sqrt(rnd());
    const c = V(d.x * crownR * lb.k * f, d.y * crownH * lb.k * f, d.z * crownR * lb.k * f).add(lb.o).add(center);
    const n = d.clone().addScaledVector(randDir(), 0.55).normalize();
    const t = new THREE.Vector3().crossVectors(n, Math.abs(n.y) > 0.9 ? V(1, 0, 0) : up).normalize();
    const b = new THREE.Vector3().crossVectors(n, t);
    const a = rnd() * 6.28, s = size * RR(0.75, 1.25);
    const t2 = t.clone().multiplyScalar(Math.cos(a) * s).addScaledVector(b, Math.sin(a) * s), b2 = t.clone().multiplyScalar(-Math.sin(a) * s).addScaledVector(b, Math.cos(a) * s);
    const out = c.clone().sub(center).normalize();
    const shade = THREE.MathUtils.clamp(0.28 + out.y * 0.42 + f * 0.35 + RR(-0.1, 0.1), 0, 1);
    col.copy(cd).lerp(cl, shade);
    cs.quad(c, t2, b2, out.clone().lerp(up, 0.3).normalize(), col);
  }
  const bend = V(RR(-0.08, 0.08), 0, RR(-0.08, 0.08));
  const parts = [tube([V(0, -0.05, 0), V(bend.x, trunkH * 0.5, bend.z), V(bend.x * 1.6, trunkH + crownH * 0.5, bend.z * 1.6)], (t) => trunkR * (1.25 - t * 0.85), radial, 8)];
  for (let i = 0; i < 3; i++) { const a = i * 2.1 + rnd(), y0 = trunkH * RR(0.55, 0.9); parts.push(tube([V(bend.x, y0, bend.z), V(Math.cos(a) * crownR * 0.35, y0 + crownH * 0.35, Math.sin(a) * crownR * 0.35), V(Math.cos(a) * crownR * 0.7, y0 + crownH * 0.7, Math.sin(a) * crownR * 0.7)], (t) => trunkR * (0.5 - t * 0.38), 5, 5)); }
  return { leaf: cs.build(), trunk: merge(parts) };
}
// крона из нескольких комков в заданных местах: для больших деревьев с ветвями
export function crown(lobes, { size = 0.3, dark = 0x2f5220, light = 0x86b043 } = {}) {
  const cs = new Cards(), cd = new THREE.Color(dark), cl = new THREE.Color(light), col = new THREE.Color();
  const ctr = V(0, 0, 0); lobes.forEach((l) => ctr.add(l.c)); ctr.multiplyScalar(1 / lobes.length);
  for (const l of lobes) for (let i = 0; i < l.n; i++) {
    const d = randDir(); if (d.y < -0.55) d.y *= -0.5;
    const f = 0.6 + 0.4 * Math.sqrt(rnd());
    const c = V(d.x * l.rx * f, d.y * l.ry * f, d.z * l.rx * f).add(l.c);
    const n = d.clone().addScaledVector(randDir(), 0.55).normalize();
    const t = new THREE.Vector3().crossVectors(n, Math.abs(n.y) > 0.9 ? V(1, 0, 0) : up).normalize(), b = new THREE.Vector3().crossVectors(n, t);
    const a = rnd() * 6.28, s = size * RR(0.75, 1.25);
    const t2 = t.clone().multiplyScalar(Math.cos(a) * s).addScaledVector(b, Math.sin(a) * s), b2 = t.clone().multiplyScalar(-Math.sin(a) * s).addScaledVector(b, Math.cos(a) * s);
    const out = c.clone().sub(ctr).normalize().lerp(d, 0.5).normalize();
    col.copy(cd).lerp(cl, THREE.MathUtils.clamp(0.22 + d.y * 0.42 + f * 0.36 + RR(-0.1, 0.1), 0, 1));
    cs.quad(c, t2, b2, out.lerp(up, 0.3).normalize(), col);
  }
  return cs.build();
}
// хвойное: ярусы свисающих лап вокруг ствола
export function conifer({ h = 1.9, L0 = 0.62, tiers = 9, dark = 0x1c3a22, light = 0x4a7a3a } = {}) {
  const cs = new Cards(), cd = new THREE.Color(dark), cl = new THREE.Color(light), col = new THREE.Color();
  for (let k = 0; k < tiers; k++) {
    const u = k / (tiers - 1), y = h * (0.2 + 0.74 * u), L = L0 * Math.pow(1 - u, 0.85) + 0.1, n = 7 + (k % 2);
    for (let j = 0; j < n; j++) {
      const a = (j + (k % 2) * 0.5 + RR(-0.15, 0.15)) / n * 6.2832, dir = V(Math.cos(a), 0, Math.sin(a));
      const droop = 0.42 + RR(-0.08, 0.08), len = L * RR(0.85, 1.12);
      const along = dir.clone().multiplyScalar(len * 0.5).add(V(0, -len * droop * 0.5, 0));
      const side = V(-dir.z, 0, dir.x).multiplyScalar(len * 0.36);
      const c = V(0, y, 0).add(along);
      col.copy(cd).lerp(cl, THREE.MathUtils.clamp(0.25 + u * 0.45 + RR(-0.08, 0.15), 0, 1));
      cs.quad(c, side, along, dir.clone().multiplyScalar(0.55).add(V(0, 0.83, 0)).normalize(), col);
    }
  }
  for (let j = 0; j < 4; j++) { const a = j * 1.57 + 0.4, dir = V(Math.cos(a), 0, Math.sin(a)); col.copy(cd).lerp(cl, 0.8); cs.quad(V(0, h * 1.0, 0), V(-dir.z, 0, dir.x).multiplyScalar(0.07), V(dir.x * 0.03, 0.14, dir.z * 0.03), V(dir.x * 0.5, 0.86, dir.z * 0.5), col); }
  const trunk = tube([V(0, -0.05, 0), V(RR(-0.02, 0.02), h * 0.5, RR(-0.02, 0.02)), V(0, h * 0.98, 0)], (t) => 0.075 * (1.2 - t), 6, 6);
  return { leaf: cs.build(), trunk };
}
const VAR = {
  leaf: [broadleaf({}), broadleaf({ crownR: 0.68, crownH: 0.56, trunkH: 0.85, cards: 190, light: 0x9bbf4a }), broadleaf({ crownR: 0.48, crownH: 0.62, trunkH: 0.6, cards: 130, dark: 0x35561f, light: 0x7aa53c })],
  pine: [conifer({}), conifer({ h: 2.4, L0: 0.7, tiers: 11 }), conifer({ h: 1.5, L0: 0.5, tiers: 7, light: 0x56823c })],
  bush: [broadleaf({ crownR: 0.3, crownH: 0.2, trunkH: 0.02, cards: 34, size: 0.17, trunkR: 0.02 }), broadleaf({ crownR: 0.24, crownH: 0.18, trunkH: 0.02, cards: 26, size: 0.15, trunkR: 0.02, light: 0x9cc24e })],
  // тест руками 4, п.4: дубы Старой рощи - той же техникой, что лес острова (карточки листвы, ветер, кора), а не шары-кроны
  // coded-eco.js oak. Дуб: ствол толще и ниже, крона шире и площе, зелень темнее (dark/light ниже, чем у leaf)
  // Строятся при первом дубе своим зерном (oakVar): иначе карточки дубов брали бы числа из общего ряда и лес острова
  // встал бы по-другому
  oak: null,
};
function oakVar() {
  if (VAR.oak) return VAR.oak;
  const keep = rnd; rnd = mulberry32(911);
  VAR.oak = [broadleaf({ crownR: 0.8, crownH: 0.5, trunkH: 0.78, cards: 230, size: 0.32, trunkR: 0.12, dark: 0x1a3312, light: 0x557a28 }),
    broadleaf({ crownR: 0.7, crownH: 0.55, trunkH: 0.85, cards: 210, size: 0.31, trunkR: 0.11, dark: 0x1d3613, light: 0x5c812c })];
  rnd = keep; return VAR.oak;
}
function leafMatFor(kind) { return kind === 'pine' ? [matNeedle, depthNeedle] : [matLeaf, depthLeaf]; }
// Листва на телефоне рисуется в два прохода. Замер на Mali-G57: карточки листьев лежат слоями, и закраска каждого слоя
// стоила 15 мс из 39 на кадр. Первый проход пишет только глубину (дёшево), второй красит листву и проходит
// проверку глубины лишь там, где слой верхний. В итоге дорогая закраска считается один раз на пиксель.
const twoPass = new Map();
function leafTwoPass(m) {
  if (!twoPass.has(m)) {
    const [st, fl] = m.userData.wind;
    const pre = windy(new THREE.MeshBasicMaterial({ map: m.map, alphaTest: m.alphaTest, side: THREE.DoubleSide, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 }), st, fl);
    const col = windy(m.clone(), st, fl); col.depthWrite = false; // глубину уже записал первый проход
    twoPass.set(m, [pre, col]);
  }
  return twoPass.get(m);
}
// Мягкие края листьев работают только вместе со сглаживанием кадра. Включаем их ровно тогда, когда оно есть.
export function setLeafCoverage(on) {
  const list = [matLeaf, matNeedle]; for (const [pre, col] of twoPass.values()) list.push(pre, col);
  for (const m of list) if (m.alphaToCoverage !== on) { m.alphaToCoverage = on; m.needsUpdate = true; }
}
// отдельное дерево-объект: для земель, которые вырастают позже
export function treeObject(kind, v = 0) {
  const list = kind === 'oak' ? oakVar() : VAR[kind], g = new THREE.Group(), geo = list[v % list.length], [m, d] = leafMatFor(kind);
  const leaf = new THREE.Mesh(geo.leaf, m); leaf.customDepthMaterial = d; leaf.castShadow = true;
  const trunk = new THREE.Mesh(geo.trunk, matBark); trunk.castShadow = trunk.receiveShadow = true;
  g.add(leaf, trunk);
  return g;
}

// ---------- лес и кусты основного острова ----------
const _s = new THREE.Vector3();
export function createForest(parent, lite) {
  const lists = withAll(() => {
  const lists = { leaf: [[], [], []], pine: [[], [], []], bush: [[], []] };
  const put = (kind, x, z, s) => { const h = height(x, z); if (h < 0.32 || h > 1.75) return; lists[kind][(rnd() * lists[kind].length) | 0].push({ x, y: h - 0.02, z, s, r: rnd() * 6.28 }); };
  const P = LAY, fe = P.forestE, fw = P.forestW, far = (p, x, z, d) => Math.hypot(x - p.x, z - p.z) > d;
  // где деревьям нельзя: деревня, водопой, рыбацкий берег, ягодная поляна, гора, проход к пещере, тропы и места рубки.
  // Раскладка 2: деревьев нет до внешнего кольца частокола (между кольцами - чистая трава под дома и постройки),
  // а у мест под стройку, лагерей и логов - поляны.
  const R2 = P.ring2.R;
  // v3.5: лесопилка стоит на опушке впритык к лесу - поляна вокруг неё узкая (1.3), деревья сразу за ней.
  // Площадки у стен, башни на второй земле, палатка и лодка старта - тоже без деревьев и кустов
  const CLEAR = [...P.plots.build.map((b) => ({ x: b.x, z: b.z, r: b.kind === 'sawmill' ? 1.3 : 2.0 })), ...P.plots.outer.map((q) => ({ x: q.x, z: q.z, r: q.rad + 0.25 })), ...P.towersFar.map((t) => ({ x: t.x, z: t.z, r: 0.7 })),
    { x: P.tent.x, z: P.tent.z, r: 1.0 }, { x: P.boat.x, z: P.boat.z, r: 1.6 }, ...P.plots.build.map((b) => ({ x: b.store.x, z: b.store.z, r: 1.0 })), ...P.plots.house.map((h) => ({ x: h.x, z: h.z, r: 1.5 })),
    ...P.camps.map((c) => ({ x: c.x, z: c.z, r: c.clear || 1.4 })), ...P.lairs.map((l) => ({ x: l.x, z: l.z, r: l.clear || 1.4 })), ...P.plots.workshop.map((w) => ({ x: w.x, z: w.z, r: 1.0 })), ...P.decor.map((d) => ({ x: d.x, z: d.z, r: 0.8 })), ...P.ring2.gates.flatMap((g) => g.doors.flatMap((d) => [{ x: d.x, z: d.z, r: 1.3 }, { x: d.tower.x, z: d.tower.z, r: 0.8 }]))];   // поправка 3.3: у стороны 1-2 проёма и башни
  const clear = (x, z) => CLEAR.every((c) => Math.hypot(x - c.x, z - c.z) > c.r);
  const common = (x, z) => far(CASTLE, x, z, CASTLE.r + 0.6) && Math.hypot((x - P.pond.x) / 1.25, z - P.pond.z) > 3.5 && far(P.beach, x, z + 1.2, 2.7) && far(P.berry, x, z, 1.5) && far(P.mount, x, z, 3.7)
    && !(Math.abs(x - P.cave.x) < 2.0 && z < -4.6 && z > P.mount.z) && far(P.chopE, x, z, 0.9) && far(P.chopW, x, z, 0.9) && pathDist(x, z, false) > 0.8 && clear(x, z);
  const free = (x, z) => Math.hypot(x, z) > R2 + 0.6 && common(x, z);
  // кусты можно и между кольцами, но не в деревне и не на местах под стройку
  const freeBush = (x, z) => Math.hypot(x, z) > P.ring1.R + 1.0 && common(x, z);
  // два густых леса: сгущаются к середине
  const blob = (c, rx, rz) => { const a = rnd() * 6.28, d = Math.pow(rnd(), 0.7); return [c.x + Math.cos(a) * d * rx, c.z + Math.sin(a) * d * rz]; };
  for (let i = 0; i < 150; i++) { const [x, z] = blob(fe, 4.0, 3.5); if (free(x, z)) put(rnd() < 0.85 ? 'pine' : 'leaf', x, z, RR(0.8, 1.35)); }
  for (let i = 0; i < 135; i++) { const [x, z] = blob(fw, 4.0, 3.6); if (free(x, z)) put(rnd() < 0.6 ? 'pine' : 'leaf', x, z, RR(0.8, 1.3)); }
  // рощи и одиночные деревья по лугам: растут пятнами, между ними остаётся воздух
  for (let i = 0; i < 520; i++) { const a = rnd() * 6.28, d = RR(R2 + 0.6, 18.5), x = Math.cos(a) * d, z = Math.sin(a) * d * 0.85 - 0.5; if (free(x, z) && noise2(x * 0.42 + 9, z * 0.42) > 0.6) put(rnd() < 0.8 ? 'leaf' : 'pine', x, z, RR(0.75, 1.25)); }
  for (let i = 0; i < 330; i++) { const a = rnd() * 6.28, d = RR(P.ring1.R + 1.0, 18.5), x = Math.cos(a) * d, z = Math.sin(a) * d * 0.85 - 0.5, h = height(x, z); if (h > 0.4 && freeBush(x, z) && surface(x, z, h, 1).dirt < 0.3 && noise2(x * 0.6 + 4, z * 0.6 + 21) > 0.45) put('bush', x, z, RR(0.8, 1.5)); }
  // ягодная поляна: кусты полукругом
  for (let i = 0; i < 9; i++) { const a = -0.6 + i * 0.42; put('bush', P.berry.x + Math.cos(a) * RR(1.0, 1.5), P.berry.z + Math.sin(a) * RR(1.0, 1.5), RR(1.1, 1.6)); }
  // Поправка 3.6. Свой жребий, чтобы раскладка леса выше не сдвинулась.
  // 1) Восточный лес без лесопилки (layout.js EAST_SAWMILL): лес дорастает до дороги - на месте лесопилки и старого лагеря
  const r2 = mulberry32(3601), R2r = (a, b) => a + (b - a) * r2();
  if (!EAST_SAWMILL) for (const [c, rx, rz, n] of [[{ x: 6.5, z: -9.9 }, 1.7, 1.2, 40], [{ x: 9.1, z: -6.9 }, 1.2, 1.0, 22]]) for (let i = 0; i < n; i++) {
    const a = r2() * 6.28, d = Math.pow(r2(), 0.7), x = c.x + Math.cos(a) * d * rx, z = c.z + Math.sin(a) * d * rz, h = height(x, z);
    if (h < 0.32 || h > 1.75 || Math.hypot(x, z) < R2 + 0.6 || pathDist(x, z) <= 0.8 || !clear(x, z) || !far(P.chopE, x, z, 0.9)) continue;
    lists[r2() < 0.8 ? 'pine' : 'leaf'][(r2() * 3) | 0].push({ x, y: h - 0.02, z, s: R2r(0.8, 1.3), r: r2() * 6.28 });
  }
  // 2) дальние земли: на ветках дорог, у построек и на поле дола деревьев нет (дубы рощи - regions.js, со своей землёй)
  const FAR = (P.plots.far || []).flatMap((b) => [{ x: b.x, z: b.z, r: b.r + 0.5 }, { x: b.store.x, z: b.store.z, r: 0.9 }, ...(b.mill ? [{ x: b.mill.x, z: b.mill.z, r: 1.1 }] : []), ...(b.meadow ? [{ x: b.meadow.x, z: b.meadow.z, r: b.meadow.r + 0.4 }] : [])]);
  for (const kind in lists) lists[kind] = lists[kind].map((l) => l.filter((t) => farRoadDist(t.x, t.z) > 0.75 && FAR.every((c) => Math.hypot(t.x - c.x, t.z - c.z) > c.r)));
  return lists;
  });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color();
  // Дерево помнит, каким землям принадлежит, и появляется, когда они выросли. До этого оно сжато в точку.
  const groups = [];
  for (const kind in lists) lists[kind].forEach((list, v) => {
    if (!list.length) return;
    const geo = VAR[kind][v], [m, d] = leafMatFor(kind);
    const tp = PHONE ? leafTwoPass(m) : null;
    const leaf = new THREE.InstancedMesh(geo.leaf, tp ? tp[1] : m, list.length), trunk = new THREE.InstancedMesh(geo.trunk, matBark, list.length);
    list.forEach((t, i) => {
      e.set(RR(-0.04, 0.04), t.r, RR(-0.04, 0.04)); t.q = new THREE.Quaternion().setFromEuler(e); t.p = V(t.x, t.y, t.z); t.sc = V(t.s, t.s * RR(0.9, 1.15), t.s);
      t.pair = landPair(t.x, t.z); t.k = t.pair[0] < 0 ? 1 : 0; t.e2 = Math.max(t.k, 0.0001);
      [t.inf, t.drop] = sagAt(t.x, t.z, t.pair[0], t.pair[1]); t.y0 = t.y; t.lv = 0; t.p.y = t.y0 - t.drop;
      m4.compose(t.p, t.q, _s.copy(t.sc).multiplyScalar(t.e2)); leaf.setMatrixAt(i, m4); trunk.setMatrixAt(i, m4);
      leaf.setColorAt(i, col.setHSL(0, 0, RR(0.82, 1.0)).multiply(new THREE.Color().setRGB(1, RR(0.93, 1.05), RR(0.85, 1.0))));
    });
    leaf.customDepthMaterial = d; leaf.castShadow = true; trunk.castShadow = trunk.receiveShadow = true;
    leaf.frustumCulled = trunk.frustumCulled = false;
    parent.add(leaf, trunk); groups.push({ leaf, trunk, list, geo, m, d, tp, kind });
    if (tp && !PERF.treeLod) { const pre = new THREE.InstancedMesh(geo.leaf, tp[0], list.length); pre.instanceMatrix = leaf.instanceMatrix; pre.frustumCulled = false; pre.renderOrder = 2; leaf.renderOrder = 3; pre.userData.leaf = true; parent.add(pre); }
  });
  const lod = PERF.treeLod ? createTreeLod(groups, parent) : null;
  // g[k] - насколько выросла земля k (0..1)
  function grow(g) {
    for (const gr of groups) { let dirty = false;
      gr.list.forEach((t, i) => { if (t.pair[0] < 0) return; const k = Math.min(g[t.pair[0]], g[t.pair[1]]); if (k === t.k) return; t.k = k; const e2 = k >= 1 ? 1 : k <= 0 ? 0.0001 : Math.max(0.0001, 1 - Math.pow(1 - k, 3) + Math.sin(k * Math.PI) * 0.12); t.e2 = e2; m4.compose(t.p, t.q, _s.copy(t.sc).multiplyScalar(e2)); gr.leaf.setMatrixAt(i, m4); gr.trunk.setMatrixAt(i, m4); dirty = true; });
      if (dirty) { gr.leaf.instanceMatrix.needsUpdate = true; gr.trunk.instanceMatrix.needsUpdate = true; gr.dirty = true; staticDirty(); } }
  }
  // деревья у границы опускаются и поднимаются вместе с соседней землёй; lv[k] - насколько земля k вышла из воды
  function settle(lv) {
    for (const gr of groups) { let dirty = false;
      gr.list.forEach((t, i) => { if (t.inf < 0 || lv[t.inf] === t.lv) return; t.lv = lv[t.inf]; t.p.y = t.y0 - t.drop * (1 - t.lv); m4.compose(t.p, t.q, _s.copy(t.sc).multiplyScalar(t.e2)); gr.leaf.setMatrixAt(i, m4); gr.trunk.setMatrixAt(i, m4); dirty = true; });
      if (dirty) { gr.leaf.instanceMatrix.needsUpdate = true; gr.trunk.instanceMatrix.needsUpdate = true; gr.dirty = true; staticDirty(); } }
  }
  return { grow, settle, update: lod ? lod.update : () => {}, lod, get meshes() { return groups.flatMap((g) => [g.leaf, g.trunk]); } };   // meshes - неподвижное для карты теней (shadow-fit.js); update - выбор моделей (PERF.treeLod)
}

// ---------- оптимизация 27.11, шаг 3 (PERF.treeLod): дальние деревья проще ----------
// Лес острова был сеткой на весь остров: рисовались все деревья (и ещё не выросшие, сжатые в точку), где бы ни была камера.
// Теперь прежние сетки рисуются только в карту теней (слой 2: камера их не видит, а теневая камера видит все слои,
// main.js), и по ним же выросли ли деревья и где стоят (grow, settle - как было). В кадр каждое дерево идёт одной из двух
// моделей: полной вблизи и простой вдали (лиственные - 3 из 5 карточек листвы, крупнее в 1.3 раза; ёлки - каждая вторая
// лапа, шире поперёк; ствол без веток). Дальше порога LOD_D или там, где тилт-шифт размывает сильнее LOD_COC пикселей, - простая. Гистерезис: обратно
// к полной - только когда дерево заметно ближе порога (LOD_HYS) и размытие меньше LOD_COC_IN, иначе дерево на границе
// мигало бы. Деревья вне кадра (с запасом на крону) и ещё не выросшие в кадр не идут вовсе.
// Тень дерева - всегда от полной модели (прежняя сетка), поэтому смена модели тени не трогает.
const LOD_D = 34, LOD_HYS = 0.08, LOD_COC = 3.5, LOD_COC_IN = 2.5, LOD_KEEP = [0, 2, 4], LOD_GROW = 1.3;
// Лиственные: из каждых 5 карточек остаются LOD_KEEP, крупнее в LOD_GROW раз вокруг своей середины.
// Хвойные: каждая вторая лапа в ярусе (и все 4 карточки макушки), лапа шире поперёк в PINE_WIDEN раз, длина та же -
// силуэт ёлки (конус ярусами и острая макушка) остаётся, а не расплывается в шар
const PINE_WIDEN = 1.75;
function simpleCards(src, kind) {
  const P = src.attributes.position.array, N = src.attributes.normal.array, U = src.attributes.uv.array, C = src.attributes.color.array, n = P.length / 12;
  const p = [], nn = [], u = [], c = [], idx = [], pine = kind === 'pine';
  for (let q = 0; q < n; q++) {
    const tip = pine && q >= n - 4;
    if (pine ? !(tip || q % 2 === 0) : !LOD_KEEP.includes(q % 5)) continue;
    const k = p.length / 3, o0 = q * 12; let cx = 0, cy = 0, cz = 0; for (let v = 0; v < 4; v++) { cx += P[o0 + v * 3] / 4; cy += P[o0 + v * 3 + 1] / 4; cz += P[o0 + v * 3 + 2] / 4; }
    // вершины карточки: c - t - b, c + t - b, c + t + b, c - t + b (Cards.quad); t - поперёк лапы, b - вдоль
    const tx = (P[o0 + 3] - P[o0]) / 2, ty = (P[o0 + 4] - P[o0 + 1]) / 2, tz = (P[o0 + 5] - P[o0 + 2]) / 2, bx = (P[o0 + 9] - P[o0]) / 2, by = (P[o0 + 10] - P[o0 + 1]) / 2, bz = (P[o0 + 11] - P[o0 + 2]) / 2;
    const kt = tip ? 1 : pine ? PINE_WIDEN : LOD_GROW, kb = pine ? 1 : LOD_GROW, SG = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let v = 0; v < 4; v++) { const o = o0 + v * 3, a = SG[v][0] * kt, b = SG[v][1] * kb; p.push(cx + tx * a + bx * b, cy + ty * a + by * b, cz + tz * a + bz * b); nn.push(N[o], N[o + 1], N[o + 2]); c.push(C[o], C[o + 1], C[o + 2]); u.push(U[(q * 4 + v) * 2], U[(q * 4 + v) * 2 + 1]); }
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(idx); return g;
}
function simpleTrunk(src, kind) {   // ствол лиственного - первая трубка в merge (8 колец по 7 граней), ветки отбрасываем
  if (kind === 'pine' || src.index) return src;
  const g = src.clone(); g.setDrawRange(0, Math.min(src.attributes.position.count, 8 * 7 * 6)); return g;
}
function createTreeLod(groups, parent) {
  const fr = new THREE.Frustum(), pm = new THREE.Matrix4(), sp = new THREE.Sphere(), vc = new THREE.Vector3();
  for (const g of groups) {
    const N = g.list.length, lm = g.tp ? g.tp[1] : g.m;
    g.leaf.layers.set(2); g.trunk.layers.set(2);   // прежние сетки - только для теней
    const mk = (geo, mat, leaf) => { const im = new THREE.InstancedMesh(geo, mat, N); im.count = 0; im.frustumCulled = false; im.castShadow = false; im.receiveShadow = !leaf; if (leaf) { im.customDepthMaterial = g.d; im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3); } parent.add(im); return im; };
    g.near = [mk(g.geo.leaf, lm, true), mk(g.geo.trunk, matBark, false)];
    g.far = [mk(simpleCards(g.geo.leaf, g.kind), lm, true), mk(simpleTrunk(g.geo.trunk, g.kind), matBark, false)];
    if (g.tp) for (const set of [g.near, g.far]) { const pre = new THREE.InstancedMesh(set[0].geometry, g.tp[0], N); pre.instanceMatrix = set[0].instanceMatrix; pre.count = 0; pre.frustumCulled = false; pre.renderOrder = 2; set[0].renderOrder = 3; pre.userData.leaf = true; parent.add(pre); set.push(pre); }
    g.far1 = new Uint8Array(N); g.ln = new Int32Array(N); g.lf = new Int32Array(N); g.nn = -1; g.nf = -1; g.dirty = true;
  }
  const stats = { near: 0, far: 0, uploads: 0 };
  function fill(set, ids, n, g) {
    const [L, T, pre] = set, sm = g.leaf.instanceMatrix.array, sc = g.leaf.instanceColor.array, dm = L.instanceMatrix.array, dt = T.instanceMatrix.array, dc = L.instanceColor.array;
    for (let k = 0; k < n; k++) { const i = ids[k]; for (let j = 0; j < 16; j++) { dm[k * 16 + j] = dt[k * 16 + j] = sm[i * 16 + j]; } dc[k * 3] = sc[i * 3]; dc[k * 3 + 1] = sc[i * 3 + 1]; dc[k * 3 + 2] = sc[i * 3 + 2]; }
    L.count = T.count = n; if (pre) pre.count = n; L.instanceMatrix.needsUpdate = T.instanceMatrix.needsUpdate = L.instanceColor.needsUpdate = true; stats.uploads++;
  }
  function update(camera) {
    camera.updateMatrixWorld(); fr.setFromProjectionMatrix(pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const cp = camera.position, vi = camera.matrixWorldInverse, f = TILT.focus.value[0]; stats.near = stats.far = 0;
    for (const g of groups) {
      const ln = g.ln, lf = g.lf; let nn = 0, nf = 0, same = !g.dirty;
      for (let i = 0; i < g.list.length; i++) {
        const t = g.list[i]; if (t.e2 <= 0.002) continue;   // земля ещё не выросла - дерева нет
        const s = t.s * t.e2; sp.center.set(t.p.x, t.p.y + 1.1 * s, t.p.z); sp.radius = 1.3 * s + 0.4;
        if (!fr.intersectsSphere(sp)) continue;
        const d = sp.center.distanceTo(cp), vz = -vc.copy(sp.center).applyMatrix4(vi).z, gap = Math.max(0, vz - sp.radius - f, f - vz - sp.radius), coc = cocAt(f + gap, uvdOf(vc, sp.radius, camera.projectionMatrix));
        const far = g.far1[i] ? d > LOD_D * (1 - LOD_HYS) || coc > LOD_COC_IN : d > LOD_D * (1 + LOD_HYS) || coc > LOD_COC;
        g.far1[i] = far ? 1 : 0;
        if (far) { if (same && lf[nf] !== i) same = false; lf[nf++] = i; } else { if (same && ln[nn] !== i) same = false; ln[nn++] = i; }
      }
      if (same && nn === g.nn && nf === g.nf) { stats.near += nn; stats.far += nf; continue; }
      fill(g.near, ln, nn, g); fill(g.far, lf, nf, g); g.nn = nn; g.nf = nf; g.dirty = false; stats.near += nn; stats.far += nf;
    }
  }
  return { update, stats };
}

// ---------- трава и цветы ----------
// В1 теста руками 5: без цветов у лагерей бродяг и у палатки. START_FIRE - костерок стартового лагеря (econ.js START_CAMP)
export const CAMP_FLOWERS_OFF = true;
// В8 теста руками 5: трава и осока по берегу водопоя (createGrass)
export const POND_GRASS = true;
const START_FIRE = { x: 1.45, z: -9.1 };
// 27.11 perf2 (PERF.grassOp, компьютер): полная густота травы - до GRASS_D0 единиц от камеры (было 20), дальше реже, как и было.
// Вершин травы в кадре в 4-5 раз больше, чем её пикселей; в верхней части кадра на ступенях 12 и 15 пучки мелкие
const GRASS_D0 = 16;
// Оптимизация 27.11, шаг 2 (PERF.grassTiles): трава реже по расстоянию до камеры.
// Каждый пучок в участке получает номер-долю aRank (0..1, пучки участка и так лежат в случайном порядке). Доля травы,
// что рисуется на расстоянии d: k(d) = (D0/d)^2, не меньше KMIN, умноженная на долю подстройки качества (grassK).
// Пучок с aRank выше k плавно уходит (сжимается за полосу FADE), поэтому ни стыков между участками, ни мигания: доля
// меняется по каждому пучку непрерывно. Оставшиеся вдали пучки чуть шире и выше (1/sqrt(k) и 1/k^0.25, не больше 1.8),
// чтобы трава издали оставалась сплошной. Участок сам по себе рисует только первые n пучков, где n - доля в его
// ближайшей к камере точке: остальные всё равно невидимы, видеокарта их не считает.
const DENS = PERF.grassTiles, D0 = PERF.grassOp && !PHONE ? GRASS_D0 : 20, KMIN = 0.3, FADE = 0.06, BLUR_K = 0.5;   // BLUR_K - доля травы там, где тилт-шифт размывает сильно (от 2 до 6 пикселей и больше)
export const grassDens = { value: new THREE.Vector3(D0, KMIN, 1) };
const smoothJs = (x) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };
const densAt = (d) => Math.min(1, Math.max(KMIN, (D0 / Math.max(d, 0.001)) ** 2)) * grassDens.value.z;
const DENS_GLSL = DENS ? `
      { vec3 iw = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz; float dk = clamp(pow(uDens.x / max(distance(iw, cameraPosition), 0.001), 2.0), uDens.y, 1.0);
        vec4 vp = viewMatrix * vec4(iw, 1.0), cp = projectionMatrix * vp; float vz = -vp.z, coc = clamp((abs(vz - uTilt.x) - uTilt.y) / uTilt.z, 0.0, 1.0) * uTilt.w;
        coc *= mix(1.0, smoothstep(uTiltC.x, uTiltC.y, abs(cp.y / max(cp.w, 0.001)) * 0.5), uTiltC.z);
        float kk = dk * mix(1.0, ${BLUR_K.toFixed(2)}, smoothstep(2.0, 6.0, coc)) * uDens.z, f = clamp((kk + ${FADE.toFixed(3)} - aRank) / ${FADE.toFixed(3)}, 0.0, 1.0);
        transformed.xz *= min(inversesqrt(kk), 1.8) * f; transformed.y *= min(pow(kk, -0.25), 1.8) * f; }` : '';
export function createGrass(parent, lite, count = 0) {
  // пучок из пяти травинок, каждая сужается к кончику; нормали вверх, чтобы свет был как у земли.
  // Вершины общие у соседних треугольников травинки (индексы): 25 вершин на пучок вместо 45. Видеокарта считает
  // шейдер ветра и света на каждую вершину, а пучков в кадре десятки тысяч - так этой работы почти вдвое меньше.
  const p = [], n = [], c = [], idx = [];
  for (let b = 0; b < 5; b++) {
    const a = b * 1.256 + rnd(), dx = Math.cos(a), dz = Math.sin(a), ox = dx * RR(0, 0.35), oz = dz * RR(0, 0.35), w = 0.11, lean = RR(0.1, 0.45), hh = RR(0.7, 1.0);
    const px = -dz * w, pz = dx * w;
    const v = [[ox - px, 0, oz - pz, 0.42], [ox + px, 0, oz + pz, 0.42], [ox - px * 0.7 + dx * lean * 0.4, hh * 0.55, oz - pz * 0.7 + dz * lean * 0.4, 0.78], [ox + px * 0.7 + dx * lean * 0.4, hh * 0.55, oz + pz * 0.7 + dz * lean * 0.4, 0.78], [ox + dx * lean, hh, oz + dz * lean, 1.1]];
    for (let k = 0; k < 5; k++) { p.push(v[k][0], v[k][1], v[k][2]); n.push(0, 1, 0); c.push(v[k][3], v[k][3], v[k][3]); }
    for (const k of [0, 1, 2, 1, 3, 2, 2, 3, 4]) idx.push(b * 5 + k);
  }
  const geo = new THREE.BufferGeometry(); geo.setIndex(idx);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  // 27.11 perf2 (PERF.grassOp): простой пучок для мелкой и размытой травы - каждая травинка одним треугольником (корень и
  // кончик, без излома посередине): 5 треугольников и 15 вершин вместо 15 и 25. Корень шире в 1.25 раза - площадь травинки та же.
  // Замер: травинки вдали - треугольники в пиксель-два, видеокарта красит каждый как минимум квадратом 2x2 пикселя,
  // и вершин травы в кадре было больше, чем её пикселей (снимок перед правкой: 437 тыс. вершин на 172 тыс. пикселей)
  const geoLo = new THREE.BufferGeometry();
  { const lp = [], ln = [], lc = [], li = [];
    for (let b = 0; b < 5; b++) { const o = b * 15, cx = (p[o] + p[o + 3]) / 2, cz = (p[o + 2] + p[o + 5]) / 2;
      for (const [k, w] of [[0, 1.25], [1, 1.25], [4, 1]]) { const q = o + k * 3; lp.push(cx + (p[q] - cx) * w, p[q + 1], cz + (p[q + 2] - cz) * w); ln.push(0, 1, 0); lc.push(c[q], c[q + 1], c[q + 2]); }
      li.push(b * 3, b * 3 + 1, b * 3 + 2); }
    geoLo.setIndex(li); geoLo.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); geoLo.setAttribute('normal', new THREE.Float32BufferAttribute(ln, 3)); geoLo.setAttribute('color', new THREE.Float32BufferAttribute(lc, 3)); }

  // простой пучок участка: своя сетка пучка, а данные пучков (рост, просадка, доля) - те же буферы, что у полного
  const loGeo = (g) => { const lg = geoLo.clone(); for (const a of ['aReg', 'aSag', 'aRank']) if (g.attributes[a]) lg.setAttribute(a, g.attributes[a]); return lg; };
  // куда сажать: считаем на полностью поднятом острове, затем отмечаем, с какими землями трава вырастет
  const pts = [], want = count || (lite ? 10000 : 100000);
  withAll(() => { for (let tries = 0; tries < want * 6 && pts.length < want; tries++) {
    const x = RR(-23.5, 23.5), z = RR(-16.5, 16), h = height(x, z);   // раскладка 2: остров шире (было -21..21, -16.5..15)
    if (h < 0.3) continue;
    const s = surface(x, z, h, h > 0.85 ? slopeY(x, z) : 1);
    if (s.sand > 0.3 || s.dirt > 0.42 || s.rock > 0.35) continue;
    if (Math.hypot(x - LAY.pond.x, z - LAY.pond.z) < 1.05) continue;
    if (Math.hypot(x - CASTLE.x, z - CASTLE.z) < CASTLE.r) continue;   // внутри стен замка
    if (noise2(x * 1.9 + 3, z * 1.9) < 0.22) continue;
    pts.push({ x, z, h, dry: smooth(0.55, 0.8, noise2(x * 0.22 + 3, z * 0.22 + 17)), pair: landPair(x, z) });
  } });
  for (const t of pts) [t.inf, t.drop] = sagAt(t.x, t.z, t.pair[0], t.pair[1]);

  // Трава и на компьютере на простом рассеянном свете, как на телефоне (было: полный материал с бликами и отражением неба).
  // Травинок в кадре сотни тысяч и они лежат слоями, поэтому каждый пиксель травы считается по нескольку раз: замер на маке
  // (2026-11-25) - трава 29 мс из 77. Блики на траве при шероховатости 0.88 почти не видны; голубоватую подсветку от неба,
  // которой у простого материала нет, возвращает чуть больший синий в цвете (подобран по снимкам: средний цвет травы тот же).
  const mat = PHONE ? lit({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.88, envMapIntensity: 0.35 }) : new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  if (!PHONE) mat.color.setRGB(1.15, 1.13, 1.38);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = windU.uTime; sh.uniforms.uGrow = windU.uGrow; sh.uniforms.uLevel = windU.uLevel;
    if (DENS) { sh.uniforms.uDens = grassDens; sh.uniforms.uTilt = TILT.focus; sh.uniforms.uTiltC = TILT.cen; }
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uGrow[' + NREG + ']; uniform float uLevel[' + NREG + ']; attribute vec2 aReg; attribute vec2 aSag;' + (DENS ? ' uniform vec3 uDens; uniform vec4 uTilt; uniform vec3 uTiltC; attribute float aRank;' : ''))
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      float gr = 1.0; if (aReg.x > -0.5) gr = min(uGrow[int(aReg.x + 0.5)], uGrow[int(aReg.y + 0.5)]);
      transformed *= gr;${DENS_GLSL}
      if (aSag.x > -0.5) transformed.y -= aSag.y * (1.0 - uLevel[int(aSag.x + 0.5)]);
      vec2 ip = instanceMatrix[3].xz; float bend = position.y * position.y;
      float w = sin(uTime * 1.9 + ip.x * 0.9 + ip.y * 0.7) + sin(uTime * 3.1 + ip.x * 2.3 + ip.y * 1.7) * 0.45;
      transformed.x += w * 0.16 * bend; transformed.z += cos(uTime * 1.4 + ip.y * 1.1 + ip.x * 0.4) * 0.1 * bend;`);
  };
  // Трава разбита на участки 4x4 (было 8x8). Участок вне кадра не рисуется, а с высоты рисуется не каждый пучок:
  // так вблизи видеокарта тратится только на видимое, а издали разница незаметна. При 8x8 вблизи у костра участок,
  // задетый краем кадра, рисовался целиком, и в кадр шло вдвое больше пучков, чем видно.
  // Случайные повороты и цвета берём в прежнем порядке (по участкам 8x8): иначе сдвинулся бы общий ряд случайных чисел,
  // и вслед за травой поменялись бы лес и камни.
  // 27.11 perf2 (PERF.grassOp, только компьютер): тот же материал, но свет считается в вершинах (grassOpMat ниже).
  // Прежний материал остаётся (mat): ЗАМЕР в игре переключает на него без пересборки шейдеров (alt)
  const matOp = PERF.grassOp && !PHONE ? grassOpMat(mat) : null, mUse = matOp || mat;
  const CELL = 8, SUB = 4, cells = new Map();
  pts.forEach((t, i) => { const key = Math.floor(t.x / CELL) + ',' + Math.floor(t.z / CELL); if (!cells.has(key)) cells.set(key, []); cells.get(key).push(i); });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color();
  const gA = new THREE.Color(0x5c8f2e), gB = new THREE.Color(0x83ab3c), gDry = new THREE.Color(0xb1ac55), gDark = new THREE.Color(0x3f6a2a);
  const chunks = [], inst = new Array(pts.length);
  for (const list of cells.values()) list.forEach((pi) => {
    const t = pts[pi]; e.set(0, rnd() * 6.28, 0); q.setFromEuler(e);
    const s = RR(0.085, 0.13), sy = RR(0.08, 0.16) * (1 - t.dry * 0.25);
    const m = new THREE.Matrix4().compose(V(t.x, t.h - 0.01, t.z), q, V(s, sy, s));
    col.copy(gA).lerp(gB, rnd()).lerp(gDry, t.dry * RR(0.4, 0.9));
    const forest = Math.max(Math.exp(-((t.x - LAY.forestE.x) ** 2 + (t.z - LAY.forestE.z) ** 2) / 12), Math.exp(-((t.x - LAY.forestW.x) ** 2 + (t.z - LAY.forestW.z) ** 2) / 12));
    col.lerp(gDark, forest * 0.7); inst[pi] = { m, sy, col: col.clone() };
  });
  const subs = new Map();
  for (const list of cells.values()) for (const pi of list) { const key = Math.floor(pts[pi].x / SUB) + ',' + Math.floor(pts[pi].z / SUB); if (!subs.has(key)) subs.set(key, []); subs.get(key).push(pi); }
  for (const list of subs.values()) {
    const g = geo.clone(), rg = new Float32Array(list.length * 2); list.forEach((pi, n) => { rg[n * 2] = pts[pi].pair[0]; rg[n * 2 + 1] = pts[pi].pair[1]; });
    g.setAttribute('aReg', new THREE.InstancedBufferAttribute(rg, 2));
    const sg = new Float32Array(list.length * 2); g.setAttribute('aSag', new THREE.InstancedBufferAttribute(sg, 2));
    if (DENS) g.setAttribute('aRank', new THREE.InstancedBufferAttribute(Float32Array.from(list, (_, n) => (n + 0.5) / list.length), 1));
    const mesh = new THREE.InstancedMesh(g, mUse, list.length);
    if (matOp) mesh.renderOrder = GRASS_ORDER;   // 27.11 perf2: после построек, деревьев и людей, до земли (ground 1)
    const lo = matOp && DENS ? loGeo(g) : null;   // 27.11 perf2: простой пучок с теми же данными пучков (update выбирает)
    list.forEach((pi, n) => {
      const t = pts[pi], it = inst[pi];
      mesh.setMatrixAt(n, it.m); sg[n * 2] = t.inf; sg[n * 2 + 1] = t.drop / it.sy; // просадка в мерках самой травинки
      mesh.setColorAt(n, it.col);
    });
    mesh.receiveShadow = true; mesh.computeBoundingSphere(); mesh.boundingSphere.radius += 0.6;
    const regs = new Set(); let base = false; list.forEach((pi) => { const pr = pts[pi].pair; if (pr[0] < 0) base = true; else { regs.add(pr[0]); regs.add(pr[1]); } });
    parent.add(mesh); chunks.push({ mesh, full: list.length, base, regs: [...regs], pis: list, geoHi: g, geoLo: lo, lo: false });
  }
  const setLod = (k) => { for (const c of chunks) c.mesh.count = Math.max(1, Math.ceil(c.full * k)); };

  // цветы: маленькие головки на стебельках, растут пятнами
  const fgeo = merge([new THREE.OctahedronGeometry(0.045, 0).translate(0, 0.2, 0), new THREE.CylinderGeometry(0.006, 0.006, 0.2, 3).translate(0, 0.1, 0)]);
  const fcol = new Float32Array(fgeo.attributes.position.count * 3); for (let i = 0; i < fcol.length / 3; i++) { const k = fgeo.attributes.position.getY(i) > 0.15 ? 1 : 0.25; fcol[i * 3] = fcol[i * 3 + 1] = fcol[i * 3 + 2] = k; }
  fgeo.setAttribute('color', new THREE.BufferAttribute(fcol, 3));
  const fl = pts.filter((t) => noise2(t.x * 0.9 + 31, t.z * 0.9 + 4) > 0.66).filter(() => rnd() < 0.22).slice(0, lite ? 400 : 3400);
  { const fr = new Float32Array(fl.length * 2); fl.forEach((t, i) => { fr[i * 2] = t.pair[0]; fr[i * 2 + 1] = t.pair[1]; }); fgeo.setAttribute('aReg', new THREE.InstancedBufferAttribute(fr, 2)); }
  const fsag = new Float32Array(fl.length * 2); fgeo.setAttribute('aSag', new THREE.InstancedBufferAttribute(fsag, 2));
  const fmat = lit({ vertexColors: true, roughness: 0.7 });
  fmat.onBeforeCompile = (sh) => { sh.uniforms.uGrow = windU.uGrow; sh.uniforms.uLevel = windU.uLevel; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uGrow[' + NREG + ']; uniform float uLevel[' + NREG + ']; attribute vec2 aReg; attribute vec2 aSag;').replace('#include <begin_vertex>', '#include <begin_vertex>\n      if (aReg.x > -0.5) transformed *= min(uGrow[int(aReg.x + 0.5)], uGrow[int(aReg.y + 0.5)]);\n      if (aSag.x > -0.5) transformed.y -= aSag.y * (1.0 - uLevel[int(aSag.x + 0.5)]);'); };
  const fmesh = new THREE.InstancedMesh(fgeo, fmat, fl.length);
  const hues = [0xffffff, 0xf7d94c, 0xf2a7c8, 0xb69cf0, 0xff6b5a, 0xffffff];
  // Тест руками 5, В1: цветы-головки у костра бродяг читались грибами. Вокруг лагерей бродяг, стартового костерка у палатки
  // и самой палатки цветов нет: цветок сжимается в точку (случайные числа те же - лес и камни не сдвигаются).
  // CAMP_FLOWERS_OFF = false - как было
  const off = CAMP_FLOWERS_OFF ? [...LAY.camps.map((c) => ({ x: c.x, z: c.z, r: 2.0 })), { x: START_FIRE.x, z: START_FIRE.z, r: 2.4 }, { x: LAY.tent.x, z: LAY.tent.z, r: 1.6 }] : [];
  fl.forEach((t, i) => { const s = RR(0.7, 1.3), sy = s * RR(0.8, 1.5); fsag[i * 2] = t.inf; fsag[i * 2 + 1] = t.drop / sy; e.set(RR(-0.2, 0.2), rnd() * 6, RR(-0.2, 0.2)); q.setFromEuler(e); m4.compose(V(t.x, t.h, t.z), q, V(s, sy, s)); if (off.some((o) => Math.hypot(t.x - o.x, t.z - o.z) < o.r)) { m4.scale(V(0, 0, 0)); t.flGone = true; } fmesh.setMatrixAt(i, m4); fmesh.setColorAt(i, col.set(hues[(noise2(t.x * 0.4, t.z * 0.4 + 50) * hues.length) | 0] || 0xffffff)); });
  fmesh.receiveShadow = true; fmesh.frustumCulled = false;
  // PERF.grassTiles: цветы - плитками 8x8 ед. со своей сферой (отсечение по кадру и по ещё не поднятым землям),
  // а не одной сеткой на весь остров. Матрицы и цвета те же (посчитаны выше в прежнем порядке случайных чисел)
  const ftiles = [];
  if (DENS) {
    const byKey = new Map(); fl.forEach((t, i) => { const key = Math.floor(t.x / 8) + ',' + Math.floor(t.z / 8); if (!byKey.has(key)) byKey.set(key, []); byKey.get(key).push(i); });
    for (const idx of byKey.values()) {
      const g = new THREE.BufferGeometry(); g.setIndex(fgeo.index); for (const a of ['position', 'normal', 'color']) if (fgeo.attributes[a]) g.setAttribute(a, fgeo.attributes[a]);
      const rr = new Float32Array(idx.length * 2), ss = new Float32Array(idx.length * 2), fr = fgeo.attributes.aReg.array;
      idx.forEach((i, n) => { rr[n * 2] = fr[i * 2]; rr[n * 2 + 1] = fr[i * 2 + 1]; ss[n * 2] = fsag[i * 2]; ss[n * 2 + 1] = fsag[i * 2 + 1]; });
      g.setAttribute('aReg', new THREE.InstancedBufferAttribute(rr, 2)); g.setAttribute('aSag', new THREE.InstancedBufferAttribute(ss, 2));
      const tm = new THREE.InstancedMesh(g, fmat, idx.length), regs = new Set(); let base = false;
      idx.forEach((i, n) => { fmesh.getMatrixAt(i, m4); tm.setMatrixAt(n, m4); fmesh.getColorAt(i, col); tm.setColorAt(n, col); fl[i].ft = [tm, n]; const pr = fl[i].pair; if (pr[0] < 0) base = true; else { regs.add(pr[0]); regs.add(pr[1]); } });
      tm.receiveShadow = true; tm.computeBoundingSphere(); tm.boundingSphere.radius += 0.4; parent.add(tm); ftiles.push({ mesh: tm, base, regs: [...regs] });
    }
  } else parent.add(fmesh);
  // Тест руками 5, В8: берег водопоя был голым - вокруг озерца утоптанная земля (terrain.js surface: camp), трава туда не садилась.
  // Теперь по берегу плотная полоса травы и у самой воды осока (те же пучки, выше, тоньше и темнее) - тот же шейдер и материал,
  // отдельная сетка-участок (подстройка качества setLod и рост с землёй как у остальной травы). В воду (грязь пруда до 1.2) и на
  // тропинки не залезает. Свои случайные числа: лес и камни не сдвигаются. Пучков: 2600 + 200 осоки (LITE: 300 + 40).
  // POND_GRASS = false - как было
  if (POND_GRASS) {
    const keep = [...LAY.camps.map((c) => ({ x: c.x, z: c.z, r: 1.3 })), ...LAY.lairs.map((l) => ({ x: l.x, z: l.z, r: 1.2 }))];   // лагерь и логово у водопоя - без травы
    const pr = mulberry32(4242), PR = (a, b) => a + (b - a) * pr(), P0 = LAY.pond, nG = lite ? 300 : 2600, nS = lite ? 40 : 200, ring = [];
    withAll(() => { for (let k = 0; k < (nG + nS) * 6 && ring.length < nG + nS; k++) {
      const sedge = ring.length >= nG, a = pr() * 6.283, rr = sedge ? PR(1.22, 1.45) : PR(1.3, 3.0) * (0.92 + 0.16 * pr());
      const x = P0.x + Math.cos(a) * rr * (sedge ? 1 : 1.2), z = P0.z + Math.sin(a) * rr, h = height(x, z);
      if (h < 0.3 || pathDist(x, z) < (sedge ? 0.2 : 0.34) || keep.some((o) => Math.hypot(x - o.x, z - o.z) < o.r)) continue;
      ring.push({ x, z, h, dry: 0.1, pair: landPair(x, z), sedge });
    } });
    for (const t of ring) [t.inf, t.drop] = sagAt(t.x, t.z, t.pair[0], t.pair[1]);
    if (ring.length) {
      const base = pts.length; for (const t of ring) pts.push(t);
      const n = ring.length, g = geo.clone(), rg = new Float32Array(n * 2), sg = new Float32Array(n * 2);
      g.setAttribute('aReg', new THREE.InstancedBufferAttribute(rg, 2)); g.setAttribute('aSag', new THREE.InstancedBufferAttribute(sg, 2));
      if (DENS) g.setAttribute('aRank', new THREE.InstancedBufferAttribute(Float32Array.from(ring, (_, i) => (i * 0.6180339887) % 1), 1));   // берег пруда: доли вперемешку (осока в конце списка), число пучков не урезаем
      const mesh = new THREE.InstancedMesh(g, mUse, n), sedgeA = new THREE.Color(0x5d7a33), sedgeB = new THREE.Color(0x7d8f45);
      ring.forEach((t, i) => {
        e.set(t.sedge ? PR(-0.12, 0.12) : 0, pr() * 6.28, t.sedge ? PR(-0.12, 0.12) : 0); q.setFromEuler(e);
        const s = t.sedge ? PR(0.05, 0.075) : PR(0.085, 0.13), sy = t.sedge ? PR(0.28, 0.42) : PR(0.09, 0.16);
        m4.compose(V(t.x, t.h - 0.01, t.z), q, V(s, sy, s)); mesh.setMatrixAt(i, m4);
        mesh.setColorAt(i, t.sedge ? col.copy(sedgeA).lerp(sedgeB, pr()) : col.copy(gA).lerp(gB, pr()).lerp(gDry, 0.1 * pr()));
        rg[i * 2] = t.pair[0]; rg[i * 2 + 1] = t.pair[1]; sg[i * 2] = t.inf; sg[i * 2 + 1] = t.drop / sy;
      });
      mesh.receiveShadow = true; mesh.computeBoundingSphere(); mesh.boundingSphere.radius += 0.6; if (matOp) mesh.renderOrder = GRASS_ORDER;   // 27.11 perf2
      const regs = new Set(); let bs = false; ring.forEach((t) => { if (t.pair[0] < 0) bs = true; else { regs.add(t.pair[0]); regs.add(t.pair[1]); } });
      parent.add(mesh); chunks.push({ mesh, full: n, base: bs, regs: [...regs], pis: ring.map((_, i) => base + i), mixed: true, geoHi: g, geoLo: matOp && DENS ? loGeo(g) : null, lo: false });
    }
  }
  // участок травы, все земли которого ещё под водой, не рисуем: иначе видеокарта обрабатывает тысячи травинок нулевого размера
  const show = () => { for (const c of chunks) c.mesh.visible = c.base || c.regs.some((r) => windU.uGrow.value[r] > 0.001); for (const c of ftiles) c.mesh.visible = c.base || c.regs.some((r) => windU.uGrow.value[r] > 0.001); };
  show();
  // Трава под постройками (проверка 26.11: при стройке сруба торчала сквозь пол). Пучок (и цветок), чей корень под площадкой постройки,
  // сжимается в точку в своей матрице - один раз, когда постройку заложили. Шейдер и число пучков в кадре те же (setLod,
  // подстройка качества deskq.js не задеты), цены кадру нет. clearUnder(obj) берёт площадки из сеток obj: каждая сетка,
  // что опускается к земле ниже 0.25 (стены, пол, поле, мельница; крыша и стропила - нет), даёт прямоугольник в плане,
  // повёрнутый как obj. Скрытая постройка (поле дола до подъёма земли) тоже считается: смотрим только видимость внутри obj.
  const _b = new THREE.Box3(), _p = new THREE.Vector3(), _w = new THREE.Vector3();
  function clearUnder(obj, pad = 0.03) {
    obj.updateWorldMatrix(true, true);
    const e = obj.matrixWorld.elements, yaw = Math.atan2(-e[2], e[0]), cu = Math.cos(yaw), su = Math.sin(yaw), y0 = _w.setFromMatrixPosition(obj.matrixWorld).y;
    const rects = [];
    const walk = (o) => {
      if (o !== obj && !o.visible) return;
      if (o.isMesh && !o.isInstancedMesh && o.geometry && o.geometry.attributes.position) {
        const g = o.geometry; if (!g.boundingBox) g.computeBoundingBox(); _b.copy(g.boundingBox);
        let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9, ylo = 1e9;
        for (let i = 0; i < 8; i++) {
          _p.set(i & 1 ? _b.max.x : _b.min.x, i & 2 ? _b.max.y : _b.min.y, i & 4 ? _b.max.z : _b.min.z).applyMatrix4(o.matrixWorld);
          const u = _p.x * cu - _p.z * su, v = _p.x * su + _p.z * cu; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); ylo = Math.min(ylo, _p.y);
        }
        if (ylo < y0 + 0.25) rects.push([u0 - pad, u1 + pad, v0 - pad, v1 + pad]);
      }
      for (const c of o.children) walk(c);
    };
    walk(obj);
    if (!rects.length) return 0;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;   // рамка в мире - отбросить участки травы далеко от постройки
    for (const [a, b, c, d] of rects) for (const [u, v] of [[a, c], [a, d], [b, c], [b, d]]) { const x = u * cu + v * su, z = -u * su + v * cu; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    let n = 0;
    for (const c of chunks) {
      let dirty = false;
      c.pis.forEach((pi, k) => {
        const t = pts[pi]; if (t.x < x0 || t.x > x1 || t.z < z0 || t.z > z1 || t.gone) return;
        const u = t.x * cu - t.z * su, v = t.x * su + t.z * cu;
        for (const r of rects) if (u > r[0] && u < r[1] && v > r[2] && v < r[3]) { c.mesh.getMatrixAt(k, m4); m4.scale(_p.set(0, 0, 0)); c.mesh.setMatrixAt(k, m4); t.gone = true; dirty = true; n++; break; }
      });
      if (dirty) c.mesh.instanceMatrix.needsUpdate = true;
    }
    let fd = false;   // цветы - те же точки травы, своя сетка
    fl.forEach((t, k) => {
      if (t.x < x0 || t.x > x1 || t.z < z0 || t.z > z1 || t.flGone) return;
      const u = t.x * cu - t.z * su, v = t.x * su + t.z * cu;
      for (const r of rects) if (u > r[0] && u < r[1] && v > r[2] && v < r[3]) { fmesh.getMatrixAt(k, m4); m4.scale(_p.set(0, 0, 0)); fmesh.setMatrixAt(k, m4); if (t.ft) { t.ft[0].setMatrixAt(t.ft[1], m4); t.ft[0].instanceMatrix.needsUpdate = true; } t.flGone = true; fd = true; break; }
    });
    if (fd) fmesh.instanceMatrix.needsUpdate = true;
    return n;
  }
  // PERF.grassTiles: каждый кадр - сколько пучков рисовать в каждом участке (по ближайшей к камере точке участка).
  // gk - доля подстройки качества (main.js grassK). Число меняется ступенями в 3% участка, чтобы не трогать его каждый кадр
  const _c = new THREE.Vector3();
  // Размытие тилт-шифта: в участке берём наименьшее (ближайшую к фокусу глубину), чтобы не урезать видимое
  // 27.11 perf2 (PERF.grassOp): участок рисуется простым пучком (geoLo), если пучок в ближайшей точке участка ниже LO_PX
  // пикселей (излом травинки не виден) или участок размыт тилт-шифтом сильнее LO_COC пикселей. Обратно - с запасом 15-20%,
  // чтобы участок на границе не переключался туда-сюда. hPx - высота кадра в пикселях (main.js H)
  const LO_PX = 7, LO_COC = 2.5, TUFT_H = 0.12;
  function update(camera, gk = 1, hPx = 0) {
    grassDens.value.z = gk; camera.updateMatrixWorld(); const cam = camera.position, vi = camera.matrixWorldInverse, pk = hPx * 0.5 * camera.projectionMatrix.elements[5];
    for (const c of chunks) {
      if (!c.mesh.visible) continue;
      const bs = c.mesh.boundingSphere; _c.copy(bs.center).applyMatrix4(c.mesh.matrixWorld); const d = Math.max(0, _c.distanceTo(cam) - bs.radius);
      const zc = -_c.applyMatrix4(vi).z, f = TILT.focus.value[0], gap = Math.max(0, zc - bs.radius - f, f - zc - bs.radius), coc = cocAt(f + gap, uvdOf(_c, bs.radius, camera.projectionMatrix));
      if (c.geoLo && pk > 0 && !(alt && alt.on)) { const px = TUFT_H * pk / Math.max(d, 0.1), lo = c.lo ? px < LO_PX * 1.15 || coc > LO_COC * 0.8 : px < LO_PX || coc > LO_COC; if (lo !== c.lo) { c.lo = lo; c.mesh.geometry = lo ? c.geoLo : c.geoHi; } }
      if (c.mixed) { c.mesh.count = c.full; continue; }
      const bk = coc <= 2 ? 1 : coc >= 6 ? BLUR_K : 1 - (1 - BLUR_K) * smoothJs((coc - 2) / 4);
      const want = Math.min(c.full, Math.ceil(c.full * Math.min(1, densAt(d) * bk + FADE)));
      if (want === c.full ? c.mesh.count !== c.full : Math.abs(want - c.mesh.count) > c.full * 0.03 || want > c.mesh.count) c.mesh.count = Math.max(1, want);
    }
  }
  // 27.11 perf2: прежний материал травы - для строки ЗАМЕРа "с травой-старой" (main.js). Скрытая сетка с ним собирается вместе
  // с остальными шейдерами на загрузке (post.precompileAsync делает скрытое видимым), поэтому переключение не пересобирает шейдеры.
  // useAlt(true) - все участки травы на прежнем материале и в прежнем порядке, useAlt(false) - обратно
  let alt = null;
  if (matOp && chunks.length) {
    const warm = new THREE.InstancedMesh(chunks[0].mesh.geometry, mat, 1); warm.setColorAt(0, col.set(0xffffff)); warm.receiveShadow = true; warm.visible = false; warm.frustumCulled = false; parent.add(warm);   // цвет пучка и тень - как у участков: тот же шейдер
    alt = { label: 'с травой-старой (прежний материал)', on: false, use(on) { alt.on = on; for (const c of chunks) { c.mesh.material = on ? mat : matOp; c.mesh.renderOrder = on ? 0 : GRASS_ORDER; if (on && c.lo) { c.lo = false; c.mesh.geometry = c.geoHi; } } } };
  }
  return { count: pts.length, setLod, update, chunks: chunks.length, show, clearUnder, alt };
}
// ---------- 27.11 perf2 (PERF.grassOp): трава со светом в вершинах ----------
// Замер на маке: кадр упирается в закраску пикселей, без травы кадр быстрее на 7-12 мс. Материал травы и раньше был сплошным
// (без прозрачности, смешивания и среза по альфе), дорог был сам пиксель: прежний материал в каждом пикселе травы считал
// небо (полусфера), отражение неба (выборка из карты окружения), солнце с мягкой тенью (5 выборок из карты теней) и все огни
// сцены (костёр, окна, свечения - 4 и больше, по каждому расстояние и угол). У травинок нормаль у всех одна - вверх (у
// обратной стороны - вниз), поэтому свет на пучке меняется только от места: его можно посчитать в 25 вершинах пучка и
// протянуть по травинке. Пиксель травы теперь - цвет вершин, умноженный на свет, и туман.
// Вид тот же: та же формула света (Ламберт), те же цвета, ветер и рост с землёй; обратная сторона травинки, как и раньше,
// темнее (свет для нормали вниз - второй набор). Тень солнца - те же 5 выборок карты, но в вершинах: на краю тени травинка
// темнеет от корня к кончику плавно, а не по пикселям; вблизи (зум 12) это мягче, но тень читается так же (снимки до/после).
// Трава рисуется после построек, деревьев и людей: закрытое ими отбрасывается по глубине до закраски. Земля (renderOrder 1)
// по-прежнему после травы. GRASS_ORDER - между ними
const GRASS_ORDER = 0.5;
const GRASS_VS_PARS = `
#include <lights_pars_begin>
#ifdef GRASS_ENV_LOD
  uniform float envMapIntensity; uniform mat3 envMapRotation; uniform samplerCube envMap;
#endif
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  uniform sampler2DShadow directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
  // как getShadow (PCF, 5 выборок по диску Фогеля), но в вершине: поворот диска - от места пучка, а не от пикселя.
  // Точки диска посчитаны заранее (r = sqrt((k + 0.5) / 5), угол k * 2.39996), поворот - одна пара sin/cos на вершину
  const vec2 GV0 = vec2( 0.316228, 0.0 ), GV1 = vec2( -0.403874, 0.369981 ), GV2 = vec2( 0.061819, -0.704399 ), GV3 = vec2( 0.509056, 0.663974 ), GV4 = vec2( -0.934181, -0.165244 );
  float grassShadow( sampler2DShadow sm, vec2 size, float inten, float bias, float radius, vec4 sc, vec2 cs ) {
    sc.xyz /= sc.w;
    #ifdef USE_REVERSED_DEPTH_BUFFER
      sc.z -= bias;
    #else
      sc.z += bias;
    #endif
    if ( !( sc.x >= 0.0 && sc.x <= 1.0 && sc.y >= 0.0 && sc.y <= 1.0 && sc.z <= 1.0 ) ) return 1.0;
    vec2 rr = radius / size; mat2 rot = mat2( cs.x, cs.y, - cs.y, cs.x );
    float s = texture( sm, vec3( sc.xy + rot * GV0 * rr, sc.z ) ) + texture( sm, vec3( sc.xy + rot * GV1 * rr, sc.z ) ) + texture( sm, vec3( sc.xy + rot * GV2 * rr, sc.z ) )
      + texture( sm, vec3( sc.xy + rot * GV3 * rr, sc.z ) ) + texture( sm, vec3( sc.xy + rot * GV4 * rr, sc.z ) );
    return mix( 1.0, s * 0.2, inten );
  }
#endif
varying vec3 vGrassU; varying vec3 vGrassD;`;
const GRASS_VS_MAIN = `
  { // 27.11 perf2: свет травы в вершине (как lights_fragment_begin + lights_lambert для нормали вверх и вниз)
    vec3 gP = mvPosition.xyz, nU = normalize( transformedNormal );
    vec3 iU = getAmbientLightIrradiance( ambientLightColor ), iD = iU, dU = vec3( 0.0 ), dD = vec3( 0.0 );
    #if defined( USE_LIGHT_PROBES )
      iU += getLightProbeIrradiance( lightProbe, nU ); iD += getLightProbeIrradiance( lightProbe, - nU );
    #endif
    #if ( NUM_HEMI_LIGHTS > 0 )
      for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) { iU += getHemisphereLightIrradiance( hemisphereLights[ i ], nU ); iD += getHemisphereLightIrradiance( hemisphereLights[ i ], - nU ); }
    #endif
    #ifdef GRASS_ENV_LOD
      { vec3 wn = transformNormalByInverseViewMatrix( nU, viewMatrix );
        iU += PI * textureLod( envMap, envMapRotation * wn, GRASS_ENV_LOD ).rgb * envMapIntensity;
        iD += PI * textureLod( envMap, envMapRotation * - wn, GRASS_ENV_LOD ).rgb * envMapIntensity; }
    #endif
    IncidentLight gL; float gPhi = fract( sin( dot( instanceMatrix[ 3 ].xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) * PI2; vec2 gCS = vec2( cos( gPhi ), sin( gPhi ) );
    #if ( NUM_DIR_LIGHTS > 0 )
      #pragma unroll_loop_start
      for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
        getDirectionalLightInfo( directionalLights[ i ], gL );
        #if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
          if ( receiveShadow ) gL.color *= grassShadow( directionalShadowMap[ i ], directionalLightShadows[ i ].shadowMapSize, directionalLightShadows[ i ].shadowIntensity, directionalLightShadows[ i ].shadowBias, directionalLightShadows[ i ].shadowRadius, vDirectionalShadowCoord[ i ], gCS );
        #endif
        dU += saturate( dot( nU, gL.direction ) ) * gL.color; dD += saturate( - dot( nU, gL.direction ) ) * gL.color;
      }
      #pragma unroll_loop_end
    #endif
    #if ( NUM_POINT_LIGHTS > 0 )
      // огонь выключен (окна днём, свечения) или вершина дальше его радиуса - свет от него ровно 0, пропускаем (весь пучок разом)
      for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) { vec3 lv = pointLights[ i ].position - gP; float cd = pointLights[ i ].distance;
        if ( pointLights[ i ].color == vec3( 0.0 ) || ( cd > 0.0 && dot( lv, lv ) >= cd * cd ) ) continue;
        getPointLightInfo( pointLights[ i ], gP, gL ); dU += saturate( dot( nU, gL.direction ) ) * gL.color; dD += saturate( - dot( nU, gL.direction ) ) * gL.color; }
    #endif
    #if ( NUM_SPOT_LIGHTS > 0 )
      for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) { getSpotLightInfo( spotLights[ i ], gP, gL ); dU += saturate( dot( nU, gL.direction ) ) * gL.color; dD += saturate( - dot( nU, gL.direction ) ) * gL.color; }
    #endif
    // цвет пучка (вершины и пучка) - сразу сюда: пикселю не нужен отдельный vColor
    vec3 gC = vec3( 1.0 );
    #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
      gC = vColor.rgb;
    #endif
    vGrassU = ( iU + dU ) * RECIPROCAL_PI * gC; vGrassD = ( iD + dD ) * RECIPROCAL_PI * gC;
  }`;
const GRASS_FS_MAIN = `
varying vec3 vGrassU; varying vec3 vGrassD;
void main() {
  vec4 diffuseColor = vec4( diffuse, opacity );
  vec3 outgoingLight = diffuseColor.rgb * ( gl_FrontFacing ? vGrassU : vGrassD ) + emissive;   // цвет вершин уже в vGrassU/D
  #include <opaque_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
  #include <premultiplied_alpha_fragment>
  #include <dithering_fragment>
}`;
function grassOpMat(base) {
  const m = base.clone(), ob = base.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    ob(sh, r);   // ветер, рост с землёй, просадка, плотность по расстоянию - как у прежнего материала
    const vs = sh.vertexShader, fs = sh.fragmentShader;
    if (!vs.includes('#include <shadowmap_pars_vertex>') || !vs.includes('#include <fog_vertex>') || fs.indexOf('void main() {') < 0) return;   // другая версия библиотеки - прежний шейдер
    // отражение неба: у вершинного шейдера библиотеки нет пометок о карте окружения (ENVMAP_TYPE_PMREM, ENVMAP_MAX_LOD - только
    // у пиксельного), ставим свою: число уровней карты входит в ключ сборки шейдера, смена дня и ночи его не меняет
    const env = sh.envMap && sh.envMapPMREM ? '#define GRASS_ENV_LOD ' + sh.envMapMaxLod + '.0\n' : '';
    sh.vertexShader = env + vs.replace('#include <shadowmap_pars_vertex>', '#include <shadowmap_pars_vertex>' + GRASS_VS_PARS).replace('#include <fog_vertex>', '#include <fog_vertex>' + GRASS_VS_MAIN);
    sh.fragmentShader = fs.slice(0, fs.indexOf('void main() {')) + GRASS_FS_MAIN;
  };
  m.customProgramCacheKey = () => 'grass-op-27.11';
  return m;
}
