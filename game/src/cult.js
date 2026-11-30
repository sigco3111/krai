// Выбор пути. Когда подняты все три земли, вождь спрашивает, кому поклонится племя.
// От ответа зависит облик деревни и судьба двух других святынь: одну перестраивают под себя, другую теряют.
// Каждая ветка - лёгкий слой поверх общих хижин: свои детали, свой свет, свой звук.
import * as THREE from 'three';
import { height, clamp, SHRINES_ON } from './terrain.js';
import { paint, xf, merge, cyl, sph, tube, V, easeOutElastic, easeInOut, mulberry32 } from './util.js';
import { rockGeo, matRock } from './rocks.js';
import { matGlowCyan, matGlowPink } from './regions.js';
import { matVC, makeHut } from './village.js';
import { crown, matLeaf, depthLeaf, treeObject } from './veg.js';

const rnd = mulberry32(4242), R = (a, b) => a + (b - a) * rnd(), rr = (a, b) => a + (b - a) * Math.random();
export const PATHS_OF = {
  steam: { region: 0, name: '증기의 길', place: '샘', vow: '대지의 열을 길들여라. 가마솥, 구리, 기계.', fate: '돌은 천문대가 됩니다. 나무는 베어 그 자리에서 숯을 굽습니다. 매머드에게는 갑옷을 입힙니다.' },
  spirit: { region: 2, name: '영혼의 길', place: '나무', vow: '숲의 소리를 들어라. 불, 마법, 말하는 짐승.', fate: '샘은 성스러운 연못이 됩니다. 돌의 원에서는 음악과 함께 장이 열립니다. 매머드는 성스러운 수호자가 됩니다.' },
  stone: { region: 1, name: '조상의 길', place: '돌', vow: '기억하고 오래도록 지어라. 기념비, 깃발, 단결.', fate: '나무는 베고 영혼은 쫓아내며 그 자리에 족장의 집을 세웁니다. 샘은 공동 목욕탕이 됩니다. 매머드는 안장을 얹어 길들입니다.' },
};
// материалы веток. Каждый с первого кадра есть в сцене на крошечной заглушке, поэтому шейдеры уже собраны к моменту выбора
const matMetal = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.75, roughness: 0.36, envMapIntensity: 1.0 });
const matCloth = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9, envMapIntensity: 0.3 });
const matAmber = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(3.2, 1.7, 0.35) });
const COPPER = 0xc0622a, BRASS = 0xc9a04a, IRON = 0x4a4744, BONE = 0xece4cf, STONE = 0x77726a;
const boulders = [rockGeo(301, 4, { moss: 0.35 }), rockGeo(302, 4, { squash: 0.8, moss: 0.2, tone: 0x8a857b })];
const coal = [rockGeo(321, 3, { moss: 0, tone: 0x1d1b19 }), rockGeo(322, 3, { squash: 0.8, moss: 0, tone: 0x26231f })];
const tall = [rockGeo(311, 6, { squash: 1.0, rough: 0.24, moss: 0.3, tone: 0x5f5b55 }), rockGeo(312, 6, { squash: 1.0, rough: 0.2, moss: 0.45, tone: 0x57534e })];

