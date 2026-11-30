// Дух (направление "Дух", решения Лёши 26.11 04:41 и 04:45): картинка, ввод, камера и склейка с игрой.
// Правила и числа - spirit-rules.js (проверки - tests/spirit.test.mjs). Включается флагом SPIRIT_ON там же.
// - ход: WASD / стрелки (по месту клавиши - и в русской раскладке), направления - по экрану; Shift - бег с выносливостью;
// - пробел: короткое нажатие - бросить очко на землю (бродяга рядом подберёт - нанят); удержание у места - очки по одному
//   в кружки над местом, полны - покупка теми же функциями, что меню (econ.js, siege.js, defense.js). Меню нет: у каждого
//   места одно назначение (спецификация 4.0, Д18) - плотницкая, кузня, 4 дома в деревне, у кузни две стойки (лук, копьё);
// - колесо мыши и +/- - зум, камера идёт за духом; клик мышью по месту ничего не покупает (main.js);
// - дань: постройки добычи копят груз у себя (до предела, в очках), лишнее падает на землю очками; куча у костра - что
//   принесли дети и сторож (28.11 охота-истукан, HUNT_TOTEM: стопка над истуканом - и охотники с дичью); сумка охотника;
//   тотем - шары веры. Дух рядом забирает, пока есть место в кошельке;
// - ночь: чудики гонятся за духом (siege-rules.js), удар выбивает очки на землю, удар при пустом кошельке - "Дух уничтожен"
//   (в первую ночь - гаснет до рассвета, Д28).
import * as THREE from 'three';
import * as P from './spirit-rules.js';
import * as E from './econ-rules.js';
import * as SR from './siege-rules.js';
import * as DR from './defense-rules.js';
import { LAY } from './layout.js';
import { height } from './terrain.js';
import { landCost } from './locs-rules.js';
import { createSacred } from './sacred.js';
import { TOTEM_FAITH, ALTAR_FAITH, chiefGear, CHIEF_WEAR } from './life.js';   // Ж8: шары веры у тотема выключены; 27.11 вождь: убор и накидка вождя
import { loadRig, makeVillager, rigLib } from './villager-rig.js';   // 27.11 вождь: модель жителя и её клипы (idle, walk, run)
import { throwPose, clipPose } from './rig-poses.js';   // 28.11 бумеранг: бросок - клип throw поверх шага и бега; нет клипа в файле - рукой кодом
import { pad, touchDevice } from './mobile-input.js';   // джойстик телефона: направление и бег (на компьютере всегда нули)
import { RING_FOCUS } from './plot-rings.js';   // яркость кружков мест ведёт дух (бриф 26.11 08:14)   // Магическое древо с оленем (sacred.js): хуки помечены "олень Древа"

const { SPIRIT } = P;
const NAMES = { house: '집', carpentry: '목공소', smithy: '대장간', sawmill: '제재소', fishery: '어부 차양', field: '풍차 밭', upgrade: '천막 - 집으로', fieldup: '풍차와 둘째 밭',
  mill: '풍차', oakmill: '참나무 제재소', stand: '매복처', clear: '바위 치우기', wreck: '배 해체',
  hammer: '망치 (목수)', saw: '톱 (톱꾼)', net: '그물 (어부)', scythe: '낫 (농부)', bow: '활 (궁수)', spear: '창 (어부 창병)', sling: '새총',
  hire: '떠돌이 고용', possess: '사슴에 빙의', gate: '울타리와 문', repair: '문 다시 짓기', tower: '궁수 탑', raid: '소굴 원정', land: '땅 올리기' };
const WHY = { max: '이미 있음', closed: '자리가 막혔어요', no: '불가', stones: '먼저 바위 치우기', full: '선반 가득', taken: '일꾼 있음', nobed: '집에 자리 없음',
  nogate: '먼저 문', busy: '부대 원정 중', few: '경비 부족', late: '너무 늦음', night: '밤에는 불가',
  bows2: '먼저 활 2개', bows3: '세 번째 활은 나중에' };   // тест руками 7, П1: второй молот в онбординге - после двух луков (onboard.js rackLock)
const LOCK_TEXT = {};   // 28.11 Лёша: надписи над запертой стойкой нет (раньше bows2: 'Сначала 2 лука'); сам замок остаётся (onboard.js rackLock), кружков оплаты нет   // П1 (7): эти причины видны игроку надписью над местом (остальные - как было, ничего)
const PROD = { sawmill: 1, fishery: 1, field: 1, mill: 1, oakmill: 1 };
// П1 (тест руками 6): онбординг - 3 бродяги, 3 жильца до первого дома (плотник и 2 лучника), стартовая вера на всю цепочку.
// Цепочка: найм 3x1 + долина 1 + плотницкая 1 + молот 2 + кузня 2 + 2 лука по 2 + дом 2 = 15; взял пока: запас 3 -> 18.
// ONB_START = false - как было: палатка на 2, вера econ-rules.js startFaith (16)
const ONB_START = true, ONB_FAITH = 18, ONB_TENT = 3;
const ALTAR_ON = ALTAR_FAITH && !TOTEM_FAITH;   // П8 (тест руками 6): вера от охотников и рыбаков - на алтарь (life.js ALTAR_FAITH)
const TENT_UP = false;   // палатку - в дом (Д18); выключено решением Лёши 12:45 (стартовая палатка не улучшается). true - как было
const TAU = Math.PI * 2;
const hyp = Math.hypot;

