// Скалы и камни: шар с мелкой сеткой, смятый шумом. Цвет по вершинам: трещины темнее, сверху мох.
import { lit } from './quality.js';
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { height, surface, slopeY, noise2, withAll, landPair, sagAt } from './terrain.js';
import { MOUNT_DX, MOUNT_DZ, LAY } from './layout.js';
import { fbm3, noise3, mulberry32, V } from './util.js';
import { PERF, staticDirty } from './perf.js';
const SMALL_STONE = 0.2;   // оптимизация 27.11: камень мельче - без тени (PERF.shadowSmall)

const rnd = mulberry32(404);
const RR = (a, b) => a + (b - a) * rnd();
export const matRock = lit({ vertexColors: true, roughness: 0.93, envMapIntensity: 0.3 });

export function rockGeo(seed, detail = 10, { squash = 0.8, rough = 0.34, moss = 0.6, tone = 0x6c675f } = {}) {
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-4);
  const p = g.attributes.position, disp = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const big = fbm3(x * 1.3 + seed, y * 1.3 + seed * 0.7, z * 1.3 - seed) - 0.5;
    const ridge = 1 - Math.abs(noise3(x * 3.1 + seed, y * 3.1, z * 3.1 + seed) * 2 - 1);
    const fine = noise3(x * 9 + seed, y * 9, z * 9) - 0.5;
    let d = 1 + big * rough * 2.2 + (ridge - 0.5) * rough * 0.45 + fine * 0.05 + Math.sin(y * 11 + big * 6) * 0.018;
    disp[i] = d;
    let ny = y * d * squash; if (ny < -0.3) ny = -0.3 + (ny + 0.3) * 0.15;
    p.setXYZ(i, x * d, ny, z * d);
  }
  g.computeVertexNormals();
  const n = g.attributes.normal, col = new Float32Array(p.count * 3), c = new THREE.Color(), base = new THREE.Color(tone), dark = new THREE.Color(0x4c4843), warm = new THREE.Color(0x8a806e), mossC = new THREE.Color(0x58742f);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    c.copy(base).lerp(warm, noise3(x * 2 + seed, y * 2, z * 2)).lerp(dark, THREE.MathUtils.clamp((1.02 - disp[i]) * 2.6, 0, 0.85));
    c.multiplyScalar(0.72 + 0.28 * THREE.MathUtils.clamp(y + 0.6, 0, 1));
    const m = THREE.MathUtils.smoothstep(n.getY(i), 0.62, 0.9) * THREE.MathUtils.smoothstep(noise3(x * 2.4 + 9, y * 2.4, z * 2.4 + seed), 0.38, 0.62) * moss;
    c.lerp(mossC, m);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
export function rockMesh(seed, detail, opts) { const m = new THREE.Mesh(rockGeo(seed, detail, opts), matRock); m.castShadow = m.receiveShadow = true; return m; }

