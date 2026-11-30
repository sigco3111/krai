// Движения кодом поверх клипов Mixamo (тест руками 2): клипов с копьём двумя руками, греблей и острогой нет.
// Здесь - решатель двух звеньев руки (плечо и предплечье тянут кисть в точку) и позы, которые им строятся:
//   копьё двумя руками со стойкой и уколом (пункт 5), гребля и удар острогой из лодки (пункт 25).
// Кости только поворачиваются; что повернули - запоминается в v.saved, и перед следующим mixer.update всё возвращается
// (villager-rig.js undoAdd): микшер пишет в кость только при смене значения дорожки, иначе поворот копился бы.
import * as THREE from 'three';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _t = new THREE.Vector3(), _n = new THREE.Vector3();
const _d1 = new THREE.Vector3(), _d2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _wq = new THREE.Quaternion();
const _e = new THREE.Euler();
const keep = (v, bone) => { (v.saved || (v.saved = [])).push(bone, bone.quaternion.clone()); };
// повернуть кость так, чтобы направление from (мир) стало to (мир)
function aim(bone, from, to) {
  if (from.lengthSq() < 1e-12 || to.lengthSq() < 1e-12) return;
  _q.setFromUnitVectors(from.normalize(), to.normalize());
  bone.getWorldQuaternion(_wq); _wq.premultiply(_q);
  bone.parent.getWorldQuaternion(_pq); bone.quaternion.copy(_pq.invert().multiply(_wq));
  bone.updateMatrixWorld(true);
}
// рука: upper (Arm) - lower (ForeArm) - end (Hand) тянется в точку t (мир), локоть - в сторону pole (мир, направление)
export function ik2(v, upper, lower, end, t, pole) {
  keep(v, upper); keep(v, lower);
  upper.getWorldPosition(_a); lower.getWorldPosition(_b); end.getWorldPosition(_c);
  const la = _a.distanceTo(_b), lb = _b.distanceTo(_c);
  _t.copy(t).sub(_a); const d = Math.min(Math.max(_t.length(), Math.abs(la - lb) + 1e-4), (la + lb) * 0.999); _t.normalize();
  const cosA = (la * la + d * d - lb * lb) / (2 * la * d), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  _n.copy(pole).addScaledVector(_t, -pole.dot(_t)); if (_n.lengthSq() < 1e-8) _n.set(0, -1, 0); _n.normalize();
  const elbow = _d2.copy(_a).addScaledVector(_t, la * cosA).addScaledVector(_n, la * sinA);
  aim(upper, _d1.copy(_b).sub(_a), _c.copy(elbow).sub(_a));
  lower.getWorldPosition(_b); end.getWorldPosition(_c);
  _t.copy(t).sub(_a).normalize().multiplyScalar(d).add(_a);
  aim(lower, _d1.copy(_c).sub(_b), _d2.copy(_t).sub(_b));
}
// добавочный поворот кости (рад, оси кости), как в villager-rig.js applyAdd
export function twist(v, bone, x, y = 0, z = 0) { if (!bone) return; keep(v, bone); bone.quaternion.multiply(_q.setFromEuler(_e.set(x, y, z))); bone.updateMatrixWorld(true); }

const sm = (x) => x * x * (3 - 2 * x);
// укол: быстрый выпад 0.14 с, задержка, возврат; период повторов - пока играет spear_stab (сторож бьёт раз в ~1 с)
export function stabCurve(t, period = 0.95) {
  const u = t % period;
  if (u < 0.14) return sm(u / 0.14);
  if (u < 0.24) return 1;
  if (u < 0.55) return 1 - sm((u - 0.24) / 0.31);
  return 0;
}

