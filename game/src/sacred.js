// Магическое древо с оленем - первое священное создание (направление "Дух", решение Лёши 05:02): картинка, знак, склейка с духом.
// Правила и числа - sacred-rules.js (проверки - tests/sacred.test.mjs). Подключается из spirit.js несколькими хуками:
// places() - знак вселения у Древа, rules() - шаг, бег и выносливость тела, lethal() - смертельный удар, update() - кадр.
// - Древо: бывшая святыня "Древо духов" (regions.js, выключена флагом SHRINES_ON) - розовая светящаяся крона, лианы с огоньками,
//   светящиеся корни и круг грибов, мерцает. Стоит на Мысу Древа (terrain.js, layout.js LAY.sacred) и растёт вместе с землёй;
// - олень: дух-олень святыни Древа (beasts.js makeStag, светлое тело и светящиеся рога). Пасётся у Древа;
// - вселение: у знака "Пробел: Вселиться в оленя - 20", оплата слотами духа. Материя духа перетекает в оленя, дальше олень - тело:
//   сгусток исчезает внутри, олень светится материей духа (контур и голубое свечение тела, тест руками 3, п. 8), огоньки
//   кошелька кружат вокруг, управление то же (клавиши и джойстик ведут духа, олень там, где дух);
// - на бегу таран (чудик впереди бит и отлетает), удар по пустому кошельку убивает оленя, а не духа; новый олень - через рассвет.
import * as THREE from 'three';
import * as D from './sacred-rules.js';
import * as SR from './siege-rules.js';
import { height, withAll } from './terrain.js';
import { crown, treeObject, matLeaf, depthLeaf, matBark } from './veg.js';
import { tube, V, merge, mulberry32 } from './util.js';
import { makeStag, poseStag } from './beasts.js';
const LOC_HINTS = false;   // 28.11 Лёша: плашки про части острова и что там можно сделать (олень, логово, подъём земли) убраны

const { SACRED, SPOT } = D;
const KEY = 'island-sacred-v1', HINT = 'island-hint-sacred';
// ?new и "Начать заново" стирают оленя вместе с островом. main.js убирает ?new из адреса и пометку рестарта позже,
// чем этот модуль загружается, поэтому смотрим здесь, при загрузке
(() => {
  try {
    if (/[?&]new\b/.test(location.search)) { localStorage.removeItem(KEY); localStorage.removeItem(HINT); return; }
    let rs = false; try { rs = sessionStorage.getItem('island-restart') === '1'; } catch (err) { /* нет памяти сессии */ }
    const t = +localStorage.getItem('island-restart'); if (rs || (t && Date.now() - t < 90000)) localStorage.removeItem(KEY);
  } catch (err) { /* нет памяти или адреса - node */ }
})();
const TAU = Math.PI * 2, hyp = Math.hypot;
// тест руками 5 (Лёша 21:56): П7 - корни Древа цвета коры, без бирюзового свечения (голубое - только олень при вселении);
// П8 - постоянного кольца знака у Древа нет: оно проступает, только когда дух в круге оплаты (там же кружки и цена).
// true - как было
const ROOT_GLOW = false, TREE_RING = false;
// П9: огоньки кошелька в олене - не кружат постоянно: шагом их нет (в олене), на бегу раскручиваются из оленя в защитный
// круг радиусом тарана (SACRED.ram.r) и вращаются, бег кончился - сворачиваются в оленя за 0.35 с. Только вид, таран тот же.
// false - как было: огоньки всегда кружат вокруг оленя
const WALLET_RING = true, RING_OPEN_S = 0.3, RING_CLOSE_S = 0.35;
const hdr = (r, g, b) => new THREE.Color().setRGB(r, g, b);

