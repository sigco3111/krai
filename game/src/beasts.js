// Звери: мамонт с мамонтёнком, дух-олень со светящимися рогами, морской змей и чайки.
import { coarse } from './quality.js';
import * as THREE from 'three';
import { paint, xf, merge, sph, cyl, mulberry32, noise3, tube, V, canvasTex } from './util.js';
import { sculpt, assemble, rig, skinned } from './sculpt.js';

const rnd = mulberry32(808);
const RR = (a, b) => a + (b - a) * rnd();
const matVC = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, envMapIntensity: 0.35 });
const mesh = (geo, mat = matVC) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; return m; };
const node = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
const fur = (base, amt = 0.22) => (c, x, y, z) => { c.multiplyScalar(1 - amt + noise3(x * 14, y * 30, z * 14) * amt * 2); };

// текстура прядей для свисающей шерсти
const tr = mulberry32(8);
const texHair = canvasTex(64, 128, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  for (let i = 0; i < 46; i++) { const x = tr() * w, L = h * (0.55 + tr() * 0.45), v = 150 + tr() * 105 | 0; const gr = g.createLinearGradient(0, 0, 0, L); gr.addColorStop(0, `rgba(${v},${v * 0.86 | 0},${v * 0.7 | 0},1)`); gr.addColorStop(1, `rgba(${v},${v * 0.86 | 0},${v * 0.7 | 0},0)`); g.strokeStyle = gr; g.lineWidth = 2 + tr() * 3; g.beginPath(); g.moveTo(x, 0); g.quadraticCurveTo(x + (tr() - 0.5) * 10, L * 0.5, x + (tr() - 0.5) * 12, L); g.stroke(); }
}, { srgb: true, wrap: false });
const matHair = new THREE.MeshStandardMaterial({ map: texHair, alphaTest: 0.3, alphaToCoverage: true, side: THREE.DoubleSide, color: 0x6b4630, roughness: 0.95 });
// пряди висят вокруг эллипсоида: по ним мамонт выглядит косматым
function hairCards(cx, cy, cz, rx, ry, rz, n, len) {
  const p = [], nn = [], uv = [], idx = [];
  for (let i = 0; i < n; i++) {
    const a = rnd() * 6.2832, u = RR(-0.75, 0.55), s = Math.sqrt(1 - u * u), dx = Math.cos(a) * s, dz = Math.sin(a) * s;
    const x = cx + dx * rx * 0.98, y = cy + u * ry, z = cz + dz * rz * 0.98, w = RR(0.07, 0.11), L = len * RR(0.75, 1.25);
    const tx = -dz, tz = dx, k = p.length / 3, ox = dx * 0.05, oz = dz * 0.05;
    p.push(x - tx * w, y, z - tz * w, x + tx * w, y, z + tz * w, x + tx * w + ox, y - L, z + tz * w + oz, x - tx * w + ox, y - L, z - tz * w + oz);
    for (let q = 0; q < 4; q++) nn.push(dx * 0.7, 0.7, dz * 0.7);
    uv.push(0, 1, 1, 1, 1, 0, 0, 0); idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}

// Мамонт вылеплен одним телом: туша, горб, голова с куполом, хобот, уши, ноги с коленями. Сверху висят пряди шерсти.
const M_LEGS = [[-0.2, 0.3], [0.2, 0.3], [-0.2, -0.3], [0.2, -0.3]];
const M_DEFS = [{ name: 'body', pos: [0, 0, 0] }, { name: 'head', parent: 'body', pos: [0, 0.82, 0.5] }, { name: 'trunk', parent: 'head', pos: [0, 0.74, 0.7] }, { name: 'earL', parent: 'head', pos: [-0.19, 0.86, 0.47] }, { name: 'earR', parent: 'head', pos: [0.19, 0.86, 0.47] },
  ...M_LEGS.flatMap(([x, z], i) => [{ name: 'l' + i + 'a', parent: 'body', pos: [x, 0.52, z] }, { name: 'l' + i + 'b', parent: 'l' + i + 'a', pos: [x, 0.25, z] }])];
const mammothGeo = {};
function mammothBody(tusks) {
  const key = tusks ? 't' : 'n'; if (mammothGeo[key]) return mammothGeo[key];
  const F = new THREE.Color(0x5a3b28).toArray(), D = new THREE.Color(0x46291a).toArray(), P = [];
  P.push({ c: [0, 0.68, 0], r: [0.33, 0.36, 0.56], bone: 0, col: F, k: 0.06 }, { c: [0, 0.93, 0.2], r: [0.26, 0.24, 0.3], bone: 0, col: D, k: 0.08 }, { c: [0, 0.63, -0.34], r: [0.3, 0.31, 0.3], bone: 0, col: F, k: 0.06 }, { c: [0, 0.78, 0.36], r: [0.24, 0.28, 0.22], bone: 0, col: F, k: 0.06 });
  P.push({ a: [0, 0.74, -0.58], b: [0, 0.42, -0.68], ra: 0.035, rb: 0.015, bone: 0, col: D, k: 0.03 });
  P.push({ c: [0, 0.84, 0.52], r: [0.21, 0.25, 0.22], bone: 1, col: F, k: 0.05 }, { c: [0, 1.04, 0.5], r: [0.16, 0.13, 0.16], bone: 1, col: D, k: 0.06 });
  const T = [[0, 0.76, 0.7, 0.085], [0, 0.56, 0.77, 0.07], [0, 0.34, 0.76, 0.055], [0, 0.18, 0.82, 0.04], [0, 0.15, 0.93, 0.03]];
  for (let i = 0; i < 4; i++) P.push({ a: T[i].slice(0, 3), b: T[i + 1].slice(0, 3), ra: T[i][3], rb: T[i + 1][3], bone: 2, col: F, k: 0.03 });
  P.push({ c: [-0.235, 0.84, 0.45], r: [0.04, 0.15, 0.12], bone: 3, col: D, k: 0.02 }, { c: [0.235, 0.84, 0.45], r: [0.04, 0.15, 0.12], bone: 4, col: D, k: 0.02 });
  M_LEGS.forEach(([x, z], i) => { P.push({ a: [x, 0.58, z], b: [x, 0.27, z], ra: 0.105, rb: 0.085, bone: 5 + i * 2, col: F, k: 0.05 }, { a: [x, 0.27, z], b: [x, 0.06, z], ra: 0.08, rb: 0.09, bone: 6 + i * 2, col: D, k: 0.03 }, { c: [x, 0.04, z + 0.012], r: [0.095, 0.045, 0.1], bone: 6 + i * 2, col: D, k: 0.02 }); });
  const body = sculpt(P, { cell: coarse(0.027, 1.45), kw: 0.045, kc: 0.02, bump: (x, y, z) => (noise3(x * 16, y * 8, z * 16) - 0.5) * 0.022, shade: (c, x, y, z, n) => { const k = (0.74 + 0.5 * noise3(x * 30, y * 6, z * 30)) * (0.8 + 0.2 * Math.min(1, n[1] + 1)); c[0] *= k; c[1] *= k; c[2] *= k; } });
  const rigid = [{ bone: 1, geo: merge([paint(sph(0.022, 6, 5).translate(-0.15, 0.89, 0.685), 0x0c0a08), paint(sph(0.022, 6, 5).translate(0.15, 0.89, 0.685), 0x0c0a08)]) }];
  if (tusks) rigid.push({ bone: 1, geo: merge([-1, 1].map((s) => paint(tube([V(s * 0.1, 0.7, 0.64), V(s * 0.19, 0.4, 0.84), V(s * 0.17, 0.32, 1.16), V(s * 0.05, 0.52, 1.36)], (t) => 0.036 * (1 - t * 0.78), 7, 12), 0xf1e8d2))) });
  M_LEGS.forEach(([x, z], i) => rigid.push({ bone: 6 + i * 2, geo: merge([-1, 0, 1].map((q) => paint(xf(sph(0.022, 6, 5), { p: [x + q * 0.04, 0.03, z + 0.1], s: [1, 0.7, 0.8] }), 0xe9dfc8))) }));
  return (mammothGeo[key] = assemble(body, rigid));
}
export function makeMammoth(scale = 1, tusks = true) {
  const root = new THREE.Group(), r = rig(M_DEFS.map((d) => ({ ...d }))); skinned(mammothBody(tusks), matVC, r, root);
  const body = r.by.body, head = r.by.head, trunk = r.by.trunk, ears = [r.by.earL, r.by.earR], legs = M_LEGS.map((q, i) => ({ a: r.by['l' + i + 'a'], b: r.by['l' + i + 'b'] }));
  const hair = new THREE.Mesh(merge([hairCards(0, 0.62, 0, 0.34, 0.3, 0.56, 70, 0.3), hairCards(0, 0.86, 0.2, 0.28, 0.2, 0.3, 26, 0.22)]), matHair); hair.receiveShadow = true; body.add(hair);
  const hh = new THREE.Mesh(hairCards(0, 0.05, 0, 0.21, 0.2, 0.22, 22, 0.2), matHair); head.add(hh);
  root.scale.setScalar(scale);
  return { root, body, head, trunk, ears, legs };
}
// шаг мамонта: ноги ходят диагональными парами, хобот и уши живут своей жизнью.
// amp - размах шага (0 стоит, 0.32 идёт, 0.55 бежит), rear - насколько встал на дыбы, t - время для мелких движений
export function poseMammoth(m, k, amp, rear = 0, t = 0) {
  const ph = k / 8 * Math.PI * 2, mv = Math.min(1, amp * 4);
  m.legs.forEach((l, i) => { const o = (i === 0 || i === 3) ? 0 : Math.PI; l.a.rotation.x = -Math.sin(ph + o) * amp * (1 - rear); l.b.rotation.x = Math.max(0, Math.cos(ph + o)) * amp * 1.2 * (1 - rear); });
  m.legs[0].a.rotation.x -= rear * 1.1; m.legs[1].a.rotation.x -= rear * 0.9; m.legs[0].b.rotation.x += rear * 0.9; m.legs[1].b.rotation.x += rear * 0.7;
  m.body.position.y = Math.abs(Math.sin(ph)) * 0.02 * mv + rear * 0.16;
  m.body.rotation.x = -rear * 0.42; m.body.rotation.z = Math.sin(ph) * 0.03 * mv;
  m.head.rotation.x = -rear * 0.5 + Math.sin(ph * 2) * 0.04 * mv + Math.sin(t * 0.7) * 0.03; m.head.rotation.y = Math.sin(t * 0.55) * (0.3 - mv * 0.2);
  m.trunk.rotation.x = -rear * 1.7 + Math.sin(t * 1.9) * 0.16 + Math.sin(ph) * 0.08 * mv; m.trunk.rotation.z = Math.sin(t * 1.3) * 0.16;
  const flap = Math.pow(Math.max(0, Math.sin(t * 1.7)), 4);
  m.ears.forEach((e, i) => { e.rotation.y = (i ? 1 : -1) * (0.25 + flap * 0.55 + rear * 0.4); });
}

// дух-олень: тонкое светлое тело и светящиеся рога
const S_LEGS = [[-0.06, 0.2], [0.06, 0.2], [-0.06, -0.2], [0.06, -0.2]];
const S_DEFS = [{ name: 'body', pos: [0, 0, 0] }, { name: 'head', parent: 'body', pos: [0, 0.92, 0.37] }, ...S_LEGS.flatMap(([x, z], i) => [{ name: 'l' + i + 'a', parent: 'body', pos: [x, 0.5, z] }, { name: 'l' + i + 'b', parent: 'l' + i + 'a', pos: [x, 0.25, z] }])];
export function makeStag() {
  const matSpirit = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0x7fc8ff, emissiveIntensity: 0.9, roughness: 0.6 });
  const matAntler = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.7, 1.7, 2.1) });
  const C = new THREE.Color(0xcfe9ff).toArray(), P = [];
  P.push({ c: [0, 0.56, 0], r: [0.105, 0.12, 0.27], bone: 0, col: C, k: 0.04 }, { c: [0, 0.6, 0.2], r: [0.1, 0.125, 0.13], bone: 0, col: C, k: 0.04 }, { a: [0, 0.63, 0.24], b: [0, 0.9, 0.36], ra: 0.062, rb: 0.04, bone: 0, col: C, k: 0.04 }, { c: [0, 0.6, -0.28], r: [0.03, 0.04, 0.03], bone: 0, col: C, k: 0.02 });
  P.push({ c: [0, 0.93, 0.39], r: [0.05, 0.055, 0.075], bone: 1, col: C, k: 0.02 }, { c: [0, 0.905, 0.455], r: [0.03, 0.03, 0.05], bone: 1, col: C, k: 0.02 }, { c: [-0.05, 0.965, 0.345], r: [0.012, 0.032, 0.02], bone: 1, col: C, k: 0.01 }, { c: [0.05, 0.965, 0.345], r: [0.012, 0.032, 0.02], bone: 1, col: C, k: 0.01 });
  S_LEGS.forEach(([x, z], i) => { P.push({ a: [x, 0.54, z], b: [x, 0.26, z], ra: 0.034, rb: 0.02, bone: 2 + i * 2, col: C, k: 0.03 }, { a: [x, 0.26, z], b: [x, 0.03, z], ra: 0.019, rb: 0.015, bone: 3 + i * 2, col: C, k: 0.012 }, { c: [x, 0.018, z + 0.004], r: [0.02, 0.02, 0.026], bone: 3 + i * 2, col: C, k: 0.008 }); });
  const root = new THREE.Group(), r = rig(S_DEFS.map((d) => ({ ...d }))); skinned(assemble(sculpt(P, { cell: coarse(0.012), kw: 0.02 })), matSpirit, r, root);
  const body = r.by.body, head = r.by.head, legs = S_LEGS.map((q, i) => ({ a: r.by['l' + i + 'a'], b: r.by['l' + i + 'b'] }));
  const g = (geo) => { for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k); return geo.index ? geo.toNonIndexed() : geo; };
  const an = [];
  for (const s of [-1, 1]) {
    an.push(tube([V(s * 0.02, 0.04, -0.01), V(s * 0.09, 0.2, -0.05), V(s * 0.18, 0.36, -0.02), V(s * 0.2, 0.5, 0.05)], (t) => 0.012 * (1 - t * 0.6), 5, 10));
    an.push(tube([V(s * 0.07, 0.16, -0.04), V(s * 0.1, 0.24, 0.06), V(s * 0.09, 0.32, 0.12)], 0.007, 4, 4), tube([V(s * 0.15, 0.3, -0.03), V(s * 0.24, 0.36, 0.0), V(s * 0.29, 0.44, 0.02)], 0.007, 4, 4), tube([V(s * 0.12, 0.25, -0.05), V(s * 0.13, 0.33, -0.12), V(s * 0.16, 0.4, -0.15)], 0.006, 4, 4));
  }
  head.add(new THREE.Mesh(merge(an.map(g)), matAntler));
  const light = new THREE.PointLight(0x8fd8ff, 0, 5, 2); light.position.set(0, 1.1, 0.3); root.add(light);
  return { root, body, head, legs, light };
}
// w - насколько идёт (0..1), graze - насколько опустил голову к траве, look - насколько озирается
export function poseStag(s, k, w, graze = 0, look = 0, t = 0) {
  const ph = k / 8 * Math.PI * 2;
  s.legs.forEach((l, i) => { const o = (i === 0 || i === 3) ? 0 : Math.PI; l.a.rotation.x = -Math.sin(ph + o) * 0.4 * w; l.b.rotation.x = Math.max(0, Math.cos(ph + o)) * 0.6 * w; });
  s.head.rotation.x = graze * (0.95 + Math.sin(t * 2.4) * 0.05) + Math.sin(t * 0.9) * 0.06; s.head.rotation.y = look * Math.sin(t * 1.1) * 0.6;
  s.body.position.y = Math.abs(Math.sin(ph)) * 0.012 * w;
}