// Этап "люди и груз": избы и жители деревни больше не появляются сами, их строит и нанимает игрок (econ.js).
// Сценарии путей рассчитаны на готовую деревню (избы, вождь, 26 жителей, которых можно позвать к святыням) и на ней
// ломаются: вождь не появляется, жителей экономики сценарии отвлекали бы от работы. Выключены флагом: выбор пути
// (в том числе из старого сохранения) ничего не делает. Код сценариев не тронут - вернуть: PATHS_ON = true.
const PATHS_ON = false;
export function createCult(ctx) {
  const { world, life, regions } = ctx, { audio, fx } = life, regs = regions.regs;
  const M = (geo, mat = matVC) => { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; return m; };
  const rock = (k, sx, sy, sz, tallOne) => { const m = M((tallOne ? tall : boulders)[k % 2], matRock); m.scale.set(sx, sy, sz); m.rotation.y = R(0, 6.28); return m; };
  const onG = (o, x, z, dy = 0) => { o.position.set(x, height(x, z) + dy, z); return o; };
  { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.01, 0, 0, 0, 0.01, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(9).fill(1), 3));
    for (const m of [matMetal, matCloth, matAmber]) { const d = new THREE.Mesh(g, m); d.position.set(0, -1, 0); d.frustumCulled = false; world.add(d); } }

  // ---------- расписание: что и когда происходит после выбора ----------
  const jobs = [], spin = [];
  let T = 0, state = 'idle', chosen = null, askT = -1, tour = true;
  let shift = 0; // сдвиг расписания: ветке, где событий больше, нужно больше времени
  const at = (t0, dur, fn, start) => jobs.push({ t0: t0 + shift, dur, fn, start, on: false });
  const sfx = (name, o, k) => audio.at(name, o.position ? o.position.x : o.x, o.position ? o.position.z : o.z, k);
  function pop(o, t0, sound = 'build') {
    const s0 = o.scale.clone(); o.scale.setScalar(0.0001); if (!o.parent) world.add(o);
    at(t0, 0.9, (k) => o.scale.copy(s0).multiplyScalar(Math.max(0.0001, easeOutElastic(k))), () => { if (sound) { const p = o.getWorldPosition(new THREE.Vector3()); audio.at(sound, p.x, p.z); } });
    return o;
  }
  const shrink = (o, t0, dur = 0.7) => { const s0 = o.scale.clone(); at(t0, dur, (k) => o.scale.copy(s0).multiplyScalar(Math.max(0.0001, 1 - easeInOut(k)))); };
  const later = (t0, fn) => at(t0, 0, null, () => spin.push(fn));
  const look = (t0, x, z, d, dur = 1.6) => at(t0, 0, null, () => { if (tour) ctx.flyTo(x, z, d, dur); });
  const dust = (x, z, n = 8, y = 0.2) => { for (let i = 0; i < n; i++) fx.soft.emit({ x: x + rr(-0.5, 0.5), y: height(x, z) + y, z: z + rr(-0.5, 0.5), vx: rr(-0.5, 0.5), vy: rr(0.2, 0.7), vz: rr(-0.5, 0.5), life: rr(1, 2), s0: 0.2, s1: 0.8, a: 0.35, r: 0.62, g: 0.56, b: 0.46, drag: 1.3, fadeIn: 0.1 }); };
  const glowOf = (r, t0, to, dur = 2) => { const from = r.glowK === undefined ? 1 : r.glowK; at(t0, dur, (k) => { r.glowK = from + (to - from) * k; }); };
  // перекрасить крону: цвета вершин плавно уходят к новому тону
  function recolor(mesh, t0, dur, tone) {
    const a = mesh.geometry.attributes.color, src = a.array.slice();
    at(t0, dur, (k) => { for (let i = 0; i < a.count; i++) { const l = (src[i * 3] + src[i * 3 + 1] + src[i * 3 + 2]) / 3; a.array[i * 3] = src[i * 3] + (tone[0] * l - src[i * 3]) * k; a.array[i * 3 + 1] = src[i * 3 + 1] + (tone[1] * l - src[i * 3 + 1]) * k; a.array[i * 3 + 2] = src[i * 3 + 2] + (tone[2] * l - src[i * 3 + 2]) * k; } a.needsUpdate = true; });
  }
  const hutWorld = (h, lx, ly, lz) => { const c = Math.cos(h.rot), s = Math.sin(h.rot); return [h.x + (lx * c + lz * s) * h.s, height(h.x, h.z) + ly * h.s, h.z + (-lx * s + lz * c) * h.s]; };
  const hutGroup = (h) => { const g = new THREE.Group(); onG(g, h.x, h.z); g.rotation.y = h.rot; g.scale.setScalar(h.s); return g; };
  const gear = (r, col = BRASS) => { const parts = [paint(cyl(r, r, 0.04, 16), col), paint(cyl(r * 0.3, r * 0.3, 0.07, 8), IRON)]; for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; parts.push(paint(xf(new THREE.BoxGeometry(r * 0.34, 0.04, r * 0.3), { p: [Math.cos(a) * r * 1.08, 0, Math.sin(a) * r * 1.08], r: [0, -a, 0] }), col)); } return M(merge(parts), matMetal); };
  const pathPts = (pts, step) => { const out = []; for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / step)); for (let k = 0; k < n; k++) out.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]); } out.push(pts[pts.length - 1]); return out; };

  // ================= ПУТЬ ПАРА =================
  function engine(scale = 1) { // котёл с трубой и маховиком
    const g = new THREE.Group();
    g.add(M(merge([paint(xf(cyl(0.5, 0.56, 0.14, 14), { p: [0, 0.07, 0] }), STONE)])));
    g.add(M(merge([paint(xf(cyl(0.3, 0.32, 0.66, 16), { p: [0, 0.47, 0] }), COPPER), paint(xf(sph(0.3, 16, 10), { p: [0, 0.8, 0], s: [1, 0.55, 1] }), COPPER),
      paint(xf(new THREE.TorusGeometry(0.315, 0.022, 6, 20), { p: [0, 0.3, 0], r: [Math.PI / 2, 0, 0] }), BRASS), paint(xf(new THREE.TorusGeometry(0.31, 0.022, 6, 20), { p: [0, 0.66, 0], r: [Math.PI / 2, 0, 0] }), BRASS),
      paint(tube([V(0.1, 0.9, -0.1), V(0.14, 1.4, -0.14), V(0.14, 1.95, -0.14)], 0.065, 8, 6), COPPER), paint(xf(cyl(0.1, 0.085, 0.07, 10), { p: [0.14, 1.97, -0.14] }), BRASS),
      paint(xf(cyl(0.03, 0.03, 0.34, 6), { p: [0.4, 0.5, 0], r: [0, 0, Math.PI / 2] }), IRON)]), matMetal));
    const holder = new THREE.Group(); holder.position.set(0.58, 0.5, 0); holder.rotation.z = Math.PI / 2; g.add(holder);
    const wheel = M(merge([paint(new THREE.TorusGeometry(0.3, 0.035, 6, 20).rotateX(Math.PI / 2), BRASS), ...[0, 1, 2].map((i) => paint(xf(new THREE.BoxGeometry(0.58, 0.03, 0.035), { r: [0, i * 1.047, 0] }), IRON))]), matMetal); holder.add(wheel);
    const eye = new THREE.Mesh(sph(0.05, 8, 6), matAmber); eye.position.set(0, 0.5, 0.31); g.add(eye);
    g.scale.setScalar(scale); spin.push((dt) => { wheel.rotation.y += dt * 3.2; });
    return g;
  }
  function steamHut(h, i, t0) {
    const g = hutGroup(h);
    g.add(M(merge([paint(tube([V(-0.26, 0.9, -0.2), V(-0.32, 1.3, -0.26), V(-0.33, 1.78, -0.27)], 0.06, 8, 5), COPPER), paint(xf(cyl(0.09, 0.075, 0.06, 10), { p: [-0.33, 1.8, -0.27] }), BRASS),
      paint(xf(new THREE.TorusGeometry(0.5, 0.024, 6, 28), { p: [0, 0.62, 0], r: [Math.PI / 2, 0, 0] }), BRASS)]), matMetal));
    const holder = new THREE.Group(); holder.position.set(0.6, 0.5, -0.05); holder.rotation.z = Math.PI / 2; g.add(holder);
    const gr = gear(0.17); holder.add(gr); const gr2 = gear(0.1, COPPER); gr2.position.set(0.02, 0, 0.27); holder.add(gr2);
    const lamp = new THREE.Mesh(sph(0.05, 8, 6), matAmber); lamp.position.set(0, 0.78, 0.6); g.add(lamp);
    pop(g, t0); const top = hutWorld(h, -0.33, 1.86, -0.27), dir = i % 2 ? 1 : -1;
    spin.push((dt) => { gr.rotation.y += dt * 1.6 * dir; gr2.rotation.y -= dt * 2.7 * dir; }); later(t0 + 0.6, (dt) => { if (Math.random() < dt * 1.6) fx.steam(top[0], top[1], top[2], 0.12); });
  }
  function buildSteam() {
    const r0 = regs[0], r1 = regs[1], r2 = regs[2];
    // источники: насосная станция
    look(0.3, r0.x, r0.z, 14);
    const st = onG(engine(1.25), r0.x - 2.5, r0.z + 2.0); st.rotation.y = 0.8; pop(st, 1.2);
    r0.pools.forEach((p, i) => { const cap = M(merge([paint(new THREE.TorusGeometry(p.r * 1.06, 0.035, 6, 28).rotateX(Math.PI / 2), BRASS)]), matMetal); cap.position.set(p.x, p.y + 0.03, p.z); pop(cap, 1.8 + i * 0.35); });
    at(1.2, 0, null, () => { r0.light.color.set(0xffc27a); }); glowOf(r0, 1.2, 1.5);
    later(2.0, (dt) => { if (Math.random() < dt * 5) fx.steam(st.position.x + 0.2, st.position.y + 2.5, st.position.z - 0.2, 0.2); });
    // камни: обсерватория с кольцами
    look(5.4, r1.x, r1.z, 13);
    const ob = onG(new THREE.Group(), r1.x, r1.z, 0.45), rings = [1.25, 1.02, 0.8].map((rad, i) => { const m = M(paint(new THREE.TorusGeometry(rad, 0.04, 6, 40), i === 1 ? COPPER : BRASS), matMetal); m.rotation.set(i * 0.9, i * 0.6, 0); return m; });
    const cage = new THREE.Group(); cage.position.y = 2.1; rings.forEach((m) => cage.add(m)); ob.add(cage);
    ob.add(M(merge([0, 1, 2].map((i) => paint(tube([V(Math.cos(i * 2.094) * 0.8, -0.4, Math.sin(i * 2.094) * 0.8), V(Math.cos(i * 2.094) * 0.4, 1.0, Math.sin(i * 2.094) * 0.4), V(0, 2.1, 0)], 0.035, 6, 8), BRASS))), matMetal));
    pop(ob, 6.2); spin.push((dt) => { rings[0].rotation.y += dt * 0.5; rings[1].rotation.x += dt * 0.7; rings[2].rotation.z += dt * 0.9; });
    at(6.2, 1.5, (k) => { r1.runes.color.setRGB(0.6 + 2.6 * k, 2.4 - 0.7 * k, 3.0 - 2.6 * k); r1.crystalY = cy1 + 1.2 * easeInOut(k); }, () => { r1.crystal.material = matAmber; r1.light.color.set(0xffb060); }); const cy1 = r1.crystalY;
    // древо срубают: на пне кузня, вокруг угольные кучи и шурф
    look(10.6, r2.x, r2.z, 15);
    fell(r2, 11.0);
    // деревня: трубы, шестерни, котёл на месте тотема, паропровод от источников
    look(16.2, 1.5, 0.3, 19, 2.0);
    shrink(life.totem.group, 17); const en = onG(engine(1.1), life.totemAt.x, life.totemAt.z); en.rotation.y = 0.8; pop(en, 17.6);
    later(18.3, (dt) => { if (Math.random() < dt * 4) fx.steam(en.position.x + 0.15, en.position.y + 2.2, en.position.z - 0.15, 0.18); });
    life.huts.filter((h) => h.built).forEach((h, i) => steamHut(h, i, 18.4 + i * 0.5));
    const route = pathPts([[st.position.x + 0.3, st.position.z], [11.6, -1.7], [7.2, 0.5], [6.3, 0.4]], 1.15);
    route.slice(0, -1).forEach(([ax, az], i) => {
      const [bx, bz] = route[i + 1], ay = Math.max(height(ax, az), 0.1) + 0.55, by = Math.max(height(bx, bz), 0.1) + 0.55, len = Math.hypot(bx - ax, by - ay, bz - az);
      const g = new THREE.Group(), p = M(paint(cyl(0.06, 0.06, len, 8), COPPER), matMetal); p.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2); p.quaternion.setFromUnitVectors(V(0, 1, 0), V(bx - ax, by - ay, bz - az).normalize());
      const post = M(merge([paint(xf(cyl(0.035, 0.045, ay - height(ax, az) + 0.1, 6), { p: [ax, (ay + height(ax, az)) / 2 - 0.05, az] }), IRON), paint(xf(new THREE.TorusGeometry(0.075, 0.02, 5, 10), { p: [ax, ay, az], r: [0, Math.atan2(bx - ax, bz - az), 0] }), BRASS)]), matMetal);
      g.add(p, post); world.add(g); g.scale.setScalar(0.0001); at(18.0 + (route.length - 2 - i) * 0.22, 0.5, (k) => g.scale.setScalar(Math.max(0.0001, easeOutElastic(k))), () => audio.at('tink', ax, az));
    });
    const tank = onG(new THREE.Group(), 6.3, 0.4);
    tank.add(M(merge([paint(xf(cyl(0.42, 0.42, 0.55, 14), { p: [0, 1.2, 0] }), COPPER), paint(xf(new THREE.ConeGeometry(0.48, 0.3, 14), { p: [0, 1.62, 0] }), BRASS), paint(xf(new THREE.TorusGeometry(0.43, 0.022, 6, 22), { p: [0, 1.05, 0], r: [Math.PI / 2, 0, 0] }), BRASS),
      ...[0, 1, 2, 3].map((i) => paint(xf(cyl(0.035, 0.04, 0.95, 6), { p: [Math.cos(i * 1.57 + 0.78) * 0.3, 0.47, Math.sin(i * 1.57 + 0.78) * 0.3] }), IRON))]), matMetal));
    pop(tank, 17.8);
    at(19, 0, null, () => { life.addSpot({ type: 'work', anim: 'forge', x: life.totemAt.x + 0.75, z: life.totemAt.z + 0.55, r: 0.15, fx: life.totemAt.x, fz: life.totemAt.z, w: 3 }); life.hutSmoke = false; life.removeSpots('tree'); });
  }

  // древо падает под топорами. Остаётся пень, на нём наковальня; рядом жгут уголь и роют шурф
  // ---------- мамонты: у каждого пути своя судьба стада ----------
  // Снаряжение собирается в координатах самого мамонта и вешается на его кости: спина, голова, ноги.
  // Поэтому оно качается и встаёт на дыбы вместе со зверем.
  const BONE_AT = { body: [0, 0, 0], head: [0, 0.82, 0.5] };
  const hang = (bone, at, mesh, t0, snd = null) => { mesh.position.set(-at[0], -at[1], -at[2]); const g = new THREE.Group(); g.add(mesh); bone.add(g); pop(g, t0, snd); return g; };
  // попона или броня: половина трубы, лежащая на спине
  const shell = (col, z0, z1, rx = 0.385, ry = 0.41, wrap = 0.5) => paint(new THREE.CylinderGeometry(1, 1, 1, 18, 1, true, Math.PI / 2 - wrap, Math.PI + wrap * 2).rotateX(Math.PI / 2).scale(rx, ry, z1 - z0).translate(0, 0.68, (z0 + z1) / 2), col);
  const TUSK = (s) => [V(s * 0.1, 0.7, 0.64), V(s * 0.19, 0.4, 0.84), V(s * 0.17, 0.32, 1.16), V(s * 0.05, 0.52, 1.36)];
  function herdOf(key, t0) {
    const H = life.herd, mam = H.mam, baby = H.baby, pondUp = regions.byKey.pond.state >= 2;
    if (pondUp) look(t0, life.pond.x, life.pond.z + 0.4, 12.5, 1.6);
    at(t0 + 0.9, 0, null, () => { H.set(key); if (pondUp) { audio.at('trumpet', H.at.x, H.at.z); audio.at(key === 'steam' ? 'tink' : key === 'spirit' ? 'flute' : 'horn', H.at.x, H.at.z); } });
    const T = t0 + 1.0;
    if (key === 'stone') {
      // ездовой боевой мамонт: попона, знамя на шесте, венец из перьев, как у тотема
      hang(mam.body, BONE_AT.body, M(merge([shell(0x9c2f22, -0.44, 0.1), shell(0xe2b23a, -0.47, -0.42, 0.392, 0.417), shell(0xe2b23a, 0.08, 0.13, 0.392, 0.417), shell(0x2f6b63, -0.2, -0.14, 0.39, 0.415)]), matCloth), T, 'build');
      hang(mam.body, BONE_AT.body, M(merge([paint(tube([V(0, 1.0, -0.4), V(0, 1.5, -0.42), V(0, 1.95, -0.4)], 0.014, 5, 4), 0x5a3f28), paint(sph(0.03, 6, 5).translate(0, 1.97, -0.4), BONE)])), T + 0.3);
      { const fl = new THREE.PlaneGeometry(0.34, 0.2, 6, 1), p = fl.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 14) * 0.02); fl.rotateY(Math.PI / 2).translate(0, 1.82, -0.58);
        hang(mam.body, BONE_AT.body, M(merge([paint(fl, 0xc23a24), paint(new THREE.PlaneGeometry(0.34, 0.05).rotateY(Math.PI / 2).translate(0.002, 1.82, -0.58), 0xe2b23a)]), matCloth), T + 0.5); }
      { const fs = []; for (let k = 0; k < 9; k++) { const a = -1.15 + k / 8 * 2.3, len = 0.24 - Math.abs(a) * 0.05;
          fs.push(paint(new THREE.ConeGeometry(0.03, len, 4).scale(1, 1, 0.25).translate(0, len / 2, 0).rotateX(-0.25).rotateZ(-a).translate(Math.sin(a) * 0.15, 1.1 + Math.cos(a) * 0.06, 0.5), 0xf3efe3));
          fs.push(paint(new THREE.ConeGeometry(0.018, len * 0.38, 4).scale(1, 1, 0.3).translate(0, len * 0.83, 0).rotateX(-0.25).rotateZ(-a).translate(Math.sin(a) * 0.15, 1.1 + Math.cos(a) * 0.06, 0.502), 0xc23a24)); }
        fs.push(paint(tube([V(-0.17, 1.03, 0.52), V(0, 1.16, 0.56), V(0.17, 1.03, 0.52)], 0.016, 5, 8), 0xe2b23a));
        for (const sd of [-1, 1]) for (const q of [0, 1]) { const c = TUSK(sd)[1].clone().lerp(TUSK(sd)[2], q * 0.3); fs.push(paint(new THREE.TorusGeometry(0.036 - q * 0.004, 0.011, 5, 10).rotateX(0.5).translate(c.x, c.y, c.z), q ? 0xe2b23a : 0xc23a24)); }
        hang(mam.head, BONE_AT.head, M(merge(fs), matCloth), T + 0.7, 'build'); }
      hang(baby.body, BONE_AT.body, M(merge([shell(0x9c2f22, -0.3, 0.05), shell(0xe2b23a, -0.33, -0.28, 0.392, 0.417)]), matCloth), T + 1.0);
    } else if (key === 'steam') {
      // мамонт-танк: клёпаная броня, башня с пушкой на спине, труба с паром, латы на ногах, колпаки на бивнях
      const band = (z) => shell(BRASS, z - 0.018, z + 0.018, 0.4, 0.425, 0.62);
      hang(mam.body, BONE_AT.body, M(merge([shell(IRON, -0.5, 0.16, 0.39, 0.415, 0.62), band(-0.49), band(-0.17), band(0.15),
        ...[-1, 1].map((sd) => paint(new THREE.BoxGeometry(0.03, 0.26, 0.62).translate(sd * 0.385, 0.5, -0.17), 0x3d3a37))]), matMetal), T, 'build');
      hang(mam.body, BONE_AT.body, M(merge([paint(cyl(0.2, 0.23, 0.2, 12).translate(0, 1.14, -0.14), IRON), paint(cyl(0.215, 0.215, 0.035, 12).translate(0, 1.24, -0.14), BRASS),
        paint(cyl(0.032, 0.04, 0.52, 8).rotateX(Math.PI / 2 - 0.16).translate(0, 1.22, 0.26), 0x2f2c2a), paint(cyl(0.05, 0.05, 0.05, 8).rotateX(Math.PI / 2 - 0.16).translate(0, 1.26, 0.5), BRASS),
        paint(cyl(0.035, 0.045, 0.34, 7).translate(-0.15, 1.3, -0.4), COPPER), paint(cyl(0.05, 0.04, 0.05, 7).translate(-0.15, 1.48, -0.4), IRON)]), matMetal), T + 0.4, 'tink');
      { const hp = [paint(new THREE.SphereGeometry(0.205, 12, 6, 0, 6.283, 0, 1.15).scale(1, 0.8, 1).rotateX(0.55).translate(0, 0.93, 0.6), IRON), paint(new THREE.ConeGeometry(0.035, 0.14, 6).rotateX(1.1).translate(0, 1.0, 0.79), BRASS)];
        for (const sd of [-1, 1]) { const tk = TUSK(sd); hp.push(paint(new THREE.ConeGeometry(0.03, 0.16, 7).rotateX(0.55).translate(tk[3].x, tk[3].y + 0.03, tk[3].z + 0.03), BRASS), paint(tube([tk[2].clone().add(V(0, -0.01, -0.05)), tk[2].clone().add(V(0, 0.01, 0.05))], 0.045, 8, 2), IRON)); }
        hang(mam.head, BONE_AT.head, M(merge(hp), matMetal), T + 0.7, 'tink'); }
      mam.legs.forEach((l, i) => { const [x, z] = [[-0.2, 0.3], [0.2, 0.3], [-0.2, -0.3], [0.2, -0.3]][i];
        hang(l.a, [x, 0.52, z], M(merge([paint(new THREE.CylinderGeometry(0.125, 0.11, 0.24, 10, 1, true).translate(x, 0.42, z), IRON), paint(new THREE.CylinderGeometry(0.132, 0.132, 0.03, 10, 1, true).translate(x, 0.53, z), BRASS)]), matMetal), T + 0.9 + i * 0.08); });
      hang(baby.body, BONE_AT.body, M(merge([shell(IRON, -0.36, 0.1, 0.39, 0.415), band(-0.35), band(0.09)]), matMetal), T + 1.2);
      // пар из трубы: место считается по самой трубе, она едет вместе с мамонтом
      const pipe = new THREE.Object3D(); pipe.position.set(-0.15, 1.52, -0.4); mam.body.add(pipe); const wp = new THREE.Vector3();
      later(T + 1.2, (dt) => { if (regions.byKey.pond.state < 3 || Math.random() > dt * 5) return; pipe.getWorldPosition(wp); fx.steam(wp.x, wp.y, wp.z, 0.1); });
    } else {
      // священные хранители: венки и гирлянды, светящиеся знаки на боках, огни на бивнях, вокруг вьются духи
      const fl = [], HUES = [0xf2a7c8, 0xffffff, 0xf7d94c, 0xb69cf0];
      for (const z of [0.04, -0.34]) for (let k = 0; k < 15; k++) { const a = -1.5 + k / 14 * 3.0; fl.push(paint(sph(0.04, 6, 5).translate(Math.sin(a) * 0.385, 0.68 + Math.cos(a) * 0.42, z + Math.sin(k * 1.7) * 0.015), k % 3 === 1 ? 0x4f8f3a : HUES[k % 4])); }
      hang(mam.body, BONE_AT.body, M(merge(fl)), T, 'leaves');
      { const cr = []; for (let k = 0; k < 12; k++) { const a = k / 12 * 6.283; cr.push(paint(sph(0.034, 6, 5).translate(Math.sin(a) * 0.15, 1.13 + Math.cos(a * 2) * 0.01, 0.5 + Math.cos(a) * 0.14), k % 3 === 1 ? 0x4f8f3a : HUES[k % 4])); }
        hang(mam.head, BONE_AT.head, M(merge(cr)), T + 0.4); }
      { const cy = [], pk = []; for (const sd of [-1, 1]) { for (let k = 0; k < 11; k++) { const a = k * 0.72, rad = 0.035 + k * 0.016, dy = Math.sin(a) * rad, dz = Math.cos(a) * rad - 0.12;
            const x = 0.33 * Math.sqrt(Math.max(0.05, 1 - (dy / 0.36) ** 2 - (dz / 0.56) ** 2)) + 0.045; (k % 3 ? cy : pk).push(sph(0.02 + (k % 2) * 0.006, 6, 5).translate(sd * x, 0.7 + dy, dz)); } }
        const g = new THREE.Group(); g.add(new THREE.Mesh(merge(cy), matGlowCyan), new THREE.Mesh(merge(pk), matGlowPink)); hang(mam.body, BONE_AT.body, g, T + 0.7, 'flute'); }
      { const cy = [], pk = [new THREE.OctahedronGeometry(0.05, 0).scale(1, 1.5, 1).translate(0, 0.98, 0.75)]; for (const sd of [-1, 1]) { const tk = TUSK(sd); cy.push(sph(0.03, 6, 5).translate(tk[3].x, tk[3].y + 0.02, tk[3].z), sph(0.022, 6, 5).translate(tk[2].x, tk[2].y - 0.045, tk[2].z)); pk.push(sph(0.022, 6, 5).translate(tk[1].x + sd * 0.03, tk[1].y, tk[1].z)); }
        const g = new THREE.Group(); g.add(new THREE.Mesh(merge(cy), matGlowCyan), new THREE.Mesh(merge(pk), matGlowPink)); hang(mam.head, BONE_AT.head, g, T + 1.0); }
      { const bl = []; for (let k = 0; k < 11; k++) { const a = -1.4 + k / 10 * 2.8; bl.push(paint(sph(0.045, 6, 5).translate(Math.sin(a) * 0.385, 0.68 + Math.cos(a) * 0.42, -0.1), k % 3 === 1 ? 0x4f8f3a : HUES[k % 4])); } hang(baby.body, BONE_AT.body, M(merge(bl)), T + 1.2); }
      // духи вьются вокруг хранителей, а люди приходят к водопою на поклон
      later(T + 1.4, (dt) => { if (regions.byKey.pond.state < 3 || Math.random() > dt * 7) return; const a = Math.random() * 6.283, pink = Math.random() < 0.5, y = mam.root.position.y;
        fx.glow.emit({ x: H.at.x + Math.cos(a) * 0.75, y: y + rr(0.3, 1.5), z: H.at.z + Math.sin(a) * 0.75, vx: -Math.sin(a) * 0.45, vy: rr(0.1, 0.35), vz: Math.cos(a) * 0.45, life: rr(1.2, 2.2), s0: rr(0.05, 0.1), s1: 0.01, a: 1, r: pink ? 3.0 : 0.6, g: pink ? 1.0 : 2.4, b: pink ? 2.4 : 3.0, fadeIn: 0.15 }); });
      at(T + 1.4, 0, null, () => { life.addSpot({ type: 'tree', x: life.pond.x + 3.9, z: life.pond.z + 0.3, r: 1.0, fx: life.pond.x, fz: life.pond.z, w: 6 }); if (pondUp) life.sendTo('tree', 5); });
    }
    return pondUp ? 5.4 : 0.4;
  }

  // древо валят: общий кусок для пути пара и пути предков
  function topple(r2, t0) {
    const tr = r2.tree;
    for (let i = 0; i < 6; i++) at(t0 + i * 0.3, 0, null, () => { audio.at('chop', r2.x + 0.5, r2.z); dust(r2.x + 0.5, r2.z, 2, 0.3); });
    at(t0, 0, null, () => { life.live.petals = null; life.live.wisps = life.live.wisps.filter((w) => w.x !== r2.x); life.stag.leave = true; life.removeSpots('tree'); r2.blossoms = null; });
    at(t0 + 1.9, 1.5, (k) => { tr.rotation.z = -1.42 * k * k * k; r2.bloomK = 1 - k; }, () => audio.at('leaves', r2.x, r2.z));
    at(t0 + 3.4, 0, null, () => { audio.at('crumble', r2.x + 3, r2.z); dust(r2.x + 2.5, r2.z, 14, 0.4); dust(r2.x + 4, r2.z, 10, 0.4); r2.bead.visible = false; });
    shrink(tr, t0 + 4.2, 1.2); r2.mush.forEach((m, i) => shrink(m, t0 + 0.5 + i * 0.1)); glowOf(r2, t0, 0, 3);
  }
  function fell(r2, t0) {
    const y0 = height(r2.x, r2.z); topple(r2, t0);
    // пень с годовыми кольцами и наковальней
    const stump = onG(new THREE.Group(), r2.x, r2.z, -0.05), roots = [];
    for (let k = 0; k < 8; k++) { const a = k / 8 * 6.28 + 0.2, L = R(0.9, 1.5); roots.push(paint(tube([V(Math.cos(a) * 0.3, 0.45, Math.sin(a) * 0.3), V(Math.cos(a) * L * 0.5, 0.18, Math.sin(a) * L * 0.5), V(Math.cos(a) * L, -0.06, Math.sin(a) * L)], (t) => 0.2 * (1 - t * 0.8), 6, 6), 0x5b4632)); }
    stump.add(M(merge([paint(xf(cyl(0.5, 0.56, 0.62, 16), { p: [0, 0.31, 0] }), 0x5b4632), paint(xf(cyl(0.49, 0.49, 0.02, 20), { p: [0, 0.625, 0] }), 0xd9b98a, (c, x, y, z) => { if (Math.sin(Math.hypot(x, z) * 70) > 0.55) c.set(0xb08a5a); }), ...roots])));
    stump.add(M(merge([paint(xf(new THREE.BoxGeometry(0.34, 0.1, 0.16), { p: [0, 0.8, 0] }), IRON), paint(xf(new THREE.BoxGeometry(0.16, 0.12, 0.12), { p: [0, 0.7, 0] }), IRON), paint(xf(new THREE.ConeGeometry(0.07, 0.16, 6), { p: [0.24, 0.8, 0], r: [0, 0, -Math.PI / 2] }), IRON)]), matMetal));
    pop(stump, t0 + 3.3, null);
    // угольные кучи: земляные конусы с тлеющим жерлом
    [[2.3, 1.4], [-2.2, 1.7], [0.6, -2.5]].forEach(([dx, dz], i) => {
      const kx = r2.x + dx, kz = r2.z + dz, g = onG(new THREE.Group(), kx, kz, -0.04);
      g.add(M(merge([paint(xf(new THREE.ConeGeometry(0.62, 0.72, 14), { p: [0, 0.36, 0] }), 0x3d362e, (c, x, y, z) => { c.multiplyScalar(0.75 + 0.5 * Math.abs(Math.sin(x * 23 + z * 17 + y * 9))); }), ...[0, 1, 2, 3, 4].map((q) => paint(xf(cyl(0.035, 0.04, 0.5, 6), { p: [Math.cos(q * 1.257) * 0.5, 0.2, Math.sin(q * 1.257) * 0.5], r: [Math.sin(q * 1.257) * 0.5, 0, -Math.cos(q * 1.257) * 0.5] }), 0x4a3524))])));
      const e = new THREE.Mesh(sph(0.07, 8, 6), matAmber); e.position.y = 0.7; e.scale.y = 0.5; g.add(e);
      pop(g, t0 + 5.4 + i * 0.5); const ky = height(kx, kz) + 0.75;
      later(t0 + 6 + i * 0.5, (dt) => { if (Math.random() < dt * 2.6) fx.smoke(kx, ky, kz, 0.55); if (Math.random() < dt * 0.6) fx.ember(kx, ky, kz); });
    });
    for (let k = 0; k < 9; k++) { const m = M(coal[k % 2], matRock); m.scale.setScalar(R(0.12, 0.26)); m.rotation.set(R(0, 3), R(0, 6), R(0, 3)); pop(onG(m, r2.x - 1.1 + R(-0.45, 0.45), r2.z - 1.5 + R(-0.4, 0.4), 0.05 + (k > 5 ? 0.16 : 0)), t0 + 6.4 + k * 0.08, k ? null : 'crumble'); }
    // шурф с воротом
    const pit = onG(new THREE.Group(), r2.x + 1.4, r2.z - 1.5, 0.02);
    pit.add(M(merge([paint(xf(cyl(0.42, 0.42, 0.03, 16), {}), 0x0c0a08), paint(xf(new THREE.TorusGeometry(0.45, 0.07, 6, 18), { r: [Math.PI / 2, 0, 0] }), 0x4a3524),
      ...[0, 1, 2].map((q) => paint(tube([V(Math.cos(q * 2.094) * 0.62, 0, Math.sin(q * 2.094) * 0.62), V(Math.cos(q * 2.094) * 0.3, 0.8, Math.sin(q * 2.094) * 0.3), V(0, 1.5, 0)], 0.035, 5, 4), 0x5a3f28)), paint(xf(cyl(0.012, 0.012, 0.9, 4), { p: [0, 1.0, 0] }), 0xd8c8a0), paint(xf(cyl(0.1, 0.08, 0.14, 8), { p: [0, 0.52, 0] }), 0x5a3f28)])));
    pop(pit, t0 + 6.8);
    [[-0.3, 2.4, 0.4], [2.9, -0.2, 1.8]].forEach(([dx, dz, ry], i) => { const w = life.props.woodpile(); w.rotation.y = ry; pop(onG(w, r2.x + dx, r2.z + dz), t0 + 7.2 + i * 0.3); });
    at(t0 + 7, 0, null, () => { life.addSpot({ type: 'work', x: r2.x + 0.85, z: r2.z + 0.3, r: 0.1, fx: r2.x, fz: r2.z, w: 4, anim: 'split' }); life.addSpot({ type: 'work', x: r2.x + 1.4, z: r2.z - 0.75, r: 0.1, fx: r2.x + 1.4, fz: r2.z - 1.5, w: 3, anim: 'crank' }); life.addSpot({ type: 'forest', x: r2.x - 1.1, z: r2.z - 0.8, r: 0.15, fx: r2.x - 1.1, fz: r2.z - 1.5, w: 2 }); });
  }

  // ================= ПУТЬ ДУХОВ =================
  const PINK = { size: 0.12, dark: new THREE.Color().setRGB(0.62, 0.12, 0.42), light: new THREE.Color().setRGB(2.0, 0.78, 1.5) };
  const mushroom = (pink) => { const g = new THREE.Group(), stem = M(paint(xf(cyl(0.018, 0.026, 0.12, 6), { p: [0, 0.06, 0] }), 0xe8e2d2)), cap = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 6, 0, 6.3, 0, 1.5), pink ? matGlowPink : matGlowCyan); cap.position.y = 0.11; cap.scale.y = 0.75; g.add(stem, cap); g.scale.setScalar(R(0.9, 1.7)); return g; };
  function spiritHut(h, i, t0) {
    const g = hutGroup(h), pts = [], beadsA = [], beadsB = [];
    for (let k = 0; k <= 26; k++) { const u = k / 26, y = 0.7 + u * 0.56, a = u * 9.4 + i, rad = 0.84 * (1 - y / 1.42 * 0.93) + 0.03; pts.push(V(Math.cos(a) * rad, y, Math.sin(a) * rad)); if (k % 4 === 2) (k % 8 === 2 ? beadsA : beadsB).push(new THREE.SphereGeometry(0.035, 6, 5).translate(Math.cos(a) * (rad + 0.03), y - 0.04, Math.sin(a) * (rad + 0.03))); }
    g.add(M(paint(tube(pts, 0.014, 4, 40), 0x3f7a3a)));
    g.add(new THREE.Mesh(merge(beadsA), matGlowPink), new THREE.Mesh(merge(beadsB), matGlowCyan));
    const leaf = new THREE.Mesh(crown([{ c: V(0, 1.42, 0), rx: 0.24, ry: 0.15, n: 24 }], PINK), matLeaf); leaf.customDepthMaterial = depthLeaf; leaf.castShadow = true; g.add(leaf);
    g.add(M(paint(tube([V(0.52, 0, 0.78), V(0.54, 0.7, 0.8), V(0.42, 1.0, 0.74)], 0.016, 5, 6), 0x5a3f28)));
    const orb = new THREE.Mesh(sph(0.065, 10, 8), i % 2 ? matGlowPink : matGlowCyan); orb.position.set(0.42, 0.88, 0.74); g.add(orb);
    pop(g, t0); spin.push((dt, time) => { orb.position.y = 0.88 + Math.sin(time * 1.7 + i) * 0.03; });
  }
  function buildSpirit() {
    const r0 = regs[0], r1 = regs[1], r2 = regs[2];
    // древо набирает силу
    look(0.3, r2.x, r2.z, 16);
    at(1.2, 3, (k) => { r2.tree.scale.setScalar(1 + 0.16 * easeInOut(k)); r2.bloomK = 1 + 0.6 * k; }, () => audio.at('bell', r2.x, r2.z)); glowOf(r2, 1.2, 1.8, 3);
    const orbs = []; for (let i = 0; i < (ctx.LITE ? 6 : 12); i++) { const m = new THREE.Mesh(sph(0.07, 8, 6), i % 3 ? matGlowPink : matGlowCyan); world.add(m); orbs.push({ m, a: i / 12 * 6.28, rad: R(2.4, 3.4), y: R(2.6, 5.2), sp: R(0.15, 0.3), k: 0 }); }
    at(1.5, 2.5, (k) => orbs.forEach((o) => { o.k = k; }));
    spin.push((dt, time) => { const y0 = height(r2.x, r2.z); orbs.forEach((o, i) => { const a = o.a + time * o.sp; o.m.position.set(r2.x + Math.cos(a) * o.rad, y0 + o.y + Math.sin(time * 0.9 + i) * 0.25, r2.z + Math.sin(a) * o.rad); o.m.scale.setScalar(Math.max(0.0001, o.k)); }); });
    for (let k = 0; k < 16; k++) { const a = k / 16 * 6.28 + 0.2; pop(onG(mushroom(k % 2), r2.x + Math.cos(a) * 3.3, r2.z + Math.sin(a) * 3.15), 2.0 + k * 0.1, k % 4 ? null : 'pop'); }
    at(2, 0, null, () => life.live.wisps.push({ x: r2.x, z: r2.z, rad: 3.6, c: [2.2, 1.2, 3.0] }));
    // источники: священные купели
    look(5.4, r0.x, r0.z, 13);
    const c0 = r0.matPool.color.clone(), e0 = r0.matPool.emissive.clone(), c1 = new THREE.Color(0xc86ad8), e1 = new THREE.Color(0x9a2a8a);
    at(6, 2.5, (k) => { r0.matPool.color.copy(c0).lerp(c1, k); r0.matPool.emissive.copy(e0).lerp(e1, k); r0.matPool.emissiveIntensity = 0.35 + 0.5 * k; }, () => { r0.light.color.set(0xff8fe0); audio.at('bell', r0.x, r0.z); r0.crystals.forEach((g) => g.children.forEach((c) => { c.material = matGlowPink; })); });
    r0.pools.forEach((p, i) => { const lot = []; for (let k = 0; k < 3; k++) { const a = R(0, 6.28), d = R(0.1, 0.6) * p.r; lot.push(new THREE.SphereGeometry(0.06, 8, 5).scale(1, 0.45, 1).translate(p.x + Math.cos(a) * d, p.y + 0.02, p.z + Math.sin(a) * d)); } const m = new THREE.Mesh(merge(lot), matGlowPink); pop(m, 6.6 + i * 0.3, 'pop'); });
    glowOf(r0, 6, 1.5);
    // круг камней: ярмарка с музыкой. Гирлянды между камнями, навесы с товаром, ковры, барабаны
    look(10.6, r1.x, r1.z, 14);
    market(r1, 11.0);
    // деревня: гирлянды, огни, тотем с рогами, грибные круги
    look(16.2, 0, 0.3, 19, 2.0);
    const tg = life.totem.group, horns = [];
    for (const s of [-1, 1]) horns.push(tube([V(s * 0.05, 1.95, 0), V(s * 0.3, 2.3, -0.04), V(s * 0.55, 2.75, 0.02)], (t) => 0.03 * (1 - t * 0.6), 5, 8), tube([V(s * 0.24, 2.22, -0.03), V(s * 0.36, 2.42, 0.1), V(s * 0.34, 2.62, 0.16)], 0.014, 4, 4), tube([V(s * 0.42, 2.5, 0), V(s * 0.62, 2.56, 0.02), V(s * 0.72, 2.72, 0.03)], 0.014, 4, 4));
    const hm = new THREE.Mesh(merge(horns.map((g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); return g; })), matGlowCyan); tg.add(hm); pop(hm, 17.2);
    const ring = new THREE.Group(); ring.position.y = 1.25; tg.add(ring); for (let i = 0; i < 5; i++) { const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), i % 2 ? matGlowPink : matGlowCyan); c.scale.y = 1.8; c.position.set(Math.cos(i * 1.257) * 0.5, 0, Math.sin(i * 1.257) * 0.5); ring.add(c); } pop(ring, 17.6, 'pop');
    spin.push((dt, time) => { ring.rotation.y += dt * 0.8; ring.position.y = 1.25 + Math.sin(time * 1.3) * 0.08; });
    life.huts.filter((h) => h.built).forEach((h, i) => spiritHut(h, i, 18.2 + i * 0.5));
    for (let i = 0; i < (ctx.LITE ? 7 : 14); i++) { const a = R(0, 6.28), d = R(2.4, 6.2), m = new THREE.Mesh(sph(0.07, 8, 6), i % 2 ? matGlowPink : matGlowCyan), x = Math.cos(a) * d, z = Math.sin(a) * d, y = height(x, z) + R(1.8, 3.0); m.position.set(x, y, z); pop(m, 19 + i * 0.2, null); spin.push((dt, time) => { m.position.y = y + Math.sin(time * 0.8 + i * 1.7) * 0.18; }); }
    [[0, -3.2], [-3.4, 2.2], [1.2, 4.6], [5.4, 0.9], [-5.6, -0.4]].forEach(([cx, cz], q) => { for (let k = 0; k < 7; k++) { const a = k / 7 * 6.28; pop(onG(mushroom((k + q) % 2), cx + Math.cos(a) * 0.55, cz + Math.sin(a) * 0.55), 19.5 + q * 0.5 + k * 0.05, k ? null : 'pop'); } });
    at(19, 0, null, () => { life.live.wisps.push({ x: 0, z: 0, rad: 6, c: [0.7, 2.4, 2.8] }); life.addSpot({ type: 'tree', x: life.totemAt.x, z: life.totemAt.z, ring: 0.9, fx: life.totemAt.x, fz: life.totemAt.z, w: 3 }); life.removeSpots('stones'); });
  }
  function market(r1, t0) {
    const N = r1.monos.length, y0 = height(r1.x, r1.z), tops = r1.monos.map((g) => V(g.position.x, g.position.y + 1.45, g.position.z));
    // гирлянды огней провисают от камня к камню
    tops.forEach((a, i) => {
      const b = tops[(i + 1) % N], pts = [], bp = [], bc = [];
      for (let k = 0; k <= 8; k++) { const u = k / 8, p = a.clone().lerp(b, u); p.y -= Math.sin(u * Math.PI) * 0.32; pts.push(p); if (k > 0 && k < 8) (k % 2 ? bp : bc).push(new THREE.SphereGeometry(0.045, 6, 5).translate(p.x, p.y - 0.05, p.z)); }
      const g = new THREE.Group(); g.add(M(paint(tube(pts, 0.008, 3, 10), 0x3a2a1c)), new THREE.Mesh(merge(bp), matGlowPink), new THREE.Mesh(merge(bc), matGlowCyan));
      world.add(g); g.visible = true; g.scale.setScalar(1); const parts = g.children; parts.forEach((m) => { m.scale.setScalar(0.0001); });
      at(t0 + 0.4 + i * 0.22, 0.5, (k) => parts.forEach((m) => m.scale.setScalar(Math.max(0.0001, k))), () => audio.at('pop', a.x, a.z));
    });
    // навесы: четыре жерди, полосатая крыша, прилавок с товаром
    const CLOTH = [[0xb04ac0, 0xf2d06a], [0x2f9aa0, 0xf0e8d6], [0xd8452a, 0xf2d06a], [0x7a4ad0, 0xf08fd6]];
    [0.5, 2.0, 3.6, 5.2].forEach((a, i) => {
      const sx = r1.x + Math.cos(a) * 2.75, sz = r1.z + Math.sin(a) * 2.65, g = onG(new THREE.Group(), sx, sz, 0.0); g.rotation.y = -a + Math.PI / 2;
      const [c1, c2] = CLOTH[i];
      g.add(M(merge([...[[-0.5, -0.32], [0.5, -0.32], [-0.5, 0.32], [0.5, 0.32]].map(([x, z]) => paint(xf(cyl(0.022, 0.026, z < 0 ? 1.15 : 0.95, 5), { p: [x, (z < 0 ? 1.15 : 0.95) / 2, z] }), 0x5a3f28)), paint(xf(new THREE.BoxGeometry(0.95, 0.06, 0.4), { p: [0, 0.42, 0.05] }), 0x7a5a38), paint(xf(new THREE.BoxGeometry(0.06, 0.4, 0.36), { p: [-0.42, 0.2, 0.05] }), 0x6a4a2e), paint(xf(new THREE.BoxGeometry(0.06, 0.4, 0.36), { p: [0.42, 0.2, 0.05] }), 0x6a4a2e)])));
      g.add(M(paint(xf(new THREE.PlaneGeometry(1.2, 0.86, 6, 1), { p: [0, 1.06, 0], r: [-Math.PI / 2 + 0.3, 0, 0] }), c1, (c, x) => { if (Math.sin(x * 15.7) > 0) c.set(c2); }), matCloth));
      const goods = life.props.pots(3); goods.scale.setScalar(0.62); goods.position.set(0, 0.45, 0.05); g.add(goods);
      pop(g, t0 + 2.6 + i * 0.45);
    });
    // ковры и барабаны в середине
    [[0.9, 0.5, 0xb04ac0], [-0.8, 0.7, 0x2f9aa0], [0.1, -1.0, 0xd8452a]].forEach(([dx, dz, col], i) => { const rug = M(paint(new THREE.CircleGeometry(0.5, 18).rotateX(-Math.PI / 2), col, (c, x, y, z) => { const d = Math.hypot(x, z); if (d > 0.4 || (d > 0.2 && d < 0.27)) c.set(0xf2d06a); }), matCloth); rug.castShadow = false; pop(onG(rug, r1.x + dx, r1.z + dz, 0.03), t0 + 4.4 + i * 0.2, null); });
    const drumAt = [[-0.5, -0.45], [0.55, -0.4]].map(([dx, dz], i) => { const d = M(merge([paint(xf(cyl(0.12, 0.09, 0.22, 12), { p: [0, 0.11, 0] }), 0x6a4426), paint(xf(cyl(0.125, 0.125, 0.02, 12), { p: [0, 0.225, 0] }), 0xe2d2aa)])); pop(onG(d, r1.x + dx, r1.z + dz), t0 + 5 + i * 0.25); return d; });
    glowOf(r1, t0, 1.5); at(t0 + 5.5, 0, null, () => {
      life.addSpot({ type: 'market', x: r1.x, z: r1.z, ring: 1.15, fx: r1.x, fz: r1.z, w: 9 }); life.removeSpots('stones'); life.sendTo('market', 8);
      // музыка ярмарки: два барабана и дудка, в своём темпе
      let b = 0, e0 = -1; const KICK = [1, 0, 0, 1, 0, 1, 1, 0], TUNE = [0, 2, 4, 2, 5, 4, 2, 0, 4, 5, 7, 5, 4, 2, 4, 0];
      spin.push((dt) => { b += dt * 3.8; const e = Math.floor(b); if (e === e0) return; e0 = e; const i = e % 8, d = drumAt[i % 2];
        if (KICK[i]) { audio.at('drum', d.position.x, d.position.z, 0.75); d.scale.y = 0.9; } else { audio.at('drumHi', d.position.x, d.position.z, 0.45); drumAt.forEach((m) => { m.scale.y = 1; }); }
        if ((e >> 3) % 2 === 0 && i % 2 === 0) audio.at('flute', r1.x, r1.z, TUNE[(e >> 1) % 16]); });
    });
  }

  // ================= ПУТЬ ПРЕДКОВ =================
  function stoneHut(h, i, t0) {
    const g = hutGroup(h);
    for (let k = 0; k < 9; k++) { const a = Math.PI / 2 + 0.62 + k / 9 * (6.283 - 1.24), m = rock(k + i, R(0.13, 0.19), R(0.11, 0.17), R(0.13, 0.19)); m.position.set(Math.cos(a) * 0.93, 0.07, Math.sin(a) * 0.93); g.add(m); }
    g.add(M(merge([paint(tube([V(-0.66, 0, 0.6), V(-0.66, 1.0, 0.6), V(-0.66, 1.95, 0.6)], 0.018, 5, 4), 0x5a3f28), paint(xf(sph(0.05, 8, 6), { p: [-0.66, 2.0, 0.6], s: [1, 0.9, 1.15] }), BONE)])));
    const flag = M(paint(new THREE.PlaneGeometry(0.3, 0.55, 3, 5).translate(0.15, -0.275, 0), 0xa8321e, (c, x, y) => { if (y < -0.4 || (y > -0.2 && y < -0.14)) c.set(0xd9a441); }), matCloth); flag.position.set(-0.66, 1.9, 0.6); g.add(flag);
    pop(g, t0); spin.push((dt, time) => { flag.rotation.y = 0.5 + Math.sin(time * 2.1 + i) * 0.28; });
  }
  function buildStone() {
    const r0 = regs[0], r1 = regs[1], r2 = regs[2];
    // круг камней растёт: обелиск в центре и внешнее кольцо
    look(0.3, r1.x, r1.z, 15);
    r1.monos.forEach((g, i) => { const s0 = g.scale.clone(); at(1.0 + i * 0.12, 1.2, (k) => g.scale.set(s0.x * (1 + 0.12 * k), s0.y * (1 + 0.36 * easeOutElastic(k)), s0.z * (1 + 0.12 * k)), () => { if (i % 3 === 0) audio.at('build', g.position.x, g.position.z); }); });
    r1.lintels.forEach((l) => { const ly = l.position.y; at(1.2, 1.2, (k) => { l.position.y = ly + 0.52 * easeInOut(k); }); });
    const ob = rock(0, 0.36, 2.9, 0.36, true); ob.rotation.y = 0.4; onG(ob, r1.x, r1.z, 0.9); pop(ob, 2.0, 'crumble');
    at(2.0, 1.6, (k) => { r1.crystalY = cy0 + 2.9 * easeInOut(k); r1.runes.color.setRGB(0.6 + 2.6 * k, 2.4 - 0.5 * k, 3.0 - 2.6 * k); }, () => { r1.crystal.material = matAmber; r1.light.color.set(0xffc060); }); const cy0 = r1.crystalY;
    for (let k = 0; k < 12; k++) { const a = k / 12 * 6.283 + 0.1, m = rock(k, 0.2, R(0.65, 0.95), 0.16, true); pop(onG(m, r1.x + Math.cos(a) * 2.75, r1.z + Math.sin(a) * 2.65, 0.15), 2.6 + k * 0.14, k % 2 ? null : 'build'); }
    glowOf(r1, 1, 1.6);
    // древо срубают, духов прогоняют, на их месте встаёт каменный дом вождя
    look(5.4, r2.x, r2.z, 16);
    { const hx = r2.x, hz = r2.z, away = Math.atan2(hz, hx), gy = height(hx, hz);
      // духи уходят: розовые огни срываются с кроны и уносятся в море
      at(5.6, 0, null, () => { audio.at('whoosh', hx, hz); audio.at('flute', hx, hz); });
      at(5.6, 4.4, () => { for (let q = 0; q < 2; q++) { const a = away + rr(-0.7, 0.7), sp = rr(1.6, 3.4), pink = Math.random() < 0.6; fx.glow.emit({ x: hx + rr(-1.4, 1.4), y: gy + rr(0.4, 3.2), z: hz + rr(-1.4, 1.4), vx: Math.cos(a) * sp, vy: rr(0.5, 1.5), vz: Math.sin(a) * sp, life: rr(1.6, 2.8), s0: rr(0.1, 0.2), s1: 0.02, a: 1, r: pink ? 3.0 : 0.6, g: pink ? 1.0 : 2.4, b: pink ? 2.4 : 3.0, fadeIn: 0.1 }); } });
      topple(r2, 6.0);
      const ch = { x: hx, z: hz, rot: Math.atan2(-hx, -hz), s: 1.45 }, fx0 = Math.sin(ch.rot), fz0 = Math.cos(ch.rot);
      const slab = rock(1, 1.85, 0.2, 1.85); pop(onG(slab, hx, hz, -0.02), 10.9, 'crumble');
      const house = makeHut(0.84, 1.42, 2, true); house.scale.setScalar(ch.s); onG(house, hx, hz, 0.06); house.rotation.y = ch.rot; pop(house, 11.6, 'build');
      stoneHut(ch, 7, 12.4);
      // плиты от входа, менгиры по кругу, два факела у двери
      for (let k = 0; k < 6; k++) { const d = 1.75 + k * 0.52, m = rock(k, 0.3, 0.05, 0.24); m.rotation.y = ch.rot; pop(onG(m, hx + fx0 * d, hz + fz0 * d, 0.01), 12.2 + k * 0.1, null); }
      for (let k = 0; k < 7; k++) { const a = ch.rot + Math.PI / 2 + 0.75 + k / 6 * (Math.PI * 2 - 1.5) - Math.PI / 2, m = rock(k, 0.17, R(0.6, 0.95), 0.15, true); pop(onG(m, hx + Math.sin(a) * 2.55, hz + Math.cos(a) * 2.5, 0.12), 12.6 + k * 0.14, k % 2 ? null : 'build'); }
      for (const sd of [-1, 1]) { const x = hx + fx0 * 1.75 + fz0 * sd * 0.8, z = hz + fz0 * 1.75 - fx0 * sd * 0.8;
        const tch = onG(M(merge([paint(tube([V(0, 0, 0), V(0.01, 0.5, 0), V(0, 1.0, 0)], 0.022, 5, 4), 0x5a3f28), paint(xf(cyl(0.05, 0.03, 0.1, 7), { p: [0, 1.04, 0] }), IRON)])), x, z); pop(tch, 13.3, null);
        const y = height(x, z) + 1.12; later(13.7, (dt) => { if (Math.random() < dt * 16) fx.flame(x, y, z, 0.42); if (Math.random() < dt * 1.2) fx.ember(x, y + 0.1, z); }); }
      at(12.2, 1.6, (k) => { r2.glowK = 0.9 * k; }, () => { r2.light.color.set(0xffc060); });
      at(13.4, 0, null, () => { life.addObstacle({ x: hx, z: hz, r: 1.45 }); life.addSpot({ type: 'park', x: hx, z: hz, ring: 2.3, fx: hx, fz: hz, w: 7 }); life.sendTo('park', 6); audio.at('horn', hx, hz); });
    }
    shift = 3.6; // дальше всё идёт позже: дому вождя нужно время
    // источники становятся общими банями: колоннада, верёвки с бельём, у нижней чаши стирают
    look(10.6, r0.x, r0.z, 13);
    if (!r0.castle) {   // у замка нет чаш: баня со стиркой - только у источников
    const P0 = r0.pools[0];
    for (let k = 0; k < 7; k++) { const a = Math.PI * 0.95 + k / 6 * Math.PI * 1.1, x = P0.x + Math.cos(a) * 1.55, z = P0.z + Math.sin(a) * 1.55, m = rock(k, 0.15, 1.05, 0.15, true); m.rotation.y = 0; pop(onG(m, x, z, 0.3), 11.0 + k * 0.16, k % 2 ? null : 'build');
      if (k < 6) { const a2 = Math.PI * 0.95 + (k + 0.5) / 6 * Math.PI * 1.1, l = rock(k + 3, 0.5, 0.09, 0.15); l.rotation.y = -a2 + Math.PI / 2; l.position.set(P0.x + Math.cos(a2) * 1.55, height(x, z) + 1.36, P0.z + Math.sin(a2) * 1.55); pop(l, 12.3 + k * 0.14, null); } }
    const CL = [0xf0e8d6, 0xa8321e, 0xd9a441, 0xf0e8d6, 0x3a6a8a];
    [[1.9, 2.6, 0.3], [-1.6, 2.5, -0.4]].forEach(([dx, dz, ry], i) => { const g = onG(new THREE.Group(), r0.x + dx, r0.z + dz); g.rotation.y = ry;
      g.add(M(merge([paint(xf(cyl(0.022, 0.026, 1.0, 5), { p: [-0.7, 0.5, 0] }), 0x5a3f28), paint(xf(cyl(0.022, 0.026, 1.0, 5), { p: [0.7, 0.5, 0] }), 0x5a3f28), paint(xf(cyl(0.006, 0.006, 1.4, 4), { p: [0, 0.94, 0], r: [0, 0, Math.PI / 2] }), 0xd8c8a0)])));
      const cl = []; for (let k = 0; k < 4; k++) cl.push(paint(new THREE.PlaneGeometry(0.24, R(0.3, 0.44), 1, 3).translate(-0.48 + k * 0.32, 0.72, 0), CL[(k + i * 2) % 5])); const cloth = M(merge(cl), matCloth); g.add(cloth);
      pop(g, 13.2 + i * 0.4); spin.push((dt, time) => { cloth.rotation.x = Math.sin(time * 1.6 + i) * 0.12; }); });
    const P3 = r0.pools[3]; [[-0.75, 0.3], [0.7, 0.45]].forEach(([dx, dz], i) => { const st = rock(i, 0.2, 0.07, 0.15); pop(onG(st, P3.x + dx, P3.z + dz, 0.05), 13.8 + i * 0.2, null); const b = life.props.pots(2); b.scale.setScalar(0.7); pop(onG(b, P3.x + dx * 1.5, P3.z + dz + 0.4), 14 + i * 0.2, null); });
    at(11.2, 0, null, () => { r0.light.color.set(0xffd9a0); }); glowOf(r0, 11, 1.3);
    at(14, 0, null, () => { life.addSpot({ type: 'wash', x: P3.x - 0.72, z: P3.z + 0.3, r: 0.04, fx: P3.x, fz: P3.z, w: 4 }); life.addSpot({ type: 'wash', x: P3.x + 0.68, z: P3.z + 0.45, r: 0.04, fx: P3.x, fz: P3.z, w: 4 }); life.boostSpots('spring', 2); life.sendTo('wash', 2); life.sendTo('spring', 4); });
    }
    // деревня: каменные основания, знамёна, аллея менгиров, факелы
    look(16.2, -0.6, 0.2, 19, 2.0);
    // тотем остаётся прежним, резным и раскрашенным: предков чтут через него. Вокруг подножия выкладывают кольцо камней.
    for (let k = 0; k < 7; k++) { const a2 = k / 7 * 6.283, m = rock(k, 0.2, 0.16, 0.17); pop(onG(m, life.totemAt.x + Math.cos(a2) * 0.62, life.totemAt.z + Math.sin(a2) * 0.62, 0.03), 17.2 + k * 0.12, k === 0 ? 'crumble' : null); }
    life.huts.filter((h) => h.built).forEach((h, i) => stoneHut(h, i, 18.4 + i * 0.5));
    pathPts([[-3.4, -0.3], [-8.0, -0.6], [-12.4, -1.2]], 1.5).forEach(([x, z], i) => { for (const s of [-1, 1]) { const m = rock(i, 0.14, R(0.42, 0.62), 0.12, true); pop(onG(m, x, z + s * 0.62, 0.12), 18.6 + i * 0.25, s > 0 && i % 2 === 0 ? 'build' : null); } });
    [[2.4, 2.5], [-2.5, 2.6], [-0.8, -2.9], [2.7, -2.3], [-3.0, -0.3], [0.4, 3.2]].forEach(([x, z], i) => {
      const tch = onG(M(merge([paint(tube([V(0, 0, 0), V(0.01, 0.5, 0), V(0, 1.0, 0)], 0.022, 5, 4), 0x5a3f28), paint(xf(cyl(0.05, 0.03, 0.1, 7), { p: [0, 1.04, 0] }), IRON)])), x, z); pop(tch, 19.2 + i * 0.3, null);
      const y = height(x, z) + 1.12; at(19.6 + i * 0.3, 0, null, () => { audio.at('whoosh', x, z); spin.push((dt) => { if (Math.random() < dt * 16) fx.flame(x, y, z, 0.42); if (Math.random() < dt * 1.2) fx.ember(x, y + 0.1, z); }); });
    });
    at(19, 0, null, () => { life.addSpot({ type: 'stones', x: life.totemAt.x, z: life.totemAt.z, ring: 1.0, fx: life.totemAt.x, fz: life.totemAt.z, w: 3 }); });
    shift = 0;
  }

  // ---------- другие деревни: настоящий счётчик ----------
  // Каждый вошедший игрок хранит одну запись со своим путём. Число в словах вождя - это сколько других записей с тем же путём.
  // Если хранилище недоступно (файл открыт с диска, человек не вошёл), число неизвестно и вождь о нём молчит.
  // ЗАГЛУШКА для прототипа: пока настоящих игроков нет, вождь называет выдуманное число. Перед публичным запуском выключить.
  const FAKE_ALLIES = true;
  let db = null, uid = null;
  (async () => { try { if (!window.claude || !window.claude.use) return; const [d, u] = await Promise.all([window.claude.use('db'), window.claude.use('user')]); db = d; uid = u ? await u.id() : null; } catch (e) { db = null; } })();
  async function others(key) {
    if (!db) return null;
    try {
      if (uid) await db.doc('villages/' + uid).set({ path: key, at: Date.now() }).catch(() => {});
      const snap = await Promise.race([db.collection('villages').where('path', '==', key).limit(500).get(), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 8000))]);
      let n = 0; snap.docs.forEach((d) => { if (d.id !== uid) n++; }); return n;
    } catch (e) { return null; }
  }
  const villages = (n) => { const a = n % 10, b = n % 100; return n + ' ' + (a === 1 && b !== 11 ? '개 마을' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? '개 마을' : '개 마을'); };
  const sayEl = document.getElementById('say'), sayText = document.getElementById('say-text'); let sayTimer = 0;
  let quiet = false; // вход из сохранения: всё происходит мгновенно и молча
  function say(text, sec = 9) { if (!sayEl || quiet) return; sayText.textContent = text; sayEl.hidden = false; requestAnimationFrame(() => sayEl.classList.add('open')); clearTimeout(sayTimer); sayTimer = setTimeout(() => { sayEl.classList.remove('open'); setTimeout(() => { sayEl.hidden = true; }, 400); }, sec * 1000); }

  // ---------- вопрос вождя ----------
  const ui = document.getElementById('cult'), cards = [...document.querySelectorAll('.card')], confirm = document.getElementById('cult-go'), badge = document.getElementById('path');
  let picked = null;
  function ask() {
    if (state !== 'idle') return; state = 'asking'; picked = null;
    life.summon(); audio.at('horn', 0, 0);
    if (ui) { ui.hidden = false; requestAnimationFrame(() => ui.classList.add('open')); confirm.disabled = true; confirm.textContent = '길을 고르세요'; cards.forEach((c) => c.setAttribute('aria-pressed', 'false')); }
    ctx.flyTo(0, 5.5, 30, 1.8);
  }
  function pick(key) {
    if (state !== 'asking') return; picked = key; const p = PATHS_OF[key], r = regs[p.region];
    cards.forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.path === key)));
    confirm.disabled = false; confirm.textContent = p.name + ' - 영원히';
    ctx.flyTo(r.x, r.z, 17, 1.4);
  }
  function choose(key, restored = false) {
    if (!PATHS_ON || !SHRINES_ON) return;   // обряды стоят на святынях: без них не начинаются
    if (state !== 'asking' && state !== 'idle') return; if (!PATHS_OF[key]) return;
    if (regs.slice(0, 3).some((r) => r.state < 3)) return;
    quiet = restored; state = 'changing'; chosen = key; T = 0; tour = !restored; ctx.cult = key;
    if (ui) { ui.classList.remove('open'); setTimeout(() => { ui.hidden = true; }, 350); }
    if (!restored) { audio.at('horn', 0, 0); life.rejoice(); }
    let allies = null; say('당신께 따르겠습니다, 오 지고하신 분이여!');
    others(key).then((n) => { if (FAKE_ALLIES && !(n > 0)) n = 4 + Math.floor(Math.random() * 23); allies = n; if (restored) { if (n > 0) ctx.far.light(n); return; } if (state === 'done') return; if (n > 0) say('당신께 따르겠습니다, 오 지고하신 분이여! 이 길을 고른 건 우리만이 아니라고 들었습니다. 우리 말고도 ' + villages(n) + '.', 11); else if (n === 0) say('당신께 따르겠습니다, 오 지고하신 분이여! 이 길을 처음 고른 건 우리입니다.', 9); });
    ({ steam: buildSteam, spirit: buildSpirit, stone: buildStone })[key]();
    // последним показываем стадо: что стало с мамонтами
    const end0 = key === 'stone' ? 28.1 : 24.5, end = end0 + herdOf(key, end0 - 0.3);
    at(end, 0, null, () => { state = 'done'; if (badge) { badge.textContent = '부족이 골랐습니다: ' + PATHS_OF[key].name.toLowerCase(); badge.hidden = false; } life.rejoice(); });
    // в конце камера опускается к горизонту: там другие земли, и на них загораются огни тех, кто выбрал тот же путь
    // камера встаёт низко и делает полный круг: другие земли лежат со всех сторон
    at(end + 1, 0, null, () => { if (restored) return; if (allies > 0) { ctx.far.light(allies); say('지평선을 보세요: 같은 길을 가는 이들의 불이 타오릅니다. 우리 말고도 ' + villages(allies) + '.', 16); } if (tour) ctx.flyTo(0, 0, 34, 24, 1.47, Math.PI * 2); });
    // Вход из сохранения: расписание проматывается мелкими шагами, чтобы события шли в своём порядке, но без показа.
    if (restored) { for (let i = 0; i < 180 && (jobs.length || state === 'changing'); i++) update(0.25, 0, 0); quiet = false; }
  }
  cards.forEach((c) => c.addEventListener('click', () => pick(c.dataset.path)));
  if (confirm) confirm.addEventListener('click', () => { if (picked) choose(picked); });

  function update(dt, time, eve) {
    // выбор пути после открытия всего острова убран (решение Лёши): вождь больше не спрашивает; сценарии остаются
    // для старых сохранений, где путь уже выбран (main.js restore)
    if (askT > 0) { askT -= dt; if (askT <= 0) { askT = 0; ask(); } }
    if (state === 'changing' || jobs.length) {
      T += dt;
      for (let i = jobs.length - 1; i >= 0; i--) { const j = jobs[i]; if (T < j.t0) continue; if (!j.on) { j.on = true; j.start && j.start(); } const k = j.dur > 0 ? clamp((T - j.t0) / j.dur, 0, 1) : 1; j.fn && j.fn(k, dt); if (k >= 1) jobs.splice(i, 1); }
    }
    for (let i = 0; i < spin.length; i++) spin[i](dt, time, eve);
  }
  return { update, ask, pick, choose, cancelTour() { tour = false; }, get state() { return state; }, get chosen() { return chosen; } };
}