// ---------- копьё двумя руками (пункт 5) ----------
// Копьё - не в кисти, а у тела жителя (группа в корне модели): правая рука сзади у бедра, левая впереди, остриё вперёд и
// чуть вверх. Руки решателем тянутся к двум точкам на древке. Укол - всё копьё уходит вперёд по своей оси, корпус подаётся.
// Точки - в координатах корня модели (смотрит на +Z, левая рука на +X), от бёдер.
const REAR = new THREE.Vector3(-0.05, 0.005, 0.012), FRONT = new THREE.Vector3(0.006, 0.045, 0.105);
const _h = new THREE.Vector3(), _r = new THREE.Vector3(), _f = new THREE.Vector3(), _dir = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const _pL = new THREE.Vector3(), _pR = new THREE.Vector3(), _m = new THREE.Matrix4();
export function spearPose(v, dt) {
  const B = v.bones, root = v.root, sp = v.spearMesh; if (!sp) return;
  const stab = v.name === 'spear_stab';
  v.stabT = stab ? (v.stabT || 0) + dt * (v.tempo || 1) : 0;
  const k = stab ? stabCurve(v.stabT) : 0;
  // корпус: в стойке чуть вперёд, на уколе - подача плечом
  twist(v, B.Spine1, 0.06 + k * 0.16, -0.25 + k * 0.12, 0);
  twist(v, B.Spine2, 0.04 + k * 0.1, -0.1, 0);
  root.updateMatrixWorld(true);
  B.Hips.getWorldPosition(_h); root.worldToLocal(_h);
  _r.copy(REAR).add(_h); _f.copy(FRONT).add(_h);
  _dir.copy(_f).sub(_r).normalize();
  const push = k * 0.055; _r.addScaledVector(_dir, push); _f.addScaledVector(_dir, push);
  // в мир и руками к древку; локти - наружу и вниз
  _pR.copy(_r).applyMatrix4(root.matrixWorld); _pL.copy(_f).applyMatrix4(root.matrixWorld);
  _m.extractRotation(root.matrixWorld);
  const poleR = _d1.set(-0.6, -1, -0.3).applyMatrix4(_m).normalize(), poleL = _n.set(0.7, -1, 0).applyMatrix4(_m).normalize();
  ik2(v, B.RightArm, B.RightForeArm, B.RightHand, _pR, poleR.clone());
  ik2(v, B.LeftArm, B.LeftForeArm, B.LeftHand, _pL, (SPEAR_GRIP.on ? _n.copy(SPEAR_GRIP.poleL) : _n.set(0.7, -1, 0)).applyMatrix4(_m).normalize().clone());
  // В2 (тест руками 7): кисти держат древко - запястье прямое (кисть продолжает предплечье, а не остаётся под углом клипа),
  // пальцы сжаты в кулак вокруг древка. Было: раскрытая ладонь под углом, левая рука выглядела кривой
  if (SPEAR_GRIP.on) { grip(v, B.LeftForeArm, B.LeftHand, B.LeftHandIndex1, 1); grip(v, B.RightForeArm, B.RightHand, B.RightHandIndex1, -1); }
  // копьё - через оба кулака (кость кисти - запястье, кулак на FIST дальше по оси Y кисти): начало заготовки - в задней руке
  // (комель на 0.2 позади, остриё на 0.37 впереди)
  fist(B.RightHand, _r); fist(B.LeftHand, _f); root.worldToLocal(_r); root.worldToLocal(_f);
  _dir.copy(_f).sub(_r).normalize();
  sp.position.copy(_r); sp.quaternion.setFromUnitVectors(_up, _dir); sp.updateMatrixWorld(true);
}
// В2 (7): хват копья. poleL - куда смотрит левый локоть (корень модели: +X влево, +Z вперёд): вниз и чуть назад, а не вбок.
// curl - сгиб пальцев на каждом суставе (рад) вокруг оси cAxis кости пальца. on = false - как было
export const SPEAR_GRIP = { on: true, poleL: new THREE.Vector3(0.3, -1, -0.35), curl: 1.15, cAxis: 'x', roll: 0 };
if (typeof window !== 'undefined') window.__spearGrip = SPEAR_GRIP;   // для подбора в lab-rig.html (tools/v-pt7-spear.mjs)
const _g1 = new THREE.Vector3(), _g2 = new THREE.Vector3(), _g3 = new THREE.Vector3();
function grip(v, fore, hand, finger, side) {
  if (!fore || !hand) return;
  // запястье прямо: ось Y кисти - вдоль предплечья
  fore.getWorldPosition(_g1); hand.getWorldPosition(_g2); _g3.setFromMatrixColumn(hand.matrixWorld, 1);
  keep(v, hand); aim(hand, _g3, _g1.subVectors(_g2, _g1));
  if (SPEAR_GRIP.roll) twist(v, hand, 0, SPEAR_GRIP.roll * side, 0);
  const c = SPEAR_GRIP.curl, ax = SPEAR_GRIP.cAxis;
  for (let f = finger, k = 0; f && k < 3; f = f.children.find((q) => q.isBone), k++) twist(v, f, ax === 'x' ? c : 0, 0, ax === 'z' ? c * side : 0);
}
const FIST = 0.03, _fy = new THREE.Vector3();
function fist(hand, out) { hand.getWorldPosition(out); _fy.setFromMatrixColumn(hand.matrixWorld, 1).normalize(); return out.addScaledVector(_fy, FIST * hand.matrixWorld.getMaxScaleOnAxis()); }