// морской змей: дуга тела вращается вокруг оси под водой, над волнами появляется горб
export function makeSerpent() {
  const root = new THREE.Group(), spin = node(root, 0, -1.25, 0);
  const pts = []; const Rr = 2.0; for (let i = 0; i <= 14; i++) { const a = -1.75 + i / 14 * 3.5; pts.push(V(0, Math.cos(a) * Rr, Math.sin(a) * Rr)); }
  const bodyGeo = paint(tube(pts, (t) => 0.34 * Math.sin(Math.PI * (0.06 + t * 0.88)) + 0.03, 12, 44), 0x1f5a66, (c, x, y, z) => { const a = Math.atan2(z, y); c.multiplyScalar(0.75 + 0.35 * (Math.sin(a * 22) * 0.5 + 0.5)); if (x > 0.12) c.lerp(new THREE.Color(0x9fd6c8), 0.5); });
  const fins = []; for (let i = 1; i < 13; i++) { const a = -1.75 + i / 14 * 3.5, r1 = Rr + 0.3 * Math.sin(Math.PI * i / 14) + 0.02; const f = new THREE.ConeGeometry(0.1, 0.34, 3); xf(f, { p: [0, Math.cos(a) * (r1 + 0.1), Math.sin(a) * (r1 + 0.1)], r: [a, 0, 0], s: [0.25, 1, 1] }); fins.push(paint(f, 0x2f8f8a)); }
  spin.add(mesh(merge([bodyGeo, ...fins]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, envMapIntensity: 0.9 })));
  return { root, spin, R: Rr };
}

