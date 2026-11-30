// Ночь: картинка и склейка с игрой. Правила и числа - в siege-rules.js, здесь только то, что видно и нажимается:
// разметка участков (колышки), ворота (строят плотники экономики), логова и их знаки, чудики (assets/anim/chudik.glb),
// упавшая добыча, плашка ночи, экран "Костёр потушен".
// Состояние ночи целиком живёт в правилах (S); этот модуль каждый кадр зовёт шаг правил и подгоняет под него сцену.
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { height, PATHS, clamp, lerp, smooth, levels, NREG, regionGauss } from './terrain.js';
import { LAY, WICKET_WALL } from './layout.js';   // WICKET_WALL - тест руками 3, п. 12 (исполнитель П)
import { lit } from './quality.js';
import { stockadeRun, wallSection, gate as makeGate, tris } from './coded.js';
import { lair as makeLair, lootMesh } from './coded-eco.js';
import { dressChudik2, attachChudik2Dress, ANCHOR } from './chudik2-dress.js';
import { loadGLB, loadTex } from './assets.js';
import { rigView } from './villager-rig.js';
import { mulberry32, merge, knockHitFx } from './util.js';
import * as E from './econ-rules.js';
import * as SR from './siege-rules.js';
import { createPlotRings, RING_LEVEL } from './plot-rings.js';
import { RULES as DRULES, letIn as raidLetIn } from './defense-rules.js';
import { createDefenseView } from './defense.js';
import { ICON } from './econ.js';
const BRUTE_S = 1.5;   // 28.11: громила (siege-rules.js RULES.brute) в 1.5 раза крупнее
const LOC_HINTS = false;   // 28.11 Лёша: плашки про части острова и что там можно сделать (олень, логово, подъём земли) убраны
// П5 (тест руками 5, правка исполнителя П): плашка "Ночь N: чудиков X, унесли Y" и утренний итог убраны; true - как было
const NIGHT_PLATE = false;
// 27.11 логово: холмик норы - по самой высокой земле под основанием (placeLair, lairGround); false - как было
const LAIR_GROUND = true;

const { RULES } = SR;
const KEY = 'island-siege-v1';   // своё место в памяти браузера, отдельно от сохранения острова (save.js)
const TAU = Math.PI * 2;
const wrapA = (a) => { a %= TAU; return a < 0 ? a + TAU : a; };
const SIDE_NAME = ['북', '동', '남', '서'];
// стрелка к стороне так, как её видно на экране сейчас (пункт 23: компаса нет, "север/юг" без стрелки непонятны)
const ARROWS = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];

