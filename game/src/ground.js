// Земля: одна сетка, высота из terrain.js, цвет по вершинам (песок, трава, тропы, скала)
// плюс мелкая текстура зерна и рельефа. Для каждой вершины слагаемые высоты посчитаны заранее,
// поэтому подъём новой земли пересчитывается быстро и не тормозит кадр.
import { lit } from './quality.js';
import * as THREE from 'three';
import { height, slopeY, surface, noise2, fbm2, smooth, NREG, withAll, baseField, regionGauss, extras, heightFrom } from './terrain.js';
import { canvasTex, mulberry32 } from './util.js';
import { LAY, WORLD } from './layout.js';

const SX = WORLD.sx, SZ = WORLD.sz, NX = WORLD.nx, NZ = WORLD.nz, OZ = WORLD.oz, ROW = NX + 1;
const COL = {
  sandWet: new THREE.Color(0xb39a6a), sand: new THREE.Color(0xdcc796), grassA: new THREE.Color(0x4f7a2c), grassB: new THREE.Color(0x6f9338),
  grassDry: new THREE.Color(0x93994a), forest: new THREE.Color(0x3b5a2a), dirt: new THREE.Color(0x8e6f45), dirtDark: new THREE.Color(0x6e5334),
  rock: new THREE.Color(0x7f7a72), rockDark: new THREE.Color(0x5d5952), sea: new THREE.Color(0xc9b98a), mud: new THREE.Color(0x57564a), mud2: new THREE.Color(0x6f6a58),
};
const c = new THREE.Color(), mc = new THREE.Color();
export function groundColor(x, z, h, out = c) {
  if (h < 0.02) return out.copy(COL.sea);
  const ny = slopeY(x, z), s = surface(x, z, h, ny);
  out.copy(COL.grassA).lerp(COL.grassB, fbm2(x * 0.45 + 40, z * 0.45 + 9));
  out.lerp(COL.grassDry, smooth(0.55, 0.8, noise2(x * 0.22 + 3, z * 0.22 + 17)) * 0.55);
  const forest = Math.max(Math.exp(-((x - LAY.forestE.x) ** 2 + (z - LAY.forestE.z) ** 2) / 12), Math.exp(-((x - LAY.forestW.x) ** 2 + (z - LAY.forestW.z) ** 2) / 12));
  out.lerp(COL.forest, forest * 0.75);
  out.lerp(noise2(x * 2.5, z * 2.5) > 0.5 ? COL.dirt : COL.dirtDark, s.dirt);
  out.lerp(noise2(x * 3.1 + 5, z * 3.1) > 0.55 ? COL.rock : COL.rockDark, s.rock);
  out.lerp(COL.sand, s.sand);
  out.lerp(COL.sandWet, smooth(0.12, 0.03, h));
  return out;
}