// ---------------------------------------------------------------- Древо (порт святыни "Древо духов" из regions.js)
function makeTree(texDot) {
  const rnd = mulberry32(2611), RR = (a, b) => a + (b - a) * rnd();
  const tree = new THREE.Group();
  const lobes = [{ c: V(0, 4.5, 0), rx: 1.35, ry: 0.95, n: 150 }], wood = [], roots = [];
  wood.push(tube([V(0, -0.1, 0), V(0.1, 1.1, 0.06), V(-0.06, 2.3, -0.04), V(0, 3.7, 0)], (t) => 0.52 * (1 - t * 0.62), 14, 14));
  for (let k = 0; k < 5; k++) {
    const a = k / 5 * TAU + 0.3, R1 = RR(1.8, 2.3), end = V(Math.cos(a) * R1, RR(3.0, 3.6), Math.sin(a) * R1);
    wood.push(tube([V(0, 2.0 + k * 0.12, 0), V(Math.cos(a) * R1 * 0.45, 2.75, Math.sin(a) * R1 * 0.45), end], (t) => 0.2 * (1 - t * 0.7), 8, 8));
    lobes.push({ c: end.clone().add(V(0, 0.35, 0)), rx: RR(1.0, 1.25), ry: RR(0.7, 0.85), n: 115 });
  }
  // корни расходятся по земле и светятся (бирюзой, в тон духу): отличает Древо сверху и ночью
  for (let k = 0; k < 9; k++) { const a = k / 9 * TAU + RR(-0.2, 0.2), L = RR(1.3, 2.2); roots.push(tube([V(Math.cos(a) * 0.3, 0.7, Math.sin(a) * 0.3), V(Math.cos(a) * L * 0.5, 0.18, Math.sin(a) * L * 0.5), V(Math.cos(a) * L, -0.08, Math.sin(a) * L)], (t) => 0.14 * (1 - t * 0.75), 7, 8)); }
  // крона светится сама (своё свечение поверх листвы): розовая и днём, и ночью; мерцание - яркость свечения
  const matCrown = matLeaf.clone(); matCrown.onBeforeCompile = matLeaf.onBeforeCompile; matCrown.customProgramCacheKey = () => 'sacred-crown';
  if (matCrown.emissive) { matCrown.emissive = hdr(0.55, 0.12, 0.38); matCrown.emissiveIntensity = 0.6; }
  const leaf = new THREE.Mesh(crown(lobes, { size: 0.4, dark: hdr(0.62, 0.12, 0.42), light: hdr(2.0, 0.78, 1.5) }), matCrown); leaf.customDepthMaterial = depthLeaf; leaf.castShadow = true;
  const trunk = new THREE.Mesh(merge(wood), new THREE.MeshStandardMaterial({ map: matBark.map, bumpMap: matBark.bumpMap, bumpScale: 3, color: 0xa89678, roughness: 0.95, envMapIntensity: 0.3 })); trunk.castShadow = trunk.receiveShadow = true;
  const matRoot = new THREE.MeshStandardMaterial({ map: matBark.map, bumpMap: matBark.bumpMap, bumpScale: 3, color: ROOT_GLOW ? 0x8a7a64 : 0xa89678, roughness: 0.95, envMapIntensity: 0.3, emissive: ROOT_GLOW ? hdr(0.12, 0.55, 0.65) : hdr(0, 0, 0), emissiveIntensity: ROOT_GLOW ? 0.3 : 0 });
  const root = new THREE.Mesh(merge(roots), matRoot); root.castShadow = true; root.receiveShadow = true;
  // лианы с огоньками на концах и светящиеся цветы в кроне
  const vines = [], beads = [];
  for (let k = 0; k < 14; k++) { const l = lobes[1 + (k % 5)], x = l.c.x + RR(-0.8, 0.8), z = l.c.z + RR(-0.8, 0.8), y1 = l.c.y - 0.5, L = RR(0.7, 1.5); vines.push(tube([V(x, y1, z), V(x + RR(-0.05, 0.05), y1 - L * 0.5, z), V(x, y1 - L, z)], 0.012, 4, 4)); beads.push(new THREE.SphereGeometry(0.06, 8, 6).translate(x, y1 - L - 0.03, z)); }
  const vine = new THREE.Mesh(merge(vines), new THREE.MeshStandardMaterial({ color: 0x3a6a3a, roughness: 0.9 })); vine.castShadow = true;
  const matBead = new THREE.MeshBasicMaterial({ color: hdr(3.0, 0.9, 2.2) });
  const bead = new THREE.Mesh(merge(beads), matBead);
  const n = 130, pos = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) { const l = lobes[k % lobes.length], a = rnd() * TAU, u = RR(-0.3, 1), s2 = Math.sqrt(1 - u * u); pos[k * 3] = l.c.x + Math.cos(a) * s2 * l.rx; pos[k * 3 + 1] = l.c.y + u * l.ry; pos[k * 3 + 2] = l.c.z + Math.sin(a) * s2 * l.rx; }
  const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const matBloom = new THREE.PointsMaterial({ color: hdr(3.2, 1.2, 2.6), size: 0.16, sizeAttenuation: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, map: texDot, opacity: 0.8 });
  const blossoms = new THREE.Points(bg, matBloom); blossoms.frustumCulled = false;
  tree.add(leaf, trunk, root, vine, bead, blossoms);
  // ведьмин круг светящихся грибов
  const matCapA = new THREE.MeshBasicMaterial({ color: hdr(0.5, 2.6, 3.2) }), matCapB = new THREE.MeshBasicMaterial({ color: hdr(3.0, 0.9, 2.2) });
  const stemGeo = new THREE.CylinderGeometry(0.018, 0.026, 0.12, 6).translate(0, 0.06, 0), capGeo = new THREE.SphereGeometry(0.06, 10, 6, 0, TAU, 0, 1.5).scale(1, 0.75, 1).translate(0, 0.11, 0);
  const matStem = new THREE.MeshStandardMaterial({ color: 0xe8e2d2, roughness: 0.8 });
  // круг грибов - три сетки на все 12 (ножки, бирюзовые и розовые шляпки): места по рельефу готового мыса, у = высота земли
  function mushrooms(at) {
    const stems = [], capsA = [], capsB = [];
    for (let k = 0; k < 12; k++) { const a = k / 12 * TAU, s = RR(1.0, 1.8), [x, y, z] = at(a); stems.push(stemGeo.clone().scale(s, s, s).translate(x, y, z)); (k % 2 ? capsA : capsB).push(capGeo.clone().scale(s, s, s).translate(x, y, z)); }
    const g = new THREE.Group(); g.add(new THREE.Mesh(merge(stems), matStem), new THREE.Mesh(merge(capsA), matCapA), new THREE.Mesh(merge(capsB), matCapB)); return g;
  }
  return { tree, mushrooms, matRoot, matBead, matBloom, matCapA, matCapB, matCrown };
}