export function createSpiritView(ctx, { camera, controls, siege }) {
  const { world, life, regions, econ } = ctx, fx = life.fx, audio = life.audio, F = ctx.faith;
  const ES = econ.state; ES.spirit = true;   // econ-rules.js: тачка без веры, приход - дань у костра, костёр не тушат
  if (ONB_START && E.RULES.cap) E.RULES.cap.tent = Math.max(E.RULES.cap.tent, ONB_TENT);   // П1 (6): палатка у духа на 3 жильца (взял пока)
  const SG = siege.state, DEF = siege.dbg.defense, D = DEF.D;
  const land = (x, z) => height(x, z) >= SPIRIT.landY;
  const can = (x, z, x0, z0) => land(x, z) && !P.wallBlocks(x0, z0, x, z, SG.plots, SR.RULES.ringR);   // вода и частокол (Д10)
  let time = 0;

  // ---------------------------------------------------------------- рождение (решение 05:04): духа на старте нет. Двое жителей
  // молятся у истукана; после первой молитвы (BIRTH.prayS) материя вытекает из истукана и собирается в сгусток
  // (BIRTH.formS), с этого момента дух слушается. Вера первой молитвы - стартовые очки в кошельке (до рождения кошелёк 0).
  // Загрузка с поднятой землёй (сохранение) - дух уже есть, без появления
  // Сроки появления - здесь, а не в таблице SPIRIT (бриф 26.11 08:14: "примерно 4 с и 1.8 с"; firstPrayerS 8 и birthS 2.5 в
  // spirit-rules.js больше не читаются): 4 с молитвы - дольше игрок без управления не ждёт, 1.8 с сборки - материя успевает
  // долететь от истукана (огоньки летят 0.5-0.9 с) и сгусток вырасти; под сборку звучит музыка рождения (audio.js birth)
  const BIRTH = { prayS: 4, formS: 1.8 };
  if (audio && audio.setAmbFloor) audio.setAmbFloor(0.37);   // музыка слышна и на ступенях 12 и 15 - как прежде на средней высоте (12:11)
  if (audio && audio.setAmbNear) audio.setAmbNear(0.65, 12.3, 14.6);   // тест руками 3, п. 25: при полном приближении (12) музыка на 35% тише, к ступени игры (15) - полная
  const T0 = LAY.totem0;
  const birthAt = (() => { for (let r = 0.9; r < 4; r += 0.2) for (let a = 0; a < TAU; a += 0.5) { const x = T0.x + Math.cos(a + 1.2) * r, z = T0.z + Math.sin(a + 1.2) * r; if (height(x, z) > 0.3) return { x, z }; } return { x: T0.x, z: T0.z + 1 }; })();
  const sp = P.createSpirit({ x: birthAt.x, z: birthAt.z, wallet: F });
  let born = false, birthT = -1, startN = 0, firstUpdate = true;
  let sacred = null; const RS = () => (sacred ? sacred.rules(SPIRIT) : SPIRIT);   // олень Древа: таблица хода тела

  // ---------------------------------------------------------------- модель: бесформенная перетекающая материя (решение 05:02)
  // Сгусток света и дыма без лица и фигуры: оболочка из икосаэдра, вершины всё время гуляют по шуму (переливается и
  // пульсирует), внутри яркое ядро, вокруг - клочья, которые отрываются, отлетают и втягиваются обратно. Около 750 треуг.
  // вместе с огоньками кошелька и меткой на карте (dbg.tris)
  // Кольцо огоньков вокруг - кошелёк (Д12): огонёк на 4 очка, до 10; последние 3 очка - красным
  const hdr = (r, g, b) => new THREE.Color().setRGB(r, g, b);
  const g = new THREE.Group(); world.add(g);
  const body = new THREE.Group(); g.add(body);
  const matShell = new THREE.MeshBasicMaterial({ color: hdr(0.55, 0.95, 1.35), transparent: true, opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true });
  const matSmoke = new THREE.MeshBasicMaterial({ color: hdr(0.25, 0.35, 0.55), transparent: true, opacity: 0.35, depthWrite: false });
  const matCore = new THREE.MeshBasicMaterial({ color: hdr(2.2, 2.0, 1.6) });
  const matWisp = new THREE.MeshBasicMaterial({ color: hdr(1.2, 1.7, 2.2), transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending });
  const shellGeo = new THREE.IcosahedronGeometry(0.21, 2);   // 320 треуг.
  const base = shellGeo.attributes.position.array.slice(), nV = base.length / 3;
  shellGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(nV * 3).fill(1), 3));
  const shell = new THREE.Mesh(shellGeo, matShell); shell.position.y = 0.3; shell.frustumCulled = false; body.add(shell);
  const smoke = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 1), matSmoke); smoke.position.y = 0.3; body.add(smoke);   // тёмная дымка внутри: объём
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.07, 1), matCore); core.position.y = 0.3; body.add(core);
  const wispGeo = new THREE.IcosahedronGeometry(0.045, 0);
  const wisps = Array.from({ length: 6 }, (_, i) => { const m = new THREE.Mesh(wispGeo, matWisp); g.add(m);   /* 27.11: в группе духа, не в теле - видны и вокруг оленя, когда тело спрятано */ return { m, ph: i * 1.7, sp: 0.6 + i * 0.13, a: i * 1.047 }; });
  const purseMat = new THREE.MeshBasicMaterial({ color: hdr(2.3, 1.7, 0.5) }), purseRed = new THREE.MeshBasicMaterial({ color: hdr(2.6, 0.45, 0.25) });
  const purseGeo = new THREE.OctahedronGeometry(0.032, 0);
  const lights = Array.from({ length: 10 }, () => { const m = new THREE.Mesh(purseGeo, purseMat); g.add(m); return m; });
  // свет на земле под духом: читается сверху и ночью
  const glowMat = new THREE.MeshBasicMaterial({ map: ctx.texDot, color: hdr(0.55, 0.75, 1.0), transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3).rotateX(-Math.PI / 2), glowMat); glow.renderOrder = 6; world.add(glow);
  // метка на карте (Д4): светлое кольцо вокруг духа, видно только издалека
  const markMat = new THREE.MeshBasicMaterial({ color: hdr(1.6, 1.9, 2.2), transparent: true, opacity: 0, depthWrite: false, fog: false });
  const mark = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.0, 32).rotateX(-Math.PI / 2), markMat); mark.renderOrder = 7; world.add(mark);
  g.scale.setScalar(1.2);
  let tris = 0; g.traverse((o) => { if (o.isMesh) { const gg = o.geometry; tris += (gg.index ? gg.index.count : gg.attributes.position.count) / 3; } });

  // ---------------------------------------------------------------- 27.11 вождь: облик духа - полупрозрачный вождь племени
  // Просьба Лёши: "моделька жителя, переделанная в вождя племени - сделаем полупрозрачным как Дух и будем управлять им, а не
  // непонятной массой". Флаг SPIRIT_CHIEF (spirit-rules.js; ?chief=0 - сгусток, как было). Только картинка: ход, радиусы,
  // оплата, кошелёк, рождение, олень, удар, камера - те же, что у сгустка (позиция, поворот и масштаб группы g).
  // - модель: житель villager-rig.js без шляпы, убор из перьев на голове и накидка на плечах - те же, что у вождя-жителя
  //   (life.js chiefGear, CHIEF_WEAR); рост как у него (масштаб 1.2 - масштаб группы g);
  // - материал: свет духа - цвет оболочки сгустка (matShell), складывается со светом, края светятся сильнее середины
  //   (френель): читается как стекло из света. Тени не отбрасывает. Внутри - ядро сгустка (core) - "сердце" на груди,
  //   вокруг - те же клочья (wisps) и огоньки кошелька;
  // - клипы: стоит - idle, идёт - walk, бежит - run; скорость клипа - по скорости духа (villager-rig.js setPace: ноги не
  //   скользят), смена клипа - плавно (0.25 с); поворот - прежний доворот группы g по ходу;
  // - пока модель жителя грузится - виден сгусток (как было)
  const CHIEF_ON = P.SPIRIT_CHIEF;
  // 28.11 Лёша: "убрать свечение под ногами с разноцветными точками, самого гг сделать более отчётливо видным".
  // GROUND_GLOW = false - нет пятна света под духом и искр-частиц вокруг (fx.glow); true - как было
  const GROUND_GLOW = false;
  const CH = { base: 0.5, rim: 1.7, alpha: 0.9,   /* 28.11: плотнее и ярче в середине (было base 0.3, rim 2.1, alpha 0.62) */ crownK: 1.25, heart: 0.33, heartS: 0.55, wispS: 0.5, fadeS: 0.8, idleV: 0.05 };   // взял пока на свой вкус
  const ghostU = [];
  function ghostMat(color, k = 1) {
    const U = { gFade: { value: 1 }, gRim: { value: CH.rim * k }, gBase: { value: CH.base * k } }; ghostU.push(U);
    const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: CH.alpha, depthWrite: false, blending: THREE.AdditiveBlending });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = 'varying vec3 vGN;\nvarying vec3 vGV;\n' + sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\n#if defined ( USE_ENVMAP ) || defined ( USE_SKINNING )\nvGN = normalize( transformedNormal );\n#else\nvGN = normalize( normalMatrix * normal );\n#endif\nvGV = - mvPosition.xyz;');
      sh.fragmentShader = 'uniform float gFade;\nuniform float gRim;\nuniform float gBase;\nvarying vec3 vGN;\nvarying vec3 vGV;\n' + sh.fragmentShader.replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'float gF = 1.0 - abs( dot( normalize( vGN ), normalize( vGV ) ) );\ngF = gF * gF;\nvec4 diffuseColor = vec4( diffuse * ( gBase + gRim * gF ), opacity * gFade );');
    };
    m.customProgramCacheKey = () => 'ghost-chief';
    return m;
  }
  const chief = { v: null, appear: 1, wasIn: false, clip: '' };
  const ghostBody = CHIEF_ON ? ghostMat(hdr(0.55, 0.95, 1.35)) : null, ghostGear = CHIEF_ON ? ghostMat(hdr(1.25, 1.1, 0.95), CH.crownK) : null;
  const ghostBoom = CHIEF_ON ? ghostMat(hdr(0.75, 1.2, 1.6), 2.4) : null;   // 28.11 бумеранг на спине и в руке: свет духа, середина плотнее (плоская деталь почти не даёт свечения краёв)   // убор и накидка - теплее и ярче тела
  if (CHIEF_ON) loadRig().then((lib) => {
    if (!lib) return;
    const v = makeVillager('peasant', { hat: false, tools: false, scale: 1, shadow: false });
    v.skin.material = ghostBody; v.skin.castShadow = false; v.skin.receiveShadow = false; v.skin.renderOrder = 7;
    const G = chiefGear(), crown = new THREE.Mesh(G.crown, ghostGear), cape = new THREE.Mesh(G.cape, ghostGear);
    crown.scale.setScalar(CHIEF_WEAR.crownScale); crown.position.set(...CHIEF_WEAR.crownAt); v.bones.Head.add(crown);
    cape.position.set(...CHIEF_WEAR.capeAt); v.bones.Spine2.add(cape);
    for (const m of [crown, cape]) { m.castShadow = false; m.receiveShadow = false; m.renderOrder = 7; }
    v.play('idle', 0); chief.clip = 'idle'; v.update(0);
    body.add(v.root); chief.v = v;
    if (BOOM) { v.pose = (vv) => { if (!clipPose(vv, throwClip(), bPose.tc, bPose.a, bPose.leg)) throwPose(vv, bPose.a, bPose.u); }; carry = boomMesh(ghostBoom, 1); carryTo('back'); }   // 28.11 бумеранг: на спине, пока мирно
    shell.visible = false; smoke.visible = false;   // сгусток прячем: видны вождь, ядро-сердце и клочья
    core.position.y = CH.heart; core.scale.setScalar(CH.heartS);
    v.root.traverse((o) => { if (o.isMesh) { const gg = o.geometry; tris += (gg.index ? gg.index.count : gg.attributes.position.count) / 3; } });
  });
  // кадр вождя: клип по скорости, яркость (рождение, погас, удар, растворение в олене, проявление после оленя)
  function chiefStep(dt, sv, run, vis) {
    const v = chief.v; if (!v) return false;
    // вышел из оленя (сгусток снова видим): вождь проявляется из света за CH.fadeS
    if (body.visible && chief.wasIn) chief.appear = 0;
    chief.wasIn = !body.visible; chief.appear = Math.min(1, chief.appear + dt / CH.fadeS);
    const clip = sv < CH.idleV ? 'idle' : run ? 'run' : 'walk';
    if (clip !== chief.clip) { v.play(clip, 0.25); chief.clip = clip; }
    v.setBack(backpedal);   // 28.11 бумеранг: отходит лицом к чудику - шаг и бег наоборот
    v.setPace(sv / Math.max(0.05, g.scale.x));   // villager-rig.js unit() видит только масштаб body (1), масштаб g - здесь
    if (body.visible) v.update(dt);
    const a = vis * chief.appear * Math.min(1, body.scale.x);   // body.scale < 1 - олень втягивает духа (sacred.js)
    for (const U of ghostU) U.gFade.value = a * (1 + flash * 1.2);
    return true;
  }
  // шум по вершинам: три волны по сфере с разными частотами и фазами - форма всё время перетекает
  const pos = shellGeo.attributes.position, col = shellGeo.attributes.color;
  // ---------------------------------------------------------------- 28.11 бумеранг (правила - spirit-rules.js boomStep)
  // Решение Лёши 28.11 10:01 и 10:05: дух сам кидает бумеранг в ближнего чудика (автоатака, вполсилы лучника), может на ходу,
  // отходя спиной вперёд; бумеранг призрачный, как сам дух, в мирное время висит на спине.
  // - на спине (кость Spine2, поверх накидки), пока рядом нет чудиков; чудик в дальности - в правой руке; SPIRIT.boom.calmS
  //   секунд никого - снова на спине;
  // - бросок: клип "Frisbee Throw" с Mixamo (прислал Лёша 10:16; в файле жителя - throw, только верх тела) поверх шага и
  //   бега: за время замаха (SPIRIT.boom.windS) клип доходит до выброса руки, дальше доигрывает и уступает клипу хода.
  //   Клипа в файле нет (сборка со старым файлом жителя) - замах и выброс руки кодом (rig-poses.js throwPose).
  //   Бумеранг летит к чудику, вращаясь, и возвращается в руку;
  // - форма - по модели бумеранга, которую показал Лёша (10:19): плавная дуга, длинное и короткое плечо, шире в сгибе,
  //   скруглённые концы; собрана кодом (boomShape), сама модель в игру не идёт;
  // - пока чудик в дальности, дух повёрнут к нему лицом; идёт от него - клип шага и бега играет наоборот (пятится);
  // - попадание: искры, вспышка и вскрик чудика - как от стрелы (siege.js, событие shot).
  // Выключатель - spirit-rules.js BOOM_ON (?boom=0 - как было). Звука броска нет: синтез звука не трогал
  const BOOM = P.BOOM_ON, BM = SPIRIT.boom;
  const bPose = { a: 0, u: 0, tc: 0, leg: 0 }; let bRel = -1, backpedal = false, carry = null, carryAt = '', bFlyT = 0;
  // клип броска: lead - сколько секунд клипа до выброса проходит за замах, k - скорость клипа после выброса, after - сколько
  // клипа доигрывает после выброса, out - за сколько рука возвращается к клипу хода
  const THROW = { lead: 0.5, k: 1.2, after: 0.4, out: 0.3, inS: 0.1 };
  const throwClip = () => { const L = rigLib(); return L && L.clips.throw ? L.clips.throw : null; };
  const throwRel = () => { const L = rigLib(), m = L && L.meta.throw; return m && m.release ? m.release : 0.73; };
  const BOOM_AT = { back: { bone: 'Spine2', p: [0.0, 0.035, -0.078], r: [Math.PI / 2, -1.05, 0], k: 1.45 }, hand: { bone: 'RightHand', p: [0, 0.035, 0.012], r: [Math.PI / 2, -0.6, 0], k: 1.2, grip: true }, flyK: 2.0, flyY: 0.42, spin: 26 };
  // Форма бумеранга: осевая линия - дуга от конца короткого плеча через сгиб к концу длинного, ширина наибольшая в сгибе,
  // концы скруглены; плашмя в плоскости XZ, середина масс - в начале координат (вокруг неё он вертится в полёте).
  // grip - где его держит рука: на коротком плече, ближе к концу. Около 110 треугольников
  const BOOM_SHAPE = { long: 0.12, short: 0.074, angle: 1.9, bulge: 0.014, half: 0.017, thin: 0.5, tip: 0.08, thick: 0.008, seg: 14 };
  let boomGeo = null; const boomGrip = new THREE.Vector3();
  function boomShape() {
    const Q = BOOM_SHAPE, A = [Math.cos(Q.angle) * Q.short, Math.sin(Q.angle) * Q.short], B = [Q.long, 0], C = [-Q.bulge, -Q.bulge];
    const at = (t) => [(1 - t) * (1 - t) * A[0] + 2 * t * (1 - t) * C[0] + t * t * B[0], (1 - t) * (1 - t) * A[1] + 2 * t * (1 - t) * C[1] + t * t * B[1]];
    const L = [], R = [];
    for (let i = 0; i <= Q.seg; i++) {
      const t = i / Q.seg, p = at(t), p0 = at(Math.max(0, t - 0.01)), p1 = at(Math.min(1, t + 0.01)), dx = p1[0] - p0[0], dy = p1[1] - p0[1], l = Math.hypot(dx, dy) || 1;
      const round = Math.sqrt(Math.min(1, t / Q.tip, (1 - t) / Q.tip)), h = Q.half * (Q.thin + (1 - Q.thin) * Math.exp(-(((t - 0.4) / 0.3) ** 2))) * Math.max(0.12, round);
      L.push(new THREE.Vector2(p[0] - dy / l * h, p[1] + dx / l * h)); R.push(new THREE.Vector2(p[0] + dy / l * h, p[1] - dx / l * h));
    }
    const geo = new THREE.ExtrudeGeometry(new THREE.Shape([...L, ...R.reverse()]), { depth: Q.thick, bevelEnabled: false, steps: 1, curveSegments: 1 });
    geo.translate(0, 0, -Q.thick / 2).rotateX(-Math.PI / 2); geo.computeBoundingBox();
    const c = at(0.45), g = at(0.14); geo.translate(-c[0], 0, c[1]); boomGrip.set(g[0] - c[0], 0, -(g[1] - c[1]));   // после поворота y чертежа -> -z
    return geo;
  }
  function boomMesh(mat, k) {
    boomGeo = boomGeo || boomShape();
    const o = new THREE.Group(), m = new THREE.Mesh(boomGeo, mat); m.castShadow = false; m.receiveShadow = false; m.renderOrder = 7; o.add(m); o.userData.m = m;
    o.scale.setScalar(k); return o;
  }
  function carryTo(where) {
    const v = chief.v, A = BOOM_AT[where]; if (!v || !carry || !v.bones[A.bone]) return;
    v.bones[A.bone].add(carry); carry.position.set(...A.p); carry.rotation.set(...A.r); carry.scale.setScalar(A.k); carryAt = where;
    const m = carry.userData.m; if (A.grip) m.position.copy(boomGrip).multiplyScalar(-1); else m.position.set(0, 0, 0);   // в руке - держит за короткое плечо
  }
  const matBoom = new THREE.MeshBasicMaterial({ color: hdr(0.9, 1.5, 2.0), transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
  const flyM = boomMesh(matBoom, BOOM_AT.flyK); flyM.visible = false; world.add(flyM);
  const flyGlowMat = new THREE.MeshBasicMaterial({ map: ctx.texDot, color: hdr(0.5, 0.85, 1.2), transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending });
  // слабый отсвет на земле под летящим бумерангом. Дальность броска и цель никак не выделяются (Лёша 28.11 10:24)
  const flyGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.45).rotateX(-Math.PI / 2), flyGlowMat); flyGlow.renderOrder = 6; flyGlow.visible = false; world.add(flyGlow);
  const boomHit = (id, k) => SR.hitWalker(SG, id, SR.RULES, k);
  const boomStat = { thrown: 0, hits: 0, kills: 0 };
  function boomFrame(dt) {
    if (!BOOM) return;
    const inDeer = !!(sacred && sacred.ridden());
    for (const ev of P.boomStep(sp, dt, SG.walkers, boomHit, SPIRIT, true)) {
      if (ev.type === 'throw') { bRel = 0; boomStat.thrown++; }
      else if (ev.type === 'hit') {
        boomStat.hits++; if (ev.res === 'dead') boomStat.kills++;
        const hy = Math.max(height(ev.x, ev.z), 0) + 0.45; for (let i = 0; i < (ev.res === 'dead' ? 14 : 7); i++) fx.spark(ev.x, hy, ev.z, 1.2, 1.9, 2.6);
      }
    }
    const b = sp.boom, f = b.fly;
    // поза броска: замах - пока правила целятся (wind): клип идёт к выбросу руки; после броска - доигрывает и уступает клипу хода
    const rel = throwRel(); let aT = 0;
    if (b.wind) { const p = Math.min(1, b.wind.t / BM.windS); aT = 1; bPose.u = 0; bPose.tc = rel - THROW.lead * (1 - p); bRel = -1; }
    else if (bRel >= 0) { bRel += dt; bPose.u = Math.min(1, bRel / 0.1); bPose.tc = rel + bRel * THROW.k; const hold = THROW.after / THROW.k; aT = bRel < hold ? 1 : Math.max(0, 1 - (bRel - hold) / THROW.out); if (aT <= 0) bRel = -1; }
    { const still = Math.hypot(sp.vx, sp.vz) < 0.3 ? 1 : 0; bPose.leg += (still - bPose.leg) * Math.min(1, dt * 8); }   // стоит - стойка всем телом (ноги, таз); идёт или бежит - ноги за шагом
    if (inDeer) { aT = 0; bPose.a = 0; }   // в олене бросок сидя, без стойки
    bPose.a = aT > bPose.a ? Math.min(aT, bPose.a + dt / THROW.inS) : aT < bPose.a && bRel < 0 ? Math.max(aT, bPose.a - dt / 0.15) : aT;   // входит за inS; сорванный замах опускается за 0.15 с
    // в полёте
    flyM.visible = flyGlow.visible = !!f;
    if (f) {
      bFlyT += dt; const fy = Math.max(height(f.x, f.z), 0);
      flyM.position.set(f.x, fy + BOOM_AT.flyY, f.z); flyM.rotation.y -= dt * BOOM_AT.spin; flyM.scale.setScalar(1.2 + (BOOM_AT.flyK - 1.2) * Math.min(1, bFlyT / 0.12));
      flyGlow.position.set(f.x, fy + 0.04, f.z);
    } else bFlyT = 0;
    // в руке или на спине
    if (carry) { const where = b.calm >= BM.calmS ? 'back' : 'hand'; if (where !== carryAt) carryTo(where); carry.visible = !f; }
    // для снимков и подбора (tools): __dbg.spirit.boomForce = { a, u, at } - держать позу броска и место бумеранга
    const q = dbg.boomForce; if (q) { if (q.a !== undefined) { bPose.a = q.a; bPose.u = q.u || 0; if (q.tc !== undefined) bPose.tc = q.tc; } if (q.at && carry) { carryTo(q.at); carry.visible = true; } }
  }
  // куда смотрит дух: по ходу; чудик в дальности бумеранга - на него (и тогда от него дух пятится)
  function boomLook(sv) {
    backpedal = false;
    const b = BOOM && sp.boom, w = b && b.face && body.visible ? SG.walkers.find((q) => q.id === b.face) : null;
    if (!w) return face;
    const a = Math.atan2(w.x - sp.x, w.z - sp.z);
    backpedal = sv > 0.05 && sp.vx * Math.sin(a) + sp.vz * Math.cos(a) < -0.3 * sv;
    return a;
  }

  function morph(t, k) {
    for (let i = 0; i < nV; i++) {
      const x = base[i * 3], y = base[i * 3 + 1], z = base[i * 3 + 2];
      const n = Math.sin(x * 13 + t * 2.1) * Math.sin(y * 11 - t * 1.7) + 0.6 * Math.sin(z * 17 + y * 7 + t * 3.3) + 0.4 * Math.sin((x + z) * 23 - t * 4.1);
      const r = 1 + 0.32 * n * k + (y < 0 ? 0.25 * -y / 0.21 * Math.sin(t * 2.6 + x * 20) : 0);   // низ рвётся и тянется хвостом
      pos.array[i * 3] = x * r; pos.array[i * 3 + 1] = y * r * (y > 0 ? 1.15 : 1.05); pos.array[i * 3 + 2] = z * r;
      const c = 0.75 + 0.35 * Math.sin(n * 2 + t * 1.3); col.array[i * 3] = c * 0.9; col.array[i * 3 + 1] = c; col.array[i * 3 + 2] = 1.1 - 0.2 * c;
    }
    pos.needsUpdate = true; col.needsUpdate = true;
  }

  // ---------------------------------------------------------------- очки: стопки у источников и летящие
  const coinGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.018, 10);
  const coinMat = new THREE.MeshBasicMaterial({ color: hdr(2.3, 1.65, 0.45) });
  const STACK_MAX = 320, stacks = new THREE.InstancedMesh(coinGeo, coinMat, STACK_MAX); stacks.count = 0; stacks.frustumCulled = false; world.add(stacks);
  const flyPool = Array.from({ length: 28 }, () => { const m = new THREE.Mesh(coinGeo, coinMat); m.visible = false; world.add(m); return { m, on: false }; });
  // from/to - { x, z } или функция; y0, y1 - высоты над землёй
  function flyCoin(from, to, dur = 0.35, y0 = 0.2, y1 = 0.6, done) {
    const f = flyPool.find((q) => !q.on); if (!f) { if (done) done(); return; }
    Object.assign(f, { on: true, t: 0, dur, from: { x: from.x, z: from.z }, to, y0, y1, done }); f.m.visible = true;
  }
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _sI = new THREE.Vector3(1.35, 1.35, 1.35), _e = new THREE.Euler();
  function coinsStep(dt) {
    for (const f of flyPool) {
      if (!f.on) continue; f.t += dt; const k = Math.min(1, f.t / f.dur), to = typeof f.to === 'function' ? f.to() : f.to;
      const x = f.from.x + (to.x - f.from.x) * k, z = f.from.z + (to.z - f.from.z) * k, base = Math.max(height(x, z), 0);
      f.m.position.set(x, base + f.y0 + (f.y1 - f.y0) * k + Math.sin(k * Math.PI) * 0.45, z); f.m.rotation.set(time * 9, time * 5, 0);
      if (k >= 1) { f.on = false; f.m.visible = false; if (f.done) f.done(); }
    }
    let n = 0;
    // 28.11 охота-истукан (econ-rules.js HUNT_TOTEM): очки "в лагерь" - стопкой над истуканом: монеты висят кольцами над его
    // шапкой (по 5 в кольце, кольца друг над другом), медленно кружат и чуть качаются
    if (IDOL_PILE) { const top = idolTop();
      for (let i = 0; i < fireSrc.n && n < STACK_MAX; i++) {
        const row = (i / 5) | 0, a = (i % 5) * TAU / 5 + time * 0.7 + row * 0.63, r = 0.21 + (row % 2) * 0.04;
        _v.set(fireSrc.x + Math.cos(a) * r, top + 0.12 + row * 0.085 + Math.sin(time * 2.1 + i) * 0.02, fireSrc.z + Math.sin(a) * r);
        _e.set(0.35 * Math.sin(time * 1.3 + i), -a, 0.5); _q.setFromEuler(_e); stacks.setMatrixAt(n++, _m.compose(_v, _q, _sI));   // крупнее: видно с высоты игры
      } }
    for (const s of IDOL_PILE ? [] : [fireSrc]) {   // у построек дань видна грузом на складе (Д23), монетами - только куча у костра
      for (let i = 0; i < s.n && n < STACK_MAX; i++) {
        const col = i % 4, row = (i / 4) | 0, a = col * 1.571 + 0.4, r = s.key === 'totem' ? 0 : 0.13;
        if (s.key === 'totem') continue;   // шары тотема рисует life.js
        _v.set(s.x + Math.cos(a) * r, Math.max(height(s.x, s.z), 0) + 0.02 + row * 0.022, s.z + Math.sin(a) * r);
        _e.set(0, a, 0); _q.setFromEuler(_e); stacks.setMatrixAt(n++, _m.compose(_v, _q, _s));
      }
    }
    stacks.count = n; stacks.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- источники дани
  const bsrc = new Map();   // id постройки -> источник
  const fireSrc = P.makeSource('fire', 0.75, -0.6, SPIRIT.store.fire);
  // 28.11 охота-истукан (econ-rules.js HUNT_TOTEM): куча "у костра" (источник 'fire': охотник, дети, туша) переезжает к истукану
  // деревни - там, где молятся (life.praySpot: большой тотем у костра, до него - малый у палатки). Предел тот же (store.fire)
  const IDOL_PILE = E.HUNT_TOTEM;
  const idolBig = () => hyp(life.praySpot.x - LAY.totem.x, life.praySpot.z - LAY.totem.z) < 0.2;
  const idolTop = () => Math.max(height(fireSrc.x, fireSrc.z), 0) + (idolBig() ? 2.3 : 1.42);   // над перьями короны на шапке (life.js crownTotem; малый тотем - 0.62 большого)
  const idolSync = () => { if (IDOL_PILE && life.praySpot) { fireSrc.x = life.praySpot.x; fireSrc.z = life.praySpot.z; } };
  idolSync();
  const totemSrc = P.makeSource('totem', 0, 0, SPIRIT.store.totem);
  const hunters = new Map();   // id жителя -> источник (сумка охотника)
  function syncSources() {
    for (const b of ES.buildings) if (PROD[b.type] && b.state === 'done' && !bsrc.has(b.id)) bsrc.set(b.id, Object.assign(P.makeSource('b' + b.id, b.storePos.x, b.storePos.z, SPIRIT.store[b.type] || 12), { b, far: b.far, value: valueOf(b) }));
    for (const [id] of bsrc) if (!ES.buildings.some((b) => b.id === id)) bsrc.delete(id);
    // груз на складе показывает дань (Д23): вязанок = очки / цена груза, до 6 на поддоне
    for (const s of bsrc.values()) s.b.store = Math.min(6, Math.ceil(s.n / s.value));
    idolSync();   // 28.11 охота-истукан: куча - у истукана (он переезжает к большому тотему, когда тот встал)
    ES.pileRoom = fireSrc.max - fireSrc.n;   // дети не несут к полной куче (Д25)
    const ps = life.praySpot; totemSrc.x = ps.x; totemSrc.z = ps.z; totemSrc.n = F.ripe; totemSrc.max = F.max;
    ES.altar = altarInfo();   // П8 (тест руками 6): алтарь - { x, z, n, room }; null - сдают по-старому
    hunters.clear();
    for (const p of ES.people) if (p.kind === 'peasant' && p.bag > 0) { const v = econ.figureOf(p.id); hunters.set(p.id, Object.assign(P.makeSource('h' + p.id, v ? v.x : p.x, v ? v.z : p.z, p.bag), { n: p.bag, p })); }
  }
  const valueOf = (b) => E.cargoFaithOf(E.RULES.prod[b.type] && E.RULES.prod[b.type].cargo);
  const sources = () => [...bsrc.values(), fireSrc, totemSrc, ...hunters.values()];
  // уронить n очков на землю около точки (лишняя дань, выбитое, брошенное)
  function spill(x, z, n, { r0 = 0.4, r1 = SPIRIT.spillR, noPick = 0, from = null } = {}) {
    if (n <= 0 || !SG) return;
    const pts = P.scatter(x, z, n, (time * 13 + x * 7) | 0, r0, r1);
    for (const q of pts) {
      let px = q.x, pz = q.z; if (!land(px, pz)) { px = x; pz = z; }
      if (!land(px, pz)) continue;   // в воде очко пропадает (иссл. 3)
      const gi = { id: SG.groundId++, loot: { kind: 'faith' }, x: px, z: pz, t0: time, coin: true };
      if (noPick) gi.noPick = time + noPick;
      if (from) { const f = flyPool.find((k) => !k.on); if (f) { flyCoin(from, { x: px, z: pz }, 0.4, 0.5, 0.05, () => SG.ground.push(gi)); continue; } }
      SG.ground.push(gi);
    }
  }
  function onCargo(b, n) {   // econ.js: постройка выдала груз - дань у неё (груз и тачка дальше идут для красоты)
    syncSources(); const s = bsrc.get(b.id); if (!s) return;
    const v = n * s.value, over = P.addTribute(s, v);
    spill(s.x, s.z, over);
  }
  function onTribute(ev) {   // econ-rules.js gain: охотник, дети, туша - к костру
    // П8 (тест руками 6, сторона жителей - Ж4): охотник или рыбак сдал очки на алтарь (ev.at === 'altar') - шары у истукана
    // (life.js altarPut), дух забирает подходом (источник 'totem'). Не поместилось - очками на землю у алтаря. Каждое очко
    // летит монетой от жителя к истукану, если сдал издалека (ev.x, ev.z)
    if (ALTAR_ON && ev.at === 'altar' && life.altarPut) {
      const ps = life.praySpot, over = life.altarPut(ev.n);
      if (ev.x !== undefined && hyp(ev.x - ps.x, ev.z - ps.z) > 0.6) for (let i = 0; i < Math.min(ev.n, 5); i++) flyCoin({ x: ev.x, z: ev.z }, { x: ps.x, z: ps.z }, 0.45 + i * 0.08, 0.6, 1.4);
      spill(ps.x, ps.z, over, { r0: 0.7 }); syncSources(); return;
    }
    // 28.11 охота-истукан: стопка над истуканом. Сдал издалека (поход, ev.x далеко) - очки летят к истукану монетами
    idolSync();
    if (IDOL_PILE && ev.x !== undefined && hyp(ev.x - fireSrc.x, ev.z - fireSrc.z) > 1.2) for (let i = 0; i < Math.min(ev.n, 5); i++) flyCoin({ x: ev.x, z: ev.z }, { x: fireSrc.x, z: fireSrc.z }, 0.5 + i * 0.08, 0.6, idolTop() - Math.max(height(fireSrc.x, fireSrc.z), 0));
    const over = P.addTribute(fireSrc, ev.n); spill(fireSrc.x, fireSrc.z, over, IDOL_PILE ? { r0: 0.6, r1: 1.0 } : undefined);   // у истукана лишнее - не под него
  }
  // П8: алтарь для правил жителей (Ж4): где сдавать веру и сколько места (ES.altar, обновляется в syncSources)
  const altarInfo = () => (ALTAR_ON && life.altarAt ? life.altarAt() : null);

  // ---------------------------------------------------------------- места трат (Д14-Д18, Д21): одно назначение у места
  const lairsAt = () => siege.dbg.lairsAt();
  const shore = new Map(); let shoreKey = '';
  function shoreOf(r) {   // ближняя к бурлящей воде точка суши: там знак подъёма (Д21)
    let best = null, bd = 1e9; const R0 = (r.r || 5) + 5;
    for (let x = r.x - R0; x <= r.x + R0; x += 0.45) for (let z = r.z - R0; z <= r.z + R0; z += 0.45) { const d = hyp(x - r.x, z - r.z); if (d < bd && height(x, z) > 0.25) { bd = d; best = { x, z, d }; } }
    if (!best || !SPOT_NEAR) return best;
    if (SPOT_SEA) return seaSpot(r, best);
    // тест руками 3, п. 20: место подъёма - на воде у самого берега, куда дух дотягивается с суши (круг оплаты 1.7):
    // от точки суши к середине земли до воды и ещё 0.45, не дальше 1.15. Туда же сдвигается бурление (water.js uSpot)
    const dx = r.x - best.x, dz = r.z - best.z, l = hyp(dx, dz) || 1;
    for (let t = 0.05; t <= 1.15; t += 0.05) if (height(best.x + dx / l * t, best.z + dz / l * t) < 0) { const k = Math.min(1.15, t + 0.45); return { x: best.x + dx / l * k, z: best.z + dz / l * k, d: best.d - k, sx: best.x, sz: best.z }; }
    return best;
  }
  // бурление на воде (water.js uSpot) - у места подъёма (п. 20). SPOT_NEAR = false - как было: в середине земли, знак на суше
  const SPOT_NEAR = true;
  // Тест руками 6, П6: у Рыбацкого берега кромка дальше 1.15 от суши - бурление оставалось в середине земли далеко в море, а
  // знак и подсветка стояли на песке (круг стройки на берегу); у остальных бурление было на мелководье в 0.6-0.7 от суши, кольцо
  // подсветки (0.75) лежало наполовину на песке. Теперь у всех земель: кромка воды по пути к середине земли (до 6 ед.; нет на
  // пути - ближняя вода вокруг), бурление на SEA_OFF дальше кромки, в воде (кольцо целиком на воде, при полном приближении
  // видно рядом с духом). Платит дух с берега: круг оплаты - от бурления до ближней суши, куда дух может встать, + 0.45
  // (не меньше 1.7). SPOT_SEA = false - как было (тест руками 3, п. 20)
  const SPOT_SEA = true, SEA_OFF = 1.1;   // взял пока: 1.1 ед. от кромки
  function seaSpot(r, best) {
    let dx = r.x - best.x, dz = r.z - best.z, l = hyp(dx, dz) || 1, wl = null; dx /= l; dz /= l;
    for (let t = 0.05; t <= 6; t += 0.05) if (height(best.x + dx * t, best.z + dz * t) < 0) { wl = { x: best.x + dx * t, z: best.z + dz * t }; break; }
    if (!wl) { let bd = 1e9; for (let a = 0; a < TAU; a += 0.1) for (let t = 0.1; t <= 6; t += 0.1) { const x = best.x + Math.cos(a) * t, z = best.z + Math.sin(a) * t; if (height(x, z) < 0) { if (t < bd) { bd = t; wl = { x, z }; dx = Math.cos(a); dz = Math.sin(a); } break; } } }
    if (!wl) return best;
    let k = SEA_OFF; while (k < SEA_OFF + 1.5 && height(wl.x + dx * k, wl.z + dz * k) > -0.08) k += 0.1;   // в воду, а не на мель у самой кромки
    const x = wl.x + dx * k, z = wl.z + dz * k;
    let ld = 1e9; for (let a = 0; a < TAU; a += 0.13) for (let t = 0.2; t <= 4; t += 0.05) if (height(x + Math.cos(a) * t, z + Math.sin(a) * t) >= SPIRIT.landY + 0.03) { ld = Math.min(ld, t); break; }
    return { x, z, d: hyp(x - r.x, z - r.z), sx: best.x, sz: best.z, pr: Math.max(1.7, ld < 1e9 ? ld + 0.45 : 1.7) };
  }
  function moveSpot(r, sh) { const u = ctx.water && ctx.water.U && ctx.water.U.uSpot && ctx.water.U.uSpot.value[r.i]; if (u && SPOT_NEAR && sh && sh.sx !== undefined) { u.x = sh.x; u.y = sh.z; } }
  const lairOk = (l) => !l.cleared && !SG.isNight && (l.big ? SG.lairs.every((q) => q.big || q.cleared) : l.land && l.shown);
  // знак похода большого логова (омут в море, до суши 4.5 ед.): на берегу у устья, где встаёт отряд (довод 26.11).
  // Идём по дороге логова от устья к деревне до первой суши, на 0.3 дальше - тоже суша; нет - ближайшая суша у устья
  function bigLairSign(key) {
    const m = DEF.mouth(key), a = m.at, b = m.toward, dx = b.x - a.x, dz = b.z - a.z, l = hyp(dx, dz) || 1;
    for (let t = 0; t <= 3; t += 0.1) { const x = a.x + dx / l * t, z = a.z + dz / l * t; if (land(x, z) && land(x + dx / l * 0.3, z + dz / l * 0.3)) return { x, z }; }
    let best = null, bd = 1e9;
    for (let x = a.x - 4; x <= a.x + 4; x += 0.2) for (let z = a.z - 4; z <= a.z + 4; z += 0.2) { const d = hyp(x - a.x, z - a.z); if (d < bd && land(x, z)) { bd = d; best = { x, z }; } }
    return best;
  }
  const payable = (why) => why === 'ok' || why === 'nofaith';
  // назначение площадки деревни (Д18): у северных ворот плотницкая (молот) и кузня (наковальня), остальные четыре - дома
  const CORE_ROLE = { 5: 'carpentry', 0: 'smithy' };
  // тест руками 3, п. 13: засидки охотника на Оленьем лугу нет - олень священный зверь духа. Площадка остаётся в раскладке
  // (layout.js, тесты), но знака и кружка нет, витрина её пропускает; нет засидки - нет и оленей на лугу, охоты на них нет
  // (econ-rules.js standUp). DEER_STAND = true - как было
  const DEER_STAND = false;
  const GATE_AT_GATE = true;   // П4 (тест руками 5): круг ворот - на воротах, а не на дуге у духа
  function plotType(q) {
    if (q.kind === 'stand' && !DEER_STAND) return null;
    if (q.kind === 'core') return CORE_ROLE[q.id] || 'house';
    if (q.kind === 'field') return 'field';                         // дом на площадке поля отменён
    if (q.kind === 'rye') return q.cleared ? 'mill' : 'clear';      // сначала расчистка, потом мельница на том же месте
    return (E.RULES.menu[q.kind] || [])[0];
  }
  // все места в signR от духа: [{ key, x, z, d, r (где платит), type, cost, why, buy() }]
  // all - все места острова без отбора по расстоянию (тусклые знаки, focusStep), кроме ворот: их место - точка кольца у духа
  function places(all = false) {
    const out = [], X = sp.x, Z = sp.z, W = SPIRIT.signR - SPIRIT.payR;
    const add = (key, x, z, r, type, cost, why, buy, name) => { const d = hyp(x - X, z - Z); if (all || d <= r + W) out.push({ key, x, z, d, r, type, cost, why, buy, name }); };
    for (const q of ES.plots) {
      if (!E.plotOpen(ES, q.id)) continue;
      const type = plotType(q); if (!type) continue;
      const m = E.menu(ES, q.id).find((k) => k.type === type); if (!m) continue;
      if (m.why === 'max' && (type === 'carpentry' || type === 'smithy')) continue;   // уже стоит - знак не нужен
      add('plot' + q.id, q.x, q.z, Math.max(SPIRIT.payR, econ.dbg.plots[q.id].r + 0.25), type, m.cost, m.why, () => econ.dbg.order(q.id, type));
    }
    // палатка: кружки улучшения у входа, когда есть плотник (Д18)
    const t = ES.buildings.find((b) => b.type === 'tent');
    // онбординг (пункт 12 теста руками 2, решение Лёши 12:45): ветхую палатку на стартовой земле не улучшают (TENT_UP = false)
    if (TENT_UP && t && !t.upgrading && ES.people.some((p) => p.role === 'carpenter')) add('tent', t.x, t.z, 1.2, 'upgrade', E.RULES.build.upgrade.cost, 'ok', () => { const r = econ.dbg.upgrade(); if (r === 'ok') econ.toast('목수가 천막을 개량합니다: 주민 4명 집'); return r; });
    // Ж10 (исполнитель Ж): улучшение поля - мельница и второе поле (econ-rules.js fieldMillUp), кружки у поля, когда есть плотник
    for (const b of ES.buildings) if (b.type === 'field' && b.state === 'done' && !b.millUp && !b.upgrading && E.RULES.fieldMillUp && E.RULES.fieldMillUp.on && ES.people.some((p) => p.role === 'carpenter'))
      add('fieldup' + b.id, b.x, b.z, 1.3, 'fieldup', E.RULES.fieldMillUp.cost, E.canFieldUp(ES, b.id), () => econ.dbg.fieldUp(b.id));
    // стойки: у кузни две - лук и копьё, в 0.9 друг от друга (Д18)
    for (const b of ES.buildings) {
      if (!b.rack || b.state !== 'done') continue;
      const tools = E.rackTools(b), ux = Math.cos(b.rot || 0), uz = -Math.sin(b.rot || 0);
      tools.forEach((tool, i) => { const o = tools.length > 1 ? (i - 0.5) * 0.9 : 0, x = b.rackPos.x + ux * o, z = b.rackPos.z + uz * o;
        // П1 (тест руками 7): онбординг запирает стойку (dbg.rackLock - onboard.js): причина вместо цены, кружков оплаты нет
        let why = E.canBuy(ES, b.id, tool); if (payable(why) && dbg.rackLock) why = dbg.rackLock(b, tool) || why;
        add('rack' + b.id + ':' + tool, x, z, tools.length > 1 ? 0.6 : SPIRIT.payR, tool, E.toolCost(tool), why, () => econ.dbg.buyAt(b.id, tool)); });
    }
    // частокол: дух у кольца на дуге участка, который можно строить (как siege.js pick)
    // Тест руками 5, П4: круг ворот стоит на воротах участка (LAY.ring1.gates) и виден, только когда дух у ворот (signR),
    // а не едет по всей дуге за духом. Взял пока: так же и для первой постройки участка и для починки. GATE_AT_GATE = false - как было
    if (GATE_AT_GATE) { if (!all) for (const p of SG.plots) { const g = LAY.ring1.gates[p.i]; if (!g || !SR.canBuild(SG, p.i)) continue;
        add('ring' + p.i, g.x, g.z, SPIRIT.payR, p.state === 'broken' ? 'repair' : 'gate', SR.buildCost(SG, p.i), 'ok', () => siege.build(p.i)); } }
    else { const r = hyp(X, Z), R = SR.RULES.ringR; if (!all && Math.abs(r - R) < SPIRIT.signR) { const a = ((Math.atan2(Z, X) % TAU) + TAU) % TAU;
      for (const p of SG.plots) { const da = (((a - p.a0) % TAU) + TAU) % TAU; if (da >= p.a1 - p.a0 || !SR.canBuild(SG, p.i)) continue;
        add('ring' + p.i, Math.cos(a) * R, Math.sin(a) * R, SPIRIT.payR, p.state === 'broken' ? 'repair' : 'gate', SR.buildCost(SG, p.i), 'ok', () => siege.build(p.i)); } } }
    for (const tw of D.towers) {
      if (tw.state !== 'none' || DR.canTower(D, SG, tw.id) !== 'ok') continue;
      add('tower' + tw.id, tw.x, tw.z, 0.9, 'tower', DR.RULES.tower.cost, 'ok', () => DEF.orderTower(tw.id));
    }
    for (const L of lairsAt()) {
      if (!L.vis) continue; const l = SG.lairs.find((q) => q.key === L.key); if (!l || !lairOk(l)) continue;
      const why = DR.canRaid(D, SG, ES, l.key), at = l.big ? bigLairSign(l.key) : L; if (!at) continue;
      add('lair' + l.key, at.x, at.z, 1.7, 'raid', DR.RULES.raid.cost, why === 'nofaith' ? 'ok' : why, () => DEF.raid(l.key));
    }
    for (const r of regions.regs) {
      if (!regions.available(r)) continue; const sh = shore.get(r.key); if (!sh) continue;
      add('land' + r.key, sh.x, sh.z, sh.pr || 1.7, 'land', landCost(r.key), 'ok', () => { if (!life.spend(r)) return 'nofaith'; regions.raise(r.i); ctx.stats && ctx.stats.send('land.raise_started', { land_key: r.key, land_kind: r.kind, faith_left: F.n, spirit: 1 }); econ.toast(r.name + ': 땅이 솟아오릅니다'); return 'ok'; }, r.name);
    }
    if (sacred) for (const q of sacred.places()) add(q.key, q.x, q.z, q.r, q.type, q.cost, q.why, q.buy);   // олень Древа: знак вселения
    return out;
  }
  function shoreStep() {
    const key = regions.regs.map((r) => (regions.available(r) ? 'a' : r.state)).join('');
    if (key === shoreKey || regions.regs.some((r) => r.state === 1 || r.state === 2)) return; shoreKey = key; shore.clear();
    for (const r of regions.regs) if (regions.available(r)) { const sh = shoreOf(r); if (sh) { shore.set(r.key, sh); moveSpot(r, sh); } }
  }

  // ---------------------------------------------------------------- покупка
  let cur = null, placesT = 0, lastPlaces = [], watchToast = null;
  const slotAt = new Map();   // ключ места -> где кружки (недоплата высыпается туда)
  // тест руками 3, пункт 18: последнее очко было не видно - покупка шла в том же кадре, когда оно только вылетало.
  // Теперь очко загорается в кружке, когда долетело (inFly - сколько ещё в полёте к месту), а покупка - когда все кружки
  // полны и прошла пауза PAY_PAUSE. PAY_SHOW = false - как было: покупка сразу
  const PAY_SHOW = true, PAY_PAUSE = 0.3, inFly = new Map(); let pend = null;   // pend: { pl, t } - всё внесено, ждём показа
  function pendStep(dt) {
    if (!pend || (inFly.get(pend.pl.key) || 0) > 0) return;
    pend.t -= dt; if (pend.t > 0) return;
    const pl = pend.pl; pend = null; inFly.delete(pl.key); buyNow(pl);
  }
  function buyNow(pl) {
    const k = pl.key, need = pl.cost;
    F.n += need;
    let res; try { res = pl.buy(); } catch (err) { console.error(err); res = 'no'; }
    const ok = res === 'ok' || res === true;
    if (!ok) { F.n -= need; const over = P.settle(sp, k, false); spill(sp.x, sp.z, over); }
    else { P.settle(sp, k, true); audio.at('build', pl.x, pl.z); for (let i = 0; i < 16; i++) fx.spark(pl.x, Math.max(height(pl.x, pl.z), 0) + 0.8, pl.z, 3.4, 2.6, 0.9); dbg.bought.push([ES.day, Math.round(ES.dayT), pl.type, pl.key]); }
    slotAt.delete(k);
    return ok;
  }
  // недоплата (Д16): ждёт, пока дух в 2 ед.; ушёл - через 3 с на землю у места; места не стало - сразу
  // Пункт 7 теста руками 2 (как в Kingdom): дух не заполнил кружки и отошёл - внесённое выпадает из кружков обратно, падает
  // на землю перед духом (куда он идёт) и сразу втягивается (pickR 1.0). Кошелёк полон - очки лежат на земле, их видно.
  // Раньше недоплата ждала 3 с и высыпалась у места - дух был уже в 2+ ед. и не видел, куда делись очки.
  // Выпадает, когда дух вышел из круга оплаты места (r + 0.35) или места не стало; держит пробел у места - ждёт
  function underpay(dt) {
    for (const k of Object.keys(sp.slots)) {
      const at = slotAt.get(k), gone = !at || (!lastPlaces.some((pl) => pl.key === k) && !stillPlace(k));
      if (!gone && hyp(at.x - sp.x, at.z - sp.z) <= (at.r || SPIRIT.payR) + 0.35) continue;
      const n = P.forfeit(sp, k), from = at || sp; slotAt.delete(k); if (n <= 0) continue;
      const lx = sp.x + sp.vx * 0.45, lz = sp.z + sp.vz * 0.45, tx = land(lx, lz) ? lx : sp.x, tz = land(lx, lz) ? lz : sp.z;
      spill(tx, tz, n, { r0: 0.05, r1: 0.3, from: { x: from.x, z: from.z } }); audio.at('coinsLost', from.x, from.z, n); dbg.fellBack += n;
    }
  }
  function stillPlace(pk) {
    if (pk.startsWith('plot')) return E.plotOpen(ES, +pk.slice(4));
    if (pk === 'tent') { const t = ES.buildings.find((b) => b.type === 'tent'); return !!t && !t.upgrading; }
    if (pk.startsWith('rack')) return !!E.building(ES, +pk.slice(4).split(':')[0]);
    if (pk.startsWith('ring')) return SR.canBuild(SG, +pk.slice(4)) || SG.isNight;
    if (pk.startsWith('tower')) { const t = D.towers[+pk.slice(5)]; return !!t && t.state === 'none'; }
    if (pk.startsWith('lair')) { const l = SG.lairs.find((q) => q.key === pk.slice(4)); return !!l && !l.cleared; }
    if (pk.startsWith('land')) { const r = regions.byKey[pk.slice(4)]; return !!r && regions.available(r); }
    if (sacred && pk.startsWith('sacred')) return sacred.still(pk);   // олень Древа
    return false;
  }

  // ---------------------------------------------------------------- ввод (Д1-Д5)
  const MOVE = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
  const held = new Set(); let shift = false, zoomIn = false, zoomOut = false;
  const lastTap = {};   // двойное нажатие направления - бег (Д2)
  let dblRun = false;
  const inField = (e) => { const t = e.target; return !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable); };
  const playing = () => document.body.classList.contains('ready');
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || inField(e) || !playing()) return;
    if (MOVE[e.code]) { if (!e.repeat) { const now = performance.now(); if (now - (lastTap[e.code] || 0) < 280) dblRun = true; lastTap[e.code] = now; } held.add(e.code); e.preventDefault(); return; }
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') { shift = true; return; }
    if (e.code === 'Space') { e.preventDefault(); if (!born) return; if (document.activeElement && document.activeElement.blur && document.activeElement !== document.body) document.activeElement.blur(); if (!e.repeat) P.pressDown(sp); return; }
    if (e.code === 'Equal' || e.code === 'NumpadAdd') { if (!e.repeat) zoomStep(-1); zoomIn = true; return; }
    if (e.code === 'Minus' || e.code === 'NumpadSubtract') { if (!e.repeat) zoomStep(1); zoomOut = true; return; }
  }, true);
  window.addEventListener('keyup', (e) => {
    held.delete(e.code); if (!held.size) dblRun = false;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') shift = false;
    if (e.code === 'Equal' || e.code === 'NumpadAdd') zoomIn = false;
    if (e.code === 'Minus' || e.code === 'NumpadSubtract') zoomOut = false;
    if (e.code === 'Space') { e.preventDefault(); release(); }
  }, true);
  window.addEventListener('blur', () => { held.clear(); shift = false; dblRun = false; zoomIn = zoomOut = false; sp.press = null; });
  function release() { for (const a of P.pressUp(sp)) if (a === 'drop') dropCoin(); }
  // бросок (Д19): очко падает в 0.6 перед духом (у бродяги рядом - к его ногам)
  function dropCoin() {
    let tx = sp.x + Math.sin(face) * SPIRIT.dropAhead, tz = sp.z + Math.cos(face) * SPIRIT.dropAhead;
    const tr = ES.people.find((p) => p.kind === 'tramp' && p.task && p.task.type === 'camp' && hyp(p.x - sp.x, p.z - sp.z) < 1.6);
    // пункт 8 теста руками 2: места в доме нет - бродяга очко не возьмёт, поэтому оно и не уходит из кошелька;
    // над лагерем мигает значок "нет дома" (iconsList), без текста
    if (tr && E.freeBeds(ES) <= 0 && (ES.phase === 'day' || E.NIGHT_HIRE)) {   /* Ж2 (7): и ночью */ F.n++; noHomeT = 3; audio.at('tink', sp.x, sp.z, 0.3); dbg.noHome++; return; }
    if (tr) { const v = econ.figureOf(tr.id); tx = (v ? v.x : tr.x) + 0.15; tz = (v ? v.z : tr.z) + 0.15; }
    if (!land(tx, tz)) { tx = sp.x; tz = sp.z; }
    const gi = { id: SG.groundId++, loot: { kind: 'faith' }, x: tx, z: tz, t0: time, noPick: time + SPIRIT.pickDelay, coin: true, thrown: true };
    flyCoin(sp, { x: tx, z: tz }, 0.3, 0.7, 0.05, () => SG.ground.push(gi)); audio.at('plop', sp.x, sp.z, 0.5); shown = 2.5; dbg.drops++;
  }
  // найм (Д20): бродяга в 1.5 от лежащего очка берёт его и идёт в деревню; нет места в доме - не берёт
  let shakeT = 0, noHomeT = 0;
  function hireStep(dt) {
    // Ж2 (тест руками 7, правка исполнителя Ж): ночью бродяги тоже берут брошенное очко - нанимается тот, кто уже в лагере (дошёл);
    // куда нанятый идёт ночью - econ-rules.js hire (NIGHT_HIRE). E.NIGHT_HIRE = false - как было (только днём)
    shakeT -= dt; if (ES.phase !== 'day' && !E.NIGHT_HIRE) return;
    for (const p of ES.people) {
      if (p.kind !== 'tramp' || !p.task || p.task.type !== 'camp' || (ES.phase !== 'day' && !p.arrived)) continue; const v = econ.figureOf(p.id), x = v ? v.x : p.x, z = v ? v.z : p.z;
      const i = SG.ground.findIndex((q) => P.isCoin(q) && hyp(q.x - x, q.z - z) < SPIRIT.hireR); if (i < 0) continue;
      if (E.freeBeds(ES) <= 0) { if (shakeT <= 0) { shakeT = 4; noHomeT = 3; } continue; }   // значок "нет дома" над лагерем (пункт 8), очко лежит
      const coin = SG.ground.splice(i, 1)[0]; F.n += E.RULES.hireCost; const r = econ.dbg.hire(p.id); if (r !== 'ok') { F.n -= E.RULES.hireCost; SG.ground.splice(i, 0, coin); /* 27.11 ревью 7: найм отклонён - очко остаётся лежать (было: пропадало) */ } else dbg.bought.push([ES.day, Math.round(ES.dayT), 'hire', 'tramp' + p.id]);
    }
  }

  // ---------------------------------------------------------------- камера (Д4): идёт за духом с запаздыванием 0.3 с и сдвигом
  // вперёд по ходу на 1.5; зум - колесо (плавно) и +/- (три ступени: близко, игра, карта). Бриф 26.11 08:14 - ступени заново:
  // - близко 12 (предел колеса): ближе духа не видно угрозы - чудик замечает духа с 6 ед. (spirit-rules.js chaseInfo, Д30), а камера 26 град.
  //   на 1280x800 на 12 ед. видит над духом 6.0 ед. земли, по сторонам 4.8, под духом 3.7 (без полос интерфейса; плюс 1.5
  //   сдвига по ходу - в сторону бега 6+). На 7 (было) - 2.5 ед. по сторонам: дух крупный, а угроза и соседние знаки вне кадра.
  //   Камера при приближении опускается (угол от вертикали 0.9 -> 1.0): дальше видно вперёд, горизонт острова в кадре, но не
  //   ниже - в лесу кроны (около 4.5 ед.) закрывают духа, если смотреть положе;
  // - игра 15 (по умолчанию, как было): угол 0.9;
  // - карта 78: весь остров со всеми землями (суша x -22.6..22.6, z -15.4..15.0), точка обзора уходит к середине острова
  //   (на 2.4 южнее середины суши: север кадра свободен, а юг - Мыс Древа - иначе прячется под панелью кнопок), угол 0.78.
  // На ближних ступенях дух стоит на 1.0 выше середины кадра: под духом (к камере) видно больше - там перспектива сжимает землю
  let face = 0, shown = 0;
  const ZOOM = [12, 15, 78], CENTER = { x: 0, z: 2.2 };
  const phiOf = (L) => (L <= ZOOM[0] ? 1.0 : L <= ZOOM[1] ? 1.0 - 0.1 * (L - ZOOM[0]) / (ZOOM[1] - ZOOM[0]) : 0.9 - 0.12 * Math.min(1, (L - ZOOM[1]) / 30));
  const frameOf = (L) => 1.0 * (1 - Math.min(1, Math.max(0, (L - 17) / 10)));        // сдвиг духа вверх кадра, ед.
  const mapOf = (L) => Math.min(1, Math.max(0, (L - 28) / 22));                      // доля "смотреть на середину острова"
  controls.minDistance = ZOOM[0]; controls.maxDistance = ZOOM[2];
  let zoomGoal = 0, lastL = ZOOM[1];
  const _sph = new THREE.Spherical();
  { const off = camera.position.clone().sub(controls.target); _sph.setFromVector3(off); _sph.radius = ZOOM[1]; _sph.phi = phiOf(ZOOM[1]); off.setFromSpherical(_sph);
    controls.target.set(sp.x, Math.max(height(sp.x, sp.z), 0) + 0.5, sp.z); camera.position.copy(controls.target).add(off); controls.update(); }
  function zoomStep(dir) {
    const d = camera.position.distanceTo(controls.target); let i = 0; for (let k = 0; k < ZOOM.length; k++) if (Math.abs(ZOOM[k] - d) < Math.abs(ZOOM[i] - d)) i = k;
    if ((dir > 0 && ZOOM[i] <= d + 0.5) || (dir < 0 && ZOOM[i] >= d - 0.5)) i = Math.max(0, Math.min(ZOOM.length - 1, i + dir));
    zoomGoal = ZOOM[i];
  }
  const _d = new THREE.Vector3(), _o = new THREE.Vector3();
  function follow(dt) {
    const t = controls.target;
    if (dbg.freeCam) { lastL = camera.position.distanceTo(t); return; }   // снимки: камера стоит, где поставили
    // зум: ступень (клавиши) - плавно к ней; колесо двигает OrbitControls. Угол меняем на разницу phiOf - поворот игрока остаётся
    _o.copy(camera.position).sub(t); let L = _o.length();
    if (zoomGoal) { L += (zoomGoal - L) * (1 - Math.exp(-dt * 5)); if (Math.abs(L - zoomGoal) < 0.05) { L = zoomGoal; zoomGoal = 0; } }
    if (Math.abs(L - lastL) > 1e-4 || _o.length() !== L) { _sph.setFromVector3(_o); _sph.radius = L; _sph.phi = Math.max(controls.minPolarAngle, Math.min(controls.maxPolarAngle, _sph.phi + phiOf(L) - phiOf(lastL))); _o.setFromSpherical(_sph); camera.position.copy(t).add(_o); }
    lastL = L;
    // куда смотреть: дух + сдвиг по ходу + сдвиг к камере (дух выше середины кадра); на карте - середина острова
    const sv = hyp(sp.vx, sp.vz), ax = sv > 0.05 ? sp.vx / sv * 1.5 : 0, az = sv > 0.05 ? sp.vz / sv * 1.5 : 0;
    const hl = hyp(_o.x, _o.z) || 1, fr = frameOf(L), mw = mapOf(L);
    const gx = (sp.x + ax + _o.x / hl * fr) * (1 - mw) + CENTER.x * mw, gz = (sp.z + az + _o.z / hl * fr) * (1 - mw) + CENTER.z * mw;
    const ty = Math.max(height(sp.x, sp.z), 0) + 0.5, k = 1 - Math.exp(-dt / 0.3);
    _d.set((gx - t.x) * k, (ty * (1 - mw) + 0.3 * mw - t.y) * k, (gz - t.z) * k); t.add(_d); camera.position.add(_d);
  }
  // направление ввода по экрану -> по земле (как WASD камеры в main.js); диагональ той же скоростью (Д1)
  function inputDir() {
    let ix = pad.x, iz = pad.y; for (const c of held) { ix += MOVE[c][0]; iz += MOVE[c][1]; }   // pad - джойстик (mobile-input.js)
    if (!ix && !iz) return null;
    const t = controls.target, fx0 = t.x - camera.position.x, fz0 = t.z - camera.position.z, fl = hyp(fx0, fz0) || 1, fx1 = fx0 / fl, fz1 = fz0 / fl;
    return [fx1 * iz - fz1 * ix, fz1 * iz + fx1 * ix];
  }

  // ---------------------------------------------------------------- знак места с кружками и кошелёк над духом
  const css = document.createElement('style');
  css.textContent = `.sp-hint{position:fixed;z-index:3;pointer-events:none;transform:translate(-50%,-100%);font:600 12px/1.25 system-ui,sans-serif;color:#2a1c10;background:rgba(255,226,160,.94);border-radius:10px;padding:5px 9px;white-space:nowrap;box-shadow:0 1px 5px rgba(0,0,0,.4);text-align:center;transition:opacity .15s}
.sp-hint.off{background:rgba(220,210,195,.9);color:#4a3f35}.sp-hint.far{opacity:.62}.sp-hint small{display:block;font-weight:500;font-size:11px;opacity:.8}
.sp-slots{display:flex;flex-wrap:wrap;max-width:118px;gap:3px;justify-content:center;margin:4px auto 0}.sp-slots i{width:11px;height:11px;border-radius:50%;border:1.5px solid #8a5a14;background:transparent;display:block}.sp-slots i.on{background:radial-gradient(circle at 35% 35%,#fff3b0,#f0a820 60%,#b06a08);border-color:#b06a08}
.sp-hint.coins{background:none;box-shadow:none;padding:0;transform:translate(-50%,calc(-100% - 24px))}.sp-hint.coins .sp-slots{max-width:150px;gap:4px;margin:0 auto}
.sp-hint.coins .sp-slots i{width:13px;height:13px;border:2px solid rgba(255,244,205,.96);background:rgba(30,20,10,.22);box-shadow:0 0 0 1px rgba(40,25,10,.55),0 1px 3px rgba(0,0,0,.45)}
.sp-hint.coins .sp-slots i.on{background:radial-gradient(circle at 35% 35%,#fff3b0,#f0a820 60%,#b06a08);border-color:#ffe08a}
.sp-ico{position:fixed;z-index:3;pointer-events:none;transform:translate(-50%,-100%);width:30px;height:30px;border-radius:50%;background:rgba(255,236,190,.88);box-shadow:0 1px 4px rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;opacity:.55;transition:opacity .2s,transform .2s}
.eco-tag.sp-mute{display:none!important}.sp-ico.rack{transform:translate(-50%,calc(-100% - 46px))}.sp-ico.on{opacity:1;transform:translate(-50%,-100%) scale(1.18)}.sp-ico.rack.on{transform:translate(-50%,calc(-100% - 46px)) scale(1.18)}.sp-ico svg{width:20px;height:20px;fill:none;stroke:#3a2410;stroke-width:2.1;stroke-linecap:round;stroke-linejoin:round}
.sp-purse{position:fixed;z-index:3;pointer-events:none;transform:translate(-50%,-100%);font:700 12px/1 system-ui,sans-serif;color:#2a1c10;background:rgba(255,236,170,.92);border-radius:999px;padding:3px 8px;box-shadow:0 1px 4px rgba(0,0,0,.35)}
.sp-purse b{display:block;height:3px;margin-top:3px;border-radius:2px;background:#5fc4ff}.sp-purse.sp-run{width:30px;padding:1px;background:rgba(20,14,8,.45);box-shadow:none}.sp-purse.sp-run b{margin-top:0;height:3px}
.sp-lose{position:fixed;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;background:rgba(8,6,10,.6);backdrop-filter:blur(3px)}
.sp-lose>div{background:var(--panel,rgba(28,20,14,.9));border:1px solid var(--line,rgba(243,234,217,.2));border-radius:16px;padding:22px 26px;max-width:330px;text-align:center;color:var(--ink,#f3ead9)}
.sp-lose h2{margin:0 0 8px;font-size:22px}.sp-lose p{margin:0 0 16px;font-size:14px;opacity:.85}.sp-lose button{font:inherit;font-size:15px;padding:10px 18px;border-radius:10px;border:1px solid rgba(243,234,217,.25);background:rgba(255,190,110,.18);color:inherit;cursor:pointer;min-height:44px}
.sp-out{position:fixed;inset:0;z-index:2;pointer-events:none;background:radial-gradient(ellipse at center,rgba(0,0,0,.25),rgba(0,0,0,.7));transition:opacity 1s}`;
  document.head.appendChild(css);
  const hintEl = document.createElement('div'); hintEl.className = 'hud sp-hint'; hintEl.hidden = true; document.body.appendChild(hintEl);
  const PURSE_NUM = false;
  const purseEl = document.createElement('div'); purseEl.className = 'hud sp-purse'; purseEl.hidden = true; document.body.appendChild(purseEl);
  const outEl = document.createElement('div'); outEl.className = 'sp-out'; outEl.hidden = true; document.body.appendChild(outEl);
  const _p = new THREE.Vector3();
  function screen(x, y, z) { _p.set(x, y, z).project(camera); if (_p.z > 1 || Math.abs(_p.x) > 1.1 || Math.abs(_p.y) > 1.1) return null; return [(_p.x + 1) / 2 * innerWidth, (1 - _p.y) / 2 * innerHeight]; }
  let hintHtml = '', purseTxt = '';
  const hintText = () => { if (!cur) return ''; const name = cur.name ? NAMES.land + ': ' + cur.name : NAMES[cur.type] || cur.type; return payable(cur.why) ? name + ' - ' + cur.cost : name + ': ' + (WHY[cur.why] || cur.why); };
  // значки над постройками, где покупают предметы (правка Лёши 12:11, п. 2): кузня - наковальня, плотницкая - молот, над каждой
  // стойкой - её предмет. Тусклые; у места, с которым дух взаимодействует, - ярче и крупнее. Рисунки - простые линии SVG
  const ICON = {
    anvil: '<path d="M3 8h13c0 2.5 2.5 3.6 5 3.6M3 8c0 2.6 2.6 4.2 6 4.2l-1 3.3H6V19h12v-3.5h-2l-1-3.3"/>',
    hammer: '<path d="M5 20l9-9"/><path d="M10 5.5l4-2.5 6 6-2.5 4z"/>',
    bow: '<path d="M7 3c9 3 9 15 0 18"/><path d="M7 3v18"/><path d="M3 12h17l-2.5-2.5M20 12l-2.5 2.5"/>',
    spear: '<path d="M4 20L16 8"/><path d="M14 6l7-3-3 7z"/>',
    saw: '<path d="M3 9h13l4 3-4 3H3z"/><path d="M5 15l1.5 2 1.5-2 1.5 2 1.5-2 1.5 2 1.5-2"/>',
    net: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4v16M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    scythe: '<path d="M7 21L13 4"/><path d="M13 4c4 0 7 2 8 6-3-2-5-2.5-8-2.5"/>',
    sling: '<path d="M12 21v-9M12 12L7 4M12 12l5-8"/><path d="M7 4c2 2 8 2 10 0"/>',
  };
  ICON.nohome = '<path d="M4 11l8-6.5 8 6.5M6.5 9.5V19h11V9.5"/><path d="M3.5 3.5l17 17" stroke="#b8321e" stroke-width="2.6"/>';   // дом, перечёркнутый красным
  const TOOL_ICON = { bow: 'bow', spear: 'spear', hammer: 'hammer', saw: 'saw', net: 'net', scythe: 'scythe', sling: 'sling' };
  // 27.11 UI: значок над кружками оплаты - что купится (отзыв игрока 27.11 17:59: "непонятно заранее, что построится в кругу").
  // Значок в той же плашке, что кружки (hintEl): виден и пропадает вместе с ними. Постройка - крыша над знаком её дела
  // (плотницкая - молот, лачуга лучника - лук, лесопилка - пила, рыбацкий навес - рыба), инструмент - сам инструмент,
  // остальное - свой рисунок. SLOT_ICONS = false - как было: только кружки
  const SLOT_ICONS = true;
  const GLYPH = {
    house: '<path d="M4 11l8-6.5 8 6.5M6.5 9.3V19.5h11V9.3"/><path d="M10.3 19.5V15h3.4v4.5"/>',
    fish: '<path d="M3 12c3.2-4.2 8.4-5 12.3-1.8L20 7v10l-4.7-3.2C11.4 17 6.2 16.2 3 12z"/><path d="M7.6 11.2v.1"/>',
    wheat: '<path d="M12 21.5V7"/><path d="M12 7.5C10 6.6 9.2 4.8 9.4 2.8c1.9.8 2.7 2.6 2.6 4.7zM12 7.5c2-.9 2.8-2.7 2.6-4.7-1.9.8-2.7 2.6-2.6 4.7z"/><path d="M12 12.5c-2.2-.6-3.6-2.2-4-4.4 2.2.4 3.6 2 4 4.4zM12 12.5c2.2-.6 3.6-2.2 4-4.4-2.2.4-3.6 2-4 4.4z"/><path d="M12 17.5c-2.2-.6-3.6-2.2-4-4.4 2.2.4 3.6 2 4 4.4zM12 17.5c2.2-.6 3.6-2.2 4-4.4-2.2.4-3.6 2-4 4.4z"/>',
    mill: '<path d="M9.5 21.5l1.2-9h2.6l1.2 9z"/><path d="M12 10.5L5.5 4M12 10.5L18.5 4M12 10.5l6.5 6.5M12 10.5l-6.5 6.5"/>',
    up: '<path d="M12 20.5V5"/><path d="M5.5 11.5L12 5l6.5 6.5"/>',
    tower: '<path d="M7.5 21.5L9 10h6l1.5 11.5"/><path d="M6.5 10h11V4.5h-2.2v2h-2.2v-2h-2.2v2H8.7v-2H6.5z"/><path d="M12 14.5v3"/>',
    rocks: '<path d="M2.5 20.5l2.8-6.3 4.4-2.7 4.6 1.6 3.4 3.6.8 3.8z"/><path d="M14 3.5l6.5 6.5M18.2 5.8l-5.6 5.6"/>',
    boat: '<path d="M2.5 13.5h19l-3.2 6.5H5.7z"/><path d="M12 13.5V3.5l6 7.5h-6"/>',
    person: '<circle cx="12" cy="7" r="3.3"/><path d="M5 21c0-4.1 3.1-7.2 7-7.2s7 3.1 7 7.2"/>',
    deer: '<path d="M9.3 12.5C6.4 10.6 5.3 7.6 5.6 3.6M5.6 7.8L3.2 6.3M5.9 5.6l2.1-2.2M14.7 12.5c2.9-1.9 4-4.9 3.7-8.9M18.4 7.8l2.4-1.5M18.1 5.6L16 3.4"/><path d="M8.8 11.5h6.4l-1 5.4-2.2 3.6-2.2-3.6z"/>',
    fence: '<path d="M5 21V8.5l1.75-3 1.75 3V21M10.25 21V8.5l1.75-3 1.75 3V21M15.5 21V8.5l1.75-3 1.75 3V21"/><path d="M3 12.5h18M3 17h18"/>',
    sword: '<path d="M20.5 3.5l-.7 3.3-9.3 9.3-2.6-2.6 9.3-9.3z"/><path d="M6.2 11.8l6 6M9.2 14.8L4 20"/>',
    land: '<path d="M2.5 18.5c2.2 0 2.2-1.6 4.7-1.6s2.5 1.6 4.8 1.6 2.5-1.6 4.8-1.6 2.5 1.6 4.7 1.6"/><path d="M12 14V4M7.8 8.2L12 4l4.2 4.2"/>',
  };
  const inRoof = (gl) => '<path d="M2.5 10L12 3.2 21.5 10"/><g transform="translate(5.6 9.6) scale(.53)" stroke-width="3.9">' + gl + '</g>';
  const SLOT_ICON = {
    house: GLYPH.house, carpentry: inRoof(ICON.hammer), smithy: inRoof(ICON.bow), sawmill: inRoof(ICON.saw), oakmill: inRoof(ICON.saw), fishery: inRoof(GLYPH.fish),
    field: GLYPH.wheat, mill: GLYPH.mill, fieldup: GLYPH.mill, upgrade: GLYPH.up, stand: GLYPH.tower, clear: GLYPH.rocks, wreck: GLYPH.boat,
    hammer: ICON.hammer, saw: ICON.saw, net: ICON.net, scythe: ICON.scythe, bow: ICON.bow, spear: ICON.spear, sling: ICON.sling,
    hire: GLYPH.person, possess: GLYPH.deer, gate: GLYPH.fence, repair: GLYPH.fence, tower: GLYPH.tower, raid: GLYPH.sword, land: GLYPH.land,
  };
  const slotIcon = (pl) => (SLOT_ICONS && SLOT_ICON[pl.type] ? '<span class="sp-what" data-ico="' + pl.type + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + SLOT_ICON[pl.type] + '</svg></span>' : '');
  // 27.11 UI: дань (отзыв игрока 27.11 17:59: "непонятно, как собирать дань"). Как было: груз на поддоне у постройки, монеты в
  // куче у костра, шары у алтаря; забирает дух, подойдя на takeR (1.5) - игроку это не видно. Теперь над каждым местом с данью
  // (склад постройки добычи, куча у костра, алтарь) - пульсирующая монетка с числом очков (кошелёк полон - тусклая, без
  // пульса), видна с 16 ед. от духа. Один раз за партию, когда дух в 4.5 ед. от склада с данью, - подсказка "Подойди -
  // заберёшь дань" (память браузера, ключ TRIB_KEY; ?new и "Начать заново" стирают - main.js FRESH_KEYS); если шаг онбординга
  // "дань" уже на экране (onboard.js кладёт dbg.onbStep), подсказку не дублируем. TRIBUTE_HINT = false - как было
  const TRIBUTE_HINT = true, TRIB_KEY = 'island-hint-tribute', TRIB_R = 16, TRIB_TOAST_R = 4.5;
  { const c3 = document.createElement('style');
    c3.textContent = `.sp-what{display:flex;width:26px;height:26px;margin:0 auto 4px;border-radius:50%;background:rgba(255,236,190,.95);box-shadow:0 1px 4px rgba(0,0,0,.45),0 0 0 1.5px rgba(138,90,20,.75);align-items:center;justify-content:center}
.sp-what svg{width:19px;height:19px;fill:none;stroke:#3a2410;stroke-width:2.1;stroke-linecap:round;stroke-linejoin:round}
.sp-trib{position:fixed;z-index:3;pointer-events:none;transform:translate(-50%,-100%)}
.sp-trib>span{display:flex;align-items:center;gap:3px;padding:3px 7px 3px 3px;border-radius:999px;background:rgba(40,26,12,.8);box-shadow:0 0 0 1px rgba(255,214,120,.6),0 0 12px rgba(255,190,70,.75);font:700 12px/1 system-ui,sans-serif;color:#ffe6a6;animation:sp-trib 1.1s ease-in-out infinite}
.sp-trib i{width:15px;height:15px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff3c4,#f2b33d 60%,#b9791a);box-shadow:0 0 8px rgba(242,179,61,.9)}
.sp-trib.full>span{animation:none;opacity:.6;box-shadow:0 0 0 1px rgba(255,214,120,.3)}
@keyframes sp-trib{50%{transform:scale(1.15) translateY(-3px);box-shadow:0 0 0 1px rgba(255,214,120,.85),0 0 20px rgba(255,200,80,.95)}}
.sp-trib.brim>span{position:relative;padding:4px 9px 4px 4px;font-size:14px;color:#fff4d0;background:rgba(70,22,8,.88);box-shadow:0 0 0 2px #ff7a2e,0 0 16px rgba(255,110,40,.9);animation:sp-brim .9s ease-in-out infinite}
.sp-trib.brim i{width:19px;height:19px;background:radial-gradient(circle at 35% 30%,#fffbe6,#ffc93d 55%,#d0801a);box-shadow:0 0 0 2px #fff0b8,0 0 12px rgba(255,200,60,1)}
.sp-trib.brim>span::after{content:'!';position:absolute;top:-8px;right:-8px;width:16px;height:16px;border-radius:50%;background:#ff5a1f;color:#fff;font:900 12px/16px system-ui,sans-serif;text-align:center;box-shadow:0 0 0 1.5px #fff2d6,0 1px 3px rgba(0,0,0,.5)}
.sp-trib.brim.full>span{animation:none;opacity:.75}
@keyframes sp-brim{0%,100%{transform:translateY(0)}40%{transform:translateY(-7px) scale(1.08)}60%{transform:translateY(-5px) scale(1.06)}}
@media (prefers-reduced-motion: reduce){.sp-trib>span,.sp-trib.brim>span{animation:none}}`;
    document.head.appendChild(c3); }
  const tribPool = Array.from({ length: 8 }, () => { const e = document.createElement('div'); e.className = 'hud sp-trib'; e.hidden = true; document.body.appendChild(e); return { e, t: '' }; });
  let tribs = [], tribT = 0, tribSeen = false;
  try { tribSeen = !!localStorage.getItem(TRIB_KEY); } catch (err) { /* нет памяти */ }
  // 28.11 охота-истукан (FULL_HINT): склад постройки добычи полон - над ним другая отметка: монетка крупнее и ярче, оранжевое
  // кольцо, "!" в углу, подпрыгивает; видна дальше обычной (FULL_R). Полон - это: лесопилки (econ-rules.js spiritStop) встали -
  // работник ждёт, пока дух заберёт дань; у прочих (навес, поле, мельница, засидка) дань дошла до предела SPIRIT.store - новая
  // падает очками на землю у склада (не пропадает, лежит; ночью её может унести чудик). Так же - стопка над истуканом (предел
  // store.fire; полна - дети не несут, лишнее от охотника падает у истукана). Тост - один раз за партию для построек и один для
  // истукана (память браузера FULL_KEY; ?new и "Начать заново" стирают - main.js FRESH_KEYS). FULL_HINT = false - как было
  const FULL_HINT = true, FULL_KEY = 'island-hint-full', FULL_R = 30;
  const stopOf = (s) => (s.b && E.RULES.spiritStop && E.RULES.spiritStop[s.b.type]) || 0;
  const brimOf = (s) => FULL_HINT && P.brim(s, stopOf(s), s.b ? s.b.store : 0);
  let fullSeen = {}; try { fullSeen = JSON.parse(localStorage.getItem(FULL_KEY) || '{}') || {}; } catch (err) { fullSeen = {}; }
  function fullToast() {   // раз в 0.5 с: первое заполнение за партию - тост
    if (!FULL_HINT || !born || !sp.alive || sp.out) return;
    const b = !fullSeen.b && [...bsrc.values()].find((s) => brimOf(s)), f = !fullSeen.idol && brimOf(fireSrc);
    if (b) { fullSeen.b = 1; econ.toast(stopOf(b) ? '창고가 가득 찼어요 - 일이 멈춘 동안 공물을 받으세요' : '창고가 가득 찼어요 - 받지 않으면 새 공물이 땅에 떨어집니다', 5); }
    else if (f) { fullSeen.idol = 1; econ.toast(IDOL_PILE ? '우상에 점이 가득해요 - 받지 않으면 새 점이 땅에 떨어집니다' : '모닥불 더미가 가득 찼어요 - 받지 않으면 새 점이 땅에 떨어집니다', 5); }
    else return;
    try { localStorage.setItem(FULL_KEY, JSON.stringify(fullSeen)); } catch (err) { /* нет памяти */ }
  }
  function tribList() {   // раз в 0.5 с: места с данью у духа
    const out = [], add = (s, y) => { if (s.n > 0) { const d = hyp(s.x - sp.x, s.z - sp.z), brim = brimOf(s); if (d < (brim ? FULL_R : TRIB_R)) out.push({ s, key: s.key, x: s.x, z: s.z, y, d, o: brim ? d * 0.5 : d, b: s.key[0] === 'b', brim }); } };   // o - очередь: полные вперёд
    for (const s of bsrc.values()) add(s, 1.25);
    add(fireSrc, IDOL_PILE ? idolTop() - Math.max(height(fireSrc.x, fireSrc.z), 0) + 0.45 : 0.8); add(totemSrc, 1.3);   // 28.11 охота-истукан: над стопкой над истуканом
    return out.sort((a, b) => a.o - b.o).slice(0, tribPool.length);
  }
  function tribStep(dt, farCam) {
    const live = TRIBUTE_HINT && born && sp.alive && !sp.out;
    tribT -= dt; if (tribT <= 0) { tribT = 0.5; tribs = live ? tribList() : []; if (live) fullToast();   // 28.11 охота-истукан: FULL_HINT
      // подсказка один раз: дух близко к складу с данью, но ещё не забирает
      if (live && !tribSeen && P.room(sp) > 0) { const q = tribs.find((s) => s.b && s.d < TRIB_TOAST_R && s.d > SPIRIT.takeR);
        if (q && dbg.onbStep !== 'tribute') { econ.toast('다가가서 공물을 받으세요', 5); tribSeen = true; try { localStorage.setItem(TRIB_KEY, '1'); } catch (err) { /* нет памяти */ } } }
      if (dbg.tribB > 0 && !tribSeen) { tribSeen = true; try { localStorage.setItem(TRIB_KEY, '1'); } catch (err) { /* нет памяти */ } } }   // уже забирал дань - не учим
    const full = P.room(sp) <= 0;
    tribPool.forEach((p, i) => {
      const q = live && !farCam && tribs[i] && tribs[i].s.n > 0 ? tribs[i] : null, at = q ? screen(q.x, Math.max(height(q.x, q.z), 0) + q.y, q.z) : null;   // число - живое: дух забирает по очку
      p.e.hidden = !at; if (!at) return;
      const t = String(q.s.n); if (p.t !== t) { p.t = t; p.e.innerHTML = '<span><i></i>' + t + '</span>'; }
      p.e.classList.toggle('full', full); p.e.classList.toggle('brim', !!q.brim); p.e.style.left = at[0].toFixed(1) + 'px'; p.e.style.top = at[1].toFixed(1) + 'px';
    });
  }
  // 27.11 UI (правка Лёши 18:16: "не убирать подсказки про то, как ходить, пока юзер не научится ходить"). Как было: после
  // рождения духа тост "WASD - 이동, Shift - 달리기, 스페이스 - 지불" (телефон - "조이스틱 - 이동, 터치 - 지불") на 6 с,
  // другой тост его сбивал. Теперь своя плашка внизу (над тостами), держится, пока игрок не научится, по частям:
  // "идти" - пока не прошёл духом 6 ед. своим вводом (клавиши, джойстик; автопилот не в счёт), "бег" - пока не пробежал
  // своим вводом (Shift, двойное нажатие, джойстик до края) 0.5 с, "платить" - пока первый раз не заплатил у места.
  // Выученное помнит браузер (MOVE_KEY): это про игрока, а не про партию - ?new и "Начать заново" не стирают. Без таймера.
  // MOVE_HINT_LEARN = false - как было: тост на 6 с
  const MOVE_HINT_LEARN = true, MOVE_KEY = 'island-hint-move', MOVE_DIST = 6, MOVE_RUN_S = 0.5;
  let learn = { walk: 0, run: 0, pay: 0, d: 0, rt: 0 };
  try { Object.assign(learn, JSON.parse(localStorage.getItem(MOVE_KEY) || '{}') || {}); } catch (err) { /* нет памяти */ }
  const learnSave = () => { try { localStorage.setItem(MOVE_KEY, JSON.stringify({ walk: learn.walk, run: learn.run, pay: learn.pay })); } catch (err) { /* нет памяти */ } };
  function learnMove(d, ran, dt) {   // кадр хода своим вводом: d - пройдено, ran - бежал
    if (!MOVE_HINT_LEARN) return;
    if (!learn.walk) { learn.d += d; if (learn.d >= MOVE_DIST) { learn.walk = 1; learnSave(); } }
    if (!learn.run && ran) { learn.rt += dt; if (learn.rt >= MOVE_RUN_S) { learn.run = 1; learnSave(); } }
  }
  function learnPay() { if (MOVE_HINT_LEARN && !learn.pay) { learn.pay = 1; learnSave(); } }
  { const c4 = document.createElement('style');
    c4.textContent = `.sp-move{left:50%;bottom:calc(var(--sb,16px) + 108px);transform:translateX(-50%);width:max-content;z-index:4;background:var(--panel,rgba(28,20,14,.8));border:1px solid var(--line,rgba(243,234,217,.18));border-radius:999px;padding:8px 14px;font-size:13px;color:var(--ink,#f3ead9);backdrop-filter:blur(10px);pointer-events:none;white-space:nowrap;max-width:calc(100% - 32px)}
.sp-move b{font-weight:700;color:var(--accent,#f2b33d)}
@media (orientation: portrait){.touch .sp-move{bottom:calc(var(--mi-top, 180px) + 60px);white-space:normal;text-align:center;border-radius:14px}}
@media (orientation: landscape) and (max-height: 500px){.touch .sp-move{bottom:calc(var(--sb,16px) + 110px);left:calc(50% + 50px);max-width:calc(100% - 300px);white-space:normal;text-align:center;border-radius:14px}}`;
    document.head.appendChild(c4); }
  const moveEl = document.createElement('div'); moveEl.className = 'hud sp-move'; moveEl.hidden = true; moveEl.setAttribute('role', 'status'); document.body.appendChild(moveEl);
  let moveTxt = '';
  function moveHintStep(dt) {
    // 27.11 ревью 9: не каждый кадр - раз в 0.2 с игры (два matchMedia и чтение размеров тоста и плашки заставляли
    // пересчитывать раскладку страницы каждый кадр, пока виден тост)
    moveAt -= dt; if (moveAt > 0) return; moveAt = 0.2;
    const touch = touchDevice(), parts = [];
    if (MOVE_HINT_LEARN && born && sp.alive && !sp.out) {
      if (!learn.walk) parts.push(touch ? '<b>조이스틱</b> - 이동' : '<b>WASD</b> - 이동');
      if (!learn.run) parts.push(touch ? '끝까지 - <b>달리기</b>' : '<b>Shift</b> - 달리기');
      if (!learn.pay) parts.push(touch ? '장소에서 <b>손가락을 누른 채</b> - 지불' : '장소에서 <b>스페이스를 누른 채</b> - 지불');
    }
    const t = parts.join(', ');
    if (t !== moveTxt) { moveTxt = t; moveEl.innerHTML = t; moveEl.hidden = !t; }
    // тост (econ.toast) в несколько строк дорастает до плашки - плашка встаёт над ним
    let bt = '';
    if (t && toastEl && !toastEl.hidden) { const r = toastEl.getBoundingClientRect(), m = moveEl.getBoundingClientRect(); if (!moveBt) moveBase = m.bottom;   // своё место (без сдвига) - иначе сдвиг качался бы
      if (r.height > 0 && r.left < m.right && m.left < r.right && moveBase > r.top - 6) bt = (innerHeight - r.top + 8).toFixed(0) + 'px'; }
    if (bt !== moveBt) { moveBt = bt; moveEl.style.bottom = bt; }
  }
  const toastEl = document.querySelector('.hud.eco-toast');   // econ.js создаёт его раньше духа
  let moveBt = '', moveBase = 0, moveAt = 0;   // 27.11 ревью 9: moveAt - через сколько обновить плашку
  const icoPool = Array.from({ length: 10 }, () => { const e = document.createElement('div'); e.className = 'hud sp-ico'; e.hidden = true; document.body.appendChild(e); return { e, ico: '' }; });
  let icons = [];
  const BLD_ICONS = false;
  function iconsList() {   // раз в 0.5 с (focusStep): готовые кузня и плотницкая, их стойки
    const out = [];
    // тест руками 3, п.4 (исполнитель В): над специальными зданиями и их стойками значков нет (BLD_ICONS = false);
    // значок "нет дома" над лагерем остаётся
    for (const b of BLD_ICONS ? ES.buildings : []) {
      if (b.state !== 'done') continue;
      if (b.type === 'smithy' || b.type === 'carpentry') out.push({ key: 'b' + b.id, x: b.x, z: b.z, y: 1.9, ico: b.type === 'smithy' ? 'anvil' : 'hammer' });
      if (!b.rack || !b.rackPos) continue;
      const tools = E.rackTools(b), ux = Math.cos(b.rot || 0), uz = -Math.sin(b.rot || 0);
      tools.forEach((tool, i) => { const o = tools.length > 1 ? (i - 0.5) * 0.9 : 0; if (TOOL_ICON[tool]) out.push({ key: 'rack' + b.id + ':' + tool, x: b.rackPos.x + ux * o, z: b.rackPos.z + uz * o, y: 1.15, rack: true, ico: TOOL_ICON[tool] }); });
    }
    // пункт 8 теста руками 2: мест в доме нет - над лагерем с бродягами значок "нет дома" (ярко - сразу после отказа)
    if (ES.phase === 'day' && E.freeBeds(ES) <= 0) for (const c of ES.camps) { const f = c.fire || c; if (ES.lands[c.key] && ES.people.some((p) => p.kind === 'tramp' && p.camp === c.id && p.task && p.task.type === 'camp')) out.push({ key: 'nohome' + c.id, x: f.x, z: f.z, y: 1.35, ico: 'nohome', hot: noHomeT > 0 }); }
    return out.map((q) => Object.assign(q, { d: hyp(q.x - sp.x, q.z - sp.z) })).filter((q) => q.d < (q.ico === 'nohome' ? 6 : 14)).sort((a, b) => a.d - b.d).slice(0, icoPool.length);
  }
  // места в домах (пункт 12 теста руками 2, шаг "дом"): над палаткой и готовыми домами рядом с духом - "жильцы/места",
  // нет мест - красным. Видно с 5 ед. от духа
  const bedPool = Array.from({ length: 6 }, () => { const e = document.createElement('div'); e.className = 'hud sp-beds'; e.hidden = true; document.body.appendChild(e); return { e, t: '' }; });
  { const c2 = document.createElement('style'); c2.textContent = '.sp-beds{position:fixed;z-index:3;pointer-events:none;transform:translate(-50%,-100%);font:700 12px/1 system-ui,sans-serif;color:#2a1c10;background:rgba(255,236,190,.92);border-radius:999px;padding:3px 7px;box-shadow:0 1px 4px rgba(0,0,0,.4)}.sp-beds.full{background:rgba(255,160,130,.95)}.sp-beds svg{width:12px;height:12px;vertical-align:-2px;margin-right:3px;fill:none;stroke:#3a2410;stroke-width:2.4}'; document.head.appendChild(c2); }
  function bedsStep() {
    const far = camera.position.distanceTo(controls.target) > 46, list = [];
    // тест руками 3, п.22 (исполнитель В): над домами плашек "жильцы/места" нет; только на шаге онбординга "дом"
    // (onboard.js ставит dbg.bedsAll) - над палаткой и домами рядом
    if (born && sp.alive && !far && dbg.bedsAll) for (const b of ES.buildings) { if (b.state !== 'done' || (b.type !== 'tent' && b.type !== 'house')) continue; const d = hyp(b.x - sp.x, b.z - sp.z); if (d < 5 || (dbg.bedsAll && d < 30)) list.push({ b, d }); }
    list.sort((a, c) => a.d - c.d);
    bedPool.forEach((p, i) => {
      const q = list[i], at = q ? screen(q.b.x, Math.max(height(q.b.x, q.b.z), 0) + (q.b.type === 'tent' ? 0.95 : 1.75), q.b.z) : null;
      p.e.hidden = !at; if (!at) return;
      const cap = E.capOf(q.b), n = ES.people.filter((pp) => pp.kind === 'peasant' && pp.home === q.b.id).length, t = n + '/' + cap;
      if (p.t !== t) { p.t = t; p.e.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 11l8-6.5 8 6.5M6.5 9.5V19h11V9.5"/></svg>' + t; p.e.classList.toggle('full', n >= cap); }
      p.e.style.left = at[0].toFixed(1) + 'px'; p.e.style.top = at[1].toFixed(1) + 'px';
    });
  }
  // подписи экономики "Купить: ..." над постройками и "Нанять - 1 вера" у лагерей (econ.js, файл Fable) - в режиме духа прячем:
  // покупку показывают значки и кружки, найм - брошенное очко. Остальные метки econ.js (предупреждения) остаются
  function muteTags() { for (const e of document.querySelectorAll('.eco-tag')) e.classList.toggle('sp-mute', /^(구매:|고용)/.test(e.textContent)); }
  function iconsStep(farCam) {
    icoPool.forEach((p, i) => {
      const q = !farCam && born && sp.alive ? icons[i] : null, at = q ? screen(q.x, Math.max(height(q.x, q.z), 0) + q.y, q.z) : null;
      p.e.hidden = !at; if (!at) return;
      if (p.ico !== q.ico) { p.ico = q.ico; p.e.innerHTML = '<svg viewBox="0 0 24 24">' + ICON[q.ico] + '</svg>'; }
      const on = (q.ico === 'nohome' && noHomeT > 0) || (!!fz && (fz.key === q.key || (q.key[0] === 'b' && fz.key.startsWith('rack' + q.key.slice(1) + ':'))));
      p.e.classList.toggle('on', on); p.e.classList.toggle('rack', !!q.rack); p.e.style.left = at[0].toFixed(1) + 'px'; p.e.style.top = at[1].toFixed(1) + 'px';
    });
  }
  function uiStep(dt) {
    noHomeT = Math.max(0, noHomeT - dt);
    bedsStep();
    // правка Лёши 12:11 (п. 2, 26), как в Kingdom: без названий и текста - дух в круге оплаты места, где можно потратить
    // очки, видит над местом пустые кружки по цене (внесённые - золотые). Нельзя (занято, ночь и т.п.) - ничего не видно.
    // Прежняя надпись ("Пробел: Плотницкая - 1", причины WHY) - в hintText(), для отладки (dbg.hint)
    let html = '', cls = 'coins';
    const hp = pend ? pend.pl : cur;   // пункт 18: пока покупка ждёт показа - кружки этого места, все золотые
    if (hp && sp.alive && !sp.out && (pend || (cur.d <= cur.r && payable(cur.why))) && hp.cost > 0) {
      const have = Math.max(0, P.paid(sp, hp.key) - (inFly.get(hp.key) || 0));
      html = slotIcon(hp) + '<span class="sp-slots">' + Array.from({ length: hp.cost }, (_, i) => '<i class="' + (i < have ? 'on' : '') + '"></i>').join('') + '</span>';   // 27.11 UI: значок покупки над кружками (SLOT_ICONS)
    }
    // П1 (тест руками 7): запертая онбордингом стойка (второй молот до двух луков) - вместо кружков короткая надпись над стойкой
    else if (cur && !pend && sp.alive && !sp.out && LOCK_TEXT[cur.why] && cur.d <= cur.r + 0.5) { html = LOCK_TEXT[cur.why]; cls = 'off'; }
    if (html !== hintHtml) { hintHtml = html; hintEl.innerHTML = html; }
    hintEl.className = 'hud sp-hint ' + cls;
    const farCam = camera.position.distanceTo(controls.target) > 46;
    const at = html && !farCam ? screen(hp.x, Math.max(height(hp.x, hp.z), 0) + 1.15, hp.z) : null;   // над цифрой кошелька (CSS: на 24 px выше)
    iconsStep(farCam);
    tribStep(dt, farCam);   // 27.11 UI: монетки над данью (TRIBUTE_HINT)
    moveHintStep(dt);   // 27.11 UI: подсказка управления, пока не выучено (MOVE_HINT_LEARN)
    hintEl.hidden = !at; if (at) { hintEl.style.left = at[0].toFixed(1) + 'px'; hintEl.style.top = at[1].toFixed(1) + 'px'; }
    // цифра над духом: при наборе и трате, у места, на бегу (полоса выносливости) и ночью
    shown = Math.max(0, shown - dt);
    const ST = RS().stamina, st = sp.stamina < ST - 0.01, vis = sp.alive && !sp.out && (shown > 0 || cur || st || ES.phase !== 'day');
    // пункт 18 теста руками 3: над духом чисел нет (было "16/40"), кошелёк - вверху справа. Осталась только полоса выносливости на бегу.
    // PURSE_NUM = true - как было
    const txt = vis && (PURSE_NUM || st) ? (PURSE_NUM ? F.n + '/' + sp.max : '') + (st ? '|' + (sp.stamina / ST).toFixed(2) + (sp.tired ? 't' : '') : '') : '';
    if (txt !== purseTxt) { purseTxt = txt; if (txt) { const [a, b] = txt.split('|'); purseEl.classList.toggle('sp-run', !a); purseEl.innerHTML = a + (b ? '<b style="width:' + (parseFloat(b) * 100).toFixed(0) + '%;background:' + (b.endsWith('t') ? '#ff8a6a' : '#5fc4ff') + '"></b>' : ''); } }
    const pa = txt && !farCam ? screen(sp.x, Math.max(height(sp.x, sp.z), 0) + (purseEl.classList.contains('sp-run') ? 0.95 : 1.15), sp.z) : null;   // полоса бега - ниже
    purseEl.hidden = !pa; if (pa) { purseEl.style.left = pa[0].toFixed(1) + 'px'; purseEl.style.top = pa[1].toFixed(1) + 'px'; }
    outEl.hidden = !sp.out;
  }

  // ---------------------------------------------------------------- удар, погасший дух, проигрыш (Д26-Д28)
  const loseEl = document.createElement('div'); loseEl.className = 'hud sp-lose'; loseEl.hidden = true; loseEl.setAttribute('role', 'alertdialog');
  loseEl.innerHTML = '<div><h2>영혼이 파괴되었습니다</h2><p></p><button type="button">다시 시작</button></div>'; document.body.appendChild(loseEl);
  loseEl.querySelector('button').addEventListener('click', () => { if (ctx.restartGame) ctx.restartGame(); else location.reload(); });
  let deadT = -1, flash = 0;
  function onHit(w) {
    if (sacred && sp.alive && !sp.out && sacred.lethal(w)) { dbg.hits++; flash = 1; return; }   // олень Древа принял смертельный удар (Д38)
    const night = SG.night || 1, r = P.hit(sp, time, { knock: P.knockOf(night, !!(w && w.big)), mercy: night <= SPIRIT.mercyNights }); dbg.hits++;
    if (r === 'miss') return;
    flash = 1; if (w && w.x !== undefined) audio.at('chudikAttack', w.x, w.z); audio.at('spiritHit', sp.x, sp.z); for (let i = 0; i < 10; i++) fx.spark(sp.x, Math.max(height(sp.x, sp.z), 0) + 0.6, sp.z, 3.2, 0.6, 0.3);
    if (r === 'out') { dbg.outs++; audio.at('spiritOut', sp.x, sp.z); econ.toast('영혼이 새벽까지 꺼졌어요: 빈 지갑에 맞았습니다. 둘째 밤부터는 이런 타격이 영혼을 파괴합니다', 6); for (const k of Object.keys(sp.slots)) { const at = slotAt.get(k) || sp; spill(at.x, at.z, P.forfeit(sp, k)); } return; }
    if (r === 'dead') { deadT = 0; SG.lost = true; SG.lostBy = 'spirit'; dbg.deadAt = { day: ES.day, night: SG.night, t: Math.round(ES.dayT) }; for (let i = 0; i < 40; i++) fx.spark(sp.x, Math.max(height(sp.x, sp.z), 0) + 0.6, sp.z, 2, 2.4, 3); audio.at('spiritDeath', sp.x, sp.z); return; }
    shown = 2.5; dbg.lost += r.dropped; if (r.dropped > 0) audio.at('coinsLost', sp.x, sp.z, r.dropped); spill(sp.x, sp.z, r.dropped, { r0: 0.3, r1: SPIRIT.scatter, from: sp, noPick: SPIRIT.knockNoPick });   // выбитое: сперва шанс чудику
  }
  function loseStep(dt) {
    if (deadT < 0) return; deadT += dt;
    const k = Math.max(0, 1 - deadT / 1.2); g.scale.setScalar(1.2 * (k + 0.001)); glowMat.opacity = 0.4 * k;
    if (deadT > 1.3 && loseEl.hidden) { loseEl.querySelector('p').textContent = '밤 ' + SG.night + '. 괴물들이 영혼의 점을 모두 빼앗고 파괴했습니다. 마을에는 신이 없습니다.'; loseEl.hidden = false; }
  }
  // плашка знаков под полуциферблатом (правка Лёши 12:11, п. 28): в режиме духа не показываем "Знаки: ..." и "Месть: ..." -
  // стороны видны красными стрелками у ворот и слышны рогом. Плашку ведёт siege.js (файл Fable) - прячем её, когда в ней
  // текст знаков; ночные и утренние строки остаются. Лучше перенести в siege.js условием (ctx.spirit)
  { const plate = document.querySelector('.hud.siege');
    if (plate && typeof MutationObserver !== 'undefined') { const hide = () => { if (!plate.hidden && /^(표지|보복):/.test(plate.textContent)) plate.hidden = true; }; new MutationObserver(hide).observe(plate, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); hide(); } }
  // колокол (Д28): кошелёк почти пуст - предупреждение в тексте колокола
  { const bt = ctx.bellText; ctx.bellText = () => (bt ? (typeof bt === 'function' ? bt() : bt) : '종! 모두 모닥불로') + (F.n < SPIRIT.lowWarn ? '. 지갑이 거의 비었어요: 빈 지갑에 맞으면 ' + ((SG.night + 1) <= SPIRIT.mercyNights ? '영혼이 아침까지 꺼집니다' : '영혼이 파괴됩니다') : ''); }

  // ---------------------------------------------------------------- подсветка мест (бриф 26.11 08:14)
  // Все места трат тусклые. Одно место - текущее (cur: ближнее, в чьём круге оплаты стоит дух) - ярче, пока дух в его круге
  // оплаты, и ещё ярче, пока идёт оплата (каждое очко - вспышка). Так видно, куда уйдёт пробел. Ночью тусклые тише, а
  // подсветка текущего - светящееся кольцо (без освещения) поверх знака, поэтому видна и в темноте.
  // - кружки мест и башен (siege.js, plot-rings.js) - через RING_FOCUS; знак Древа - sacred.focus;
  // - у стоек, палатки, логов и берегов подъёма кружков на земле не было - тусклое кольцо рисуем здесь (пул сеток);
  // - ворота частокола: место - точка кольца у духа, тусклого знака нет (видны колышки участка), только подсветка
  const FOCUS = { dim: 0.22, dimNight: 0.14, near: 0.75, pay: 1, ownDim: 0.3, ownDimNight: 0.16, glowNear: 0.5, glowPay: 0.85, glowOff: 0.28 };
  const OWN_R = { upgrade: 0.95, raid: 0.75, land: 0.75, gate: 0.6, repair: 0.6 };   // радиус своего кольца по виду места; стойки - 0.3
  const ownR = (pl) => (pl.key.startsWith('rack') ? 0.3 : OWN_R[pl.type] || 0.6);
  const hasRing = (pl) => pl.key.startsWith('plot') || pl.key.startsWith('tower');
  // тест руками 3: п. 17 - у построенных построек (стойки инструмента, улучшение палатки) тусклых кругов нет, круг виден,
  // только когда дух у места и над ним кружки оплаты (glowRing); п. 20 - кругов подъёма земли на суше нет, место подъёма -
  // бурление на воде (water.js). OWN_OFF_ON = false - как было
  const OWN_OFF_ON = true, OWN_OFF = (pl) => OWN_OFF_ON && (pl.key.startsWith('rack') || pl.type === 'upgrade' || pl.type === 'fieldup' || pl.type === 'land' || (!RAID_DIM && pl.type === 'raid'));
  const RAID_DIM = false;   // П10 (тест руками 5): у логова нет постоянного тусклого кольца - только подсветка при подходе духа; true - как было
  // кольцо на земле, лежит по рельефу: середина (заливка), мягкий край, полоса, мягкий край; альфа - в цвете вершин
  function drapedRing(color, opacity, additive, band = 0.035, fade = 0.05, fill = 0.07) {
    const N = 40, rows = [[0, fill * 0.2], [-band - fade, fill], [-band, 1], [band, 1], [band + fade, 0]];
    const pos = new Float32Array((1 + N * 4) * 3), col = new Float32Array((1 + N * 4) * 4), idx = [];
    for (let j = 0; j < rows.length; j++) for (let i = 0; i < (j ? N : 1); i++) { const v = j ? 1 + (j - 1) * N + i : 0; col.set([1, 1, 1, rows[j][1]], v * 4); }
    for (let i = 0; i < N; i++) idx.push(0, 1 + (i + 1) % N, 1 + i);
    for (let j = 1; j < rows.length - 1; j++) for (let i = 0; i < N; i++) { const i2 = (i + 1) % N, a0 = 1 + (j - 1) * N, a1 = 1 + j * N; idx.push(a0 + i, a0 + i2, a1 + i, a0 + i2, a1 + i2, a1 + i); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 4)); geo.setIndex(idx);
    const mat = new THREE.MeshBasicMaterial({ color, vertexColors: true, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    const mesh = new THREE.Mesh(geo, mat); mesh.renderOrder = 6; mesh.frustumCulled = false; mesh.visible = false; world.add(mesh);
    let at = '';
    function place(x, z, r) {
      const k = x.toFixed(2) + ',' + z.toFixed(2) + ',' + r.toFixed(2); if (k === at) return; at = k;
      for (let j = 0; j < rows.length; j++) for (let i = 0; i < (j ? N : 1); i++) { const v = j ? 1 + (j - 1) * N + i : 0, a = i / N * TAU, rr = j ? r + rows[j][0] : 0, px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr; pos[v * 3] = px; pos[v * 3 + 1] = Math.max(height(px, pz), 0) + 0.06; pos[v * 3 + 2] = pz; }
      geo.attributes.position.needsUpdate = true;
    }
    return { mesh, mat, place };
  }
  const glowRing = drapedRing(hdr(1.7, 1.25, 0.55), 0, true, 0.05, 0.09, 0.08);   // подсветка текущего места: тёплый свет
  const ownPool = Array.from({ length: 14 }, () => drapedRing(hdr(1.0, 0.93, 0.76), 0, false));   // тусклые знаки мест без кружков
  let ringList = null, allPl = [], allT = 0, focusK = 0, payPulse = 0, fz = null, fLvl = 0;
  const ringOf = (pl) => { if (!ringList) { try { ringList = siege.dbg.rings().list; } catch (err) { ringList = []; } } let b = null, bd = 0.6; for (const q of ringList) { const d = hyp(q.x - pl.x, q.z - pl.z); if (d < bd) { bd = d; b = q; } } return b; };
  // кружки siege.js: видимые (want > 0) - тусклые, текущий - ярче
  RING_FOCUS.fn = (p, i, want) => {
    if (!want || (p.kind === 'stand' && !DEER_STAND)) return 0;   // п. 13: кружка засидки нет
    if (fz && hasRing(fz) && hyp(p.x - fz.x, p.z - fz.z) < 0.6) return fLvl === 2 ? FOCUS.pay : FOCUS.near;
    return Math.min(want, ES.phase !== 'day' ? FOCUS.dimNight : FOCUS.dim);
  };
  function focusStep(dt) {
    const night = ES.phase !== 'day', live = born && sp.alive && !sp.out;
    // текущее место - только в круге оплаты; платит - пробел держат у него (spirit-rules.js pressStep: press.place)
    fz = live && cur && cur.d <= cur.r ? cur : null;
    fLvl = !fz ? 0 : sp.press && sp.press.place === fz.key ? 2 : 1;
    focusK += (fLvl - focusK) * Math.min(1, dt * 10); payPulse = Math.max(0, payPulse - dt * 3);
    if (sacred && sacred.focus) sacred.focus(fz && fz.key.startsWith('sacred') ? fLvl : 0);
    // свет текущего места: кольцо по знаку места (кружок siege.js, знак Древа или своё кольцо)
    if (fz) {
      const rg = hasRing(fz) ? ringOf(fz) : null, r = rg ? rg.r : fz.key.startsWith('sacred') ? (sacred.signRing || 0.53) : ownR(fz);
      glowRing.place(fz.x, fz.z, r);
      const ok = payable(fz.why), lv = !ok ? FOCUS.glowOff : fLvl === 2 ? FOCUS.glowPay + 0.3 * payPulse : FOCUS.glowNear + 0.08 * Math.sin(time * 3);
      glowRing.mat.color.copy(ok ? GLOW_OK : GLOW_OFF); glowRing.mat.opacity = lv * Math.min(1, focusK + 0.2) * (night ? 0.6 : 1);   // ночью свет на тёмной земле сильнее - тише
      glowRing.mesh.visible = true;
    } else { glowRing.mat.opacity = Math.max(0, glowRing.mat.opacity - dt * 4); glowRing.mesh.visible = glowRing.mat.opacity > 0.01; }
    // тусклые свои знаки: раз в 0.5 с - все места острова, рисуем ближние 14 без кружков siege.js и знака Древа
    allT -= dt; if (allT <= 0) { allT = 0.5; icons = live ? iconsList() : []; muteTags(); allPl = live ? places(true).filter((pl) => !hasRing(pl) && !pl.key.startsWith('sacred') && payable(pl.why) && !OWN_OFF(pl)).sort((a, b) => a.d - b.d).slice(0, ownPool.length) : []; }
    const op = night ? FOCUS.ownDimNight : FOCUS.ownDim;
    ownPool.forEach((m, i) => { const pl = allPl[i]; m.mesh.visible = !!pl && pl.d < 22; if (!m.mesh.visible) return; m.place(pl.x, pl.z, ownR(pl)); m.mat.opacity = op; });
  }
  const GLOW_OK = hdr(1.7, 1.25, 0.55), GLOW_OFF = hdr(0.7, 0.75, 0.85);

  // ---------------------------------------------------------------- кадр
  const seek = { on: false, x: 0, z: 0, r: 0.2, run: false };   // автопилот для бота (tools/playthrough.mjs)
  let wasNight = false, prayT = 0;
  function birthStep(dt) {
    if (firstUpdate) { firstUpdate = false; if (regions.regs.some((r) => r.state >= 1)) { born = true; return; } startN = ONB_START ? Math.max(F.n, ONB_FAITH) : F.n; F.n = 0; }
    prayT += dt;
    if (prayT >= BIRTH.prayS && birthT < 0) { birthT = 0; audio.at('birth', T0.x, T0.z, BIRTH.formS); dbg.music = audio.on ? 1 : -1; }   // музыка рождения: один раз; звук выключен - молчит (audio.at)
    if (birthT < 0) return;
    birthT += dt;
    // материя вытекает из истукана: огоньки с верха истукана летят к месту сгустка
    const top = Math.max(height(T0.x, T0.z), 0) + 1.5;
    for (let i = 0; i < 3; i++) if (Math.random() < dt * 30) { const k = Math.random(); fx.glow.emit({ x: T0.x + (sp.x - T0.x) * k, y: top + (Math.max(height(sp.x, sp.z), 0) + 0.4 - top) * k, z: T0.z + (sp.z - T0.z) * k, vx: (sp.x - T0.x) * 0.8, vy: -0.3, vz: (sp.z - T0.z) * 0.8, life: 0.5 + Math.random() * 0.4, s0: 0.12, s1: 0.02, a: 0.9, r: 1.4, g: 2, b: 2.8, drag: 1, fadeIn: 0.05 }); }
    if (birthT >= BIRTH.formS) { born = true; F.n += startN; shown = 4; for (let i = 0; i < 30; i++) fx.spark(sp.x, Math.max(height(sp.x, sp.z), 0) + 0.4, sp.z, 1.6, 2.2, 3); if (!MOVE_HINT_LEARN) econ.toast(touchDevice() ? '조이스틱 - 이동, 터치 - 지불' : 'WASD - 이동, Shift - 달리기, 스페이스 - 지불', 6); }   /* 27.11 UI: вместо тоста - плашка до выучивания (moveHintStep) */   // онбординг (пункт 12): коротко; было - вся раскладка на 9 с
  }
  function update(dt) {
    time += dt;
    if (!born) {
      g.visible = birthT >= 0; glow.visible = GROUND_GLOW && g.visible;
      if (playing()) birthStep(dt);
      const k = birthT < 0 ? 0 : Math.min(1, birthT / BIRTH.formS), e = k * k * (3 - 2 * k);
      g.position.set(sp.x, Math.max(height(sp.x, sp.z), 0) + 0.12, sp.z); g.scale.setScalar(1.2 * Math.max(0.001, e)); morph(time, 2 - e); glowMat.opacity = 0.4 * e; glow.position.set(sp.x, Math.max(height(sp.x, sp.z), 0) + 0.03, sp.z);
      // 27.11 вождь: проявляется из света - рост от 0.7 до полного, прозрачность от 0, края сперва ярче (свет собирается в фигуру)
      if (CHIEF_ON && chief.v) { g.position.y = Math.max(height(sp.x, sp.z), 0); g.scale.setScalar(1.2 * (0.7 + 0.3 * e)); chiefStep(dt, 0, false, Math.pow(e, 1.5)); for (const U of ghostU) U.gRim.value = CH.rim * (1 + 2.5 * (1 - e)) * (U === ghostU[1] ? CH.crownK : 1); }
      lights.forEach((m) => { m.visible = false; }); mark.visible = false;
      focusStep(dt); coinsStep(dt); uiStep(dt); if (sacred) sacred.update(dt, { born }); return;
    }
    g.visible = true; glow.visible = GROUND_GLOW; if (deadT < 0) g.scale.setScalar(1.2);
    placesT -= dt; if (placesT <= 0) { placesT = 0.5; syncSources(); shoreStep(); }
    // рассвет после первой ночи: погасший дух загорается у тотема с пустым кошельком (Д28)
    const night = ES.phase !== 'day'; if (wasNight && !night && sp.out) { const ps = life.praySpot; P.relight(sp, ps.x + 0.6, ps.z + 0.6); econ.toast('영혼이 다시 타오릅니다 - 토템 옆, 빈 지갑으로', 4); } wasNight = night;
    if (sp.alive && !sp.out) {
      let dir = inputDir(), run = shift || dblRun || pad.run;
      const ownIn = !!dir, lx0 = sp.x, lz0 = sp.z;   // 27.11 UI: ход своим вводом (не автопилот) - для подсказки управления
      if (!dir && seek.on) { const dx = seek.x - sp.x, dz = seek.z - sp.z, d = hyp(dx, dz); if (d > seek.r) { dir = [dx, dz]; run = seek.run; } }
      const moved = P.move(sp, dir ? dir[0] : 0, dir ? dir[1] : 0, run, dt, can, RS());   // RS: в олене Древа - его шаг, бег, выносливость
      if (moved) face = Math.atan2(sp.vx, sp.vz);
      if (ownIn) learnMove(hyp(sp.x - lx0, sp.z - lz0), run && sp.running, dt);   // 27.11 UI: MOVE_HINT_LEARN
      // дань и очки на земле
      // Ж4 (тест руками 6, правка исполнителя Ж, решение Лёши 09:24): охотник с сумкой ходит в обход - источник идёт за его
      // фигуркой каждый кадр (раньше место бралось раз в 0.5 с, и дух в takeR от идущего охотника промахивался)
      for (const s of hunters.values()) { s.n = s.p.bag; const v = econ.figureOf(s.p.id); if (v) { s.x = v.x; s.z = v.z; } }
      for (const got of P.collect(sp, sources(), dt)) {
        if (got.key === 'totem') { F.n--; life.collect(F.ripe - 1); totemSrc.n = F.ripe; }
        else if (got.key[0] === 'h') { const s = hunters.get(+got.key.slice(1)); if (s) s.p.bag = s.n; }
        else if (got.key[0] === 'b') { const s = bsrc.get(+got.key.slice(1)); if (s) s.b.store = Math.min(6, Math.ceil(s.n / s.value)); dbg.tribB++; /* 27.11 UI: дань у постройки забрана - шаг онбординга "дань" */ }
        flyCoin(got, () => sp, 0.3, 0.15, 0.6, coinSound); shown = 2.5; dbg.took++;
      }
      for (const gi of P.pickGround(sp, SG.ground, time, SPIRIT, groundValue)) { flyCoin(gi, () => sp, 0.25, 0.05, 0.6, coinSound); shown = 2.5; dbg.picked++; }
      hireStep(dt);
      P.expire(SG.ground, time);
      // место рядом и пробел: платит ближнее в payR (Д15)
      // текущее место: ближнее из тех, в чьём круге оплаты стоит дух; нет таких - просто ближнее (знак виден, платить рано).
      // Довод 26.11: раньше бралось ближнее по расстоянию - у Водопоя дух стоял в круге логова (1.49 из 1.7), а пробел шёл
      // в место башни рядом (1.31, круг 0.9) и не платил никуда: поход на логово не запускался
      lastPlaces = places(); cur = null; for (const pl of lastPlaces) { const inn = pl.d <= pl.r, cin = cur && cur.d <= cur.r; if (!cur || (inn && !cin) || (inn === cin && pl.d < cur.d)) cur = pl; }
      const can2 = cur && cur.d <= cur.r && payable(cur.why);
      // ревью, Б9: поход недоступен ('noguards'), потому что все лучники - дозорные башен; правило то же, дух видит причину раз за подход
      { const k = cur && cur.type === 'raid' && cur.d <= cur.r && cur.why === 'noguards' && DR.allOnWatch(D, ES) ? cur.key : null;
        if (k && k !== watchToast) econ.toast('원정을 갈 수 있는 궁수가 없어요', 3); watchToast = k; }
      // пункт 29 теста руками 2: одно нажатие пробела платит одно место. Купил - пока пробел не отпущен, дальше не платит
      // (раньше после подъёма земли знак пропадал, текущим становился участок частокола рядом, и оплата шла в него)
      const plc = can2 && !(sp.press && sp.press.bought) ? { key: cur.key, need: cur.cost } : null;
      if (cur && P.paid(sp, cur.key) > 0 || plc) slotAt.set(cur.key, { x: cur.x, z: cur.z, r: cur.r });
      for (const a of P.pressStep(sp, dt, plc)) {
        if (a === 'paid' || a === 'done') { const k = cur.key; inFly.set(k, (inFly.get(k) || 0) + 1); flyCoin(sp, { x: cur.x, z: cur.z }, 0.3, 0.6, 1.2, () => inFly.set(k, Math.max(0, (inFly.get(k) || 1) - 1))); audio.at('tink', cur.x, cur.z, 0.6); shown = 2.5; payPulse = 1; learnPay(); /* 27.11 UI: MOVE_HINT_LEARN */ }
        if (a === 'done') { if (PAY_SHOW) { if (pend) { const o = pend.pl; pend = null; buyNow(o); } pend = { pl: cur, t: PAY_PAUSE }; } else buyNow(cur); if (sp.press) sp.press.bought = true; }
        if (a === 'empty') econ.toast(TOTEM_FAITH ? '믿음이 없어요: 건물의 공물과 토템 옆 구슬을 모으세요' : ALTAR_ON ? '믿음이 없어요: 건물의 공물과 제단에서 모으세요' : IDOL_PILE ? '믿음이 없어요: 건물의 공물과 우상에게서 모으세요' : '믿음이 없어요: 건물의 공물을 모으세요', 2);   // 28.11 охота-истукан   // Ж8: шаров у тотема нет (life.js TOTEM_FAITH)
      }
      underpay(dt);
    } else { cur = null; sp.press = null; }
    boomFrame(dt);   // 28.11 бумеранг: автоатака духа
    pendStep(dt);
    focusStep(dt);
    // картинка духа: перетекает, тянется по ходу, кольцо огоньков - кошелёк
    const y = Math.max(height(sp.x, sp.z), 0), sv = hyp(sp.vx, sp.vz), out = sp.out ? 0.25 : 1;
    g.position.set(sp.x, y + 0.12 + Math.sin(time * 2.2) * 0.05, sp.z);
    const look = boomLook(sv);   // 28.11 бумеранг: лицом к чудику в дальности, иначе по ходу
    g.rotation.y += (((look - g.rotation.y + Math.PI) % TAU + TAU) % TAU - Math.PI) * Math.min(1, dt * 8);
    // 27.11 вождь: стоит на земле (ноги по клипу, без парения и наклона сгустка); сгусток не считаем
    const chiefOn = CHIEF_ON && chief.v && chiefStep(dt, sv, sp.running, out);
    if (chiefOn) { g.position.y = y; body.rotation.x = 0; for (const U of ghostU) U.gRim.value = CH.rim * (U === ghostU[1] ? CH.crownK : 1); }
    else {
    morph(time, 1 + flash * 1.5 + (sp.running ? 0.5 : 0));
    body.rotation.x += ((sv > 0.05 ? 0.25 + (sp.running ? 0.2 : 0) : 0) - body.rotation.x) * Math.min(1, dt * 6);
    shell.scale.set(1, 1 + 0.08 * Math.sin(time * 3.1), 1 + (sp.running ? 0.25 : sv > 0.05 ? 0.1 : 0));
    }
    core.scale.setScalar((0.9 + 0.2 * Math.sin(time * 5.3)) * out * (chiefOn ? CH.heartS : 1));   // 27.11 вождь: ядро - сердце на груди, меньше
    // 27.11 Лёша: у вождя ни клочьев, ни огоньков кошелька - они только вокруг оленя (в олене тело духа спрятано, sacred.js)
    const inDeer = !body.visible, dotsOn = !(CHIEF_ON && chief.v) || inDeer;
    for (const w of wisps) {   // клочья: отрываются, отлетают и втягиваются обратно
      w.m.visible = dotsOn; if (!dotsOn) continue;
      const ph = (time * w.sp + w.ph) % 3, k = ph < 1.6 ? Math.sin(ph / 1.6 * Math.PI) : 0, a = w.a + time * 0.7;
      w.m.position.set(Math.cos(a) * (0.12 + 0.3 * k), 0.3 + Math.sin(time * 1.3 + w.ph) * 0.12 + k * 0.15 - (sv > 0.05 ? k * 0.1 : 0), Math.sin(a) * (0.12 + 0.3 * k) - (sv > 0.05 ? k * 0.25 : 0));
      w.m.scale.setScalar((0.6 + 0.6 * (1 - k)) * out * (chiefOn && !inDeer ? CH.wispS : 1));   // 27.11 вождь: клочья мельче - не заслоняют фигуру
    }
    const nL = Math.min(10, Math.ceil(F.n / 4));
    lights.forEach((m, i) => { const on = i < nL && !sp.out && dotsOn; m.visible = on; if (!on) return; const a = time * 1.1 + i / Math.max(1, nL) * TAU; m.position.set(Math.cos(a) * 0.36, 0.18 + Math.sin(time * 2 + i) * 0.03, Math.sin(a) * 0.36); m.material = F.n <= 3 ? purseRed : purseMat; });
    matShell.opacity = 0.42 * out; matCore.color.setRGB((2.2 + flash * 2) * out, (2.0 - flash * 1.4) * out, (1.6 - flash * 1.2) * out);
    flash = Math.max(0, flash - dt * 3);
    glow.position.set(sp.x, y + 0.03, sp.z); glowMat.opacity = deadT < 0 ? 0.4 * (sp.out ? 0.3 : 1) : glowMat.opacity;
    const camD = camera.position.distanceTo(controls.target), mk = Math.max(0, Math.min(1, (camD - 30) / 20));
    markMat.opacity = mk * (0.55 + 0.3 * Math.sin(time * 4)); mark.visible = false;   // круг на карте убран (правка Лёши 12:11, п. 1) mark.position.set(sp.x, y + 0.08, sp.z); mark.scale.setScalar(0.8 + camD * 0.03);
    if (GROUND_GLOW && sp.alive && !sp.out && Math.random() < dt * (sv > 0.05 ? 40 : 14)) fx.glow.emit({ x: sp.x - Math.sin(face) * 0.12 + (Math.random() - 0.5) * 0.1, y: y + 0.3 + Math.random() * 0.2, z: sp.z - Math.cos(face) * 0.12 + (Math.random() - 0.5) * 0.1, vx: -sp.vx * 0.2, vy: 0.25 + Math.random() * 0.3, vz: -sp.vz * 0.2, life: 0.6 + Math.random() * 0.6, s0: 0.09, s1: 0.01, a: 0.9, r: 1.4, g: 2.0, b: 2.8, drag: 1.5, fadeIn: 0.05 });
    if (sacred) sacred.update(dt, { born });   // олень Древа: тело духа, таран, Древо мерцает
    coinsStep(dt); uiStep(dt); loseStep(dt);
  }
  // звон очка, долетевшего до духа (правка Лёши 12:11, п. 18): каждое очко слышно; идут чаще 4 в секунду - тише
  let coinT = -9;
  function coinSound() { const gap = time - coinT; coinT = time; audio.at('coin', sp.x, sp.z, gap < 0.25 ? 0.5 : 1); dbg.coins++; }
  // что из лежащего дух втягивает и сколько это очков (Д22): очки и шары - по 1, груз с убитого чудика - его цена
  const groundValue = (gi) => (P.isCoin(gi) ? 1 : gi.loot && gi.loot.kind === 'cargo' ? E.groundValue(gi.loot) : 0);

  // ---------------------------------------------------------------- для правил ночи (siege.js env)
  const chase = () => (born ? P.chaseInfo(sp) : null);
  // склады и куча у костра - цели чудиков (Д23, Д25, Д31): снаружи - склад у дороги, внутри - куча у костра.
  // Дальние постройки ночью не трогают (правило 3.6). Берут по грузу (у костра - по очку)
  const targets = () => [...bsrc.values()].filter((s) => s.n > 0 && !s.far).map((s) => ({ key: 'trib:' + s.key, kind: 'tribute', src: s.key, x: s.x, z: s.z }))
    .concat(fireSrc.n > 0 ? [{ key: 'trib:fire', kind: 'tribute', src: 'fire', x: fireSrc.x, z: fireSrc.z }] : []);
  function take(t) {
    if (t.src === 'fire') { if (fireSrc.n <= 0) return null; fireSrc.n--; return { kind: 'faith' }; }
    const s = bsrc.get(+t.src.slice(1)); if (!s || s.n <= 0) return null;
    const k = Math.min(s.value, s.n); s.n -= k; s.b.store = Math.min(6, Math.ceil(s.n / s.value));
    return k >= s.value ? { kind: 'cargo', cargo: E.RULES.prod[s.b.type].cargo } : { kind: 'faith' };
  }

  // ---------------------------------------------------------------- олень Древа (sacred.js): первое священное создание
  sacred = createSacred(ctx, { sp, g, body, lights, siege, can, SPIRIT, toast: (t, s) => econ.toast(t, s) });   // body - сгусток без огоньков: в олене прячется (тест руками 3, п. 8)

  // ---------------------------------------------------------------- ручки (window.__dbg.spirit) для бота и снимков
  const dbg = {
    sp, SPIRIT, freeCam: false, boomForce: null, boom: boomStat, boomAt: BOOM_AT, boomShapeQ: BOOM_SHAPE, throwQ: THROW, throwClip: () => { const c = throwClip(); return c ? { duration: c.duration, tracks: c.tracks.length, release: throwRel() } : null; }, boomView: () => ({ fly: flyM.visible, carry: carry ? carryAt : '', carryOn: !!(carry && carry.visible), backpedal, pose: { ...bPose } }), get tris() { return tris; }, bought: [], drops: 0, fellBack: 0, noHome: 0, bedsAll: false, beds: () => bedPool.filter((p) => !p.e.hidden).map((p) => p.t), tribB: 0, onbStep: null, learn: () => ({ ...learn }), moveHint: () => (moveEl.hidden ? '' : moveEl.textContent), tribs: () => tribPool.filter((p) => !p.e.hidden).map((p) => +p.t), brims: () => tribPool.filter((p) => !p.e.hidden && p.e.classList.contains('brim')).map((p) => +p.t), /* 28.11 охота-истукан: FULL_HINT */ idol: () => ({ x: +fireSrc.x.toFixed(2), z: +fireSrc.z.toFixed(2), n: fireSrc.n, max: fireSrc.max, top: +idolTop().toFixed(2), on: IDOL_PILE }), slotIcon: () => { const e = hintEl.hidden ? null : hintEl.querySelector('.sp-what'); return e ? e.dataset.ico : null; },   /* 27.11 UI: дань забрана у построек (раз), шаг онбординга, монетки над данью, значок над кружками */ hits: 0, took: 0, picked: 0, lost: 0, outs: 0, deadAt: null,
    seek: (x, z, r = 0.2, run = false) => { Object.assign(seek, { on: true, x, z, r, run }); },
    stop: () => { seek.on = false; },
    hold: (v) => { if (v) P.pressDown(sp); else release(); },
    tap: () => { P.pressDown(sp); release(); },
    places: (all = false) => places(all).map((pl) => ({ key: pl.key, x: +pl.x.toFixed(2), z: +pl.z.toFixed(2), d: +pl.d.toFixed(2), r: pl.r, type: pl.type, cost: pl.cost, why: pl.why, paid: P.paid(sp, pl.key) })),
    cur: () => (cur ? { key: cur.key, type: cur.type, d: cur.d } : null),
    hint: () => ({ text: hintText(), slots: hintEl.hidden ? 0 : hintEl.querySelectorAll('.sp-slots i').length, icons: icons.map((q) => q.ico + (icoPool.some((p) => p.ico === q.ico && p.e.classList.contains('on')) ? '*' : '')) }),
    focus: () => ({ key: fz ? fz.key : null, lvl: fLvl, glow: +glowRing.mat.opacity.toFixed(2), own: allPl.map((pl) => pl.key) }),
    sources: () => sources().map((s) => ({ key: s.key, x: +s.x.toFixed(2), z: +s.z.toFixed(2), n: s.n, max: s.max, far: !!s.far })),
    shore: () => Object.fromEntries([...shore].map(([k, v]) => [k, { x: +v.x.toFixed(2), z: +v.z.toFixed(2) }])),
    plotType: (id) => plotType(ES.plots[id]), deerStand: DEER_STAND,
    land, can, place: (x, z) => { sp.x = x; sp.z = z; }, lairSign: (key) => bigLairSign(key),
    state: () => ({ x: +sp.x.toFixed(2), z: +sp.z.toFixed(2), n: F.n, max: sp.max, alive: sp.alive, out: sp.out, stamina: +sp.stamina.toFixed(1), tired: sp.tired, slots: { ...sp.slots } }),
    onHit, cargo: (b, n) => onCargo(b, n), zoom: (d) => zoomStep(d), settle: (sec = 2) => { for (let t = 0; t < sec; t += 1 / 30) { follow(1 / 30); controls.update(); } }, get born() { return born; }, get sacred() { return sacred && sacred.dbg; }, birth: () => { prayT = BIRTH.prayS; birthT = BIRTH.formS; }, BIRTH, music: 0, coins: 0, get prayT() { return prayT; },
  };
  return { update, follow, chase, hitSpirit: onHit, targets, take, onCargo, onTribute, sp, dbg, mesh: g, born: () => born, sacred: () => sacred };
}