// гора с пещерой: несколько больших скал на холме, вход - тёмный провал
export function createMountain(parent) {
  const g = new THREE.Group(); parent.add(g);
  const OX = MOUNT_DX, OZ = MOUNT_DZ; // гора целиком переезжает вместе с раскладкой острова
  const base = height(OX, -3.3 + OZ) - 0.15;
  const put = (seed, x, y, z, sx, sy, sz, ry, det = 14, root = true) => {
    const m = rockMesh(seed, det, { rough: 0.36, moss: 0.75 }); m.position.set(x + OX, base + y, z + OZ); m.scale.set(sx, sy, sz); m.rotation.y = ry; g.add(m);
    // Валун врастает в землю. Его самое широкое место опускается до нижней точки склона под ним, а макушка остаётся на прежней высоте.
    // Иначе сзади, где берег уходит к воде, глыбы нависают над землёй шляпкой гриба.
    if (root) { const top = base + y + sy * 0.8, rad = Math.max(sx, sz) * 0.95; let lo = height(x + OX, z + OZ);
      for (let k = 0; k < 12; k++) { const a = k / 12 * 6.283; lo = Math.min(lo, height(x + OX + Math.cos(a) * rad, z + OZ + Math.sin(a) * rad)); }
      lo = Math.max(lo, -0.6) - 0.08; if (lo < m.position.y) { m.position.y = lo; m.scale.y = (top - lo) / 0.8; } }
    return m; };
  put(1, 0.1, 1.0, -4.9, 2.5, 2.9, 1.9, 0.4, 18);
  put(2, -1.8, 0.6, -4.8, 1.6, 1.9, 1.35, 1.9);
  put(3, 1.85, 0.7, -4.9, 1.6, 2.1, 1.4, 4.1);
  put(4, 0.3, 3.0, -5.3, 1.4, 1.4, 1.2, 2.6, 14, false);
  put(5, -0.7, 0.9, -6.7, 2.3, 2.4, 1.8, 5.2);
  put(6, 3.1, 0.2, -5.9, 1.0, 1.0, 0.9, 0.8, 10);
  put(7, -3.2, 0.2, -6.1, 1.1, 1.2, 1.0, 3.3, 10);
  put(11, 1.6, 0.6, -7.2, 1.5, 1.6, 1.3, 2.0, 12);
  // вход: тёмная полость и каменная арка над ней
  const hole = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: 0x070504 }));
  hole.position.set(OX, base + 0.55, -3.42 + OZ); hole.scale.set(0.66, 0.84, 0.5); g.add(hole);
  put(8, -0.78, 0.35, -3.25, 0.36, 1.0, 0.38, 0.3, 8); put(9, 0.8, 0.35, -3.28, 0.38, 1.02, 0.4, 2.2, 8); put(10, 0.0, 1.22, -3.4, 0.98, 0.38, 0.46, 1.1, 8, false); // притолока лежит на столбах, а не висит над входом
  const glow = new THREE.PointLight(0xff7a2e, 0, 5, 2); glow.position.set(OX, base + 0.5, -3.1 + OZ); g.add(glow);
  return { group: g, glow, obstacles: [{ x: -1.6, z: -4.8, r: 1.6 }, { x: 1.7, z: -4.9, r: 1.7 }, { x: 0, z: -5.2, r: 2.1 }, { x: -0.7, z: -6.6, r: 2.1 }].map((o) => ({ x: o.x + OX, z: o.z + OZ, r: o.r })) };
}

