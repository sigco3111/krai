// Жизнь на острове: деревня, жители с делами, мамонты и охотники, духи, морской змей, частицы и звук.
// Всё движется каждый кадр: шаг, поворот и поза считаются от времени, а не от счётчика кадров.
// Остров заселяется постепенно: у каждой вещи есть земля, на которой она стоит, и пока земля в море, вещь спрятана.
// Дома не появляются готовыми: это стройки, которые жители доводят до конца, и из готового дома выходят новые люди.
import * as THREE from 'three';
import { height, clamp, lerp, smooth, levels, POND_BOWL } from './terrain.js';
import { mulberry32, V, tube, paint, xf, cyl, sph, merge, easeOutElastic, noise3 } from './util.js';
import { createParticles } from './particles.js';
import { createAudio } from './audio.js';
import { makePerson, pose, poseTo, wear, setLook } from './people.js';
import { rigView } from './villager-rig.js';
import { makeMammoth, poseMammoth, makeStag, poseStag, makeSerpent, makeGull, makeCow, poseCow } from './beasts.js';
import { makeHut, makeTotem, makeBonfire, makeProps, onGround, matVC } from './village.js';
// модели из файлов (assets.js) здесь больше не грузятся: пирс собран кодом
import { landCost } from './locs-rules.js';
const PIER_WITH_FISHERY = true;   // тест руками 3, п. 10 (исполнитель П): false - пирс как раньше, вместе с землёй берега
const PIER_DECK = 0.14, PIER_LEN = 2.5;   // пирс: верх настила чуть над водой, длина 2.5 единицы (как у прежней модели dock.glb: 8.4 м x 0.3)
import { rockMesh } from './rocks.js';
import { LAY } from './layout.js';
import { tent as makeTent, rowboat, pier as makePier } from './coded-eco.js';
import { ADULT_SPEED, KID_SPEED } from './pace.js';
import { RULES as ECON, totemRate } from './econ-rules.js';
import { GATE_SOLID } from './siege-rules.js';   // 27.11 ворота: закрытые ворота и чинящийся участок - стена для жителей
import { SPIRIT_ON, SPIRIT_CHIEF } from './spirit-rules.js';   // 27.11 вождь: SPIRIT_CHIEF - дух в облике вождя (spirit.js)
// тест руками 5, Ж8 (Лёша 22:02): с духом у тотема вера не копится - шаров нет, собирать нечего, подсказки "шар у тотема"
// не появляются (main.js показывает её по F.ripe > 0). Молятся у тотема по-прежнему (вид). true - как было.
// Без духа (?spirit=0) шары остаются: там это единственный источник веры
export const TOTEM_FAITH = false;
const totemFaithOn = () => TOTEM_FAITH || !SPIRIT_ON;
// Тест руками 6, П8 (исполнитель П, правка точечная; сторона жителей - Ж4): шары у тотема - хранилище веры у алтаря (истукан,
// life.praySpot). Сами не копятся (TOTEM_FAITH = false), их приносят охотники и рыбаки: api.altarPut(n) (spirit.js onTribute,
// событие 'tribute' с at: 'altar'). До ALTAR_MAX шаров кружат у истукана, дух забирает подходом (spirit.js источник 'totem');
// лишнее spirit.js роняет очками у алтаря. ALTAR_FAITH = false - как было (с духом шаров нет)
// Решение Лёши 27.11 09:24: П8 отменён - вера у алтаря не копится, дух забирает её у охотника (Ж). Выключено флагом
export const ALTAR_FAITH = false, ALTAR_MAX = 10;
const altarOn = () => ALTAR_FAITH && SPIRIT_ON && !TOTEM_FAITH;
// Этап "люди и груз": жители экономики (econ.js) - бродяги, крестьяне, работники, декор. Их дела решает econ-rules.js,
// а здесь они только ходят (тот же шаг, обход стены и препятствий) и играют клип, который им дал econ.js.
// Прежняя жизнь деревни (запас из 26 взрослых и 5 детей, избы и лесопилки, которые растут сами, рыбацкая хижина) выключена
// флагом OLD_VILLAGE: код оставлен, чтобы сравнить и вернуть.
const OLD_VILLAGE = false;
// Ж1 (тест руками 7): шаман днём бродит, по колоколу у костра речь, ритуал и танец, не успел за ворота - прячется (shamanStep)
const SHAMAN7 = true;

// 27.11 вождь: убор из перьев (9 перьев веером за головой и обод) и красная накидка вождя - геометрия с цветами вершин.
// Носят: вождь-житель (ниже, addPerson chief), дух в облике вождя (spirit.js SPIRIT_CHIEF, призрачный материал) и истуканы
// (TOTEM_CROWN). Размеры - под голову жителя villager-rig.js (кость Head); как надеть на житель - CHIEF_WEAR
export function chiefGear() {
  const fs = []; for (let i = 0; i < 9; i++) { const a = (i - 4) * 0.27; fs.push(paint(xf(new THREE.ConeGeometry(0.016, 0.15, 4), { p: [Math.sin(a) * 0.085, 0.07 + Math.cos(a) * 0.085, -0.025], r: [0, 0, -a] }), i % 2 ? 0xd8452a : 0xf0e8d6)); }
  fs.push(paint(xf(new THREE.TorusGeometry(0.058, 0.013, 5, 14), { p: [0, 0.035, 0], r: [Math.PI / 2, 0, 0] }), 0x8a2f1c));
  return { crown: merge(fs), cape: paint(xf(cyl(0.03, 0.066, 0.085, 10), { s: [1, 1, 0.78] }), 0x8a2f1c) };
}
export const CHIEF_WEAR = { crownScale: 0.9, crownAt: [0, 0.045, 0], capeAt: [0, 0.012, -0.004] };
// 27.11 вождь: живой вождь-житель не нужен, когда дух сам в облике вождя (иначе два одинаковых вождя). Сейчас он и так
// не выходит (появляется только из избы вождя при OLD_VILLAGE и по вопросу вождя cult.js, который не задаётся) - флаг на будущее
const CHIEF_NPC = !(SPIRIT_ON && SPIRIT_CHIEF);
// 27.11 вождь (добавка Лёши 14:24): истуканам - та же корона из перьев, что у вождя (обычная, не призрачная), по размеру
// головы истукана. false - как было
const TOTEM_CROWN = true;
// корона на шапку истукана (village.js makeTotem: околыш радиусом 0.165 на высоте 1.76, лик смотрит в +z): обод короны
// (радиус 0.058 у вождя) ложится на околыш, перья веером за шапкой
const TOTEM_CROWN_K = 2.95, TOTEM_CROWN_Y = 1.66, TOTEM_CROWN_Z = -0.03;
function crownTotem(t) {
  if (!TOTEM_CROWN) return;
  const m = new THREE.Mesh(chiefGear().crown, matVC); m.castShadow = true; m.receiveShadow = true;
  m.scale.setScalar(TOTEM_CROWN_K); m.position.set(0, TOTEM_CROWN_Y, TOTEM_CROWN_Z); m.name = 'totemCrown'; t.group.add(m);
}

const rnd = mulberry32(2024);
const R = (a, b) => a + (b - a) * rnd();
const pick = (a) => a[(rnd() * a.length) | 0];
const TAU = Math.PI * 2;
const turn = (a, b, t) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU; return a + d * t; };
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
const wrapA = (a) => ((a % TAU) + TAU) % TAU;   // угол в 0..2pi

// Старт (тест руками 2, пункт 12, решение Лёши 12:45): истукан древний - потемневший, в мху, по столбу вьётся вьюн
// с листьями; палатка разваливается - холст выцвел и в пятнах, заплаты, палатка покосилась. Кодом поверх моделей
// village.js makeTotem и coded-eco.js tent (у каждой модели своя геометрия - цвета вершин меняем только у неё)
function weather(o, tint, k, seed) {
  const c = new THREE.Color(), t = new THREE.Color(tint);
  o.traverse((m) => { const a = m.isMesh && m.geometry && m.geometry.attributes.color; if (!a) return; const p = m.geometry.attributes.position;
    for (let i = 0; i < a.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = noise3(x * 9 + seed, y * 9, z * 9), st = noise3(x * 3.1, y * 3.1 + seed, z * 3.1);
      c.setRGB(a.getX(i), a.getY(i), a.getZ(i)).lerp(t, k * (0.6 + 0.8 * n)).multiplyScalar(0.8 + 0.25 * n - (st > 0.62 ? 0.22 : 0)); a.setXYZ(i, c.r, c.g, c.b); }
    a.needsUpdate = true; });
}
function overgrow(g) {
  weather(g, 0x6c7358, 0.45, 3);   // старое дерево: серо-зелёное, в пятнах
  const vine = [], leaves = [], moss = [], rr = mulberry32(77);
  // два стебля вьюна по спирали вокруг столба (радиус столба 0.15, высота до шапки 1.75)
  for (const s0 of [0, Math.PI]) { const pts = []; for (let k = 0; k <= 22; k++) { const u = k / 22, a = s0 + u * TAU * 1.7, r = 0.158 + 0.012 * Math.sin(k * 1.7); pts.push(V(Math.cos(a) * r, 0.04 + u * 1.62, Math.sin(a) * r)); }
    vine.push(paint(tube(pts, 0.011, 5, 44), 0x4d5f2a));
    for (let k = 1; k < 22; k += 1) { const u = k / 22, a = s0 + u * TAU * 1.7 + (rr() - 0.5) * 0.4, r = 0.175, y = 0.04 + u * 1.62, ls = 0.03 + rr() * 0.022;
      leaves.push(paint(xf(sph(1, 5, 3), { p: [Math.cos(a) * r, y, Math.sin(a) * r], s: [ls, ls * 0.35, ls * 0.7], r: [rr() * 0.8, -a, 0.6] }), [0x5f8a34, 0x6f9a3c, 0x4f7a2c][k % 3])); } }
  // мох у комля и на шапке, листья свисают с полей шапки
  for (let k = 0; k < 9; k++) { const a = k / 9 * TAU + rr() * 0.4; moss.push(paint(xf(sph(1, 6, 4), { p: [Math.cos(a) * 0.17, 0.05 + rr() * 0.08, Math.sin(a) * 0.17], s: [0.07, 0.035, 0.06], r: [0, -a, 0] }), [0x56703a, 0x637d3f, 0x4a6232][k % 3])); }
  for (let k = 0; k < 7; k++) { const a = k / 7 * TAU + 0.3; moss.push(paint(xf(sph(1, 6, 4), { p: [Math.cos(a) * 0.13, 1.83 + rr() * 0.04, Math.sin(a) * 0.13], s: [0.06, 0.025, 0.05], r: [0, -a, 0] }), 0x5c7a38)); }
  for (let k = 0; k < 5; k++) { const a = k / 5 * TAU + 0.9; moss.push(paint(tube([V(Math.cos(a) * 0.16, 1.75, Math.sin(a) * 0.16), V(Math.cos(a) * 0.19, 1.6, Math.sin(a) * 0.19), V(Math.cos(a) * 0.18, 1.48 - rr() * 0.12, Math.sin(a) * 0.18)], 0.008, 4, 6), 0x4d5f2a)); }
  const m = new THREE.Mesh(merge([...vine, ...leaves, ...moss]), matVC); m.castShadow = true; m.receiveShadow = true; g.add(m);
}
function shabby(tg) {
  weather(tg, 0x8a7a5c, 0.5, 11);   // выцветший грязный холст
  // материалы холста общие с другими моделями (шалаши бродяг) - у палатки свои копии, темнее и грязнее
  tg.traverse((m) => { if (!m.isMesh || !m.material || !m.material.color) return; m.material = m.material.clone(); m.material.color.multiply(new THREE.Color(0x9c8c70)); });
  tg.rotation.z = 0.08; tg.rotation.x = -0.04; tg.position.y -= 0.02;   // покосилась
  const parts = [], rr = mulberry32(5);
  for (let k = 0; k < 5; k++) { const s = k % 2 ? 1 : -1, u = 0.15 + rr() * 0.7, v = 0.15 + rr() * 0.6, x = s * 0.42 * (1 - v) + s * 0.012, y = 0.58 * v, z = 0.5 - u;
    parts.push(paint(xf(new THREE.BoxGeometry(0.1 + rr() * 0.06, 0.08 + rr() * 0.05, 0.004), { p: [x, y, z], r: [0, Math.PI / 2, s * 0.94] }), [0x6b5a44, 0x7f6a3e, 0x55606a, 0x8a4a34, 0x5d4a36][k])); }
  parts.push(paint(xf(cyl(0.014, 0.016, 0.5, 5), { p: [0.55, 0.16, -0.25], r: [0.2, 0, 1.25] }), 0x5a4028));   // упавшая жердь
  parts.push(paint(xf(cyl(0.012, 0.014, 0.22, 5), { p: [0.6, 0.11, 0.2], r: [0, 0, 0.5] }), 0x5a4028));
  const m = new THREE.Mesh(merge(parts), matVC); m.castShadow = true; tg.add(m);
}

