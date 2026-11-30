// Жители: каждое тело вылеплено одним гладким куском и натянуто на скелет (бёдра, колени, плечи, локти).
// Позы считаются каждый кадр и сглаживаются, поэтому смена дела не даёт рывка.
import { coarse } from './quality.js';
import * as THREE from 'three';
import { paint, xf, merge, sph, cyl, mulberry32, noise3, tube, V } from './util.js';
import { matGlowCyan } from './regions.js';
import { sculpt, assemble, rig, skinned } from './sculpt.js';
import { loadRig, rigLib, makeVillager, rigView, COLORS } from './villager-rig.js';

// Жители деревни носят модель на скелете Mixamo (villager-rig.js, assets/anim/villager.glb) и играют её клипы:
// идут, бегут, строят, молятся, греются у костра. Какой клип играть, решает life.js (clipFor) по делу жителя.
// Наша вылепленная фигурка остаётся невидимым каркасом: life.js двигает её корень как раньше, позы ей больше не считаются.
// Шаман, охотники, рыбак в лодке и мальчик с удочкой - прежние, вылепленные: у них свои позы.
// До 2026-11-25 здесь был крестьянин Nolant (assets/peasant/peasant.glb, только клипы стоять и идти).
const waiting = [];
loadRig().then((lib) => { if (lib) waiting.splice(0).forEach(dress); });
function dress(p) {
  // look - вид по роли (villager-rig.js setLook): у жителей экономики цвет одежды задаёт роль, у прочих - случайный
  const kind = p.kid ? 'kid' : p.woman ? 'woman' : p.look === 'tramp' ? 'tramp' : 'peasant';
  const color = p.look ? (p.look === 'worker' ? 'blue' : p.look === 'idle' || p.look === 'tramp' ? 'brown' : 'green') : COLORS[(rnd() * COLORS.length) | 0];
  const r = makeVillager(kind, { color, scale: 1, hat: !p.kid && !p.chief && !p.woman && p.look !== 'tramp', tools: true });
  p.root.add(r.root); p.skin.visible = false; p.rig = r;
  if (p.look && kind === 'peasant' || kind === 'tramp') r.setLook(p.look || 'tramp');
  r.v = 0; r.play('idle', 0); r.action.time = rnd() * r.clipLength();
  // то, что несут: из-над головы нашей фигурки - в руки новой модели (место ставит carryAt каждый кадр)
  for (const k in p.carry) { const m = p.carry[k]; m.parent.remove(m); m.position.set(0, 0.2, 0.08); r.root.add(m); }
  for (const [mesh, bone, pos] of p.gear || []) wear(p, mesh, bone, pos);
}
// сменить вид жителя (роль): если модель ещё не пришла, вид наденется вместе с ней
export function setLook(p, look) { p.look = look; if (p.rig) p.rig.setLook(look); }
// надеть вещь на кость новой модели (Head, Spine2...); pos - сдвиг в координатах кости. Пока модель не пришла - на наш каркас
export function wear(p, mesh, bone, pos = [0, 0, 0]) {
  if (p.rig) { const b = p.rig.bones[bone]; if (b) { b.add(mesh); mesh.position.set(...pos); return; } }
  (p.gear || (p.gear = [])).push([mesh, bone, pos]);
  (bone === 'Head' ? p.head : p.torso).add(mesh);
}
// груз в руках: между кистями, чуть выше и впереди
const _h1 = new THREE.Vector3(), _h2 = new THREE.Vector3();
function carryAt(p) {
  const r = p.rig, o = r.root; o.updateMatrixWorld(true);
  _h1.setFromMatrixPosition(r.bones.LeftHand.matrixWorld); _h2.setFromMatrixPosition(r.bones.RightHand.matrixWorld);
  _h1.add(_h2).multiplyScalar(0.5); o.worldToLocal(_h1);
  for (const k in p.carry) { const m = p.carry[k]; if (m.visible) m.position.set(0, _h1.y + 0.03, _h1.z + 0.05); }
}

const rnd = mulberry32(555);
const RR = (a, b) => a + (b - a) * rnd();
const pk = (a) => a[(rnd() * a.length) | 0];
export const matBody = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, envMapIntensity: 0.4 });
const SKIN = [0xc98d62, 0xb97a50, 0xdca679, 0x9c6541, 0xd09a70];
const FUR = [0x6b4426, 0x8a5a32, 0x4a3220, 0xa3703f, 0x7a7468, 0x5a3a24];
const HAIR = [0x2a1c12, 0x3b2616, 0x191310, 0x6a4424, 0x8a8478];
const lin = (hex) => new THREE.Color(hex).toArray();
const mesh = (geo, mat = matBody) => { const m = new THREE.Mesh(geo, mat); m.castShadow = false; m.receiveShadow = true; return m; };