// ---------- бросок бумеранга (28.11, дух-вождь) ----------
// Клипа броска в файле нет: правая рука решателем идёт из-за плеча (замах) вперёд (бросок), корпус доворачивается следом.
// a - вес позы 0..1 (0 - чистый клип: шаг, бег), u - 0 замах .. 1 рука выброшена вперёд.
// Точки кисти - в координатах корня модели от бёдер (смотрит на +Z, правая рука на -X), как у копья
export const THROW = { back: new THREE.Vector3(-0.085, 0.21, -0.045), fwd: new THREE.Vector3(-0.01, 0.15, 0.17), pole: new THREE.Vector3(-0.8, -0.5, -0.2), turn: 0.45 };
if (typeof window !== 'undefined') window.__throwPose = THROW;   // для подбора по снимкам
const _tq1 = new THREE.Quaternion(), _tq2 = new THREE.Quaternion();
export function throwPose(v, a, u) {
  if (!(a > 0.001)) return;
  const B = v.bones, root = v.root;
  twist(v, B.Spine1, 0.1 * u * a, (-THROW.turn + u * THROW.turn * 1.7) * a, 0);
  root.updateMatrixWorld(true);
  B.Hips.getWorldPosition(_h); root.worldToLocal(_h);
  _r.copy(THROW.back).lerp(THROW.fwd, u).add(_h); _pR.copy(_r).applyMatrix4(root.matrixWorld);
  _m.extractRotation(root.matrixWorld);
  _tq1.copy(B.RightArm.quaternion); _tq2.copy(B.RightForeArm.quaternion);
  ik2(v, B.RightArm, B.RightForeArm, B.RightHand, _pR, _d1.copy(THROW.pole).applyMatrix4(_m).normalize().clone());
  if (a < 0.999) {   // неполный вес: между позой клипа и позой броска
    const qa = B.RightArm.quaternion.clone(), qf = B.RightForeArm.quaternion.clone();
    B.RightArm.quaternion.copy(_tq1).slerp(qa, a); B.RightForeArm.quaternion.copy(_tq2).slerp(qf, a); B.RightArm.updateMatrixWorld(true);
  }
}

// ---------- поза из клипа поверх другого клипа (28.11 бумеранг) ----------
// Бросок - клип "Frisbee Throw" (Mixamo, прислал Лёша 28.11 10:16), в файле жителя он лежит как throw: только верх тела
// (спина, шея, голова, руки, пальцы), только повороты. Микшер два клипа на одной кости смешал бы пополам, поэтому клип
// не играется микшером: его повороты в момент t ставятся на кости поверх шага или бега с весом a (ноги остаются за бегом).
// clip - THREE.AnimationClip, t - время клипа, a - вес 0..1. Возвращает false, если клипа нет (тогда - throwPose кодом)
// Бёдра клипа на кости не ставятся (ноги - за бегом), но бросок идёт всем корпусом: в клипе бёдра разворачивают тело боком
// к цели. Поэтому поворот бёдер клипа переносится на первую кость спины: спина встаёт так, как стояла бы при бёдрах клипа,
// какими бы ни были бёдра сейчас (q спины = обратный(бёдра сейчас) * бёдра клипа * спина клипа)
const _cq = [0, 0, 0, 1], _hq = new THREE.Quaternion(), _sq = new THREE.Quaternion();
function trackAt(tr, t, out) {
  const T = tr.times, V = tr.values, n = T.length; if (n < 2) return out.fromArray(V, 0);
  let i = Math.max(0, Math.min(n - 2, Math.floor((t - T[0]) / (T[n - 1] - T[0]) * (n - 1))));
  while (i > 0 && T[i] > t) i--; while (i < n - 2 && T[i + 1] < t) i++;
  const f = Math.max(0, Math.min(1, (t - T[i]) / (T[i + 1] - T[i])));
  THREE.Quaternion.slerpFlat(_cq, 0, V, i * 4, V, i * 4 + 4, f); return out.fromArray(_cq);
}
const boneOf = (tr) => { const dot = tr.name.lastIndexOf('.'); return tr.name.slice(dot + 1) === 'quaternion' ? tr.name.slice(0, dot).replace('mixamorig', '') : ''; };
// lw - вес ног и бёдер 0..1 (28.11: бросок - стойка всем телом, как в видео Лёши; на бегу lw = 0 - ноги за бегом). Клип с ногами
// (extras.legs) несёт extras.hipsY - высоту бёдер долей роста: на ней таз опускается (позиция бёдер возвращается в undoAdd)
export function clipPose(v, clip, t, a, lw = 0) {
  if (!clip) return false;
  if (!(a > 0.001)) return true;
  const hips = clip.tracks.find((tr) => boneOf(tr) === 'Hips'), wl = a * lw, LEG = /^(Left|Right)(UpLeg|Leg|Foot|ToeBase)$/;
  if (hips && wl > 0.001 && v.bones.Hips) { keep(v, v.bones.Hips); v.bones.Hips.quaternion.slerp(trackAt(hips, t, _hq), wl); }   // бёдра клипа: корпус боком, ноги идут от них
  for (const tr of clip.tracks) {
    const name = boneOf(tr); if (!name || name === 'Hips') continue;
    const isLeg = LEG.test(name); if (isLeg && !(wl > 0.001)) continue;
    const bone = v.bones[name]; if (!bone) continue;
    trackAt(tr, t, _sq);
    if (name === 'Spine' && hips && v.bones.Hips) _sq.premultiply(trackAt(hips, t, _hq)).premultiply(_hq.copy(v.bones.Hips.quaternion).invert());
    keep(v, bone); bone.quaternion.slerp(_sq, isLeg ? wl : a);
  }
  const hy = clip.userData && clip.userData.hipsY;
  if (hy && wl > 0.001 && v.bones.Hips && !v.savedHips) {   // таз вниз: высота клипа доля стоячего роста (в клипе 1 - стоя)
    const f = Math.max(0, Math.min(hy.length - 1.001, t * 30)), i = Math.floor(f), k = hy[i] + (hy[i + 1] - hy[i]) * (f - i), H = v.bones.Hips;
    v.savedHips = [H, H.position.y]; H.position.y *= 1 - (1 - Math.min(1, k)) * wl;
  }
  return true;
}