export function createLife(ctx) {
  const { world } = ctx;
  const fx = createParticles(ctx), audio = createAudio();
  const OBST = [...ctx.mountain.obstacles], SPOTS = [];
  const matEye = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(2.6, 1.3, 0.3) });
  const matEmber = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(3.0, 0.8, 0.12) });
  const matFaith = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(2.4, 1.5, 0.4) });
  // готовое очко веры светится иначе, чем всё остальное на острове: белое ядро, пульсирующий ореол и столб света, видный издалека
  const matRipe = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(4.2, 4.0, 3.3) });
  // столб - тонкий и гаснет кверху (проверка 26.11: два ровных белых столба по 7 ед. от тотема резали кадр сверху вниз,
  // на закате особенно). Яркость по высоте - цветом вершин: при сложении света тёмная вершина = прозрачная
  const matBeam = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(1.0, 0.95, 0.7), vertexColors: true, transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const beamGeo = new THREE.CylinderGeometry(0.03, 0.06, 6, 8, 4, true); { const P = beamGeo.attributes.position, c = new Float32Array(P.count * 3); for (let i = 0; i < P.count; i++) { const k = Math.pow(1 - (P.getY(i) + 3) / 6, 1.6); c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = k; } beamGeo.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
  // тест руками 3, п.19: у очков, что кружат у истукана, столба света нет (BEAM_ON = false): ядро и ореол остаются
  const BEAM_ON = false;
  const matHalo = new THREE.SpriteMaterial({ map: ctx.texDot, color: new THREE.Color().setRGB(0.42, 0.38, 0.24), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  // места считаем так, будто остров уже целый; в конце вернём настоящие уровни
  const savedLv = levels.slice(); levels.fill(1);
  const ALL = ctx.ALL, regs = ctx.regions.byKey;
  const up = (key) => !key || regs[key].state >= 3;
  // спрятать вещь до тех пор, пока её земля не готова; delay - через сколько секунд после этого она появится
  const staged = [];
  const stage = (o, key, delay = 0, cond = null) => { o.userData.s0 = o.scale.clone(); o.scale.setScalar(0.0001); staged.push({ o, key, delay, cond, t: -1 }); return o; };
  // стройки: grow(k) показывает ход работ от 0 до 1, finish() срабатывает один раз в конце
  const sites = [];
  function site(key, x, z, dur, grow, finish, after = null, rad = 1.15) {
    const st = { key, x, z, dur, grow, finish, after, k: 0, done: false, open: false, spot: { type: 'build', x, z, ring: rad, fx: x, fz: z, w: 14, on: false } };
    st.spot.site = st; SPOTS.push(st.spot); grow(0); sites.push(st); return st;
  }

  // ---------- деревня ----------
  let startTent = null, startBoat = null;   // палатка и лодка старта (v3.5)
  // избы деревни: места из раскладки (layout.js LAY.huts) - [x, z, поворот, размер, вид, вождь]; все внутри первого кольца частокола
  const HUTS = LAY.huts;
  const hutGrow = (h) => (k) => { // изба строится стадиями: венцы сруба, дверь, стропила, крыша, труба (village.js makeHut)
    h.visible = k > 0; h.userData.setStage && h.userData.setStage(clamp(k, 0, 1));
  };
  const huts = (OLD_VILLAGE ? HUTS : []).map(([x, z, rot, s, v, chief]) => {
    const h = makeHut(0.84, 1.42, v, !!chief); h.scale.setScalar(s); onGround(h, x, z, rot); world.add(h);
    OBST.push({ x, z, r: 0.95 * s });
    const d = 1.25 * s, spot = { type: 'hut', x: x + Math.sin(rot) * d, z: z + Math.cos(rot) * d, r: 0.1, fx: x, fz: z, w: 1, on: false }; SPOTS.push(spot);
    return { x, z, rot, s, top: height(x, z) + 1.5 * s, mesh: h, spot, built: false, chief: !!chief, door: [spot.x, spot.z] };
  });
  // дым идёт из трубы: точка трубы в группе избы (village.js makeHut) переводится в мир, когда изба уже стоит на месте
  const smokeAt = (m) => { const p = m.userData.smoke; if (!p) return null; m.updateMatrixWorld(true); return m.localToWorld(new THREE.Vector3(p.x, p.y, p.z)); };
  const fireY = height(0, 0);
  // пункт 24 теста руками 2: главный костёр вдвое меньше (модель, языки пламени, искры, дым, место вокруг). FIRE_K = 1 - как было
  const FIRE_K = 0.5;
  const bonfire = onGround(makeBonfire(matEmber), 0, 0); bonfire.scale.setScalar(FIRE_K); world.add(bonfire); stage(bonfire, 'village', 0.6);
  const fireLight = new THREE.PointLight(0xff8a3c, 6, 15, 2); fireLight.position.set(0, fireY + 0.75 * FIRE_K, 0); world.add(fireLight);
  OBST.push({ x: 0, z: 0, r: 0.8 * FIRE_K + 0.05 });
  SPOTS.push({ type: 'fire', x: 0, z: 0, ring: 1.15, fx: 0, fz: 0, w: 5, key: 'village' });
  const totemAt = { x: LAY.totem.x, z: LAY.totem.z };   // место в раскладке (layout.js)
  const totem = makeTotem(matEye); onGround(totem.group, totemAt.x, totemAt.z, 0.8); world.add(totem.group);
  // первый тотем стоит у палатки (layout.js LAY.totem0): с него всё начинается
  const totem0At = { x: LAY.totem0.x, z: LAY.totem0.z }, totem0 = makeTotem(matEye); totem0.group.scale.setScalar(0.62); onGround(totem0.group, totem0At.x, totem0At.z, 0.5); world.add(totem0.group);
  OBST.push({ x: totem0At.x, z: totem0At.z, r: 0.22 });
  overgrow(totem0.group);   // пункт 12 теста руками 2: истукан на старте - древний, заросший вьюном
  crownTotem(totem); crownTotem(totem0);   // 27.11 вождь: корона из перьев на истуканах (TOTEM_CROWN), после вьюна - не выцветает
  const praySpot = { type: 'pray', x: totem0At.x, z: totem0At.z, ring: 0.78, fx: totem0At.x, fz: totem0At.z, w: 8 }; SPOTS.push(praySpot);
  // очко веры копится над тотемом: шар растёт, готовые очки кружат рядом
  const orb = new THREE.Mesh(sph(1, 12, 8), matFaith); world.add(orb);
  const _orbC = new THREE.Vector3();   // середина шаров у тотема: от неё - расстояние до камеры (тише вблизи)
  const bank = Array.from({ length: altarOn() ? ALTAR_MAX : 3 }, () => { const m = new THREE.Mesh(sph(0.13, 14, 10), matRipe); m.scale.setScalar(0.0001); const halo = new THREE.Sprite(matHalo); halo.scale.setScalar(1.3); m.add(halo); const beam = new THREE.Mesh(beamGeo, matBeam); beam.position.y = 3.0; beam.visible = BEAM_ON; m.add(beam); m.userData.halo = halo; world.add(m); return m; });
  OBST.push({ x: totemAt.x, z: totemAt.z, r: 0.3 });
  // свет в окнах: в двух первых построенных домах. Источники стоят в сцене с начала (их число не меняется - шейдеры не
  // пересобираются), место им даём, когда дом достроен (econ.js -> api.addHut)
  const chiefHut = huts.find((h) => h.chief) || null;
  const hutLights = [0, 1].map(() => { const l = new THREE.PointLight(0xffa050, 0, 5, 2); l.position.set(0, -5, 0); world.add(l); return l; });
  const lightHut = (l, h) => { l.position.set(h.x + Math.sin(h.rot) * 0.5, height(h.x, h.z) + 0.45, h.z + Math.cos(h.rot) * 0.5); l.userData.h = h; };

  const props = makeProps();
  let stageKey = 'village', stageDelay = 6;
  const place = (o, x, z, ry = rnd() * 6) => { world.add(onGround(o, x, z, ry)); stage(o, stageKey, stageDelay); stageDelay += stageKey === 'village' ? 3.5 : 0.6; return o; };
  // горшки, поленницы, сушилки и рамы - по раскладке (layout.js LAY.decor); у сушилок и рам работают жители (craft)
  const decorAt = LAY.decor.map((d) => ({ d, o: place(d.kind === 'pots' ? props.pots(d.n) : props[d.kind](), d.x, d.z, d.ry ?? rnd() * 6) }));
  // брёвна-скамьи вокруг костра, между сидящими и хороводом
  // на них садятся жители экономики (econ.js, пункт 7 теста руками): fireSeats - середина, поворот (ось бревна = X) и длина
  const fireSeats = [];
  // пункт 22 теста руками 2: бревно было толщиной 0.2 (верх на 0.19), а бёдра в клипе sit - на 0.14 над землёй: жители сидели
  // "в бревне". Бревно тоньше (0.62 от прежнего: верх на 0.115) - бёдра ложатся на него сверху
  [0.35, 1.75, 3.3, 4.55].forEach((a) => { const len = R(0.6, 0.8), ry = -a + Math.PI / 2 + R(-0.15, 0.15), sm = props.seat(len); sm.scale.set(1, 0.62, 0.62); place(sm, Math.cos(a) * 1.42, Math.sin(a) * 1.42, ry); fireSeats.push({ x: Math.cos(a) * 1.42, z: Math.sin(a) * 1.42, ry, len, a }); });
  // место работы - в полушаге от вещи, со стороны костра; житель стоит к ней лицом
  const craft = decorAt.filter(({ d }) => d.craft).map(({ d }) => { const k = 0.55 / Math.hypot(d.x, d.z); return { type: d.craft, x: d.x * (1 - k), z: d.z * (1 - k), r: 0.2, fx: d.x, fz: d.z, w: 1, on: false, anim: d.kind === 'frame' ? 'saw' : 'reach_up' }; }); SPOTS.push(...craft);
  for (const { d } of decorAt) if (d.kind === 'rack' || d.kind === 'frame') OBST.push({ x: d.x, z: d.z, r: 0.45 });
  // барабаны у костра: к вечеру за них садятся трое. Тест руками 3, п.23: барабаны у костра убраны (DRUMS_ON = false):
  // не показываются после истукана, барабанщиков нет - вечером все свободные идут в хоровод
  const DRUMS_ON = false;
  const DRUM_A = [0.95, 2.85, 5.0];
  const drums = DRUM_A.map((a, i) => {
    const s = [1, 0.8, 0.9][i];
    const d = new THREE.Mesh(merge([paint(xf(cyl(0.11, 0.085, 0.2, 12), { p: [0, 0.1, 0] }), 0x6a4426, (c, x, y) => { if (Math.abs(y - 0.1) < 0.02 || Math.sin(Math.atan2(x, 1) * 40) > 0.9) c.set(0xb04a2a); }), paint(xf(cyl(0.115, 0.115, 0.018, 12), { p: [0, 0.205, 0] }), 0xe2d2aa)]), matVC);
    d.castShadow = d.receiveShadow = true; onGround(d, Math.cos(a) * 0.96, Math.sin(a) * 0.96); world.add(d); d.visible = false;
    return { mesh: d, s, x: Math.cos(a) * 0.96, z: Math.sin(a) * 0.96, px: Math.cos(a) * 1.24, pz: Math.sin(a) * 1.24, by: 0, who: null };
  });
  // старт (поправка 3.5): на клочке суши палатка на 2 жильцов вместо двух стартовых изб и лодка, на которой приплыли.
  // В палатку жители заходят, как раньше в первую избу (место 'cave'). Обе стоят с первого кадра (земля под ними - база)
  { const T = LAY.tent, tg = makeTent(); onGround(tg, T.x, T.z, T.rot); world.add(tg); OBST.push({ x: T.x, z: T.z, r: 0.6 }); shabby(tg);
    const dz = tg.userData.door.z, dx = tg.userData.door.x, c = Math.cos(T.rot), s = Math.sin(T.rot);
    startTent = tg; SPOTS.push({ type: 'cave', x: T.x + dx * c + dz * s, z: T.z - dx * s + dz * c, r: 0.12, fx: T.x, fz: T.z, w: 2 }); }
  // лодка лежит на песке; когда соседние земли поднимаются, берег под ней подрастает (0.24 -> 0.43) - высоту
  // догоняем в update. Высота здесь - по уровням земель на старте (сейчас levels временно все поднятые)
  { const B = LAY.boat; startBoat = rowboat(); const lv = levels.slice(); for (let i = 0; i < lv.length; i++) levels[i] = savedLv[i]; startBoat.position.set(B.x, height(B.x, B.z) - 0.03, B.z); for (let i = 0; i < lv.length; i++) levels[i] = lv[i];
    startBoat.rotation.set(-0.06, B.rot, 0.05); world.add(startBoat); OBST.push({ x: B.x, z: B.z, r: 0.55 }); }
  SPOTS.push({ type: 'forest', x: LAY.chopE.x, z: LAY.chopE.z, r: 0.55, fx: LAY.forestE.x, fz: LAY.forestE.z, w: 2, key: 'forestE' }, { type: 'forest', x: LAY.chopW.x, z: LAY.chopW.z, r: 0.5, fx: LAY.forestW.x, fz: LAY.forestW.z, w: 1.5, key: 'forestW' }, { type: 'bush', x: LAY.berry.x - 0.2, z: LAY.berry.z - 0.1, r: 0.45, fx: LAY.berry.x + 1.2, fz: LAY.berry.z + 0.3, w: 2, key: 'east' });
  // лесопилка: козлы с бревном и двуручной пилой, рядом поленница. Её строят, когда лес поднялся
  const sawmill = (x, z, ry, key) => {
    const g = onGround(new THREE.Group(), x, z, ry), parts = [];
    for (const sx of [-0.42, 0.42]) for (const sz of [-1, 1]) parts.push(paint(tube([V(sx, 0, sz * 0.24), V(sx, 0.28, sz * 0.06), V(sx, 0.5, -sz * 0.1)], 0.022, 5, 3), 0x5a3f28));
    parts.push(paint(xf(cyl(0.085, 0.095, 1.25, 9), { p: [0, 0.4, 0], r: [0, 0, Math.PI / 2] }), 0x7a5a38), paint(xf(new THREE.BoxGeometry(0.02, 0.5, 0.11), { p: [0.12, 0.52, 0], r: [0.25, 0, 0] }), 0xb9b4a8), paint(xf(cyl(0.02, 0.02, 0.16, 5), { p: [0.12, 0.76, -0.07], r: [Math.PI / 2, 0, 0] }), 0x4a3524));
    const m = new THREE.Mesh(merge(parts), matVC); m.castShadow = m.receiveShadow = true; g.add(m); const w = props.woodpile(); w.position.set(0.95, 0, 0.35); w.rotation.y = 0.6; g.add(w); const w2 = props.woodpile(); w2.position.set(-0.9, 0, 0.5); w2.rotation.y = 2.1; g.add(w2);
    world.add(g); OBST.push({ x, z, r: 0.5 });
    const st = site(key, x, z, 9, (k) => { g.visible = k > 0; g.scale.setScalar(Math.max(0.001, k >= 1 ? 1 : k * 0.9)); }, () => { audio.at('build', x, z); }, null, 1.25);
    st.saw = true; return st;   // на лесопилке половина строителей пилит, остальные стучат молотом
  };
  // лесопилки - на местах построек своих лесов между кольцами частокола (layout.js LAY.plots.build), боком к костру
  if (OLD_VILLAGE) for (const b of LAY.plots.build) if (b.kind === 'sawmill') sawmill(b.x, b.z, Math.atan2(b.x, b.z) + Math.PI / 2, b.key);

  // пруд с камышом и кувшинками
  // П7 (тест руками 6, исполнитель П, правка точечная): водопой - чаша в рельефе (terrain.js POND_BOWL), вода - море water.js;
  // глиняный борт и диск воды не ставим, камыш, кувшинки и камни - от уровня воды (0)
  const pondC = LAY.pond, pondY = POND_BOWL ? 0 : height(pondC.x, pondC.z);
  { const g = new THREE.Group(); g.position.set(pondC.x, pondY, pondC.z); world.add(g); stage(g, 'pond', 0.4);
    const mud = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.2, 0.07, 28), new THREE.MeshStandardMaterial({ color: 0x6a5a3a, roughness: 0.9 })); mud.position.y = 0.0; mud.receiveShadow = true; if (!POND_BOWL) g.add(mud);
    const w = new THREE.Mesh(new THREE.CircleGeometry(0.98, 28), new THREE.MeshPhysicalMaterial({ color: 0x2f7f86, roughness: 0.04, clearcoat: 1, envMapIntensity: 1.5 })); w.rotation.x = -Math.PI / 2; w.position.y = 0.04; w.receiveShadow = true; if (!POND_BOWL) g.add(w);
    const reedM = new THREE.MeshStandardMaterial({ color: 0x5f7a34, roughness: 0.9 }), padM = new THREE.MeshStandardMaterial({ color: 0x4f8a3a, roughness: 0.7 }), cat = new THREE.MeshStandardMaterial({ color: 0x4a3220, roughness: 0.9 });
    // камыш, початки и кувшинки склеены по материалу: три вызова отрисовки вместо сорока
    const reeds = [], cats = [], pads = [];
    for (let i = 0; i < 26; i++) { const a = R(0, 6.28), rr = R(0.9, 1.12), hh = R(0.28, 0.55), x = Math.cos(a) * rr, z = Math.sin(a) * rr; reeds.push(xf(new THREE.CylinderGeometry(0.008, 0.012, hh, 4), { p: [x, hh / 2, z], r: [R(-0.15, 0.15), 0, R(-0.15, 0.15)] })); if (i % 3 === 0) cats.push(new THREE.CapsuleGeometry(0.018, 0.07, 3, 6).translate(x, hh, z)); }
    for (let i = 0; i < 7; i++) { const a = R(0, 6.28), rr = R(0.2, 0.75); pads.push(xf(new THREE.CircleGeometry(R(0.06, 0.1), 10, 0.4, 5.6), { p: [Math.cos(a) * rr, 0.046, Math.sin(a) * rr], r: [-Math.PI / 2, 0, R(0, 6)] })); }
    const rm = new THREE.Mesh(merge(reeds), reedM); rm.castShadow = true; g.add(rm, new THREE.Mesh(merge(cats), cat), new THREE.Mesh(merge(pads), padM));
    [[0.95, -0.75, 0.2], [-1.0, 0.7, 0.24], [0.2, 1.15, 0.16]].forEach(([x, z, s], i) => { const m = rockMesh(120 + i, 5, { moss: 0.7 }); m.scale.setScalar(s); m.position.set(x, s * 0.2, z); g.add(m); });
  }
  OBST.push({ x: pondC.x, z: pondC.z, r: 1.15 });

  // рыбацкий берег: хижина, сушилка, лодки на песке, одна в море с рыбаком; здесь же ловят с берега
  const BX = LAY.beach.x, BZ = LAY.beach.z;
  const shore = (x0) => { for (let z = BZ - 2.5; z < BZ + 6; z += 0.05) if (height(x0, z) < 0.13) return z; return BZ + 2; };
  stageKey = 'beach'; stageDelay = 14;
  const fishSpots = [];
  let pierSpot = null;   // Ж9: место у пирса (ниже, api.pierSpot)
  // рыбацкая хижина больше не растёт сама: на её месте игрок ставит рыбацкий навес (econ.js, LAY.plots.build 'fishery')
  { if (OLD_VILLAGE) { const h = makeHut(0.84, 1.42, 1, false); h.scale.setScalar(0.82); onGround(h, BX - 1.5, BZ - 2.0, 0.5); world.add(h); OBST.push({ x: BX - 1.5, z: BZ - 2.0, r: 0.8 });
    const spot = { type: 'hut', x: BX - 1.5 + Math.sin(0.5) * 1.03, z: BZ - 2.0 + Math.cos(0.5) * 1.03, r: 0.1, fx: BX - 1.5, fz: BZ - 2.0, w: 1, on: false }; SPOTS.push(spot);
    huts.push({ x: BX - 1.5, z: BZ - 2.0, rot: 0.5, s: 0.82, top: height(BX - 1.5, BZ - 2.0) + 1.23, mesh: h, spot, built: false, fisher: true, door: [spot.x, spot.z] }); }
    place(props.rack(), BX + 1.4, BZ - 1.9, -0.4); OBST.push({ x: BX + 1.4, z: BZ - 1.9, r: 0.45 }); place(props.rack(), BX + 2.5, BZ - 1.1, 0.5); place(props.pots(3), BX - 0.2, BZ - 2.3); place(props.woodpile(), BX - 2.6, BZ - 1.0, 1.4); place(props.frame(), BX + 0.2, BZ - 0.6, 0.2); }
  [[BX + 1.6, 0.5], [BX + 2.5, 0.85], [BX - 2.4, -0.6]].forEach(([x, ry], i) => { const zs = shore(x) - 0.35, c = props.canoe(); c.position.set(x, height(x, zs) + 0.12, zs); c.rotation.set(0.05, ry, 0.12); world.add(c); stage(c, 'beach', 16 + i * 2); });
  [[BX - 0.9, 2], [BX + 0.5, 2]].forEach(([x, w]) => { const zs = shore(x) - 0.22, sp = { type: 'fish', x, z: zs, r: 0.1, fx: x, fz: zs + 3, w, on: false }; SPOTS.push(sp); fishSpots.push(sp); });
  { const sp = { type: 'rack', x: BX + 1.4, z: BZ - 1.35, r: 0.2, fx: BX + 1.4, fz: BZ - 1.9, w: 1, on: false }; SPOTS.push(sp); fishSpots.push(sp); }
  stageKey = 'village';
  // лодка рыбака: стоит у берега, уходит в море, ловит, возвращается
  const FISHER_SEAT = 0.06;
  const dockX = BX - 3.2, dockZ = shore(BX - 3.2) + 0.75, seaX = BX - 5.0, seaZ = dockZ + 7.5;
  const boat = new THREE.Group(); boat.position.set(dockX, 0.02, dockZ); boat.add(props.canoe()); boat.children[0].position.y = 0.12; boat.scale.setScalar(0.0001);
  // пункт 25 теста руками 2 (исполнитель Б): в лодке - наш житель-рыбак (villager-rig.js, одежда рыбака), гребёт и бьёт острогой
  // кодом (rig-poses.js boatPose); к вечеру лодка у причала, рыбак вылезает и уходит на берег, утром возвращается
  const fisher = makePerson({ villager: true, look: 'worker' }); fisher.prof = 'fisher'; fisher.root.position.y = FISHER_SEAT; boat.add(fisher.root); world.add(boat);
  const BOAT = { on: false, st: 'dock', t: 5, x: dockX, z: dockZ, ry: 0.4, k: 0, wx: 0, wz: 0, hx: dockX + 0.3, hz: shore(dockX + 0.3) - 1.3 };
  // пирс рядом с лодкой рыбака: от берега в море, появляется вместе с рыбацким берегом. Собран кодом (coded-eco.js pier),
  // до 2026-11-25 здесь грузилась модель assets/castle/dock.glb из набора Castle Low_Poly: место, длина и высота настила те же
  { const px = dockX + 0.62, pz = shore(dockX + 0.62) + 0.55, pier = new THREE.Group(); pier.position.set(px, 0, pz); pier.rotation.y = -Math.PI / 2; world.add(pier); stage(pier, 'beach', 0.8, PIER_WITH_FISHERY ? () => fishSpots.some((sp) => sp.on) : null);   // тест руками 3, п. 10: пирс - только с рыбацкой лачугой (econ.js finish -> fisheryOn)
    OBST.push({ x: px, z: pz - 0.6, r: 0.35 });
    // Ж9 (тест руками 5): где на пирсе стоят и смотрят на море женщины - у кромки воды на настиле (на сам настил над водой
    // жители не заходят: шаг в воду запрещён), лицом в море (+z). on - пирс поставлен
    { let z = pz - 1.2; while (z < pz + 1.2 && height(px, z + 0.05) >= 0.15) z += 0.05; pierSpot = { x: px, z: +z.toFixed(2), fx: px, fz: z + 4, on: () => !PIER_WITH_FISHERY || fishSpots.some((sp) => sp.on) }; }
    const m = makePier({ len: PIER_LEN }); m.name = 'pier'; m.position.y = PIER_DECK; pier.add(m); }
  let fisherK = 0, fisherCast = 0;

  // ---------- жители ----------
  const folk = [];
  // speed - скорость шага на экране, ед./с (pace.js): своя у каждого, в пределах примерно +-18% от средней
  function addPerson(opts, x, z) {
    const p = makePerson({ ...opts, villager: true }); world.add(p.root);
    const v = Object.assign(p, { x, z, tx: x, tz: z, ry: R(0, TAU), face: 0, state: 'do', act: 'idle', timer: R(0, 2), speed: opts.kid ? KID_SPEED * R(0.87, 1.13) : opts.shaman ? ADULT_SPEED * 0.57 : ADULT_SPEED * R(0.82, 1.18), run: !!opts.kid, k: R(0, 8), carrying: null, spot: null, walkT: 0, yOff: 0, side: rnd() < 0.5 ? 1 : -1, role: null, slot: 0, hitC: 0, sayT: R(1, 6), alive: false, born: 1, s0: opts.kid ? p.root.scale.x : 1, hist: [], chat: null, stuckT: 0, bestD: 1e9, fig: 0 });
    v.id = folk.length; v.face = v.ry; p.root.position.set(x, height(x, z), z); p.root.visible = false; folk.push(v); return v;
  }
  if (OLD_VILLAGE) for (let i = 0; i < (ctx.LITE ? 14 : 26); i++) addPerson({ spear: rnd() < 0.2 }, R(-4.5, 4.5), R(-1.8, 2.2));
  // дети ростом 0.56-0.68 взрослого (makePerson). До 2026-11-25 spawn ставил им масштаб 1, и дети были ростом со взрослых
  if (OLD_VILLAGE) for (let i = 0; i < 5; i++) addPerson({ kid: true }, R(-2, 2), R(-1, 2));
  const shaman = addPerson({ shaman: true }, -1.2, -0.6);
  // вождь: крупнее остальных, в уборе из перьев. Он задаёт племени главный вопрос
  const chief = addPerson({ chief: true }, -3.9, 1.5); chief.chief = true; chief.speed = ADULT_SPEED * 0.68; chief.s0 = 1.2; chief.root.scale.setScalar(1.2);
  { const G = chiefGear();   // 27.11 вождь: убор и накидка - chiefGear (их же носит дух-вождь, spirit.js); числа прежние
    // убор из перьев - на кость головы новой модели, красная накидка - на плечи (villager-rig.js: голова Head, грудь Spine2)
    const crown = new THREE.Mesh(G.crown, matVC), cape = new THREE.Mesh(G.cape, matVC);
    crown.scale.setScalar(CHIEF_WEAR.crownScale); wear(chief, crown, 'Head', CHIEF_WEAR.crownAt); wear(chief, cape, 'Spine2', CHIEF_WEAR.capeAt); }
  const speakSpot = { type: 'speak', x: 0.5, z: 2.35, r: 0.02, fx: 1.5, fz: 9, w: 0 };
  const totemSpot = { type: 'totem', x: totemAt.x - 0.4, z: totemAt.z + 0.45, r: 0.1, fx: totemAt.x, fz: totemAt.z, w: 0, on: false }; SPOTS.push(totemSpot);

  // ---------- стройки деревни: по одной, каждая следующая после предыдущей ----------
  let builtHuts = 0;
  function hutDone(h, quick) {
    h.built = true; h.spot.on = true; builtHuts++; if (!quick) { audio.at('build', h.x, h.z); for (let i = 0; i < 6; i++) dust(h.x + R(-0.6, 0.6), height(h.x, h.z) + 0.2, h.z + R(-0.6, 0.6)); }
    // из готового дома выходят новые жители: взрослые, а из каждого второго ещё и ребёнок
    const left = huts.filter((q) => !q.built).length + 1, grown = pool(), n = Math.min(grown.length, Math.max(1, Math.ceil(grown.length / left)));
    for (let i = 0; i < n; i++) spawn(grown[i], h.door[0] + R(-0.25, 0.25), h.door[1] + R(-0.25, 0.25), quick);
    const kids = kidPool(); if (kids.length && builtHuts % 2 === 0) spawn(kids[0], h.door[0], h.door[1], quick);
    if (h.chief && CHIEF_NPC) spawn(chief, h.door[0], h.door[1], quick);   // 27.11 вождь: с духом-вождём живого вождя-жителя нет
    if (builtHuts === 2) craft.forEach((c) => { c.on = true; });
  }
  const hutSite = (h, dur, after, key = 'village') => site(key, h.x, h.z, dur, hutGrow(h.mesh), (quick) => hutDone(h, quick), after, 0.95 * h.s + 0.34);
  // v3.5: стартовых изб на площадках деревни больше нет - стройка деревни начинается с большого тотема
  let prev = null;
  // большой тотем встаёт в деревне: с ним приходит шаман, и молиться начинают здесь
  { const tg = totem.group, s0 = tg.scale.clone();
    prev = site('village', totemAt.x, totemAt.z, 9, (k) => { tg.visible = k > 0; tg.scale.set(s0.x, Math.max(0.001, s0.y * k), s0.z); }, (quick) => {
      bigTotem = true; totemSpot.on = true; praySpot.x = praySpot.fx = totemAt.x; praySpot.z = praySpot.fz = totemAt.z; praySpot.ring = 1.0;
      spawn(shaman, totemAt.x - 0.6, totemAt.z + 0.7, quick); if (DRUMS_ON) drums.forEach((d) => { d.mesh.visible = true; }); if (!quick) { audio.at('bell', totemAt.x, totemAt.z); audio.at('chant', totemAt.x, totemAt.z); }
      praySpot.w = 4;
    }, prev, 0.8); }
  // избы пока вырастают сами по очереди (layout.js HUT_ON: вождя, потом три). Отключается в следующем этапе - тогда их
  // будут строить плотники по нажатию на площадку (правило 23). Площадки 0 и 3 остаются пустыми местами под стройку
  if (OLD_VILLAGE) { for (const h of huts) prev = hutSite(h, 11, prev);
    const st = hutSite(huts.find((h) => h.fisher), 11, null, 'beach'), f0 = st.finish; st.finish = (quick) => { f0(quick); BOAT.on = true; fishSpots.forEach((sp) => { sp.on = true; }); }; }


  const fireSpot = SPOTS.find((s) => s.type === 'fire');
  // человек появляется: выходит из дома или, в самом начале, стоит у пещеры
  function spawn(v, x, z, quick) { if (v.alive) return; v.alive = true; v.x = x; v.z = z; v.born = quick ? 1 : 0; v.state = 'do'; v.act = 'idle'; v.timer = R(0.6, 2.2); v.spot = null; v.root.visible = true; v.root.position.set(x, height(x, z), z); v.root.scale.setScalar(v.s0 * (quick ? 1 : 0.0001)); if (!quick) audio.at(v.kid ? 'laugh' : 'talk', x, z, v.kid); }
  const pool = () => folk.filter((v) => !v.alive && !v.kid && !v.shaman && !v.chief), kidPool = () => folk.filter((v) => !v.alive && v.kid);
  const living = () => { let n = 0; for (const v of folk) if (v.alive) n++; return n; };
  let fireOn = false, bigTotem = false, doused = false;   // doused - костёр потушен чудиками (правило 44): сам не загорается
  const spotOk = (s) => s.on !== false && up(s.key) && (s.type !== 'fire' || fireOn);
  folk.forEach((v) => { v.hist = []; });
  let dusk = false;
  let whoW = null; // чьи веса считаем: человек реже повторяет то, чем только что занимался, дети не строят
  const spotW = (s) => !spotOk(s) || (whoW && whoW.kid && s.type === 'build') ? 0 : (whoW && whoW.hist.includes(s.type) ? 0.25 : 1) * (!dusk ? s.w : s.type === 'hut' ? s.w * 3 : s.type === 'fire' ? s.w * 2 : (s.type === 'forest' || s.type === 'bush' || s.type === 'cave') ? s.w * 0.25 : s.w);
  function weightedSpot(v) {
    // Ж1 (тест руками 7): днём шаман бродит по острову и иногда смотрит на море; по колоколу - костёр или своё укрытие
    if (SHAMAN7 && v.shaman) {
      if (bellNow()) return v.hide ? v.hide.spot : fireSpot;
      const q = rnd(), s = q < 0.6 ? shamanWander(v) : q < 0.72 ? gazeSpot(v) : null; if (s) return s;
      return pick(SPOTS.filter((s) => spotOk(s) && s !== v.spot && (s.type === 'totem' || s.type === 'pray' || s.type === 'fire' || s.type === 'stones' || s.type === 'tree'))) || praySpot;
    }
    // пункт 30 теста руками 2: по колоколу (закат и ночь) шаман только внутри стен - у тотема, молитвы и костра
    if (v.shaman) { const list = SPOTS.filter((s) => spotOk(s) && (s.type === 'totem' || s.type === 'pray' || s.type === 'fire' || s.type === 'stones' || s.type === 'tree') && (!bellNow() || Math.hypot(s.x, s.z) < ECON.ringR - 0.6)); return pick(list.filter((s) => s !== v.spot)) || (bellNow() ? fireSpot : praySpot); }
    if (v.chief) return pick([fireSpot, chiefHut ? chiefHut.spot : fireSpot, praySpot].filter((s) => spotOk(s) && s !== v.spot)) || praySpot;
    whoW = v; let sum = 0; for (const s of SPOTS) if (s !== v.spot) sum += spotW(s);
    if (sum <= 0) return praySpot;
    // часть времени человек не работает, а живёт: бродит, смотрит на море, болтает, охотится
    if (!v.kid || rnd() < 0.5) { const q = rnd(), s = q < 0.17 ? wanderSpot(v) : q < 0.26 ? gazeSpot(v) : q < 0.38 ? chatSpot(v) : q < 0.46 && !v.kid && pondK >= 1 ? huntSpot(v) : null; if (s) return s; }
    let r = rnd() * sum; for (const s of SPOTS) { if (s === v.spot) continue; const w = spotW(s); if (w <= 0) continue; r -= w; if (r <= 0) return s; }
    return praySpot;
  }
  const ringAngle = () => { for (let n = 0; n < 12; n++) { const a = rnd() * TAU; if (DRUM_A.every((d) => Math.abs(turn(0, a - d, 1)) > 0.36)) return a; } return rnd() * TAU; };
  // ---------- тест руками 4, п.2: препятствие - круг или прямоугольник постройки ----------
  // Раньше каждое здание было кругом r 0.55-0.8 вокруг середины группы, а сруб 1.5 x 1.4 (углы в 1.07 от середины), горн и
  // наковальня кузни, мельница у поля (вытянута на 2 в длину), навес рыбаков (середина сдвинута на 0.5) выходили за круг: жители
  // ходили сквозь углы и стены, а места работы (лесопилка, роща, наковальня) и случайные места декора лежали внутри здания.
  // Теперь econ.js на готовом здании ставит прямоугольники по настоящей модели (o.box: середина cx, cz, повёрнутые оси - cos c и
  // sin s, полуразмеры hx, hz; r - описанный круг для быстрой проверки). obDepth > 0 - точка внутри (с запасом m на тело)
  const obLocal = (b, x, z) => { const dx = x - b.cx, dz = z - b.cz; return [b.c * dx - b.s * dz, b.s * dx + b.c * dz]; };
  const obWorld = (b, lx, lz) => [b.cx + b.c * lx + b.s * lz, b.cz - b.s * lx + b.c * lz];
  function obDepth(o, x, z, m = 0) {
    if (!o.box || !OB_ON) return o.r + m - Math.hypot(x - o.x, z - o.z);
    if (Math.abs(x - o.x) > o.r + m || Math.abs(z - o.z) > o.r + m) return -1;
    const b = o.box, [lx, lz] = obLocal(b, x, z); return Math.min(b.hx + m - Math.abs(lx), b.hz + m - Math.abs(lz));
  }
  // ближайшая точка снаружи прямоугольника (запас m) и наружная нормаль грани, через которую выходим
  function obOut(b, x, z, m) {
    const [lx, lz] = obLocal(b, x, z), px = b.hx + m - Math.abs(lx), pz = b.hz + m - Math.abs(lz);
    if (px < pz) { const sx = lx < 0 ? -1 : 1, [wx, wz] = obWorld(b, sx * (b.hx + m), lz); return [wx, wz, sx * b.c, -sx * b.s]; }
    const sz = lz < 0 ? -1 : 1, [wx, wz] = obWorld(b, lx, sz * (b.hz + m)); return [wx, wz, sz * b.s, sz * b.c];
  }
  // в какую сторону обходить: короче по обводу прямоугольника от точки касания до места на обводе, ближайшего к цели.
  // +1 - против часовой в осях x-z (грань +x к +z, как касательная (-nz, nx) в avoid)
  function obSide(b, x, z, gx, gz, dflt) {
    const hx = b.hx, hz = b.hz, L = 4 * (hx + hz);
    const per = (lx, lz) => { const ux = Math.abs(lx) / hx, uz = Math.abs(lz) / hz; lx = clamp(lx, -hx, hx); lz = clamp(lz, -hz, hz);
      if (ux >= uz) return lx > 0 ? lz + hz : 2 * hz + 2 * hx + (hz - lz);
      return lz > 0 ? 2 * hz + (hx - lx) : 4 * hz + 2 * hx + (lx + hx); };
    const [vx, vz] = obLocal(b, x, z), [qx, qz] = obLocal(b, gx, gz), d = (((per(qx, qz) - per(vx, vz)) % L) + L) % L;
    return Math.abs(d - L / 2) < 0.05 ? dflt : d < L / 2 ? 1 : -1;
  }
  const OB_ON = true;   // false - постройки снова кругами (как до раунда 4)
  const LOOK_AHEAD = true;   // Ж6 (тест руками 5): строитель обходит препятствие заранее, а не после удара
  const OB_BODY = 0.1;   // запас на тело жителя у стен постройки
  // цель внутри постройки (место работы у колоды, наковальня, случайное место у дома) - к стене снаружи
  function obTarget(x, z) {
    for (let n = 0; n < 3; n++) { let moved = false; for (let i = 0; i < OBST.length; i++) { const o = OBST[i]; if (!o.box || obDepth(o, x, z, OB_BODY) <= 0) continue; [x, z] = obOut(o.box, x, z, OB_BODY + 0.02); moved = true; } if (!moved) break; }
    return [x, z];
  }
  // годится ли точка, чтобы в ней стоять: суша и не внутри дома, камня или костра
  const freeAt = (x, z, m = 0.04) => { if (height(x, z) < 0.3) return false; for (let i = 0; i < OBST.length; i++) if (obDepth(OBST[i], x, z, m) > 0) return false; return true; };
  function goTo(v, s) {
    v.spot = s; v.state = 'walk'; v.walkT = 0; v.stuckT = 0; v.bestD = 1e9; v.root.visible = true; v.yOff = 0; v.via = null;
    if (s.ring) { // место на кольце вокруг цели: перебираем углы, пока не найдём свободное
      let a = s === fireSpot ? ringAngle() : rnd() * TAU; v.tx = s.x + Math.cos(a) * s.ring; v.tz = s.z + Math.sin(a) * s.ring;
      for (let n = 0; n < 14 && !freeAt(v.tx, v.tz); n++) { a += 0.47; v.tx = s.x + Math.cos(a) * s.ring; v.tz = s.z + Math.sin(a) * s.ring; }
    } else { v.tx = s.x + R(-s.r, s.r); v.tz = s.z + R(-s.r, s.r); }
    if (OB_ON) [v.tx, v.tz] = obTarget(v.tx, v.tz);
    v.hist.push(s.type); if (v.hist.length > 3) v.hist.shift();
    for (const k in v.carry) v.carry[k].visible = v.carrying === k;
  }
  // побродить: случайная точка суши неподалёку
  function wanderSpot(v) {
    for (let n = 0; n < 14; n++) { const far = n < 7 ? 9 : 4, x = v.x + R(-far, far), z = v.z + R(-far, far); if (height(x, z) > 0.42 && freeAt(x, z, 0.2)) return { type: 'wander', x, z, r: 0, fx: x + R(-3, 3), fz: z + R(-3, 3) }; }
    return null;
  }
  // посмотреть на воду: идём в случайную сторону до берега и встаём лицом к морю
  function gazeSpot(v) {
    const a = rnd() * TAU, dx = Math.cos(a), dz = Math.sin(a); let x = v.x, z = v.z;
    for (let n = 0; n < 60; n++) { const nx = x + dx * 0.3, nz = z + dz * 0.3; if (height(nx, nz) < 0.2) break; x = nx; z = nz; }
    if (Math.hypot(x - v.x, z - v.z) < 1 || !freeAt(x, z, 0.15)) return null;
    return { type: 'gaze', x, z, r: 0, fx: x + dx * 5, fz: z + dz * 5 };
  }
  // поболтать: подойти к тому, кто стоит без дела
  function chatSpot(v) {
    let best = null, bd = 9;
    for (const q of folk) { if (q === v || !q.alive || q.eco || q.role || q.state !== 'do' || q.chat || q.act === 'inside' || !(q.act === 'idle' || q.act === 'sit' || q.act === 'gaze')) continue; const d = Math.hypot(q.x - v.x, q.z - v.z); if (d < bd && d > 0.6) { bd = d; best = q; } }
    if (!best) return null; const d = Math.hypot(v.x - best.x, v.z - best.z);
    return { type: 'chat', x: best.x + (v.x - best.x) / d * 0.36, z: best.z + (v.z - best.z) / d * 0.36, r: 0, fx: best.x, fz: best.z, partner: best };
  }
  // поохотиться: подкрасться к водопою и следить за мамонтами
  function huntSpot(v) { const th = rnd() * TAU, [x, z] = onRing(th, 1.55); return freeAt(x, z, 0.1) ? { type: 'hunt', x, z, r: 0, fx: pondC.x, fz: pondC.z } : null; }
  // ---------- частокол: сквозь колья не ходят ----------
  // siege.js отдаёт сюда кольцо (setFence): радиус, участки и открыты ли их ворота. Построенный участок на суше - стена
  // с проёмом ворот на тропе; непостроенный участок проходим. Ночью ворота закрыты, и через построенный участок не пройти.
  // Житель, которому надо за кольцо (или из-за кольца внутрь), идёт через ближайший проход: сначала к точке перед ним,
  // потом к точке за ним (v.via). Снаружи вдоль стены обходит её по кругу. Если проходов нет, ждёт у ворот.
  // И на всякий случай жёсткое правило (fenceHold): шаг, который пересёк бы стену, отменяется, что бы ни толкнуло жителя.
  let fence = null;
  const _hits = [];
  // 27.11 ворота (баг Лёши 14:42 "люди проходят насквозь закрытых ворот"): стена участка - fence.wall (siege-rules.js
  // villagerWall: и чинящийся участок - стены стоят, ворота встают и ночью закрыты; раньше он был дырой). Закрытые ворота -
  // стена для всех жителей, кроме тех, кого пускает крючок gatePass(v, p) (api.setGatePass; по умолчанию никого). passV -
  // житель, чей шаг сейчас считается (цикл жителей в update): шаг, план пути, анти-застревание - всё через wallAt.
  // GATE_SOLID (siege-rules.js) = false - как было
  let gatePass = null, passV = null;
  const isWall = (p) => (GATE_SOLID && fence.wall ? fence.wall(p) : p.land && (p.state === 'built' || p.state === 'broken'));
  const gateOpen = (p) => fence.open(p) || (GATE_SOLID && !!gatePass && !!passV && !(fence.blind && fence.blind(p)) && !!gatePass(passV, p));
  // стоит ли стена на этом угле кольца
  function wallAt(a) {
    for (const p of fence.plots) {
      if (wrapA(a - p.a0) >= p.a1 - p.a0) continue;   // угол не на этом участке
      if (!isWall(p)) return false;
      return Math.abs(turn(0, a - p.angle, 1)) * fence.R > fence.gate || !gateOpen(p);   // вне проёма ворот или ворота закрыты
    }
    return false;
  }
  // углы, под которыми отрезок пересекает кольцо
  function ringHits(x0, z0, x1, z1) {
    const R = fence.R, dx = x1 - x0, dz = z1 - z0, A = dx * dx + dz * dz, B = 2 * (x0 * dx + z0 * dz), C = x0 * x0 + z0 * z0 - R * R, D = B * B - 4 * A * C;
    _hits.length = 0; if (A < 1e-9 || D <= 0) return _hits;
    const q = Math.sqrt(D); for (const t of [(-B - q) / (2 * A), (-B + q) / (2 * A)]) if (t >= 0 && t <= 1) _hits.push(Math.atan2(z0 + dz * t, x0 + dx * t));
    return _hits;
  }
  const blocked = (x0, z0, x1, z1) => { if (!fence) return false; for (const a of ringHits(x0, z0, x1, z1)) if (wallAt(a)) return true; return false; };
  // ближайший к углу th проход: середина открытых ворот или место на непостроенном сухом участке (в море не ведём)
  function passage(th) {
    const R = fence.R; let best = null, bd = 9;
    for (const p of fence.plots) {
      const wall = isWall(p); let a;   // 27.11 ворота: и чинящийся участок - стена
      if (wall) { if (!gateOpen(p)) continue; a = p.angle; }
      else { const span = p.a1 - p.a0, m = Math.min(0.45 / R, span / 2), d = wrapA(th - p.a0); a = p.a0 + (d < span ? clamp(d, m, span - m) : (TAU - d < d - span ? m : span - m)); if (height(Math.cos(a) * R, Math.sin(a) * R) < 0.2) continue; }
      const dd = Math.abs(turn(0, a - th, 1)); if (dd < bd) { bd = dd; best = a; }
    }
    return best;
  }
  const ringPt = (a, r) => [Math.cos(a) * r, Math.sin(a) * r];
  // Снаружи вдоль стены - дугой на R + 0.8: прямая к далёкой точке у кольца проходит ближе 0.2 от кольев, и fenceHold
  // отменял каждый шаг - житель стоял у стены до конца игры (сквозной прогон tools/playthrough.mjs, сторож у западных ворот).
  // Сначала шаг прямо от стены (его fenceHold пропускает), потом точки дуги через 0.45 рад до угла aTo
  function arcOut(v, aTo) {
    const R = fence.R, a0 = Math.atan2(v.z, v.x), d = turn(0, aTo - a0, 1), out = [];
    if (Math.abs(d) < 0.12) return out;
    if (Math.hypot(v.x, v.z) < R + 0.7) out.push(ringPt(a0, R + 0.8));
    const n = Math.ceil(Math.abs(d) / 0.45); for (let k = 1; k < n; k++) out.push(ringPt(a0 + d * k / n, R + 0.8));
    return OB_ON ? out.map(arcFree) : out;
  }
  // Путь заходит в полосу 0.2 у построенной стены (не в проёме) и приближается к ней: fenceHold такие шаги отменяет,
  // поэтому для плана это тоже "через стену". Так было в прогоне: житель снаружи вдоль стены и житель у самых ворот,
  // идущий в проём наискось, стояли на месте до конца игры
  function hugs(x0, z0, x1, z1) {
    const R = fence.R, L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(2, Math.ceil(L / 0.08));
    let prev = Math.abs(Math.hypot(x0, z0) - R);
    for (let k = 1; k <= n; k++) { const x = x0 + (x1 - x0) * k / n, z = z0 + (z1 - z0) * k / n, e = Math.abs(Math.hypot(x, z) - R); if (e < 0.21 && e < prev && wallAt(Math.atan2(z, x))) return true; prev = e; }
    return false;
  }
  const blockedPlan = (x0, z0, x1, z1) => blocked(x0, z0, x1, z1) || hugs(x0, z0, x1, z1);
  // точка дуги вдоль стены снаружи (R + 0.8) попадала в дома у стен (их середины на 6.45, ближняя стена - около 5.6): житель
  // шёл к точке внутри дома и стоял у его стены (п.2 раунда 4). Такая точка выносится к ближней грани дома снаружи
  // наружу от частокола, за дом: между стеной и домом у стены проход 0.2-0.4, тачка в нём застревала (замер: возчик у дома
  // за северо-восточными воротами)
  function arcFree(pt) {
    let [x, z] = pt;
    for (let i = 0; i < OBST.length; i++) { const o = OBST[i]; if (!o.box || obDepth(o, x, z, OB_BODY + 0.15) <= 0) continue;
      const b = o.box, l = Math.hypot(x, z) || 1, rx = x / l, rz = z / l, [lx, lz] = obLocal(b, x, z);
      const ax = b.c * rx - b.s * rz, az = b.s * rx + b.c * rz;   // наружное направление в осях дома
      const m = OB_BODY + 0.3; if (Math.abs(ax) > Math.abs(az)) [x, z] = obWorld(b, Math.sign(ax) * (b.hx + m), lz); else [x, z] = obWorld(b, lx, Math.sign(az) * (b.hz + m)); }
    return [x, z];
  }
  // путь до цели в обход стены: v.via - точки по дороге, пустой список - можно прямо
  function fencePlan(v) {
    v.via = []; if (!fence || !blockedPlan(v.x, v.z, v.tx, v.tz)) return;
    const R = fence.R, vin = Math.hypot(v.x, v.z) < R, tin = Math.hypot(v.tx, v.tz) < R;
    if (vin !== tin) {
      const th = ringHits(v.x, v.z, v.tx, v.tz)[0], a = passage(th), s = vin ? -1 : 1;
      if (a !== null) { v.via = [...(vin ? [] : arcOut(v, a)), ringPt(a, R + s * 0.55), ringPt(a, R - s * 0.55)]; return; }
      // проходов нет (ночь, ворота закрыты): идём к ближайшим воротам со своей стороны и ждём там
      let g = null, gd = 9; for (const p of fence.plots) { if (!p.land || p.state === 'none' || p.state === 'building') continue; const dd = Math.abs(turn(0, p.angle - th, 1)); if (dd < gd) { gd = dd; g = p; } }
      // 27.11 ворота: ждать - у настоящих ворот (и чинящихся), не у глухой стены, где ворот нет (бутафорский "проём" на её середине)
      if (GATE_SOLID) { let g2 = null, gd2 = 9; for (const p of fence.plots) { if (!isWall(p) || (fence.blind && fence.blind(p))) continue; const dd = Math.abs(turn(0, p.angle - th, 1)); if (dd < gd2) { gd2 = dd; g2 = p; } } if (g2) g = g2; }
      if (!g) return;
      const [x, z] = ringPt(g.angle, R + s * 0.6);
      // у танцоров, барабанщиков и жителей экономики цель своя: просто стоят у ворот. Последняя точка - "ждать" (третий
      // элемент 1): житель экономики, дойдя до неё, встаёт (v.state 'wait'), а не идёт дальше к цели за стеной
      if (v.role || v.eco) { v.via = [...(vin ? [] : arcOut(v, g.angle)), [x, z, 1]]; return; }
      v.spot = { type: 'wait', x, z, r: 0, fx: 0, fz: 0 }; v.tx = x; v.tz = z; return;
    }
    if (vin) return;   // оба внутри: цель у самой стены изнутри - дойдёт, сколько пустит стена (econ.js: упёрся рядом - пришёл)
    // оба снаружи, а прямой путь режет кольцо по стене: обходим снаружи по кругу, пока дорога к цели не станет свободной
    const a0 = Math.atan2(v.z, v.x), d = turn(0, Math.atan2(v.tz, v.tx) - a0, 1), n = Math.ceil(Math.abs(d) / 0.45);
    // цель на том же угле, у самой стены: идём прямо; упрётся в полосу у кольев - econ.js засчитает приход (упёрся рядом).
    // Без этого житель ходил по кругу между точкой дуги и собой и не доходил никогда (прогон: охотник у стены)
    if (Math.abs(d) < 0.12) return;
    if (Math.hypot(v.x, v.z) < R + 0.7) v.via.push(ringPt(a0, R + 0.8));   // от стены - прямо наружу (см. arcOut)
    for (let k = 1; k <= n; k++) { const pt = OB_ON ? arcFree(ringPt(a0 + d * k / n, R + 0.8)) : ringPt(a0 + d * k / n, R + 0.8); v.via.push(pt); if (!blockedPlan(pt[0], pt[1], v.tx, v.tz)) break; }
  }
  // следующая точка пути: перепланируем в начале пути, по приходу в точку и раз в полсекунды, пока путь прямой
  function fenceSteer(v, dt) {
    if (!fence) return null;
    if (!v.via || (!v.via.length && (v.planT = (v.planT || 0) - dt) <= 0)) { fencePlan(v); v.planT = 0.5; }
    else if (v.via.length && Math.hypot(v.via[0][0] - v.x, v.via[0][1] - v.z) < 0.18) {
      // дошёл до закрытых ворот (житель экономики): ждёт, пока откроются. Раньше точка снималась, житель шагал к цели за
      // стеной, план снова ставил точку у ворот - и так каждый кадр: топтался на месте до утра (прогон: "stuck" у ворот
      // запада (-5.6, -0.1) и севера (0.24, -5.41) в ночи 5-7)
      if (v.eco && v.via[0][2] && v.via.length === 1) { v.state = 'wait'; v.waitT = 0.5; v.act = 'idle'; v.ecoClip = 'look'; v.face = Math.atan2(-v.x, -v.z); return v.via[0]; }
      v.via.shift(); v.bestD = 1e9; v.stuckT = 0; if (!v.via.length) v.via = null;
    }
    return v.via && v.via.length ? v.via[0] : null;
  }
  // жёсткое правило: шаг сквозь стену или в саму стену (колья толщиной около 0.2) отменяется
  function fenceHold(v, px, pz) {
    if (!fence || (v.x === px && v.z === pz)) return;
    const R = fence.R, r0 = Math.hypot(px, pz), r1 = Math.hypot(v.x, v.z);
    const intoWall = Math.abs(r1 - R) < 0.2 && Math.abs(r1 - R) < Math.abs(r0 - R) && wallAt(Math.atan2(v.z, v.x));
    if (intoWall || blocked(px, pz, v.x, v.z)) { v.x = px; v.z = pz; v.root.position.x = px; v.root.position.z = pz; }
  }
  function avoid(v, dt, x0 = v.x, z0 = v.z, step = 0, gx = v.tx, gz = v.tz) {
    for (let i = 0; i < OBST.length; i++) {
      const o = OBST[i];
      // прямоугольник постройки: выйти через ближнюю грань и скользить вдоль неё в сторону цели (не дальней дорогой)
      // Сторона обхода выбирается при первом касании (к цели ближе) и держится, пока житель трётся об эту постройку: иначе у
      // грани напротив цели он съезжал в ближнюю к цели точку и стоял там (замер: 9 застрявших у домов и навеса)
      // Тачка (клип cart_walk) едет в 0.36 перед возчиком: её середина тоже не заходит в постройку (запас 0.14 - полкузова),
      // возчик сдвигается вместе с ней. Телегу дола тянут сзади - её не проверяем
      if (o.box) { if (!OB_ON) continue;
        let px = v.x, pz = v.z, m = OB_BODY;
        if (obDepth(o, px, pz, m) <= 0) { if (v.walkClip !== 'cart_walk') continue; px = v.x + Math.sin(v.ry) * 0.36; pz = v.z + Math.cos(v.ry) * 0.36; m = 0.14; if (obDepth(o, px, pz, m) <= 0) continue; }
        const [qx, qz, nx, nz] = obOut(o.box, px, pz, m), ox = v.x + qx - px, oz = v.z + qz - pz, tx = -nz, tz = nx;
        // упёрся и повернул (stuckT, ниже) - другая сторона на 3 с, потом снова короткая по обводу
        // цель перед этой гранью (не за постройкой) - просто не заходим внутрь, шаг вдоль стены остаётся своим
        if (nx * (gx - ox) + nz * (gz - oz) > -0.02) { v.x = ox; v.z = oz; continue; }
        // новая цель (или новая точка пути) - сторона заново, даже если трётся о ту же постройку
        const newG = v.obGx === undefined || Math.abs(gx - v.obGx) + Math.abs(gz - v.obGz) > 0.3;
        if (newG || ((v.obO !== o || clock - v.obT > 0.6) && !(clock < v.obKeep))) { v.obS = obSide(o.box, v.x, v.z, gx, gz, v.side); v.obGx = gx; v.obGz = gz; if (newG) v.obKeep = 0; }
        v.obO = o;
        // вдоль грани - в выбранную сторону не медленнее 0.8 шага: шаг к цели, косой к стене, тянул назад, и житель вставал там,
        // где тяга к цели уравнивала скольжение (замер: охотник у плотницкой ходил туда-сюда)
        v.obT = clock; const td = tx * (ox - x0) + tz * (oz - z0), want = v.obS * Math.max(td * v.obS, 0.8 * step);
        v.x = ox + tx * (want - td); v.z = oz + tz * (want - td); continue; }
      const dx = v.x - o.x, dz = v.z - o.z, d = Math.hypot(dx, dz);
      if (d < o.r && d > 1e-4) { v.x = o.x + dx / d * o.r - dz / d * v.side * v.speed / LAPSE * dt * 0.7; v.z = o.z + dz / d * o.r + dx / d * v.side * v.speed / LAPSE * dt * 0.7; }   // боком в 0.7 от шага
    }
    for (const m of [MAM, BABY]) { const dx = v.x - m.x, dz = v.z - m.z, d = Math.hypot(dx, dz), rr = m === MAM ? 0.8 : 0.45; if (d < rr && d > 1e-4) { v.x = m.x + dx / d * rr; v.z = m.z + dz / d * rr; } }
    // узкий проход между двумя постройками (дом и мельница у поля): одна выталкивала в другую, и житель шёл сквозь неё (замер).
    // Ещё два прохода по прямоугольникам; если и после них внутри постройки - шаг отменяется (упрётся и обойдёт с другой стороны)
    if (OB_ON) for (let pass = 0; pass < 3; pass++) {
      let hit = null; for (let i = 0; i < OBST.length; i++) { const o = OBST[i]; if (o.box && obDepth(o, v.x, v.z, pass < 2 ? OB_BODY : 0) > 0) { hit = o; break; } }
      if (!hit) break;
      if (pass === 2) { v.x = x0; v.z = z0; break; }
      const [ox, oz] = obOut(hit.box, v.x, v.z, OB_BODY); v.x = ox; v.z = oz;
    }
  }
  // ---------- тест руками 3, п.11: каждый житель - отдельное тело ----------
  // Мягкое расталкивание по радиусу тела (сепарация): двое ближе суммы радиусов расходятся, каждый на половину перекрытия,
  // плавно (за несколько кадров). Дёшево: раз в кадр жители раскладываются по сетке ячеек SEP_CELL, каждый смотрит только
  // 9 соседних ячеек - не O(n^2) на 100+ жителей. Кто сидит на бревне, танцует, бьёт в барабан или купается - тело для
  // других, но сам не сдвигается; кто внутри дома (невидим) - не тело. Толчок не ведёт в воду и внутрь дома, камня, костра
  // (OBST); сквозь частокол не пускает fenceHold, он идёт после толчка. SEP_ON = false - как было (проходят сквозь друг друга)
  const SEP_ON = true, SEP_R = 0.13, SEP_KID = 0.1, SEP_CELL = 0.32, SEP_W = 2048, SEP_O = 100;
  const sepGrid = new Map(), sepPool = [];
  const sepR = (v) => (v.kid ? SEP_KID : SEP_R) * (v.s0 > 1 ? v.s0 : 1);
  const sepFixed = (v) => v.state === 'dance' || v.state === 'drum' || v.act === 'sit' || v.act === 'bathe';
  const sepKey = (ix, iz) => ix * SEP_W + iz;
  function sepBuild() {
    for (const c of sepGrid.values()) { c.length = 0; sepPool.push(c); } sepGrid.clear();
    if (!SEP_ON) return;
    for (const v of folk) {
      if (!v.alive || v.act === 'inside' || !v.root.visible) continue;
      const k = sepKey(Math.floor((v.x + SEP_O) / SEP_CELL), Math.floor((v.z + SEP_O) / SEP_CELL));
      let c = sepGrid.get(k); if (!c) { c = sepPool.pop() || []; sepGrid.set(k, c); } c.push(v);
    }
  }
  function sepPush(v, dt) {
    if (!SEP_ON || v.act === 'inside' || !v.root.visible || sepFixed(v)) return;
    const r = sepR(v), ix = Math.floor((v.x + SEP_O) / SEP_CELL), iz = Math.floor((v.z + SEP_O) / SEP_CELL);
    let mx = 0, mz = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const c = sepGrid.get(sepKey(ix + a, iz + b)); if (!c) continue;
      for (let i = 0; i < c.length; i++) {
        const q = c[i]; if (q === v || !q.alive || q.act === 'inside') continue;
        const dx = v.x - q.x, dz = v.z - q.z, d2 = dx * dx + dz * dz, m = r + sepR(q); if (d2 >= m * m) continue;
        const d = Math.sqrt(d2), share = sepFixed(q) ? 1 : 0.5;
        if (d < 1e-4) { const t = (v.id + 1) * 2.399; mx += Math.cos(t) * m * share; mz += Math.sin(t) * m * share; }   // в одной точке: в разные стороны
        else { mx += dx / d * (m - d) * share; mz += dz / d * (m - d) * share; }
      }
    }
    if (!mx && !mz) return;
    const k = Math.min(1, dt * 12), nx = v.x + mx * k, nz = v.z + mz * k;
    if (height(nx, nz) < 0.12 && height(nx, nz) < height(v.x, v.z)) return;   // в воду не толкаем
    for (let i = 0; i < OBST.length; i++) { const o = OBST[i]; if (o.box) { const d1 = obDepth(o, nx, nz, OB_BODY); if (d1 > 0 && d1 > obDepth(o, v.x, v.z, OB_BODY)) return; continue; } if (Math.hypot(nx - o.x, nz - o.z) < o.r && Math.hypot(nx - o.x, nz - o.z) < Math.hypot(v.x - o.x, v.z - o.z)) return; }   // и внутрь дома (п.2 раунда 4: и в прямоугольник постройки)
    v.x = nx; v.z = nz; v.root.position.x = nx; v.root.position.z = nz;
  }
  // стоящий тоже не внутри постройки (п.2 раунда 4): толчок соседей, место у стены - выйти через ближнюю грань, без скольжения.
  // Сидящих на бревне, танцоров и тех, кто в доме, не трогаем
  function obHold(v) {
    if (!OB_ON || v.act === 'inside' || !v.root.visible || sepFixed(v) || v.state === 'walk') return;
    for (let i = 0; i < OBST.length; i++) { const o = OBST[i]; if (!o.box || obDepth(o, v.x, v.z, OB_BODY) <= 0) continue; const [ox, oz] = obOut(o.box, v.x, v.z, OB_BODY); v.x = ox; v.z = oz; v.root.position.x = ox; v.root.position.z = oz; }
  }
  function arrive(v) {
    const s = v.spot; v.state = 'do'; v.doT = 0; v.face = Math.atan2(s.fx - v.x, s.fz - v.z); v.hitC = Math.floor((v.k - 5.4) / 9);
    const t = s.type, kid = v.kid;
    if (SHAMAN7 && v.shaman && shamanArrive(v, s, t)) return;   // Ж1 (тест руками 7)
    if (t === 'speak') { v.act = 'ritual'; v.timer = 9999; audio.at('chant', v.x, v.z); }
    else if (t === 'pray') { v.act = v.shaman || rnd() < 0.3 ? 'ritual' : 'bow'; v.timer = R(9, 16); }
    else if (t === 'build') { v.act = 'work'; v.timer = R(5, 8); }
    else if (t === 'wander') { v.act = 'idle'; v.timer = R(1.2, 3.5); }
    else if (t === 'wait') { v.act = 'idle'; v.timer = R(3, 6); }   // у закрытых ворот: постоять и подумать, куда ещё
    else if (t === 'gaze') { v.act = rnd() < 0.3 ? 'sit' : 'gaze'; v.timer = R(5, 10); }
    else if (t === 'hunt') { v.act = 'stalk'; v.timer = R(5, 9); }
    else if (t === 'chat') {
      const q = s.partner; if (q.alive && q.state === 'do' && !q.chat && !q.role && q.act !== 'inside' && Math.hypot(q.x - v.x, q.z - v.z) < 0.9) { v.act = 'talk'; q.act = 'talk'; v.chat = q; q.chat = v; q.yOff = 0; v.timer = q.timer = R(5, 9); q.face = Math.atan2(v.x - q.x, v.z - q.z); v.sayT = 0.3; q.sayT = 1.2; } else { v.act = 'idle'; v.timer = R(1, 2); }
    }
    else if (v.shaman) { v.act = 'ritual'; v.timer = R(5, 9); }
    else if (t === 'totem') { v.act = 'bow'; v.timer = R(3, 5); }
    else if (t === 'fire') {
      if (v.carrying) { const what = v.carrying; v.carrying = null; v.act = 'cheer'; v.timer = R(0.9, 1.5); if (what === 'log') { for (let i = 0; i < 10; i++) fx.ember(0, fireY + 0.4, 0); audio.at('whoosh', 0, 0); } audio.at('cheer', v.x, v.z, kid); }
      else { v.act = kid || rnd() < 0.25 ? 'cheer' : 'sit'; v.timer = kid ? R(0.9, 1.7) : R(4, 9); if (v.act === 'cheer') audio.at(kid ? 'laugh' : 'cheer', v.x, v.z, kid); }
    }
    else if (t === 'forest') { v.act = 'work'; v.timer = R(3, 5); v.next = kid ? null : 'log'; }
    else if (t === 'bush') { v.act = 'work'; v.timer = R(2.5, 4); v.next = kid ? null : 'berry'; }
    else if (t === 'fish') { v.act = 'work'; v.timer = R(4, 7); v.next = !kid && rnd() < 0.75 ? 'fish' : null; }
    else if (t === 'cave' || t === 'hut') { v.act = 'inside'; v.timer = dusk && t === 'hut' ? R(6, 14) : R(2, 5); v.root.visible = false; }
    else if (t === 'spring') { v.act = 'bathe'; v.timer = R(6, 11); v.x = s.x + R(-0.25, 0.25); v.z = s.z + R(-0.25, 0.25); v.yOff = s.y - height(v.x, v.z) - 0.2; audio.at('splash', v.x, v.z, 0.5); for (let i = 0; i < 5; i++) fx.spray(v.x, s.y, v.z, 0.35); }
    else if (t === 'stones' || t === 'tree') { v.act = rnd() < 0.6 ? 'bow' : 'cheer'; v.timer = R(3, 5.5); if (v.act === 'cheer') audio.at('cheer', v.x, v.z, kid); }
    else if (t === 'market') { v.act = kid ? 'cheer' : pick(['dance', 'dance', 'cheer', 'idle']); v.timer = R(6, 11); if (v.act === 'cheer') audio.at(kid ? 'laugh' : 'cheer', v.x, v.z, kid); }
    else if (t === 'park') { v.act = kid ? 'cheer' : rnd() < 0.65 ? 'sit' : 'idle'; v.timer = kid ? R(1, 2) : R(6, 12); if (kid) audio.at('laugh', v.x, v.z); }
    else if (t === 'wash') { v.act = 'work'; v.timer = R(5, 8); }
    else { v.act = 'work'; v.timer = R(2.5, 4.5); }
    for (const k in v.carry) v.carry[k].visible = false;
  }
  // Тест руками 6, П5 (исполнитель П, правка точечная): звук работы - в кадр удара клипа, один на удар. HIT_AT - доля клипа,
  // где инструмент бьёт (замер правой кисти в клипе: низ после быстрого спуска; /home/claude/pt6P/p5probe.mjs). Было: раз в
  // 0.75 с на каждого работника в любом рабочем клипе (жнец и рыбак тоже звенели). Клип без кадра удара (полив, жатва, удочка)
  // звучит по-старому только у своих мест (HIT_OLD: куст, стирка, рыба). HIT_FRAME = false - как было
  const HIT_FRAME = true, HIT_AT = { hammer: 0.465, forge: 0.465, chop: 0.34, chop2: 0.395, split: 0.395 }, HIT_OLD = new Set(['bush', 'wash', 'fish', 'spearfish']);
  function hitTick(v) {
    const r = v.rig, a = r && r.action;
    if (HIT_FRAME && r) {
      const h = HIT_AT[r.name];
      if (h !== undefined && a) {
        const ph = (a.time / (a.getClip().duration || 1)) % 1, prev = v.hitN === r.name ? v.hitPh : undefined; v.hitPh = ph; v.hitN = r.name;
        if (prev !== undefined && (ph >= prev ? prev < h && h <= ph : h > prev || h <= ph)) workHit(v);
        return;
      }
      const t = v.spot ? (v.spot.snd || v.spot.type) : ''; if (!HIT_OLD.has(t)) return;
    }
    const c = Math.floor((v.k - 5.4) / 9); if (c !== v.hitC) { v.hitC = c; workHit(v); }
  }
  // момент удара в рабочей позе: звук и мелочь в воздух
  function workHit(v) {
    if (HIT_FRAME && v.rig && v.rig.name === 'forge') { audio.at('forge', v.x, v.z); return; }   // П5: кузнец - звон наковальни в удар молота
    const t = v.spot ? (v.spot.snd || v.spot.type) : '';
    if (t === 'forest') { audio.at('chop', v.x, v.z); for (let i = 0; i < 3; i++) leaf(v.spot.fx + R(-0.6, 0.6), v.spot.fz + R(-0.6, 0.6)); if (rnd() < 0.3) audio.at('leaves', v.spot.fx, v.spot.fz); }
    else if (t === 'bush') audio.at('pick', v.x, v.z);
    else if (t === 'build') { audio.at(rnd() < 0.5 ? 'chop' : HIT_FRAME ? 'tinkW' : 'tink', v.x, v.z); dust(v.spot.fx + R(-0.5, 0.5), height(v.spot.fx, v.spot.fz) + 0.1, v.spot.fz + R(-0.5, 0.5)); }
    else if (t === 'wash') { audio.at('plop', v.spot.fx, v.spot.fz, 0.8); fx.spray((v.x + v.spot.fx) / 2, v.root.position.y + 0.25, (v.z + v.spot.fz) / 2, 0.22); }
    // рыбак-копейщик бьёт рыбу у берега (тест руками 3, п.2): всплеск перед ним, не каждый удар
    else if (t === 'spearfish') { if (v.ecoClip === 'spear_stab' && Math.random() < 0.45) { const px = v.x + Math.sin(v.ry) * 0.55, pz = v.z + Math.cos(v.ry) * 0.55; audio.at('plop', px, pz); fx.spray(px, 0.04, pz, 0.25); } }
    else if (t === 'fish') { if (rnd() < 0.6) { const px = v.x + R(-0.3, 0.3), pz = v.z + R(0.7, 1.1); audio.at('plop', px, pz); fx.spray(px, 0.04, pz, 0.25); } }
    else audio.at(HIT_FRAME ? 'tinkW' : 'tink', v.x, v.z);   // ревью раунда 6: удар работника - 'tinkW' под потолком audio.js, звон оплаты духа - 'tink' без него
  }
  const DANCE_R = 1.8;
  let clock = 0;
  let danceA = 0, beat = 0, nDance = 1;
  const LAPSE = 1.75;
  // ---------- клипы новой модели (villager-rig.js): дело жителя -> клип ----------
  // Таблица живёт здесь, потому что только здесь известно, где житель (место и его вид), что у него в руках и какое время суток.
  // Ходьба и бег выбираются в people.js по настоящей скорости; здесь для них просто 'walk'.
  let eveNow = 0, threats = [];
  const TALK = ['talk', 'talk2', 'talk3'], IDLE = ['idle', 'idle', 'idle_look', 'look'];
  // чудик рядом (siege.js setThreats): ближе 1.6, а у ворот, в которые он колотит, - ближе 2.2
  // сторож на посту и в походе (v.brave, econ.js) не пугается: он стреляет (правило 35)
  const frightened = (v) => { if (v.brave) return false; for (let i = 0; i < threats.length; i++) { const t = threats[i]; if (Math.hypot(t.x - v.x, t.z - v.z) < (t.bang ? 2.2 : 1.6)) return true; } return false; };
  function clipFor(v) {
    const a = v.act, s = v.spot, t = s ? s.type : '';
    if (threats.length && frightened(v)) return 'scared';
    if (a === 'work') {
      if (s && s.anim) return s.anim;   // своё у места: сушилка - тянуться вверх, рама со шкурой - пилить, у шурфа - ворот (cult.js)
      if (t === 'forest') return v.id % 3 === 2 ? 'chop2' : 'chop';
      if (t === 'bush') return v.id % 2 ? 'pick_low' : 'reach_up';
      if (t === 'fish') return v.doT < 3 ? 'cast' : v.next === 'fish' && v.timer < 1.5 ? 'pull' : 'fish_idle';   // заброс, ждёт, вытягивает улов
      if (t === 'wash') return 'wash';
      if (t === 'build' && s.site && s.site.saw && v.id % 2) return 'saw';
      return 'hammer';   // стройка избы, тотема, частокола и прочая работа
    }
    if (a === 'bow') return t === 'totem' || v.id % 3 === 0 ? 'pray' : 'pray_kneel';
    if (a === 'ritual') return s === speakSpot ? 'talk3' : 'pray';
    if (a === 'sit') return t === 'fire' && eveNow > 0.3 ? 'warm' : 'kneel';   // на земле: у костра вечером греют руки, днём и у моря - на коленях
    if (a === 'cheer' || a === 'dance') return v.kid ? 'play' : 'cheer';
    if (a === 'talk') return TALK[v.id % 3];
    if (a === 'gaze') return v.id % 2 ? 'look' : 'idle_look';
    if (a === 'stalk') return 'crouch';
    if (a === 'bathe') return 'kneel';
    if (t === 'wait') return 'look';   // у закрытых ворот: озирается (испуг - если за воротами колотит чудик, см. выше)
    return IDLE[v.id % IDLE.length];
  }
  // ---------- Ж6 (тест руками 6): анти-застревание для всех жителей экономики ----------
  // Ночью лучник упёрся в постройку в беге, не добежал до ворот и стоял так до утра; днём лучник весь день ходил туда-сюда
  // между тремя точками у плотницкой (замер tools/zh-pt6-check.mjs hunt: 0 зайцев). Окна по 1.5 с настоящего времени:
  // сдвиг за окно меньше 0.05 или (не скользит вдоль постройки и) к текущей точке пути не ближе - "упёрся":
  // 1-й раз - обход с другой стороны, 2-й - короткий шаг назад и путь заново (через ворота - тоже заново), дальше по кругу.
  // 5 с без продвижения к точке пути - перенос на ближайшую свободную точку по пути (крайний случай, UNSTICK_TP).
  // Счёт срабатываний - api.unstuck (для проверок). UNSTICK = false - как было
  const UNSTICK = true, UNSTICK_TP = true, UNSTICK_WIN = 1.5, UNSTICK_TP_S = 5;
  // Ревью раунда 6: перенос срабатывал и на честном обходе длинной постройки (к точке пути не ближе 5 с, а житель идёт вдоль стены):
  // замер tools/zh-pt6-check.mjs stuck - 3 переноса за прогон, лучник прыгал на 1.8, а без переноса (UNSTICK_TP = false) все 16
  // дошли так же за 20 с. Теперь перенос - только если за это время житель не отошёл от места дальше UNSTICK_TP_R (топчется на
  // месте) или стоит без продвижения дольше UNSTICK_TP_LONG (ходит туда-сюда). UNSTICK_TP_STRICT = false - как было
  const UNSTICK_TP_STRICT = true, UNSTICK_TP_R = 1.0, UNSTICK_TP_LONG = 12;
  const unstuckN = { side: 0, back: 0, tp: 0, log: [] };
  // путь по прямой свободен: суша, не сквозь постройку и не сквозь частокол
  function segFree(x0, z0, x1, z1) { const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.15)); for (let k = 1; k <= n; k++) { const x = x0 + (x1 - x0) * k / n, z = z0 + (z1 - z0) * k / n; if (!freeAt(x, z, OB_BODY)) return false; } return !blocked(x0, z0, x1, z1); }
  function unstickTo(v, x, z) { if (GATE_SOLID && blocked(v.x, v.z, x, z)) return;   // 27.11 ворота: перенос - не сквозь частокол и закрытые ворота
    v.x = x; v.z = z; v.root.position.set(x, Math.max(0.02, height(x, z)), z); }
  function unstick(v, rs, via, dx, dz) {
    const gx = via ? via[0] : v.tx, gz = via ? via[1] : v.tz, d = Math.hypot(gx - v.x, gz - v.z);
    let w = v.wd; if (!w || w.gx !== gx || w.gz !== gz) w = v.wd = { gx, gz, t: 0, x: v.x, z: v.z, best: d, np: 0, n: w && Math.hypot(w.gx - gx, w.gz - gz) < 0.5 ? w.n : 0, ax: v.x, az: v.z, mr: 0 };
    if (d < w.best - 0.12) { w.best = d; w.np = 0; w.ax = v.x; w.az = v.z; w.mr = 0; } else { w.np += rs; w.mr = Math.max(w.mr, Math.hypot(v.x - w.ax, v.z - w.az)); }
    w.t += rs;
    if (w.t >= UNSTICK_WIN) {
      const mv = Math.hypot(v.x - w.x, v.z - w.z), slide = OB_ON && clock - (v.obT || -9) < 0.2 && mv > 0.3;
      w.t = 0; w.x = v.x; w.z = v.z;
      if (mv < 0.05 || (w.np >= UNSTICK_WIN && !slide)) {
        w.n++;
        // 1-й раз: обход с другой стороны - сторона скольжения меняется, и точка обхода: до неё путь свободен, от неё к цели
        // тоже (сколько видно), из обеих сторон - ближе к цели (у кузни житель упирался в угол между стойкой и срубом, а
        // другой стороной длинной стены выходил назад на 3 ед.). 2-й раз: шаг назад на 0.45 и путь заново
        if (w.n % 2 === 1) {
          v.side = -(v.side || 1); if (v.obS) { v.obS = -v.obS; v.obKeep = clock + 3; }
          const a0 = Math.atan2(dx, dz); let best = null, bs = 1e9;
          for (const da of [0.9, -0.9, 1.5, -1.5, 2.1, -2.1, 2.7, -2.7]) for (const r of [0.5, 0.9, 1.4]) {
            const bx = v.x + Math.sin(a0 + da * v.side) * r, bz = v.z + Math.cos(a0 + da * v.side) * r;
            if (!segFree(v.x, v.z, bx, bz)) continue;
            const l = Math.hypot(gx - bx, gz - bz) || 1, on = Math.min(2.5, l), ex = bx + (gx - bx) / l * on, ez = bz + (gz - bz) / l * on;
            const sc = l + r * 0.3 + (segFree(bx, bz, ex, ez) ? 0 : 3);
            if (sc < bs) { bs = sc; best = [bx, bz]; }
          }
          if (best) { v.via = via && v.via ? [best, ...v.via] : [best]; v.planT = 0; }   // тест руками 7: путь мог сняться (v.via = null) - падало 'p.via is not iterable'
          v.stuckT = 0; v.bestD = 1e9; unstuckN.side++;
        } else {
          const a0 = Math.atan2(-dx, -dz);
          for (const da of [0, 0.5 * v.side, -0.5 * v.side, 1.2 * v.side, -1.2 * v.side]) {
            const bx = v.x + Math.sin(a0 + da) * 0.45, bz = v.z + Math.cos(a0 + da) * 0.45;
            if (segFree(v.x, v.z, bx, bz)) { v.via = [[bx, bz]]; v.planT = 0; break; }
          }
          v.stuckT = 0; v.bestD = 1e9; unstuckN.back++;
        }
      }
    }
    if (UNSTICK_TP && w.np >= UNSTICK_TP_S && d < 0.25) { if (via && v.via && v.via[0] === via) v.via.shift(); v.wd = null; return false; }   // уже в точке пути, а она не снялась - снять, не переносить
    if (UNSTICK_TP && w.np >= UNSTICK_TP_S && (!UNSTICK_TP_STRICT || w.mr < UNSTICK_TP_R || w.np >= UNSTICK_TP_LONG)) {
      // ближайшая свободная точка по пути к цели (не за частоколом), иначе - вокруг себя
      let at = null; const l = d || 1;
      for (let k = 1; k <= 10 && !at; k++) { const t = Math.min(d, k * 0.3), x = v.x + (gx - v.x) / l * t, z = v.z + (gz - v.z) / l * t; if (freeAt(x, z, OB_BODY + 0.05) && !blocked(v.x, v.z, x, z)) at = [x, z]; }
      for (let r = 0.4; r <= 1.6 && !at; r += 0.4) for (let i = 0; i < 12 && !at; i++) { const a = i / 12 * TAU, x = v.x + Math.cos(a) * r, z = v.z + Math.sin(a) * r; if (freeAt(x, z, OB_BODY + 0.05) && !blocked(v.x, v.z, x, z)) at = [x, z]; }
      unstuckN.log.push([+v.x.toFixed(2), +v.z.toFixed(2), +gx.toFixed(2), +gz.toFixed(2), !!via, at && +at[0].toFixed(2), at && +at[1].toFixed(2), v.econ && v.econ.p ? v.econ.p.id + ':' + (v.econ.p.task && v.econ.p.task.type) : '']); if (unstuckN.log.length > 12) unstuckN.log.shift();
      if (at) unstickTo(v, at[0], at[1]);
      v.wd = null; v.via = null; v.stuckT = 0; v.bestD = 1e9; unstuckN.tp++;
      return true;
    }
    return false;
  }
  function stepPerson(v, dt) {
    if (v.born < 1) { v.born = Math.min(1, v.born + dt * 1.6); v.root.scale.setScalar(v.s0 * Math.max(0.0001, easeOutElastic(v.born))); }
    if (v.state === 'dance') { // хоровод из четырёх фигур по восемь долей: круг, к огню и обратно, круг в другую сторону с поворотом, прыжки
      const ph = Math.floor(beat / 8) % 4, u = (beat % 8) / 8, a = danceA + v.slot;
      const rad = DANCE_R - (ph === 1 ? 0.42 * Math.pow(Math.sin(u * Math.PI * 2), 2) : ph === 3 ? 0.12 : 0), tx = Math.cos(a) * rad, tz = Math.sin(a) * rad, e = ease(6, dt);
      v.x += (tx - v.x) * e; v.z += (tz - v.z) * e;
      const toFire = Math.atan2(-v.x, -v.z), along = Math.atan2(-Math.sin(a), Math.cos(a)) + (ph === 2 ? Math.PI : 0);
      let want = ph === 1 || ph === 3 ? toFire : along + Math.sin(beat * Math.PI / 2 + v.slot) * 0.45; if (ph === 2 && u > 0.5 && u < 0.75) want += (u - 0.5) / 0.25 * TAU; // поворот вокруг себя
      v.ry = turn(v.ry, want, ease(ph === 2 && u > 0.5 && u < 0.78 ? 30 : 7, dt));
      v.root.position.set(v.x, height(v.x, v.z), v.z); v.root.rotation.y = v.ry; v.k += dt * 12; v.fig = ph;
      poseTo(v, 'dance', v.k, false, beat * (v.kid && ph === 3 ? 2 : 1) + (v.kid ? 0.5 : 0), dt, ph === 1 || ph === 3 ? (v.kid ? 'play' : 'cheer') : 'walk'); return;
    }
    if (v.state === 'drum') { v.k += dt * 12; v.ry = turn(v.ry, v.face, ease(6, dt)); v.root.rotation.y = v.ry; poseTo(v, 'drum', v.k, false, beat + v.slot, dt, 'milk'); return; }
    // житель экономики ждёт у закрытых ворот снаружи (fenceSteer): стоит; раз в полсекунды смотрит, не открылся ли проход
    // (рассвет, пролом) - тогда снова в путь. Новое дело (econ.js -> ecoGo -> goTo) ставит его в 'walk' само
    if (v.state === 'wait') {
      v.waitT -= dt;
      if (v.waitT <= 0) {
        v.waitT = 0.5; fencePlan(v);
        const w = v.via.length === 1 && v.via[0][2] && Math.hypot(v.via[0][0] - v.x, v.via[0][1] - v.z) < 0.3;
        if (!w) { v.state = 'walk'; v.walkT = 0; v.stuckT = 0; v.bestD = 1e9; v.via = null; return; }
      }
      ecoDo(v, dt); return;
    }
    if (v.state === 'walk') {
      if (v.role === 'dancer') { const a = danceA + v.slot; v.tx = Math.cos(a) * DANCE_R; v.tz = Math.sin(a) * DANCE_R; }
      v.walkT += dt; const via = fenceSteer(v, dt);   // за кольцо и обратно - через ворота
      if (v.state === 'wait') return;   // дошёл до закрытых ворот - встал (см. выше)
      let dx = (via ? via[0] : v.tx) - v.x, dz = (via ? via[1] : v.tz) - v.z; const d = Math.hypot(dx, dz);
      // житель экономики идёт, сколько нужно (дальние постройки - за полминуты); прочие через 45 с считают, что пришли
      const pass = v.spot && v.spot.pass;   // промежуточная точка пути (тачка по дороге): проходим, не замедляясь
      if ((!via && d < (v.role === 'dancer' ? 0.16 : pass ? 0.22 : 0.07)) || v.walkT > (v.eco || (SHAMAN7 && v.shaman) ? 400 : 45)) {   // Ж1 (7): шаман ходит медленно - до дальних мест острова идёт сколько нужно
        if (v.role === 'dancer') { v.state = 'dance'; return; }
        if (v.role === 'drummer') { v.state = 'drum'; v.face = Math.atan2(-v.x, -v.z); for (const k in v.carry) v.carry[k].visible = false; return; }
        if (v.eco) { ecoArrive(v); return; }
        arrive(v);
      } else {
        // v.speed - скорость на экране (pace.js), а время жителей идёт в LAPSE раз быстрее: делим, чтобы на экране вышла она.
        // Вблизи цели шаг замедляется, у промежуточной точки пути - нет
        // к хороводу и барабанам, а на закате домой - бегом: в 2.3 раза быстрее шага, тогда клип бега идёт почти в своём темпе (people.js)
        // житель экономики идёт со скоростью правил (econ-rules.js): speedK = скорость цели / 0.45 (тачка 0.8, бег по колоколу 1.56)
        const hurry = v.eco ? (v.speedK || 1) : v.role || v.rush || (dusk && v.spot && (v.spot.type === 'hut' || v.spot.type === 'cave')) ? 2.3 : 1;
        dx /= d; dz /= d; const sp = v.speed / LAPSE * (v.carrying ? 0.8 : 1) * hurry * (via || pass ? 1 : Math.min(1, 0.3 + d * 2.2));
        // впереди вода: обходим берегом
        if (height(v.x + dx * 0.35, v.z + dz * 0.35) < 0.14) { let ok = false; for (const a of [0.7 * v.side, -0.7 * v.side, 1.4 * v.side, -1.4 * v.side]) { const c = Math.cos(a), sn = Math.sin(a), ex = dx * c - dz * sn, ez = dx * sn + dz * c; if (height(v.x + ex * 0.35, v.z + ez * 0.35) >= 0.14) { dx = ex; dz = ez; ok = true; break; } } if (!ok) v.stuckT += dt * 3; }
        // тест руками 5, Ж6: строитель (плотник) бегом врезался в постройки и камни - обход начинался только при касании.
        // Смотрит на 0.55 вперёд: впереди препятствие (не то, у которого цель) - поворачивает на 0.5 / 1.0 / 1.5 рад в свою
        // сторону (v.side, её же меняет "упёрся", ниже), потом в другую. Поиск пути по сетке (A*) - в бэклоге. LOOK_AHEAD = false - как было
        if (LOOK_AHEAD && OB_ON && v.eco && v.econ && v.econ.p && v.econ.p.role === 'carpenter' && d > 0.9) {
          const ahead = (ex, ez) => { const ax = v.x + ex * 0.55, az = v.z + ez * 0.55; for (let i = 0; i < OBST.length; i++) { const o = OBST[i]; if (obDepth(o, ax, az, OB_BODY) > 0 && obDepth(o, v.x, v.z, OB_BODY) <= 0 && obDepth(o, v.tx, v.tz, 0.5) <= 0) return true; } return false; };
          if (ahead(dx, dz)) for (const a of [0.5, 1.0, 1.5, -0.5, -1.0, -1.5]) { const aa = a * (v.side || 1), c = Math.cos(aa), sn = Math.sin(aa), ex = dx * c - dz * sn, ez = dx * sn + dz * c; if (!ahead(ex, ez)) { dx = ex; dz = ez; break; } }
        }
        // пункт 10 теста руками 2: жители ходят только по суше - шаг, после которого под ногами вода (неподнятая земля), не делается
        // (раньше обход берегом не находился, а шаг всё равно шёл: лучник уходил в море за зайцем). Уже в воде - выходить можно
        const x0 = v.x, z0 = v.z;
        { const h0 = height(v.x, v.z), nx = v.x + dx * sp * dt, nz = v.z + dz * sp * dt; if (height(nx, nz) >= 0.12 || height(nx, nz) > h0) { v.x = nx; v.z = nz; } }
        avoid(v, dt, x0, z0, sp * dt, via ? via[0] : v.tx, via ? via[1] : v.tz);
        // не приближаемся к цели: значит упёрлись. Если почти дошли, считаем, что пришли, иначе выбираем другое дело.
        // Обходит постройку вдоль стены (п.2 раунда 4: касание в этом кадре и шаг идёт) - не упёрся, даже если цель пока не ближе:
        // иначе через 2.2 с он поворачивал назад и ходил туда-сюда вдоль одной стены
        if (d < v.bestD - 0.03) { v.bestD = d; v.stuckT = 0; } else if (!(OB_ON && v.obT === clock && Math.hypot(v.x - x0, v.z - z0) > sp * dt * 0.3 && (v.netMv || 0) > sp * dt * 0.3)) v.stuckT += dt;   // netMv - сдвиг прошлого кадра после стены (fenceHold): зажат между постройкой и частоколом - упёрся
        if (v.stuckT > 2.2 && v.eco) { if (!via && d < 1.2) { ecoArrive(v); return; } v.stuckT = 0; v.bestD = 1e9; v.via = null; v.side = -v.side; if (v.obS) { v.obS = -v.obS; v.obKeep = clock + 3; } }   // упёрся: почти дошёл - пришёл, иначе обходит с другой стороны
        else if (v.stuckT > 2.2 && !v.role) { if (!via && d < 1.0 && v.spot && v.spot.type !== 'chat') { arrive(v); return; } goTo(v, wanderSpot(v) || praySpot); return; }
        if (UNSTICK && v.eco && unstick(v, dt / LAPSE, via, dx, dz)) return;   // Ж6 (тест руками 6): сторож застревания
        v.ry = turn(v.ry, Math.atan2(dx, dz), ease(9, dt)); v.k += dt * sp * (v.run ? 11.5 : 15.5);
        v.root.position.set(v.x, Math.max(0.02, height(v.x, v.z)), v.z); v.root.rotation.y = v.ry;
        poseTo(v, v.run ? 'run' : 'walk', v.k, !!v.carrying, 0, dt, (v.eco && v.walkClip) || 'walk', LAPSE); return;
      }
    }
    if (v.eco) { ecoDo(v, dt); return; }
    v.timer -= dt; v.k += dt * 12; v.doT = (v.doT || 0) + dt / LAPSE;
    if (v.act !== 'inside') {
      if (v.act === 'work') hitTick(v);   // П5 (тест руками 6): удар - в кадр клипа
      v.sayT -= dt; if (v.sayT <= 0) { v.sayT = v.act === 'talk' ? R(1.6, 2.6) : R(3, 9); if (v.act === 'talk') audio.at('talk', v.x, v.z, v.kid); if (v.act === 'ritual') audio.at('chant', v.x, v.z); else if (v.act === 'sit' || v.act === 'idle') audio.at('talk', v.x, v.z, v.kid); else if (v.act === 'bathe') { audio.at('plop', v.x, v.z, 0.7); fx.spray(v.x, v.root.position.y + 0.2, v.z, 0.2); } }
      v.ry = turn(v.ry, v.face, ease(7, dt)); v.root.rotation.y = v.ry;
      const y = height(v.x, v.z) + v.yOff, py = v.root.position.y; v.root.position.set(v.x, py + (y - py) * ease(8, dt), v.z);
      poseTo(v, v.act, v.k, false, beat, dt, v.rig ? clipFor(v) : null, LAPSE);
    }
    if (v.timer <= 0) { if (v.chat) { v.chat.chat = null; v.chat = null; } if (v.next !== undefined) { v.carrying = fireOn ? v.next : null; v.next = undefined; } if (v.spot && v.spot.site && !v.spot.site.done && rnd() < 0.6) { v.timer = R(4, 7); return; } goTo(v, v.carrying ? fireSpot : weightedSpot(v)); }
  }
  // ---------- жители экономики (econ.js): пришли - econ.js решает, что делать; стоят - играют данный им клип ----------
  let ecoCb = null;
  function ecoArrive(v) {
    const s = v.spot; v.state = 'do'; v.doT = 0; v.walkT = 0; if (s) v.face = Math.atan2(s.fx - v.x, s.fz - v.z); v.hitC = Math.floor((v.k - 5.4) / 9);
    v.act = 'idle'; v.ecoClip = 'idle'; for (const k in v.carry) v.carry[k].visible = false;
    if (ecoCb) ecoCb(v);
  }
  function ecoDo(v, dt) {
    v.k += dt * 12; v.doT = (v.doT || 0) + dt / LAPSE;
    if (v.act === 'inside') { v.root.visible = false; return; }
    if (v.act === 'work') hitTick(v);   // П5 (тест руками 6): удар - в кадр клипа
    v.ry = turn(v.ry, v.face, ease(7, dt)); v.root.rotation.y = v.ry;
    const y = height(v.x, v.z), py = v.root.position.y; v.root.position.set(v.x, py + (y - py) * ease(8, dt), v.z);
    poseTo(v, v.act, v.k, false, beat, dt, threats.length && frightened(v) ? 'scared' : (v.ecoClip || 'idle'), LAPSE);
  }
  // вечер: хоровод вокруг костра и трое за барабанами
  function setDusk(on) {
    dusk = on;
    if (on) {
      const free = folk.filter((v) => v.alive && !v.eco && !v.shaman && !v.chief && !v.carrying).map((v) => ({ v, d: Math.hypot(v.x, v.z) + (v.act === 'inside' ? 4 : 0) })).sort((a, b) => a.d - b.d).map((o) => o.v);
      const kids = free.filter((v) => v.kid), adults = free.filter((v) => !v.kid);
      drums.forEach((d, i) => { const v = d.mesh.visible ? adults.shift() : null; if (!v) return; d.who = v; v.role = 'drummer'; v.slot = i * 0.5; v.spot = null; v.next = undefined; v.state = 'walk'; v.walkT = 0; v.via = null; v.root.visible = true; v.yOff = 0; v.tx = d.px; v.tz = d.pz; });
      const ring = [...adults.slice(0, ctx.LITE ? 5 : 9), ...kids]; nDance = Math.max(1, ring.length);
      ring.forEach((v, i) => { v.role = 'dancer'; v.slot = i / ring.length * TAU; v.spot = null; v.next = undefined; v.state = 'walk'; v.walkT = 0; v.via = null; v.root.visible = true; v.yOff = 0; });
    } else {
      drums.forEach((d) => { d.who = null; });
      folk.forEach((v) => { if (!v.role) return; v.role = null; v.state = 'do'; v.act = 'idle'; v.face = v.ry; v.timer = R(0.2, 2.5); });
    }
  }

  // Пункт 30 теста руками 2: главный шаман тоже бежит за стены по колоколу. Колокол - смена дня на закат (часы ctx.clock);
  // шаман снаружи кольца (или идёт к месту снаружи) - бегом к костру; на рассвете снова ходит как обычно
  const bellNow = () => !!(ctx.clock && ctx.clock.phase !== 'day');
  let bellWas = false;
  // ---------- Ж1 (тест руками 7): шаман ----------
  // Днём бродит по острову (shamanWander: случайная точка суши в 8 от себя, середина поиска стянута к деревне на 0.3 - далеко
  // не уходит), иногда шаманит на месте. По колоколу идёт к костру: первая остановка - речь (talk), дальше до утра ритуал и
  // танец по очереди, между ними переходит по кругу у огня. За стенами: успевает к открытым воротам до закрытия (путь x1.3
  // бегом против оставшегося заката, запас 1 с) - бегом к костру; не успевает или ворота уже закрыты - прячется: дом за стенами
  // (заходит внутрь, до рассвета) или угол за постройкой (присел у стены); место - ближайшее с наименьшей опасностью: дальше от
  // троп чудиков (LAY.roads), от кольца снаружи (там обход глухих стен), от ворот и от чудиков рядом. У ворот не ждёт.
  // На рассвете выходит. SHAMAN7 (вверху файла) = false - как было (бежит к воротам и ждёт у них)
  function roadDist(x, z) {
    let m = 1e9;
    for (const l of LAY.roads) for (let k = 1; k < l.length; k++) { const [ax, az] = l[k - 1], [bx, bz] = l[k], vx = bx - ax, vz = bz - az, u = clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1), 0, 1); m = Math.min(m, Math.hypot(ax + vx * u - x, az + vz * u - z)); }
    return m;
  }
  function shamanWander(v) {
    const cx = v.x * 0.7, cz = v.z * 0.7;
    for (let n = 0; n < 16; n++) { const x = cx + R(-8, 8), z = cz + R(-8, 8); if (Math.hypot(x - v.x, z - v.z) > 1.5 && height(x, z) > 0.42 && freeAt(x, z, 0.2)) return { type: 'wander', x, z, r: 0, fx: x + R(-3, 3), fz: z + R(-3, 3) }; }
    return null;
  }
  // опасность места для укрытия: тропа чудиков ближе 1.8, полоса 1.4 у кольца снаружи, ворота ближе 3, чудик ближе 4
  function hideDanger(x, z) {
    const Rr = fence ? fence.R : ECON.ringR; let p = 0;
    const rd = roadDist(x, z); if (rd < 1.8) p += (1.8 - rd) * 6;
    const er = Math.hypot(x, z) - Rr; if (er < 1.4) p += (1.4 - Math.max(0, er)) * 5;
    for (const g of LAY.ring1.gates) { const d = Math.hypot(g.x - x, g.z - z); if (d < 3) p += (3 - d) * 4; }
    for (const t of threats) { const d = Math.hypot(t.x - x, t.z - z); if (d < 4) p += (4 - d) * 3; }
    return p;
  }
  function shamanHideSpot(v) {
    const Rr = fence ? fence.R : ECON.ringR; let best = null, bs = 1e9;
    const consider = (x, z, kind, fx, fz, bonus, dk = 1) => { if (height(x, z) < 0.3) return; const sc = Math.hypot(x - v.x, z - v.z) + hideDanger(x, z) * 2 * dk - bonus; if (sc < bs) { bs = sc; best = { type: 'hide', x, z, r: 0, fx, fz, kind }; } };
    // дома за стенами (econ.js addHut) и палатка старта - внутрь. У домов у стен дверь смотрит на частокол (в щель между домом
    // и кольями снаружи не пройти), поэтому заходят с наружной стороны дома (взял пока); внутри опасности нет - считаем только подход (0.3)
    for (const h of huts) { const hr = Math.hypot(h.x, h.z); if (!h.built || hr < Rr + 0.3) continue; const [x, z] = obTarget(h.x + h.x / hr * 0.9 * (h.s || 1), h.z + h.z / hr * 0.9 * (h.s || 1)); consider(x, z, 'house', h.x, h.z, 2, 0.3); }
    { const c = SPOTS.find((s) => s.type === 'cave'); if (c && Math.hypot(c.x, c.z) > Rr + 0.3) consider(c.x, c.z, 'house', c.fx, c.fz, 2, 0.3); }
    // углы построек снаружи: с той стороны, что дальше от тропы, чем середина постройки (постройка между ним и тропой)
    for (const o of OBST) { if (!o.box || Math.hypot(o.x, o.z) < Rr + 0.3) continue; const b = o.box, r0 = roadDist(b.cx, b.cz);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const [x, z] = obWorld(b, sx * (b.hx + 0.28), sz * (b.hz + 0.28)); if (roadDist(x, z) <= r0 || !freeAt(x, z, 0.1)) continue; consider(x, z, 'corner', b.cx, b.cz, 0); } }
    if (best && bs < 14) return best;
    // построек рядом нет: присесть в стороне от троп и кольца (точки вокруг себя до 6)
    for (let r = 1.5; r <= 6; r += 1.5) for (let i = 0; i < 12; i++) { const a = i / 12 * TAU, x = v.x + Math.cos(a) * r, z = v.z + Math.sin(a) * r; if (Math.hypot(x, z) > Rr + 0.5 && freeAt(x, z, 0.15)) consider(x, z, 'bush', x * 2, z * 2, 0); }
    return best;
  }
  function shamanHide(v) {
    // 27.11 ревью 7: укрытия нет (рядом ни дома, ни угла постройки, ни свободной суши) - было hide.spot = null, и по таймеру
    // weightedSpot отдавал null в goTo: падало 'Cannot read properties of null (reading ring)'. Теперь присел, где стоит
    const s = shamanHideSpot(v) || { type: 'hide', x: v.x, z: v.z, r: 0, fx: v.x * 2, fz: v.z * 2, kind: 'bush' }; v.rush = false; v.next = undefined;
    v.hide = s ? { spot: s, kind: s.kind } : { spot: null, kind: 'none' };
    if (s) { goTo(v, s); v.rush = true; }   // к укрытию - бегом
  }
  // успеет ли к открытым воротам до их закрытия (конец заката)
  function shamanCanReach(v) {
    const clk = ctx.clock; if (!clk || clk.phase === 'night') return false;
    if (!fence) return true;
    const left = ECON.dayS + ECON.duskS - clk.dayT, a = passage(Math.atan2(v.z, v.x)); if (a === null) return false;
    const [gx, gz] = ringPt(a, fence.R + 0.55); return Math.hypot(gx - v.x, gz - v.z) * 1.3 / (v.speed * 2.3) < left - 1.0;
  }
  function shamanArrive(v, s, t) {
    if (t === 'hide') {
      if (Math.hypot(s.x - v.x, s.z - v.z) > 0.7 && v.hide && v.hide.spot === s) { goTo(v, s); v.rush = true; return true; }   // "пришёл" по таймеру пути - ещё не там
      v.rush = false; v.timer = 1e9;
      if (s.kind === 'house') { v.act = 'inside'; v.root.visible = false; } else { v.act = 'stalk'; v.face = Math.atan2(s.fx - v.x, s.fz - v.z); }
      return true;
    }
    if (t === 'fire' && bellNow()) {
      v.rush = false;
      if (v.speech) { v.speech = false; v.act = 'talk'; v.timer = R(14, 18); v.sayT = 0.2; audio.at('chant', v.x, v.z); return true; }   // речь у костра
      v.danceN = (v.danceN || 0) + 1; v.act = v.danceN % 2 ? 'ritual' : 'dance'; v.timer = R(10, 16); return true;
    }
    if (t === 'wander' && rnd() < 0.3) { v.act = 'ritual'; v.timer = R(5, 9); return true; }   // шаманит посреди острова
    return false;
  }
  function shamanStep() {
    const b = bellNow(), sh = shaman; if (!sh.alive) { bellWas = b; return; }
    const inR = Math.hypot(sh.x, sh.z) < (fence ? fence.R : ECON.ringR) - 0.3;
    if (b && !bellWas) {   // колокол
      sh.speech = true; sh.hide = null; sh.rush = false; sh.next = undefined; sh.danceN = 0;
      if (inR) goTo(sh, fireSpot);
      else if (shamanCanReach(sh)) { sh.rush = true; goTo(sh, fireSpot); audio.at('chant', sh.x, sh.z); }
      else shamanHide(sh);
    } else if (b) {
      if (!inR && !sh.hide && (ctx.clock.phase === 'night' || (sh.spot && sh.spot.type === 'wait'))) shamanHide(sh);   // не успел: ворота закрылись
      else if (sh.hide && sh.hide.spot && sh.spot !== sh.hide.spot) { goTo(sh, sh.hide.spot); sh.rush = true; }   // сбился с пути (упёрся, 45 с) - снова к укрытию
      else if (inR && !sh.hide && sh.spot && sh.spot !== fireSpot && sh.state === 'walk') goTo(sh, fireSpot);
    } else if (bellWas) {   // рассвет: выходит из укрытия
      if (sh.hide) { sh.hide = null; sh.root.visible = true; sh.state = 'do'; sh.act = 'idle'; sh.timer = R(0.5, 2); }
      sh.rush = false; sh.speech = false;
    }
    if (sh.act === 'dance') sh.fig = Math.floor(beat / 8) % 4;   // фигуры танца (people.js pose 'dance') - по общему такту
    bellWas = b;
  }
  function shamanBell() {
    if (SHAMAN7) { shamanStep(); return; }
    const b = bellNow(); if (!shaman.alive) { bellWas = b; return; }
    const out = (x, z) => Math.hypot(x, z) > ECON.ringR - 0.6;
    if (b && (!bellWas || (shaman.state === 'walk' && !shaman.rush && out(shaman.tx, shaman.tz)))) { if (out(shaman.x, shaman.z) || out(shaman.tx, shaman.tz)) { shaman.rush = true; shaman.next = undefined; goTo(shaman, fireSpot); audio.at('chant', shaman.x, shaman.z); } }
    if (!b && bellWas) shaman.rush = false;
    if (shaman.rush && shaman.state !== 'walk') shaman.rush = false;
    bellWas = b;
  }
  // ---------- мамонты и охотники у пруда ----------
  const mam = makeMammoth(1), baby = makeMammoth(0.5, false); world.add(mam.root, baby.root);
  const RING = { x: pondC.x, z: pondC.z + 0.2, rx: 3.0, rz: 2.3 }; // круг, по которому ходят мамонты вокруг водопоя
  const MAM = { th: 0.5, dir: 1, vel: 0.3, timer: 10, gap: 1.2, k: 0, x: 0, z: 0, ry: 0, rear: 0, rearT: 0, stepC: 0, sq: 0 }, BABY = { x: 0, z: 0, ry: 0, k: 0 };
  const hunters = [0, 1, 2].map((i) => { const p = makePerson({ spear: true }); world.add(p.root); return Object.assign(p, { ry: 0, k: i * 3, armK: 0 }); });
  const onRing = (th, f = 1) => [RING.x + Math.cos(th) * RING.rx * f, RING.z + Math.sin(th) * RING.rz * f];
  const faceOn = (th, dir) => Math.atan2(-Math.sin(th) * RING.rx * dir, Math.cos(th) * RING.rz * dir);
  let pondK = 0, huntK = 0;
  // После выбора пути мамонтов больше не гоняют. mode: wild - дикие, stone - ездовые боевые,
  // steam - закованные в броню, spirit - священные хранители, которым кланяются.
  const herd = { mode: 'wild', mam, baby, hunters, at: MAM };
  const COWS = true;   // у водопоя пасутся коровы (мамонтов нет)
  herd.set = (mode) => {
    herd.mode = mode; MAM.dir = 1; MAM.timer = R(6, 9); MAM.rearT = 0;
    if (mode === 'stone' || mode === 'steam') { const h = hunters[0]; mam.body.add(h.root); h.root.position.set(0, mode === 'steam' ? 0.99 : 0.97, mode === 'steam' ? -0.14 : -0.04); h.root.rotation.set(0, 0, 0); }
  };
  // тот, кто сидит на спине, и те, кто стоит на коленях перед хранителями; остальные идут следом, как раньше шли охотники
  function herdSpecial(h, i, dt, first) {
    if (herd.mode === 'spirit') {
      const th = -0.38 + i * 0.38, [x, z] = onRing(th, 1.3);
      h.ry = turn(h.ry, Math.atan2(MAM.x - x, MAM.z - z), first ? 1 : ease(3, dt)); h.root.position.set(x, height(x, z), z); h.root.rotation.y = h.ry;
      h.k += dt * 3; poseTo(h, 'bow', h.k, false, 0, dt); return true;
    }
    if (i !== 0) return false;
    h.k += dt * 3; poseTo(h, 'sit', h.k, false, 0, dt);
    if (herd.mode === 'stone') { h.legL.a.rotation.x = h.legR.a.rotation.x = -0.75; h.legL.a.rotation.z = -1.05; h.legR.a.rotation.z = 1.05; h.legL.b.rotation.x = h.legR.b.rotation.x = 0.5; h.torso.rotation.x = 0.05; h.armR.a.rotation.x = -1.5; h.armR.b.rotation.x = -0.5; }
    else { h.armL.a.rotation.x = h.armR.a.rotation.x = -1.2; h.torso.rotation.x = 0.1; }
    return true;
  }
  // ---------- коровы и мальчик с удочкой у пруда (решение Лёши: вместо мамонтов и охотников) ----------
  // Мамонты, мамонтёнок и охотники остаются в сцене невидимыми: на них опираются сценарии культа (всадник, броня).
  const cows = [0, 1, 2, 3, 4, 5].map((i) => { const c = makeCow(i); world.add(c.root); c.s0 = c.root.scale.x; c.root.scale.setScalar(0.0001);
    return Object.assign(c, { x: 0, z: 0, tx: 0, tz: 0, ry: rnd() * TAU, k: rnd() * 6, mode: 'graze', timer: R(2, 9), g: 1, w: 0 }); });
  const meadow = (near) => {   // место на лугу вокруг водопоя, на суше; near - рядом с этой точкой
    for (let t = 0; t < 30; t++) {
      let x, z;
      if (near && t < 20) { const a = rnd() * TAU, d = R(0.4, 1.1); x = near.x + Math.cos(a) * d; z = near.z + Math.sin(a) * d; }
      else [x, z] = onRing(rnd() * TAU, R(1.15, 1.7));
      if (height(x, z) > 0.22 && Math.hypot((x - RING.x) / RING.rx, (z - RING.z) / RING.rz) > 1.05) return [x, z];
    }
    return onRing(rnd() * TAU, 1.4);
  };
  cows.forEach((c) => { [c.x, c.z] = meadow(null); c.tx = c.x; c.tz = c.z; });
  // Тест руками 3, п.26: коров у водопоя нет (COW_ON = false) - вместо них по лугу прыгают зайцы, такие же, как зайцы
  // охотника (econ.js), только для вида: на них не охотятся. Коровы остаются в сцене невидимыми
  const COW_ON = false;
  const pondHareGeo = merge([paint(xf(sph(0.07, 9, 7), { p: [0, 0.07, 0], s: [0.85, 0.8, 1.25] }), 0x8a7356), paint(xf(sph(0.045, 8, 6), { p: [0, 0.12, 0.08] }), 0x8f785a),
    paint(xf(new THREE.ConeGeometry(0.015, 0.09, 5), { p: [-0.018, 0.19, 0.06], r: [-0.3, 0, 0.15] }), 0x7c6650), paint(xf(new THREE.ConeGeometry(0.015, 0.09, 5), { p: [0.018, 0.19, 0.06], r: [-0.3, 0, -0.15] }), 0x7c6650),
    paint(xf(sph(0.025, 6, 5), { p: [0, 0.08, -0.09] }), 0xece6da)]);
  const pondHares = COW_ON ? [] : [0, 1, 2, 3, 4, 5, 6].map(() => { const m = new THREE.Mesh(pondHareGeo, matVC); m.castShadow = true; m.scale.setScalar(0.0001); world.add(m);
    const [x, z] = meadow(null); return { m, x, z, tx: x, tz: z, gx: x, gz: z, t: R(0.5, 4), hop: 0, ry: rnd() * TAU }; });
  function stepPondHares(dt, k) {
    for (const o of pondHares) {
      o.t -= dt;
      // сидит, потом скачет к новому месту на лугу прыжками по 0.15-0.35
      if (o.t <= 0 && o.hop <= 0) {
        if (Math.hypot(o.gx - o.x, o.gz - o.z) < 0.12) { [o.gx, o.gz] = meadow(o); o.t = R(1.5, 6); continue; }
        const dx = o.gx - o.x, dz = o.gz - o.z, d = Math.hypot(dx, dz), r = Math.min(d, R(0.15, 0.35));
        o.tx = o.x + dx / d * r; o.tz = o.z + dz / d * r; o.hop = 1; o.ry = Math.atan2(dx, dz); o.t = R(0.25, 0.9);
      }
      if (o.hop > 0) { o.hop = Math.max(0, o.hop - dt * 2.4); o.x += (o.tx - o.x) * Math.min(1, dt * 5); o.z += (o.tz - o.z) * Math.min(1, dt * 5); }
      const y = height(o.x, o.z) + (o.hop > 0 ? Math.sin((1 - o.hop) * Math.PI) * 0.08 : 0);
      o.m.position.set(o.x, y, o.z); o.m.rotation.y = turn(o.m.rotation.y, o.ry, ease(10, dt)); o.m.scale.setScalar(Math.max(0.0001, k * (1 + Math.sin(clock * 9 + o.ry) * 0.02)));
    }
  }
  function stepCows(dt, first) {
    const k = Math.max(0.0001, pondK);
    if (!COW_ON) { cows.forEach((c) => { c.root.visible = false; }); stepPondHares(dt, k); stepBoy(dt, first); return; }
    cows.forEach((c, i) => {
      c.timer -= dt;
      if (c.mode === 'walk') {
        const dx = c.tx - c.x, dz = c.tz - c.z, d = Math.hypot(dx, dz);
        if (d < 0.05) { c.mode = 'graze'; c.timer = R(6, 14); }
        else { const sp = 0.13; c.x += dx / d * sp * dt; c.z += dz / d * sp * dt; c.ry = turn(c.ry, Math.atan2(dx, dz), ease(2.5, dt)); c.k += dt * 5.5; }
      } else if (c.timer <= 0) {
        if (c.mode === 'graze' && rnd() < 0.45) { c.mode = 'look'; c.timer = R(2, 4.5); }
        else { c.mode = 'walk'; [c.tx, c.tz] = meadow(c); }
      }
      // не сталкиваются: расходятся, если подошли вплотную
      for (const o of cows) if (o !== c) { const dx = c.x - o.x, dz = c.z - o.z, d = Math.hypot(dx, dz); if (d > 0 && d < 0.55) { c.x += dx / d * (0.55 - d) * 0.5; c.z += dz / d * (0.55 - d) * 0.5; } }
      c.g += ((c.mode === 'graze' ? 1 : 0) - c.g) * ease(c.mode === 'graze' ? 1.5 : 3, dt);
      c.w += ((c.mode === 'walk' ? 1 : 0) - c.w) * ease(4, dt);
      c.root.position.set(c.x, height(c.x, c.z), c.z); c.root.rotation.y = c.ry; c.root.scale.setScalar(c.s0 * k);
      poseCow(c, c.k, c.w, c.g, clock + i);
    });
    stepBoy(dt, first);
  }
  // мальчик сидит на берегу пруда лицом к воде и удит: удочка в руках, леска к поплавку, поплавок качается и иногда ныряет
  const boy = makePerson({ kid: true }); world.add(boy.root); boy.root.scale.multiplyScalar(0.0001); boy.k = 0;
  // на берегу чаши пруда (вода радиусом 0.98, край до 1.2) с той стороны, что видна с камеры, мимо камней
  const boyAt = (() => { const a = 0.5, r = 1.32, br = 0.5;
    return { x: pondC.x + Math.cos(a) * r, z: pondC.z + Math.sin(a) * r, ry: Math.atan2(-Math.cos(a), -Math.sin(a)), bx: pondC.x + Math.cos(a) * br, bz: pondC.z + Math.sin(a) * br }; })();
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.008, 0.62, 5).translate(0, 0.31, 0), new THREE.MeshStandardMaterial({ color: 0x6a4a2e, roughness: 0.8 }));
  rod.position.set(0.05, 0.2, 0.12); rod.rotation.set(1.0, 0, 0); boy.root.add(rod);
  const bobber = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), new THREE.MeshStandardMaterial({ color: 0xd8382c, roughness: 0.5 })); world.add(bobber);
  const lineGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3)), line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0xe8e2d0, transparent: true, opacity: 0.7 })); line.frustumCulled = false; world.add(line);
  const tip = new THREE.Vector3(); let dip = 0, dipT = R(4, 9);
  // тест руками 4, п.3: рыбака у пруда (мальчик с удочкой, поплавок, леска) нет - BOY_ON = false; рыбак-копейщик на берегу
  // моря остаётся (econ.js). true - как было
  const BOY_ON = false;
  function stepBoy(dt) {
    if (!BOY_ON) { boy.root.visible = bobber.visible = line.visible = false; return; }
    const k = Math.max(0.0001, pondK), shown = k > 0.01; bobber.visible = line.visible = shown;
    boy.root.position.set(boyAt.x, height(boyAt.x, boyAt.z), boyAt.z); boy.root.rotation.y = boyAt.ry; boy.root.scale.setScalar(0.62 * k);
    boy.k += dt * 12; poseTo(boy, 'sit', boy.k, false, 0, dt);
    boy.armL.a.rotation.set(-1.15, 0, 0.15); boy.armR.a.rotation.set(-1.15, 0, -0.15); boy.armL.b.rotation.x = boy.armR.b.rotation.x = -0.35; boy.head.rotation.set(0.25, Math.sin(clock * 0.3) * 0.15, 0);
    dipT -= dt; if (dipT <= 0) { dip = 1; dipT = R(5, 11); } dip = Math.max(0, dip - dt * 1.4);
    rod.rotation.x = 1.0 - dip * 0.35;
    bobber.position.set(boyAt.bx, pondY + 0.05 + Math.sin(clock * 2.1) * 0.006 - dip * 0.03, boyAt.bz);
    rod.updateWorldMatrix(true, false); tip.set(0, 0.62, 0).applyMatrix4(rod.matrixWorld);
    const P = lineGeo.attributes.position; P.setXYZ(0, tip.x, tip.y, tip.z); P.setXYZ(1, bobber.position.x, bobber.position.y + 0.01, bobber.position.z); P.needsUpdate = true;
  }
  function stepMammoth(dt, first) {
    if (!first && !up('pond')) return;
    if (COWS) {   // стадо коров вместо мамонтов: мамонты и охотники спрятаны, их звуки молчат
      if (!first) pondK = Math.min(1, pondK + dt * 0.5);
      mam.root.visible = baby.root.visible = false; hunters.forEach((h) => { h.root.visible = false; }); stepCows(dt, first); return;
    }
    if (!first) { pondK = Math.min(1, pondK + dt * 0.5); huntK = clamp(huntK + dt * (pondK >= 1 ? 0.12 : 0), 0, 1); mam.root.scale.setScalar(Math.max(0.0001, pondK)); baby.root.scale.setScalar(Math.max(0.0001, 0.5 * pondK)); hunters.forEach((h) => h.root.scale.setScalar(huntK > 0.85 ? easeOutElastic((huntK - 0.85) / 0.15) : 0.0001)); }
    MAM.timer -= dt;
    const tame = herd.mode !== 'wild';
    if (MAM.timer <= 0 && huntK >= 1) {
      if (!tame) { MAM.dir *= -1; MAM.timer = MAM.dir > 0 ? R(9, 14) : R(4, 5.5); MAM.rearT = 1.3; }
      else { MAM.dir = 1; MAM.timer = R(12, 19); if (herd.mode === 'stone') MAM.rearT = 1.3; } // боевой мамонт иногда встаёт на дыбы вместе с всадником
      MAM.sq = 0.7; audio.at('trumpet', MAM.x, MAM.z);
    }
    const rearing = MAM.rearT > 0; if (rearing) MAM.rearT -= dt;
    if (MAM.sq > 0) { MAM.sq -= dt; if (MAM.sq <= 0) audio.at('squeak', BABY.x, BABY.z); }
    const chase = MAM.dir < 0;
    MAM.rear += ((rearing ? Math.pow(Math.sin(Math.PI * clamp(1 - MAM.rearT / 1.3, 0, 1)), 0.6) : 0) - MAM.rear) * ease(12, dt);
    const pace = herd.mode === 'steam' ? 0.22 : herd.mode === 'stone' ? 0.38 : herd.mode === 'spirit' ? 0.2 : 0.3;
    MAM.vel += ((rearing ? 0 : MAM.dir * (chase ? 0.95 : pace)) - MAM.vel) * ease(3.5, dt);
    MAM.th += MAM.vel * dt;
    MAM.gap = clamp(MAM.gap + (chase ? 0.5 : -0.09) * dt, 0.62, 1.7);
    const sp = Math.abs(MAM.vel), runK = smooth(0.35, 0.9, sp), lin = sp * 2.6;
    MAM.k += dt * lin * lerp(9.8, 5.6, runK);
    [MAM.x, MAM.z] = onRing(MAM.th);
    const t = first ? 1 : ease(4.5, dt);
    MAM.ry = turn(MAM.ry, faceOn(MAM.th, MAM.dir), t);
    mam.root.position.set(MAM.x, height(MAM.x, MAM.z), MAM.z); mam.root.rotation.y = MAM.ry;
    poseMammoth(mam, MAM.k, lerp(0.32, 0.55, runK) * Math.min(1, sp / 0.12), MAM.rear, clock);
    const sc = Math.floor(MAM.k / 4);
    if (sc !== MAM.stepC && !first && pondK >= 1) { MAM.stepC = sc; audio.at('step', MAM.x, MAM.z, 0.45 + runK * 0.55); if (runK > 0.4) for (let i = 0; i < 3; i++) dust(MAM.x + R(-0.25, 0.25), mam.root.position.y + 0.05, MAM.z + R(-0.25, 0.25)); }
    if (rearing && MAM.rearT < 0.14 && MAM.rearT + dt >= 0.14) { audio.at('step', MAM.x, MAM.z, 1.3); for (let i = 0; i < 8; i++) dust(MAM.x + R(-0.4, 0.4), mam.root.position.y + 0.05, MAM.z + R(-0.4, 0.4)); }
    // мамонтёнок всегда с той стороны матери, где нет охотников
    const bth = MAM.th + 0.52 + Math.sin(MAM.k * 0.05) * 0.05; [BABY.x, BABY.z] = onRing(bth, 0.97);
    BABY.ry = turn(BABY.ry, faceOn(bth, MAM.dir), t); BABY.k += dt * lin * 16;
    baby.root.position.set(BABY.x, height(BABY.x, BABY.z), BABY.z); baby.root.rotation.y = BABY.ry; poseMammoth(baby, BABY.k, 0.5 * Math.min(1, sp / 0.12), MAM.rear * 0.25, clock * 1.6 + 2);
    hunters.forEach((h, i) => {
      if (tame && herdSpecial(h, i, dt, first)) return;
      const th = MAM.th - (MAM.gap + i * 0.22), [x, z] = onRing(th, 1 + (i - 1) * 0.11);
      h.ry = turn(h.ry, faceOn(th, MAM.dir), first ? 1 : ease(rearing ? 5 : 8, dt)); h.root.position.set(x, height(x, z), z); h.root.rotation.y = h.ry;
      h.k += dt * lin * (chase ? 11.5 : 15.5);
      poseTo(h, rearing || sp < 0.05 ? 'idle' : runK > 0.5 ? 'run' : 'walk', h.k, false, 0, dt);
      h.armK += ((chase && !rearing ? 1 : 0) - h.armK) * ease(6, dt);
      if (h.armK > 0.01) { h.armL.a.rotation.x = lerp(h.armL.a.rotation.x, -2.9, h.armK); h.armR.a.rotation.x = lerp(h.armR.a.rotation.x, -2.9, h.armK); h.armL.a.rotation.z = lerp(h.armL.a.rotation.z, -0.4, h.armK); h.armR.a.rotation.z = lerp(h.armR.a.rotation.z, 0.4, h.armK); }
      if (chase && !rearing && huntK >= 1 && Math.random() < dt * 0.5) audio.at('cheer', x, z, false);
    });
  }

  // ---------- чайки, морской змей, дух-олень, рыба ----------
  const gulls = []; for (let i = 0; i < (ctx.LITE ? 5 : 11); i++) { const g = makeGull(); world.add(g.root); gulls.push(Object.assign(g, { r: R(7, 19), sp: R(0.1, 0.2) * (rnd() < 0.5 ? 1 : -1), ph: R(0, 6.28), y: R(2.8, 5.2) })); }
  const serp = makeSerpent(); world.add(serp.root);
  const SER = { a: 2.2, roll: Math.PI, wait: 9, rolling: false, x: 0, z: 0 };
  // олень стоит в сцене с самого начала, просто крошечный: так свет от него не меняет число источников и ничего не пересобирается
  const stag = makeStag(); stag.root.scale.setScalar(0.0001); world.add(stag.root);
  const treeReg = ctx.regions.regs[2];
  const STAG = { th: 0, k: 0, mode: 'walk', timer: 6, on: false, cx: treeReg.x, cz: treeReg.z, grow: 0, gz: 0, lk: 0, vel: 0, bell: 4 };
  stag.root.position.set(STAG.cx, -2, STAG.cz);
  function stepStag(dt) {
    if (!STAG.on) return; STAG.timer -= dt;
    if (STAG.timer <= 0) { STAG.mode = STAG.mode === 'walk' ? pick(['graze', 'look']) : 'walk'; STAG.timer = STAG.mode === 'walk' ? R(5, 9) : R(3, 5); }
    STAG.vel += ((STAG.mode === 'walk' ? 0.16 : 0) - STAG.vel) * ease(2.5, dt); STAG.th += STAG.vel * dt; STAG.k += dt * STAG.vel * 2.8 * 13;
    STAG.gz += ((STAG.mode === 'graze' ? 1 : 0) - STAG.gz) * ease(2.5, dt); STAG.lk += ((STAG.mode === 'look' ? 1 : 0) - STAG.lk) * ease(2.5, dt);
    const x = STAG.cx + Math.cos(STAG.th) * 2.9, z = STAG.cz + Math.sin(STAG.th) * 2.7;
    stag.root.position.set(x, height(x, z), z); stag.root.rotation.y = Math.atan2(-Math.sin(STAG.th), Math.cos(STAG.th));
    poseStag(stag, STAG.k, Math.min(1, STAG.vel / 0.12), STAG.gz, STAG.lk, clock);
    STAG.bell -= dt; if (STAG.bell <= 0 && !STAG.leave) { STAG.bell = R(7, 14); audio.at('bell', x, z); }
  }
  const fishGeo = merge([paint(xf(sph(0.07, 10, 6), { s: [0.45, 0.8, 2.1] }), 0xc4d2d8, (c, x, y) => { if (y > 0.02) c.set(0x5f7f8c); }), paint(xf(new THREE.ConeGeometry(0.05, 0.09, 4), { p: [0, 0, -0.18], r: [-Math.PI / 2, 0, 0], s: [0.25, 1, 1] }), 0x7f98a4)]);
  const fishMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.4, envMapIntensity: 1.2 });
  const fishes = [0, 1, 2].map(() => { const m = new THREE.Mesh(fishGeo, fishMat); m.castShadow = true; m.rotation.order = 'YXZ'; m.position.set(0, -3, 0); world.add(m); return { m, t: 1, x: 0, z: 0, dx: 0, dz: 0, h: 0.4 }; });
  function jumpFish() {
    const f = fishes.find((q) => q.t >= 1); if (!f) return;
    for (let n = 0; n < 8; n++) { const a = Math.random() * TAU, x = Math.cos(a) * R(14, 22), z = Math.sin(a) * R(12.5, 18) - 0.5; if (height(x, z) > -0.6) continue; f.x = x; f.z = z; f.dx = -Math.sin(a) * 0.9; f.dz = Math.cos(a) * 0.9; f.h = R(0.3, 0.55); f.t = 0; audio.at('plop', x, z); for (let i = 0; i < 4; i++) fx.spray(x, 0.03, z, 0.3); return; }
  }

  // ---------- мелкие частицы ----------
  const emitAt = (rate, dt, fn) => { let n = rate * dt; while (n > 0) { if (n >= 1 || Math.random() < n) fn(); n -= 1; } };
  const rr = (a, b) => a + (b - a) * Math.random();
  function dust(x, y, z) { fx.soft.emit({ x, y, z, vx: rr(-0.3, 0.3), vy: rr(0.15, 0.45), vz: rr(-0.3, 0.3), life: rr(0.9, 1.6), s0: 0.12, s1: 0.55, a: 0.3, r: 0.62, g: 0.54, b: 0.4, drag: 1.2, fadeIn: 0.1 }); }
  function leaf(x, z) { const h = height(x, z); if (h < 0.3) return; const c = Math.random(); fx.soft.emit({ x, y: h + rr(1.0, 2.0), z, vx: rr(-0.15, 0.25), vy: rr(-0.35, -0.2), vz: rr(-0.15, 0.15), life: rr(3.5, 5.5), s0: 0.05, s1: 0.045, a: 0.95, r: c < 0.5 ? 0.85 : 0.45, g: c < 0.5 ? 0.55 : 0.62, b: 0.15, wob: 1.6, drag: 0.6, fadeIn: 0.08 }); }
  const BFLY = [[1.0, 0.85, 0.25], [1.0, 1.0, 0.95], [1.0, 0.55, 0.2], [0.55, 0.75, 1.0]];
  function butterfly() { const x = rr(-14, 13), z = rr(-12, 11), h = height(x, z); if (h < 0.45 || h > 1.2) return; const c = BFLY[(Math.random() * 4) | 0]; fx.soft.emit({ x, y: h + rr(0.15, 0.5), z, vx: rr(-0.2, 0.2), vy: rr(-0.02, 0.08), vz: rr(-0.2, 0.2), life: rr(5, 9), s0: 0.05, s1: 0.05, a: 1, r: c[0], g: c[1], b: c[2], wob: 3.2, drag: 1.6, fadeIn: 0.1 }); }
  const FOREST_PTS = [[LAY.forestE.x, LAY.forestE.z], [LAY.forestW.x, LAY.forestW.z], [LAY.forestE.x - 1, LAY.forestE.z + 1.5], [LAY.forestW.x + 1, LAY.forestW.z + 1.5]];

  // ---------- события подъёма земли ----------
  const live = { steam: null, geyser: null, wisps: [], petals: null };
  const api = { unstuck: unstuckN, audio, fx, folk, huts, totem, totemAt, live, stag: STAG, hutSmoke: true, tent: startTent, boat: startBoat, addObstacle: (o) => { OBST.push(o); return o; }, obstacles: OBST, herd, pond: pondC };
  api.props = props; api.sites = sites; api.spawn = spawn;
  api.allBuilt = () => sites.every((st) => st.done);
  api.villageBuilt = () => sites.every((st) => st.key !== 'village' || st.done);
  api.living = living;
  api.addSpot = (s) => SPOTS.push(s);
  api.setFence = (f) => { fence = f; };
  // 27.11 ворота: крючок - кого закрытые ворота пропускают (fn(v, plot) -> true): только проём настоящих ворот, не стену и не
  // глухую стену. По умолчанию никого (ночью закрытые ворота - стена для всех). Ночной поход сейчас пускает siege.js сам
  // (fence.open: defense-rules.js letIn открывает ворота стороны, пока отряд рядом) - крючок для пропуска по одному жителю
  api.setGatePass = (fn) => { gatePass = fn || null; };
  api.setThreats = (list) => { threats = list; };
  api.threatList = () => threats;   // Ж2 (7): econ.js nightHireCheck - чудики рядом с путём нанятого   // siege.js: где чудики (x, z, bang - колотит в ворота); от них жители пугаются
  api.goTo = (v, s) => goTo(v, s);   // для проверок: отправить жителя к месту
  api.fenceBlocked = (x0, z0, x1, z1) => blocked(x0, z0, x1, z1);   // для проверок
  api.boostSpots = (type, k) => { for (const s of SPOTS) if (s.type === type) s.w *= k; };
  // позвать ближайших свободных жителей к новому месту
  api.sendTo = (type, n, only) => { const list = only ? [only] : SPOTS.filter((s) => s.type === type); if (!list.length) return; folk.filter((v) => v.alive && !v.eco && !v.shaman && !v.chief && !v.role && v.act !== 'inside').map((v) => ({ v, d: Math.hypot(v.x - list[0].x, v.z - list[0].z) })).sort((a, b) => a.d - b.d).slice(0, n).forEach(({ v }, i) => { v.carrying = null; v.next = undefined; goTo(v, list[i % list.length]); }); };
  // ---- жители экономики (econ.js) ----
  // новый житель: opts - { look: 'tramp' | 'idle' | 'worker' | 'decor', kid, woman }; quick - без появления с подскоком
  // Фигурка жителя экономики. Ушедший с острова (econ.js 'left') прячется (ecoHide), а бродяги в лагерях всё время
  // появляются новые: без повторного использования спрятанные фигурки копились (прогон tools/playthrough.mjs: к 16-й ночи
  // 40 фигурок на 20 жителей, по ~32 узла сцены каждая). Берём спрятанную того же вида (взрослый, женщина, ребёнок)
  api.ecoAdd = (opts, x, z, quick = true) => {
    const kind = (opts.kid ? 'k' : '') + (opts.woman ? 'w' : '');
    let v = folk.find((q) => q.eco && !q.alive && q.ecoKind === kind);
    if (v) {
      Object.assign(v, { tx: x, tz: z, carrying: null, spot: null, walkT: 0, via: null, stuckT: 0, bestD: 1e9, role: null, chat: null, econ: null, walkClip: '', ecoPray: false, speedK: 1, brave: false, yOff: 0 });
      if (opts.look) setLook(v, opts.look);
    } else { v = addPerson(opts, x, z); v.eco = true; v.ecoKind = kind; }
    v.hist = []; spawn(v, x, z, quick); v.act = 'idle'; v.ecoClip = 'idle'; v.timer = 1e9; return v;
  };
  // идти к точке: o.ring - встать на кольце вокруг неё, o.r - разброс, fx/fz - куда смотреть, snd - звук удара в работе
  api.ecoGo = (v, x, z, o = {}) => { goTo(v, { type: 'eco', x, z, r: o.r ?? 0.04, ring: o.ring || 0, fx: o.fx ?? x, fz: o.fz ?? z, snd: o.snd || '', pass: !!o.pass }); v.timer = 1e9; };
  api.ecoHide = (v) => { v.alive = false; v.root.visible = false; };
  api.fireOut = () => { doused = true; fireOn = false; };   // проигрыш: костёр потушен (siege.js)
  api.setEcoArrive = (fn) => { ecoCb = fn; };
  api.freeAt = (x, z, m) => freeAt(x, z, m);
  // дом достроен: дым из трубы, свет в окне (два первых дома), сценарии культа видят его как избу
  api.addHut = (mesh, x, z, rot, s = 1) => { const h = { x, z, rot, s, top: height(x, z) + 1.5 * s, mesh, spot: { x, z }, built: true, door: [x + Math.sin(rot) * 1.2 * s, z + Math.cos(rot) * 1.2 * s] }; huts.push(h); return h; };
  // рыбацкий навес построен: лодка рыбака выходит в море, у воды можно удить
  // boat = false (тест руками 3, п.2, рыбак-копейщик): лодки с отдельным рыбаком нет - рыбачит житель навеса с берега
  api.fisheryOn = (boat = true) => { if (boat) BOAT.on = true; fishSpots.forEach((sp) => { sp.on = true; }); };
  api.fishSpots = fishSpots;
  api.pierSpot = pierSpot;
  api.fireSeats = fireSeats;
  api.praySpot = praySpot;   // где молятся: у первого тотема, когда встал большой - у него
  api.workSpots = () => SPOTS.filter((s) => s.type === 'work' && s.on);   // стройка частокола (siege.js): туда идут свободные плотники
  api.removeSpots = (type) => { for (let i = SPOTS.length - 1; i >= 0; i--) if (SPOTS[i].type === type) SPOTS.splice(i, 1); };
  // вождь выходит к костру, племя собирается слушать
  api.summon = () => {
    if (CHIEF_NPC) { chief.role = null; chief.carrying = null; chief.next = undefined; goTo(chief, speakSpot); }   // 27.11 вождь: с духом-вождём к костру выходит не житель (было без условия)
    folk.filter((v) => v.alive && !v.eco && !v.shaman && !v.chief && !v.role && v.act !== 'inside').map((v) => ({ v, d: Math.hypot(v.x, v.z) })).sort((a, b) => a.d - b.d).slice(0, 12).forEach(({ v }) => { v.carrying = null; v.next = undefined; goTo(v, fireSpot); });
  };
  api.rejoice = () => { folk.forEach((v, i) => { if (!v.alive || v.eco || v.role || v.act === 'inside' || v.state !== 'do') return; v.act = 'cheer'; v.timer = R(2.5, 4.5); v.yOff = 0; if (i % 4 === 0) audio.at('cheer', v.x, v.z, v.kid); }); if (chief.state === 'do') { chief.act = 'cheer'; chief.timer = 4; } };
  let watchers = [], roarT = 0;
  api.onRiseStart = (r) => {
    audio.at('rise', r.x, r.z);
    for (let i = 0; i < 40; i++) { const a = rnd() * 6.28, d = R(0.2, 1.8); fx.spray(r.x + Math.cos(a) * d, 0.05, r.z + Math.sin(a) * d, 0.8); }
    // ближайшие жители бросают дела и смотрят
    watchers = folk.filter((v) => v.alive && !v.eco && !v.role && v.act !== 'inside' && !v.carrying && v.state === 'do').map((v) => ({ v, d: Math.hypot(v.x - r.x, v.z - r.z) })).sort((a, b) => a.d - b.d).slice(0, 8).map((o) => o.v);
    watchers.forEach((v) => { v.act = 'idle'; v.yOff = 0; v.next = undefined; v.face = Math.atan2(r.x - v.x, r.z - v.z); v.timer = 6.5; });
  };
  api.onRising = (r, k, dt) => {
    if (k > 0.96) return;
    roarT -= dt || 0.03; if (roarT <= 0) { roarT = 0.45; const a = rnd() * 6.28; audio.at('splash', r.x + Math.cos(a) * 1.5, r.z + Math.sin(a) * 1.5, 0.5 + Math.sin(k * Math.PI) * 0.6); }
    for (let i = 0; i < 26; i++) { const a = rnd() * 6.28, d = R(0, r.r * 1.5), x = r.x + Math.cos(a) * d, z = r.z + Math.sin(a) * d, h = height(x, z); if (Math.abs(h) < 0.1) fx.spray(x, 0.03, z, 0.55 + Math.sin(k * Math.PI) * 0.5); else if (h > 0.1 && h < 0.5 && i < 5) fx.steam(x, h, z, 0.3); }
  };
  api.onLand = (r) => {
    audio.at('land', r.x, r.z, r.i === 2);
    for (let i = 0; i < 46; i++) { const a = rnd() * 6.28, d = R(0, r.r); const x = r.x + Math.cos(a) * d, z = r.z + Math.sin(a) * d; fx.spark(x, Math.max(height(x, z), 0) + 0.2, z, ...(r.i === 2 ? [3, 1, 2.4] : [0.6, 2.6, 3.2])); }
    watchers.forEach((v, i) => { if (v.state === 'do' && v.act === 'idle') { v.act = 'cheer'; v.timer = R(1.6, 2.6); if (i < 4) audio.at('cheer', v.x, v.z, v.kid); } }); watchers = [];
    r.popN = 0;
  };
  api.onRegionReady = (r, quick) => {
    if (r.kind === 'land') {
      // режим "весь остров": всё, что стоит на этой земле, появляется сразу и достроенным
      if (quick) {
        if (r.key === 'village') fireOn = true;
        for (const st of staged) if (st.key === r.key && (!st.cond || st.cond())) { st.t = 1e9; st.done = true; st.o.scale.copy(st.o.userData.s0); }   // с условием (пирс) - когда условие выполнено, обычным порядком
        // при входе из сохранения достраиваются только те стройки, что были закончены; остальные племя достроит само
        for (const st of sites) if (st.key === r.key && !st.done && (!ctx.restore || ctx.restore.sites.has(sites.indexOf(st)))) { st.k = 1; st.grow(1); st.done = true; st.open = true; st.spot.on = false; st.finish(true); }
        if (r.key === 'pond') { pondK = 1; huntK = 1; }
      } else if (r.key === 'village') folk.forEach((v) => { if (v.alive && !v.eco && v.state === 'do' && v.act !== 'inside') { v.act = 'cheer'; v.timer = R(1.5, 3); audio.at('cheer', v.x, v.z, v.kid); } });
      return;
    }
    let spot;
    if (r.i === 0 && r.castle) { const g = r.extra.gate; SPOTS.push(spot = { type: 'park', x: g.x, z: g.z, ring: 0.9, fx: r.x, fz: r.z, w: 6 }); OBST.push({ x: r.x, z: r.z, r: 2.4 }); }   // замок: приходят к воротам, сидят и смотрят
    else if (r.i === 0) { r.pools.slice(1).forEach((p) => SPOTS.push(spot = { type: 'spring', x: p.x, z: p.z, r: 0.1, y: p.y, fx: r.x, fz: r.z, w: 4 })); OBST.push({ x: r.pools[0].x, z: r.pools[0].z, r: 1.25 }); live.steam = r; live.geyser = Object.assign({ t: 3, on: 0 }, r.extra.geyser); }
    else if (r.i === 1) { SPOTS.push(spot = { type: 'stones', x: r.x, z: r.z, ring: 0.85, fx: r.x, fz: r.z, w: 6 }); OBST.push({ x: r.x, z: r.z, r: 0.5 }); live.wisps.push({ x: r.x, z: r.z, rad: 1.6, c: [0.5, 2.4, 3.0] }); if (shaman.alive && !shaman.role && !quick) goTo(shaman, spot); }
    else { SPOTS.push(spot = { type: 'tree', x: r.x, z: r.z, ring: 1.6, fx: r.x, fz: r.z, w: 6 }); OBST.push({ x: r.x, z: r.z, r: 0.7 }); live.wisps.push({ x: r.x, z: r.z, rad: 2.4, c: [3.0, 1.0, 2.4] }); live.petals = r; STAG.on = true; if (!quick) audio.at('bell', r.x, r.z); }
    if (!quick) folk.filter((v) => v.alive && !v.eco && !v.shaman && !v.role && v.act !== 'inside').map((v) => ({ v, d: Math.hypot(v.x - r.x, v.z - r.z) })).sort((a, b) => a.d - b.d).slice(0, 9).forEach(({ v }) => { v.carrying = null; v.next = undefined; goTo(v, spot); });
  };
  // потратить очко веры на подъём земли
  // n - собранные очки, ripe - готовые шары у тотема, которые ждут клика; пока висят три, новые не копятся
  // стартовая вера - по правилам экономики (econ-rules.js RULES.startFaith, прогон 3.4б: 16)
  const F = ctx.faith = { n: ECON.startFaith, ripe: 0, frac: 0, total: ECON.startFaith, max: altarOn() ? ALTAR_MAX : 3, praying: 0 };
  const _pv = new THREE.Vector3();
  // клик по шару веры: cx, cy - точка на экране в долях (-1..1), aspect - ширина к высоте
  api.faithAt = (cx, cy, aspect) => { for (let i = 0; i < F.ripe; i++) { _pv.copy(bank[i].position).project(ctx.camera); if (_pv.z < 1 && Math.hypot((_pv.x - cx) * aspect, _pv.y - cy) < 0.11) return i; } return -1; };
  api.collect = (i) => { if (i < 0 || i >= F.ripe) return false; const p = bank[i].position; F.ripe--; F.n++; audio.at('faith', p.x, p.z); for (let k = 0; k < 30; k++) fx.spark(p.x, p.y, p.z, 4, 3.9, 3.2); bank[i].scale.setScalar(0.0001); return true; };
  // П8 (тест руками 6): житель сдал n очков на алтарь - шары у истукана; вернёт, сколько не поместилось (spirit.js уронит рядом)
  api.altarPut = (n) => { if (!altarOn() || !(n > 0)) return n > 0 ? n : 0; const put = Math.min(n, F.max - F.ripe); F.ripe += put; F.total += put; const T = bigTotem ? totemAt : totem0At, ty = height(T.x, T.z) + (bigTotem ? 2.45 : 1.55); if (put > 0) { audio.at('pop', T.x, T.z); for (let i = 0; i < 10 * put; i++) fx.spark(T.x, ty, T.z, 3.4, 2.6, 0.9); } return n - put; };
  api.altarAt = () => ({ x: praySpot.x, z: praySpot.z, n: F.ripe, room: F.max - F.ripe });
  // поправка 3.6: цена подъёма по земле (locs-rules.js): дальние 4 веры, ближние 1
  api.spend = (r) => { const cost = r ? landCost(r.key) : 1; if (F.n < cost || F.n <= 0) return false; F.n -= cost; const T = bigTotem ? totemAt : totem0At, y = height(T.x, T.z) + (bigTotem ? 2.4 : 1.6); for (let i = 0; i < 24; i++) fx.spark(T.x, y, T.z, 3.4, 2.6, 0.9); audio.at('whoosh', T.x, T.z); return true; };

  // лодка рыбака: причал - море - лов - причал
  function stepBoat(dt, time) {
    const B = BOAT; if (!B.on) return; B.k = Math.min(1, B.k + dt); boat.scale.setScalar(Math.max(0.0001, B.k)); B.t -= dt;
    const late = eveNow > 0.15 || !!(ctx.clock && ctx.clock.phase !== 'day');   // к вечеру и ночью рыбак дома
    if (B.st === 'land' || B.st === 'home') { stepFisherHome(B, dt, late); boat.position.set(B.x, 0.02 + Math.sin(time * 1.3) * 0.025, B.z); boat.rotation.set(0, B.ry, Math.sin(time * 1.0) * 0.06); return; }
    if (B.st === 'dock') { if (late && fisher.rig) { fisherAshore(B); return; } if (B.t <= 0 && !late) { B.st = 'out'; B.t = 10; audio.at('splash', B.x, B.z, 0.5); } }
    else if (B.st === 'fish') { B.ry += dt * 0.07; if (B.t <= 0 || late) { B.st = 'back'; B.t = 10; } }
    else {
      const u = 1 - Math.max(B.t, 0) / 10, e = u * u * (3 - 2 * u), f = B.st === 'out' ? e : 1 - e, nx = lerp(dockX, seaX, f) + Math.sin(f * Math.PI) * 1.3 * (B.st === 'out' ? 1 : -1), nz = lerp(dockZ, seaZ, f), dx = nx - B.x, dz = nz - B.z;
      if (dx * dx + dz * dz > 1e-9) B.ry = turn(B.ry, Math.atan2(dx, dz), ease(2.5, dt)); B.x = nx; B.z = nz;
      if (Math.random() < dt * 7) fx.spray(B.x - Math.sin(B.ry) * 0.7, 0.03, B.z - Math.cos(B.ry) * 0.7, 0.16);
      if (B.t <= 0) { if (B.st === 'out') { B.st = 'fish'; B.t = R(13, 18); } else { B.st = 'dock'; B.t = R(7, 11); audio.at('cheer', dockX, dockZ - 1.2, false); audio.at('splash', dockX, dockZ, 0.5); } }
    }
    boat.position.set(B.x, 0.02 + Math.sin(time * 1.3) * 0.025, B.z); boat.rotation.set(0, B.ry, Math.sin(time * 1.0) * 0.06);
    fisherK += dt * 12; if (B.st === 'fish') { fisherCast -= dt; if (fisherCast < -R(4, 7)) fisherCast = 2.2; } else fisherCast = 0;
    if (fisher.rig) { const mode = B.st === 'out' || B.st === 'back' ? 'row' : B.st === 'fish' ? 'gig' : ''; fisher.rig.setBoat(mode); poseTo(fisher, 'sit', fisherK, false, 0, dt, mode || 'sit'); }
    else poseTo(fisher, fisherCast > 0 ? 'work' : 'sit', fisherK, false, 0, dt);
    if (fisherCast > 0 && fisherCast - dt <= 0) { const px = B.x + Math.sin(B.ry) * 0.9, pz = B.z + Math.cos(B.ry) * 0.9; audio.at('plop', px, pz); for (let i = 0; i < 3; i++) fx.spray(px, 0.03, pz, 0.25); }
  }

  // рыбак вылезает из лодки у причала и идёт на берег (в мир, шагом), там исчезает - ушёл домой; утром - снова в лодке
  function fisherAshore(B) {
    const r = fisher.root; r.updateMatrixWorld(true); const p = new THREE.Vector3(); r.getWorldPosition(p);
    world.add(r); r.position.set(p.x, height(p.x, p.z), p.z); r.rotation.set(0, 0, 0); r.scale.setScalar(fisher.s0f || (fisher.s0f = r.scale.x));
    fisher.rig.setBoat(''); B.st = 'land'; B.wx = p.x; B.wz = p.z; audio.at('splash', p.x, p.z, 0.4);
  }
  function stepFisherHome(B, dt, late) {
    const r = fisher.root;
    if (B.st === 'land') {
      const dx = B.hx - B.wx, dz = B.hz - B.wz, d = Math.hypot(dx, dz), sp = ADULT_SPEED * 0.9 * dt;
      if (d < 0.05) { B.st = 'home'; r.visible = false; return; }
      B.wx += dx / d * Math.min(sp, d); B.wz += dz / d * Math.min(sp, d); r.position.set(B.wx, Math.max(height(B.wx, B.wz), 0.0), B.wz); r.rotation.y = Math.atan2(dx, dz);
      poseTo(fisher, 'walk', fisherK, false, 0, dt, 'walk');
      return;
    }
    if (!late) { boat.add(r); r.visible = true; r.position.set(0, FISHER_SEAT, 0); r.rotation.set(0, 0, 0); B.st = 'dock'; B.t = R(3, 6); }
  }

  // ---------- огонь костра: пламя, искры, дым частицами (тест руками 4, п.6 - общий для костра и факелов) ----------
  // x, y, z - низ огня, K - размер (костёр FIRE_K = 0.5, факел около 0.2), rate - доля частиц от костра, smokeK - клуб дыма.
  // Частицы - в общих системах fx (particles.js): новых вызовов отрисовки нет. Костёр зовёт fireFx(0, fireY, 0, FIRE_K) -
  // ровно то, что было в update до выноса
  function fireFx(x, y, z, K, dt, eve, rate = 1, smokeK = 0.7) {
    const fk = 1 + eve * 0.3, j = 0.06 * K / FIRE_K;
    emitAt((60 + eve * 25) * 0.6 * rate, dt, () => fx.flame(x, y + 0.12 * K, z, fk * K * 1.15));
    emitAt((2.5 + eve * 6) * rate, dt, () => fx.ember(x + rr(-j, j), y + 0.5 * K + 0.1 * K / FIRE_K, z + rr(-j, j)));
    if (smokeK > 0) emitAt(3.2 * rate, dt, () => fx.smoke(x, y + 1.0 * K + 0.2 * K / FIRE_K, z, smokeK));
  }
  api.fireFx = fireFx;
  // ---------- кадр ----------
  const ST = { eve: 0, ready: [false, false, false], spots: [], regs: ctx.regions.regs, cult: null };
  const LOW = [1, 0, 0, 0.7, 0, 0, 1, 0, 1, 0, 0.6, 0, 0, 0.8, 0, 0], MID = [0, 0, 0.9, 0, 0.7, 0, 0, 0.8, 0, 0.7, 0, 0, 0.9, 0, 0.6, 0.8], HIGH = [0.6, 0.5, 0, 0.7, 0.5, 0, 0.8, 0, 0.6, 0, 0.6, 0.7, 0, 0.5, 0.7, 0.9];
  let flick = 1, flickT = 0, eighth = 0, gullT = 3, fishT = 2, t0 = true, igniteT = 0;
  function update(dt, time, eve) {
    clock = time; eveNow = eve; rigView.set(ctx.camera);   // камера - для редкого обновления дальних жителей
    // вещи появляются, когда готова их земля
    for (const st of staged) {
      if (st.done) continue; if (st.t < 0) { if (up(st.key) && (!st.cond || st.cond())) st.t = 0; else continue; }
      st.t += dt; const k = clamp((st.t - st.delay) / 0.9, 0, 1); if (k <= 0) continue;
      st.o.scale.copy(st.o.userData.s0).multiplyScalar(Math.max(0.0001, easeOutElastic(k))); if (!st.snd) { st.snd = true; audio.at('pop', st.o.position.x, st.o.position.z); } if (k >= 1) st.done = true;
    }
    // костёр загорается вскоре после того, как долина поднялась
    if (!fireOn && !doused && up('village')) { igniteT += dt; if (igniteT > 2.4) { fireOn = true; audio.at('whoosh', 0, 0); for (let i = 0; i < 16; i++) fx.ember(rr(-0.2, 0.2), fireY + 0.4, rr(-0.2, 0.2)); } }
    // стройки: открываются по очереди, идут быстрее, когда рядом работают люди
    for (const st of sites) {
      if (st.done) continue;
      if (!st.open) { if (up(st.key) && (!st.after || st.after.done) && (st.key !== 'village' || fireOn)) { st.open = true; st.spot.on = true; api.sendTo('build', 3, st.spot); } else continue; }
      let workers = 0; for (const v of folk) if (v.alive && v.state === 'do' && v.spot === st.spot) workers++;
      st.k = Math.min(1, st.k + dt / st.dur * (0.3 + 0.55 * Math.min(workers, 2))); st.grow(st.k);
      if (st.k >= 1) { st.done = true; st.spot.on = false; st.finish(false); }
    }
    // вера: её дают молящиеся у тотема. Чем больше земель поднято, тем быстрее
    { const T = bigTotem ? totemAt : totem0At, ty = height(T.x, T.z) + (bigTotem ? 2.45 : 1.55); let praying = 0, lands = 0;
      for (const v of folk) if (v.alive && v.state === 'do' && (v.spot === praySpot || v.ecoPray)) { praying++; if (Math.random() < dt * 1.6) { const hx = v.x, hy = v.root.position.y + 0.5, hz = v.z; fx.glow.emit({ x: hx, y: hy, z: hz, vx: (T.x - hx) * 0.8, vy: (ty - hy) * 0.8 + 0.3, vz: (T.z - hz) * 0.8, life: 1.25, s0: 0.06, s1: 0.02, a: 0.9, r: 3.4, g: 2.6, b: 0.9, fadeIn: 0.15 }); } }
      for (const k in regs) if (regs[k].state >= 3) lands++;
      F.praying = praying;
      // правила 16-17: шар за 40 с при трёх молящихся, меньше - до 0.45 этой скорости; земли тотем не ускоряют; ночью не молятся
      if (!totemFaithOn()) { F.frac = 0; F.ripe = altarOn() ? Math.min(F.ripe, F.max) : 0; }   // П8 (6): у алтаря лежит принесённое   // Ж8: и из старого сохранения шары не висят
      else if (F.ripe < F.max) { F.frac += dt * totemRate(praying, !!(ctx.clock && ctx.clock.phase !== 'day')); if (F.frac >= 1) { F.frac = 0; F.ripe++; F.total++; audio.at('bell', T.x, T.z); audio.at('pop', T.x, T.z); for (let i = 0; i < 18; i++) fx.spark(T.x, ty, T.z, 3.4, 2.6, 0.9); } }
      orb.position.set(T.x, ty + Math.sin(time * 2.1) * 0.04, T.z); orb.scale.setScalar(F.ripe >= F.max || !totemFaithOn() ? 0.0001 : (0.04 + 0.13 * F.frac) * (1 + 0.08 * Math.sin(time * 6)));
      // готовые шары медленно кружат у тотема и мерцают: их надо собрать кликом.
      // Вечером и ночью тише (проверка 26.11: ночью белый шар со столбом был самым ярким пятном кадра, ярче костра)
      // Проверка 26.11 (п.3): ночью крупным планом шар всё равно был белым пятном с ореолом в полэкрана. Теперь ночью тише
      // (k до 0.3, цвет теплее - не белая дыра), а вблизи камеры (ближе 14) тише ещё и шар, и ореол (c до 0.55, ореол
      // меньше). Днём издалека - как было (k = c = 1). Ярче 0.95 шар не гаснет: его всё равно видно и надо собрать
      const c = clamp((ctx.camera.position.distanceTo(_orbC.set(T.x, ty, T.z)) - 4) / 10, 0, 1) * 0.45 + 0.55;
      { const n = clamp(eve, 0, 1), k = 1 - 0.7 * n, key = Math.round(k * 50) * 100 + Math.round(c * 50);
        if (key !== matRipe.userData.key) { matRipe.userData.key = key; const I = Math.max(0.95, 4.2 * k * c);
          matRipe.color.setRGB(I, I * (4.0 / 4.2) * (1 - 0.05 * n), I * (3.3 / 4.2) * (1 - 0.2 * n)); matBeam.opacity = 0.09 * Math.max(0, k - 0.25) / 0.75;
          const h = (1 - 0.65 * n) * c; matHalo.color.setRGB(0.42 * h, 0.38 * h, 0.24 * h); matRipe.userData.glow = Math.max(0.35, k * c); } }
      const hs = 0.6 + 0.4 * (c - 0.55) / 0.45, gk = matRipe.userData.glow ?? 1;
      // П8 (тест руками 6): у алтаря до 10 шаров - мельче, круг шире, ореол и искры тише (10 ореолов сливались в белое облако)
      const ORB_K = altarOn() ? 0.62 : 1, ORB_R = altarOn() ? 0.82 : 0.68, HALO_K = altarOn() ? 0.4 : 1, GLOW_K = altarOn() ? 1.2 : 5;
      bank.forEach((m, i) => { const a = time * 0.4 + i * TAU / bank.length, on = i < F.ripe ? (1 + 0.16 * Math.sin(time * 5 + i * 2)) * ORB_K : 0, sc = m.scale.x + (on - m.scale.x) * Math.min(1, dt * 6); m.scale.setScalar(Math.max(0.0001, sc)); m.position.set(T.x + Math.cos(a) * ORB_R, ty + 0.22 + Math.abs(Math.sin(time * 2.4 + i * 1.3)) * 0.22, T.z + Math.sin(a) * ORB_R); m.userData.halo.scale.setScalar((1.25 + 0.35 * Math.sin(time * 4 + i)) * hs * HALO_K); if (i < F.ripe && Math.random() < dt * GLOW_K) fx.glow.emit({ x: m.position.x, y: m.position.y, z: m.position.z, vx: rr(-0.35, 0.35), vy: rr(0.1, 0.6), vz: rr(-0.35, 0.35), life: rr(0.6, 1.2), s0: 0.09, s1: 0.02, a: 1, r: 4 * gk, g: 3.9 * gk, b: 3.2 * gk, fadeIn: 0.1 }); }); }
    if (!dusk && eve > 0.6 && fireOn && living() >= 9) setDusk(true); else if (dusk && eve < 0.35) setDusk(false);
    // общий ритм вечера: барабаны, хоровод и костёр живут в одном темпе
    beat += dt * 1.9; // общий такт: по нему танцуют и у костра, и на ярмарке
    if (dusk) {
      { const ph = Math.floor(beat / 8) % 4; danceA += dt * (ph === 0 ? 0.5 : ph === 2 ? -0.55 : 0.1); }
      const e = Math.floor(beat * 2);
      if (e !== eighth) {
        eighth = e; const i = ((e % 16) + 16) % 16, d0 = drums[0], d1 = drums[1], d2 = drums[2], ready = (d) => d.who && d.who.state === 'drum';
        // три там-тама: низкий держит ритм, средний отвечает, высокий сыплет дробь
        if (LOW[i] && ready(d0)) { audio.at('tam', d0.x, d0.z, [78, LOW[i]]); d0.by = 1; }
        if (MID[i] && ready(d1)) { audio.at('tam', d1.x, d1.z, [124, MID[i]]); d1.by = 1; }
        if (HIGH[i] && ready(d2)) { audio.at('tam', d2.x, d2.z, [196, HIGH[i] * 0.7]); d2.by = 1; }
        if (ready(d0)) audio.at('shake', 0, 0, i % 4 === 0 ? 1 : 0.5);
        if (i % 2 === 0) { const v = folk[(Math.random() * folk.length) | 0]; if (v.state === 'dance') audio.at('stomp', v.x, v.z); }
        if (i % 8 === 0 && ready(d0)) for (let n = 0; n < 7; n++) fx.ember(rr(-0.15, 0.15), fireY + 0.5, rr(-0.15, 0.15));
        if (i === 0 && (e >> 4) % 2 === 1) folk.forEach((v, n) => { if (v.state === 'dance' && n % 3 === 0) audio.at('cheer', v.x, v.z, v.kid); });
      }
    }
    drums.forEach((d) => { d.by = Math.max(0, d.by - dt * 9); d.mesh.scale.set(d.s * (1 + d.by * 0.05), d.s * (1 - d.by * 0.08), d.s * (1 + d.by * 0.05)); });
    // Ускоренная съёмка, как в "Night of the Mini Dead": человечки ходят, работают и меняют дела быстрее настоящего времени.
    // Стройки, вера и подъём земель идут по обычным часам. Танец и барабаны тоже: у них общий такт.
    // тест руками 3, п.11: после шага - расталкивание тел (sepPush), потом жёсткое правило стены (fenceHold)
    sepBuild();
    for (let i = 0; i < folk.length; i++) { const v = folk[i]; if (!v.alive) continue; const px = v.x, pz = v.z; passV = v; stepPerson(v, v.state === 'dance' || v.state === 'drum' ? dt : dt * LAPSE); sepPush(v, dt); obHold(v); fenceHold(v, px, pz); passV = null; v.netMv = Math.hypot(v.x - px, v.z - pz); }   // passV - 27.11 ворота (крючок gatePass)
    shamanBell();
    stepMammoth(dt * 1.3, t0); stepStag(dt); t0 = false;
    stepBoat(dt, time);
    { const y = height(LAY.boat.x, LAY.boat.z) - 0.03; if (Math.abs(startBoat.position.y - y) > 1e-3) startBoat.position.y = y; }   // лодка старта лежит на берегу
    // огонь, дым, искры
    flickT -= dt; if (flickT <= 0) { flickT = 0.07; flick = 0.82 + Math.random() * 0.34; }
    // пламя, искры и дым костра - fireFx (выше), с поправки 4.6 он же у факелов
    if (fireOn) fireFx(0, fireY, 0, FIRE_K, dt, eve);
    if (api.hutSmoke) emitAt(1.4, dt, () => { const h = huts[(Math.random() * huts.length) | 0]; if (h && h.built) { const p = h.smoke || (h.smoke = smokeAt(h.mesh)); if (p) fx.smoke(p.x, p.y, p.z, 0.45); else fx.smoke(h.x, h.top, h.z, 0.45); } });
    fireLight.intensity += ((fireOn ? lerp(7, 50, eve) * flick : 0) - fireLight.intensity) * ease(18, dt); fireLight.position.y = fireY + 0.7 * FIRE_K + 0.15 + (flick - 1) * 0.12;
    hutLights.forEach((l, i) => { const h = huts[i]; if (h && l.userData.h !== h) lightHut(l, h); l.intensity = h && h.built ? eve * 10 * (0.9 + (flick - 1) * 0.5) : 0; });
    matEye.color.setRGB(2.6, 1.3, 0.3).multiplyScalar(0.25 + eve * 1.6 + Math.sin(time * 2.2) * 0.12);
    // источники и гейзер
    if (live.steam) { const r = live.steam; emitAt(5, dt, () => { const p = r.pools[(Math.random() * r.pools.length) | 0]; fx.steam(p.x, p.y, p.z, p.r); }); }
    if (live.geyser) { const g = live.geyser; g.t -= dt; if (g.t <= 0) { g.on = 1.8; g.t = R(8, 13); audio.at('geyser', g.x, g.z); } if (g.on > 0) { g.on -= dt; emitAt(120, dt, () => fx.soft.emit({ x: g.x + rr(-0.03, 0.03), y: g.y, z: g.z + rr(-0.03, 0.03), vx: rr(-0.25, 0.25), vy: rr(3.2, 5.2), vz: rr(-0.25, 0.25), life: rr(0.8, 1.3), s0: 0.1, s1: 0.5, a: 0.7, r: 0.95, g: 0.98, b: 1, grav: 5, drag: 0.3, fadeIn: 0.05 })); emitAt(12, dt, () => fx.steam(g.x, g.y + 1.2, g.z, 0.5)); } }
    // духи, светлячки, лепестки
    for (const w of live.wisps) emitAt(5 + eve * 6, dt, () => { const a = Math.random() * 6.28, d = Math.random() * w.rad; fx.glow.emit({ x: w.x + Math.cos(a) * d, y: height(w.x, w.z) + rr(0.2, 1.6), z: w.z + Math.sin(a) * d, vx: Math.cos(a + 1.6) * 0.3, vy: rr(0.05, 0.3), vz: Math.sin(a + 1.6) * 0.3, life: rr(2.5, 5), s0: 0.16, s1: 0.03, a: 0.8, r: w.c[0], g: w.c[1], b: w.c[2], drag: 0.15, fadeIn: 0.25, wob: 0.5 }); });
    if (live.petals) emitAt(5, dt, () => { const r = live.petals, a = Math.random() * 6.28, d = Math.random() * 2.1; fx.glow.emit({ x: r.x + Math.cos(a) * d, y: height(r.x, r.z) + rr(2.2, 4.2), z: r.z + Math.sin(a) * d, vx: rr(-0.15, 0.25), vy: rr(-0.5, -0.2), vz: rr(-0.15, 0.15), life: rr(4, 7), s0: 0.07, s1: 0.05, a: 0.55 + eve * 0.4, r: 3.0, g: 1.3, b: 2.4, drag: 0.1, fadeIn: 0.2, wob: 0.8 }); });
    if (eve > 0.3) emitAt(30 * eve, dt, () => { const x = rr(-14, 13), z = rr(-12, 11), h = height(x, z); if (h > 0.4) fx.glow.emit({ x, y: h + rr(0.15, 0.9), z, vx: rr(-0.2, 0.2), vy: rr(-0.05, 0.12), vz: rr(-0.2, 0.2), life: rr(1.6, 3.4), s0: 0.075, s1: 0.06, a: 0.9, r: 2.4, g: 2.8, b: 0.7, fadeIn: 0.3, wob: 1.2 }); });
    // днём: бабочки над лугом и листья в лесу
    if (eve < 0.6) { emitAt((ctx.LITE ? 3 : 9) * (1 - eve), dt, butterfly); emitAt(2.4, dt, () => { const p = FOREST_PTS[(Math.random() * FOREST_PTS.length) | 0]; leaf(p[0] + rr(-3, 3), p[1] + rr(-2.6, 2.6)); }); }
    // места силы в море зовут: со дна идут светящиеся пузыри
    ST.spots.length = 0;
    for (const r of ctx.regions.regs) {
      ST.ready[r.i] = r.state >= 3;
      if (r.state === 0 && ctx.regions.available(r)) { ST.spots.push(r); emitAt(9, dt, () => { const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * 1.7; fx.spray(r.x + Math.cos(a) * d, 0.02, r.z + Math.sin(a) * d, 0.22 + Math.random() * 0.25); }); emitAt(3, dt, () => { const a = Math.random() * 6.28, d = Math.random() * 1.5, c = r.i === 2 ? [2.6, 0.9, 2.0] : [0.5, 2.2, 2.8]; fx.glow.emit({ x: r.x + Math.cos(a) * d, y: 0.02, z: r.z + Math.sin(a) * d, vx: 0, vy: rr(0.25, 0.7), vz: 0, life: rr(1.2, 2.4), s0: 0.09, s1: 0.02, a: 0.8, r: c[0], g: c[1], b: c[2], drag: 0.4, fadeIn: 0.2, wob: 0.6 }); }); }
      // вещи на новой земле появляются по одной: каждая со своим звуком
      if (r.state === 2 && r.items) { const n = clamp(Math.floor((r.t - 0.5) / 0.07), 0, r.items.length); if (n > (r.popN || 0)) { const o = r.items[Math.min(n, r.items.length) - 1]; if (((r.popN || 0) % 2) === 0) audio.at('pop', o.position.x || r.x, o.position.z || r.z); r.popN = n; } }
    }
    fx.update(dt, eve);
    // чайки
    for (const b of gulls) { const a = b.ph + time * b.sp; b.root.position.set(Math.cos(a) * b.r, b.y + Math.sin(time * 0.7 + b.ph) * 0.3, Math.sin(a) * b.r * 0.82 - 0.5); b.root.rotation.y = Math.atan2(-Math.sin(a) * b.sp, Math.cos(a) * 0.82 * b.sp);   /* клюв (+z) по скорости на эллипсе - раньше летали задом (26.11 22:18) */ b.root.rotation.z = (b.sp > 0 ? 1 : -1) * 0.25; const gl = Math.sin(time * 0.6 + b.ph * 3) > 0.55 ? 0.12 : 1, fl = Math.sin(time * 9 + b.ph) * 0.55 * gl - (1 - gl) * 0.15; b.wl.rotation.z = -fl; b.wr.rotation.z = fl; }
    gullT -= dt; if (gullT <= 0) { gullT = rr(2.5, 7) * (1 + eve * 2); const b = gulls[(Math.random() * gulls.length) | 0]; audio.at('gull', b.root.position.x, b.root.position.z); }
    // рыба выпрыгивает из воды
    fishT -= dt; if (fishT <= 0) { fishT = rr(2.5, 6); jumpFish(); }
    for (const f of fishes) { if (f.t >= 1) continue; const u0 = f.t; f.t = Math.min(1, f.t + dt / 0.85); const u = f.t, y = 4 * f.h * u * (1 - u) - 0.03; f.m.position.set(f.x + f.dx * u, y, f.z + f.dz * u); f.m.rotation.set(-Math.atan2(4 * f.h * (1 - 2 * u), 0.9), Math.atan2(f.dx, f.dz), 0, 'YXZ'); if (u0 < 1 && u >= 1) { audio.at('plop', f.x + f.dx, f.z + f.dz, 0.8); for (let i = 0; i < 4; i++) fx.spray(f.x + f.dx, 0.03, f.z + f.dz, 0.3); f.m.position.y = -3; } }
    // морской змей: плывёт по кругу, раз в четверть минуты перекатывается над водой
    SER.a += dt * 0.028; SER.x = Math.cos(SER.a) * 29; SER.z = Math.sin(SER.a) * 25 - 0.5;
    serp.root.position.set(SER.x, 0, SER.z); serp.root.rotation.y = -SER.a + Math.PI;
    if (!SER.rolling) { SER.wait -= dt; if (SER.wait <= 0) { SER.rolling = true; SER.roll = Math.PI; audio.at('serpent', SER.x * 0.7, SER.z * 0.7); } }
    else { const r0 = SER.roll; SER.roll += dt * 0.85; if (r0 < Math.PI * 1.5 && SER.roll >= Math.PI * 1.5) audio.at('splash', SER.x * 0.7, SER.z * 0.7, 1.6); if (SER.roll > Math.PI * 3) { SER.rolling = false; SER.wait = R(12, 20); SER.roll = Math.PI; } if (Math.random() < dt * 30) { const o = serp.root.rotation.y, d = (Math.random() < 0.5 ? 1 : -1) * 1.55; fx.spray(SER.x + Math.sin(o) * d, 0.05, SER.z + Math.cos(o) * d, 0.5); } }
    serp.spin.rotation.x = SER.roll;
    if (STAG.on) { STAG.grow = clamp(STAG.grow + dt * (STAG.leave ? -0.45 : 0.8), 0, 1); stag.root.scale.setScalar(Math.max(0.0001, 1.25 * STAG.grow)); stag.light.intensity = (0.8 + eve * 3.5) * STAG.grow; }
    ST.eve = eve; ST.cult = ctx.cult || null; ST.fire = fireOn; ST.forestE = up('forestE'); ST.forestW = up('forestW'); ST.pond = pondK >= 1; ST.village = up('village'); if (ctx.listener) audio.frame(dt, ctx.listener, ST);
  }
  // начальные позы, чтобы первый кадр не был пустым
  folk.forEach((v) => { v.root.rotation.y = v.ry; pose(v, 'idle', v.k, false); }); pose(fisher, 'sit', 0, false);
  hunters.forEach((h) => { pose(h, 'walk', h.k, false); h.root.scale.setScalar(0.0001); }); stepMammoth(0.0001, true); mam.root.scale.setScalar(0.0001); baby.root.scale.setScalar(0.0001);
  // в начале игры у пещеры четверо: они молятся у первого тотема
  // (этап "люди и груз": стартовых жителей - двоих у палатки - ставит econ.js по правилам)
  if (OLD_VILLAGE) pool().slice(0, 4).forEach((v, i) => { const a = 0.6 + i * 1.5; spawn(v, totem0At.x + Math.cos(a) * 0.8, totem0At.z + Math.sin(a) * 0.8, true); v.timer = 0.2 + i * 0.4; });
  for (let i = 0; i < levels.length; i++) levels[i] = savedLv[i];
  return Object.assign(api, { update });
}