// скелет в покое: руки вдоль тела, ноги прямо. Номера костей нужны лепке
const DEFS = [
  { name: 'hips', pos: [0, 0.215, 0] }, { name: 'torso', parent: 'hips', pos: [0, 0.215, 0] }, { name: 'head', parent: 'torso', pos: [0, 0.46, 0] },
  { name: 'armLa', parent: 'torso', pos: [-0.078, 0.37, 0] }, { name: 'armLb', parent: 'armLa', pos: [-0.078, 0.278, 0] },
  { name: 'armRa', parent: 'torso', pos: [0.078, 0.37, 0] }, { name: 'armRb', parent: 'armRa', pos: [0.078, 0.278, 0] },
  { name: 'legLa', parent: 'hips', pos: [-0.034, 0.215, 0] }, { name: 'legLb', parent: 'legLa', pos: [-0.034, 0.105, 0] },
  { name: 'legRa', parent: 'hips', pos: [0.034, 0.215, 0] }, { name: 'legRb', parent: 'legRa', pos: [0.034, 0.105, 0] },
];
const B = { hips: 0, torso: 1, head: 2, armLa: 3, armLb: 4, armRa: 5, armRb: 6, legLa: 7, legLb: 8, legRa: 9, legRb: 10 };

// тело из мягких объёмов: туника из шкуры, шея, голова с волосами, руки и ноги
function bodyPrims(o) {
  const { skin, fur, hair } = o, P = [];
  P.push({ a: [0, 0.385, 0], b: [0, 0.29, 0], ra: 0.05, rb: 0.064 + o.belly * 0.5, bone: B.torso, col: fur });
  P.push({ a: [0, 0.29, 0], b: [0, 0.168, 0], ra: 0.064 + o.belly, rb: o.shaman ? 0.076 : 0.084, bone: B.hips, col: fur });
  if (o.shaman) P.push({ a: [0, 0.168, 0], b: [0, 0.075, 0], ra: 0.076, rb: 0.102, bone: B.hips, col: fur });
  P.push({ c: [0, 0.376, 0], r: [0.086, 0.03, 0.046], bone: B.torso, col: o.cape || fur });
  P.push({ a: [0, 0.4, 0], b: [0, 0.432, 0], ra: 0.024, bone: B.torso, col: skin, k: 0.012 });
  P.push({ c: [0, 0.47, 0.002], r: [0.054, 0.06, 0.057], bone: B.head, col: skin, k: 0.01 });
  P.push({ c: [0, 0.457, 0.052], r: [0.012, 0.013, 0.014], bone: B.head, col: skin, k: 0.012 });
  for (const s of [-1, 1]) P.push({ c: [s * 0.054, 0.468, -0.002], r: [0.008, 0.016, 0.012], bone: B.head, col: skin, k: 0.006 }); // уши
  P.push({ c: [0, 0.49, -0.018], r: [0.058, 0.05, 0.055], bone: B.head, col: hair, k: 0.006 });
  if (o.bun) P.push({ c: [0, 0.54, -0.03], r: [0.027, 0.027, 0.027], bone: B.head, col: hair, k: 0.014 });
  if (o.long) P.push({ a: [0, 0.47, -0.05], b: [0, 0.39, -0.062], ra: 0.036, rb: 0.022, bone: B.head, col: hair, k: 0.014 });
  if (o.beard) P.push({ c: [0, 0.428, 0.034], r: [0.034, 0.034, 0.027], bone: B.head, col: hair, k: 0.012 });
  for (const [s, a, b] of [[-1, B.armLa, B.armLb], [1, B.armRa, B.armRb]]) {
    const part = s < 0 ? 1 : 2; // рука - отдельный кусок: иначе она срастается с одеждой, и при подъёме тянется перепонка
    P.push({ a: [s * 0.078, 0.37, 0], b: [s * 0.078, 0.28, 0], ra: 0.022, rb: 0.019, bone: a, col: skin, k: 0.016, part });
    P.push({ a: [s * 0.078, 0.28, 0], b: [s * 0.078, 0.2, 0], ra: 0.019, rb: 0.016, bone: b, col: skin, k: 0.01, part });
    P.push({ c: [s * 0.078, 0.186, 0.003], r: [0.018, 0.022, 0.021], bone: b, col: skin, k: 0.008, part });
  }
  for (const [s, a, b] of [[-1, B.legLa, B.legLb], [1, B.legRa, B.legRb]]) {
    P.push({ a: [s * 0.034, 0.2, 0], b: [s * 0.034, 0.105, 0], ra: 0.03, rb: 0.024, bone: a, col: skin, k: 0.014 });
    P.push({ a: [s * 0.034, 0.105, 0], b: [s * 0.034, 0.032, 0], ra: 0.024, rb: 0.02, bone: b, col: skin, k: 0.01 });
    P.push({ a: [s * 0.034, 0.017, 0], b: [s * 0.034, 0.014, 0.044], ra: 0.021, rb: 0.018, bone: b, col: o.boots || skin, k: 0.01 });
  }
  return P;
}
const mottle = (c, x, y, z, n) => { const k = (0.9 + noise3(x * 70, y * 70, z * 70) * 0.2) * (0.86 + 0.14 * Math.min(1, n[1] + 1)); c[0] *= k; c[1] *= k; c[2] *= k; };
// несколько заготовок тел: взрослые разного сложения и цвета, дети, шаман. Лепятся один раз при загрузке
const bodies = { adult: [], kid: [], shaman: null };
// Туловище и каждая рука лепятся по отдельности и потом складываются в одну сетку.
// Слепленные вместе, рука и туника становятся одним куском, и поднятая рука тянет за собой одежду.
const joinParts = (parts) => { const out = { pos: [], nrm: [], col: [], si: [], sw: [], idx: [] }; for (const g of parts) { const o = out.pos.length / 3; for (const k of ['pos', 'nrm', 'col', 'si', 'sw']) for (let i = 0; i < g[k].length; i++) out[k].push(g[k][i]); for (let i = 0; i < g.idx.length; i++) out.idx.push(g.idx[i] + o); } return out; };
const sculptBody = (o) => { const P = bodyPrims(o), opt = { cell: coarse(0.0105), shade: mottle }; return joinParts([0, 1, 2].map((part) => sculpt(P.filter((p) => (p.part || 0) === part), opt))); };
function ready() {
  if (bodies.shaman) return;
  for (let i = 0; i < 6; i++) { const fur = lin(pk(FUR)); bodies.adult.push(sculptBody({ skin: lin(pk(SKIN)), fur, hair: lin(pk(HAIR)), belly: RR(0, 0.012), bun: i % 3 === 0, long: i % 3 === 1, beard: i % 2 === 1, cape: rnd() < 0.5 ? lin(pk(FUR)) : null, boots: rnd() < 0.5 ? fur : null })); }
  for (let i = 0; i < 2; i++) bodies.kid.push(sculptBody({ skin: lin(pk(SKIN)), fur: lin(pk(FUR)), hair: lin(pk(HAIR)), belly: 0.006, bun: i === 0, long: i === 1 }));
  bodies.shaman = sculptBody({ skin: lin(0xb97a50), fur: lin(0x24484a), hair: lin(0x191310), belly: 0.004, long: true, shaman: true, cape: lin(0xd9d2c2) });
}
const at = (g, x, y, z) => g.translate(x, y, z);
const geoCache = new Map();