export function createGround() {
  const geo = new THREE.PlaneGeometry(SX, SZ, NX, NZ);
  geo.rotateX(-Math.PI / 2); geo.translate(0, 0, OZ);
  const pos = geo.attributes.position, N = pos.count, col = new Float32Array(N * 3), P = pos.array, NRM = geo.attributes.normal.array;
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // слагаемые высоты для каждой вершины: основа и вклад каждой из земель
  const FB = new Float32Array(N), UND = new Float32Array(N), MT = new Float32Array(N), HILL = new Float32Array(N), G = [];
  for (let k = 0; k < NREG; k++) G.push(new Float32Array(N));
  for (let i = 0; i < N; i++) {
    const x = P[i * 3], z = P[i * 3 + 2];
    FB[i] = baseField(x, z); for (let k = 0; k < NREG; k++) G[k][i] = regionGauss(k, x, z);
    const e = extras(x, z); UND[i] = e.und; MT[i] = e.mt; HILL[i] = e.hill;
  }
  const hAt = (i) => heightFrom(FB[i], G, i, UND[i], MT[i], HILL[i]);
  // цвет каждой вершины на полностью выросшем острове
  const full = new Float32Array(N * 3), fresh = new Float32Array(N), mudK = new Float32Array(N), grown = new Uint8Array(N);
  withAll(() => { for (let i = 0; i < N; i++) { const x = P[i * 3], z = P[i * 3 + 2]; groundColor(x, z, Math.max(hAt(i), 0.4)); full[i * 3] = c.r; full[i * 3 + 1] = c.g; full[i * 3 + 2] = c.b; mudK[i] = noise2(x * 2.2, z * 2.2); } });
  // стартовое состояние: то, что уже над водой, сразу зелёное; остальное выйдет из моря мокрым и голым
  const paint = (i, h, green) => {
    if (h < 0.02) { c.copy(COL.sea); return; }
    c.setRGB(full[i * 3], full[i * 3 + 1], full[i * 3 + 2]);
    if (!grown[i] && green < 1) c.lerp(mc.copy(COL.mud).lerp(COL.mud2, mudK[i]), fresh[i] * (1 - green));
    c.lerp(COL.sand, smooth(0.36, 0.13, h)); c.lerp(COL.sandWet, smooth(0.12, 0.03, h));
  };
  for (let i = 0; i < N; i++) { const h = hAt(i); P[i * 3 + 1] = h; grown[i] = h > 0.02 ? 1 : 0; fresh[i] = 1 - smooth(-0.1, 0.3, h); paint(i, h, 1); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  geo.computeVertexNormals();
  // вершины, на которые влияет каждая земля
  const regionVerts = []; for (let k = 0; k < NREG; k++) { const list = []; for (let i = 0; i < N; i++) if (Math.abs(G[k][i]) > 0.004) list.push(i); regionVerts.push(list); }
  const dx2 = 2 * SX / NX, dz2 = 2 * SZ / NZ;
  // green: 0 - земля только что вышла из воды, мокрая и голая; 1 - заросла
  function updateRegion(k, final = false, green = 1) {
    const list = regionVerts[k], n = list.length;
    for (let q = 0; q < n; q++) {
      const i = list[q], h = hAt(i); P[i * 3 + 1] = h; paint(i, h, green);
      if (green >= 1 && h > 0.02) grown[i] = 1;
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    // нормали прямо по сетке: разность высот соседей
    for (let q = 0; q < n; q++) {
      const i = list[q], ix = i % ROW, iz = (i / ROW) | 0;
      const hl = P[(ix > 0 ? i - 1 : i) * 3 + 1], hr = P[(ix < NX ? i + 1 : i) * 3 + 1], hd = P[(iz > 0 ? i - ROW : i) * 3 + 1], hu = P[(iz < NZ ? i + ROW : i) * 3 + 1];
      const nx = (hl - hr) / dx2, nz = (hd - hu) / dz2, inv = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
      NRM[i * 3] = nx * inv; NRM[i * 3 + 1] = inv; NRM[i * 3 + 2] = nz * inv;
    }
    pos.needsUpdate = true; geo.attributes.color.needsUpdate = true; geo.attributes.normal.needsUpdate = true;
    if (final) geo.computeBoundingSphere();
  }

  const tr = mulberry32(3);
  const texGrain = canvasTex(512, 512, (g, s) => { // неоднородность цвета: пятна и крапинки
    g.fillStyle = '#c8c8c8'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 260; i++) { const x = tr() * s, y = tr() * s, r = 14 + tr() * 50, v = tr() > 0.5 ? 255 : 70; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${v},${v},${v},0.16)`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
    for (let i = 0; i < 26000; i++) { const v = tr() > 0.5 ? 255 : 40; g.fillStyle = `rgba(${v},${v},${v},${0.08 + tr() * 0.22})`; g.fillRect(tr() * s, tr() * s, 1 + tr() * 1.5, 1 + tr() * 1.5); }
  }, { repeat: 15, srgb: true });
  const texBump = canvasTex(512, 512, (g, s) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 30000; i++) { const v = 30 + tr() * 200 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.beginPath(); g.arc(tr() * s, tr() * s, 0.5 + tr() * 1.6, 0, 6.3); g.fill(); }
  }, { repeat: 22 });
  const mat = lit({ vertexColors: true, roughness: 0.95, map: texGrain, bumpMap: texBump, bumpScale: 2.6, envMapIntensity: 0.35 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true; mesh.castShadow = true;
  return { mesh, updateRegion };
}
