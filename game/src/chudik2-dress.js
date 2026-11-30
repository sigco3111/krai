// Наряд нового чудика (из болотного гуля): глаза, рога, листва или тина.
// Детали кодом, а не в сетке: так у каждого чудика свой набор по seed, а сетку и скелет с Mixamo не трогаем.
// Координаты в единицах сетки chudik2 (рост 2.07, лицо смотрит в +Z). Две точки крепления:
//   head  - основание черепа (0, 1.80, 0), в игре вешается на кость mixamorigHead;
//   chest - верх груди (0, 1.55, 0), в игре на кость mixamorigSpine2; то, что лежит на плечах (листья, мох, тина с плеч), -
//           в отдельных группах shoulders [левое, правое] с той же точкой отсчёта, они висят на mixamorigLeftShoulder/RightShoulder,
//           чтобы ехать вместе с плечом, когда руки поднимаются.
// На скелете (assets/anim/chudik.glb) детали вешает attachChudik2Dress() ниже.
import * as THREE from 'three';
import { mulberry32, noise3, paint, xf, merge, sph } from './util.js';
import { matGlow, matAmber, matInk } from './coded.js';

export const ANCHOR = { head: new THREE.Vector3(0, 1.80, 0), chest: new THREE.Vector3(0, 1.55, 0) };
const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const M = (g, m = mat) => { const o = new THREE.Mesh(g, m); o.castShadow = true; return o; };
const rough = (k, seed) => (c, x, y, z) => c.multiplyScalar(k * (0.85 + noise3(x * 30 + seed, y * 30, z * 30) * 0.3));

// изогнутый рог или ветка: цепочка конусов вдоль кривой, от основания к кончику тоньше
function horn(points, r0, hex, seed, seg = 5) {
  const parts = [], n = points.length - 1;
  for (let i = 0; i < n; i++) {
    const a = points[i], b = points[i + 1], len = a.distanceTo(b);
    const ra = r0 * (1 - i / n), rb = r0 * (1 - (i + 1) / n) + 0.002;
    const g = new THREE.CylinderGeometry(rb, ra, len * 1.08, seg, 1);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()));
    g.translate(a.x, a.y, a.z);
    parts.push(paint(g, hex, rough(1 - i * 0.06, seed)));
  }
  return parts;
}
// лист: ромб, слегка выгнутый по средней жилке
function leaf(len, wid, hex, seed) {
  const g = new THREE.BufferGeometry();
  const p = [0, 0, 0, wid / 2, len * 0.45, 0.012, 0, len, 0, -wid / 2, len * 0.45, 0.012, 0, len * 0.45, -0.008];
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex([0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4, 0, 4, 1, 1, 4, 2, 2, 4, 3, 3, 4, 0]);
  g.computeVertexNormals();
  return paint(g.toNonIndexed(), hex, rough(1, seed));
}
// прядь тины: висящий вниз тонкий изогнутый конус
function weed(len, hex, seed, sway) {
  const pts = []; for (let i = 0; i <= 4; i++) { const t = i / 4; pts.push(V(Math.sin(t * 2.4 + seed) * 0.02 * sway, -len * t, 0.015 * Math.sin(t * 3 + seed))); }
  return horn(pts, 0.012, hex, seed, 4);
}