// Тест руками 5, В2: посох шамана был жёсткой деталью предплечья и шёл вдоль него от локтя - при ходьбе и поднятых руках
// проходил сквозь руку. Теперь посох - отдельная вещь в левой кисти: точка хвата - кисть (кость предплечья, STAFF_GRIP),
// под каждую позу шамана своя поза левой руки (staffArm: предплечье вперёд, в ритуале рука поднята вперёд-вверх),
// а поворот посоха каждый кадр считается так, чтобы он стоял почти отвесно (свой наклон под позу) и поперёк предплечья,
// как в сжатом кулаке. STAFF_HAND = false - как было
export const STAFF_HAND = true;
const STAFF_GRIP = [0, -0.095, 0.006];   // середина кисти в осях кости предплечья (кисть - шар на 0.186 при локте на 0.278)
const STAFF_DOWN = 0.27, STAFF_UP = 0.35; // посох ниже и выше хвата: внизу почти до земли, навершие над рогами маски
function makeStaff() {
  const g = new THREE.Group();
  g.add(mesh(merge([paint(xf(cyl(0.009, 0.012, STAFF_DOWN + STAFF_UP, 5), { p: [0, (STAFF_UP - STAFF_DOWN) / 2, 0] }), 0x4f3520), paint(xf(sph(0.024, 6, 5), { p: [0, STAFF_UP, 0] }), 0x4f3520),
    paint(xf(cyl(0.014, 0.014, 0.05, 6), { p: [0, 0, 0] }), 0x8a3a24)])));   // обмотка в месте хвата
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.032, 0), matGlowCyan); gem.position.y = STAFF_UP - 0.04; gem.scale.y = 1.6; g.add(gem);
  return g;
}
// левая рука шамана держит посох: поза руки под позу тела; возвращает наклон посоха вперёд (рад)
function staffArm(p, name, k) {
  const { armL } = p, s = Math.sin(k / 8 * Math.PI * 2);
  if (name === 'walk' || name === 'run') { armL.a.rotation.set(-0.38 + s * 0.14, 0, -0.16); armL.b.rotation.x = -1.12 - s * 0.06; return 0.04 + s * 0.1; }   // посох шагает с рукой
  if (name === 'ritual' || name === 'dance' || name === 'cheer') { const d = Math.sin(k * 0.3); armL.a.rotation.set(-1.95 + d * 0.15, 0, -0.55); armL.b.rotation.x = -0.5; return 0.12 + d * 0.05; }   // посох поднят вперёд-вверх
  armL.a.rotation.set(-0.32 + Math.sin(k * 0.15) * 0.03, 0, -0.16); armL.b.rotation.x = -1.18; return 0.03;   // стоит, предплечье вперёд, посох у ноги
}
// поворот посоха в кисти: отвесно в осях тела с наклоном tilt (без поворота корня - сам корень его не меняет)
const _sq = new THREE.Quaternion(), _sq2 = new THREE.Quaternion(), _se = new THREE.Euler();
function staffFit(p) {
  _sq.copy(p.hips.quaternion).multiply(p.torso.quaternion).multiply(p.armL.a.quaternion).multiply(p.armL.b.quaternion).invert();
  p.staff.quaternion.copy(_sq).multiply(_sq2.setFromEuler(_se.set(p.tiltS, 0, 0)));
}