export function createSiege(ctx, { persist = true } = {}) {
  const { world, life, regions } = ctx, fx = life.fx, audio = life.audio;
  // ---- дороги, стороны, логова ----
  // 8 дорог и 4 участка (стороны): дороги стороны сливаются до кольца и входят одними воротами (поправка 3.3).
  const lines = SR.joinPaths(PATHS);
  const gate = LAY.ring1.gates.map((g) => ({ x: g.x, z: g.z, angle: wrapA(Math.atan2(g.z, g.x)) }));
  const S = SR.createState(gate.map((g) => g.angle), LAY.ring1.sideOf, { seed: (Math.random() * 1e6) | 0, around: LAY.ring1.around });
  const village = regions.byKey.village;
  // маршруты по дорогам: из моря (земля логова под водой) и из логова (земля поднята). Зависят от поднятых земель:
  // пересчитываем, когда земля встала на место (во время подъёма высота меняется каждый кадр)
  let seaRoutes = [], landRoutes = [], seaAround = [], landAround = [], landKey = '', time = 0;
  // обходы (ворот двое): дорога стороны с калиткой - вдоль частокола к воротам стороны around
  const aroundLines = lines.map((l, i) => { const s = S.sideOf[i]; return SR.isWicket(S, s) ? SR.aroundLine(l, gate[S.around[s]], RULES) : null; });
  function refresh(force) {
    if (regions.regs.some((r) => r.state === 1 || r.state === 2) && !force) return;
    const key = regions.regs.map((r) => (r.state >= 3 ? 1 : 0)).join('');
    if (key === landKey && !force) return; landKey = key;
    seaRoutes = lines.map((l) => SR.laneRoute(l, height, RULES, false));
    landRoutes = lines.map((l) => SR.laneRoute(l, height, RULES, true));
    const tag = (rt, i) => { if (rt) rt.side = S.around[S.sideOf[i]]; return rt; };
    seaAround = aroundLines.map((l, i) => (l ? tag(SR.laneRoute(l, height, RULES, false), i) : null));
    landAround = aroundLines.map((l, i) => (l ? tag(SR.laneRoute(l, height, RULES, true), i) : null));
    SR.updateLand(S, height, RULES, village.state >= 3);
    // земли логов: поднятая в первую секунду игры (сохранение, ?all) - "давно", не сегодня
    for (const l of S.lairs) { if (l.big) continue; const r = regions.byKey[l.key]; if (r) SR.setLairLand(S, l.key, r.state >= 3, { old: time < 1 }); }
    layPegs(); rings.drape(); ringLand(); ringsT = 0; placeLairs();
  }
  // стена с калиткой построена - чудик этой дороги идёт в обход к воротам (если обход проходим), иначе - как раньше
  const routeOf = (lane, fromLair) => { const a = SR.goesAround(S, lane) ? (fromLair ? landAround[lane] : seaAround[lane]) : null; return a || (fromLair ? landRoutes[lane] : seaRoutes[lane]); };
  // жители (life.js) знают о кольце: построенные участки для них стена, ходить можно только через проём ворот.
  // Ворота открыты днём и на закате; ночью закрыты, пока целы (сломанные распахнуты)
  // тест руками 3, п. 12: у глухой стены востока и запада (WICKET_WALL) калитки нет - целая стена закрыта и днём
  // 27.11 поход ночью: закрытые ворота пропускают вернувшийся отряд, пока он рядом (defense-rules.js letIn) - как в Kingdom
  const raidRef = { D: null };   // состояние обороны (def.D) - ставится ниже, когда оборона создана
  // 27.11 кольцо (SR.RING_SOLID): у ворот снаружи чудик - ворота закрыты и днём (правила его не пускают); считается раз в кадр
  const held = S.plots.map(() => false);
  life.setFence({ R: RULES.ringR, plots: S.plots, gate: 0.3, open: (p) => p.state === 'broken' || (!S.shut && !(WICKET_WALL && p.wicket) && !held[p.i]) || (!!raidRef.D && !(WICKET_WALL && p.wicket) && raidLetIn(raidRef.D, p.i)),   // 27.11 ревью 8: глухую стену (без ворот) отряд не открывает
    wall: SR.villagerWall, blind: (p) => WICKET_WALL && !!p.wicket });   // 27.11 ворота: стена для жителей - и на чинящемся участке (siege-rules.js GATE_SOLID); глухая - без проёма

  // ---- разметка: низкие колышки по дуге непостроенного участка, у ворот два колышка повыше с лоскутом ----
  const pegGeo = new THREE.CylinderGeometry(0.03, 0.04, 1, 5); pegGeo.translate(0, 0.5, 0);
  const pegMat = lit({ color: 0xd9c49a, roughness: 0.8, emissive: 0xffb347, emissiveIntensity: 0 });
  const flagGeo = new THREE.BoxGeometry(0.1, 0.06, 0.008); flagGeo.translate(0.05, 0, 0);
  const flagMat = lit({ color: 0xc8432a, roughness: 0.9, emissive: 0xff5a2a, emissiveIntensity: 0, side: THREE.DoubleSide });
  const PEG_MAX = 260, pegs = new THREE.InstancedMesh(pegGeo, pegMat, PEG_MAX), flags = new THREE.InstancedMesh(flagGeo, flagMat, 16);
  pegs.castShadow = true; pegs.receiveShadow = true; flags.castShadow = true; pegs.count = 0; flags.count = 0; world.add(pegs, flags);
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
  function layPegs() {
    let n = 0, nf = 0;
    for (const p of S.plots) {
      if (p.state !== 'none' || !p.land) continue;
      const R = RULES.ringR, steps = Math.max(2, Math.round((p.a1 - p.a0) * R / 0.42));
      for (let k = 0; k <= steps && n < PEG_MAX; k++) {
        const a = p.a0 + (p.a1 - p.a0) * k / steps, x = Math.cos(a) * R, z = Math.sin(a) * R, h = height(x, z);
        if (h < RULES.landMin) continue;
        const hh = 0.17 + 0.04 * Math.sin(k * 2.7 + p.i);
        _e.set(Math.sin(k * 1.3) * 0.08, 0, Math.cos(k * 1.7) * 0.08); _q.setFromEuler(_e);
        pegs.setMatrixAt(n++, _m.compose(_p.set(x, h - 0.02, z), _q, _s.set(1, hh, 1)));
      }
      const gh = 0.6 / R;
      for (const s of [-1, 1]) {
        const a = p.angle + s * gh, x = Math.cos(a) * R, z = Math.sin(a) * R, h = height(x, z);
        if (n < PEG_MAX) { _q.identity(); pegs.setMatrixAt(n++, _m.compose(_p.set(x, h - 0.02, z), _q, _s.set(1.3, 0.42, 1.3))); }
        if (nf < 16) { _e.set(0, Math.PI / 2 - a + (s > 0 ? Math.PI : 0) - Math.PI / 2, 0); _q.setFromEuler(_e); flags.setMatrixAt(nf++, _m.compose(_p.set(x, h + 0.34, z), _q, _s.set(1.6, 1.6, 1.6))); }
      }
    }
    pegs.count = n; flags.count = nf; pegs.instanceMatrix.needsUpdate = true; flags.instanceMatrix.needsUpdate = true;
    pegs.computeBoundingSphere(); flags.computeBoundingSphere();
  }

  // ---- кружки мест под стройку (поправка 3.5, plot-rings.js) ----
  const MARKS = typeof location !== 'undefined' && /[?&]marks\b/.test(location.search);
  const ringList = [
    ...LAY.plots.core.map((q) => ({ x: q.x, z: q.z, r: 0.95 * q.s, kind: 'core' })),
    ...LAY.ring1.gates.map((g, i) => ({ x: g.tower.x, z: g.tower.z, r: 0.5, kind: 'tower', tower: i })),
    ...LAY.plots.outer.map((q) => ({ x: q.x, z: q.z, r: q.rad, kind: q.kind, outer: true })),
    ...LAY.plots.build.filter((b) => b.kind === 'sawmill').map((b) => ({ x: b.x, z: b.z, r: 1.15, kind: 'sawmill' })),
    ...LAY.plots.build.filter((b) => b.kind === 'fishery').map((b) => ({ x: b.x, z: b.z, r: 1.2, kind: 'fishery' })),
    ...(LAY.towersFar || []).map((t, i) => ({ x: t.x, z: t.z, r: 0.55, kind: 'tower', tower: LAY.ring1.gates.length + i })),
    // поправка 3.6: места на дальних землях (поле дола, дубовая лесопилка, засидка, корабль). far - суша по середине
    ...(LAY.plots.far || []).map((b) => ({ x: b.x, z: b.z, r: b.r, kind: b.kind, far: true })),
  ];
  const rings = createPlotRings(ringList, height); world.add(rings.mesh);
  const landOk = ringList.map(() => false), RING_LAND = 0.3;
  function ringLand() { ringList.forEach((p, i) => { let ok = height(p.x, p.z) >= (p.far ? 0.25 : RING_LAND); for (let k = 0; !p.far && ok && k < 8; k++) ok = height(p.x + Math.cos(k * 0.785) * p.r, p.z + Math.sin(k * 0.785) * p.r) >= RING_LAND; landOk[i] = ok; }); }
  const busy = (p) => (life.plotBusy && life.plotBusy(p)) || life.sites.some((st) => (st.open || st.done) && Math.hypot(st.x - p.x, st.z - p.z) < 0.4);
  let ringsT = 0, hoverRing = -1;
  // яркость видимого кружка (проверка 26.11): под курсором - ярко; есть вера на что-то из меню места - заметнее; иначе тихо.
  // Площадку экономики для кружка ищем по месту (те же точки раскладки), один раз
  const ringPlot = ringList.map(() => -2);
  function ringCan(p, i) {
    const es = ctx.econ && ctx.econ.state; if (!es) return false;
    if (p.kind === 'tower') return es.wallet.n >= DRULES.tower.cost;
    if (ringPlot[i] === -2) { ringPlot[i] = -1; let bd = 0.5; for (const q of es.plots) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; ringPlot[i] = q.id; } } }
    return ringPlot[i] >= 0 && E.menu(es, ringPlot[i]).some((m) => m.ok);
  }
  // ---- тест руками 6, Б3 (и дополнение Лёши 08:07): зоны домов открываются по одной ----
  // - дома внутри кольца: следующая площадка - после того, как построен дом на предыдущей (первая открыта сразу - её
  //   показывает онбординг, шаг "дом"); плотницкая и кузня - как были;
  // - площадки у стен снаружи: дома - только когда стоят все 4 участка частокола и построено всё внутри кольца (все 6
  //   площадок, дома тоже), и тоже по одной; поле у стен - как было (после частокола).
  // Порядок [взял пока]: от костра наружу (сначала кольцо деревни, потом у стен), на каждом кольце - по кругу от северных
  // ворот. Ответ - номера площадок экономики, на которые сейчас нельзя ставить (econ.js sync: площадка не "сухая").
  // Дальние башни - как были. ZONES_ONE = false - как было (у стен - после частокола, внутри - все сразу)
  const ZONES_ONE = true;
  const NORTH = Math.atan2(LAY.ring1.gates[0].z, LAY.ring1.gates[0].x), aroundN = (q) => wrapA(Math.atan2(q.z, q.x) - NORTH);
  let zoneOrder = null;
  function zoneBlocked(es) {
    const out = new Set(), walled = S.plots.every((q) => q.state === 'built' || q.state === 'broken');
    if (!zoneOrder) {
      const core = es.plots.filter((q) => q.kind === 'core'), outer = es.plots.filter((q) => (q.kind === 'house' || q.kind === 'field') && Math.hypot(q.x, q.z) > RULES.ringR);
      zoneOrder = { core: core.slice().sort((a, b) => aroundN(a) - aroundN(b)), outer: outer.slice().sort((a, b) => aroundN(a) - aroundN(b)) };
    }
    const done = (q) => { const b = q.building !== null ? E.building(es, q.building) : null; return !!b && b.state === 'done'; };
    if (!ZONES_ONE) { if (!walled) for (const q of zoneOrder.outer) out.add(q.id); return out; }
    const type = ctx.spirit && ctx.spirit.dbg && ctx.spirit.dbg.plotType;
    const isHouse = (q) => (q.kind === 'core' ? !!type && type(q.id) === 'house' : q.kind === 'house');
    // по одной: первая пустая по порядку открыта; дом на ней строится - следующие ждут
    // площадка на неподнятой земле очередь не держит (её пропускаем, как econ.js sync: середина и 8 точек края выше 0.3)
    const dry = (q) => { if (height(q.x, q.z) < 0.3) return false; for (let k = 0; k < 8; k++) if (height(q.x + Math.cos(k * 0.785) * 0.95, q.z + Math.sin(k * 0.785) * 0.95) < 0.3) return false; return true; };
    const oneByOne = (list) => { let open = true; for (const q of list) { if (done(q)) continue; if (q.building !== null) { open = false; continue; } if (open && dry(q)) open = false; else out.add(q.id); } };
    oneByOne(zoneOrder.core.filter(isHouse));
    const inner = zoneOrder.core.every(done);
    for (const q of zoneOrder.outer) if (!walled || (isHouse(q) && !inner)) out.add(q.id);
    if (walled && inner) oneByOne(zoneOrder.outer.filter(isHouse));
    return out;
  }
  ctx.zoneBlocked = (es) => zoneBlocked(es);
  function ringsStep(dt) {
    ringsT -= dt;
    // кружок башни виден, когда башню можно заказать (у ворот - при воротах, на второй земле - на суше; defense-rules.js canTower)
    // кружки у стен снаружи - только когда стоят все 4 участка частокола (решение Лёши 21:17)
    if (ringsT <= 0) { ringsT = 0.5; const up = village.state >= 3, walled = S.plots.every((q) => q.state === 'built' || q.state === 'broken');
      // Б3 (тест руками 6): кружок закрытой зоны (zoneBlocked) не виден
      const es = ctx.econ && ctx.econ.state, zb = es ? zoneBlocked(es) : null;
      const shut = (p, i) => { if (!zb || p.kind === 'tower') return false; ringCan(p, i); return ringPlot[i] >= 0 && zb.has(ringPlot[i]); };
      rings.setWanted((p, i) => { const vis = MARKS || (up && (p.kind === 'tower' ? !!def && def.towerWanted(p.tower) : landOk[i] && !busy(p) && (!p.outer || walled) && !shut(p, i))); if (!vis) return 0;
        // на закате и ночью строить некому: кружки тихие, чтобы не спорить со стрелками сторон и чудиками
        const day = !ctx.clock || ctx.clock.phase === 'day';
        return i === hoverRing ? RING_LEVEL.hover : day && ringCan(p, i) ? RING_LEVEL.can : RING_LEVEL.quiet; }); }
    rings.update(dt, time);
  }
  // курсор над землёй (main.js pointermove): какой кружок под ним - его подсвечиваем
  function ringHover(ray) {
    const h = ray ? groundHit(ray) : null; let best = -1;
    if (h) { let bd = 1e9; ringList.forEach((p, i) => { const d = Math.hypot(p.x - h.x, p.z - h.z); if (d < p.r + 0.1 && d < bd) { bd = d; best = i; } }); }
    if (best !== hoverRing) { hoverRing = best; ringsT = 0; }
  }

  // ---- стена участка: секции частокола по высоте земли и ворота на дороге ----
  const walls = [];   // по номеру участка: { group, gate, open, k, jolt }
  // Тест руками 5, В3 (исполнитель В): высота кольев бралась один раз, когда стену заложили. Земли вокруг кольца поднимаются
  // позже (Водопой, Берег и др. добавляют земле у южной дуги до +0.3), и южный частокол уходил в землю наполовину.
  // Теперь места секций пересчитываются, когда земля под ними меняется (wallStep, раз в 0.5 с), и стена собирается заново.
  // WALL_FOLLOW = false - как было
  const WALL_FOLLOW = true;
  // Тест руками 7, В3 (поправка Лёши 11:37): ворота 3-го уровня меняют частокол своей половины кольца на каменную стену.
  // Половина ворот - все углы кольца, которые ближе к этим воротам, чем к другим: свой участок целиком и ближние половины
  // глухих стен по бокам (стык с деревом - посередине глухой стены, взял пока). Вторые ворота ур. 3 - каменеет вторая
  // половина. На торце каменной стены (стык с частоколом, берег, недостроенный соседний участок) - каменный столб.
  // Смена при улучшении - волной от ворот по секциям за STONE_WAVE с: частокол уходит в землю, камень встаёт, пыль.
  // Столкновения, проход и пролом не меняются: стена в правилах (life.setFence, siege-rules) по углам, а не по сетке.
  // STONE_WALLS = false - как было (частокол всегда деревянный)
  const STONE_WALLS = true, STONE_WAVE = 1.5;
  const sgn = (d) => Math.atan2(Math.sin(d), Math.cos(d));
  // ворота, чья половина кольца на угле a (ближайшие по углу ворота; без глухих стен - свой участок)
  function sideGate(a) { let best = null, bd = 9; for (const q of S.plots) if (!q.wicket) { const d = Math.abs(sgn(a - q.angle)); if (d < bd) { bd = d; best = q; } } return best; }
  const stoneAt = (a) => { if (!STONE_WALLS) return false; const g = sideGate(a); return !!g && g.level >= 3 && g.state !== 'none'; };
  // стоит ли на угле a каменное (камень стены или каменные столбы ворот 3) - нужен ли столб на торце соседней секции
  function solidStone(a) {
    const R = RULES.ringR, p = S.plots.find((q) => wrapA(a - q.a0) < wrapA(q.a1 - q.a0));
    if (!p || !p.land || p.state === 'none') return false;
    if (!p.wicket && Math.abs(sgn(a - p.angle)) * R < 0.62) return p.level >= 3;   // проём: каменные столбы ворот 3
    if (height(Math.cos(a) * R, Math.sin(a) * R) < RULES.landMin) return false;
    return stoneAt(a);
  }
  function wallPlaces(p) {
    const R = RULES.ringR, gh = (p.wicket ? (WICKET_WALL ? 0 : 0.44) : 0.62) / R, places = [];   // п. 12: глухая стена - без проёма
    let si = 0;
    for (const [b0, b1] of [[p.a0, p.angle - gh], [p.angle + gh, p.a1]]) {
      const n = Math.max(1, Math.round((b1 - b0) * R / 0.7)), da = (b1 - b0) / n;
      for (let i = 0; i < n; i++, si++) {
        const a = b0 + (i + 0.5) * da, cx = Math.cos(a) * R, cz = Math.sin(a) * R;
        const y = Math.min(height(cx, cz), height(Math.cos(a - da / 2) * R, Math.sin(a - da / 2) * R), height(Math.cos(a + da / 2) * R, Math.sin(a + da / 2) * R));
        if (y < RULES.landMin) continue;
        const q = { x: Math.cos(a) * R * Math.cos(da / 2), y, z: Math.sin(a) * R * Math.cos(da / 2), ry: Math.PI / 2 - a, len: 2 * R * Math.sin(Math.abs(da) / 2) * 1.04, a, seedI: si };
        // торец -X секции смотрит в сторону большего угла, +X - меньшего
        if (stoneAt(a)) { q.stone = true; q.pierA = !solidStone(a + da / 2 + 0.02); q.pierB = !solidStone(a - da / 2 - 0.02); }
        places.push(q);
      }
    }
    return places;
  }
  const stoneSig = (pl) => pl.map((q) => (q.stone ? 's' + (q.pierA ? 'A' : '') + (q.pierB ? 'B' : '') : 'w')).join('');
  // подпись высот секций: стена пересобирается, если хоть одна секция сдвинулась больше чем на 0.01 или их число другое
  const placesSig = (pl) => pl.map((q) => Math.round(q.y * 100)).join(',');
  // Ревью: пересборка дорогая (новая сетка участка) - только если секция сдвинулась больше WALL_EPS и соседняя земля не
  // поднимается. Пока поднимается - ждём; встала - пересобираем один раз по итоговым высотам (и мелкий сдвиг тоже)
  const WALL_EPS = 0.03; let wallN = 0;   // wallN - сколько раз стена пересобиралась (проверки: dbg.wallRebuilds)
  // земли, чей подъём меняет высоту под этим участком стены: заметный вклад (regionGauss) хоть в одной точке дуги
  const wallRegs = (p) => { const R = RULES.ringR, out = []; for (let i = 0; i < NREG; i++) for (let k = 0; k <= 12; k++) { const a = p.a0 + (p.a1 - p.a0) * k / 12; if (regionGauss(i, Math.cos(a) * R, Math.sin(a) * R) > 0.02) { out.push(i); break; } } return out; };
  function wallFollow(p, w) {
    if (w.wave) return;   // В3 (7): идёт волна камня
    w.regs = w.regs || wallRegs(p);
    if (w.regs.some((i) => levels[i] > 0 && levels[i] < 1)) { w.settle = true; return; }   // соседняя земля поднимается
    const pl = wallPlaces(p), sig = placesSig(pl); if (sig === w.sig) { w.settle = false; return; }
    const big = !w.ys || pl.length !== w.ys.length || pl.some((q, k) => Math.abs(q.y - w.ys[k]) > WALL_EPS);
    if (!big && !w.settle) return;
    w.settle = false;
    wallRebuild(p, w, pl);
  }
  const disposeAll = (o) => o.traverse((m) => { if (m.isMesh) m.geometry.dispose(); });
  // собрать стену участка заново одной сеткой по местам pl (высоты и камень)
  function wallRebuild(p, w, pl) {
    wallN++;
    if (w.run) { w.group.remove(w.run); disposeAll(w.run); }
    w.run = stockadeRun(pl, { seed: 3 + p.i }); w.group.add(w.run); w.sig = placesSig(pl); w.ys = pl.map((q) => q.y); w.tris = tris(w.run);
    w.stoneSig = stoneSig(pl); w.stones = new Set(pl.filter((q) => q.stone).map((q) => q.seedI));
  }
  // В3 (7): камень по секциям стал не таким, как стоит, - пересобрать; новые каменные секции на готовой стене - волной
  let stoneKey = '';
  function stoneStep(dt) {
    if (!STONE_WALLS) return;
    const key = S.plots.map((q) => (q.level >= 3 ? 3 : 0) + q.state.slice(0, 3) + (q.land ? 1 : 0)).join(',');
    if (key !== stoneKey) {
      stoneKey = key;
      S.plots.forEach((p) => { const w = walls[p.i]; if (!w || w.wave) return; const pl = wallPlaces(p); if (stoneSig(pl) === w.stoneSig) return;
        const fresh = pl.some((q) => q.stone && !w.stones.has(q.seedI));
        if (fresh && w.k > 0.99) wallWave(p, w, pl); else wallRebuild(p, w, pl); });
    }
    S.plots.forEach((p) => { const w = walls[p.i]; if (w && w.wave) waveStep(p, w, dt); });
  }
  function wallWave(p, w, pl) {
    const flip = pl.filter((q) => q.stone && !w.stones.has(q.seedI)), stay = pl.filter((q) => !flip.includes(q));
    const dist = (q) => Math.abs(sgn(q.a - sideGate(q.a).angle)), dmax = Math.max(1e-3, ...flip.map(dist));
    if (w.run) { w.group.remove(w.run); disposeAll(w.run); }
    w.run = stockadeRun(stay, { seed: 3 + p.i }); w.group.add(w.run);
    w.wave = { t: 0, items: flip.map((q) => {
      const wood = wallSection({ ...q, stone: false }, { seed: 3 + p.i }), stone = wallSection(q, { seed: 3 + p.i });
      stone.position.y = q.y - 1.15; stone.visible = false; w.group.add(wood, stone);
      return { q, wood, stone, t0: dist(q) / dmax * (STONE_WAVE - 0.55), dust: false };
    }) };
  }
  function waveStep(p, w, dt) {
    const v = w.wave; v.t += dt;
    for (const it of v.items) {
      const u = (v.t - it.t0) / 0.55; if (u < 0) continue;
      if (!it.dust) { it.dust = true; for (let k = 0; k < 4; k++) fx.smoke(it.q.x + (Math.random() - 0.5) * 0.5, it.q.y + 0.1, it.q.z + (Math.random() - 0.5) * 0.5, 0.45); }
      it.wood.position.y = it.q.y - 0.8 * smooth(0, 0.5, u); it.wood.visible = u < 0.5;
      it.stone.visible = true; it.stone.position.y = it.q.y - 1.15 * (1 - smooth(0.25, 1, u));
    }
    if (v.t < STONE_WAVE + 0.05) return;
    for (const it of v.items) for (const o of [it.wood, it.stone]) { w.group.remove(o); disposeAll(o); }
    w.wave = null; wallRebuild(p, w, wallPlaces(p)); wallN--;   // итог волны - не пересборка по земле
  }
  // Тест руками 5, В4: у ворот свой вид на каждый уровень (coded.js gate level: 1 - дерево, 2 - площадка, навес, железо,
  // 3 - каменные столбы и флаги). GATE_MODELS = false - как было: те же ворота, растянутые по высоте
  const GATE_MODELS = true;
  const gateOf = (p, lv) => makeGate({ w: p.wicket ? 0.6 : 0.86, h: p.wicket ? 0.5 : 0.62, open: 0.85, seed: 11 + p.i, level: GATE_MODELS && !p.wicket ? lv : 1 });   // калитка уже и ниже ворот
  function makeWall(p) {
    const places = wallPlaces(p);
    const group = new THREE.Group(), run = stockadeRun(places, { seed: 3 + p.i }); group.add(run);
    const c = gate[p.i], gt = gateOf(p, Math.max(1, p.level));
    gt.position.set(c.x, height(c.x, c.z) - 0.02, c.z); gt.rotation.order = 'YXZ'; gt.rotation.y = Math.PI / 2 - c.angle; group.add(gt);
    if (WICKET_WALL && p.wicket) gt.visible = false;   // п. 12: калитки нет
    // обломки сломанных ворот (пункт 20): несколько досок и кольев на земле в проёме
    const deb = new THREE.Mesh(debrisGeo(p.i), matDebris); deb.position.set(c.x, height(c.x, c.z), c.z); deb.rotation.y = Math.PI / 2 - c.angle; deb.visible = false; deb.castShadow = true; deb.receiveShadow = true; group.add(deb);
    world.add(group);
    // k = -1: первый кадр обязательно ставит стену по ходу стройки (пункт 2 теста руками: стена, созданная нажатием,
    // стояла готовой с k = 0, а с первой секундой работы плотника проваливалась в землю и росла заново)
    return { group, gate: gt, deb, open: 0.85, fall: 0, jolt: 0, k: -1, tris: tris(run), gateTris: tris(gt), run, sig: placesSig(places), ys: places.map((q) => q.y), followT: 0, gateLv: Math.max(1, p.level), stoneSig: stoneSig(places), stones: new Set(places.filter((q) => q.stone).map((q) => q.seedI)) };
  }
  const matDebris = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
  function debrisGeo(seed) {
    const r = mulberry32(seed * 31 + 5), parts = [];
    for (let k = 0; k < 7; k++) { const g = new THREE.BoxGeometry(0.07, 0.035, 0.3 + r() * 0.25); g.rotateX(r() * 0.3); g.rotateY(r() * Math.PI); g.translate((r() - 0.5) * 0.9, 0.02 + r() * 0.03, (r() - 0.5) * 0.6); const n = g.attributes.position.count, col = new Float32Array(n * 3), c = new THREE.Color(k % 3 ? 0x6e5236 : 0x4f3a26); for (let i = 0; i < n; i++) c.toArray(col, i * 3); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); parts.push(g); }
    return merge(parts);
  }
  // ворота строят и чинят плотники экономики (правило 23): работа в общей очереди econ-rules.js, строители стоят внутри у ворот.
  // first - вперёд очереди: сломанные ворота утром чинят первыми (решение Лёши 21:51, пункт 20)
  const workKey = (i) => 'gate' + i, upKey = (i) => 'gateup' + i;
  function orderUp(p) { const econ = ctx.econ, c = gate[p.i], R = RULES.ringR - 0.7; if (econ && econ.work) { econ.work(upKey(p.i), Math.cos(c.angle) * R, Math.sin(c.angle) * R, p.up.need, { x: c.x, z: c.z }, false); p.up.ordered = true; } }
  function orderWork(p, first = false) {
    walls[p.i] = walls[p.i] || makeWall(p);
    const econ = ctx.econ, c = gate[p.i], R = RULES.ringR - 0.7;
    if (econ && econ.work) { econ.work(workKey(p.i), Math.cos(c.angle) * R, Math.sin(c.angle) * R, p.need, { x: c.x, z: c.z }, first || !!p.repair); p.ordered = true; }
  }

  // ---- логова (правило 30): омут большого - в море, норы - на поднятых землях. Знаки (правило 34) с полудня до ночи ----
  const lairs = S.lairs.map((l, i) => {
    const L = LAY.lairs.find((q) => q.key === l.key), road = LAY.roads[l.roads[0]], prev = road[road.length - 2] || [0, 0];
    const o = makeLair({ kind: l.big ? 'water' : 'land', seed: 3 + i }); o.userData.setAwake(false);
    o.traverse((m) => { if (m.isMesh) { m.castShadow = false; m.receiveShadow = true; } });
    o.rotation.y = Math.atan2(prev[0] - L.x, prev[1] - L.z);   // устье (+Z) смотрит на дорогу к деревне
    o.visible = false; world.add(o);
    return { l, L, o, bub: 0, place: () => placeLair(lairs[i]) };
  });
  // Пункт 32 теста руками 2: разорённая нора стояла на конце дороги и загораживала тропу (к дальним землям ветки идут от
  // логов). Разорено - низкие развалины (0.6 размера) сбоку от дороги, в 1.3 от оси, с той стороны, где суша. Омут - на месте
  function placeLair(q) {
    const up = q.l.big || q.l.land;
    q.o.visible = up; if (!up) return;
    let x = q.L.x, z = q.L.z, k = 1;
    if (q.l.cleared && !q.l.big) {
      const road = LAY.roads[q.l.roads[0]], prev = road[road.length - 2] || [0, 0], dx = q.L.x - prev[0], dz = q.L.z - prev[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
      for (const sd of [1, -1]) { const px = q.L.x + nx * sd * 1.3, pz = q.L.z + nz * sd * 1.3; if (height(px, pz) > 0.35) { x = px; z = pz; break; } }
      k = 0.6;
    }
    q.o.scale.setScalar(k); q.o.position.set(x, q.l.big ? 0.0 : LAIR_GROUND ? lairGround(x, z, q.o.rotation.y, k) : height(x, z) - 0.02, z);
  }
  // 27.11 логово (Лёша 14:23: "дом чудиков на рыбацком мысе наполовину под землёй"): холмик норы ставился по высоте земли
  // в середине, а логова стоят на склонах у берега - с верхней стороны (там устье, к дороге) земля выше середины до 0.25
  // (замер tools/lair-check.mjs: Рыбацкий берег +0.23, Западный лес +0.25, Ягодный мыс +0.19, Водопой +0.16), и устье
  // уходило в землю. Теперь высота - по самой высокой земле под основанием холмика (эллипс 0.85 x 0.72) и под устьем,
  // с низкой стороны зазор закрывает земляной подол (coded-eco.js LAIR_SKIRT). LAIR_GROUND = false - как было
  function lairGround(X, Z, ry, k) {
    const c = Math.cos(ry), s = Math.sin(ry), at = (lx, lz) => height(X + (lx * c + lz * s) * k, Z + (-lx * s + lz * c) * k);
    let y = at(0, 0);
    for (const f of [0.35, 0.7, 0.95]) for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; y = Math.max(y, at(Math.cos(a) * 0.85 * f, Math.sin(a) * 0.72 * f)); }
    for (const [lx, lz] of [[0, 0.84], [-0.3, 0.8], [0.3, 0.8]]) y = Math.max(y, at(lx, lz));   // устье
    return y - 0.03;
  }
  function placeLairs() { for (const q of lairs) placeLair(q); }
  const peekGeo = new THREE.OctahedronGeometry(0.03, 0); peekGeo.scale(1.3, 0.8, 0.6);
  const pairGeo = merge([peekGeo.clone().translate(-0.065, 0, 0), peekGeo.clone().translate(0.065, 0, 0)]);   // пара глаз - одна сетка
  const eyeMatSign = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(3.6, 1.6, 0.35), fog: false });
  // где бурлит вода у логова под водой: точки выхода его дорог из моря (у большого - ещё и сам омут)
  const _bub = [];
  // в бурлящей воде из-под поверхности смотрят глаза: знак отличается от бурления мест подъёма земли (там голубые пузыри)
  const signEyes = Array.from({ length: 12 }, () => { const g = new THREE.Mesh(pairGeo, eyeMatSign); g.visible = false; world.add(g); return g; });
  // мутное тёмное пятно на воде под бурлением: видно издали, на мелкой бирюзовой воде у берега
  const murkGeo = new THREE.CircleGeometry(0.85, 20).rotateX(-Math.PI / 2), murkMat = new THREE.MeshBasicMaterial({ color: 0x1a120c, transparent: true, opacity: 0.42, depthWrite: false });
  const murks = Array.from({ length: 12 }, () => { const m = new THREE.Mesh(murkGeo, murkMat); m.visible = false; m.renderOrder = 6; world.add(m); return m; });
  const EYES_ALWAYS = true;   // Б6: false - глаза только при знаке, как было
  function signStep(dt) {
    const on = !S.isNight && S.drawn === S.night + 1 && village.state >= 3;
    let ne = 0;
    for (const q of lairs) {
      const show = on && q.l.sign;
      // Б6 (тест руками 5): из входа живого логова на суше всегда смотрит пара глаз; знак набега (полдень, ночь набега) - все три
      if (q.o.visible) { const raid = show || (S.isNight && q.l.raid); q.o.userData.setAwake(raid || (q.l.big && S.isNight) ? true : EYES_ALWAYS && !q.l.cleared ? 'one' : false); q.o.userData.update(time); }
      if (!show || (q.l.land && !q.l.big)) continue;
      // бурление: брызги и всплывающие тусклые пузыри у конца каждой дороги логова
      _bub.length = 0; for (const r of q.l.roads) { const rt = seaRoutes[r]; if (rt) _bub.push(rt.exit); }
      if (q.l.big) _bub.push([q.L.x, q.L.z]);
      q.bub += dt * 12;
      while (q.bub >= 1) {
        q.bub -= 1;
        for (const [x, z] of _bub) {
          const a = Math.random() * TAU, d = Math.random() * 0.6; fx.spray(x + Math.cos(a) * d, 0.02, z + Math.sin(a) * d, 0.45 + Math.random() * 0.35);
          if (Math.random() < 0.6) fx.glow.emit({ x: x + Math.cos(a) * d, y: 0.02, z: z + Math.sin(a) * d, vx: 0, vy: 0.35 + Math.random() * 0.35, vz: 0, life: 0.9 + Math.random() * 0.6, s0: 0.1, s1: 0.03, a: 0.8, r: 2.6, g: 0.9, b: 0.3, drag: 0.4, fadeIn: 0.15 });
        }
      }
      for (let i = 0; i < _bub.length && ne < signEyes.length; i++) {   // пара глаз у каждого места бурления, моргает и иногда ныряет
        const [x, z] = _bub[i], g = signEyes[ne++], ph = time * 0.35 + i * 0.37 + q.L.x, open = (ph % 1) < 0.7;
        g.visible = open; g.position.set(x, 0.05, z); g.rotation.y = Math.atan2(-x, -z); g.scale.set(2.4, Math.sin(time * 3.1 + i) > 0.93 ? 0.35 : 2.4, 2.4);
        const m = murks[ne - 1]; m.visible = true; m.position.set(x, 0.015, z); m.scale.setScalar(1 + 0.08 * Math.sin(time * 2 + i));
      }
    }
    for (let i = ne; i < signEyes.length; i++) { signEyes[i].visible = false; murks[i].visible = false; }
  }

  // ---- чудики: assets/anim/chudik.glb (13 клипов), наряд кодом по seed, глаза ----
  // Один набор клипов на всех; у каждого свой микшер. Ходьба слоями: ноги от carry, верх от walk (поведение чудика, "Ходьба").
  // Тени чудики не отбрасывают (как и жители): ночью их почти нет, а каждая тень - ещё вызов отрисовки.
  let lib = null;
  // Тест руками 3, п.16 (исполнитель В): ночью чудиков видно - свечение по контуру тела (rim: чем круче поверхность к взгляду,
  // тем ярче). Сила - ctx.chudikRim.value (0 днём, 1 ночью; ставит main.js по ночному свету). Цвет - по виду чудика
  const rimU = ctx.chudikRim || (ctx.chudikRim = { value: 0 });
  const RIM_COL = { water: new THREE.Color(0.35, 0.75, 1.3), forest: new THREE.Color(0.75, 1.25, 0.35), dress: new THREE.Color(0.5, 0.85, 0.9) };
  function withRim(m, col) {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uRim = rimU; sh.uniforms.uRimCol = { value: col };
      sh.fragmentShader = 'uniform float uRim; uniform vec3 uRimCol;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n{ float rimK = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0); totalEmissiveRadiance += uRimCol * (pow(rimK, 2.0) * 0.9 + 0.06) * uRim; }');
    };
    m.customProgramCacheKey = () => 'chudik-rim';
    return m;
  }
  const LEGS = /(Hips|UpLeg|Leg|Foot|ToeBase)$/;
  Promise.all([loadGLB('anim/chudik.glb'), loadTex('chudik2/chudik.jpg')]).then(([g, tex]) => {
    if (!g) return;
    const info = g.scene.userData.anim || {}, clips = {}, meta = {}, sub = {};
    for (const c of g.animations) {
      clips[c.name] = c; meta[c.name] = c.userData || {};
      const lo = c.tracks.filter((t) => LEGS.test(t.name.split('.')[0])), up = c.tracks.filter((t) => !LEGS.test(t.name.split('.')[0]));
      sub[c.name] = { lo: new THREE.AnimationClip(c.name + '|lo', c.duration, lo), up: new THREE.AnimationClip(c.name + '|up', c.duration, up) };
    }
    let skin = null; g.scene.traverse((o) => { if (o.isSkinnedMesh) skin = o; });
    // рамка для отсечения за кадром: чудик в любой позе (руки над головой с добычей) помещается в шар у пояса
    skin.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.38, 0), 0.62); skin.frustumCulled = true;
    const mk = (tint, rim) => withRim(new THREE.MeshStandardMaterial({ map: tex, color: tint, roughness: 0.92, flatShading: true, envMapIntensity: 0.3 }), rim);
    lib = { scene: g.scene, info, k: info.scale || 1, clips, meta, sub, mats: { water: mk(0xc8d6ea, RIM_COL.water), forest: mk(0xffffff, RIM_COL.forest) },
      dressMat: withRim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true, envMapIntensity: 0.3 }), RIM_COL.dress), dressGeo: new Map(), eyeGeo: new Map() };
  });
  // наряд чудика одной сеткой со скином: детали (рога, листья, тина, глазницы) привязаны к костям головы, груди и плеч.
  // Так у каждого чудика 3 вызова отрисовки (тело, наряд, глаза), а не 8-10. Геометрия кэшируется по виду и seed (12 вариантов)
  const BONES = [['head', 'mixamorigHead', ANCHOR.head], ['chest', 'mixamorigSpine2', ANCHOR.chest], ['s0', 'mixamorigLeftShoulder', ANCHOR.chest], ['s1', 'mixamorigRightShoulder', ANCHOR.chest]];
  function dressFor(look, seed, skin) {
    const key = look + (seed % 12);
    if (lib.dressGeo.has(key)) return { geo: lib.dressGeo.get(key), eyes: lib.eyeGeo.get(key) };
    const d = dressChudik2({ kind: look, seed: seed % 12 + 1 }), sk = skin.skeleton, k = lib.k;
    const pos = [], col = [], si = [], sw = [], glowParts = [];
    const groups = { head: d.head, chest: d.chest, s0: d.shoulders[0], s1: d.shoulders[1] };
    const v = new THREE.Vector3(), sc = new THREE.Matrix4().makeScale(k, k, k);
    for (const [name, bone] of BONES) {
      const grp = groups[name], bi = sk.bones.findIndex((b) => b.name === bone); if (!grp || bi < 0) continue;
      grp.updateMatrixWorld(true);
      grp.traverse((m) => {
        if (!m.isMesh) return;
        if (d.glows.includes(m)) { glowParts.push(m); return; }
        const gg = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry, P = gg.attributes.position, C = gg.attributes.color;
        const mw = new THREE.Matrix4().multiplyMatrices(sc, m.matrixWorld);
        for (let i = 0; i < P.count; i++) {
          v.fromBufferAttribute(P, i).applyMatrix4(mw); pos.push(v.x, v.y, v.z);
          if (C) col.push(C.getX(i), C.getY(i), C.getZ(i)); else col.push(0.03, 0.03, 0.03);   // глазницы - чёрные
          si.push(bi, 0, 0, 0); sw.push(1, 0, 0, 0);
        }
      });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    geo.computeVertexNormals();
    // глаза: два огонька одной сеткой, вокруг своей середины (чтобы щуриться и моргать масштабом по высоте)
    const eg = []; for (const m of glowParts) { m.updateMatrixWorld(true); const g2 = m.geometry.clone(); g2.applyMatrix4(new THREE.Matrix4().multiplyMatrices(new THREE.Matrix4().makeTranslation(-ANCHOR.head.x, -ANCHOR.head.y, -ANCHOR.head.z), m.matrixWorld)); eg.push(g2); }
    let eyes = null;
    if (eg.length) { eyes = eg.length > 1 ? mergeGeos(eg) : eg[0]; eyes.computeBoundingBox(); const c = eyes.boundingBox.getCenter(new THREE.Vector3()); eyes.translate(-c.x, -c.y, -c.z); eyes.scale(2.6, 2.6, 2.6); eyes.userData.center = c; }   // крупнее, чем в пробе: ночью глаза - главный знак, видны с дальнего обзора
    lib.dressGeo.set(key, geo); lib.eyeGeo.set(key, eyes);
    return { geo, eyes };
  }
  function mergeGeos(list) {
    const pos = []; for (const g of list) { const gg = g.index ? g.toNonIndexed() : g, P = gg.attributes.position; for (let i = 0; i < P.count; i++) pos.push(P.getX(i), P.getY(i), P.getZ(i)); }
    const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.computeVertexNormals(); return out;
  }
  const eyeMat = { water: new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(5.0, 4.6, 3.0), fog: false }), forest: new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(6.0, 3.0, 0.6), fog: false }) };
  // тело чудика из запаса или новое
  const bodies = new Map(), spare = { water: [], forest: [] };
  let seedN = 1;
  function makeBody(look) {
    const root = cloneSkinned(lib.scene), seed = seedN++;
    let skin = null; const bones = {};
    root.traverse((o) => { if (o.isSkinnedMesh) skin = o; if (o.isBone) bones[o.name.replace('mixamorig', '')] = o; });
    skin.material = lib.mats[look]; skin.castShadow = false; skin.receiveShadow = true; skin.frustumCulled = true;
    // разброс пропорций по seed: рост, руки, голова - каждое +-10% (как в пробе lab-chudik2)
    const rnd = mulberry32(seed * 53 + 7), R = (a, b) => a + (b - a) * rnd(), k = R(0.9, 1.1);
    bones.LeftArm.scale.setScalar(R(0.9, 1.1)); bones.RightArm.scale.setScalar(bones.LeftArm.scale.x * R(0.97, 1.03)); bones.Head.scale.setScalar(R(0.9, 1.1));
    const { geo, eyes } = dressFor(look, seed, skin);
    const dress = new THREE.SkinnedMesh(geo, lib.dressMat); dress.bind(skin.skeleton, skin.bindMatrix);
    dress.position.copy(skin.position); dress.quaternion.copy(skin.quaternion); dress.scale.copy(skin.scale);
    dress.boundingSphere = skin.boundingSphere.clone(); dress.frustumCulled = true; dress.castShadow = false; skin.parent.add(dress);
    let eye = null;
    if (eyes) { eye = new THREE.Mesh(eyes, eyeMat[look]); eye.castShadow = false; eye.position.copy(eyes.userData.center); const grp = new THREE.Group(); grp.add(eye); attachChudik2Dress({ head: grp }, skin, lib.k); }
    const obj = new THREE.Group(); obj.add(root); root.scale.setScalar(k); world.add(obj);
    const b = { obj, root, skin, bones, eye, look, seed, k, mixer: new THREE.AnimationMixer(root), lo: null, up: null, pose: '', acc: 0, fc: 0, posed: false,
      upTs: R(0.9, 1.1), idleTs: R(0.9, 1.1), bangClip: rnd() < 0.5 ? 'bang' : 'bang2', side: R(-0.18, 0.18), loot: null, lootKey: '', t: 0, fade: 1 };
    return b;
  }
  function bodyFor(w) {
    let b = spare[w.look].pop() || makeBody(w.look);
    b.obj.visible = true; b.pose = ''; b.fade = 1; b.root.scale.setScalar(b.k); b.root.position.set(0, 0, 0); b.root.rotation.set(0, 0, 0); b.burnT = 0; b.lastState = ''; b.st = 0; b.flash = 0;
    if (b.eye) b.eye.visible = true;
    b.obj.scale.setScalar(w.brute ? BRUTE_S : 1);   // 28.11 громила крупнее
    b.ox = 0; b.oz = 0; b.flared = false; setLoot(b, null); bodies.set(w.id, b); return b;
  }
  function freeBody(id) { const b = bodies.get(id); if (!b) return; b.obj.visible = false; setLoot(b, null); b.mixer.stopAllAction(); b.lo = b.up = null; bodies.delete(id); spare[b.look].push(b); }
  // добыча над головой: модель груза, инструмента или светящийся шар
  function setLoot(b, loot) {
    const key = loot ? loot.kind + (loot.cargo || loot.tool || '') : '';
    if (key === b.lootKey) return; b.lootKey = key;
    if (b.loot) { b.obj.remove(b.loot); b.loot = null; }
    if (loot) { b.loot = lootMesh(loot); b.loot.scale.setScalar(loot.kind === 'tool' ? 1.4 : 1.1); b.obj.add(b.loot); }
  }
  // поза: имя -> клипы ног и верха, скорость, разовый ли. Смена - плавная (crossFade 0.3 с)
  function layer(b, part, name, ts, once, fade, phase) {
    const clip = lib.sub[name][part], act = b.mixer.clipAction(clip), cur = b[part];
    act.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); act.clampWhenFinished = once; act.setEffectiveTimeScale(ts);
    if (cur === act) return;
    act.reset(); act.setEffectiveWeight(1); act.setEffectiveTimeScale(ts); act.play();
    if (!once && phase !== undefined) act.time = phase * clip.duration;
    if (cur && fade > 0) cur.crossFadeTo(act, fade, false); else if (cur) cur.stop();
    b[part] = act;
  }
  function pose(b, name, { lo = name, up = name, ts = 1, upTs = ts, once = false, fade = 0.3, phase = Math.random() } = {}) {
    const key = name + lo + up;
    if (b.pose === key) { if (b.lo) b.lo.setEffectiveTimeScale(ts); if (b.up) b.up.setEffectiveTimeScale(upTs); return; }
    b.pose = key; layer(b, 'lo', lo, ts, once, fade, phase); layer(b, 'up', up, upTs, once, fade, lo === up ? phase : Math.random());
  }
  // клипы с ходом: timeScale = v / (скорость клипа x масштаб), ноги не скользят
  const stepTs = (b, clip, v) => v / ((lib.meta[clip].speed || 0.34) * b.k);
  // кривая корня вылезания (emerge.root): подъём из-под воды или земли
  function rootAt(t) { const r = lib.meta.emerge.root; if (!r) return [0, 0]; const f = clamp(t * r.fps, 0, r.y.length - 1), i = Math.floor(f), j = Math.min(r.y.length - 1, i + 1), u = f - i; return [r.y[i] + (r.y[j] - r.y[i]) * u, r.z[i] + (r.z[j] - r.z[i]) * u]; }

  // ---- упавшая добыча на земле (правило 7, 35): лежит и светится, днём её уносят дети ----
  const groundViews = new Map();
  function groundStep(dt) {
    const alive = new Set();
    for (const g of S.ground) {
      alive.add(g.id); let v = groundViews.get(g.id);
      if (!v) { const m = lootMesh(g.loot); m.rotation.set(0, Math.random() * TAU, g.loot.kind === 'tool' ? 1.45 : 0.25); world.add(m); v = { m, t: 0 }; groundViews.set(g.id, v); }
      v.t += dt; const y = Math.max(height(g.x, g.z), 0) + (v.m.userData.glow ? 0.08 + Math.sin(time * 2 + v.t) * 0.02 : 0.02);
      v.m.position.set(g.x, y, g.z); v.m.scale.setScalar(Math.min(1, v.t * 3) * (v.m.userData.glow ? 1.2 : 1));
    }
    for (const [id, v] of groundViews) if (!alive.has(id)) { world.remove(v.m); groundViews.delete(id); }
  }

  // ---- глаза под водой за 1 с до выхода (поведение чудика, состояние 0) ----
  const peeks = Array.from({ length: 10 }, () => { const g = new THREE.Mesh(pairGeo, eyeMat.water); g.visible = false; world.add(g); return g; });
  function peekStep() {
    let n = 0;
    if (S.isNight) for (const q of S.queue) {
      const dt0 = q.t - RULES.emergeS - S.nightT; if (dt0 > 1) break; if (n >= peeks.length) break;
      const l = S.lairs.find((x) => x.key === q.lair), rt = routeOf(q.lane, l && !l.big && l.land); if (!rt) continue;
      const g = peeks[n++], [x, z] = rt.exit, d = rt.pts[1] || [0, 0];
      g.position.set(x, Math.max(height(x, z), 0) + 0.04, z); g.rotation.y = Math.atan2(d[0] - x, d[1] - z); g.visible = true; g.scale.setScalar(0.6 + 0.4 * (1 - Math.max(0, dt0)));
    }
    for (let i = n; i < peeks.length; i++) peeks[i].visible = false;
  }

  // ---- плашка: знаки днём, ночь и итог утром ----
  const plate = document.createElement('div'); plate.className = 'hud siege'; plate.hidden = true; plate.setAttribute('role', 'status');
  plate.style.cssText = 'top: calc(var(--st) + 62px); left: 50%; transform: translateX(-50%); background: var(--panel); border: 1px solid var(--line); border-radius: 999px; padding: 7px 14px; backdrop-filter: blur(10px); font-size: 13px; font-weight: 500; white-space: nowrap; font-variant-numeric: tabular-nums;';
  document.body.appendChild(plate);
  let morningT = 0, plateTxt = '';
  const signIdx = () => [...new Set(S.lairs.filter((l) => l.sign && !l.cleared).flatMap((l) => l.roads.map((r) => SR.gateSide(S, r))))].sort();
  // стрелка: куда от костра на экране сейчас смотрят ворота стороны i (8 направлений)
  const _a = new THREE.Vector3(), _b = new THREE.Vector3();
  // по повороту камеры, а не проекцией точек: ворота за спиной камеры проецируются наоборот
  function arrowOf(i) {
    const g = gate[i], cam = ctx.camera; cam.getWorldDirection(_a); _a.y = 0; if (_a.lengthSq() < 1e-6) _a.set(0, 0, -1); _a.normalize();   // вперёд по земле = вверх по экрану
    _b.set(-_a.z, 0, _a.x);   // вправо по экрану
    const up = g.x * _a.x + g.z * _a.z, right = g.x * _b.x + g.z * _b.z, a = Math.atan2(-up, right);
    return ARROWS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
  }
  const sideLabel = (i) => arrowOf(i) + ' ' + SIDE_NAME[i];
  const signSides = () => signIdx().map(sideLabel);
  function hud(dt) {
    let txt = '';
    const dt2 = def ? def.hudText() : '';
    if (S.lost || (def && def.D.won)) txt = '';
    else if (dt2 && !S.isNight) txt = dt2;
    else if (S.isNight) txt = NIGHT_PLATE ? '밤 ' + S.night + ': 괴물 ' + S.came + ', 빼앗김 ' + S.stolen : '';   // П5 (тест руками 5, правка исполнителя П): плашки "чудиков / унесли" нет
    else if (NIGHT_PLATE && S.last && morningT > 0) { morningT -= dt; txt = '아침: 온 수 ' + S.last.came + ', ' + (S.last.stolen ? '빼앗김 ' + S.last.stolen : '빼앗긴 것 없음'); }
    else if (S.drawn === S.night + 1 && village.state >= 3) { const s = signSides(); if (s.length) txt = (S.revenge === S.drawn ? '보복: ' : '표지: ') + s.join(', '); }
    if (txt === plateTxt) return; plateTxt = txt; plate.hidden = !txt; plate.textContent = txt;
  }

  // ---- закат: куда идёт стража и откуда придут (пункты 13 и 23 теста руками) ----
  // 1) красные стрелки на земле у ворот сторон со знаками, остриём к воротам: с полудня тусклые, на закате и в начале ночи - ярко;
  //    у ворот этих сторон на закате - красное зарево;
  // 2) по колоколу на 3 с - жёлтые стрелочки от каждого сторожа к его посту и подсказка "Стража идёт к воротам со знаками";
  // 3) звук: тревожный рог с той стороны (стерео по месту ворот на экране)
  // Раунд 4, п. 8 (правка Лёши 18:17): подсказок, откуда нападут, нет - ни красных галочек и зарева у ворот, ни жёлтых
  // стрелочек стражи к постам, ни сторон в тексте колокола; рога тревоги на закате тоже нет. Колокол и уход жителей за
  // стены остаются (econ-rules.js), онбординг "Ночь! Вернись за стены" - тоже. ATTACK_HINTS = true - как было
  const ATTACK_HINTS = false;
  const chev = new THREE.Shape(); chev.moveTo(0, 0.5); chev.lineTo(0.42, -0.15); chev.lineTo(0.2, -0.15); chev.lineTo(0, 0.18); chev.lineTo(-0.2, -0.15); chev.lineTo(-0.42, -0.15); chev.closePath();
  const chevGeo = new THREE.ShapeGeometry(chev).rotateX(-Math.PI / 2);   // плоская галочка на земле, остриём к -Z
  const redMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(2.4, 0.25, 0.12), transparent: true, opacity: 0, depthWrite: false, fog: false });
  const sideArrows = gate.map(() => { const g = new THREE.Group(); for (let k = 0; k < 3; k++) { const m = new THREE.Mesh(chevGeo, redMat); m.scale.setScalar(0.62 - k * 0.08); m.renderOrder = 7; g.add(m); } g.visible = false; world.add(g); return g; });
  const guideMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(2.2, 1.7, 0.5), transparent: true, opacity: 0, depthWrite: false, fog: false });
  const GUIDE = 90, guides = new THREE.InstancedMesh(chevGeo, guideMat, GUIDE); guides.count = 0; guides.frustumCulled = false; guides.renderOrder = 7; world.add(guides);
  let guideT = 0, wasPh = 'day';
  function placeSideArrows() {
    for (let i = 0; i < gate.length; i++) {
      const g = gate[i], ux = Math.cos(g.angle), uz = Math.sin(g.angle), grp = sideArrows[i];
      grp.children.forEach((m, k) => { const r = RULES.ringR + 1.0 + k * 0.42, x = ux * r, z = uz * r; m.position.set(x, Math.max(height(x, z), 0) + 0.06, z); m.rotation.y = Math.atan2(ux, uz); });   // остриё (-Z) к костру
    }
  }
  function layGuides() {
    const es = ctx.econ && ctx.econ.state; let n = 0;
    if (es) for (const id in es.posts) {
      const p = E.byId(es, +id), q = es.posts[id]; if (!p) continue;
      const v = ctx.econ.figureOf(p.id), x0 = v ? v.x : p.x, z0 = v ? v.z : p.z, d = Math.hypot(q.x - x0, q.z - z0); if (d < 0.4) continue;
      const k = Math.min(10, Math.ceil(d / 0.45)), ry = Math.atan2(-(q.x - x0), -(q.z - z0));
      for (let j = 1; j <= k && n < GUIDE; j++) { const x = x0 + (q.x - x0) * j / k, z = z0 + (q.z - z0) * j / k; _e2.set(0, ry, 0); _q2.setFromEuler(_e2); guides.setMatrixAt(n++, _m2.compose(_v2.set(x, Math.max(height(x, z), 0) + 0.05, z), _q2, _s2.setScalar(0.32))); }
    }
    guides.count = n; guides.instanceMatrix.needsUpdate = true; return n;
  }
  const _m2 = new THREE.Matrix4(), _q2 = new THREE.Quaternion(), _e2 = new THREE.Euler(), _v2 = new THREE.Vector3(), _s2 = new THREE.Vector3();
  // текст колокола (econ.js): куда бежит стража и откуда придут - со стрелками сторон
  ctx.bellText = () => { const sides = village.state >= 3 ? signIdx() : [], es = ctx.econ && ctx.econ.state, g = es ? Object.keys(es.posts).length : 0;
    return '종! 모두 모닥불로' + (sides.length && ATTACK_HINTS ? (g ? '; 경비가 표지 있는 문으로 갑니다: ' : '; 괴물이 올 곳: ') + sides.map(sideLabel).join(', ') : ''); };
  function duskStep(dt, clk) {
    const ph = clk.phase, sides = village.state >= 3 && !S.lost ? signIdx() : [];
    if (ph !== 'day' && wasPh === 'day' && village.state >= 3) {   // колокол
      placeSideArrows();
      const n = ATTACK_HINTS ? layGuides() : 0; guideT = n ? 3.2 : 0;
      if (ATTACK_HINTS) sides.forEach((i, k) => setTimeout(() => audio.at('alarm', gate[i].x, gate[i].z), 900 + k * 900));
    }
    if (ph === 'day' && wasPh !== 'day') guideT = 0;
    if (S.drawn === S.night + 1 && ph === 'day' && clk.dayT >= RULES.noonS && clk.dayT < RULES.noonS + 0.1) placeSideArrows();
    wasPh = ph;
    // красные стрелки: день после полудня - тихо, закат и первые 25 с ночи - ярко и пульсом
    const hot = ph === 'dusk' || (S.isNight && S.nightT < 25), on = ATTACK_HINTS && sides.length && (hot || (ph === 'day' && S.drawn === S.night + 1));
    redMat.opacity = on ? (hot ? 0.55 + 0.35 * Math.sin(time * 6) : 0.32) : 0;
    for (let i = 0; i < gate.length; i++) { const vis = !!on && sides.includes(i); sideArrows[i].visible = vis; if (vis) sideArrows[i].children.forEach((m, k) => { m.position.y += 0; m.scale.setScalar((0.62 - k * 0.08) * (1 + (hot ? 0.12 * Math.sin(time * 6 - k * 1.2) : 0))); }); }
    if (ATTACK_HINTS && hot && sides.length) for (const i of sides) if (Math.random() < dt * 10) { const g = gate[i], a = Math.random() * TAU; fx.glow.emit({ x: g.x + Math.cos(a) * 0.4, y: height(g.x, g.z) + 0.1, z: g.z + Math.sin(a) * 0.4, vx: 0, vy: 0.5 + Math.random() * 0.4, vz: 0, life: 1.2, s0: 0.22, s1: 0.06, a: 0.7, r: 2.8, g: 0.35, b: 0.12, drag: 0.4, fadeIn: 0.2 }); }
    guideT = Math.max(0, guideT - dt); guideMat.opacity = Math.min(1, guideT / 0.8) * (0.75 + 0.25 * Math.sin(time * 9)); guides.visible = guideT > 0;
  }

  // ---- меню ворот (пункт 13): прочность и кто стоит на посту ночью; сломанные - построить заново ----
  function gateTap(ray, sx, sy) {
    const h = groundHit(ray); if (!h || !ctx.econ || !ctx.econ.openMenu) return false;
    let best = -1, bd = 0.85; for (const p of S.plots) { const g = gate[p.i], d = Math.hypot(g.x - h.x, g.z - h.z); if (d < bd && p.state !== 'none') { bd = d; best = p.i; } }
    if (best < 0) return false;
    const p = S.plots[best], es = ctx.econ.state, posts = es ? Object.entries(es.posts).filter(([, q]) => q.side === best) : [];
    const sp = posts.filter(([id]) => { const g = E.byId(es, +id); return g && g.tool === 'spear'; }).length, ar = posts.length - sp, signed = signIdx().includes(best);
    const st = p.state === 'broken' ? '부서짐' : p.state === 'building' ? (p.repair ? '다시 짓는 중' : '짓는 중') : '내구도 ' + Math.max(0, Math.round(SR.gateHP(p) - p.dmg)) + ' / ' + SR.gateHP(p);
    const sub = '문: ' + st + '. 밤 근무: 궁수 ' + ar + ', 창병 ' + sp + (signed ? '.' : '. 이쪽에는 표지가 없어요 - 경비가 오지 않습니다.') + ' 경비는 종이 울리면 표지 있는 문으로 알아서 갑니다.';
    const items = p.state === 'broken' ? [{ type: 'gate', icon: ICON.gate, label: '다시 짓기', cost: RULES.repairCost, ok: SR.canBuild(S, best) && ctx.faith.n >= RULES.repairCost, note: ctx.faith.n >= RULES.repairCost ? '' : '믿음이 부족해요', go: () => build(best) }]
      : [{ type: 'info', icon: ICON.info, label: '궁수 ' + ar + ', 창병 ' + sp, ok: false, note: '근무 중' }];
    ctx.econ.openMenu('문: ' + sideLabel(best), items, sx, sy, 'gate' + best, sub);
    return true;
  }
  const _gp = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), _gh = new THREE.Vector3();
  function groundHit(ray) { let y = 0.6; for (let k = 0; k < 3; k++) { _gp.constant = -y; if (!ray.intersectPlane(_gp, _gh)) return null; y = Math.max(0, height(_gh.x, _gh.z)); } return _gh; }

  // ---- экран проигрыша (правило 44) ----
  const lose = document.createElement('div'); lose.className = 'hud siege-lose'; lose.hidden = true; lose.setAttribute('role', 'alertdialog');
  lose.style.cssText = 'position:fixed;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;background:rgba(8,6,10,.55);backdrop-filter:blur(3px)';
  lose.innerHTML = '<div style="background:var(--panel,rgba(28,20,14,.9));border:1px solid var(--line,rgba(243,234,217,.2));border-radius:16px;padding:22px 26px;max-width:320px;text-align:center;color:var(--ink,#f3ead9)"><h2 style="margin:0 0 8px;font-size:22px">모닥불이 꺼졌습니다</h2><p style="margin:0 0 16px;font-size:14px;opacity:.85"></p><button type="button" style="font:inherit;font-size:15px;padding:10px 18px;border-radius:10px;border:1px solid rgba(243,234,217,.25);background:rgba(255,190,110,.18);color:inherit;cursor:pointer;min-height:44px">다시 시작</button></div>';
  document.body.appendChild(lose);
  lose.querySelector('button').addEventListener('click', () => { clearSave(); if (def) def.clearSave(); if (ctx.restartGame) ctx.restartGame(); else location.reload(); });
  function showLose() {
    lose.querySelector('p').textContent = '밤 ' + S.night + '. 괴물들이 마을을 털었습니다: 믿음, 구슬, 도구를 빼앗기고 불이 꺼졌습니다.';
    lose.hidden = false; life.fireOut && life.fireOut(); audio.at('whoosh', 0, 0);
    for (let i = 0; i < 30; i++) fx.smoke((Math.random() - 0.5) * 0.4, height(0, 0) + 0.3, (Math.random() - 0.5) * 0.4, 0.8);
  }

  // ---- память ----
  // ревью: "Начать заново" (clearSave) - до перезагрузки страницы больше не пишем, как onboard wiped (иначе ночь или стройка
  // между стиранием и перезагрузкой записали бы старую партию снова)
  let wiped = false;
  function save() { if (!persist || wiped) return; try { localStorage.setItem(KEY, JSON.stringify(SR.serialize(S))); } catch (err) { /* нет памяти */ } }
  function clearSave() { wiped = true; try { localStorage.removeItem(KEY); } catch (err) { /* нет памяти */ } }
  if (persist) { try { SR.deserialize(S, JSON.parse(localStorage.getItem(KEY) || 'null')); } catch (err) { /* испорченная запись */ } }
  let def = null;
  refresh(true);
  // оборона (defense.js): сторожа, башни, поход, победа. Нажатия на места башен и логова приходят через econ.js tap
  def = createDefenseView(ctx, { S, lairs, routeOf, persist });
  raidRef.D = def.D;   // 27.11 поход ночью: ворота пропускают вернувшийся отряд
  ctx.siegeTap = (ray, sx, sy) => def.tap(ray, sx, sy) || gateTap(ray, sx, sy);
  ctx.siegeHover = (ray) => def.hover(ray);
  ctx.saveSiege = () => save();

  // ---- нажатие ----
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
  function pick(ray) {
    let y = 0.6;
    for (let k = 0; k < 3; k++) { plane.constant = -y; if (!ray.intersectPlane(plane, hit)) return -1; y = Math.max(0, height(hit.x, hit.z)); }
    const r = Math.hypot(hit.x, hit.z); if (Math.abs(r - RULES.ringR) > 0.8) return -1;
    const a = wrapA(Math.atan2(hit.z, hit.x));
    for (const p of S.plots) { const d = wrapA(a - p.a0); if (d < p.a1 - p.a0 && SR.canBuild(S, p.i)) return p.i; }
    return -1;
  }
  // нажали на участок: плата и работа плотникам. 'ok' - стройка пошла, 'nofaith' - веры нет, 'no' - нельзя
  function build(i, quiet = false) {
    const res = SR.startBuild(S, i, (n) => { if (ctx.faith.n < n) return false; for (let k = 0; k < n; k++) life.spend(); return true; });
    if (res === 'ok') {
      if (S.plots[i].up) orderUp(S.plots[i]); else orderWork(S.plots[i]);
      layPegs(); save();
      const any = ctx.econ && ctx.econ.state && ctx.econ.state.people.some((p) => p.role === 'carpenter');
      if (ctx.econ && ctx.econ.toast && !quiet) ctx.econ.toast((S.plots[i].up ? '문이 더 튼튼해졌어요 (레벨 ' + (S.plots[i].level + 1) + ')' : S.plots[i].repair ? '문: 다시 짓는 중' : S.plots[i].wicket ? '쪽문 달린 성벽' : '문') + ': ' + (any ? '목수들이 갑니다' : '목수를 기다립니다 - 목공소에서 망치를 사세요'));
    }
    return res;
  }

  // ---- цели для правил: экономика дня (econ-rules.js) ----
  const ES = () => ctx.econ && ctx.econ.state;
  const env = {
    routes: routeOf,
    targets: () => { const l = ES() ? withKit(E.nightTargets(ES())) : (ctx.faith.n > 0 ? [{ key: 'faith', kind: 'faith', x: 0, z: 0 }] : []); return ctx.spirit ? l.concat(ctx.spirit.targets()) : l; },
    take: (t) => (t.kind === 'tribute' ? (ctx.spirit ? ctx.spirit.take(t) : null) : ES() ? E.nightTake(ES(), t) : (t.kind === 'faith' && ctx.faith.n > 0 ? (ctx.faith.n--, { kind: 'faith' }) : null)),
    // направление "Дух" (spirit.js): где дух и что с ним делает удар; без духа (SPIRIT_ON = false) - null, как раньше
    spirit: () => (ctx.spirit ? ctx.spirit.chase() : null),
    hitSpirit: (w) => { if (ctx.spirit) ctx.spirit.hitSpirit(w); },
    get unarmed() { return !!ctx.spirit; },   // Д31: с духом внутри кольца бьют и жителя без инструмента (делают бродягой)
    // тест руками 6, Б2 (RULES.hitSteps): 1-й удар уносит инструмент, 2-й - одно очко из сумки и делает бродягой; остаток сумки падает
    hit: (t) => { if (!ES()) return null; if (!RULES.hitSteps) { dropBag(t); return E.nightHit(ES(), t); }
      const loot = E.nightHit(ES(), t, undefined, { steps: true }), p = E.byId(ES(), t.p); if (p && p.kind === 'tramp') dropBag(t); return loot; },
    canDouse: () => (ES() ? E.canDouse(ES()) : ctx.faith.n <= 0 && ctx.faith.ripe <= 0),
  };

  // тест руками 5, Б5: у жителя видно, что в руках (лук или копьё: копьё держит 2 удара, siege-rules.js knock) и сколько в сумке;
  // удар по жителю с сумкой выбивает её очки на землю - чудик хватает их первыми, остальное утром несут дети
  function withKit(list) {
    const es = ES(); for (const t of list) if (t.kind === 'person') { const p = E.byId(es, t.p); t.toolKind = p && p.tool ? p.tool : null; t.bag = p && p.bag > 0 ? p.bag : 0; }
    return list;
  }
  function dropBag(t) {
    const p = t.kind === 'person' ? E.byId(ES(), t.p) : null; if (!p || !(p.bag > 0)) return;
    for (let k = 0; k < p.bag; k++) { const a = k * 2.4 + p.id; SR.dropAt(S, { kind: 'faith' }, p.x + Math.cos(a) * 0.25, p.z + Math.sin(a) * 0.25); }
    p.bag = 0;
  }
  // ---- кадр ----
  let raidCycle = false, villageWas = village.state, peg0 = -1, lostShown = false;
  const threat = [], tpool = []; life.setThreats && life.setThreats(threat);
  function update(dt) {
    time += dt;
    refresh(false);
    ringsStep(dt);
    // правило 2: отсчёт первого дня - с подъёма долины (не при восстановлении из сохранения и не в ?all)
    if (village.state >= 3 && villageWas >= 1 && villageWas < 3 && time > 1 && ctx.clock && ctx.clock.set) ctx.clock.set(0.5);
    villageWas = village.state;
    const clk = ctx.clock || { dayT: 0, phase: 'day' }, up = village.state >= 3;
    // полдень: жребий логов и знаки (правила 32, 34)
    if (up && clk.phase === 'day' && clk.dayT >= RULES.noonS && S.drawn !== S.night + 1 && !S.lost) { SR.noonDraw(S, S.night + 1); }
    // конец заката: за 3.83 с до ночи вылезают первые; рассвет - все бегут
    if (clk.phase === 'day') { if (S.isNight) { SR.dawn(S); morningT = 7; save(); rebuildBroken(); } raidCycle = false; }
    else if (!raidCycle && !S.isNight && (clk.phase === 'night' || clk.dayT >= RULES.dayS + RULES.duskS - RULES.emergeS)) { raidCycle = true; if (SR.beginNight(S, { ready: up })) save(); }
    // ворота: работа плотников -> прогресс участка
    for (const p of S.plots) {
      if (p.up && p.state === 'built') {   // улучшение ворот: работа плотников -> уровень
        const ju = ctx.econ && ctx.econ.workOf ? ctx.econ.workOf(upKey(p.i)) : null;
        if (ju) p.up.t = ju.work / ju.need * p.up.need; else if (p.up.ordered || !ctx.econ) { if (SR.workUp(S, p.i, p.up.ordered ? p.up.need : dt)) save(); } else orderUp(p);
      }
      if (p.state !== 'building') continue;
      const j = ctx.econ && ctx.econ.workOf ? ctx.econ.workOf(workKey(p.i)) : null;
      if (j) p.t = j.work / j.need * p.need;
      else if (p.ordered || !ctx.econ) SR.workOn(S, p.i, p.ordered ? p.need : dt);
      else orderWork(p);   // из сохранения или после перезапуска: работа снова в очередь
    }
    def.stepRules(dt);
    SR.step(S, dt, env);
    if (SR.RING_SOLID) for (const p of S.plots) held[p.i] = SR.besieged(S, p.i);   // 27.11 кольцо: ворота с чудиком у входа закрыты
    for (const ev of S.events) onEvent(ev);
    S.events.length = 0;
    if (S.lost && !lostShown) { lostShown = true; if (S.lostBy !== 'spirit') showLose(); }   // дух уничтожен - свой экран (spirit.js)
    signStep(dt); peekStep(); groundStep(dt);
    // колышки светятся, когда есть вера
    const glow = ctx.faith.n > 0 ? 0.55 + 0.35 * Math.sin(time * 3.2) : 0;
    if (glow !== peg0) { peg0 = glow; pegMat.emissiveIntensity = glow; flagMat.emissiveIntensity = glow * 0.8; pegMat.color.setHex(glow > 0 ? 0xf0dcae : 0xb9a47c); }
    wallStep(dt); duskStep(dt, clk);
    walkersStep(dt); separate(dt);
    def.update(dt);
    hud(dt);
  }
  // Утро после пролома (решение Лёши 21:51, пункт 20): сломанные ворота встают в очередь сами и первыми - плотники строят их
  // заново раньше новых зданий. Платят как за починку (1 вера); веры нет - ворота ждут нажатия, как раньше.
  // взял пока: заказ на рассвете за веру игрока, без подтверждения
  function rebuildBroken() {
    const br = S.plots.filter((p) => p.state === 'broken'); if (!br.length) return;
    let n = 0; for (const p of br) if (build(p.i, true) === 'ok') n++;
    if (ctx.econ && ctx.econ.toast) ctx.econ.toast(n ? '아침: 목수들이 부서진 문부터 다시 짓습니다 (' + n + ')' : '문이 부서졌어요: 입구를 눌러 다시 지으세요 - ' + RULES.repairCost + ' 믿음', 4.5);   // 27.11 ревью 7: цена из правил (было '1 вера' при repairCost 3)
  }
  // стены растут из земли за время стройки; ворота днём открыты, ночью закрыты, сломанные распахнуты и покосились
  function wallStep(dt) {
    stoneStep(dt);   // В3 (7): камень у ворот 3
    for (const p of S.plots) {
      let w = walls[p.i];
      if (!w) { if (p.state === 'none' || !p.land) continue; w = walls[p.i] = makeWall(p); w.k = p.state === 'building' ? 0 : 1; w.group.position.y = p.state === 'building' ? -0.95 : 0; }
      const k = p.state === 'building' && !p.repair ? p.t / p.need : p.state === 'none' ? 0 : 1, e = smooth(0, 1, k);
      if (Math.abs(e - w.k) > 1e-4) { w.k = e; w.group.position.y = -0.95 * (1 - e); }
      if (p.state === 'building' && p.t > 0 && Math.random() < dt * 4) fx.smoke(gate[p.i].x + (Math.random() - 0.5) * 1.6, height(gate[p.i].x, gate[p.i].z), gate[p.i].z + (Math.random() - 0.5) * 1.6, 0.3);
      const want = (p.state === 'built' || (p.state === 'building' && p.repair)) && (S.shut || held[p.i]) ? 0 : 0.85;   // 27.11 кольцо: и днём, пока у ворот чудик
      w.open = lerp(w.open, want, 1 - Math.exp(-dt * (p.state === 'broken' ? 9 : 2.5)));
      w.jolt = Math.max(0, w.jolt - dt * 4);
      if (WALL_FOLLOW && (w.followT -= dt) <= 0) { w.followT = 0.5; wallFollow(p, w); }   // В3: колья стоят на земле, даже если она поднялась позже
      if (GATE_MODELS) { const lv = Math.max(1, p.level); if (lv !== w.gateLv) {   // В4: новая модель ворот на месте старой
        const o = w.gate, ng = gateOf(p, lv); ng.position.copy(o.position); ng.rotation.order = 'YXZ'; ng.rotation.copy(o.rotation); ng.visible = o.visible;
        w.group.remove(o); o.traverse((m) => { if (m.isMesh) m.geometry.dispose(); }); w.group.add(ng); w.gate = ng; w.gateLv = lv; w.gateTris = tris(ng); } }
      else { const gs = 1 + 0.14 * (Math.max(1, p.level) - 1); if (w.gate.scale.y !== gs) w.gate.scale.set(1, gs, 1 + 0.5 * (gs - 1)); }   // ворота выше уровнем - выше и толще
      // сломанные ворота (пункт 20) не распахнуты, а повалены: створки падают внутрь, в проёме обломки.
      // Пока их строят заново - встают по ходу работы
      // 27.11 кольцо: ночью чинящиеся ворота стоят закрытыми (правила: их колотят, как целые) - не лежат, пока их бьют
      const fallTo = p.state === 'broken' ? 1 : p.state === 'building' && p.repair ? (SR.RING_SOLID && S.shut ? 0 : 1 - p.t / p.need) : 0;
      w.fall += (fallTo - w.fall) * (1 - Math.exp(-dt * (fallTo > w.fall ? 7 : 3)));
      const down = w.fall > 0.02;
      w.gate.userData.setOpen(down ? 0.05 : Math.max(0, Math.min(1.2, w.open + (p.dmg > 0 && p.state === 'built' && S.shut ? 0.03 * Math.sin(time * 23) * w.jolt : 0))));
      if (w.gate.userData.update && w.gate.visible) w.gate.userData.update(time);   // В1 (7): вымпелы ворот на ветру
      w.gate.rotation.x = -w.fall * 1.42; w.gate.position.y = height(gate[p.i].x, gate[p.i].z) - 0.02 - w.fall * 0.05;
      w.deb.visible = down;
    }
  }
  // чудики: место, клип, глаза, добыча. Тела тех, кого в правилах уже нет, - в запас
  const _hl = new THREE.Vector3(), _hr = new THREE.Vector3(), _hh = new THREE.Vector3(), _pt = { x: 0, z: 0, dx: 0, dz: 1 };
  function walkersStep(dt) {
    const alive = new Set(); for (const w of S.walkers) if (w.state !== 'gone') alive.add(w.id);
    for (const id of [...bodies.keys()]) if (!alive.has(id)) freeBody(id);
    threat.length = 0;
    if (!lib) return;
    // ряды у ворот: передний ряд (до 3) колотит, остальные стоят и чешутся (картинка, прочность считает всех)
    const rows = new Map();
    for (const w of S.walkers) if (w.state === 'bang') { const k = SR.sideW(S, w); if (!rows.has(k)) rows.set(k, []); rows.get(k).push(w); }
    for (const list of rows.values()) list.sort((a, c) => a.id - c.id).forEach((w, i) => { w.row = Math.floor(i / 3); w.col = (i % 3) - 1; });
    crowd.length = 0;
    for (const w of S.walkers) {
      if (w.state === 'gone') continue;
      const b = bodies.get(w.id) || bodyFor(w);
      if (b.lastState !== w.state) { b.lastState = w.state; b.st = 0; onState(w, b); }
      b.st += dt;
      placeBody(w, b, dt);
      animBody(w, b, dt);
      if (!['emerge', 'sink', 'dead', 'burn', 'gone', 'dive'].includes(w.state)) crowd.push(b);
      if (!['dead', 'burn', 'dive', 'sink', 'emerge', 'defend'].includes(w.state)) { const t = tpool[threat.length] || (tpool[threat.length] = { x: 0, z: 0, bang: false, inside: false }); t.x = w.x; t.z = w.z; t.bang = w.state === 'bang'; t.inside = w.passed; threat.push(t); }
    }
  }
  // Раздвижка толпы (пункт 21 теста руками: чудики сливались): тела ближе 0.3 друг к другу расталкиваются, сдвиг сглажен.
  // Колотящие у ворот стоят рядами (их не двигаем, но они толкают других)
  const crowd = [], SEP = 0.3;
  function separate(dt) {
    for (const b of crowd) { b.tx = 0; b.tz = 0; }
    for (let i = 0; i < crowd.length; i++) for (let j = i + 1; j < crowd.length; j++) {
      const a = crowd[i], c = crowd[j], dx = c.obj.position.x - a.obj.position.x, dz = c.obj.position.z - a.obj.position.z, d = Math.hypot(dx, dz);
      if (d >= SEP) continue;
      const k = (SEP - d) / 2, ux = d > 1e-4 ? dx / d : Math.cos(a.seed + c.seed), uz = d > 1e-4 ? dz / d : Math.sin(a.seed + c.seed);
      const fa = a.lastState === 'bang' ? 0 : c.lastState === 'bang' ? 2 : 1, fc = c.lastState === 'bang' ? 0 : a.lastState === 'bang' ? 2 : 1;
      a.tx -= ux * k * fa; a.tz -= uz * k * fa; c.tx += ux * k * fc; c.tz += uz * k * fc;
    }
    const e = 1 - Math.exp(-dt * 8);
    for (const b of crowd) { b.ox += (b.tx - b.ox) * e; b.oz += (b.tz - b.oz) * e; if (Math.abs(b.ox) + Math.abs(b.oz) < 1e-4) continue; const p = b.obj.position; p.x += b.ox; p.z += b.oz; p.y = Math.max(height(p.x, p.z), -0.05); }
  }
  // место и поворот тела по правилам; на дороге - со сдвигом вбок, чтобы толпа не стояла в одной точке
  function placeBody(w, b, dt) {
    let x = w.x, z = w.z, dx, dz;
    if (!w.free) { SR.pointAt(w.route, w.d, _pt); dx = _pt.dx; dz = _pt.dz; x += -dz * b.side; z += dx * b.side; }
    else { const tx = w.tgt ? w.tgt.x : 0, tz = w.tgt ? w.tgt.z : 0, l = Math.hypot(tx - x, tz - z) || 1; dx = (tx - x) / l; dz = (tz - z) / l; }
    const out = w.state === 'out' || w.state === 'flee' || w.state === 'dive';
    if (out && w.free) { SR.pointAt(w.route, w.backD, _pt); const l = Math.hypot(_pt.x - x, _pt.z - z) || 1; dx = -(_pt.x - x) / l; dz = -(_pt.z - z) / l; }
    if (w.state === 'bang') {   // ряды перед воротами: передний вплотную, следующие на 0.35 дальше
      SR.pointAt(w.route, w.route.ring - RULES.gateGap - (w.row || 0) * 0.35 - 0.12, _pt); dx = _pt.dx; dz = _pt.dz;
      x = _pt.x - dz * (w.col || 0) * 0.26; z = _pt.z + dx * (w.col || 0) * 0.26;
    }
    // хватает или бьёт снаружи: тянется к цели в сторону от дороги
    if ((w.state === 'grab' || w.state === 'hit') && w.tgt && !w.free) { const ox = w.tgt.x - x, oz = w.tgt.z - z, l = Math.hypot(ox, oz) || 1, k = Math.min(0.55, Math.max(0, l - 0.3)) * Math.min(1, b.st * 3); x += ox / l * k; z += oz / l * k; dx = ox / l; dz = oz / l; }
    let y = Math.max(height(x, z), w.sea ? -0.05 : -9);
    // вылезание: корень по кривой emerge.root (под водой или землёй -> на корточках)
    if (w.state === 'emerge') { const [ry, rz] = rootAt(Math.min(b.st, 3.83)); y += ry * b.k; x += dx * rz * b.k; z += dz * rz * b.k; }
    // 27.11 вылазка: защитник ждёт своей очереди под землёй (rAge < 0) и выскакивает за sortie.emerge с по той же кривой
    else if (w.state === 'defend' && w.sortie) { const E = DRULES.raid.sortie.emerge, a = w.rAge || 0; if (a < 0) y -= 0.75 * b.k; else if (a < E) { const [ry, rz] = rootAt(a / E * 3.83); y += ry * b.k; x += dx * rz * b.k; z += dz * rz * b.k; } }
    else if (w.state === 'sink') y -= Math.min(1, b.st * 1.2) * 0.8 * b.k;
    else if (w.state === 'dive') y -= Math.min(1, b.st / (w.fled ? RULES.diveRunS : RULES.diveS)) * 0.75 * b.k;
    else if (w.state === 'dead' || w.state === 'burn') { const t0 = w.state === 'burn' ? 1.0 + 3.0 : 2.6; if (b.st > t0) y -= (b.st - t0) * 0.5; }
    b.obj.position.set(x, y, z);
    const want = Math.atan2(out ? -dx : dx, out ? -dz : dz);
    b.obj.rotation.y = w.state === 'emerge' || b.pose === '' ? want : turnTo(b.obj.rotation.y, want, 1 - Math.exp(-dt * 10));
  }
  const turnTo = (a, b, k) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return a + d * k; };
  // смена состояния: клип и эффекты (вылезание - брызги или комья, нырок - всплеск, гибель - падение)
  function onState(w, b) {
    const x = w.x, z = w.z, y = Math.max(height(x, z), 0);
    if (w.state === 'emerge') { for (let i = 0; i < 10; i++) w.sea ? fx.spray(x + (Math.random() - 0.5) * 0.4, 0.03, z + (Math.random() - 0.5) * 0.4, 0.5) : dirt(x, y, z); audio.at(w.sea ? 'splash' : 'plop', x, z, 0.6); }
    if (w.state === 'dive') { for (let i = 0; i < 8; i++) w.sea ? fx.spray(x, 0.03, z, 0.6) : dirt(x, y, z); }
    if (w.state === 'grab' && w.tgt && w.tgt.kind === 'fire') audio.at('whoosh', 0, 0);
  }
  function dirt(x, y, z) { fx.soft.emit({ x, y: y + 0.05, z, vx: (Math.random() - 0.5) * 1.2, vy: 0.8 + Math.random() * 1.2, vz: (Math.random() - 0.5) * 1.2, life: 0.8 + Math.random() * 0.5, s0: 0.08, s1: 0.18, a: 0.6, r: 0.33, g: 0.25, b: 0.16, grav: 4, drag: 0.3, fadeIn: 0.05 }); }
  // клип по состоянию (поведение чудика, таблица состояний), глаза, добыча над головой; скелет обновляется реже вдали
  function animBody(w, b, dt) {
    const st = w.state, loot = w.loot;
    if (st === 'emerge') pose(b, 'emerge', { once: true, fade: 0 });
    else if (st === 'in' && w.chasing) pose(b, 'run', { lo: 'run', up: 'run', ts: stepTs(b, 'run', w.speed), upTs: stepTs(b, 'run', w.speed), fade: 0.2 });   // гонится за духом
    else if (st === 'in') pose(b, 'walk', { lo: 'carry', up: 'walk', ts: stepTs(b, 'carry', w.speed), upTs: b.upTs });
    else if (st === 'out') pose(b, loot ? 'carry' : 'walk', { lo: 'carry', up: loot ? 'carry' : 'walk', ts: stepTs(b, 'carry', w.speed), upTs: loot ? stepTs(b, 'carry', w.speed) : b.upTs });
    else if (st === 'bang') pose(b, (w.row || 0) === 0 ? b.bangClip : (w.id % 5 < 3 ? 'idle' : 'idle2'), { ts: b.idleTs, fade: 0.2 });
    else if (st === 'grab') pose(b, 'grab', { once: true });
    else if (st === 'hit') pose(b, 'bang2', { once: true, ts: 1.2 * 1.3 / SR.RULES.hitS, phase: 0 });   // 27.11: клип под замах hitS (было ts 1.2 при 1.3 с)
    else if (st === 'cheer') pose(b, 'cheer', { ts: 1 });
    else if (st === 'scratch') pose(b, 'idle2', { ts: 1, phase: 0 });
    else if (st === 'flee') pose(b, 'run', { lo: 'run', up: loot ? 'carry' : 'run', ts: stepTs(b, 'run', w.speed), upTs: loot ? 1 : stepTs(b, 'run', w.speed), fade: 0.2 });
    else if (st === 'dive') pose(b, 'crawl', { ts: w.fled ? 2 : 1, fade: 0.2 });
    else if (st === 'dead') pose(b, 'fall', { once: true, fade: 0.15 });
    // 27.11 вылазка: выход - клип вылезания, ускоренный под sortie.emerge (3.83 с -> 0.5 с); до своей очереди клип стоит на первом кадре
    else if (st === 'defend' && w.sortie && (w.rAge || 0) < DRULES.raid.sortie.emerge) pose(b, 'emerge', { once: true, fade: 0, phase: 0, ts: (w.rAge || 0) < 0 ? 0.0001 : 3.83 / DRULES.raid.sortie.emerge });
    else if (st === 'defend' && w.moving && w.sortie) pose(b, 'run', { lo: 'run', up: 'run', ts: stepTs(b, 'run', DRULES.raid.defSpeed || 0.6), upTs: stepTs(b, 'run', DRULES.raid.defSpeed || 0.6), fade: 0.15 });   // 27.11 вылазка: бегом на воина
    else if (st === 'defend' && w.moving) pose(b, 'walk', { lo: 'carry', up: 'walk', ts: stepTs(b, 'carry', DRULES.raid.defSpeed || 0.6), upTs: b.upTs, fade: 0.2 });   // Б7: защитник идёт на воина
    else if (st === 'defend' && w.swing) pose(b, 'bang2', { once: true, ts: 1.2 * 1.3 / DRULES.raid.defWind, phase: 0 });   // Б7: замах по воину; 27.11: клип под замах defWind (было ts 1.2 при 1.3 с)
    else if (st === 'defend') pose(b, b.bangClip, { ts: b.idleTs * 1.15, fade: 0.2 });   // защитник логова машет на отряд
    else if (st === 'burn') pose(b, b.st < 1 ? 'scared' : 'fall', { once: true, fade: 0.2 });
    // сгорание на солнце: огонь и дым на теле
    // пункт 9: огонь крупнее и гуще, со вспышкой в начале; дым столбом - видно с обзора острова
    if (st === 'burn') { b.burnT = (b.burnT || 0) + dt; const p = b.obj.position; if (!b.flared) { b.flared = true; for (let i = 0; i < 14; i++) fx.flame(p.x, p.y + 0.2, p.z, 1.1); audio.at('whoosh', p.x, p.z); } const n = b.st < 3.5 ? 4 : 2; for (let i = 0; i < n; i++) if (Math.random() < dt * 40) fx.flame(p.x + (Math.random() - 0.5) * 0.3, p.y + 0.05 + Math.random() * 0.45, p.z + (Math.random() - 0.5) * 0.3, 0.95); if (Math.random() < dt * 14) fx.smoke(p.x, p.y + 0.55, p.z, 0.6); }
    // на рассвете бегущие дымятся: солнце жжёт, кто не успеет за 12 с - вспыхнет (правило 7)
    else if (st === 'flee' && !S.isNight) { const p = b.obj.position; if (Math.random() < dt * (3 + S.dawnT * 0.6)) fx.smoke(p.x, p.y + 0.45, p.z, 0.25 + S.dawnT * 0.02); if (S.dawnT > 6 && Math.random() < dt * S.dawnT * 0.8) fx.flame(p.x, p.y + 0.3, p.z, 0.45); }
    // тает: убитый и сгоревший уходят в землю и сжимаются
    if ((st === 'dead' && b.st > 2.4) || (st === 'burn' && b.st > 3.6)) b.root.scale.setScalar(b.k * Math.max(0.01, 1 - (b.st - (st === 'dead' ? 2.4 : 3.6)) * 0.9));
    // глаза: идёт - ровно; колотит - вспыхивают; несёт - прищур; бежит - тускнеют; мёртвый - гаснут
    if (b.eye) {
      const e = b.eye; let sy = 1, s = 1;
      if (st === 'bang' && (w.row || 0) === 0) { b.flash = Math.max(0, b.flash - dt * 4); if (Math.random() < dt * 0.9) { b.flash = 1; const wl = walls[SR.sideW(S, w)]; if (wl) wl.jolt = 1; const g = gate[SR.sideW(S, w)]; for (let i = 0; i < 2; i++) fx.spark(g.x, height(g.x, g.z) + 0.35, g.z, 1.6, 1.2, 0.7); } s = 1 + b.flash * 0.6; }
      else if (loot) sy = 0.45; else if (st === 'flee') s = 0.75;
      if (Math.sin(time * 1.7 + b.seed * 3.1) > 0.985) sy *= 0.1;   // моргнул
      e.visible = st !== 'dead' && !(st === 'burn' && b.st > 1.5) && !(st === 'dive' && b.st > 0.6);
      e.scale.set(s, s * sy, s);
    }
    setLoot(b, loot && st !== 'grab' ? loot : null);
    // вздрагивание от попадания (поведение чудика, решение 17:26): рывок назад 0.2 с поверх клипа, шаг не останавливается
    if (b.jolt > 0) { b.jolt = Math.max(0, b.jolt - dt); b.root.rotation.x = -0.32 * Math.sin(Math.PI * (1 - b.jolt / 0.2)); } else if (b.root.rotation.x) b.root.rotation.x = 0;
    // скелет: за кадром не обновляем, вдали - раз в 2-4 кадра (тот же приём, что у жителей, villager-rig.js rigView)
    b.acc = Math.min(b.acc + dt, 2);
    const every = rigView.every(b.obj.position, b.k * 1.4);
    if (!every) return;
    if (++b.fc < every && b.posed) return;
    b.fc = 0; b.posed = true; b.mixer.update(b.acc); b.acc = 0;
    if (b.loot) {   // добыча в руках, между кистями (пункт 8 теста руками: висела над головой, а клип несёт её на руках)
      b.bones.LeftHand.getWorldPosition(_hl); b.bones.RightHand.getWorldPosition(_hr); _hl.add(_hr).multiplyScalar(0.5);
      b.obj.worldToLocal(_hl); b.loot.position.copy(_hl); b.loot.position.y -= 0.03 * b.k;
      if (b.loot.userData.glow) b.loot.scale.setScalar(1.1 + 0.15 * Math.sin(time * 6));
    }
  }
  function onEvent(ev) {
    if (ev.type === 'built') { save(); const g = gate[ev.plot]; audio.at('build', g.x, g.z); }
    else if (ev.type === 'stolen') { const y = Math.max(height(ev.x, ev.z), 0) + 0.8; for (let i = 0; i < 8; i++) fx.spark(ev.x, y, ev.z, 3.4, 2.6, 0.9); }
    else if (ev.type === 'broken') { const g = gate[ev.plot], y = height(g.x, g.z); for (let i = 0; i < 6; i++) fx.smoke(g.x, y + 0.2, g.z, 0.35); for (let i = 0; i < 14; i++) fx.spark(g.x, y + 0.5, g.z, 2.2, 1.4, 0.6); audio.at('whoosh', g.x, g.z); save();
      // 27.11 кольцо: пролом видно и словами - игрок не всегда смотрит на ворота, когда их ломают
      if (SR.RING_SOLID && ctx.econ && ctx.econ.toast) ctx.econ.toast('문이 부서졌어요: ' + sideLabel(ev.plot) + ' - 괴물이 마을로 들어옵니다', 4.5); }
    // 27.11 кольцо: ворота на починке сломали снова - работа плотников пропала (утром их заказывают заново, rebuildBroken)
    else if (ev.type === 'repairLost') { const es = ES(); if (es) E.cancelWork(es, workKey(ev.plot)); }
    // 27.11 кольцо: вошли через участок, который ещё строится (законная дыра, но игрок мог считать стену готовой)
    else if (ev.type === 'breach' && ev.why === 'open' && SR.RING_SOLID) { const p = S.plots[ev.plot]; if (p && p.state === 'building' && ctx.econ && ctx.econ.toast) ctx.econ.toast('울타리를 짓는 곳으로 괴물이 들어왔어요: ' + sideLabel(ev.plot), 4.5); }
    else if (ev.type === 'shot') { const b = bodies.get(ev.id); if (b) { b.flash = 1; b.jolt = 0.2; } const w = S.walkers.find((q) => q.id === ev.id); if (w && w.state !== 'dead') audio.at('chudikHurt', w.x, w.z); }   // попадание: вздрогнул, не останавливаясь
    // звуки чудиков (тест руками 2, п. 19): замах - рык, удар по воротам - атака, смерть
    else if (ev.type === 'state') { const w = S.walkers.find((q) => q.id === ev.id); if (w) { if (ev.state === 'hit') audio.at('chudikGrowl', w.x, w.z); else if (ev.state === 'bang') audio.at('chudikAttack', w.x, w.z); else if (ev.state === 'dead' || ev.state === 'burn') audio.at('chudikDeath', w.x, w.z); } }
    // знаки полудня - одной плашкой под полуциферблатом (hud выше, со стрелками по камере); всплывающая подсказка внизу
    // повторяла её слово в слово (проверка 26.11) - убрана. Вечером знак слышен рогом и виден красными стрелками у ворот
    else if (ev.type === 'signs') { /* плашка знаков обновится сама */ }
    // Б5: удар по копейщику засчитан, копьё ещё в руках (держит 2) - искры и глухой стук
    else if (ev.type === 'knockHit') { const p = ES() && E.byId(ES(), ev.p); if (p) knockHitFx(fx, audio, p.x, Math.max(height(p.x, p.z), 0), p.z); }
    else if (ev.type === 'shown') { const q = lairs.find((x) => x.l.key === ev.lair); if (LOC_HINTS && q && ctx.econ && ctx.econ.toast) ctx.econ.toast('소굴이 나타났어요: ' + q.L.name + '. ' + (ctx.spirit ? '낮에 영혼으로 다가가 스페이스를 누른 채로' : '낮에 눌러 보세요') + ' - 경비 부대가 원정을 갑니다', 4.5); save(); }
  }

  // ---- ручки для проверок (window.__dbg.siege) ----
  const dbg = {
    S, RULES, env,
    state: () => SR.summary(S),
    lanes: () => lines.map((_, i) => { const r = seaRoutes[i], q = landRoutes[i]; return { i, side: S.sideOf[i], sea: r && { len: +r.len.toFixed(2), ring: +r.ring.toFixed(2), exit: r.exit.map((v) => +v.toFixed(2)) }, land: q && { len: +q.len.toFixed(2), ring: +q.ring.toFixed(2), exit: q.exit.map((v) => +v.toFixed(2)) } }; }),
    // построить участок без веры и без плотников (finish - сразу готовым)
    build: (i, finish = false) => { if (!SR.canBuild(S, i)) return false; SR.startBuild(S, i, () => true); if (finish) { SR.workOn(S, i, S.plots[i].need); walls[i] = walls[i] || makeWall(S.plots[i]); } else orderWork(S.plots[i]); layPegs(); save(); return true; },
    tap: (i) => build(i),
    // жребий руками: raid - ключи логов, которые пойдут; sign - где знаки (по умолчанию те же)
    draw: (raid, sign = raid) => { S.drawn = S.night + 1; for (const l of S.lairs) { l.raid = raid.includes(l.key); l.sign = sign.includes(l.key); } return SR.summary(S).lairs; },
    // толпа для замера: n чудиков из моря и логов по всем дорогам сразу (ночь должна идти)
    crowd: (n = 20, state = 'in') => { const out = []; for (let k = 0; k < n; k++) { const lane = k % lines.length, l = S.lairs.find((q) => q.roads.includes(lane)), rt = routeOf(lane, l && !l.big && l.land); if (!rt) continue; const w = SR.spawn(S, lane, rt, { lair: l.key, sea: rt.sea, big: l.big }); w.state = state; w.d = Math.min(rt.ring - 0.5, (k % 5) * 1.2 + 0.5); out.push(w.id); } return out; },
    hit: (id) => SR.hitWalker(S, id),
    // пролом для снимков: n чудиков у ворот стороны i, прочность на исходе - первый удар ломает (ночь должна идти)
    breakGate: (i, n = 2) => { const p = S.plots[i]; if (p.state !== 'built') return false; p.dmg = SR.gateHP(p) - 0.01; const out = [], lanes = S.sideOf.map((s, j) => (s === i ? j : -1)).filter((j) => j >= 0); for (let k = 0; k < n; k++) { const lane = lanes[k % lanes.length], l = S.lairs.find((q) => q.roads.includes(lane)), rt = routeOf(lane, l && !l.big && l.land); if (!rt) continue; const w = SR.spawn(S, lane, rt, { lair: l.key, sea: rt.sea, big: l.big }); w.state = 'in'; w.d = rt.ring - 0.6 - k * 0.3; out.push(w.id); } return out; },
    bodies: () => [...bodies].map(([id, b]) => ({ id, look: b.look, pose: b.pose, vis: b.obj.visible, p: b.obj.position.toArray().map((v) => +v.toFixed(2)) })),
    walkers: () => S.walkers.filter((w) => w.state !== 'gone').map((w) => ({ id: w.id, lane: w.lane, lair: w.lair, state: w.state, sea: w.sea, loot: w.loot && w.loot.kind, x: +w.x.toFixed(2), z: +w.z.toFixed(2), passed: w.passed })),
    wallRebuilds: () => wallN,
    // В1 (7): вымпелы ворот: сколько и сумма их поворотов (меняется со временем - качаются)
    flagProbe: () => { let n = 0, sig = 0; walls.forEach((w) => { if (w && w.gate.userData.flags) for (const f of w.gate.userData.flags) { n++; sig += f.rotation.y; } }); return { n, sig: +sig.toFixed(4) }; },
    // В3 (7): камень стен по участкам: s - каменная секция (A/B - столб на торце), w - частокол; wave - идёт волна
    stoneWalls: () => walls.map((w, i) => w && { i, level: S.plots[i].level, wicket: !!S.plots[i].wicket, sig: w.stoneSig, wave: !!w.wave }).filter(Boolean),
    tris: () => walls.map((w, i) => w && { i, wall: w.tris, gate: w.gateTris }).filter(Boolean),
    meshes: () => { let n = 0, skin = 0; for (const b of bodies.values()) b.obj.traverseVisible((m) => { if (m.isMesh) { n++; if (m.isSkinnedMesh) skin++; } }); return { bodies: bodies.size, meshes: n, skinned: skin, spare: spare.water.length + spare.forest.length }; },
    lib: () => lib && { clips: Object.keys(lib.clips), k: lib.k },
    show: (v) => { for (const b of bodies.values()) b.obj.visible = v; return bodies.size; },   // для замера: те же кадр и камера без чудиков
    lairsAt: () => lairs.map((q) => ({ key: q.l.key, x: q.L.x, z: q.L.z, rot: +q.o.rotation.y.toFixed(3), vis: q.o.visible })),
    // Б6: сколько пар глаз логова видно сейчас (глаза - группы с двумя светящимися октаэдрами внутри живой части)
    lairEyes: () => lairs.map((q) => { let n = 0, all = 0; q.o.traverse((m) => { if (m.isGroup && m.children.length === 4 && m.children.every((c) => c.isMesh && c.geometry.type === 'OctahedronGeometry')) { all++; let v = true; for (let p = m; p; p = p.parent) if (!p.visible) v = false; if (v) n++; } }); return { key: q.l.key, eyes: n, of: all, land: q.l.land, sign: q.l.sign }; }),
    pick,
    rings: () => ({ total: ringList.length, shown: rings.shown(), list: ringList.map((p, i) => ({ ...p, land: landOk[i], busy: busy(p) })) }),
  };
  dbg.defense = def.dbg;
  dbg.ringLevels = () => rings.levels(); dbg.ringHover = (x, z) => { hoverRing = x === undefined ? -1 : ringList.findIndex((p) => Math.hypot(p.x - x, p.z - z) < p.r); ringsT = 0; return hoverRing; };
  return { update, pick, build, ringHover, canBuild: (i) => SR.canBuild(S, i), state: S, dbg, clearSave: () => { clearSave(); def.clearSave(); } };
}