export function dressChudik2({ kind = 'forest', seed = 1 } = {}) {
  const rnd = mulberry32(seed * 977 + 13), R = (a, b) => a + (b - a) * rnd(), W = kind === 'water';
  const head = new THREE.Group(), chest = new THREE.Group(), shoulders = [new THREE.Group(), new THREE.Group()], glows = [];
  head.name = 'dress-head'; chest.name = 'dress-chest'; shoulders[0].name = 'dress-shoulder-L'; shoulders[1].name = 'dress-shoulder-R';
  const sideOf = (s) => (s > 0 ? 0 : 1);   // +X - левое плечо персонажа (лицо в +Z), как у Mixamo Left*
  const h0 = ANCHOR.head, c0 = ANCHOR.chest;
  const at = (p, base) => V(p[0] - base.x, p[1] - base.y, p[2] - base.z);

  // глаза: тёмная глазница-провал и огонёк в ней, огонёк пульсирует (glows)
  for (const s of [-1, 1]) {
    const hole = M(sph(1, 6, 4), matInk); hole.castShadow = false;
    hole.scale.set(0.024, 0.017, 0.012); hole.rotation.z = s * 0.35; hole.position.copy(at([s * 0.044, 1.927, 0.104], h0)); head.add(hole);
    const eye = M(new THREE.OctahedronGeometry(0.0125), W ? matGlow : matAmber); eye.castShadow = false;
    eye.scale.set(1.25, 0.8, 0.6); eye.position.copy(at([s * 0.045, 1.927, 0.113], h0)); head.add(eye); glows.push(eye);
  }

  // рога: у лесных - ветвистые сучья, у водяных - гладкие загнутые назад, как у козла, с налётом ракушек
  const hparts = [], hornK = R(0.85, 1.3), asym = R(0.85, 1.15);
  for (const s of [-1, 1]) {
    const k = hornK * (s > 0 ? asym : 1), b = at([s * 0.062, 2.0, 0.01], h0);
    if (!W) {
      const pts = [b, b.clone().add(V(s * 0.03, 0.07 * k, -0.01)), b.clone().add(V(s * 0.075, 0.13 * k, -0.03)), b.clone().add(V(s * 0.1, 0.2 * k, -0.02)), b.clone().add(V(s * 0.095, 0.26 * k, 0.0))];
      hparts.push(...horn(pts, 0.022, 0x5b4630, seed + s));
      const m = pts[2], tw = [m, m.clone().add(V(s * 0.05, 0.035 * k, 0.02)), m.clone().add(V(s * 0.085, 0.06 * k, 0.05))];   // боковой сучок
      hparts.push(...horn(tw, 0.01, 0x5b4630, seed + 3 * s));
      if (rnd() < 0.7) { const lf = leaf(0.06, 0.035, 0x6aa64b, seed + s); hparts.push(xf(lf, { p: tw[2].toArray(), r: [0.3, 0, -s * 0.9] })); }
    } else {
      const pts = [b, b.clone().add(V(s * 0.04, 0.05 * k, -0.03)), b.clone().add(V(s * 0.07, 0.07 * k, -0.09)), b.clone().add(V(s * 0.08, 0.04 * k, -0.15)), b.clone().add(V(s * 0.075, -0.01 * k, -0.17))];
      hparts.push(...horn(pts, 0.026, 0x8b94a0, seed + s, 6));
      for (let i = 0; i < 3; i++) { const p = pts[1 + (i % 3)]; hparts.push(paint(xf(sph(0.009, 5, 3), { p: [p.x + s * 0.012, p.y + 0.01, p.z], s: [1, 0.6, 1] }), 0xd9d3c0)); }   // ракушки
    }
  }
  head.add(M(merge(hparts)));

  // макушка и плечи: у лесных - листья и мох, у водяных - свисающая тина и ряска
  const lp = [];
  if (!W) {
    for (let i = 0, n = 3 + Math.floor(rnd() * 3); i < n; i++) {   // пучок листьев на макушке
      const a = R(-1.2, 1.2), hex = [0x6aa64b, 0x7fb24f, 0x568f3e][i % 3];
      lp.push(xf(leaf(R(0.07, 0.1), R(0.04, 0.055), hex, seed + i), { p: at([Math.sin(a) * 0.05, 2.045, Math.cos(a) * 0.04 - 0.03], h0).toArray(), r: [R(-0.5, -0.1), a, R(-0.6, 0.6)] }));
    }
    head.add(M(merge(lp)));
    const cp = [[], []], side = rnd() < 0.5 ? -1 : 1;
    for (let i = 0, n = 4 + Math.floor(rnd() * 3); i < n; i++) {   // листья на одном плече, иногда на обоих
      const s = i < 4 || rnd() < 0.4 ? side : -side, hex = [0x6aa64b, 0x7fb24f, 0x568f3e, 0x8a9a3c][i % 4];
      cp[sideOf(s)].push(xf(leaf(R(0.08, 0.12), R(0.05, 0.07), hex, seed + 9 + i), { p: at([s * R(0.15, 0.24), 1.655, R(-0.07, 0.03)], c0).toArray(), r: [R(-1.3, -0.6), R(-1, 1), s * R(0.2, 0.9)] }));
    }
    cp[sideOf(side)].push(paint(xf(sph(1, 6, 4), { p: at([side * 0.2, 1.655, -0.02], c0).toArray(), s: [0.07, 0.022, 0.06] }), 0x4d7a35, rough(1, seed)));   // мох под листьями
    cp.forEach((parts, i) => { if (parts.length) shoulders[i].add(M(merge(parts))); });
  } else {
    for (let i = 0, n = 2 + Math.floor(rnd() * 2); i < n; i++) {   // тина с макушки на затылок
      const p = at([R(-0.06, 0.06), 2.05, R(-0.08, -0.02)], h0);
      lp.push(...weed(R(0.16, 0.3), [0x4f9a52, 0x5d8f43][i % 2], seed + i, 1).map((g) => xf(g, { p: p.toArray(), r: [-0.5, 0, 0] })));
    }
    head.add(M(merge(lp)));
    const cp = [], sp = [[], []];
    for (const s of [-1, 1]) for (let i = 0, n = 2 + Math.floor(rnd() * 3); i < n; i++) {   // пряди тины с плеч
      const p = at([s * R(0.13, 0.24), 1.66, R(-0.06, 0.05)], c0);
      sp[sideOf(s)].push(...weed(R(0.22, 0.42), [0x4f9a52, 0x5d8f43, 0x3f7f4a][i % 3], seed + 5 * s + i, 1.5).map((g) => xf(g, { p: p.toArray() })));
    }
    sp.forEach((parts, i) => shoulders[i].add(M(merge(parts))));
    for (let i = 0; i < 6; i++) cp.push(paint(xf(sph(0.012, 4, 2), { p: at([R(-0.18, 0.18), 1.62 - R(0, 0.25), 0.1 + R(0, 0.02)], c0).toArray(), s: [1, 0.35, 1] }), 0x7cc04f));   // ряска на груди
    chest.add(M(merge(cp)));
  }
  head.position.copy(h0); chest.position.copy(c0); shoulders.forEach((g) => g.position.copy(c0));   // для показа на неподвижной сетке; на скелете - attachChudik2Dress
  return { head, chest, shoulders, glows, update(t) { const k = 1 + 0.3 * Math.sin(t * 6 + seed); glows.forEach((e) => e.scale.set(1.25 * k, 0.8 * k, 0.6 * k)); } };
}