export function makePerson({ kid = false, shaman = false, spear = false, villager = false, chief = false, woman = false, look = null } = {}) {
  ready();
  const vi = shaman ? 0 : (rnd() * (kid ? 2 : 6)) | 0, key = (shaman ? 's' : kid ? 'k' : 'a') + vi + (spear ? 'p' : '') + (shaman ? '' : rnd() < 0.5 ? 'n' : '');
  let geo = geoCache.get(key);
  if (!geo) {
    const body = shaman ? bodies.shaman : (kid ? bodies.kid : bodies.adult)[vi], rigid = [];
    // глаза, ожерелье из клыков, копьё, посох и маска - жёсткие детали на своих костях
    rigid.push({ bone: B.head, geo: merge([paint(at(sph(0.0085, 6, 5), -0.021, 0.478, 0.054), 0x15100c), paint(at(sph(0.0085, 6, 5), 0.021, 0.478, 0.054), 0x15100c)]) });
    if (key.endsWith('n')) rigid.push({ bone: B.torso, geo: paint(xf(new THREE.TorusGeometry(0.043, 0.0065, 5, 14), { p: [0, 0.385, 0.012], r: [1.9, 0, 0] }), 0xeee6d2) });
    if (spear) rigid.push({ bone: B.armRb, geo: merge([paint(xf(cyl(0.008, 0.009, 0.66, 5), { r: [Math.PI / 2, 0, 0], p: [0.078, 0.19, 0.12] }), 0x6a4a2e), paint(xf(new THREE.ConeGeometry(0.02, 0.07, 5), { r: [Math.PI / 2, 0, 0], p: [0.078, 0.19, 0.48] }), 0x4a4a4c)]) });
    if (shaman) {
      if (!STAFF_HAND) rigid.push({ bone: B.armLb, geo: merge([paint(xf(cyl(0.009, 0.012, 0.62, 5), { p: [-0.078, 0.29, 0.012] }), 0x4f3520), paint(xf(sph(0.024, 6, 5), { p: [-0.078, 0.59, 0.012] }), 0x4f3520)]) });
      const horns = []; for (const s of [-1, 1]) horns.push(paint(tube([V(s * 0.03, 0.51, 0), V(s * 0.075, 0.57, -0.01), V(s * 0.085, 0.65, 0.01)], (t) => 0.011 * (1 - t * 0.6), 5, 5), 0xe6ddc8), paint(tube([V(s * 0.07, 0.56, -0.01), V(s * 0.12, 0.59, 0), V(s * 0.14, 0.63, 0.01)], 0.006, 4, 4), 0xe6ddc8));
      rigid.push({ bone: B.head, geo: merge([paint(xf(sph(0.066, 12, 8), { p: [0, 0.462, 0.052], s: [0.95, 1.25, 0.22] }), 0xe9e2cf, (c, x, y) => { if (Math.abs(x) < 0.012 || (y < 0.432 && Math.sin(x * 260) > 0)) c.set(0x9a2a1c); }), ...horns]) });
    }
    geo = assemble(body, rigid); geoCache.set(key, geo);
  }
  const root = new THREE.Group(), r = rig(DEFS.map((d) => ({ ...d }))), skin = skinned(geo, matBody, r, root), by = r.by;
  const hips = by.hips, torso = by.torso, head = by.head; if (kid) head.scale.setScalar(1.2);
  const armL = { a: by.armLa, b: by.armLb }, armR = { a: by.armRa, b: by.armRb }, legL = { a: by.legLa, b: by.legLb }, legR = { a: by.legRa, b: by.legRb };
  if (shaman) {
    const eyes = new THREE.Group(); for (const s of [-1, 1]) { const e = new THREE.Mesh(sph(0.011, 6, 5), matGlowCyan); e.position.set(s * 0.022, 0.014, 0.068); eyes.add(e); } head.add(eyes);
    if (!STAFF_HAND) { const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.032, 0), matGlowCyan); gem.position.set(0, 0.36 - 0.088, 0.012); gem.scale.y = 1.6; armL.b.add(gem); }
  }
  // то, что несут над головой
  const mot = (amt) => (c, x, y, z) => { c.multiplyScalar(1 - amt + noise3(x * 60, y * 60, z * 60) * amt * 2); };
  const carry = {
    log: mesh(paint(xf(cyl(0.035, 0.04, 0.36, 8), { r: [0, 0, Math.PI / 2] }), 0x6a4a2e, mot(0.2))),
    berry: mesh(merge([paint(xf(cyl(0.07, 0.05, 0.07, 10), {}), 0xb89a5e), ...[0, 1, 2, 3, 4].map((i) => paint(xf(sph(0.022, 6, 5), { p: [Math.cos(i * 1.3) * 0.035, 0.045, Math.sin(i * 1.3) * 0.035] }), 0xb3262b))])),
    fish: mesh(merge([paint(xf(sph(0.05, 10, 6), { s: [0.5, 0.75, 2.2] }), 0xb9c4c9), paint(xf(new THREE.ConeGeometry(0.035, 0.06, 4), { p: [0, 0, -0.13], r: [-Math.PI / 2, 0, 0], s: [0.3, 1, 1] }), 0x8fa0a8)])),
  };
  for (const k in carry) { carry[k].position.set(0, 0.35, 0.01); carry[k].visible = false; hips.add(carry[k]); }
  const s = kid ? RR(0.56, 0.68) : RR(0.94, 1.12); root.scale.setScalar(s);
  const p = { root, hips, torso, head, armL, armR, legL, legR, carry, kid, shaman, chief, woman, look, hipY: 0.215, skin };
  if (shaman && STAFF_HAND) { p.staff = makeStaff(); p.staff.position.set(...STAFF_GRIP); armL.b.add(p.staff); p.tiltS = 0; }
  if (villager && !shaman) { if (rigLib()) dress(p); else waiting.push(p); }   // жители деревни - на новой модели (одеваются, когда придёт villager.glb)
  return p;
}