// чайки
export function makeGull() {
  const root = new THREE.Group();
  root.add(mesh(merge([paint(xf(sph(1, 8, 6), { s: [0.035, 0.03, 0.09] }), 0xf4f4f0), paint(xf(sph(1, 6, 5), { p: [0, 0.01, 0.09], s: [0.022, 0.022, 0.026] }), 0xf4f4f0), paint(xf(new THREE.ConeGeometry(0.008, 0.03, 4), { p: [0, 0.008, 0.125], r: [Math.PI / 2, 0, 0] }), 0xe0a020)])));
  const wing = (s) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.04, 0, 0, -0.04, s * 0.13, 0, 0.02, 0, 0, -0.04, s * 0.13, 0, -0.03, s * 0.13, 0, 0.02, s * 0.13, 0, 0.02, s * 0.13, 0, -0.03, s * 0.24, 0, -0.03], 3)); g.computeVertexNormals(); const w = node(root, s * 0.03, 0.01, 0); const m = new THREE.Mesh(paint(g, 0xdfe3e6, (c, x) => { if (Math.abs(x) > 0.18) c.set(0x2a2a2e); }), new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 })); m.castShadow = true; w.add(m); return w; };
  return { root, wl: wing(-1), wr: wing(1) };
}

// Корова (по просьбе Лёши вместо мамонтов): туша с пятнами, вымя, голова с розовой мордой и рожками, уши, четыре ноги
// с копытами и хвост с кисточкой. Детали жёсткие на своих шарнирах: ноги шагают, голова опускается щипать траву, хвост машет.
const COW_COATS = [[0xf2eee6, 0x1d1b19], [0xf2eee6, 0x1d1b19], [0x8a5634, 0xf0e8dc], [0xf2eee6, 0x7a4a2a], [0x3a2a20, 0xf0e8dc]];
export function makeCow(i = 0) {
  const [base, spot] = COW_COATS[i % COW_COATS.length], sd = i * 7.3, root = new THREE.Group();
  const coat = (c, x, y, z) => { if (noise3(x * 9 + sd, y * 9, z * 9 + sd) > 0.58) c.set(spot); c.multiplyScalar(0.93 + noise3(x * 40, y * 40, z * 40) * 0.14); };
  const body = new THREE.Group(); body.position.y = 0.3; root.add(body);
  body.add(mesh(merge([
    paint(xf(sph(1, 16, 12), { s: [0.155, 0.15, 0.32] }), base, coat),
    paint(xf(sph(1, 10, 8), { p: [0, 0.03, -0.18], s: [0.15, 0.14, 0.15] }), base, coat),   // крестец
    paint(xf(sph(1, 10, 8), { p: [0, -0.12, -0.15], s: [0.065, 0.045, 0.06] }), 0xe8a7a0),  // вымя
  ])));
  const head = new THREE.Group(); head.position.set(0, 0.07, 0.29); body.add(head);
  head.add(mesh(merge([
    paint(xf(sph(1, 10, 8), { p: [0, 0.02, 0.05], s: [0.07, 0.085, 0.07] }), base, coat),   // шея
    paint(xf(sph(1, 12, 10), { p: [0, 0.03, 0.15], s: [0.075, 0.075, 0.115] }), base, coat),
    paint(xf(sph(1, 10, 8), { p: [0, -0.005, 0.255], s: [0.062, 0.05, 0.05] }), 0xe7a9a0),  // морда
    paint(xf(sph(0.012, 6, 5), { p: [-0.045, 0.06, 0.2] }), 0x111111), paint(xf(sph(0.012, 6, 5), { p: [0.045, 0.06, 0.2] }), 0x111111),
    ...[-1, 1].flatMap((s) => [
      paint(xf(new THREE.ConeGeometry(0.014, 0.06, 6), { p: [s * 0.045, 0.115, 0.13], r: [0, 0, -s * 0.6] }), 0xeee4cc),   // рожки
      paint(xf(sph(1, 8, 6), { p: [s * 0.085, 0.07, 0.11], s: [0.045, 0.018, 0.028], r: [0, 0, s * 0.4] }), base),          // уши
    ]),
  ])));
  const legGeo = merge([paint(xf(cyl(0.032, 0.028, 0.22, 7), { p: [0, -0.11, 0] }), base, coat), paint(xf(cyl(0.03, 0.033, 0.04, 7), { p: [0, -0.215, 0] }), 0x2a211b)]);
  const legs = [[-0.085, 0.2], [0.085, 0.2], [-0.085, -0.2], [0.085, -0.2]].map(([x, z]) => { const g = new THREE.Group(); g.position.set(x, 0.22, z); g.add(mesh(legGeo)); root.add(g); return g; });
  const tail = new THREE.Group(); tail.position.set(0, 0.36, -0.33); root.add(tail);
  tail.add(mesh(merge([paint(xf(cyl(0.008, 0.01, 0.22, 5), { p: [0, -0.11, -0.01], r: [0.12, 0, 0] }), base), paint(xf(sph(1, 6, 5), { p: [0, -0.23, -0.035], s: [0.022, 0.04, 0.022] }), spot)])));
  root.scale.setScalar(0.9 + (i % 3) * 0.08);
  return { root, body, head, legs, tail, seed: sd };
}
// k - фаза шага, w - сила шага (0 стоит), graze - голова у травы (0..1), t - время (жуёт, машет хвостом)
export function poseCow(c, k, w, graze, t) {
  const s = Math.sin(k), q = Math.sin(k + Math.PI / 2);
  c.legs[0].rotation.x = s * 0.45 * w; c.legs[3].rotation.x = s * 0.45 * w; c.legs[1].rotation.x = -s * 0.45 * w; c.legs[2].rotation.x = -s * 0.45 * w;
  c.body.position.y = 0.3 + Math.abs(q) * 0.008 * w; c.body.rotation.z = q * 0.025 * w;
  const chew = Math.sin(t * 7 + c.seed) * 0.04 * graze;
  c.head.rotation.x = graze * 1.05 + chew - (1 - graze) * Math.sin(t * 0.6 + c.seed) * 0.08; c.head.rotation.y = (1 - graze) * Math.sin(t * 0.4 + c.seed) * 0.35;
  c.tail.rotation.z = Math.sin(t * 2.2 + c.seed) * 0.35; c.tail.rotation.x = 0.1 + Math.sin(t * 1.3 + c.seed) * 0.08;
}