// Повесить наряд на кости чудика со скелетом (assets/anim/chudik.glb, после SkeletonUtils.clone).
// k - масштаб из единиц сетки chudik2 в единицы файла (gltf.scene.userData.anim.scale).
// Как: детали заданы в пространстве сетки относительно точки ANCHOR. В позе привязки (bind pose) кость i стоит в мире сетки
// по матрице inverse(boneInverses[i]); значит, в локальном пространстве кости деталь стоит по матрице
//   boneInverses[i] * bindMatrix * Scale(k) * Translate(ANCHOR)
// (bindMatrix - где была сетка при привязке, Scale(k) - запечённый масштаб файла). Эту матрицу раскладываем в position/quaternion/scale
// группы и делаем группу ребёнком кости - дальше она едет с костью сама, в любом клипе. Масштаб кости (голова побольше) тоже на неё действует.
const _m = new THREE.Matrix4(), _s = new THREE.Matrix4(), _t = new THREE.Matrix4();
export function attachChudik2Dress(dress, skinned, k = 1) {
  const sk = skinned.skeleton, byName = (n) => sk.bones.findIndex((b) => b.name === n);
  const put = (grp, bone, anchor) => {
    const i = byName(bone); if (i < 0 || !grp) return;
    _m.copy(sk.boneInverses[i]).multiply(skinned.bindMatrix).multiply(_s.makeScale(k, k, k)).multiply(_t.makeTranslation(anchor.x, anchor.y, anchor.z));
    _m.decompose(grp.position, grp.quaternion, grp.scale);
    sk.bones[i].add(grp);
  };
  put(dress.head, 'mixamorigHead', ANCHOR.head);
  put(dress.chest, 'mixamorigSpine2', ANCHOR.chest);
  put(dress.shoulders?.[0], 'mixamorigLeftShoulder', ANCHOR.chest);
  put(dress.shoulders?.[1], 'mixamorigRightShoulder', ANCHOR.chest);
  return dress;
}