// позы. k - непрерывная фаза анимации (растёт на 12 в секунду). Вращение вокруг X: минус - вперёд, плюс - назад.
const sm = (x) => x * x * (3 - 2 * x);
export function pose(p, name, k, carrying, beat = 0) {
  const { hips, torso, head, armL, armR, legL, legR } = p;
  hips.position.y = p.hipY; hips.rotation.set(0, 0, 0); torso.rotation.set(0, 0, 0); head.rotation.set(0, 0, 0);
  for (const l of [armL, armR, legL, legR]) { l.a.rotation.set(0, 0, 0); l.b.rotation.set(0, 0, 0); }
  armL.a.rotation.z = -0.12; armR.a.rotation.z = 0.12; armL.b.rotation.x = armR.b.rotation.x = -0.25;
  const ph = k / 8 * Math.PI * 2, s = Math.sin(ph), c = Math.cos(ph);
  if (name === 'walk' || name === 'run') {
    const amp = name === 'run' ? 1.05 : 0.72;
    legL.a.rotation.x = -s * amp; legR.a.rotation.x = s * amp;
    legL.b.rotation.x = Math.max(0, c) * amp * 1.3; legR.b.rotation.x = Math.max(0, -c) * amp * 1.3;
    armL.a.rotation.x = s * amp * 0.8; armR.a.rotation.x = -s * amp * 0.8; armL.b.rotation.x = armR.b.rotation.x = -0.5 - Math.abs(s) * 0.2;
    hips.position.y = p.hipY + Math.abs(c) * 0.018 - 0.008; torso.rotation.x = name === 'run' ? 0.3 : 0.12; torso.rotation.y = s * 0.12; head.rotation.y = -s * 0.08;
  } else if (name === 'work') { // замах и удар: рубит, собирает, удит
    const u = (k / 9) % 1, d = u < 0.6 ? sm(u / 0.6) : 1 - sm((u - 0.6) / 0.4);
    torso.rotation.x = 0.25 + (1 - d) * 0.45; armL.a.rotation.x = armR.a.rotation.x = -0.5 - d * 1.9; armL.b.rotation.x = armR.b.rotation.x = -0.4 - (1 - d) * 0.5;
    legL.a.rotation.x = -0.28; legR.a.rotation.x = 0.22; legL.b.rotation.x = 0.3; head.rotation.x = -0.2 + (1 - d) * 0.3;
  } else if (name === 'sit' || name === 'drum') {
    hips.position.y = p.hipY - 0.115; legL.a.rotation.x = legR.a.rotation.x = -1.45; legL.b.rotation.x = legR.b.rotation.x = 1.35; legL.a.rotation.z = -0.25; legR.a.rotation.z = 0.25;
    if (name === 'drum') { // руки бьют по очереди в такт
      const hitL = Math.pow(Math.max(0, Math.cos(beat * Math.PI * 2)), 6), hitR = Math.pow(Math.max(0, Math.cos(beat * Math.PI * 2 + Math.PI)), 6);
      armL.a.rotation.x = -1.25 + hitL * 0.5; armR.a.rotation.x = -1.25 + hitR * 0.5; armL.b.rotation.x = -0.9 + hitL * 0.6; armR.b.rotation.x = -0.9 + hitR * 0.6;
      torso.rotation.x = 0.25; head.rotation.x = Math.sin(beat * Math.PI * 2) * 0.12; torso.rotation.y = Math.sin(beat * Math.PI) * 0.1;
    } else { armL.a.rotation.x = armR.a.rotation.x = -0.95 + Math.sin(k * 0.2) * 0.1; armL.b.rotation.x = armR.b.rotation.x = -0.7; torso.rotation.x = 0.15 + Math.sin(k * 0.13) * 0.04; head.rotation.y = Math.sin(k * 0.11) * 0.45; }
  } else if (name === 'cheer') {
    const j = Math.max(0, Math.sin(k * 0.8)); hips.position.y = p.hipY + j * 0.06; armL.a.rotation.set(-2.9, 0, -0.35 - j * 0.2); armR.a.rotation.set(-2.9, 0, 0.35 + j * 0.2);
    armL.b.rotation.x = armR.b.rotation.x = -0.2 - (1 - j) * 0.4; legL.b.rotation.x = legR.b.rotation.x = (1 - j) * 0.5; legL.a.rotation.x = legR.a.rotation.x = -(1 - j) * 0.25;
  } else if (name === 'dance') { // четыре фигуры: p.fig задаёт, какая сейчас
    const fig = p.fig | 0, j = Math.pow(Math.abs(Math.sin(beat * Math.PI)), 0.7), sw = Math.sin(beat * Math.PI);
    if (fig === 0) { // шаг с подскоком, руки качаются над головой
      hips.position.y = p.hipY + j * 0.055; torso.rotation.z = sw * 0.22; torso.rotation.y = sw * 0.25; head.rotation.z = -sw * 0.15;
      armL.a.rotation.set(-2.4 - sw * 0.5, 0, -0.5); armR.a.rotation.set(-2.4 + sw * 0.5, 0, 0.5); armL.b.rotation.x = armR.b.rotation.x = -0.5;
      legL.a.rotation.x = -Math.max(0, sw) * 0.9; legL.b.rotation.x = Math.max(0, sw) * 1.2; legR.a.rotation.x = -Math.max(0, -sw) * 0.9; legR.b.rotation.x = Math.max(0, -sw) * 1.2;
    } else if (fig === 1) { // лицом к огню: поклон вперёд и руки вверх на каждую долю
      const up = Math.pow(Math.max(0, Math.cos(beat * Math.PI * 2)), 2); hips.position.y = p.hipY + up * 0.03 - (1 - up) * 0.02;
      torso.rotation.x = 0.55 * (1 - up) - 0.15 * up; head.rotation.x = -0.3 * up + 0.2 * (1 - up);
      armL.a.rotation.set(-0.5 - up * 2.5, 0, -0.25 - up * 0.3); armR.a.rotation.set(-0.5 - up * 2.5, 0, 0.25 + up * 0.3); armL.b.rotation.x = armR.b.rotation.x = -0.9 * (1 - up) - 0.15;
      legL.a.rotation.x = legR.a.rotation.x = -(1 - up) * 0.35; legL.b.rotation.x = legR.b.rotation.x = (1 - up) * 0.7;
    } else if (fig === 2) { // руки в стороны, высокий шаг
      hips.position.y = p.hipY + j * 0.045; torso.rotation.z = sw * 0.12; head.rotation.y = sw * 0.3;
      armL.a.rotation.set(0, 0, -1.45 - j * 0.25); armR.a.rotation.set(0, 0, 1.45 + j * 0.25); armL.b.rotation.x = armR.b.rotation.x = -0.35 - j * 0.5;
      legL.a.rotation.x = -Math.max(0, sw) * 1.25; legL.b.rotation.x = Math.max(0, sw) * 1.5; legR.a.rotation.x = -Math.max(0, -sw) * 1.25; legR.b.rotation.x = Math.max(0, -sw) * 1.5;
    } else { // присел и прыгнул, руки выбрасываются вверх
      const hop = Math.abs(sw), cr = 1 - hop; hips.position.y = p.hipY + hop * hop * 0.11 - cr * 0.05;
      torso.rotation.x = cr * 0.4; armL.a.rotation.set(-0.6 - hop * 2.4, 0, -0.3 - hop * 0.35); armR.a.rotation.set(-0.6 - hop * 2.4, 0, 0.3 + hop * 0.35); armL.b.rotation.x = armR.b.rotation.x = -1.1 * cr - 0.1;
      legL.a.rotation.x = legR.a.rotation.x = -cr * 0.85; legL.b.rotation.x = legR.b.rotation.x = cr * 1.5; legL.a.rotation.z = -hop * 0.25; legR.a.rotation.z = hop * 0.25;
    }
  } else if (name === 'talk') { // разговор: кивает и показывает рукой
    const g = Math.max(0, Math.sin(k * 0.33)), g2 = Math.max(0, Math.sin(k * 0.21 + 2)); torso.rotation.x = 0.06 + Math.sin(k * 0.19) * 0.04; torso.rotation.y = Math.sin(k * 0.11) * 0.18;
    head.rotation.x = Math.sin(k * 0.5) * 0.14; head.rotation.y = Math.sin(k * 0.13) * 0.2;
    armR.a.rotation.set(-0.35 - g * 1.1, 0, 0.2 + g * 0.3); armR.b.rotation.x = -0.6 - g * 0.8; armL.a.rotation.set(-0.15 - g2 * 0.7, 0, -0.18); armL.b.rotation.x = -0.4 - g2 * 0.7;
  } else if (name === 'gaze') { // смотрит вдаль, ладонь козырьком
    torso.rotation.x = -0.05 + Math.sin(k * 0.1) * 0.02; head.rotation.x = -0.12; head.rotation.y = Math.sin(k * 0.06) * 0.35;
    armR.a.rotation.set(-2.2, 0, 0.75); armR.b.rotation.x = -1.75; armL.a.rotation.x = Math.sin(k * 0.12) * 0.06; hips.position.y = p.hipY + Math.sin(k * 0.1) * 0.004;
  } else if (name === 'stalk') { // крадётся: присел, подался вперёд, озирается
    const sh = Math.sin(k * 0.16) * 0.03; hips.position.y = p.hipY - 0.05 + sh * 0.2; torso.rotation.x = 0.62 + sh; head.rotation.x = -0.5; head.rotation.y = Math.sin(k * 0.09) * 0.5;
    legL.a.rotation.x = -1.0; legL.b.rotation.x = 1.25; legR.a.rotation.x = -0.55; legR.b.rotation.x = 1.1; armL.a.rotation.set(-0.9, 0, -0.2); armR.a.rotation.set(-1.25, 0, 0.3); armL.b.rotation.x = -0.8; armR.b.rotation.x = -0.5;
  } else if (name === 'bow') {
    const d = sm(Math.max(0, Math.min(1, Math.sin(k * 0.35) * 0.9 + 0.5))); torso.rotation.x = d * 1.05; armL.a.rotation.x = armR.a.rotation.x = -1.2 - d * 0.6; head.rotation.x = d * 0.3; legL.b.rotation.x = legR.b.rotation.x = d * 0.25; legL.a.rotation.x = legR.a.rotation.x = -d * 0.12;
  } else if (name === 'bathe') {
    hips.position.y = p.hipY - 0.115; legL.a.rotation.x = legR.a.rotation.x = -1.5; legL.b.rotation.x = legR.b.rotation.x = 0.3; torso.rotation.x = -0.2 + Math.sin(k * 0.12) * 0.05;
    const up = sm(Math.max(0, Math.min(1, Math.sin(k * 0.22) * 2 - 1))); armL.a.rotation.set(-0.4 - up * 2.4, 0, -0.9); armR.a.rotation.set(-0.4 - up * 2.4, 0, 0.9); head.rotation.x = -0.2; head.rotation.y = Math.sin(k * 0.1) * 0.3;
  } else if (name === 'ritual') {
    const d = Math.sin(k * 0.3); armL.a.rotation.set(-2.6 + d * 0.3, 0, -0.5); armR.a.rotation.set(-2.6 - d * 0.3, 0, 0.5); torso.rotation.y = d * 0.3; hips.position.y = p.hipY + Math.abs(d) * 0.02; head.rotation.x = -0.25;
  } else { // стоит, дышит, озирается
    torso.rotation.x = 0.04 + Math.sin(k * 0.17) * 0.02; head.rotation.y = Math.sin(k * 0.09) * 0.55; armL.a.rotation.x = Math.sin(k * 0.15) * 0.08; armR.a.rotation.x = -Math.sin(k * 0.15) * 0.08; torso.rotation.y = Math.sin(k * 0.05) * 0.15;
  }
  if (carrying) { armL.a.rotation.set(-2.95, 0, -0.28); armR.a.rotation.set(-2.95, 0, 0.28); armL.b.rotation.x = armR.b.rotation.x = -0.25; }
  if (p.staff) p.tilt = staffArm(p, name, k);
}

