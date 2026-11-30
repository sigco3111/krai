// Земли, которые бог поднимает из моря. Клик по светящемуся месту: суша растёт, вода расходится,
// потом вырастает трава и появляется находка: горячие источники, круг камней или древо духов.
import * as THREE from 'three';
import { height, levels, REGIONS, clamp, withAll, SHRINES_ON } from './terrain.js';
import { rockGeo, rockMesh, matRock } from './rocks.js';
import { crown, treeObject, matLeaf, matBark, depthLeaf, windU } from './veg.js';
import { canvasTex, mulberry32, tube, V, easeInOut, easeOutElastic, paint, merge } from './util.js';
import { loadGLB, dressModel } from './assets.js';
import { oak } from './coded-eco.js';
import { landCost } from './locs-rules.js';
import { SHOAL_ON } from './layout.js';
const CASTLE_S = 0.4;   // замок из файла (11 x 10 м) - на ровную вершину холма (terrain.js CASTLE_TOP)
// Флаги замка колышутся: в оригинале это симуляция ткани в Blender, её в файл не вынести, поэтому волна в шейдере.
// Развёртка флага идёт вдоль полотнища (u = 0 у древка): чем дальше от древка, тем сильнее; часы - ветер острова.
function waveFlag(m) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWindT = windU.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWindT;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      float fw = clamp(uv.x, 0.0, 1.0);
      transformed += objectNormal * (sin(uWindT * 6.5 - uv.x * 9.0) * 0.09 + sin(uWindT * 11.0 - uv.x * 15.0 + uv.y * 4.0) * 0.03) * fw;`);
  };
  m.customProgramCacheKey = () => 'flag-wave'; m.needsUpdate = true;
}

const rnd = mulberry32(909);
const RR = (a, b) => a + (b - a) * rnd();
export const matGlowCyan = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.5, 2.6, 3.2) });
export const matGlowPink = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(3.0, 0.9, 2.2) });
const matVC = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, envMapIntensity: 0.4 });

export function createRegions(ctx) {
  const { world, ground, water } = ctx;
  const regs = REGIONS.map((r, i) => ({ ...r, i, state: 0, t: 0, grow: 0, group: new THREE.Group(), items: [], extra: {} }));
  const byKey = {}; regs.forEach((r) => { byKey[r.key] = r; });
  // находки строим так, будто остров уже целый: тогда они встанут на окончательную высоту
  const withRaised = (i, fn) => withAll(fn);
  const item = (reg, o) => { reg.group.add(o); reg.items.push(o); return o; };
  const onG = (o, x, z, dy = 0) => { o.position.set(x, height(x, z) + dy, z); return o; };

  // Святыни (замок, круг камней, древо духов) выключены флагом SHRINES_ON (terrain.js, 2026-11-25): их земли
  // поднимаются как обычные, без находок. Код святынь остаётся: true вернёт их как были.
  // --- замок (Castle Low_Poly.blend Лёши, assets/castle): встаёт на месте горячих источников ---
  // Модель грузится из файла; пока её нет, земля стоит пустой. Ели вокруг - из того же набора.
  withRaised(0, () => {
    if (!SHRINES_ON) return;
    const R0 = regs[0], cx = R0.x, cz = R0.z, baseY = height(cx, cz);
    // сценарии культа и жизнь деревни раньше опирались на чаши источников: у замка их нет
    R0.castle = true; R0.pools = []; R0.waters = []; R0.crystals = []; R0.matPool = new THREE.MeshStandardMaterial();
    // ворота замка в файле на стороне -X: поворачиваем их к деревне (в центр острова)
    const dl = Math.hypot(cx, cz), dx = -cx / dl, dz = -cz / dl, face = Math.atan2(dx, dz);
    const holder = item(R0, onG(new THREE.Group(), cx, cz, -0.05)); holder.rotation.y = Math.atan2(dz, -dx);
    const dress = (g, s) => dressModel(g.scene, s);   // свои материалы и текстуры модели
    loadGLB('castle/castle.glb').then((g) => { if (g) { holder.add(dress(g, CASTLE_S)); g.scene.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (/flag/i.test(m.name)) waveFlag(m); }); } });
    // ели: держатели ставятся сразу (земля растит их вместе со всем, что на ней), модель вкладывается, когда загрузится
    const firs = [[3.0, -2.2, 0.24], [3.6, 0.6, 0.2], [-2.6, -2.6, 0.22], [0.6, -3.6, 0.19], [-1.6, 3.3, 0.2], [2.4, 2.8, 0.18]].map(([dx, dz, s], i) => { const h = item(R0, onG(new THREE.Group(), cx + dx, cz + dz, -0.05)); h.rotation.y = i * 1.7; h.userData.fs = s; return h; });
    loadGLB('castle/fir1.glb').then((g) => { if (g) firs.forEach((h, i) => h.add(dress(i ? { scene: g.scene.clone() } : g, h.userData.fs))); });
    R0.extra.gate = { x: cx + dx * 3.6, z: cz + dz * 3.6 };   // у подножия холма перед воротами
    R0.light = new THREE.PointLight(0xffd9a0, 0, 7, 2); R0.light.position.set(cx, baseY + 1.2, cz); R0.group.add(R0.light);
  });

  // --- круг стоячих камней с рунами ---
  const texRune = canvasTex(256, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h); g.strokeStyle = '#ffffff'; g.lineWidth = 5; g.lineCap = 'round';
    const glyph = (x, pts) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(x + p[0], p[1]) : g.moveTo(x + p[0], p[1]))); g.stroke(); };
    glyph(0, [[18, 54], [18, 10], [46, 26], [18, 40]]); glyph(64, [[14, 10], [50, 54], [32, 32], [50, 10], [14, 54]]);
    glyph(128, [[32, 8], [32, 56], [14, 30], [32, 8], [50, 30]]); g.beginPath(); g.arc(224, 32, 18, 0, 6.3); g.stroke(); glyph(192, [[32, 6], [32, 58]]);
  }, { srgb: true, wrap: false });
  withRaised(1, () => {
    if (!SHRINES_ON) return;
    const R1 = regs[1], cx = R1.x, cz = R1.z;
    const matRune = new THREE.MeshBasicMaterial({ map: texRune, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: new THREE.Color().setRGB(0.6, 2.4, 3.0), side: THREE.DoubleSide });
    R1.runes = matRune; R1.monos = []; R1.lintels = [];
    const N = 9, rad = 1.55;
    for (let k = 0; k < N; k++) {
      const a = k / N * 6.2832 + 0.2, x = cx + Math.cos(a) * rad, z = cz + Math.sin(a) * rad, hgt = RR(1.2, 1.7);
      const g = new THREE.Group(); onG(g, x, z, -0.1); g.rotation.y = -a + Math.PI / 2 + RR(-0.15, 0.15);
      const m = rockMesh(50 + k, 7, { squash: 1.0, rough: 0.26, moss: 0.55, tone: 0x57534e }); m.scale.set(0.3, hgt, 0.2); m.position.y = hgt * 0.3; m.rotation.z = RR(-0.07, 0.07); g.add(m);
      const geo = new THREE.PlaneGeometry(0.2, 0.2); const uv = geo.attributes.uv; const u0 = (k % 4) * 0.25; for (let q = 0; q < 4; q++) uv.setX(q, u0 + uv.getX(q) * 0.25);
      const rune = new THREE.Mesh(geo, matRune); rune.position.set(0, hgt * 0.62, 0.235); g.add(rune);
      item(R1, g); R1.monos.push(g);
    }
    // перекладины на двух парах камней и алтарь с парящим кристаллом
    for (const k of [0, 4]) { const a = (k + 0.5) / N * 6.2832 + 0.2; const lint = rockMesh(70 + k, 6, { squash: 0.9, rough: 0.2, moss: 0.6 }); lint.scale.set(0.72, 0.2, 0.24); lint.rotation.y = -a + Math.PI / 2; item(R1, onG(lint, cx + Math.cos(a) * rad, cz + Math.sin(a) * rad, 1.42)); R1.lintels.push(lint); }
    const altar = rockMesh(80, 6, { squash: 0.5, rough: 0.2, moss: 0.3 }); altar.scale.set(0.5, 0.42, 0.42); item(R1, onG(altar, cx, cz, 0.05));
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), matGlowCyan); crystal.scale.set(1, 1.9, 1); onG(crystal, cx, cz, 0.95); item(R1, crystal); R1.crystal = crystal; R1.crystalY = crystal.position.y;
    R1.light = new THREE.PointLight(0x59d8ff, 0, 9, 2); R1.light.position.set(cx, height(cx, cz) + 1.3, cz); R1.group.add(R1.light);
    [[-2.2, 1.6, 'leaf', 0], [2.3, -1.3, 'leaf', 2], [0.6, 2.6, 'bush', 0], [-1.2, -2.5, 'bush', 1]].forEach(([dx, dz, kind, v]) => { const t = treeObject(kind, v); t.scale.setScalar(RR(0.9, 1.2) * (kind === 'bush' ? 1.5 : 1)); item(R1, onG(t, cx + dx, cz + dz)); });
  });

  // --- древо духов ---
  withRaised(2, () => {
    if (!SHRINES_ON) return;
    const R2 = regs[2], cx = R2.x, cz = R2.z, y0 = height(cx, cz);
    const tree = new THREE.Group(); tree.position.set(cx, y0 - 0.05, cz);
    const lobes = [{ c: V(0, 4.5, 0), rx: 1.35, ry: 0.95, n: 150 }], wood = [];
    wood.push(tube([V(0, -0.1, 0), V(0.1, 1.1, 0.06), V(-0.06, 2.3, -0.04), V(0, 3.7, 0)], (t) => 0.52 * (1 - t * 0.62), 14, 14));
    for (let k = 0; k < 5; k++) {
      const a = k / 5 * 6.28 + 0.3, R1 = RR(1.8, 2.3), end = V(Math.cos(a) * R1, RR(3.0, 3.6), Math.sin(a) * R1);
      wood.push(tube([V(0, 2.0 + k * 0.12, 0), V(Math.cos(a) * R1 * 0.45, 2.75, Math.sin(a) * R1 * 0.45), end], (t) => 0.2 * (1 - t * 0.7), 8, 8));
      lobes.push({ c: end.clone().add(V(0, 0.35, 0)), rx: RR(1.0, 1.25), ry: RR(0.7, 0.85), n: 115 });
    }
    for (let k = 0; k < 8; k++) { const a = k / 8 * 6.28 + RR(-0.2, 0.2), L = RR(1.0, 1.7); wood.push(tube([V(Math.cos(a) * 0.3, 0.7, Math.sin(a) * 0.3), V(Math.cos(a) * L * 0.5, 0.2, Math.sin(a) * L * 0.5), V(Math.cos(a) * L, -0.08, Math.sin(a) * L)], (t) => 0.2 * (1 - t * 0.8), 6, 6)); }
    const leaf = new THREE.Mesh(crown(lobes, { size: 0.4, dark: new THREE.Color().setRGB(0.62, 0.12, 0.42), light: new THREE.Color().setRGB(2.0, 0.78, 1.5) }), matLeaf); leaf.customDepthMaterial = depthLeaf; leaf.castShadow = true;
    const trunk = new THREE.Mesh(merge(wood), new THREE.MeshStandardMaterial({ map: matBark.map, bumpMap: matBark.bumpMap, bumpScale: 3, color: 0xa89678, roughness: 0.95, envMapIntensity: 0.3 })); trunk.castShadow = trunk.receiveShadow = true;
    // лианы с огоньками на концах и светящиеся цветы в кроне
    const vines = [], beads = [];
    for (let k = 0; k < 14; k++) { const l = lobes[1 + (k % 5)], x = l.c.x + RR(-0.8, 0.8), z = l.c.z + RR(-0.8, 0.8), y1 = l.c.y - 0.5, L = RR(0.7, 1.5); vines.push(tube([V(x, y1, z), V(x + RR(-0.05, 0.05), y1 - L * 0.5, z), V(x, y1 - L, z)], 0.012, 4, 4)); beads.push(new THREE.SphereGeometry(0.05, 8, 6).translate(x, y1 - L - 0.03, z)); }
    const vine = new THREE.Mesh(merge(vines), new THREE.MeshStandardMaterial({ color: 0x3a6a3a, roughness: 0.9 })); vine.castShadow = true;
    const bead = new THREE.Mesh(merge(beads), matGlowPink);
    const n = 110, pos = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) { const l = lobes[k % lobes.length], a = rnd() * 6.28, u = RR(-0.3, 1), s2 = Math.sqrt(1 - u * u); pos[k * 3] = l.c.x + Math.cos(a) * s2 * l.rx; pos[k * 3 + 1] = l.c.y + u * l.ry; pos[k * 3 + 2] = l.c.z + Math.sin(a) * s2 * l.rx; }
    const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const blossoms = new THREE.Points(bg, new THREE.PointsMaterial({ color: new THREE.Color().setRGB(3.2, 1.2, 2.6), size: 0.14, sizeAttenuation: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, map: ctx.texDot, opacity: 0 }));
    R2.blossoms = blossoms; R2.tree = tree; R2.leaf = leaf; R2.bead = bead; R2.mush = [];
    tree.add(leaf, trunk, vine, bead, blossoms); item(R2, tree);
    // ведьмин круг светящихся грибов
    for (let k = 0; k < 12; k++) {
      const a = k / 12 * 6.28, g = new THREE.Group(); onG(g, cx + Math.cos(a) * 2.5, cz + Math.sin(a) * 2.4);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.026, 0.12, 6), new THREE.MeshStandardMaterial({ color: 0xe8e2d2, roughness: 0.8 })); stem.position.y = 0.06;
      const capm = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 6, 0, 6.3, 0, 1.5), k % 2 ? matGlowCyan : matGlowPink); capm.position.y = 0.11; capm.scale.y = 0.75;
      g.add(stem, capm); g.scale.setScalar(RR(0.8, 1.5)); item(R2, g); R2.mush.push(g);
    }
    [[2.6, -1.2, 'bush', 0], [-2.4, 1.0, 'bush', 1], [1.2, 2.5, 'leaf', 2], [-2.2, -1.9, 'leaf', 0]].forEach(([dx, dz, kind, v]) => { const t = treeObject(kind, v); t.scale.setScalar(RR(0.9, 1.2) * (kind === 'bush' ? 1.5 : 1)); item(R2, onG(t, cx + dx, cz + dz)); });
    R2.light = new THREE.PointLight(0xff8fd8, 0, 10, 2); R2.light.position.set(cx + 1.2, y0 + 1.6, cz + 1.2); R2.group.add(R2.light);
  });

  // --- поправка 3.6: Старая роща (бывшее Древо духов) - старые дубы растут вместе со своей землёй ---
  // Лёгкие дубы кодом (coded-eco.js oak), вокруг поляны дубовой лесопилки: место постройки и ветка дороги свободны
  // Тест руками 4, п.4: дубы в стиле леса острова (veg.js treeObject 'oak': карточки листвы, ветер), места и число те же.
  // OAK_VEG = false - прежние дубы-шары coded-eco.js oak
  const OAK_VEG = true;
  if (!SHRINES_ON) withRaised(2, () => {
    const R2 = regs[2];
    [[16.3, 11.0, 1.0], [15.4, 12.6, 1.12], [14.1, 12.0, 0.9], [16.9, 12.6, 0.95], [13.2, 11.3, 0.85], [17.2, 10.2, 0.8], [15.8, 13.7, 0.9], [13.9, 13.3, 0.8], [17.6, 11.6, 0.85]]
      .forEach(([x, z, s], i) => { const o = OAK_VEG ? treeObject('oak', i) : oak({ seed: 3 + i }); o.scale.setScalar(s * (OAK_VEG ? 0.8 : 0.62)); o.rotation.y = i * 1.3; item(R2, onG(o, x, z, -0.04)); });
    R2.oaks = true;
  });

  regs.forEach((r) => { world.add(r.group); r.items.forEach((o) => { o.userData.s0 = o.scale.clone(); o.scale.setScalar(0.0001); }); });

  // можно ли поднять эту землю сейчас: она ещё в море, а соседняя, от которой она растёт, уже есть
  // бэклог: Отмель (В6 теста руками 5): при SHOAL_ON = false Отмель не поднимается ни игроком, ни сразу (витрина, ?all)
  // ревью: off - и для счёта земель (main.js hud: кнопка "Начать заново" и подсказка); r.off - любая другая выключенная земля
  const off = (r) => (!SHOAL_ON && r.key === 'shoal') || !!r.off;
  const available = (r) => r.state === 0 && !off(r) && (!r.need || byKey[r.need].state >= 2);
  function raise(i) {
    const r = regs[i]; if (r.state || off(r)) return false;
    r.state = 1; r.t = 0; ctx.hooks.onRiseStart && ctx.hooks.onRiseStart(r);
    return true;
  }
  // поднять сразу, без показа: для режима "весь остров" и проверок
  function instant(i) {
    const r = regs[i]; if (r.state >= 3 || off(r)) return; levels[r.i] = 1; r.state = 3; r.t = 99; r.grow = 1; windU.uGrow.value[r.i] = 1;
    ground.updateRegion(r.i, true, 1); water.bakeRegion(r.i); r.items.forEach((o) => o.scale.copy(o.userData.s0)); water.U.uSpot.value[r.i].z = 0;
    ctx.onGrow && ctx.onGrow(); ctx.hooks.onReady && ctx.hooks.onReady(r, true);
  }
  const RISE = 4.6, growArr = new Array(regs.length).fill(0);
  function update(dt, time, eve) {
    const faith = ctx.faith ? ctx.faith.n : 1;
    for (const r of regs) {
      const spot = water.U.uSpot.value[r.i];
      if (r.state === 0) { const want = available(r) ? (faith >= landCost(r.key) ? 1 : 0.3) : 0; spot.z += (want - spot.z) * Math.min(1, dt * 2.5); }   // поправка 3.6: дальние земли - 4 веры
      else if (r.state === 1) {
        r.t += dt; const k = clamp(r.t / RISE, 0, 1);
        levels[r.i] = easeInOut(k); spot.z = Math.max(0, spot.z - dt * 1.5);
        ground.updateRegion(r.i, k === 1, 0); water.bakeRegion(r.i);
        ctx.hooks.onRising && ctx.hooks.onRising(r, k, dt);
        if (k === 1) { r.state = 2; r.t = 0; ctx.hooks.onLand && ctx.hooks.onLand(r); }
      } else if (r.state === 2) {
        r.t += dt;
        const g0 = r.grow; r.grow = clamp(r.t / 2.4, 0, 1); windU.uGrow.value[r.i] = 1 - Math.pow(1 - r.grow, 2);
        if (g0 < 1) { ground.updateRegion(r.i, r.grow === 1, r.grow); ctx.onGrow && ctx.onGrow(); }
        r.items.forEach((o, n) => { const k = clamp((r.t - 0.5 - n * 0.07) / 0.9, 0, 1); o.scale.copy(o.userData.s0).multiplyScalar(Math.max(0.0001, easeOutElastic(k))); });
        if (r.t > 0.5 + r.items.length * 0.07 + 1.0 && r.grow >= 1) { r.state = 3; ctx.hooks.onReady && ctx.hooks.onReady(r, false); }
      }
      if (r.state >= 2) {
        const glow = (0.14 + 0.86 * eve);
        if (r.light) r.light.intensity = [9, 16, 12][r.i] * glow * Math.min(1, r.t / 2) * (0.85 + 0.15 * Math.sin(time * 2 + r.i)) * (r.glowK === undefined ? 1 : r.glowK);
        if (r.crystal) { r.crystal.rotation.y = time * 1.2; r.crystal.position.y = r.crystalY + Math.sin(time * 1.6) * 0.07; }
        if (r.runes) r.runes.opacity = 0.55 + 0.45 * Math.sin(time * 1.8);
        if (r.blossoms) r.blossoms.material.opacity = (0.6 + 0.4 * Math.sin(time * 1.1)) * (r.bloomK === undefined ? 1 : Math.min(1.6, r.bloomK));
      }
    }
  }
  const grows = () => { regs.forEach((r) => { growArr[r.i] = r.grow; }); return growArr; };
  // по какой земле кликнули: точка на воде рядом с местом силы
  function spotAt(x, z) { for (const r of regs) if (available(r) && Math.hypot(x - r.x, z - r.z) < 2.3) return r.i; return -1; }
  return { regs, byKey, raise, instant, update, spotAt, available, grows, off };
}