// ---------- лодка: гребля и острога (пункт 25) ----------
// Рыбак сидит в лодке (клип sit без стула - бёдра опускаем на банку). Гребля: весло двумя руками, лопасть с одного борта
// по кругу (вперёд над водой - назад в воде). Острога: замах над головой и удар вниз за борт.
const _o1 = new THREE.Vector3(), _o2 = new THREE.Vector3();
export function boatPose(v, mode, t) {
  const B = v.bones, root = v.root, oar = v.oarMesh; if (!oar) return;
  root.updateMatrixWorld(true);
  B.Hips.getWorldPosition(_h); root.worldToLocal(_h);
  let top, low;
  if (mode === 'row') {
    const a = t * Math.PI * 2 / 1.6, s = Math.sin(a), c = Math.cos(a);
    // гребок: верхняя рука у плеча ходит вперёд-назад, нижняя ниже и сбоку
    top = _o1.set(-0.01 + c * 0.01, 0.135 + s * 0.02, 0.07 + c * 0.05).add(_h);
    low = _o2.set(0.075, 0.06 + s * 0.035, 0.06 + c * 0.065).add(_h);
    twist(v, B.Spine1, 0.12 + c * 0.14, 0, 0);
  } else {
    // острога: 0..0.45 замах вверх, 0.45..0.6 удар вниз за борт, дальше держит
    const u = t % 3.2, up = u < 0.6 ? sm(Math.min(1, u / 0.45)) : 1, hit = u < 0.45 ? 0 : u < 0.62 ? sm((u - 0.45) / 0.17) : u < 2.2 ? 1 : 1 - sm(Math.min(1, (u - 2.2) / 0.6));
    const raise = up * (1 - hit);
    top = _o1.set(0.0, 0.16 + raise * 0.1 - hit * 0.03, 0.06 + hit * 0.06).add(_h);
    low = _o2.set(0.05, 0.12 + raise * 0.06 - hit * 0.07, 0.12 + hit * 0.06).add(_h);
    twist(v, B.Spine1, 0.05 + hit * 0.35 - raise * 0.12, 0, 0);
  }
  _dir.copy(low).sub(top).normalize();
  oar.position.copy(top).addScaledVector(_dir, -0.07); oar.quaternion.setFromUnitVectors(_up, _dir); oar.updateMatrixWorld(true);
  _pR.copy(top).applyMatrix4(root.matrixWorld); _pL.copy(low).applyMatrix4(root.matrixWorld);
  _m.extractRotation(root.matrixWorld);
  ik2(v, B.RightArm, B.RightForeArm, B.RightHand, _pR, _d1.set(-0.7, -1, -0.2).applyMatrix4(_m).normalize().clone());
  ik2(v, B.LeftArm, B.LeftForeArm, B.LeftHand, _pL, _n.set(0.7, -1, -0.2).applyMatrix4(_m).normalize().clone());
}