// плавный переход между позами: суставы догоняют целевые углы, а не прыгают в них
// clip - клип новой модели (life.js clipFor), lapse - во сколько раз время жителя идёт быстрее экранного (LAPSE в life.js)
export function poseTo(p, name, k, carrying, beat, dt, clip, lapse = 1) {
  if (p.rig) { driveRig(p, clip || CLIP_OF[name] || 'idle', carrying, dt, lapse); return; }
  pose(p, name, k, carrying, beat);
  let J = p._j; const a = J ? 1 - Math.exp(-dt * 16) : 1; if (!J) J = p._j = new Float32Array(26);
  let i = 0; const y = p.hips.position.y; J[i] += (y - J[i]) * a; p.hips.position.y = J[i++];
  const A = [p.hips, p.torso, p.head, p.armL.a, p.armR.a, p.legL.a, p.legR.a];
  for (let n = 0; n < 7; n++) { const r = A[n].rotation, x = J[i] + (r.x - J[i]) * a, yy = J[i + 1] + (r.y - J[i + 1]) * a, z = J[i + 2] + (r.z - J[i + 2]) * a; J[i] = x; J[i + 1] = yy; J[i + 2] = z; r.set(x, yy, z); i += 3; }
  const B = [p.armL.b, p.armR.b, p.legL.b, p.legR.b];
  for (let n = 0; n < 4; n++) { const r = B[n].rotation; J[i] += (r.x - J[i]) * a; r.x = J[i++]; }
  if (p.staff) { p.tiltS += ((p.tilt || 0) - p.tiltS) * a; staffFit(p); }   // посох - после сглаживания суставов, по итоговой позе руки
}