// россыпь камней по пляжу и лугам
export function createStones(parent, lite) {
  const geos = [rockGeo(21, 4, { moss: 0.5 }), rockGeo(22, 4, { squash: 0.6, moss: 0.8 }), rockGeo(23, 5, { squash: 0.9, moss: 0.2, tone: 0x9a958b })];
  const lists = [[], [], []];
  const n = lite ? 130 : 480;
  // камни не ложатся на места под стройку, склады, лагеря и логова (layout.js): там встанут постройки
  const SPOTS = [...LAY.plots.build.flatMap((b) => [{ x: b.x, z: b.z, r: 1.8 }, { x: b.store.x, z: b.store.z, r: 0.8 }]), ...LAY.plots.house.map((h) => ({ x: h.x, z: h.z, r: 1.3 })), ...LAY.plots.workshop.map((w) => ({ x: w.x, z: w.z, r: 1.0 })), ...LAY.plots.core.map((q) => ({ x: q.x, z: q.z, r: 1.3 })),
    ...LAY.camps.map((c) => ({ x: c.x, z: c.z, r: 1.2 })), ...LAY.lairs.map((l) => ({ x: l.x, z: l.z, r: l.clear || 1.2 }))];
  for (const g of LAY.ring2.gates) for (const d of g.doors) SPOTS.push({ x: d.x, z: d.z, r: 1.3 }, { x: d.tower.x, z: d.tower.z, r: 0.8 });   // и на места внешних ворот и их башен (у стороны 1-2 проёма)
  // v3.5: площадки у стен, башни у ворот и на второй земле, палатка и лодка старта
  SPOTS.push(...LAY.plots.outer.map((q) => ({ x: q.x, z: q.z, r: q.rad + 0.2 })), ...LAY.towersFar.map((t) => ({ x: t.x, z: t.z, r: 0.75 })), ...LAY.ring1.gates.map((g) => ({ x: g.tower.x, z: g.tower.z, r: 0.6 })),
    { x: LAY.tent.x, z: LAY.tent.z, r: 1.6 }, { x: LAY.boat.x, z: LAY.boat.z, r: 1.1 });
  // ...и на линию первого кольца частокола: там встанет стена
  const offPlots = (x, z) => Math.abs(Math.hypot(x, z) - LAY.ring1.R) > 0.7 && SPOTS.every((q) => Math.hypot(x - q.x, z - q.z) > q.r);
  withAll(() => { for (let i = 0; i < n * 5 && lists.flat().length < n; i++) {
    const a = rnd() * 6.28, d = RR(3, 21.5), x = Math.cos(a) * d, z = Math.sin(a) * d * 0.85 - 0.5, h = height(x, z);   // раскладка 2: остров шире (было до 19)
    if (h < 0.02 || !offPlots(x, z)) continue;
    const beach = h < 0.36, s = surface(x, z, h, slopeY(x, z));
    if (!beach && (s.dirt > 0.25 || noise2(x * 0.8 + 70, z * 0.8) < 0.6)) continue;
    lists[(rnd() * 3) | 0].push({ x, y: h, z, s: beach ? RR(0.05, 0.22) : RR(0.08, 0.34), pair: landPair(x, z) });
  } });
  const m4 = new THREE.Matrix4(), e = new THREE.Euler(), sv = new THREE.Vector3(), groups = [];
  lists.forEach((list, k) => {
    if (PERF.shadowSmall) {
      // оптимизация 27.11, шаг 1: мелкие камни (s < SMALL_STONE) тень не отбрасывают - отдельной сеткой без тени.
      // Повороты и размеры берём в прежнем порядке: случайные числа не сдвигаются
      list.forEach((t) => { e.set(RR(-0.3, 0.3), rnd() * 6.28, RR(-0.3, 0.3)); t.q = new THREE.Quaternion().setFromEuler(e); [t.inf, t.drop] = sagAt(t.x, t.z, t.pair[0], t.pair[1]); t.lv = 0; t.y0 = t.y + t.s * 0.12; t.p = V(t.x, t.y0 - t.drop, t.z); t.sc = V(t.s * RR(0.8, 1.3), t.s * RR(0.6, 1.0), t.s * RR(0.8, 1.3)); t.k = t.pair[0] < 0 ? 1 : 0; });
      [list.filter((t) => t.s >= SMALL_STONE), list.filter((t) => t.s < SMALL_STONE)].forEach((pl, j) => {
        if (!pl.length) return;
        const im = new THREE.InstancedMesh(geos[k], matRock, pl.length);
        pl.forEach((t, i) => { m4.compose(t.p, t.q, sv.copy(t.sc).multiplyScalar(Math.max(t.k, 0.0001))); im.setMatrixAt(i, m4); });
        im.castShadow = j === 0; im.receiveShadow = true; im.frustumCulled = false; parent.add(im); groups.push({ im, list: pl });
      });
      return;
    }
    const im = new THREE.InstancedMesh(geos[k], matRock, list.length);
    list.forEach((t, i) => { e.set(RR(-0.3, 0.3), rnd() * 6.28, RR(-0.3, 0.3)); t.q = new THREE.Quaternion().setFromEuler(e); [t.inf, t.drop] = sagAt(t.x, t.z, t.pair[0], t.pair[1]); t.lv = 0; t.y0 = t.y + t.s * 0.12; t.p = V(t.x, t.y0 - t.drop, t.z); t.sc = V(t.s * RR(0.8, 1.3), t.s * RR(0.6, 1.0), t.s * RR(0.8, 1.3)); t.k = t.pair[0] < 0 ? 1 : 0; m4.compose(t.p, t.q, sv.copy(t.sc).multiplyScalar(Math.max(t.k, 0.0001))); im.setMatrixAt(i, m4); });
    im.castShadow = im.receiveShadow = true; im.frustumCulled = false; parent.add(im); groups.push({ im, list });
  });
  // камни проступают вместе с землёй, на которой лежат
  function grow(g) {
    for (const gr of groups) { let dirty = false;
      gr.list.forEach((t, i) => { if (t.pair[0] < 0) return; const k = Math.min(g[t.pair[0]], g[t.pair[1]]); if (k === t.k) return; t.k = k; m4.compose(t.p, t.q, sv.copy(t.sc).multiplyScalar(Math.max(0.0001, k))); gr.im.setMatrixAt(i, m4); dirty = true; });
      if (dirty) { gr.im.instanceMatrix.needsUpdate = true; staticDirty(); } }
  }
  // камни у границы лежат на настоящей земле, пока соседняя ещё под водой
  function settle(lv) {
    for (const gr of groups) { let dirty = false;
      gr.list.forEach((t, i) => { if (t.inf < 0 || lv[t.inf] === t.lv) return; t.lv = lv[t.inf]; t.p.y = t.y0 - t.drop * (1 - t.lv); m4.compose(t.p, t.q, sv.copy(t.sc).multiplyScalar(Math.max(0.0001, t.k))); gr.im.setMatrixAt(i, m4); dirty = true; });
      if (dirty) { gr.im.instanceMatrix.needsUpdate = true; staticDirty(); } }
  }
  return { grow, settle, meshes: groups.map((g) => g.im) };   // meshes - неподвижное для карты теней (shadow-fit.js)
}