// ---------------------------------------------------------------- вид
// api - что даёт spirit.js: sp (дух), g и lights (сгусток и огоньки кошелька), glowMat, can (суша и частокол), toast, spill
export function createSacred(ctx, api) {
  const { regions, world } = ctx, reg = regions.byKey[SACRED.land];
  if (!reg || !SPOT) return null;
  const { sp, siege } = api, SG = siege.state, F = ctx.faith, ES = ctx.econ.state, fx = ctx.life.fx, audio = ctx.life.audio;
  const d = D.createDeer();
  const landUp = () => reg.state >= 3;
  // Древо на мысу: растёт вместе с землёй (регион сам раздувает свои items при подъёме - regions.js)
  const T = SPOT.tree, ty = withAll(() => height(T.x, T.z));
  const M = makeTree(ctx.texDot);
  const holder = new THREE.Group(); holder.position.set(T.x, ty - 0.06, T.z); holder.rotation.y = 0.6;
  M.tree.scale.setScalar(SACRED.treeScale); holder.add(M.tree);
  // свет у корней на земле: розовое пятно, видно сверху и ночью (без источника света: число источников в сцене не меняется)
  const glowMat = new THREE.MeshBasicMaterial({ map: ctx.texDot, color: hdr(1.0, 0.35, 0.8), transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(6.5, 6.5).rotateX(-Math.PI / 2), glowMat); glow.position.y = 0.1; glow.renderOrder = 6; holder.add(glow);
  const items = [holder];
  { const m = M.mushrooms((a) => { const x = Math.cos(a) * 2.0, z = Math.sin(a) * 1.9; return [x, withAll(() => height(T.x + x, T.z + z)), z]; }); m.position.set(T.x, 0, T.z); items.push(m); }
  // кусты по краю мыса
  for (const [dx, dz, v] of [[1.9, -1.4, 0], [-1.7, 1.2, 1], [-2.1, -0.9, 2]]) { const x = T.x + dx, z = T.z + dz, h = withAll(() => height(x, z)); if (h < 0.35) continue; const t = treeObject('bush', v); t.scale.setScalar(1.4); t.position.set(x, h, z); items.push(t); }
  // знак вселения: светящееся кольцо на земле у конца ветки дороги (кружки над ним рисует spirit.js, когда дух рядом)
  const S0 = SPOT.sign, sy = withAll(() => height(S0.x, S0.z));
  const signMat = new THREE.MeshBasicMaterial({ color: hdr(0.6, 1.9, 2.4), transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const sign = new THREE.Mesh(new THREE.RingGeometry(0.48, 0.58, 40).rotateX(-Math.PI / 2), signMat); sign.position.set(S0.x, sy + 0.05, S0.z); sign.renderOrder = 6; items.push(sign);
  for (const o of items) { reg.group.add(o); reg.items.push(o); o.userData.s0 = o.scale.clone(); o.scale.setScalar(reg.state >= 3 ? 1 : 0.0001); if (reg.state >= 3) o.scale.copy(o.userData.s0); }

  // олень Древа: без своего источника света (makeStag ставит PointLight - убираем: иначе пересборка всех шейдеров)
  const stag = makeStag(); stag.root.remove(stag.light); world.add(stag.root); stag.root.scale.setScalar(0.0001);
  let matDeer = null; stag.root.traverse((o) => { if (o.isMesh && o.material && o.material.emissive && !matDeer) matDeer = o.material; });
  // тест руками 3, п. 8: дух входит в оленя - сгусток исчезает, олень светится материей духа. Оболочка: та же скин-сетка оленя,
  // раздутая по нормалям, рисуется изнанкой и складывается со светом (как оболочка духа, spirit.js matShell) - светящийся контур
  // тела; плюс тело оленя светится голубым сильнее. 28.11 Лёша: INSIDE = false - дух садится на спину оленя, не вселяется
  const INSIDE = false, deerEmi = matDeer ? matDeer.emissive.clone() : null, spiritEmi = new THREE.Color(0x9fdcff);
  const auraMat = new THREE.MeshBasicMaterial({ color: hdr(0.55, 0.95, 1.35), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide });
  auraMat.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_SKINNING\ntransformed += normalize(objectNormal) * ' + (0.022 * 1.1 / SACRED.scale).toFixed(4) + ';\n#endif'); };
  let aura = null;
  if (INSIDE) { let sk = null; stag.root.traverse((o) => { if (o.isSkinnedMesh && !sk) sk = o; });
    if (sk) { aura = new THREE.SkinnedMesh(sk.geometry, auraMat); aura.bind(sk.skeleton, sk.bindMatrix); aura.renderOrder = 6; aura.frustumCulled = false; aura.visible = false; sk.parent.add(aura); } }
  let auraK = 0, ringU = 0, spin = 0, ringScaled = false;   // ringU - раскрытие круга огоньков (П9), spin - его поворот
  const G = SPOT.graze;
  const W = { th: 0.4, k: 0, mode: 'walk', timer: 4, vel: 0, gz: 0, lk: 0, x: G.x + G.r, z: G.z, ry: 0, grow: 0, wk: 0, lean: 0, fall: 0, fx: 0, fz: 0 };
  const grazeAt = (th) => ({ x: G.x + Math.cos(th) * G.r, z: G.z + Math.sin(th) * G.r * 0.85 });
  let focusL = 0, focusK = 0;   // знак вселения: 0 - тихо, 1 - дух в круге оплаты, 2 - платит (spirit.js)
  let from = null, time = 0, eveK = 0, wasNight = ES.phase !== 'day', saved = '', pending = null, first = true, ramFx = [], flash = 0, hints = {};
  try { pending = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (err) { pending = null; }
  try { hints = JSON.parse(localStorage.getItem(HINT) || '{}') || {}; } catch (err) { hints = {}; }
  const hintOnce = (k, txt, sec = 9) => { if (!LOC_HINTS || hints[k]) return; hints[k] = 1; try { localStorage.setItem(HINT, JSON.stringify(hints)); } catch (err) { /* нет памяти */ } if (api.toast) api.toast(txt, sec); };
  const save = () => { const s = JSON.stringify(D.serialize(d)); if (s === saved) return; saved = s; try { localStorage.setItem(KEY, s); } catch (err) { /* нет памяти */ } };
  const dbg = { d, spot: SPOT, rams: [], merged: 0, deaths: 0, backs: 0, get state() { return d.state; } };

  // ---------------------------------------------------------------- знак вселения (spirit.js places)
  const KEYP = 'sacredPossess';
  function places() {
    if (!landUp() || D.ridden(d)) return [];
    const why = D.canPossess(d, true) === 'ok' ? 'ok' : '사슴은 새벽에 돌아옵니다';
    return [{ key: KEYP, x: S0.x, z: S0.z, r: SACRED.signR, type: 'possess', cost: SACRED.cost, why, buy }];
  }
  function buy() {
    if (D.canPossess(d, landUp()) !== 'ok') return 'no';
    if (F.n < SACRED.cost) return 'nofaith';
    F.n -= SACRED.cost; from = { x: sp.x, z: sp.z };
    D.possess(d, sp); W.vel = 0; dbg.merged++;
    audio.at('possess', W.x, W.z); for (let i = 0; i < 24; i++) fx.spark(W.x, Math.max(height(W.x, W.z), 0) + 0.7, W.z, 1.4, 2.0, 3.0);   // звук вселения (12:11, п. 20)
    save(); return 'ok';
  }
  const still = (k) => k === KEYP && landUp() && d.state === 'wild';
  // таблица хода для spirit-rules.js move: в олене - его шаг, бег и выносливость
  const rules = (base) => (D.ridden(d) ? D.bodyRules(base) : base);

  // ---------------------------------------------------------------- смертельный удар (spirit.js onHit, до удара по духу)
  function lethal() {
    if (!D.lethal(d, F.n, sp, api.SPIRIT)) return false;
    W.fall = 0; W.fx = sp.x; W.fz = sp.z; dbg.deaths++;
    for (const r of D.burst(sp, SG, okPush)) { const w = SG.walkers.find((q) => q.id === r.id); if (w) ramFx.push({ w, dx: r.to.dx, dz: r.to.dz, t: 0 }); }   // вспышка: чудики рядом отлетают
    audio.at('whoosh', sp.x, sp.z); audio.at('bell', sp.x, sp.z);
    for (let i = 0; i < 40; i++) fx.spark(sp.x, Math.max(height(sp.x, sp.z), 0) + 0.6, sp.z, 1.8, 2.4, 3.0);
    if (api.toast) api.toast('사슴이 치명타를 맞고 사라졌어요. 영혼은 살아 있지만 지갑이 비었습니다 - 도망치세요! 새 사슴은 새벽 이후 나무 옆에 나타나며, 다시 ' + D.SACRED.cost, 7);   // 27.11 ревью 7: цена из правил (было '20' при SACRED.cost 30)
    save(); return true;
  }

  // ---------------------------------------------------------------- таран (на бегу)
  const ringR = SR.RULES.ringR;
  const okPush = (x, z, x0, z0) => api.can(x, z, x0, z0) && (hyp(x, z) < ringR) === (hyp(x0, z0) < ringR);
  function ramStep() {
    if (d.state === 'ridden' && sp.running) {
      for (const r of D.ram(d, sp, SG, time, SR.hitWalker, okPush)) {
        const w = SG.walkers.find((q) => q.id === r.id); if (!w) continue;
        ramFx.push({ w, dx: r.to.dx, dz: r.to.dz, t: 0 }); dbg.rams.push([ES.day, Math.round(ES.dayT), r.id, r.res]);
        flash = 1; audio.at('drum', w.x, w.z, 1.2); audio.at('stomp', w.x, w.z);
        for (let i = 0; i < (r.res === 'dead' ? 26 : 12); i++) fx.spark(w.x, Math.max(height(w.x, w.z), 0) + 0.5, w.z, 2.6, 2.2, 1.2);
      }
    }
  }
  // отлетает за ram.pushS (позиция - правила ночи, картинка siege.js рисует чудика, где он есть)
  function pushStep(dt) {
    for (const k of ramFx) { const s = Math.min(dt, SACRED.ram.pushS - k.t) / SACRED.ram.pushS; k.t += dt; if (s > 0 && k.w.free) { k.w.x += k.dx * s; k.w.z += k.dz * s; } }
    ramFx = ramFx.filter((k) => k.t < SACRED.ram.pushS);
  }

  // ---------------------------------------------------------------- кадр (spirit.js update, после картинки духа)
  // v: { born, face } от духа
  function update(dt, v) {
    time += dt;
    const night = ES.phase !== 'day';
    if (first && v.born) {   // сохранение: мыс не поднят - забыть оленя (сохранение острова стёрто); в олене - сразу в теле у духа
      first = false;
      if (reg.state < 1) { pending = null; try { localStorage.removeItem(KEY); } catch (err) { /* нет памяти */ } }
      else if (pending && D.deserialize(d, pending)) { if (D.ridden(d)) { D.mount(d, sp); W.x = sp.x; W.z = sp.z; W.grow = 1; } }
      pending = null; save();
    }
    // рассвет: погибший олень снова пасётся у Древа
    if (wasNight && !night && D.dawnStep(d)) { W.grow = 0; W.th = 0.4; const p = grazeAt(W.th); W.x = p.x; W.z = p.z; dbg.backs++; if (LOC_HINTS && api.toast) api.toast('마법의 나무 옆에 사슴이 다시 풀을 뜯습니다: 빙의 - ' + D.SACRED.cost, 5);   /* 27.11 ревью 7: цена из правил */ save(); }
    wasNight = night;
    const ev = D.step(d, dt);
    if (ev === 'ridden') { sp.x = W.x; sp.z = W.z; sp.vx = 0; sp.vz = 0; save(); if (LOC_HINTS && api.toast) api.toast('사슴 속의 영혼: 더 빠르고, 달릴 때(Shift) 몸통박치기로 괴물을 쓰러뜨리며, 치명타를 대신 받습니다', 7); }
    if (ev === 'gone') save();
    // подсказки: мыс можно поднять и дух рядом с его знаком; мыс поднят
    if (regions.available(reg) && hyp(sp.x - reg.x, sp.z - reg.z) < 10) hintOnce('far', '물웅덩이 다음에 바다에서 나무의 곶(4)을 올릴 수 있어요: 마법의 나무와 성스러운 생물 사슴이 있습니다', 8);
    if (landUp() && (reg.t < 4 || hyp(sp.x - T.x, sp.z - T.z) < 9)) hintOnce('tree', '나무의 곶이 솟았어요. 나무 옆에 사슴이 있습니다: 지불 ' + D.SACRED.cost + ' 표지에서 - 영혼이 사슴에 빙의합니다. 사슴은 더 빠르고 달릴 때 몸통박치기로 ' + (D.SACRED.ram.hits > 0 ? '쓰러뜨립니다' : '밀쳐냅니다') + ' 괴물을 상대하고 치명타를 대신 받습니다', 10);   // 27.11 ревью 7: цена и таран из правил (было '20' и '쓰러뜨립니다' при cost 30, ram.hits 0)

    const vis = reg.state >= 1; if (items[0].visible !== vis) for (const o of items) o.visible = vis;   // мыс в море - Древа не рисуем совсем
    // ---- олень
    const up = reg.state >= 2 ? (reg.state >= 3 ? 1 : reg.grow) : 0;
    let x = W.x, z = W.z, show = up > 0.001, speed = 0, run = false;
    if (d.state === 'wild') {   // пасётся по кругу у Древа: идёт, щиплет траву, озирается (как дух-олень святыни, life.js)
      W.timer -= dt;
      if (W.timer <= 0) { W.mode = W.mode === 'walk' ? (Math.random() < 0.5 ? 'graze' : 'look') : 'walk'; W.timer = W.mode === 'walk' ? 4 + Math.random() * 4 : 3 + Math.random() * 2; }
      W.vel += ((W.mode === 'walk' ? 0.12 : 0) - W.vel) * Math.min(1, dt * 2.5); W.th += W.vel / G.r * dt;
      const p = grazeAt(W.th); x = p.x; z = p.z; speed = W.vel;
      W.ry = Math.atan2(-Math.sin(W.th), Math.cos(W.th) * 0.85);
      W.grow = Math.min(1, W.grow + dt * 0.8);
    } else if (d.state === 'merge') {   // материя перетекает в оленя: дух летит к нему, олень стоит и смотрит
      const k = Math.min(1, d.t / SACRED.mergeS), e = k * k * (3 - 2 * k);
      sp.x = from.x + (W.x - from.x) * e; sp.z = from.z + (W.z - from.z) * e; sp.vx = 0; sp.vz = 0; sp.running = false;
      W.ry += ((((Math.atan2(from.x - W.x, from.z - W.z) - W.ry + Math.PI) % TAU + TAU) % TAU) - Math.PI) * Math.min(1, dt * 4);
      if (Math.random() < dt * 40) fx.glow.emit({ x: sp.x, y: Math.max(height(sp.x, sp.z), 0) + 0.5, z: sp.z, vx: (W.x - sp.x) * 1.5, vy: 0.2, vz: (W.z - sp.z) * 1.5, life: 0.5, s0: 0.12, s1: 0.02, a: 0.9, r: 1.4, g: 2, b: 2.8, drag: 1, fadeIn: 0.05 });
      x = W.x; z = W.z;
    } else if (d.state === 'ridden') {   // тело духа: олень там, где дух
      x = sp.x; z = sp.z; speed = hyp(sp.vx, sp.vz); run = sp.running;
      if (speed > 0.05) W.ry += ((((Math.atan2(sp.vx, sp.vz) - W.ry + Math.PI) % TAU + TAU) % TAU) - Math.PI) * Math.min(1, dt * 9);
      W.grow = 1; ramStep();
    } else if (d.state === 'dying') {   // упал на бок, осел и растворился
      x = W.fx; z = W.fz; W.fall = d.t;
      if (Math.random() < dt * 30) fx.glow.emit({ x: x + (Math.random() - 0.5) * 0.6, y: Math.max(height(x, z), 0) + 0.3 + Math.random() * 0.4, z: z + (Math.random() - 0.5) * 0.6, vx: 0, vy: 0.6 + Math.random() * 0.5, vz: 0, life: 0.9, s0: 0.1, s1: 0.01, a: 0.9, r: 1.4, g: 2, b: 2.8, drag: 1, fadeIn: 0.05 });
    } else show = false;   // gone - ждёт рассвета
    pushStep(dt);
    W.x = x; W.z = z;
    const y = Math.max(height(x, z), 0);
    stag.root.visible = show;
    if (show) {
      W.k += speed * dt * 12; W.wk += ((speed > 0.05 ? Math.min(1, speed / 0.5) : 0) - W.wk) * Math.min(1, dt * 6);
      W.gz += ((d.state === 'wild' && W.mode === 'graze' ? 1 : 0) - W.gz) * Math.min(1, dt * 2.5); W.lk += ((d.state === 'wild' && W.mode === 'look' ? 1 : 0) - W.lk) * Math.min(1, dt * 2.5);
      poseStag(stag, W.k, W.wk, W.gz, W.lk, time);
      W.lean += ((run ? 0.12 : 0) - W.lean) * Math.min(1, dt * 6);   // на бегу наклон вперёд и подскок - галоп
      const fall = d.state === 'dying' ? Math.min(1, W.fall / 0.6) : 0, sink = d.state === 'dying' ? Math.max(0, (W.fall - 0.7) / (SACRED.dieS - 0.7)) : 0;
      stag.root.position.set(x, y + (run ? Math.abs(Math.sin(W.k / 8 * TAU)) * 0.08 : 0) - sink * 0.4, z);
      stag.root.rotation.set(W.lean, W.ry, fall * 1.45, 'YXZ');
      stag.root.scale.setScalar(Math.max(0.0001, SACRED.scale * up * W.grow * (1 - sink * 0.85)));
      if (matDeer) matDeer.emissiveIntensity = (D.ridden(d) ? (INSIDE ? 1.9 : 1.5) + 0.4 * Math.sin(time * 4) : 0.9) * (1 - sink) + flash * 2;
    }
    // ---- дух на олене: сгусток на спине, огоньки кошелька кружат вокруг оленя
    if (d.state === 'ridden' && v.born) {
      const s = 0.85, back = (INSIDE ? 0.45 : 0.68) * SACRED.scale;   // п. 8: огоньки кошелька - вокруг тела оленя
      api.g.position.y = y + back + Math.sin(time * 2.2) * 0.03 + (run ? Math.abs(Math.sin(W.k / 8 * TAU)) * 0.08 : 0); api.g.scale.setScalar(s);
      if (!WALLET_RING) for (const m of api.lights) { if (!m.visible) continue; m.position.x *= 2.0; m.position.z *= 2.0; m.position.y = -0.18 / s; }
      else {
        ringU = run ? Math.min(1, ringU + dt / RING_OPEN_S) : Math.max(0, ringU - dt / RING_CLOSE_S); spin += dt * 2.6 * ringU;
        const e = ringU * ringU * (3 - 2 * ringU), R = SACRED.ram.r / s / 0.36, cs = Math.cos(spin), sn = Math.sin(spin);   // 0.36 - радиус кружения огоньков у духа (spirit.js)
        for (const m of api.lights) { if (!m.visible) continue; if (e < 0.03) { m.visible = false; continue; }
          const lx = m.position.x, lz = m.position.z; m.position.x = (lx * cs - lz * sn) * R * e; m.position.z = (lx * sn + lz * cs) * R * e; m.position.y = (-0.18 + 0.06 * e) / s; m.scale.setScalar(1 + 0.9 * e); ringScaled = true; }
      }
      if (Math.random() < dt * (run ? 50 : 15)) { const a = Math.random() * TAU; fx.glow.emit({ x: x + Math.cos(a) * 0.15, y: y + 0.4 + Math.random() * 0.5, z: z + Math.sin(a) * 0.15, vx: -sp.vx * 0.25, vy: 0.3 + Math.random() * 0.3, vz: -sp.vz * 0.25, life: 0.6 + Math.random() * 0.5, s0: 0.1, s1: 0.01, a: 0.9, r: 1.4, g: 2.0, b: 2.8, drag: 1.5, fadeIn: 0.05 }); }
    } else if (d.state === 'merge' && v.born) { ringU = 0; const k = Math.min(1, d.t / SACRED.mergeS); api.g.scale.setScalar(1.2 - 0.35 * k); api.g.position.y += k * 0.68 * SACRED.scale; }
    if (ringScaled && d.state !== 'ridden') { ringScaled = false; ringU = 0; for (const m of api.lights) m.scale.setScalar(1); }   // П9: огоньки снова обычные у духа
    // п. 8: в олене сгусток духа не виден (огоньки кошелька кружат вокруг оленя), олень светится; к концу перетекания сгусток тает
    if (INSIDE) {
      const mk = d.state === 'merge' ? Math.min(1, d.t / SACRED.mergeS) : 0, inside = d.state === 'ridden' || mk > 0.85;
      if (api.body) api.body.visible = !(inside && v.born);
      if (d.state === 'merge' && api.body && mk > 0.55) api.body.scale.setScalar(Math.max(0.05, 1 - (mk - 0.55) / 0.3)); else if (api.body && api.body.scale.x !== 1) api.body.scale.setScalar(1);
      auraK += ((d.state === 'ridden' ? 1 : d.state === 'merge' ? mk : 0) - auraK) * Math.min(1, dt * 4);
      if (aura) { aura.visible = show && auraK > 0.01; auraMat.opacity = auraK * (0.5 + 0.12 * Math.sin(time * 3.1) + (run ? 0.12 : 0) + flash * 0.4); }
      if (matDeer && deerEmi) matDeer.emissive.copy(deerEmi).lerp(spiritEmi, auraK);
    }
    flash = Math.max(0, flash - dt * 3);
    // ---- Древо мерцает: крона, огоньки лиан, корни, свет у земли; ночью ярче. Знак горит, пока олень пасётся
    if (reg.state >= 2) {
      eveK += ((night ? 1 : 0) - eveK) * Math.min(1, dt * 0.5); const eve = eveK, fl = 0.5 + 0.5 * Math.sin(time * 1.3) * Math.sin(time * 0.71 + 1.3);
      M.matBloom.opacity = 0.55 + 0.4 * fl; if (ROOT_GLOW) M.matRoot.emissiveIntensity = 0.06 + 0.16 * fl + 1.3 * eve; if (M.matCrown.emissive) M.matCrown.emissiveIntensity = 0.35 + 0.35 * fl + 0.9 * eve;
      M.matBead.color.setRGB(2.4 + 1.2 * fl, 0.7 + 0.4 * fl, 1.8 + 0.8 * fl);
      glowMat.opacity = (0.22 + 0.18 * fl) * (0.6 + 0.6 * eve);
      // знак: тусклый, пока дух не у него; дух в круге оплаты - ярче, платит - ещё ярче и чаще дышит (spirit.js focus, бриф 26.11 08:14)
      focusK += (focusL - focusK) * Math.min(1, dt * 8);
      const fk = focusK, sb = fk <= 1 ? 0.2 + 0.42 * fk : 0.62 + 0.36 * (fk - 1);
      signMat.opacity = d.state === 'wild' ? (sb + (0.05 + 0.05 * fk) * Math.sin(time * (3 + 4 * Math.max(0, fk - 1)))) * (night ? 0.8 : 1) : 0.1;
      if (!TREE_RING) { signMat.opacity *= Math.min(1, fk); sign.visible = signMat.opacity > 0.01; }   // П8: только когда дух в круге оплаты
      if (Math.random() < dt * 6) { const a = Math.random() * TAU, r = Math.random() * 2.2; fx.glow.emit({ x: T.x + Math.cos(a) * r, y: ty + 2.4 + Math.random() * 1.6, z: T.z + Math.sin(a) * r, vx: 0, vy: -0.15, vz: 0, life: 1.8, s0: 0.08, s1: 0.02, a: 0.8, r: 2.6, g: 0.9, b: 2.0, drag: 0.5, fadeIn: 0.3 }); }
    }
  }
  const focus = (l) => { focusL = l; };
  return { places, still, rules, lethal, update, dbg, ridden: () => D.ridden(d), deer: d, stag, focus, signRing: 0.53 };
}