// ---------- новая модель: клип, скорость клипа, редкое обновление ----------
// роль жителя экономики -> профессия villager-rig.js PROFS. Сторож с луком - лучник (он же охотник на зайцев днём)
const ROLE_PROF = { carpenter: 'carpenter', sawyer: 'sawyer', fisher: 'fisher', reaper: 'reaper' };
function profOf(v) {
  if (v.prof) return v.prof;   // своя профессия без экономики (рыбак в лодке, life.js)
  const e = v.econ && v.econ.p; if (!e) return '';
  if (e.decor === 'smith') return 'smith';
  if (e.kind !== 'peasant') return '';
  if (e.role === 'guard') return e.tool === 'spear' ? 'spear' : e.tool === 'bow' ? 'archer' : '';
  return (e.tool && ROLE_PROF[e.role]) || '';
}
// поза старой фигурки -> клип, если life.js не сказал точнее
const CLIP_OF = { walk: 'walk', run: 'run', idle: 'idle', work: 'hammer', sit: 'kneel', drum: 'milk', cheer: 'cheer', dance: 'cheer', talk: 'talk', gaze: 'look', stalk: 'crouch', bow: 'pray', bathe: 'kneel', ritual: 'pray' };
const CLIP_TS = { cast: 2.5 };   // заброс удочки в файле 8.8 с, рыбак у воды стоит 3-4 с: играем быстрее
const TEMPO = 1.15;              // темп рабочих и стоячих клипов: чуть быстрее жизни, как вся ускоренная съёмка деревни
// Скорость клипа ходьбы считается из того, сколько житель на самом деле прошёл: шаг клипа (stride) за его длительность
// должен совпасть с путём по земле, тогда ноги не скользят. Шаг или бег выбирается по скорости: быстрее 1.9 естественной
// скорости шага - бег (назад к шагу - ниже 1.7, чтобы не мигало на границе). Порог высокий: бег медленнее 0.75 своего темпа
// выглядит как замедленная съёмка, а быстрый шаг - естественно.
function driveRig(p, clip, carrying, dt, lapse) {
  const r = p.rig, pos = p.root.position, rdt = dt / lapse, s = p.root.scale.x;
  if (rdt > 0) {
    if (r.lx !== undefined) { const v = Math.hypot(pos.x - r.lx, pos.z - r.lz) / rdt; r.v += (Math.min(v, 6) - r.v) * Math.min(1, rdt * 10); }
    r.lx = pos.x; r.lz = pos.z;
  }
  // 'run!' - бег, что бы ни показала скорость (econ.js: жители с ролью днём, все по колоколу). Скорость клипа - по шагу (setPace)
  if (clip === 'run!') clip = carrying ? 'carry_walk' : p.kid ? 'kid_run' : 'run';
  else if (clip === 'walk' || clip === 'run') {
    const w = r.v / (rigLib().meta.walk.speed * s); r.runs = r.runs ? w > 1.7 : w > 1.9;
    clip = carrying ? 'carry_walk' : !r.runs ? 'walk' : p.kid ? 'kid_run' : 'run';
  } else if (carrying && clip === 'idle') clip = 'carry_idle';
  if (r.keep !== (p.keepTool || '')) r.setKeep(p.keepTool || '');
  // профессия (пункт 17 теста руками 2): одежда и головной убор по роли жителя экономики (econ.js кладёт v.econ = { p })
  const prof = profOf(p); if (r.prof !== prof) r.setProf(prof);
  if (clip !== r.name) r.play(clip, 0.3, null, CLIP_TS[clip] || 1);
  r.setTempo(TEMPO); r.setPace(r.v);
  if (r.tick(rdt, rigView.every(pos, s)) && carrying) carryAt(p);
}
