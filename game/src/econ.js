// Картинка и склейка экономики дня с игрой: правила - в econ-rules.js (проверки - tests/econ.test.mjs), здесь - то, что видно.
// - площадки: 6 в деревне, у стен снаружи (дома, поля с мельницей), лесопилки на опушках, рыбацкий навес у бухты (layout.js);
//   нажатие на свободную площадку - меню постройки с ценой; на палатку - улучшить до дома; на стойку - купить инструмент;
//   на бродягу (или его лагерь) - нанять;
// - здания растут стадиями, пока у них работают строители; у зданий профессий - стойки, у построек - склад и тачка;
// - жителей водит life.js (ходьба, обход стены и препятствий), а куда и с каким клипом - решают правила и этот модуль;
// - груз у костра становится верой: всплывает "+N"; колокол на закате: все бросают дела и тачки и бегут к костру и в дома.
import * as THREE from 'three';
import * as E from './econ-rules.js';
import { LAY, WICKET_WALL } from './layout.js';
import { GATE_SOLID } from './siege-rules.js';   // 27.11 ворота
import { height, levels, regIndex } from './terrain.js';
import { makeHut, makeProps, onGround, matVC } from './village.js';
import { field, mill, sawmill, fishery, toolRack, cargo, cargoPile, camp, wheelbarrow, lootMesh, boulders, wreck, berryPatch, telega, huntStand, deerGeo, workshop } from './coded-eco.js';
import { SPIRIT_ON } from './spirit-rules.js';
import { REGIONS } from './terrain.js';
import { setLook } from './people.js';
import { paint, xf, merge, sph, cyl } from './util.js';
const OWN_PASS = true;   // 28.11: свои проходят закрытые ворота (life.js gatePass)

const { RULES } = E;
const NAMES = { house: '집', carpentry: '목공소', smithy: '대장간', sawmill: '제재소', fishery: '어부 차양', field: '풍차 밭', upgrade: '집으로 개량',
  // поправка 3.6: дальние земли
  mill: '풍차', oakmill: '참나무 제재소', stand: '매복처', clear: '바위 치우기', wreck: '배 해체' };
const PLOT_TITLE = { rye: '호밀 골짜기', oakmill: '오래된 숲', stand: '사슴 초원', wreck: '여울' };
const TOOL_NAMES = { hammer: '망치', saw: '톱', net: '그물', scythe: '낫', sling: '새총', bow: '활', spear: '창' };
// тест руками 3, п.2: копьё покупается у рыбацкого навеса - его берёт рыбак-копейщик (econ-rules.js RULES.fisherSpear)
const TOOL_WHO = { hammer: '목수', saw: '톱꾼', net: '어부', scythe: '농부', sling: '경비', bow: '궁수', spear: E.RULES.fisherSpear ? '어부 창병' : '창병' };
// значки в меню (пункт 3 теста руками: "Купить: молот - 2 веры" с картинкой). Линии цветом текста, 18x18
const svg = (d) => '<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
export const ICON = {
  hammer: svg('<path d="M4 15l7-7"/><rect x="9" y="2.5" width="7" height="4" rx="1" transform="rotate(45 12.5 4.5)"/>'),
  saw: svg('<path d="M3 13l9-9 3 3-9 9z"/><path d="M5 11l1 1M7 9l1 1M9 7l1 1"/>'),
  net: svg('<circle cx="11" cy="7" r="4.5"/><path d="M7.8 10.2L3 15M9 4l4 6M13 4l-4 6"/>'),
  scythe: svg('<path d="M5 16L12 3"/><path d="M12 3c3 0 4.5 2 4.5 4-2-1.5-4-2-6.5-1.5"/>'),
  sling: svg('<path d="M9 16V10M9 10L5 4M9 10l4-6"/>'),
  bow: svg('<path d="M5 2c6 3 6 11 0 14"/><path d="M5 2v14"/><path d="M5 9h10M12 7l3 2-3 2"/>'),
  spear: svg('<path d="M3 15L13 5"/><path d="M13 5l3-3-1 4z"/>'),
  hire: svg('<circle cx="9" cy="5" r="2.6"/><path d="M4 16c0-3 2.2-5 5-5s5 2 5 5"/><path d="M14 3v4M12 5h4"/>'),
  raid: svg('<path d="M4 16V3"/><path d="M4 3h9l-2 3 2 3H4"/>'),
  tower: svg('<path d="M5 16l1-9h6l1 9M5 7h8M6 7V4h6v3"/>'),
  gate: svg('<path d="M3 16V6M15 16V6M3 6l6-3 6 3M6 16V9h6v7"/>'),
  info: svg('<circle cx="9" cy="9" r="6.5"/><path d="M9 8v4M9 5.5v.1"/>'),
};
const CARGO = { sawmill: 'logs', fishery: 'fish', field: 'sack', mill: 'flour', oakmill: 'oak' };
// тест руками 3, п.5: с духом работники возят груз в город на тачках - для вида (econ.js tripTry); false - тачки стоят у склада
const CART_TRIPS = true;
const ROLE_LOOK = (p) => (p.kind === 'tramp' ? 'tramp' : p.kind === 'decor' ? 'decor' : p.role ? 'worker' : 'idle');
const TAU = Math.PI * 2;
const WOMAN_DAY = true;    // Ж9: распорядок женщин днём (прогулка, пирс, разговор, уборка не больше трети дня); false - как было
const CHAT_PAIRS = true;   // Ж9: разговоры только парой лицом к лицу; false - как было (talk у огня и у дома без собеседника)
// стартовый лагерь режима духа (пункт 12 теста руками 2): на клочке суши у палатки, к востоку, сбоку от северной дороги
// Тест руками 6, П1 (исполнитель П, правка точечная): на старте 3 бродяги (плотник и 2 лучника до первого дома); было n: 2
export const START_CAMP = { key: 'start', n: 3, x: 1.45, z: -9.1, refill: 1e12, name: '천막 옆 떠돌이' };
const pick = (a) => a[(Math.random() * a.length) | 0];
const RR = (a, b) => a + (b - a) * Math.random();

// раунд 4, п. 8 (исполнитель П, правка Лёши 18:17): звука колокола на закате нет - жители уходят за стены как прежде (событие
// 'bell' и текст остаются). BELL_SOUND = true - как было
// Тест руками 6, П3 (исполнитель П, правка точечная): звук колокола на закате вернули - BELL_SOUND = true, звон 'bellTown'
// (audio.js) слышен с любой точки острова. Стрелки атаки не возвращаются. false - тишина, как в раунде 4
const BELL_SOUND = true;
// Тест руками 6, П5 (исполнитель П, правка точечная): звон кузнеца и стук стройки - в кадр удара клипа (life.js hitTick), а не
// случайно поверх него (было: кузнец 0.7/с и стройка 0.6/с на постройку плюс удары работников). false - как было
const WORK_SND_FRAME = true;
export function createEcon(ctx) {
  const { world, life, regions } = ctx, audio = life.audio, fx = life.fx;
  const props = makeProps();

  // ---------------------------------------------------------------- брёвна у костра (пункт 7 теста руками)
  // Вокруг костра лежат четыре бревна-скамьи (life.js fireSeats). На них сидят безработные и отдыхающие (клип sit - "на
  // стуле": без бревна под ним житель висел бы в воздухе), по двое на бревне; остальные стоят у огня (раньше стояли на коленях)
  const seats = [];
  for (const L of life.fireSeats || []) { const ux = Math.cos(L.ry), uz = -Math.sin(L.ry), ox = Math.cos(L.a) * 0.05, oz = Math.sin(L.a) * 0.05;
    for (const s2 of [-1, 1]) seats.push({ x: +(L.x + ux * s2 * L.len * 0.24 + ox).toFixed(3), z: +(L.z + uz * s2 * L.len * 0.24 + oz).toFixed(3), a: L.a, by: 0 }); }

  // ---------------------------------------------------------------- площадки из раскладки
  const toFire = (x, z) => { const d = Math.hypot(x, z) || 1; return [-x / d, -z / d]; };
  const off = (x, z, f, s) => { const [fx0, fz0] = toFire(x, z); return { x: +(x + fx0 * f - fz0 * s).toFixed(2), z: +(z + fz0 * f + fx0 * s).toFixed(2) }; };
  const plots = [];
  // 6 площадок деревни: стойка между площадкой и костром, сбоку (круг 2.2 у костра свободен)
  for (const q of LAY.plots.core) plots.push({ kind: 'core', land: 'village', x: q.x, z: q.z, rot: q.rot, r: 0.95, rack: off(q.x, q.z, 1.12, 0.55), store: off(q.x, q.z, 1.12, -0.55), work: off(q.x, q.z, 1.12, 0.55) });
  // площадки у стен снаружи: дома и поля с мельницей; у поля стойка и склад - со стороны деревни
  for (const q of LAY.plots.outer) plots.push({ outer: true, kind: q.kind, land: 'village', x: q.x, z: q.z, rot: q.rot, r: q.rad, rack: off(q.x, q.z, q.rad + 0.25, 0.75), store: off(q.x, q.z, q.rad + 0.2, -0.7), work: off(q.x, q.z, 0.2, 0.1) });
  // лесопилки на опушке и рыбацкий навес: стойка и склад - из раскладки
  const fishWork = life.fishSpots && life.fishSpots[0];
  for (const b of LAY.plots.build) {
    const face = Math.atan2(b.store.x - b.x, b.store.z - b.z);
    const work = b.kind === 'fishery' && fishWork ? { x: fishWork.x, z: fishWork.z } : { x: +(b.x + Math.sin(face) * 0.8).toFixed(2), z: +(b.z + Math.cos(face) * 0.8).toFixed(2) };
    plots.push({ kind: b.kind, land: b.key, x: b.x, z: b.z, rot: b.kind === 'fishery' ? Math.atan2(-b.x, -b.z) : face, r: b.kind === 'fishery' ? 1.2 : 1.15, rack: b.rack, store: b.store, work });
  }
  // поправка 3.6: дальние земли - поле с валунами (дол), дубовая лесопилка (роща), засидка (луг), корабль (отмель). Без логов:
  // их склады ночью не трогают (econ-rules.js nightTargets). Постройка смотрит на склад, к ветке дороги
  for (const b of LAY.plots.far || []) {
    const face = Math.atan2(b.store.x - b.x, b.store.z - b.z);
    plots.push({ kind: b.kind, land: b.key, far: true, x: b.x, z: b.z, rot: face, r: b.r, rack: b.rack || { x: b.x + 0.9, z: b.z }, store: b.store, work: b.work, meadow: b.meadow || null, mill: b.mill || null });
  }
  // луга для зайцев (правило 22е): трава долины за частоколом, в 6.0-7.2 от костра, мимо дорог, площадок и палатки.
  // Считаем по высоте, будто поднята только долина: зайцы не должны сидеть в воде у неподнятой земли
  // Тест руками 6, Ж2: зайцы сидели одной кучкой у северной дороги - кольцо 6.1-6.9 почти всё занято площадками домов у стен,
  // дорогами и палаткой, луг выходил один (замер: meadows = [(-3.05, -5.28)]). Теперь норы - по сетке HARE_GRID с джиттером
  // по всей суше острова в HARE_R (снаружи частокола, в пределах обхода лучника): поднятые земли, луга, опушки. Сетку считаем
  // так, будто подняты все земли; занята ли нора сейчас (вода, постройка) - S.hareOk при появлении зайца (econ-rules.js
  // spawnHare). Мимо дорог, площадок, палатки, истукана, лагерей бродяг, логов и дальних земель. HARE_SPREAD = false - как было
  const HARE_SPREAD = true, HARE_GRID = 2.1, HARE_R = [6.4, 13.6];
  const meadows = [];
  const roadD = (x, z) => { let m = 1e9; for (const l of LAY.roads) for (let k = 1; k < l.length; k++) { const [ax, az] = l[k - 1], [bx, bz] = l[k], vx = bx - ax, vz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz))); m = Math.min(m, Math.hypot(ax + vx * t - x, az + vz * t - z)); } return m; };
  if (HARE_SPREAD) {
    const saved = levels.slice(); levels.fill(1);
    const farK = new Set((LAY.farRoads || []).map((f) => f.key)), farR = REGIONS.filter((r) => farK.has(r.key) || r.kind !== 'land');
    let sd = 977; const jr = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647 - 0.5; };   // свой посев: норы одни и те же в каждой игре
    for (let gx = -16; gx <= 16; gx += HARE_GRID) for (let gz = -16; gz <= 16; gz += HARE_GRID) {
      const x = gx + jr() * HARE_GRID * 0.8, z = gz + jr() * HARE_GRID * 0.8, r = Math.hypot(x, z);
      if (r < HARE_R[0] || r > HARE_R[1] || height(x, z) < 0.5 || roadD(x, z) < 0.7) continue;
      if (farR.some((q) => Math.hypot(x - q.x, z - q.z) < q.r * 1.05)) continue;
      if (plots.some((p) => !p.outer && Math.hypot(p.x - x, p.z - z) < (p.r || 1) + 0.4) || plots.some((p) => p.outer && Math.hypot(p.x - x, p.z - z) < p.r + 0.15)) continue;
      if (Math.hypot(LAY.tent.x - x, LAY.tent.z - z) < 1.5 || Math.hypot(LAY.totem0.x - x, LAY.totem0.z - z) < 1.3 || Math.hypot(START_CAMP.x - x, START_CAMP.z - z) < 1.3) continue;
      if (LAY.camps.some((c) => Math.hypot(c.x - x, c.z - z) < 1.6) || LAY.lairs.some((q) => Math.hypot(q.x - x, q.z - z) < 2.6)) continue;
      meadows.push({ x: +x.toFixed(2), z: +z.toFixed(2), r: 0 });
    }
    for (let i = 0; i < saved.length; i++) levels[i] = saved[i];
  } else {
    const vi = regIndex('village'), saved = levels.slice(); levels.fill(0); levels[vi] = 1;
    for (let deg = 0; deg < 360; deg += 12) for (const r of [6.1, 6.9]) {
      const x = Math.cos(deg * Math.PI / 180) * r, z = Math.sin(deg * Math.PI / 180) * r;
      if (height(x, z) < 0.4 || roadD(x, z) < 0.9) continue;
      if (plots.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + 0.5) || Math.hypot(LAY.tent.x - x, LAY.tent.z - z) < 1.5 || Math.hypot(LAY.totem0.x - x, LAY.totem0.z - z) < 1.3) continue;
      if (meadows.some((m) => Math.hypot(m.x - x, m.z - z) < 1.2)) continue;
      meadows.push({ x: +x.toFixed(2), z: +z.toFixed(2), r: 0.5 });
    }
    for (let i = 0; i < saved.length; i++) levels[i] = saved[i];
  }
  // лагеря бродяг: где у шалаша костерок (coded-eco.js camp: userData.fire, модель смотрит на костёр деревни) - вокруг него
  // стоят бродяги (пункт 11 теста руками 2). Режим духа (пункт 12): стартовый лагерь у палатки - двое бродяг у костерка,
  // без шалаша и без пополнения (их нанимают первыми; место освобождается только для выгнанных жителей)
  const CAMP_FIRE = { x: 0.5, z: 0.55 };
  // Ж4 (тест руками 5): места бродяг - дугой 0..160 градусов в осях модели (шалаш и лавка - с другой стороны огня), r 0.6
  const campList = LAY.camps.map((c) => { const ry = Math.atan2(-c.x, -c.z), cs = Math.cos(ry), sn = Math.sin(ry); return { ...c, fire: { x: +(c.x + CAMP_FIRE.x * cs + CAMP_FIRE.z * sn).toFixed(2), z: +(c.z - CAMP_FIRE.x * sn + CAMP_FIRE.z * cs).toFixed(2) }, arc: { a0: -ry, span: 160 * Math.PI / 180, r: 0.6 } }; });
  if (SPIRIT_ON) campList.push({ ...START_CAMP, fire: { x: START_CAMP.x, z: START_CAMP.z } });
  const S = E.createState({ plots, faith: ctx.faith, tent: { x: LAY.tent.x, z: LAY.tent.z }, fire: { x: 0, z: 0 }, totem: { x: LAY.totem.x, z: LAY.totem.z }, totem0: { x: LAY.totem0.x, z: LAY.totem0.z }, camps: campList, meadows, berry: LAY.berry,
    ...(SPIRIT_ON ? { startPeople: 0, lands: { start: true } } : {}) });

  // Ж1 (тест руками 5): точка обхода лучника - суша (не берег), без препятствий; дальние земли - нет (туда по веткам дорог)
  S.patrolOk = (x, z) => height(x, z) > 0.5 && !farAt(x, z) && (!life.freeAt || life.freeAt(x, z, 0.35));
  // Ж2 (тест руками 6): нора годится сейчас - земля поднята (суша), не под постройкой
  if (HARE_SPREAD) S.hareOk = (x, z) => height(x, z) > 0.45 && (!life.freeAt || life.freeAt(x, z, 0.3));

  // ---------------------------------------------------------------- жители: правило -> фигурка life.js
  const folk = new Map();   // id жителя правил -> { p, v, t, act }
  function figure(p, quick = true) {
    const look = ROLE_LOOK(p), opts = { look, kid: p.decor === 'kid', woman: p.decor === 'woman' };
    const v = life.ecoAdd(opts, p.x, p.z, quick); const f = { p, v, t: 0, seq: -1, look }; v.econ = f; folk.set(p.id, f); return f;
  }
  for (const p of S.people) figure(p);
  // 28.11 Лёша ("девка должна была пройти сквозь ворота"): свои проходят закрытые ворота и ночью, как в Kingdom. Свои -
  // жители экономики, кроме бродяг; чудиков ворота держат, как держали (siege-rules.js). OWN_PASS = false - как было
  if (OWN_PASS && life.setGatePass) life.setGatePass((v) => !!(v.econ && v.econ.p && v.econ.p.kind !== 'tramp'));
  // что делать, когда пришёл: клип и сколько стоять (life.js зовёт это при приходе к цели)
  life.setEcoArrive((v) => {
    const f = v.econ; if (!f) return;
    // путь по дороге: следующая точка или последняя цель
    if (f.route) { if (f.route.length) { const [x, z] = f.route.shift(); life.ecoGo(v, x, z, { pass: true }); } else { f.route = null; f.last(); } return; }
    if (f.trip) { tripArrive(f); return; }   // ходка с тачкой в город (тест руками 3, п.5): правила о ней не знают
    const p = f.p, t = p.task ? p.task.type : '';
    if (f.chat && f.chatGo) { f.chatGo = false; v.act = 'idle'; v.ecoClip = 'idle'; return; }   // Ж9: подошёл к собеседнику
    f.t = RR(6, 12); v.ecoPray = false;
    if (t === 'pray') { v.act = 'bow'; v.ecoClip = p.id % 3 ? 'pray' : 'pray_kneel'; v.ecoPray = true; }
    else if (t === 'fire' || t === 'shelter') { v.act = f.seat ? 'sit' : 'idle'; v.ecoClip = fireClip(p, f); v.face = Math.atan2(-v.x, -v.z); if (f.seat && !(GATE_SOLID && life.fenceBlocked && life.fenceBlocked(v.x, v.z, f.seat.x, f.seat.z))) { v.x = f.seat.x; v.z = f.seat.z; } }   // 27.11 ворота: на бревно - не сквозь частокол
    else if (t === 'rest') { v.act = 'idle'; v.ecoClip = pick(['idle_look', 'look', 'idle']); }
    else if (t === 'build') { v.act = 'work'; v.ecoClip = 'hammer'; }
    else if (t === 'hew') { v.act = 'work'; v.ecoClip = f.gate ? 'hammer' : 'split'; }
    else if (t === 'work') { v.act = 'work'; v.ecoClip = workClip(p); }
    else if (t === 'hunt') { v.act = 'idle'; v.ecoClip = 'crouch'; }
    else if (t === 'patrol') { v.act = 'idle'; v.ecoClip = pick(['look', 'idle_look']); f.t = RR(1.2, 2.2); }   // Ж1: встал, смотрит по сторонам
    else if (t === 'watch' || t === 'gate' || t === 'post' || t === 'raid') { v.act = 'idle'; v.ecoClip = 'look'; }
    else if (t === 'home') { v.act = 'inside'; }
    else if (t === 'decor') { decorAct(f); }
    else if (t === 'camp') { v.act = 'idle'; v.ecoClip = pick(['sad_idle', 'warm', 'crouch']); }
    else if (t === 'hiredWait') { v.act = 'idle'; v.ecoClip = pick(['warm', 'look', 'idle_look']); v.face = Math.atan2(-v.x, -v.z); }   // Ж2 (7): нанят ночью, ждёт утра у лагеря
    else if (t === 'deposit' || t === 'cartOut') { v.act = 'idle'; v.ecoClip = 'cheer'; }
    else if (t === 'gather' || t === 'berry' || t === 'loot') { v.act = 'idle'; v.ecoClip = 'pick_low'; }
    else if (t === 'haul') { v.act = 'idle'; v.ecoClip = 'cheer'; }
    else if (t === 'bring') { v.act = 'idle'; v.ecoClip = 'play'; }
    else if (t === 'flee') { v.act = 'idle'; v.ecoClip = 'scared'; f.t = 1e9; }
    if (t !== 'decor' || f.home) E.arrive(S, p.id);   // декор бродит сам: правила о его шагах не знают
  });
  // на бревне сидят (ночью дремлют), у огня стоят: болтают, смотрят в огонь (клип warm - на коленях, его больше не берём)
  // Ж9: у огня стоя больше не говорят "с воздухом" - разговор только парой (chatWith, ниже); CHAT_PAIRS = false - как было
  const fireClip = (p, f) => (f && f.seat ? (S.phase === 'night' ? pick(['sit', 'doze']) : 'sit') : CHAT_PAIRS ? pick(['idle_look', 'idle', 'look']) : pick(['talk', 'talk2', 'idle_look', 'idle', 'look']));
  // Ж10: окно косьбы поля - от at - 17 до at + 1 (при at = 95 - 78..96, как было); ревью: одна функция вместо двух чисел
  const mowing = () => { const at = E.RULES.prod.field.at; return S.dayT > at - 17 && S.dayT < at + 1; };
  function workClip(p) {
    const b = E.building(S, p.work); if (!b) return 'idle';
    // тест руками 3, п.7 (исполнитель В): лесоруб у лесопилки колет дрова топором на колоде (клип split - замах сверху), не пилит
    if (b.type === 'sawmill') return 'split';
    if (b.type === 'fishery') return E.isShoreFisher(S, p) ? pick(['spear_stab', 'spear_stab', 'look']) : pick(['cast', 'fish_idle', 'pull']);   // рыбак-копейщик бьёт рыбу копьём (п.2)
    if (b.type === 'field') return mowing() && E.fieldRipe(S, b) ? 'scythe' : pick(['weed', 'dig', 'weed2', 'water']);   // Ж10: коса - только в день сбора
    if (b.type === 'mill') return S.dayT > 62 && S.dayT < 81 ? 'scythe' : pick(['weed', 'dig', 'weed2']);   // дол: жнут к 80-й
    if (b.type === 'oakmill') return 'split';
    return 'hammer';
  }
  // куда идти по делу правил: точка, кольцо вокруг неё и куда смотреть
  function goal(f) {
    const p = f.p, v = f.v, t = p.task ? p.task.type : '', g = p.goal || p;
    const eg = (x, z, o) => walkTo(f, x, z, o);   // поправка 3.6: в дальние земли и оттуда - по веткам дорог
    v.walkClip = ''; v.ecoPray = false; v.speedK = g.speed ? g.speed / RULES.speed : 1;
    if (g.speed >= RULES.roleRun - 1e-6) v.walkClip = 'run!';   // бегом: с ролью днём (решение 22:10) и все по колоколу
    v.brave = t === 'post' || t === 'raid';   // сторож на посту и в походе не пугается чудиков (life.js)
    const b = p.task && p.task.b ? E.building(S, p.task.b) : null;
    if (f.chat) endChat(f.chat);   // Ж9: новое дело правил - разговор окончен
    f.gate = null; f.home = false; f.route = null;
    if (f.trip) tripStop(f);   // новое дело правил (колокол, пора домой с дальней земли) - тачку бросает, где стоит
    if (f.seat) { f.seat.by = 0; f.seat = null; }
    if (t === 'rest' && b) { const w = b.workPos; eg(w.x, w.z, { ring: 0.35, fx: b.x, fz: b.z }); return; }
    if (t === 'pray') { const s = life.praySpot; eg(s.x, s.z, { ring: s.ring || 0.9, fx: s.x, fz: s.z }); return; }
    if (t === 'fire' || t === 'shelter') {
      if (!fireOnNow()) { eg(g.x, g.z, { ring: 0.9, fx: g.x, fz: g.z }); return; }
      // взрослый садится на свободное место бревна (двое из трёх), остальные стоят у огня и греются
      const free = p.kind === 'peasant' && (p.id % 3 !== 0 || S.phase !== 'day') ? seats.filter((q) => !q.by) : [];
      if (free.length) { let q = free[0]; for (const c of free) if (Math.hypot(c.x - v.x, c.z - v.z) < Math.hypot(q.x - v.x, q.z - v.z)) q = c; q.by = p.id; f.seat = q; eg(q.x, q.z, { r: 0.02, fx: 0, fz: 0 }); return; }
      eg(0, 0, { ring: RR(1.0, 1.12), fx: 0, fz: 0 }); return;
    }
    if (t === 'build') {
      if (b) { eg(b.x, b.z, { ring: buildRing(b), fx: b.x, fz: b.z, snd: 'build' }); return; }
      const j = E.jobById(S, p.task.j);
      if (j && (j.kind === 'clear' || j.kind === 'wreck')) { eg(j.at.x, j.at.z, { ring: j.kind === 'clear' ? 1.15 : 0.45, fx: j.face.x, fz: j.face.z, snd: 'build' }); return; }   // валуны дола, корабль: вокруг
      if (j) { eg(j.at.x, j.at.z, { r: 0.35, fx: j.face.x, fz: j.face.z, snd: 'build' }); return; }   // ворота частокола: внутри у проёма
    }
    if (t === 'berry') { eg(g.x + RR(-0.4, 0.4), g.z + 0.45, { fx: g.x, fz: g.z }); return; }
    // 28.11 охота-истукан (econ-rules.js HUNT_TOTEM): в лагерь - к истукану (где молятся), а не к костру; охотник с дичью - туда же
    const idol = E.HUNT_TOTEM && S.spirit ? life.praySpot : null;
    if (t === 'idol') { const s = idol || life.praySpot; eg(s.x, s.z, { ring: 0.75, fx: s.x, fz: s.z }); return; }
    if (t === 'haul') { if (f.haul) v.walkClip = 'cart_walk'; if (idol) eg(idol.x, idol.z, { ring: 1.25, fx: idol.x, fz: idol.z }); else eg(0, 0, { ring: 1.5, fx: 0, fz: 0 }); return; }   // туша - на тачке (п.13)
    if (t === 'bring' && idol) { eg(idol.x, idol.z, { ring: 0.9, fx: idol.x, fz: idol.z }); return; }
    if (t === 'gather' || t === 'bring' || t === 'flee') { const g2 = t === 'bring' ? S.fire : g; eg(g2.x, g2.z, t === 'bring' ? { ring: 1.6, fx: 0, fz: 0 } : { fx: g2.x, fz: g2.z }); return; }
    if (t === 'hew') { const ws = life.workSpots ? life.workSpots() : []; if (ws.length) { const s = ws[p.id % ws.length]; f.gate = s; eg(s.x, s.z, { r: s.r || 0.3, fx: s.fx, fz: s.fz, snd: 'build' }); return; } }
    // путь тачки - от того места дороги, где сейчас возчик: брошенную по колоколу тачку утром везут дальше, а не через склад
    // (поправка 3.6: с дальней земли крюк к складу - это 20 единиц пути)
    // у костра - с той стороны, откуда пришла дорога (на кольце 1.5 со случайной стороны тачка объезжала костёр: телега дола
    // на 0.30 из-за этого опаздывала к колоколу)
    if (t === 'cartOut' && b) { v.walkClip = b.type === 'mill' ? '' : 'cart_walk'; const pts = cartRoute(b, v, { x: 0, z: 0 }); if (pts.length) { const e = pts[pts.length - 1], l = Math.hypot(e[0], e[1]) || 1, a = Math.atan2(e[1], e[0]) + RR(-0.35, 0.35); follow(f, pts, () => life.ecoGo(v, Math.cos(a) * 1.5, Math.sin(a) * 1.5, { r: 0.05, fx: 0, fz: 0 })); return; } }
    if (t === 'cartOut' || t === 'deposit') { eg(0, 0, { ring: 1.5, fx: 0, fz: 0 }); if (t === 'cartOut') v.walkClip = 'cart_walk'; return; }
    if (t === 'cartBack') { v.walkClip = b && b.type === 'mill' ? '' : 'cart_walk'; const pts = cartRoute(b, v, b.storePos); if (pts.length) { follow(f, pts, () => life.ecoGo(v, g.x, g.z, { fx: b.x, fz: b.z })); return; } eg(g.x, g.z, { fx: b.x, fz: b.z }); return; }
    // рыбак-копейщик (тест руками 3, п.2): место на берегу из правил (plot.shore), лицом к воде - от середины острова наружу
    if (t === 'work' && b && p.task.shore && p.goal) { const l = Math.hypot(g.x, g.z) || 1; eg(g.x, g.z, { r: 0.05, fx: g.x + g.x / l * 3, fz: g.z + g.z / l * 3, snd: 'spearfish' }); return; }
    if (t === 'work' && b) { const w = b.workPos; eg(w.x, w.z, { fx: b.type === 'fishery' ? w.x : b.x, fz: b.type === 'fishery' ? w.z + 3 : b.z, snd: b.type === 'sawmill' ? 'forest' : '' }); return; }
    if (t === 'hunt' && p.task.shoot) { const h = p.task.hare; eg(g.x, g.z, { r: 0.05, fx: h.x, fz: h.z }); return; }   // Ж1: стреляет с дальности выстрела
    if (t === 'hunt') { const h = p.task.hare, d = Math.hypot(v.x - h.x, v.z - h.z) || 1, k = Math.min(1.4, d * 0.9); eg(h.x + (v.x - h.x) / d * k, h.z + (v.z - h.z) / d * k, { fx: h.x, fz: h.z }); return; }
    // Ж1: обход вокруг частокола - к своей точке, лицом наружу (в поле)
    if (t === 'patrol') { const l = Math.hypot(g.x, g.z) || 1; eg(g.x, g.z, { r: 0.3, fx: g.x + g.x / l * 3, fz: g.z + g.z / l * 3 }); return; }
    // пост сторожа ночью (defense-rules.js): у ворот и на башне смотрит в поле, у костра - наружу от огня
    if (t === 'post') { const l = Math.hypot(g.x, g.z) || 1; eg(g.x, g.z, { r: 0.02, fx: g.x + g.x / l * 3, fz: g.z + g.z / l * 3 }); return; }
    // поход: встать полукругом у логова лицом к нему
    if (t === 'raid') { const L = LAY.lairs.find((q) => q.key === p.task.lair) || g; eg(g.x, g.z, { r: 0.05, fx: L.x, fz: L.z }); return; }
    if (t === 'watch' || t === 'gate') { const R = Math.hypot(g.x, g.z) || 1, k = (R - 0.6) / R; eg(g.x * k, g.z * k, { fx: g.x * 2, fz: g.z * 2 }); return; }
    if (t === 'home') { const h = E.building(S, p.home); f.home = true; if (h) { const [x, z] = doorOf(h); eg(x, z, { fx: h.x, fz: h.z }); } else eg(0, 0, { ring: 1.8, fx: 0, fz: 0 }); return; }
    if (t === 'decor') { decorGo(f); return; }
    // бродяга: своё место вокруг костерка лагеря, лицом к огню (пункт 11 теста руками 2)
    if (t === 'camp') { const c = S.camps[p.camp]; if (!c) { eg(p.x, p.z, { fx: p.x, fz: p.z }); return; } const f = c.fire || c;
      if (p.task.sad) v.walkClip = 'sad_walk';   // Ж7 (тест руками 6): выбитый бредёт грустной походкой
      // Ж7: бродяга сверх мест (slot -1) стоит рядом с лагерем - на кольце 1.2 вокруг костерка, угол по номеру
      const q = p.slot >= 0 ? E.campSpot(c, p.slot) : (() => { const a = p.id * 2.39996; return { x: f.x + Math.cos(a) * 1.2, z: f.z + Math.sin(a) * 1.2 }; })();
      eg(q.x, q.z, { r: 0.03, fx: f.x, fz: f.z }); return; }
    eg(g.x, g.z, { fx: b ? b.x : g.x, fz: b ? b.z : g.z });
  }
  const fireOnNow = () => !!S.lands.village;
  // Тачка ездит только по дороге и через ворота (правило 20): от склада к ближайшей точке дороги своей земли и по ней
  // к костру (дороги в раскладке идут от площади наружу). Постройки долины (поле у стен) - к ближайшей из всех дорог.
  // Дальние земли (поправка 3.6) - по своей ветке и дороге логова, от которой она отходит (LAY.farRoads[].full)
  function roadPath(x, z, key) {
    const fr = FAR_ROAD[key], lines = fr ? [fr.full] : LAY.roads;
    const L = fr ? [0] : key && key !== 'village' && LAY.lair(key) ? LAY.lair(key).roads : LAY.roads.map((_, i) => i);
    let best = null;
    for (const ri of L) { const l = lines[ri]; for (let k = 1; k < l.length; k++) { const [ax, az] = l[k - 1], [bx, bz] = l[k], vx = bx - ax, vz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz))), px = ax + vx * t, pz = az + vz * t, d = Math.hypot(px - x, pz - z); if (!best || d < best.d) best = { ri, k, px, pz, d }; } }
    if (!best) return [];
    const l = lines[best.ri], pts = [[best.px, best.pz]]; for (let k = best.k - 1; k >= 0; k--) pts.push(l[k]);
    return pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 0.3);
  }
  const landOf = (b) => (b.plot !== null && S.plots[b.plot] ? S.plots[b.plot].land : 'village');
  // дорога тачки: от площади до склада (дорога земли и тропинка к складу); кусок от возчика до цели (склад или костёр)
  function cartRoute(b, v, to) {
    const line = roadPath(b.storePos.x, b.storePos.z, landOf(b)).reverse(); if (!line.length) return [];
    line.push([b.storePos.x, b.storePos.z]);
    const pts = sub(line, { x: v.x, z: v.z }, to);
    if (Math.hypot(pts[0][0] - v.x, pts[0][1] - v.z) < 0.3) pts.shift();   // уже на дороге
    return pts.length ? pts : [[to.x, to.z]];
  }
  // ---- дальние земли (поправка 3.6): кто идёт туда или оттуда, идёт по ветке дороги, а не напрямик через лес и воду ----
  const FAR_ROAD = {}; for (const fr of LAY.farRoads || []) FAR_ROAD[fr.key] = fr;
  const FAR_REG = REGIONS.filter((r) => FAR_ROAD[r.key]);
  const farAt = (x, z) => { for (const r of FAR_REG) if (Math.hypot(x - r.x, z - r.z) < r.r * 0.95) return r.key; return null; };
  // ближайшая точка ломаной: номер отрезка k (от точки k-1 к k) и доля t
  function proj(l, x, z) { let best = null; for (let k = 1; k < l.length; k++) { const [ax, az] = l[k - 1], [bx, bz] = l[k], vx = bx - ax, vz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz))), d = Math.hypot(ax + vx * t - x, az + vz * t - z); if (!best || d < best.d) best = { k, t, d, x: ax + vx * t, z: az + vz * t }; } return best; }
  // кусок ломаной между проекциями точек a и b (в нужную сторону)
  function sub(l, a, b) {
    const pa = proj(l, a.x, a.z), pb = proj(l, b.x, b.z), ka = pa.k - 1 + pa.t, kb = pb.k - 1 + pb.t, out = [[pa.x, pa.z]];
    if (ka < kb) { for (let k = pa.k; k < pb.k; k++) out.push(l[k]); } else { for (let k = pa.k - 1; k >= pb.k; k--) out.push(l[k]); }
    out.push([pb.x, pb.z]); return out.filter((p, i) => i === 0 || Math.hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]) > 0.3);
  }
  function walkTo(f, x, z, o) {
    const v = f.v, from = { x: v.x, z: v.z }, to = { x, z }, kf = farAt(from.x, from.z), kt = farAt(x, z);
    if (kf === kt) { life.ecoGo(v, x, z, o); return; }
    let pts = [];
    if (kf) pts = sub(FAR_ROAD[kf].full, from, kt ? { x: 0, z: 0 } : to);   // из дальней земли - к развилке (или к цели по пути)
    if (kt) { const st = pts.length ? { x: pts[pts.length - 1][0], z: pts[pts.length - 1][1] } : from; pts = pts.concat(sub(FAR_ROAD[kt].full, st, to)); }
    if (!pts.length) { life.ecoGo(v, x, z, o); return; }
    follow(f, pts, () => life.ecoGo(v, x, z, o));
  }
  // идти по точкам пути: промежуточные - без остановки, последняя - как обычная цель
  function follow(f, pts, last) { f.route = pts.slice(1); f.last = last; const [x, z] = pts[0]; life.ecoGo(f.v, x, z, { pass: true }); }
  const buildRing = (b) => (b.type === 'field' ? 1.45 : b.type === 'tent' ? 0.85 : 1.15);
  const doorOf = (b) => { const s = b.type === 'tent' ? 0.7 : 1.15; return [b.x + Math.sin(b.rot) * s, b.z + Math.cos(b.rot) * s]; };
  // декор: женщины метут у дома, стирают, болтают; дети бегают и играют; кузнец бьёт по наковальне. Вечером - в дом
  function decorGo(f) {
    const p = f.p, v = f.v, h = E.building(S, p.home), late = S.dayT > 128;
    if (f.chat) endChat(f.chat);
    if (late && h) { f.home = true; f.dAct = null; const [x, z] = doorOf(h); life.ecoGo(v, x, z, { fx: h.x, fz: h.z }); return; }
    if (p.decor === 'smith') { const sm = S.buildings.find((b) => b.type === 'smithy'); if (sm && sm.anvil) { life.ecoGo(v, sm.anvil.x, sm.anvil.z, { fx: sm.anvil.fx, fz: sm.anvil.fz }); return; } }
    if (p.decor === 'woman' && WOMAN_DAY && womanGo(f, h)) return;
    const c = h || { x: 0, z: 0, rot: 0 }, [dx, dz] = doorOf(c), far = p.decor === 'kid' ? 2.6 : 1.1;
    for (let n = 0; n < 10; n++) { const a = Math.random() * TAU, r = RR(0.2, far), x = dx + Math.cos(a) * r, z = dz + Math.sin(a) * r; if (height(x, z) > 0.35 && (!life.freeAt || life.freeAt(x, z, 0.1))) { life.ecoGo(v, x, z, { fx: x + Math.cos(a), fz: z + Math.sin(a) }); return; } }
    life.ecoGo(v, dx, dz, { fx: c.x, fz: c.z });
  }
  function decorAct(f) {
    const p = f.p, v = f.v;
    if (f.home) { v.act = 'inside'; return; }
    if (p.decor === 'smith') { v.act = 'work'; v.ecoClip = 'forge'; f.t = RR(14, 22); return; }
    // взял пока: дети днём собирают упавшую добычу чудиков (правило 35), но добычи на земле ещё нет (ночь - следующий этап): играют
    if (p.decor === 'kid') { v.act = 'idle'; v.ecoClip = pick(['play', 'idle', 'cheer']); f.t = RR(2.5, 5); return; }
    if (p.decor === 'woman' && WOMAN_DAY && f.dAct) {   // Ж9: занятие из распорядка
      const k = f.dAct.kind;
      if (k === 'stroll') { v.act = 'idle'; v.ecoClip = pick(['idle_look', 'look', 'idle']); f.t = RR(4, 8); return; }
      if (k === 'pier') { v.act = 'idle'; v.ecoClip = pick(['idle', 'idle_look']); f.t = RR(12, 20); return; }
      v.act = 'work'; v.ecoClip = pick(['sweep', 'sweep', 'wash']); f.t = RR(8, 14); return;
    }
    v.act = 'work'; v.ecoClip = pick(['sweep', 'sweep', 'wash', 'talk', 'idle_look']); if (v.ecoClip === 'talk' || v.ecoClip === 'idle_look') v.act = 'idle'; f.t = RR(8, 14);
  }
  // ---- Ж9 (тест руками 5, Лёша 22:06): распорядок женщины днём - у каждой свой случайный выбор занятия:
  // прогулка у пруда Водопоя (земля поднята; нет - по лугу за стенами), пирс - стоит у кромки лицом к морю (если пирс есть),
  // разговор с кем-то (только парой, chatWith), уборка у дома - не больше трети прошедшего дня. Подряд одно занятие не берёт,
  // и не то, что сейчас у соседки по дому (две женщины дома не ходят парой одинаково). Вечером и по колоколу - как было.
  // WOMAN_DAY = false - как было (уборка, стирка, "разговор" у дома)
  function womanGo(f, h) {
    const v = f.v, p = f.p;
    if (f.sweepDay !== S.day) { f.sweepDay = S.day; f.sweepT = 0; }
    const A = f.dAct;
    if (A && A.n > 0) { A.n--; if (A.kind === 'stroll' && strollGo(f)) return true; if (A.kind === 'sweep') return false; }
    const mate = [...folk.values()].find((g) => g !== f && g.p.decor === 'woman' && g.p.home === p.home);
    const opts = [];
    const add = (k, w) => { if (A && A.kind === k) return; if (mate && mate.dAct && mate.dAct.kind === k && k !== 'chat') return; for (let i = 0; i < w; i++) opts.push(k); };
    add('stroll', 3); if (life.pierSpot && S.lands.beach && life.pierSpot.on()) add('pier', 2); add('chat', 3);
    if (f.sweepT < Math.max(20, S.dayT / 3)) add('sweep', 2);
    for (let tries = 0; tries < 4 && opts.length; tries++) {
      const k = pick(opts);
      if (k === 'chat') { if (chatWith(f, 9)) { f.dAct = { kind: 'chat', n: 0 }; return true; } opts.splice(0, opts.length, ...opts.filter((q) => q !== 'chat')); continue; }
      if (k === 'stroll') { f.dAct = { kind: 'stroll', n: 1 + ((Math.random() * 3) | 0) }; if (strollGo(f)) return true; continue; }
      if (k === 'pier') { const ps = life.pierSpot; f.dAct = { kind: 'pier', n: 0 }; life.ecoGo(v, ps.x + RR(-0.22, 0.22), ps.z - RR(0, 0.25), { r: 0.03, fx: ps.fx, fz: ps.fz }); return true; }
      f.dAct = { kind: 'sweep', n: 1 }; return false;   // уборка - у дома, как было (ниже в decorGo)
    }
    f.dAct = { kind: 'sweep', n: 0 }; return false;
  }
  // прогулка: точка у пруда Водопоя (вокруг воды, не в ней) или на лугу за стенами
  function strollGo(f) {
    const pond = LAY.pond, up = !!S.lands.pond;
    for (let n = 0; n < 12; n++) {
      const a = Math.random() * TAU, r = up ? RR(1.5, 2.4) : RR(5.9, 7.6), cx = up ? pond.x : 0, cz = up ? pond.z : 0, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (height(x, z) > 0.4 && (!life.freeAt || life.freeAt(x, z, 0.15))) { life.ecoGo(f.v, x, z, { r: 0.05, fx: up ? cx : x + Math.cos(a), fz: up ? cz : z + Math.sin(a) }); return true; }
    }
    return false;
  }
  // ---- Ж9 (Лёша 22:07): разговор - всегда с кем-то. Двое подходят на 0.5-0.7 и стоят лицом к лицу; один говорит с жестами
  // (talk, talk2, talk3), другой слушает (idle), раз в 2.5-4.5 с меняются; 8-20 с, потом расходятся. Пары нет - не болтает.
  // Собеседники: женщины днём и безработные, что стоят у костра (не на бревне). Новое дело правил - разговор окончен.
  const TALKS = ['talk', 'talk2', 'talk3'], convs = new Set();
  const canTalk = (g) => !!g && g.v.alive && g.v.root.visible && g.v.state === 'do' && !g.chat && !g.seat && !g.home && !g.trip && !(g.chatCool > S.t) &&
    (g.p.kind === 'decor' ? g.p.decor === 'woman' : g.p.kind === 'peasant' && !g.p.role && g.p.task && g.p.task.type === 'fire');
  function chatWith(f, maxD) {
    if (!CHAT_PAIRS || S.phase !== 'day' || f.chatCool > S.t) return false;
    let best = null, bd = maxD;
    for (const g of folk.values()) { if (g === f || !canTalk(g)) continue; const d = Math.hypot(g.v.x - f.v.x, g.v.z - f.v.z); if (d < bd) { bd = d; best = g; } }
    if (!best) return false;
    const c = { m: [f, best], t: 0, dur: RR(8, 20), sp: 1, swT: 0, on: false, wait: 0 };
    f.chat = c; best.chat = c; convs.add(c); f.chatGo = true;
    const dx = f.v.x - best.v.x, dz = f.v.z - best.v.z, l = Math.hypot(dx, dz) || 1, r = RR(0.5, 0.7);
    best.v.act = 'idle'; best.v.ecoClip = 'idle'; best.v.face = Math.atan2(dx, dz);
    life.ecoGo(f.v, best.v.x + dx / l * r, best.v.z + dz / l * r, { r: 0.02, fx: best.v.x, fz: best.v.z });
    return true;
  }
  function endChat(c) {
    convs.delete(c);
    for (const g of c.m) { if (g.chat !== c) continue; g.chat = null; g.chatGo = false; g.chatCool = S.t + RR(12, 25); g.t = 0; if (g.v.state === 'do' && g.v.act === 'idle' && TALKS.includes(g.v.ecoClip)) g.v.ecoClip = 'idle'; }
  }
  function chatStep(dt) {
    for (const c of convs) {
      const [a, b] = c.m;
      if (c.m.some((g) => g.chat !== c || !g.v.alive || !g.v.root.visible || g.home) || b.v.state !== 'do' || S.phase !== 'day') { endChat(c); continue; }
      if (!c.on) { if (a.chatGo) { c.wait += dt; if (c.wait > 30 || a.v.state !== 'walk') endChat(c); continue; } c.on = true; }
      c.t += dt; if (c.t > c.dur) { endChat(c); continue; }
      // лицом друг к другу
      a.v.face = Math.atan2(b.v.x - a.v.x, b.v.z - a.v.z); b.v.face = Math.atan2(a.v.x - b.v.x, a.v.z - b.v.z);
      c.swT -= dt; if (c.swT > 0) continue;
      c.sp = (c.sp + 1) % c.m.length; c.swT = RR(2.5, 4.5);
      c.m.forEach((g, i) => { g.v.act = 'idle'; g.v.ecoClip = i === c.sp ? pick(TALKS) : pick(['idle', 'idle', 'idle_look']); });
    }
  }

  // ---------------------------------------------------------------- здания
  const views = new Map();   // id здания -> вид: { g, set(k), rack, pile, cart, ... }
  const farViews = {};       // поправка 3.6: что лежит на дальних землях с подъёма (валуны и поле дола, корабль); ниже
  const obst = (x, z, r) => life.addObstacle({ x, z, r });   // возвращает препятствие (п.2 раунда 4: на готовом здании - прямоугольник)
  // мелочь без тени: стойки, тачки, лагеря. Тень - второй вызов отрисовки на каждую сетку, а у мелочи её почти не видно
  const noShadow = (o) => { o.traverse((m) => { if (m.isMesh) m.castShadow = false; }); return o; };
  // стадии стройки моделей coded-eco.js: модель пересобирается на 5 ступенях (progress 0.2 ... 1)
  function staged(make, steps = 5) {
    const g = new THREE.Group(); let cur = -1, mesh = null;
    const set = (k) => { const s = k >= 1 ? steps : Math.max(0, Math.floor(k * steps)); if (s === cur) return; cur = s; if (mesh) { g.remove(mesh); mesh.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); }); } mesh = make(Math.max(0.08, s / steps)); mesh.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); g.add(mesh); if (ctx.grass && g.parent) ctx.grass.clearUnder(mesh); };
    return { g, set };
  }
  // Трава сквозь пол (проверка 26.11): под площадкой постройки трава убирается (veg.js clearUnder). Сруб - сразу при закладке
  // по готовой избе (её стадии уже собраны, setStage только показывает нужную); модели по стадиям (staged) - на каждой
  // новой стадии по её сетке; на готовой постройке (finish) - ещё раз по всей модели (горн, поле). Лишних моделей не строим:
  // каждый новый объект three.js берёт Math.random на uuid, и прогон бота с тем же зерном пошёл бы по-другому
  function bare(vw, o) {
    if (!ctx.grass) return;
    if (vw.hut) { vw.hut.userData.setStage(1); ctx.grass.clearUnder(o); vw.hut.userData.setStage(0.01); } else ctx.grass.clearUnder(o);
  }
  // ---- тест руками 4, п.2: контур постройки по настоящей модели ----
  // Части группы здания (сруб или мастерская, поленница, горн, мельница у поля), каждая - прямоугольник в осях группы по
  // вершинам на высоте 0.02-0.6 над землёй: стены и столбы, без свесов крыши. Часть целиком внутри другой - лишняя.
  // Поле (skip) - не постройка: по нему ходит жнец
  const _fi = new THREE.Matrix4(), _fp = new THREE.Vector3();
  function partsOf(g, skip) {
    g.updateMatrixWorld(true); _fi.copy(g.matrixWorld).invert(); const gy = g.position.y, out = [];
    for (const c of g.children) {
      if (skip && skip.includes(c)) continue;
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      // крылья мельницы (userData.rotor, coded-eco.js mill) крутятся: их концы то у земли, то вверху - в контур не берём
      const walk = (m) => { if (!m.visible || (m.parent && m.parent.userData && m.parent.userData.rotor === m)) return; m.children.forEach(walk);
        if (!m.isMesh || !m.geometry || !m.geometry.attributes.position) return; const P = m.geometry.attributes.position;
        for (let i = 0; i < P.count; i++) { _fp.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld); const h = _fp.y - gy; if (h < 0.02 || h > 0.6) continue; _fp.applyMatrix4(_fi); if (_fp.x < x0) x0 = _fp.x; if (_fp.x > x1) x1 = _fp.x; if (_fp.z < z0) z0 = _fp.z; if (_fp.z > z1) z1 = _fp.z; } };
      walk(c);
      if (x1 > x0 + 0.05 && z1 > z0 + 0.05) out.push({ x0, x1, z0, z1 });
    }
    const e = _fi.elements;
    return { e: [e[0], e[8], e[12], e[2], e[10], e[14]], parts: out.filter((a, i) => !out.some((b, j) => j !== i && b.x0 <= a.x0 && b.x1 >= a.x1 && b.z0 <= a.z0 && b.z1 >= a.z1 && (j < i || b.x0 < a.x0 || b.x1 > a.x1 || b.z0 < a.z0 || b.z1 > a.z1))) };
  }
  // готовое здание: круги-препятствия вида (vw.obs) становятся прямоугольниками по модели (life.js obDepth). OB_BOXES = false - круги, как было
  const OB_BOXES = true;
  function boxObstacles(vw) {
    if (!OB_BOXES) return;
    const g = vw.millG || vw.g; if (!g) return;
    // части одного здания (мастерская и поленница, сруб и горн) - один прямоугольник по всем: в углу между двумя частями житель
    // толкался от одной к другой и стоял (замер: охотник у плотницкой)
    const pp = partsOf(g, [vw.field, vw.field2].filter(Boolean)).parts, ry = g.rotation.y, c = Math.cos(ry), sn = Math.sin(ry);
    const parts = pp.length ? [pp.reduce((a, q) => ({ x0: Math.min(a.x0, q.x0), x1: Math.max(a.x1, q.x1), z0: Math.min(a.z0, q.z0), z1: Math.max(a.z1, q.z1) }))] : [];
    const list = vw.obs || []; vw.obs = list;
    parts.forEach((q, i) => {
      const lx = (q.x0 + q.x1) / 2, lz = (q.z0 + q.z1) / 2, hx = (q.x1 - q.x0) / 2, hz = (q.z1 - q.z0) / 2;
      const cx = g.position.x + c * lx + sn * lz, cz = g.position.z - sn * lx + c * lz;
      const box = { cx, cz, c, s: sn, hx, hz }, o = list[i] || obst(cx, cz, 0); o.x = cx; o.z = cz; o.r = Math.hypot(hx, hz); o.box = box; list[i] = o;
    });
  }
  let litT = 0;
  const HOUSE_TURN = [0.32, -0.27, 0.14, -0.38, 0.22, -0.12, 0.37, -0.2, 0.27, -0.34, 0.08, -0.25, 0.3, -0.16];
  function makeView(b) {
    const g = new THREE.Group(), vw = { g, set: () => {}, b, rack: null, pile: null, cart: null, cargo: [], k: -1 };
    if (b.type === 'tent') { vw.tent = life.tent; vw.set = () => {}; return vw; }
    // тест руками 3, п.28 (исполнитель В): жилые дома стоят под разными углами, не ровно - к повороту площадки добавка
    // до 0.4 рад по номеру площадки. Пишем в b.rot: от него считается дверь (doorOf) и свет в окнах; от площадки, не от b.rot,
    // поэтому после загрузки сохранения добавка не накапливается
    if (b.type === 'house' && plots[b.plot]) b.rot = (plots[b.plot].rot || 0) + HOUSE_TURN[b.plot % HOUSE_TURN.length];
    if (b.type === 'house' || b.type === 'carpentry' || b.type === 'smithy') {
      // пункт 27 теста руками 2 (модель - исполнитель Б, coded-eco.js workshop): кузня и плотницкая - мастерская без передней
      // стены с односкатной крышей; было: makeHut(0.84, 1.42, b.type === 'carpentry' ? 1 : 0, false), масштаб 0.85
      const hut = b.type === 'house' ? makeHut(0.84, 1.42, b.id % 3, false) : workshop({ kind: b.type, seed: b.id }); hut.scale.setScalar(b.type === 'house' ? 0.9 : 0.94); g.add(hut);
      vw.hut = hut; vw.set = (k) => hut.userData.setStage(k <= 0 ? 0.01 : k);
      if (b.type === 'carpentry') { const w = props.woodpile(); w.position.set(-0.9, 0, 0.1); w.rotation.y = 1.3; g.add(w); }
      // горн появляется с готовой кузней (проверка 26.11: стоял целый уже на первом венце сруба)
      if (b.type === 'smithy') { const f = forge(); f.position.set(0.95, 0, 0.35); g.add(f); vw.forge = f; f.visible = false; vw.set = (k) => { hut.userData.setStage(k <= 0 ? 0.01 : k); f.visible = k >= 0.999; }; }
    } else if (b.type === 'sawmill') { const s = staged((k) => sawmill({ progress: k, seed: 4 + b.id })); g.add(s.g); vw.set = s.set; }
    else if (b.type === 'fishery') { const s = staged((k) => fishery({ progress: k, seed: 6 + b.id })); g.add(s.g); vw.set = s.set; }
    else if (b.type === 'field') {
      const fl = field({ w: 1.75, d: 1.45, seed: b.id, growth: 0 }); fl.position.set(-0.42, 0, 0); g.add(fl); vw.field = fl;
      // тест руками 3, п.3 (исполнитель В): мельница у поля - такая же большая, как мельница дола (было 0.72), стоит на шаг дальше
      // от поля, чтобы не наползать на него, и крутит крыльями (update ниже). Жители её обходят (obst)
      const s = staged((k) => mill({ progress: k, seed: 2 + b.id })); s.g.position.set(1.3, 0, -0.15); s.g.rotation.y = Math.PI; g.add(s.g); vw.fieldMill = s;   // крылья - от частокола в поле
      // Ж10 (FIELD_MILL_UP): мельницы до улучшения нет; с улучшением - мельница и второе поле сбоку (вдоль стены, в 3 от дороги)
      const UP = RULES.fieldMillUp && RULES.fieldMillUp.on;
      if (UP) {
        const f2 = field({ w: 1.75, d: 1.45, seed: b.id + 7, growth: 0 }); f2.position.set(-2.3, 0, 0); f2.visible = false; g.add(f2); vw.field2 = f2;
        vw.obs = []; s.g.visible = false;
        vw.set = (k) => { if (b.upgrading || b.millUp) { s.g.visible = true; s.set(k); f2.visible = k > 0.15; return; } s.g.visible = false; fl.visible = k > 0.15; };
      } else {
        { const c = Math.cos(b.rot || 0), sn = Math.sin(b.rot || 0); vw.obs = [obst(b.x + 1.3 * c - 0.15 * sn, b.z - 1.3 * sn - 0.15 * c, 0.55)]; }
        vw.set = (k) => { s.set(k); fl.visible = k > 0.15; };
      }
    }
    // поправка 3.6: ветряная мельница дола встаёт у края поля (раскладка: plot.mill), поле - то, что было под валунами
    else if (b.type === 'mill') {
      const q = plots[b.plot], at = q.mill || { x: b.x + 1, z: b.z }, s = staged((k) => mill({ progress: k, seed: 12 + b.id }));
      const mg = new THREE.Group(); mg.add(s.g); onGround(mg, at.x, at.z, Math.atan2(-at.x, -at.z)); world.add(mg); vw.obs = [obst(at.x, at.z, 0.6)];
      const rf = farViews.rye; if (rf) vw.field = rf.field; vw.millG = mg; vw.mill = s;
      vw.set = (k) => { s.set(k); }; bare(vw, mg);
      return vw;
    }
    else if (b.type === 'oakmill') { const s = staged((k) => sawmill({ progress: k, seed: 21 + b.id })); s.g.scale.setScalar(1.08); g.add(s.g); vw.set = s.set; }
    else if (b.type === 'stand') { const s = staged((k) => huntStand({ progress: k, seed: 5 + b.id })); g.add(s.g); vw.set = s.set; }
    onGround(g, b.x, b.z, b.rot); world.add(g); bare(vw, g);
    const o0 = obst(b.x, b.z, b.type === 'field' ? 0.55 : b.type === 'fishery' ? 0.7 : b.type === 'stand' ? 0.35 : 0.8); if (b.type !== 'field') vw.obs = [o0];   // у поля круг поля остаётся, прямоугольник - у мельницы
    return vw;
  }
  // горн у кузни: каменная печь с углями (светятся), рядом колода с наковальней - туда приходит кузнец
  function forge() {
    const g = new THREE.Group();
    const stone = new THREE.Mesh(merge([paint(xf(cyl(0.2, 0.24, 0.3, 8), { p: [0, 0.15, 0] }), 0x6f6a62), paint(xf(cyl(0.09, 0.07, 0.35, 6), { p: [0.05, 0.45, -0.05] }), 0x5d5750)]), matVC);
    // пункт 14 теста руками ("декор у кузни полупрозрачный"): угли светились цветом 2.8 - ореол свечения с размытием
    // заливал камень горна, он читался как стекло. Угли глубже в чаше с каменным бортиком и тусклее, материалы непрозрачные
    const coal = new THREE.Mesh(xf(cyl(0.13, 0.13, 0.02, 8), { p: [0, 0.295, 0] }), new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(1.5, 0.5, 0.12), transparent: false, depthWrite: true }));
    const rim = new THREE.Mesh(paint(xf(new THREE.TorusGeometry(0.17, 0.035, 5, 10), { p: [0, 0.31, 0], r: [Math.PI / 2, 0, 0] }), 0x5f5a53), matVC); rim.castShadow = true;
    const anvil = new THREE.Mesh(merge([paint(xf(cyl(0.09, 0.11, 0.2, 7), { p: [0.45, 0.1, 0.25] }), 0x6a4a2e), paint(xf(new THREE.BoxGeometry(0.16, 0.06, 0.08), { p: [0.45, 0.23, 0.25] }), 0x4a4a4e)]), matVC);
    for (const m of [stone, anvil]) { m.castShadow = true; m.receiveShadow = true; }
    g.add(stone, coal, rim, anvil); g.userData.anvil = { x: 0.45, z: 0.25 }; return g;
  }
  // мировая точка из точки в группе здания
  const _v = new THREE.Vector3();
  const local = (vw, x, z) => { vw.g.updateMatrixWorld(true); _v.set(x, 0, z).applyMatrix4(vw.g.matrixWorld); return { x: _v.x, z: _v.z }; };
  // готово: стойка, склад, тачка; дом - в список изб life.js (дым, свет в окне)
  function finish(b, vw) {
    vw.set(1); if (ctx.grass) ctx.grass.clearUnder(vw.millG || vw.g);
    boxObstacles(vw);   // тест руками 4, п.2: жители обходят здание по его настоящему контуру
    if (b.type === 'house') { life.addHut(vw.hut || vw.g, b.x, b.z, b.rot, 0.9); if (vw.tent) vw.tent.visible = false; }
    if (b.type === 'fishery') life.fisheryOn(!RULES.fisherSpear);   // рыбак-копейщик (п.2): отдельного рыбака в лодке нет
    if (b.type === 'smithy' && vw.forge) { const a = local(vw, 0.95 + 0.45, 0.35 + 0.25), c = local(vw, 0.95 + 0.45, 0.35 + 0.25 + 0.4); b.anvil = { x: c.x, z: c.z, fx: a.x, fz: a.z }; }
    if (b.rack) rackTag(b);
    if (b.rack) { const r = noShadow(toolRack({ kind: b.rack.tool, count: 0 })); onGround(r, b.rackPos.x, b.rackPos.z, Math.atan2(-b.rackPos.x, -b.rackPos.z)); world.add(r); vw.rack = r; vw.rackN = -1; obst(b.rackPos.x, b.rackPos.z, 0.22); }
    if (RULES.prod[b.type]) {
      const pl = cargoPile(CARGO[b.type], 0); onGround(pl, b.storePos.x, b.storePos.z, Math.atan2(-b.storePos.x, -b.storePos.z)); world.add(pl); vw.pile = pl; vw.pileN = -1;
      // мельница дола - телега на 6 мешков (её тянут), остальные - тачка на 3 (поправка 3.6)
      const tg = b.type === 'mill', c = noShadow(tg ? telega({ seed: b.id }) : wheelbarrow({ seed: b.id })); world.add(c); vw.cart = c; vw.cartK = 0; vw.telega = tg;
      const at = tg ? c.userData.slots.map((q) => [q.x, q.y, q.z]) : [[-0.06, 0, -0.05], [0.07, 0, 0.04], [0, 0.07, -0.01]].map(([x, y, z]) => [x, c.userData.cargoAt.y + y, c.userData.cargoAt.z + z]);
      // жнец везёт в тачке снопы (тест руками 3, п.5), на складе у поля - мешки
      vw.cargo = at.map(([x, y, z]) => { const m = b.type === 'field' && CART_TRIPS ? sheaf() : cargo(CARGO[b.type]); m.position.set(x, y, z); m.scale.setScalar(tg ? 0.95 : 0.8); m.visible = false; m.castShadow = false; c.add(m); return m; });
    }
    audio.at('build', b.x, b.z); for (let i = 0; i < 8; i++) fx.smoke(b.x + RR(-0.6, 0.6), height(b.x, b.z) + 0.2, b.z + RR(-0.6, 0.6), 0.35);
  }
  // улучшение палатки: изба растёт на месте палатки, палатка убирается, когда изба почти готова
  function upgradeView(b) {
    const vw = views.get(b.id); if (vw.hut) return vw;
    const hut = makeHut(0.84, 1.42, 2, false); hut.scale.setScalar(0.85); onGround(hut, b.x, b.z, LAY.tent.rot); world.add(hut); vw.hut = hut; vw.g = hut; b.rot = LAY.tent.rot;
    bare(vw, hut);
    vw.set = (k) => { hut.userData.setStage(k <= 0 ? 0.01 : k); if (vw.tent) vw.tent.visible = k < 0.6; };
    return vw;
  }

  // ---------------------------------------------------------------- лагеря бродяг
  const camps = S.camps.map((c) => { const m = noShadow(c.key === 'start' ? campfire() : camp({ seed: 1 + c.id })); m.position.set(c.x, -50, c.z); m.rotation.y = Math.atan2(-c.x, -c.z); world.add(m); return { c, m, on: false, smokeT: 0 }; });
  // костерок стартового лагеря (пункт 12 теста руками 2): кольцо камней, поленья шалашиком, два языка огня - как у шалаша
  // бродяг (coded-eco.js camp), только без шалаша: рядом стоит палатка
  function campfire() {
    const g = new THREE.Group(), parts = [];
    for (let i = 0; i < 7; i++) { const a = i / 7 * TAU; parts.push(paint(xf(sph(0.05, 6, 4), { p: [Math.cos(a) * 0.15, 0.02, Math.sin(a) * 0.15], s: [1, 0.65, 1] }), [0x8d8a82, 0x9a948a, 0x7d7a76][i % 3])); }
    for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + 0.5, c = cyl(0.018, 0.022, 0.16, 5); c.rotateZ(0.9); c.rotateY(-a); c.translate(Math.cos(a) * 0.05, 0.06, Math.sin(a) * 0.05); parts.push(paint(c, 0x5a3f28)); }
    parts.push(paint(xf(cyl(0.12, 0.12, 0.01, 8), { p: [0, 0.006, 0] }), 0x1c1512));
    const m = new THREE.Mesh(merge(parts), matVC); m.receiveShadow = true; g.add(m);
    const fl = [[0.07, 0.19, 0xffa040], [0.04, 0.12, 0xffe08a]].map(([r, h, col]) => { const c = new THREE.ConeGeometry(r, h, 6, 1, true); c.translate(0, h / 2, 0); const f = new THREE.Mesh(c, new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(1.6), transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide })); f.position.y = 0.03; g.add(f); return f; });
    g.userData.update = (t) => fl.forEach((f, i) => { const k = 0.8 + 0.3 * Math.sin(t * 9 + i * 2) + 0.15 * Math.sin(t * 23 + i); f.scale.set(1 + 0.12 * Math.sin(t * 13 + i), k, 1); f.rotation.z = Math.sin(t * 7 + i) * 0.12; });
    g.userData.smoke = { x: 0, y: 0.45, z: 0 }; return g;
  }
  // ---------------------------------------------------------------- дальние земли (поправка 3.6)
  // Появляются с землёй (как лагеря): поле дола под валунами, разбитый корабль на Отмели, ягодник на мысу, олени на лугу
  for (const q of S.plots.filter((p) => p.far)) {
    const P = plots[q.id], hid = (o) => { o.visible = false; world.add(o); return o; };
    if (q.kind === 'rye') {
      const g = new THREE.Group(), fl = field({ w: 2.3, d: 1.8, seed: 31, growth: 0 }), bo = boulders({ seed: 4, r: 1.05 }); g.add(fl, bo);
      onGround(g, q.x, q.z, P.rot); hid(g); farViews.rye = { q, g, field: fl, boulders: bo }; if (ctx.grass) ctx.grass.clearUnder(fl);
    } else if (q.kind === 'wreck') {
      const w = wreck({ seed: 9 }); onGround(w, q.x, q.z, Math.PI / 2 + 0.2); w.position.y -= 0.08; hid(w); farViews.wreck = { q, g: w, parts: -1 };   // вдоль берега, нос на восток
    }
  }
  if (LAY.berry) { const bp = noShadow(berryPatch({ seed: 5 })); onGround(bp, LAY.berry.x, LAY.berry.z, Math.atan2(-LAY.berry.x, -LAY.berry.z)); bp.visible = false; world.add(bp); farViews.berry = { g: bp, n: -1 }; }
  const deerMat = matVC, deers = new Map();
  function farStep(dt) {
    for (const k of ['rye', 'wreck']) { const o = farViews[k]; if (!o) continue; const up = !!S.lands[o.q.land]; if (o.g.visible !== up) { o.g.visible = up; if (up) onGround(o.g, o.q.x, o.q.z, o.g.rotation.y); if (k === 'wreck') o.g.position.y -= 0.08; } }
    const ry = farViews.rye;
    if (ry && ry.g.visible) { const j = E.plotJob(S, ry.q.id), left = ry.q.cleared ? 0 : j ? 1 - j.work / j.need : 1; if (ry.left !== left) { ry.left = left; ry.boulders.userData.setLeft(left); if (j && j.builders.length) fx.smoke(ry.q.x + RR(-0.8, 0.8), height(ry.q.x, ry.q.z) + 0.2, ry.q.z + RR(-0.8, 0.8), 0.3); } }
    const wr = farViews.wreck; if (wr && wr.parts !== wr.q.parts) { wr.parts = wr.q.parts; wr.g.userData.setParts(wr.parts); }
    const be = farViews.berry; if (be) { const up = !!S.lands.east; if (be.g.visible !== up) { be.g.visible = up; if (up) onGround(be.g, LAY.berry.x, LAY.berry.z, be.g.rotation.y); } const n = S.berry ? Math.min(4, S.berry.ripe) : 0; if (be.n !== n) { be.n = n; be.g.userData.setRipe(n); } }
    // олени: появляются с засидкой, пасутся на лугу, переходят с места на место; убитый ложится и тает
    const alive = new Set(S.deer.map((d) => d.id));
    for (const d of S.deer) if (!deers.has(d.id)) { const m = new THREE.Mesh(deerGeo(), deerMat); m.castShadow = true; m.scale.setScalar(0.0001); world.add(m); deers.set(d.id, { m, x: d.x, z: d.z, tx: d.x, tz: d.z, t: RR(1, 4), k: 0, dead: -1, d, ry: RR(0, 6.3) }); }
    for (const [id, o] of deers) {
      if (!alive.has(id) && o.dead < 0) o.dead = 0;
      if (o.dead >= 0) { o.dead += dt; o.m.rotation.z = Math.min(1.5, o.dead * 4); o.m.scale.setScalar(Math.max(0.001, 1 - o.dead * 0.8)); if (o.dead > 1.25) { world.remove(o.m); deers.delete(id); } continue; }
      o.k = Math.min(1, o.k + dt); o.t -= dt;
      const m = S.deerMeadow || o.d;
      if (o.t <= 0 && !o.d.by) { const a = Math.random() * TAU, r = Math.random() * (m.r || 1); o.tx = m.x + Math.cos(a) * r; o.tz = m.z + Math.sin(a) * r; o.t = RR(4, 9); }
      const dx = o.tx - o.x, dz = o.tz - o.z, dd = Math.hypot(dx, dz); if (dd > 0.02) { const sp = Math.min(dd, dt * 0.25); o.x += dx / dd * sp; o.z += dz / dd * sp; o.ry = Math.atan2(dx, dz); }
      o.m.position.set(o.x, height(o.x, o.z), o.z); o.m.rotation.y = o.ry; o.m.scale.setScalar(o.k); o.d.x = o.x; o.d.z = o.z;
    }
  }
  // над зданием профессии, пока на стойке пусто и роли нет ни у кого: что здесь покупается и почём
  function rackTag(b) {
    tag({ at: () => ({ x: b.x, y: height(b.x, b.z) + 1.45, z: b.z }), text: () => {
      if (S.phase !== 'day' || b.state !== 'done' || !b.rack || b.rack.n > 0 || b.rack.reserved > 0) return '';
      if (b.rack.crew ? E.crewOf(S, b) > 0 : b.rack.max === 1 ? b.worker !== null : S.people.some((p) => p.kind === 'peasant' && p.role === b.rack.role)) return '';
      return '구매: ' + E.rackTools(b).map((k) => TOOL_NAMES[k].toLowerCase() + ' ' + E.toolCost(k)).join(', ') + ' 믿음';
    } });
  }

  // ---------------------------------------------------------------- зайцы: тельце, голова, уши - одна сетка на всех
  const hareGeo = merge([paint(xf(sph(0.07, 9, 7), { p: [0, 0.07, 0], s: [0.85, 0.8, 1.25] }), 0x8a7356), paint(xf(sph(0.045, 8, 6), { p: [0, 0.12, 0.08] }), 0x8f785a),
    paint(xf(new THREE.ConeGeometry(0.015, 0.09, 5), { p: [-0.018, 0.19, 0.06], r: [-0.3, 0, 0.15] }), 0x7c6650), paint(xf(new THREE.ConeGeometry(0.015, 0.09, 5), { p: [0.018, 0.19, 0.06], r: [-0.3, 0, -0.15] }), 0x7c6650),
    paint(xf(sph(0.025, 6, 5), { p: [0, 0.08, -0.09] }), 0xece6da)]);
  const hares = new Map();   // id зайца -> { m, x, z, tx, tz, t, hop, dead }
  function hareStep(dt, time) {
    const alive = new Set(S.hares.map((h) => h.id));
    for (const h of S.hares) if (!hares.has(h.id)) { const m = new THREE.Mesh(hareGeo, matVC); m.castShadow = true; world.add(m); hares.set(h.id, { m, x: h.x, z: h.z, tx: h.x, tz: h.z, t: RR(1, 3), hop: 0, dead: -1, h, k: 0 }); }
    for (const [id, o] of hares) {
      if (!alive.has(id) && o.dead < 0) o.dead = 0;
      if (o.dead >= 0) { o.dead += dt; o.m.rotation.z = Math.min(1.5, o.dead * 6); o.m.scale.setScalar(Math.max(0.001, 1 - o.dead)); if (o.dead > 1) { world.remove(o.m); hares.delete(id); } continue; }
      o.k = Math.min(1, o.k + dt * 2); o.t -= dt;
      // прыжок раз в несколько секунд на шаг-другой в пределах луга; пока на зайца охотятся - сидит
      // пункт 10 теста руками 2: заяц прыгал от того места, где сидит, без предела - за день уходил с луга в воду у неподнятой
      // земли, и охотник шёл за ним в море. Теперь прыжки - в 0.6 от места, где заяц появился, и только по суше
      if (o.t <= 0 && !o.h.by) { const a = Math.random() * TAU, r = RR(0.15, 0.4); o.h.x0 = o.h.x0 ?? o.h.x; o.h.z0 = o.h.z0 ?? o.h.z; let tx = o.x + Math.cos(a) * r, tz = o.z + Math.sin(a) * r; if (Math.hypot(tx - o.h.x0, tz - o.h.z0) > 0.6 || height(tx, tz) < 0.35) { tx = o.x + (o.h.x0 - o.x) * 0.5; tz = o.z + (o.h.z0 - o.z) * 0.5; } o.tx = tx; o.tz = tz; o.hop = 1; o.t = RR(1.5, 4); }
      if (o.hop > 0) { o.hop = Math.max(0, o.hop - dt * 2.2); o.x += (o.tx - o.x) * Math.min(1, dt * 4); o.z += (o.tz - o.z) * Math.min(1, dt * 4); }
      const y = height(o.x, o.z) + Math.sin((1 - o.hop) * Math.PI) * 0.08 * (o.hop > 0 ? 1 : 0);
      o.m.position.set(o.x, y, o.z); if (o.hop > 0.9) o.m.rotation.y = Math.atan2(o.tx - o.x, o.tz - o.z); o.m.scale.setScalar(o.k * (1 + Math.sin(time * 9 + id) * 0.02));
      o.h.x = o.x; o.h.z = o.z;   // охотник целится туда, где заяц сейчас
    }
  }

  // ---------------------------------------------------------------- всплывающие цифры, плашка, меню
  const pops = [];
  const css = document.createElement('style');
  css.textContent = `.eco-pop{position:fixed;z-index:3;pointer-events:none;font:700 19px/1 system-ui,sans-serif;color:#ffe08a;text-shadow:0 1px 3px rgba(0,0,0,.8),0 0 10px rgba(255,170,60,.7);transform:translate(-50%,-50%);white-space:nowrap}
.eco-menu{position:fixed;z-index:5;min-width:190px;background:var(--panel,rgba(28,20,14,.8));border:1px solid var(--line,rgba(243,234,217,.18));border-radius:12px;padding:6px;backdrop-filter:blur(10px);display:flex;flex-direction:column;gap:4px;font-size:13.5px;color:var(--ink,#f3ead9)}
.eco-menu h4{margin:2px 8px 4px;font-size:12px;font-weight:500;opacity:.75}
.eco-menu button{display:flex;justify-content:space-between;gap:14px;align-items:center;text-align:left;padding:9px 10px;border-radius:8px;border:1px solid rgba(243,234,217,.12);background:rgba(243,234,217,.05);color:inherit;font:inherit;cursor:pointer;min-height:40px}
.eco-menu button:disabled{opacity:.45;cursor:default}.eco-menu button small{opacity:.8;font-size:12px;white-space:nowrap}
.eco-menu .eco-ic{display:inline-flex;width:18px;height:18px;flex:none;color:#ffd28a}.eco-menu button span:nth-last-child(2){flex:1}.eco-menu button.info{cursor:default}
.eco-menu .eco-sub{margin:-2px 8px 4px;font-size:12px;opacity:.8;max-width:240px;line-height:1.35}
.eco-tag{position:fixed;z-index:2;pointer-events:none;transform:translate(-50%,-100%);font:600 11.5px/1 system-ui,sans-serif;color:#2a1c10;background:rgba(255,226,160,.92);border-radius:999px;padding:4px 8px;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.35)}
.eco-tag.red{background:rgba(255,150,120,.92)}
.eco-toast{position:fixed;left:50%;bottom:calc(var(--sb,16px) + 64px);transform:translateX(-50%);z-index:4;background:var(--panel,rgba(28,20,14,.8));border:1px solid var(--line,rgba(243,234,217,.18));border-radius:999px;padding:8px 14px;font-size:13px;color:var(--ink,#f3ead9);backdrop-filter:blur(10px);pointer-events:none;transition:opacity .3s}`;
  document.head.appendChild(css);
  const toastEl = document.createElement('div'); toastEl.className = 'hud eco-toast'; toastEl.setAttribute('role', 'status'); toastEl.hidden = true; document.body.appendChild(toastEl);
  let toastT = 0;
  // txt может быть функцией: текст пересчитывается каждый кадр, пока подсказка видна (стрелки сторон в тексте колокола
  // следуют за поворотом камеры, как стрелки плашки знаков - проверка 26.11: вверху "← запад", внизу застывшее "↙ запад")
  let toastFn = null, toastTxt = '';
  const toast = (txt, sec = 2.6) => { toastFn = typeof txt === 'function' ? txt : null; toastTxt = toastFn ? toastFn() : txt; toastEl.textContent = toastTxt; toastEl.hidden = false; toastT = sec; };
  // Метки над местами (пункты 3, 16, 17 теста руками): цена найма над лагерем, "Купить" над пустой стойкой, поход над логовом.
  // tag({ at() -> {x, y, z} | null, text() -> строка | '' }) - метка видна, пока text() не пустой и точка в кадре
  const tagList = [];
  function tag(o) { const el = document.createElement('div'); el.className = 'hud eco-tag' + (o.red ? ' red' : ''); el.hidden = true; document.body.appendChild(el); const t = { ...o, el, txt: '' }; tagList.push(t); return t; }
  let tagT = 0;
  function tagStep(dt) {
    tagT -= dt; const re = tagT <= 0; if (re) tagT = 0.4;
    const cv = document.getElementById('scene'), rect = cv ? cv.getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight };
    const far = ctx.camera.position.distanceTo(_cv.set(0, 0, 0)) > 46;   // с самого верха меток не видно - мелко и мешает
    for (const t of tagList) {
      if (re) { const x = far ? '' : t.text(); if (x !== t.txt) { t.txt = x; t.el.textContent = x; } }
      const at = t.txt && t.at(); if (!at) { t.el.hidden = true; continue; }
      _p.set(at.x, at.y, at.z).project(ctx.camera); if (_p.z > 1 || Math.abs(_p.x) > 1.05 || Math.abs(_p.y) > 1.05) { t.el.hidden = true; continue; }
      t.el.hidden = false; t.el.style.left = (rect.left + (_p.x + 1) / 2 * rect.width).toFixed(1) + 'px'; t.el.style.top = (rect.top + (1 - _p.y) / 2 * rect.height).toFixed(1) + 'px';
    }
  }
  const _cv = new THREE.Vector3();
  function popup(n, x, z) {
    const el = document.createElement('div'); el.className = 'eco-pop'; el.textContent = '+' + n + ' 믿음'; document.body.appendChild(el);
    pops.push({ el, x, y: height(x, z) + 0.9, z, t: 0 });
    for (let i = 0; i < 14; i++) fx.spark(x, height(x, z) + 0.6, z, 3.4, 2.6, 0.9); audio.at('faith', x, z);
  }
  const _p = new THREE.Vector3();
  function popStep(dt) {
    const cv = document.getElementById('scene'), rect = cv ? cv.getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight };
    for (let i = pops.length - 1; i >= 0; i--) {
      const o = pops[i]; o.t += dt; _p.set(o.x, o.y + o.t * 0.5, o.z).project(ctx.camera);
      o.el.style.left = (rect.left + (_p.x + 1) / 2 * rect.width).toFixed(1) + 'px'; o.el.style.top = (rect.top + (1 - _p.y) / 2 * rect.height).toFixed(1) + 'px';
      o.el.style.opacity = String(Math.max(0, Math.min(1, 2.2 - o.t * 1.2))); o.el.hidden = _p.z > 1;
      if (o.t > 1.9) { o.el.remove(); pops.splice(i, 1); }
    }
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) { toastEl.hidden = true; toastFn = null; } else if (toastFn) { const t = toastFn(); if (t !== toastTxt) { toastTxt = t; toastEl.textContent = t; } } }
  }
  // меню площадки или палатки: список построек с ценой, недоступные - серые с причиной
  const menuEl = document.createElement('div'); menuEl.className = 'hud eco-menu'; menuEl.hidden = true; document.body.appendChild(menuEl);
  menuEl.addEventListener('pointerdown', (e) => e.stopPropagation());
  const WHY = { nofaith: '믿음이 부족해요', max: '이미 있음', closed: '자리가 막혔어요', no: '불가', stones: '먼저 바위 치우기' };
  let menuFor = null;
  function openMenu(title, items, sx, sy, key, sub = '') {
    menuEl.innerHTML = ''; menuFor = key;
    const h = document.createElement('h4'); h.textContent = title; menuEl.appendChild(h);
    if (sub) { const q = document.createElement('p'); q.className = 'eco-sub'; q.textContent = sub; menuEl.appendChild(q); }
    for (const it of items) {
      const b = document.createElement('button'); b.type = 'button'; b.disabled = !it.ok; b.dataset.type = it.type;
      b.innerHTML = '<span class="eco-ic"></span><span></span><small></small>'; if (it.icon) b.firstChild.innerHTML = it.icon; else b.firstChild.remove();
      b.children[b.children.length - 2].textContent = it.label || NAMES[it.type]; b.lastChild.textContent = it.note || (it.ok ? it.cost + ' ' + veryWord(it.cost) : WHY[it.why] || '');
      b.addEventListener('click', () => { closeMenu(); it.go(); }); menuEl.appendChild(b);
    }
    menuEl.hidden = false;
    const w = menuEl.offsetWidth || 200, hh = menuEl.offsetHeight || 120;
    // низ меню - над нижней панелью кнопок (проверка 26.11: меню кузни у низа экрана закрывало "Скрыть панель")
    const bar = document.querySelector('.hud.bar'), br = bar && !document.body.classList.contains('ui-hidden') ? bar.getBoundingClientRect() : null;
    const L = Math.max(8, Math.min(innerWidth - w - 8, sx + 12)), bottom = br && br.height > 0 && L < br.right && L + w > br.left ? br.top - 8 : innerHeight - 8;
    menuEl.style.left = L + 'px'; menuEl.style.top = Math.max(8, Math.min(bottom - hh, sy - hh / 2)) + 'px';
  }
  const closeMenu = () => { menuEl.hidden = true; menuFor = null; };
  const veryWord = (n) => (n === 1 ? '믿음' : n >= 2 && n <= 4 ? '믿음' : '믿음');
  function orderPlot(plotId, type) {
    const res = E.order(S, plotId, type);
    if (res === 'ok') { audio.at('pop', plots[plotId].x, plots[plotId].z); const anyB = S.people.some((p) => p.role === 'carpenter'), pe = RULES.build[type].peasants; toast(NAMES[type] + ': ' + (anyB ? (type === 'wreck' ? '목수들이 가서 밀물 전까지 일합니다' : '목수들이 갑니다') : pe ? '실직자들이 짓습니다' : '공사가 목수를 기다립니다 - 목공소에서 망치를 사세요')); }
    else toast(res === 'nofaith' ? '믿음이 부족해요' : res === 'stones' ? '먼저 밭의 바위를 치우세요' : res === 'max' ? '이미 있는 건물입니다' : '여기는 지금 지을 수 없어요');
    return res;
  }
  function plotMenu(plotId, sx, sy) {
    const q = S.plots[plotId], jb = E.plotJob(S, plotId);
    const items = E.menu(S, plotId).map((m) => ({ ...m, go: () => orderPlot(plotId, m.type),
      note: m.type === 'wreck' ? (m.ok ? '목수들, 썰물에' : jb ? '이미 해체 중' : '해체됨') : m.type === 'clear' && !m.ok && m.why === 'max' ? (q.cleared ? '치워짐' : '이미 치우는 중') : undefined }));
    // поправка 3.6: на дальних землях - что это за место и что нужно
    const sub = q.kind === 'rye' ? (q.cleared ? '밭이 정리됐어요: 풍차를 세우세요. 낫을 든 농부가 50초 전에 와야 하고, 밀가루 수레는 80초에 출발합니다'
      : '밭에 바위가 있어요: 먼저 치우기 (목수 한 명 60초, 두 명 40초; 작업은 사라지지 않음), 그 다음 풍차')
      : q.kind === 'wreck' ? '해체된 부분: ' + q.parts + ' / ' + RULES.wreck.parts + '. 목수들은 낮 전 썰물에만 일합니다. 부분마다 믿음 4의 잔해, 마지막 이후에는 어부들의 배'
      : q.kind === 'stand' ? '매복처에서 궁수가 사슴을 사냥합니다: 사슴 믿음 3, 고기는 직접 나릅니다' : q.kind === 'oakmill' ? '참나무 통나무 - 믿음 6, 15초마다' : '';
    openMenu(PLOT_TITLE[q.kind] || '무엇을 지을까요?', items, sx, sy, 'plot' + plotId, sub);
  }
  function tentMenu(sx, sy) {
    const t = S.buildings.find((b) => b.type === 'tent'); if (!t) return false;
    const ok = !t.upgrading && S.wallet.n >= RULES.build.upgrade.cost;
    openMenu('천막: ' + E.capOf(t) + ' 자리', [{ type: 'upgrade', cost: RULES.build.upgrade.cost, ok, why: t.upgrading ? 'max' : 'nofaith', go: () => { const r = E.upgradeTent(S); toast(r === 'ok' ? '목수가 천막을 개량합니다: 주민 4명 집' : '믿음이 부족해요'); } }], sx, sy, 'tent');
    return true;
  }
  // Ж2 (тест руками 7): нанятый после колокола (E.NIGHT_HIRE: ждёт у лагеря, p.waitDawn) сразу идёт за стены, если есть проход
  // (ворота открыты - закат, или пролом) не дальше NIGHT_HIRE_GATE от него и на пути нет чудиков (ближе 2.5 к отрезку до ворот,
  // 2.0 - от ворот к костру); иначе ждёт утра у лагеря (взял пока). Проверка - при найме и раз в 0.5 с, пока ждёт
  const NIGHT_HIRE_GATE = 7;
  const segD = (w, ax, az, bx, bz) => { const vx = bx - ax, vz = bz - az, u = Math.max(0, Math.min(1, ((w.x - ax) * vx + (w.z - az) * vz) / (vx * vx + vz * vz || 1))); return Math.hypot(ax + vx * u - w.x, az + vz * u - w.z); };
  function nightHireCheck(f) {
    const p = f.p; if (!p.waitDawn || S.phase === 'day') return false;
    const sg = ctx.siegeState, W = [...(sg ? sg.walkers.filter((w) => w.state !== 'gone') : []), ...(life.threatList ? life.threatList() : [])], x = f.v.x, z = f.v.z;
    let tgt = null;
    if (!S.gates.length) tgt = { x: S.fire.x, z: S.fire.z, d: Math.hypot(S.fire.x - x, S.fire.z - z) };
    else for (const g of S.gates) { const r = Math.hypot(g.x, g.z) || 1, ox = g.x * (1 + 0.6 / r), oz = g.z * (1 + 0.6 / r), ix = g.x * (1 - 0.6 / r), iz = g.z * (1 - 0.6 / r);
      if (life.fenceBlocked && life.fenceBlocked(ox, oz, ix, iz)) continue;   // ворота закрыты (ночь) или глухая стена с калиткой
      const d = Math.hypot(ox - x, oz - z); if (d <= NIGHT_HIRE_GATE && (!tgt || d < tgt.d)) tgt = { x: ox, z: oz, d }; }
    if (!tgt || tgt.d > NIGHT_HIRE_GATE) return false;
    // успеет до закрытия ворот (конец заката; ночь началась - nightT от -emergeS до 0, siege-rules beginNight), бегом, запас 1.5 с
    if (sg && S.gates.length) { const left = sg.isNight ? (sg.shut ? 0 : -sg.nightT) : Math.max(0, RULES.dayS + RULES.duskS - S.dayT); if (tgt.d * 1.2 / RULES.runSpeed > left - 1.5) return false; }
    if (W.some((w) => segD(w, x, z, tgt.x, tgt.z) < 2.5 || segD(w, tgt.x, tgt.z, S.fire.x, S.fire.z) < 2.0)) return false;
    return E.hireGo(S, p.id);
  }
  let hireT = 0;
  function hireTramp(p) {
    const res = E.hire(S, p.id);
    if (res === 'ok') { const f = folk.get(p.id); if (f) nightHireCheck(f); toast('떠돌이를 고용했어요: 마을로 갑니다'); return res; }
    toast(res === 'nobed' ? '집에 자리가 없어요: 집을 짓거나 천막을 개량하세요' : res === 'nofaith' ? '고용에는 믿음 1이 듭니다' : '불가');
    return res;
  }
  function fieldUpAt(b) {   // Ж10: улучшение поля
    const r = E.fieldUp(S, b.id); toast(r === 'ok' ? '목수들이 풍차와 둘째 밭을 짓습니다' : r === 'nofaith' ? '풍차 비용 ' + RULES.fieldMillUp.cost + ' 믿음' : '불가'); return r;
  }
  function buyAt(b, tool) {
    tool = tool || b.rack.tool;
    const res = E.buyTool(S, b.id, tool), name = TOOL_NAMES[tool], c = E.toolCost(tool);
    toast(res === 'ok' ? name + ' 선반에서: 가장 가까운 빈 주민이 가져가며, 될 사람은 ' + TOOL_WHO[tool] : res === 'nofaith' ? name + ' 비용 ' + c + ' ' + veryWord(c) : res === 'full' ? '선반이 가득 찼어요' : res === 'taken' ? '건물에 이미 일꾼이 있어요' : '불가');
    if (res === 'ok') audio.at('tink', b.rackPos.x, b.rackPos.z);
    return res;
  }
  // Нажатие на здание профессии или его стойку (пункт 3 теста руками): меню "Купить: молот - 2 веры" со значком.
  // У кузни выбор: лук (лучник) или копьё (копейщик) - решение Лёши 21:51
  const WHYB = { nofaith: '믿음이 부족해요', full: '선반 가득', taken: '일꾼 있음', no: '불가' };
  function rackMenu(b, sx, sy) {
    const items = E.rackTools(b).map((tool) => { const why = E.canBuy(S, b.id, tool), c = E.toolCost(tool);
      return { type: tool, icon: ICON[tool], label: '구매: ' + TOOL_NAMES[tool].toLowerCase() + ' (' + TOOL_WHO[tool] + ')', cost: c, ok: why === 'ok', note: why === 'ok' ? c + ' ' + veryWord(c) : WHYB[why] || '', go: () => buyAt(b, tool) }; });
    // Ж10: у поля - улучшение (мельница и второе поле)
    if (b.type === 'field' && RULES.fieldMillUp && RULES.fieldMillUp.on && !b.millUp) { const why = E.canFieldUp(S, b.id), c = RULES.fieldMillUp.cost;
      items.push({ type: 'fieldup', label: b.upgrading ? '풍차 건설 중' : '풍차와 둘째 밭', cost: c, ok: why === 'ok', note: why === 'ok' ? c + ' ' + veryWord(c) : why === 'nofaith' ? '믿음이 부족해요' : '', go: () => fieldUpAt(b) }); }
    const holders = b.rack.crew ? E.crewOf(S, b) : S.people.filter((p) => p.kind === 'peasant' && p.role === b.rack.role && (b.rack.max > 1 || p.work === b.id)).length;
    const sub = '산 물건은 선반에 걸리고 빈 주민이 가져갑니다. 선반에: ' + b.rack.n + ' / ' + b.rack.max + (b.rack.crew ? ', 어부 창병: ' + holders + ' / ' + b.rack.crew : b.rack.max > 1 ? ', ' + (b.type === 'smithy' ? '경비' : '목수') + ': ' + holders : b.worker !== null ? ', 일꾼 있음' : ', 일꾼 없음');
    openMenu(NAMES[b.type], items, sx, sy, 'rack' + b.id, sub);
    return true;
  }
  // нажатие на бродягу или его лагерь (пункт 17): меню с ценой найма
  function hireMenu(p, sx, sy) {
    const fb = E.freeBeds(S), ok = fb > 0 && S.wallet.n >= RULES.hireCost;
    const cm = S.camps[p.camp], cName = cm && LAY.camps[cm.id] && LAY.camps[cm.id].name;
    openMenu(cName || '야영지 옆 떠돌이', [{ type: 'hire', icon: ICON.hire, label: '마을로 고용', cost: RULES.hireCost, ok, note: ok ? '고용 - ' + RULES.hireCost + ' 믿음' : fb <= 0 ? '집에 자리 없음' : '믿음이 부족해요', go: () => hireTramp(p) }], sx, sy, 'hire' + p.id, '고용 비용 ' + RULES.hireCost + ' 믿음. 고용된 사람은 집에서 삽니다 (빈자리: ' + Math.max(0, fb) + ')');
    return true;
  }

  // ---------------------------------------------------------------- нажатие
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
  function ground(ray) { let y = 0.6; for (let k = 0; k < 3; k++) { plane.constant = -y; if (!ray.intersectPlane(plane, hit)) return null; y = Math.max(0, height(hit.x, hit.z)); } return hit; }
  // что под точкой: бродяга, лагерь, стойка, палатка, свободная площадка
  function what(ray) {
    const h = ground(ray); if (!h) return null;
    let best = null, bd = 0.5;
    for (const p of S.people) if (p.kind === 'tramp') { const f = folk.get(p.id), x = f ? f.v.x : p.x, z = f ? f.v.z : p.z, d = Math.hypot(x - h.x, z - h.z); if (d < bd) { bd = d; best = { kind: 'tramp', p }; } }
    if (best) return best;
    // свободная площадка под пальцем важнее лагеря рядом (пункт 18: край площадки лесопилки уходил в найм у лагеря)
    for (const p of S.plots) if (E.plotOpen(S, p.id) && Math.hypot(p.x - h.x, p.z - h.z) < plots[p.id].r) return { kind: 'plot', plot: p };
    for (const c of S.camps) if (S.lands[c.key] && Math.hypot(c.x - h.x, c.z - h.z) < 1.3) { const p = S.people.find((q) => q.kind === 'tramp' && q.camp === c.id); if (p) return { kind: 'tramp', p }; }
    for (const b of S.buildings) if (b.rack && Math.hypot(b.rackPos.x - h.x, b.rackPos.z - h.z) < 0.55) return { kind: 'rack', b };
    for (const b of S.buildings) if (b.rack && b.state === 'done' && Math.hypot(b.x - h.x, b.z - h.z) < (b.type === 'field' ? 0.9 : 0.85)) return { kind: 'rack', b };
    const t = S.buildings.find((b) => b.type === 'tent'); if (t && Math.hypot(t.x - h.x, t.z - h.z) < 0.75) return { kind: 'tent', b: t };
    for (const p of S.plots) if (E.plotOpen(S, p.id) && Math.hypot(p.x - h.x, p.z - h.z) < plots[p.id].r) return { kind: 'plot', plot: p };
    return null;
  }
  // main.js: нажатие на остров. true - нажатие наше (дальше не идёт)
  function tap(ray, e) {
    if (!menuEl.hidden) { closeMenu(); return true; }
    const sx = e ? e.clientX : innerWidth / 2, sy = e ? e.clientY : innerHeight / 2;
    // башни и логова (оборона, siege.js): места башен у ворот и на второй земле, поход на логово
    if (ctx.siegeTap && ctx.siegeTap(ray, sx, sy)) return true;
    const w = what(ray); if (!w) return false;
    if (w.kind === 'tramp') hireMenu(w.p, sx, sy);
    else if (w.kind === 'rack') rackMenu(w.b, sx, sy);
    else if (w.kind === 'tent') tentMenu(sx, sy);
    else if (w.kind === 'plot') plotMenu(w.plot.id, sx, sy);
    return true;
  }
  const hover = (ray) => !!what(ray) || !!(ctx.siegeHover && ctx.siegeHover(ray));
  // кружки мест (siege.js): место занято - кружок гаснет
  life.plotBusy = (q) => S.plots.some((p) => (p.building !== null || (p.kind === 'wreck' && p.parts >= RULES.wreck.parts)) && Math.hypot(p.x - q.x, p.z - q.z) < 0.4);

  // ---------------------------------------------------------------- события правил
  function onEvent(ev) {
    if (ev.type === 'tramp') { const p = E.byId(S, ev.p); figure(p, false); }
    else if (ev.type === 'decor') { const p = E.byId(S, ev.p); figure(p, false); }
    else if (ev.type === 'hired') { const f = folk.get(ev.p); if (f) { setLook(f.v, 'idle'); f.look = 'idle'; audio.at('cheer', f.v.x, f.v.z); } }
    else if (ev.type === 'role') { const f = folk.get(ev.p); if (f) { setLook(f.v, 'worker'); f.look = 'worker'; audio.at('cheer', f.v.x, f.v.z); for (let i = 0; i < 10; i++) fx.spark(f.v.x, f.v.root.position.y + 0.5, f.v.z, 0.6, 2.6, 3.2); } }
    else if (ev.type === 'order') { if (ev.work) return; const b = E.building(S, ev.b); if (ev.fieldup) { const vw = views.get(b.id); if (vw) { vw.k = 0; vw.set(0.01); } return; } if (ev.upgrade) upgradeView(b); else views.set(b.id, makeView(b)); }   // Ж10: улучшение поля - тот же вид   // расчистка и корабль - работы без здания
    else if (ev.type === 'cleared') { const q = S.plots[ev.plot]; audio.at('build', q.x, q.z); for (let i = 0; i < 12; i++) fx.smoke(q.x + RR(-1, 1), height(q.x, q.z) + 0.2, q.z + RR(-1, 1), 0.4); toast('밭이 정리됐어요: 풍차를 세울 수 있어요'); }
    else if (ev.type === 'wreckPart') { const q = S.plots[ev.plot]; audio.at('build', q.x, q.z); for (let i = 0; i < 10; i++) fx.smoke(q.x + RR(-1, 1), height(q.x, q.z) + 0.2, q.z + RR(-1, 1), 0.35); toast('배 일부를 해체했어요 (' + ev.parts + ' / ' + RULES.wreck.parts + '): 아이들이 잔해를 나릅니다'); }
    else if (ev.type === 'tide') toast('밀물: 배가 물에 잠겨 덜 끝낸 부분이 사라졌어요. 목수들은 아침에 돌아옵니다', 3.5);
    else if (ev.type === 'boat') toast('배를 해체했어요: 어부들에게 배가 생겨 어획이 늘어납니다', 3.5);
    else if (ev.type === 'built' && ev.kind === 'fieldup') { const vw = views.get(ev.b); if (vw) { vw.k = 1; vw.set(1); boxObstacles(vw); if (ctx.grass && vw.field2) ctx.grass.clearUnder(vw.field2); } toast('풍차 완성: 둘째 밭, 선반에 두 번째 낫'); }   // Ж10
    else if (ev.type === 'built') { const b = E.building(S, ev.b), vw = views.get(b.id); if (vw) finish(b, vw); }
    else if (ev.type === 'faith') { popup(ev.n, ev.x, ev.z); if (ev.loot) for (const f of folk.values()) if (f.carry && !f.p.carry) { world.remove(f.carry); f.carry = null; } }
    // направление "Дух": принесённое к костру - дань у костра (spirit.js), не в кошелёк
    else if (ev.type === 'tribute') { if (ctx.spirit) ctx.spirit.onTribute(ev); if (ev.loot) for (const f of folk.values()) if (f.carry && !f.p.carry) { world.remove(f.carry); f.carry = null; } }
    else if (ev.type === 'bell') { if (BELL_SOUND) { audio.at('bellTown', 0, 0); setTimeout(() => audio.at('bellTown', 0, 0), 700); setTimeout(() => audio.at('bellTown', 0, 0), 1400); } }   // 28.11 Лёша: плашку про колокол и пустой кошелёк убрали (ctx.bellText остаётся для проверок)
    else if (ev.type === 'drop') { const vw = views.get(ev.b); if (vw && vw.cart) vw.cartK = 0; }
    else if (ev.type === 'cargo') { const b = E.building(S, ev.b); audio.at('pop', b.storePos.x, b.storePos.z); if (ctx.spirit) ctx.spirit.onCargo(b, ev.n); if (S.spirit && CART_TRIPS) { const vw = views.get(b.id); if (vw && vw.cart) vw.load = (vw.load || 0) + ev.n; } }   // дух: дань копится в постройке; груз - и в ходку с тачкой (п.5)
    else if (ev.type === 'knocked') { const f = folk.get(ev.p); if (f) { if (ev.tool) { setLook(f.v, 'idle'); f.look = 'idle'; } f.v.ecoClip = 'scared'; audio.at('plop', f.v.x, f.v.z); for (let i = 0; i < 8; i++) fx.spark(f.v.x, f.v.root.position.y + 0.5, f.v.z, 3, 1.2, 0.4); } }
    else if (ev.type === 'tramped') { const f = folk.get(ev.p); if (f) { setLook(f.v, 'tramp'); f.look = 'tramp'; } }
    // ушёл с острова: место на бревне освобождается (иначе бревно числилось занятым до конца игры), груз в руках - убрать
    else if (ev.type === 'left') { const f = folk.get(ev.p); if (f) { if (f.seat) { f.seat.by = 0; f.seat = null; } if (f.carry) { world.remove(f.carry); f.carry = null; } life.ecoHide(f.v); folk.delete(ev.p); } }
    // тест руками 3, п.13: туша оленя - не на голове, а на тачке, которую охотник катит к костру (охоту на оленей убирает П флагом)
    else if (ev.type === 'gathered') { const f = folk.get(ev.p); if (f && ev.loot && ev.loot.cargo === 'deer') haulStart(f, ev.loot); else if (f) { f.carry = lootMesh(ev.loot); f.carry.scale.setScalar(0.9); world.add(f.carry); } }
    else if (ev.type === 'dropped') { const f = folk.get(ev.p); if (f && f.carry) { world.remove(f.carry); f.carry = null; } }
    else if (ev.type === 'hare') { const f = folk.get(ev.p); if (f) { f.v.ecoClip = 'bow_shoot'; audio.at('bowShot', f.v.x, f.v.z); audio.at('plop', ev.x, ev.z); } }
    else if (ev.type === 'lootDrop') { for (let i = 0; i < 6; i++) fx.spark(ev.x, height(ev.x, ev.z) + 0.2, ev.z, 3.4, 2.2, 0.8); }
    else if (ev.type === 'gameIn') offerGame(ev);   // 28.11 охота-истукан: дичь сдана у истукана
    else if (ev.type === 'lootPick') { const f = folk.get(ev.p); if (f) { audio.at('coin', f.v.x, f.v.z, 0.6); for (let i = 0; i < 6; i++) fx.spark(f.v.x, f.v.root.position.y + 0.5, f.v.z, 3.4, 2.6, 0.9); } }
    else if (ev.type === 'berries' && farViews.berry) farViews.berry.n = -1;
  }
  // метка цены над лагерем бродяг (пункт 17)
  for (const c of camps) tag({ at: () => (c.on ? { x: c.c.x, y: height(c.c.x, c.c.z) + 0.95, z: c.c.z } : null),
    text: () => (S.phase === 'day' && c.on && S.people.some((p) => p.kind === 'tramp' && p.camp === c.c.id) ? '고용 - ' + RULES.hireCost + ' 믿음' : '') });
  views.set(S.buildings[0].id, makeView(S.buildings[0]));

  // ---------------------------------------------------------------- кадр
  let landT = 0, time = 0;
  function sync() {
    for (const k in regions.byKey) { const up = regions.byKey[k].state >= 3; if (!!S.lands[k] !== up) E.setLand(S, k, up); }
    // суша под площадкой: середина и 8 точек по краю выше травы (как кружки мест в siege.js)
    // площадки у стен снаружи - только когда стоят все 4 участка частокола (решение Лёши 21:17)
    const sg0 = ctx.siegeState, wallsDone = !!sg0 && sg0.plots.every((q) => q.state === 'built' || q.state === 'broken');
    // дальние площадки (поправка 3.6) - по середине: корабль лежит на мели у воды, поле дола шире кружка
    // тест руками 6, Б3 (правка исполнителя Б): зоны домов по одной - какие площадки закрыты, решает siege.js zoneBlocked
    const zb = ctx.zoneBlocked ? ctx.zoneBlocked(S) : null;
    for (const p of S.plots) { const q = plots[p.id]; let ok = height(p.x, p.z) >= (q.far ? 0.25 : 0.3); for (let k = 0; !q.far && ok && k < 8; k++) ok = height(p.x + Math.cos(k * 0.785) * q.r, p.z + Math.sin(k * 0.785) * q.r) >= 0.3; if ((zb ? zb.has(p.id) : q.outer && !wallsDone) && p.building === null) ok = false; E.setDry(S, p.id, ok); }
    // ворота для сторожей: построенные участки частокола
    // 27.11 ворота (GATE_SOLID): без глухой стены (WICKET_WALL) - там ворот нет, сторож не встаёт у бутафорского "проёма" стены
    const sg = ctx.siegeState; S.gates = sg ? sg.plots.filter((q) => (q.state === 'built' || q.state === 'broken') && !(GATE_SOLID && WICKET_WALL && q.wicket)).map((q) => LAY.ring1.gates[q.i]) : [];
    // 27.11 охота: ворота, через которые лучники выходят на охоту (без калиток глухой стены): сторона = номер участка, как в S.posts
    S.huntGates = sg ? sg.plots.filter((q) => (q.state === 'built' || q.state === 'broken') && !(sg.around && sg.around[q.i] >= 0)).map((q) => ({ side: q.i, x: LAY.ring1.gates[q.i].x, z: LAY.ring1.gates[q.i].z })) : [];
    // берег рыбака-копейщика (тест руками 3, п.2): раз в 3 с заново - земли поднимаются, берег сдвигается
    if (RULES.fisherSpear && (shoreT -= 0.5) <= 0) { shoreT = 3; for (const p of S.plots) if (p.kind === 'fishery') p.shore = p.building !== null ? shoreLine(p) : null; }
  }
  // Места у воды вдоль берега около навеса: лучи от середины острова наружу через 3.75 градуса (в секторе +-70 градусов
  // от навеса), на каждом - последняя суша перед водой, на 0.15 вглубь. Берём сплошной кусок берега (соседние точки не дальше
  // 1.6) не дальше 7.5 от навеса, вокруг ближайшей к навесу точки, и прореживаем до шага 0.9. По порядку - вдоль берега
  let shoreT = 0;
  function shoreLine(pl) {
    const a0 = Math.atan2(pl.z, pl.x), all = [];
    for (let k = -18; k <= 18; k++) {
      const a = a0 + k * 0.0654, ux = Math.cos(a), uz = Math.sin(a); let last = -1;
      for (let r = 5.6; r < 32; r += 0.2) { if (height(ux * r, uz * r) < 0.14) break; last = r; }
      // стоит у самой воды (на песке, 0.15 от кромки); дом, сушилку и прочее (OBST) проверяем чуть глубже, на траве
      const r = last - 0.15, x = ux * r, z = uz * r, ri = last - 0.7, ok = !life.freeAt || height(ux * ri, uz * ri) < 0.3 || life.freeAt(ux * ri, uz * ri, 0.15);
      const lair = LAY.lairs.some((q) => Math.hypot(q.x - x, q.z - z) < 2.4);   // у логова (Рыбацкий берег) не стоит
      all.push(last > 0 && r > 5.6 && height(x, z) >= 0.16 && Math.hypot(x - pl.x, z - pl.z) < 7.5 && ok && !lair ? { x: +x.toFixed(2), z: +z.toFixed(2) } : null);
    }
    let c = -1, cd = 1e9; all.forEach((q, i) => { if (q) { const d = Math.hypot(q.x - pl.x, q.z - pl.z); if (d < cd) { cd = d; c = i; } } });
    if (c < 0) return null;
    const near = (i, j) => all[i] && all[j] && Math.hypot(all[i].x - all[j].x, all[i].z - all[j].z) < 1.6;
    let i0 = c, i1 = c; while (i0 > 0 && near(i0 - 1, i0)) i0--; while (i1 < all.length - 1 && near(i1, i1 + 1)) i1++;
    const out = []; for (let i = i0; i <= i1; i++) { const q = all[i]; if (!out.length || Math.hypot(q.x - out[out.length - 1].x, q.z - out[out.length - 1].z) >= 0.9) out.push(q); }
    return out;
  }
  function update(dt) {
    time += dt;
    const clk = ctx.clock || { dayT: 0, phase: 'day' };
    landT -= dt; if (landT <= 0) { landT = 0.5; sync(); }
    // где молятся: у первого тотема, потом у большого. Тотем сменился - молящиеся переходят к новому
    const ps = life.praySpot; if (ps && (ps.x !== S.totem.x || ps.z !== S.totem.z)) { S.totem = { x: ps.x, z: ps.z }; S.totem0 = S.totem; for (const f of folk.values()) if (f.p.task && f.p.task.type === 'pray') goal(f); }
    // позиции фигурок -> правила (ходит картинка)
    for (const f of folk.values()) { if (!f.v.alive) continue; f.p.x = f.v.x; f.p.z = f.v.z; }
    E.step(S, dt, { dayT: clk.dayT, phase: clk.phase, faith: ctx.faith, ground: ctx.siegeState ? ctx.siegeState.ground : null });
    if ((hireT -= dt) <= 0) { hireT = 0.5; for (const f of folk.values()) if (f.p.waitDawn) nightHireCheck(f); }   // Ж2 (7): нанятые ночью
    fleeStep(dt);
    // ребёнок несёт найденное над головой
    // ноша над головой; ягоды (тест руками 3, п.6, исполнитель В) - не над головой, а в корзинке у пояса справа, у ребёнка ниже
    for (const f of folk.values()) if (f.carry) {
      const v = f.v;
      if (f.p.carry && f.p.carry.cargo === 'berries') {
        const k = v.kid ? 0.66 : 1, sn = Math.sin(v.ry), cs = Math.cos(v.ry);
        if (!f.carryLow) { f.carryLow = true; f.carry.scale.setScalar(0.62 * k); }
        f.carry.position.set(v.x - cs * 0.085 * k + sn * 0.03 * k, v.root.position.y + 0.17 * k, v.z + sn * 0.085 * k + cs * 0.03 * k);
      } else f.carry.position.set(v.x, v.root.position.y + 0.45, v.z);
      f.carry.rotation.y = v.ry;
    }
    for (const ev of S.events) onEvent(ev);
    S.events.length = 0;
    chatStep(dt);
    // новые цели -> life.js; стоящим - смена клипа время от времени
    for (const f of folk.values()) {
      const p = f.p, v = f.v;
      if (f.seq !== p.seq) { f.seq = p.seq; goal(f); continue; }
      if (f.trip) continue;   // ходка с тачкой (п.5): клип и простой у костра ведёт tripStep
      // Ж7 (тест руками 6): выбитый бредёт к лагерю и иногда встаёт (1.2-2.2 с, грустная стойка), потом бредёт дальше
      if (p.task && p.task.type === 'camp' && p.task.sad && !p.arrived) {
        if (v.state === 'walk') { f.sadT = (f.sadT > 0 ? f.sadT : RR(4, 8)) - dt; if (f.sadT <= 0) { f.sadT = -RR(1.2, 2.2); v.state = 'do'; v.act = 'idle'; v.ecoClip = 'sad_idle'; v.timer = 1e9; } continue; }
        if (v.state === 'do' && f.sadT < 0) { f.sadT += dt; if (f.sadT >= 0) { f.sadT = RR(4, 8); goal(f); } continue; }
      }
      if (v.state !== 'do' || f.chat) continue;   // Ж9: в разговоре клипы ведёт chatStep
      if (f.dAct && f.dAct.kind === 'sweep' && v.act === 'work') f.sweepT = (f.sweepT || 0) + dt;
      f.t -= dt;
      if (f.t > 0) continue;
      const t = p.task ? p.task.type : '';
      f.t = RR(7, 13);
      if (t === 'fire' && !f.seat && S.phase === 'day' && Math.random() < 0.45 && chatWith(f, 3.5)) { /* Ж9: подошёл к соседу у огня поговорить */ }
      else if (t === 'fire' || t === 'shelter') { v.ecoClip = fireClip(p, f); }
      else if (t === 'work') {
        // Ж10: жнец в дни роста ходит по полю и полет - от грядки к грядке (правила о шагах не знают: цель та же)
        const fb = E.building(S, p.work);
        if (fb && fb.type === 'field' && RULES.fieldGrow && RULES.fieldGrow.on && !(mowing() && E.fieldRipe(S, fb)) && Math.random() < 0.6) { const vw = views.get(fb.id), fl = vw && (vw.field2 && fb.millUp && fb.worker !== p.id ? vw.field2 : vw.field); if (fl) { const wp = new THREE.Vector3(RR(-0.7, 0.7), 0, RR(-0.55, 0.55)); fl.localToWorld(wp); life.ecoGo(v, wp.x, wp.z, { r: 0.05, fx: wp.x + RR(-1, 1), fz: wp.z + RR(-1, 1) }); f.t = RR(6, 10); continue; } }
        v.ecoClip = workClip(p);
      }
      else if (t === 'camp') { v.ecoClip = pick(['sad_idle', 'sad_idle2', 'warm', 'crouch']); }
      else if (t === 'hiredWait') { v.ecoClip = pick(['warm', 'look', 'idle_look']); }
      else if (t === 'hunt') { v.ecoClip = 'crouch'; f.t = 2; }
      else if (t === 'patrol') { v.face = (v.face || 0) + RR(-1.3, 1.3); v.ecoClip = pick(['look', 'idle_look', 'idle']); f.t = RR(1.2, 2.2); }   // Ж1: оглядывается
      else if (t === 'decor') { if (!f.home) decorGo(f); }
      else if (t === 'hew' && f.gate && !f.gate.on) goal(f);   // ворота достроены - назад к плотницкой
      else if (t === 'deposit' || t === 'cartOut') { v.ecoClip = 'idle'; }
    }
    // охотник целится сидя, последние 2.5 с - выстрел
    for (const f of folk.values()) { const t = f.p.task; if (t && t.type === 'hunt' && t.aim >= 0 && f.v.state === 'do') f.v.ecoClip = t.aim > RULES.hares.aim - 1.7 ? 'bow_shoot' : 'crouch'; }
    // оружие в руках у сторожей всегда (лук, копьё): people.js отдаёт его фигурке (villager-rig.js setKeep)
    for (const f of folk.values()) { const k = f.p.kind === 'peasant' && f.p.role === 'guard' && (f.p.tool === 'bow' || f.p.tool === 'spear') ? f.p.tool : ''; if (f.v.keepTool !== k) f.v.keepTool = k; }
    // кузнец у горна - звон молота (тест 2, п. 21)
    if (!WORK_SND_FRAME) for (const f of folk.values()) if (f.p.decor === 'smith' && f.v.ecoClip === 'forge' && f.v.state === 'do' && f.v.act === 'work' && Math.random() < dt * 0.7) audio.at('forge', f.v.x, f.v.z);
    // декор уходит в дом вечером (до колокола), утром выходит
    for (const f of folk.values()) if (f.p.kind === 'decor' && f.p.task && f.p.task.type === 'decor' && !f.home && S.dayT > 128 && f.v.state === 'do') decorGo(f);
    // здания: стадия стройки, стойка, склад, тачка, поле
    // свет в окнах (тест руками 3, п.24, исполнитель В): у домов, где кто-то живёт (p.home), раз в 0.5 с
    litT -= dt; const homes = litT <= 0 ? new Set(S.people.map((p) => p.home).filter((h) => h !== null && h !== undefined)) : null; if (homes) litT = 0.5;
    for (const b of S.buildings) {
      const vw = views.get(b.id); if (!vw) continue;
      if (homes && vw.hut && vw.hut.userData.setLit) vw.hut.userData.setLit(b.state === 'done' && homes.has(b.id));
      if (b.job) { const k = b.job.work / b.job.need; if (Math.abs(k - vw.k) > 0.01) { vw.k = k; vw.set(k); if (b.job.builders.length && Math.random() < dt * 3) fx.smoke(b.x + RR(-0.7, 0.7), height(b.x, b.z) + 0.15, b.z + RR(-0.7, 0.7), 0.3); if (!WORK_SND_FRAME && b.job.builders.length && Math.random() < dt * 0.6) audio.at('construct', b.x, b.z); } }   // звук стройки (тест 2, п. 21)
      if (vw.rack) { const key = b.rack.n + ':' + (b.rack.items || []).join(','); if (vw.rackN !== key) { vw.rackN = key; const it = (b.rack.items || []).slice(0, b.rack.n); while (it.length < b.rack.n) it.push(b.rack.tool); vw.rack.userData.setItems ? vw.rack.userData.setItems(it) : vw.rack.userData.setCount(b.rack.n); } }
      if (vw.rack && vw.rack.userData.update) vw.rack.userData.update(time);
      if (vw.pile && vw.pileN !== b.store) { vw.pileN = b.store; vw.pile.userData.setCount(b.store); }
      if (vw.cart && vw.load) tripTry(b, vw);
      if (vw.cart) cartStep(b, vw, dt);
      for (const fo of [vw.field, vw.field2]) if (fo && fo.visible !== false && b.state === 'done') { const fl = fo.userData; const hk = fo === vw.field2 ? 'harv2' : 'harv'; if (b.harvested) { if (!vw[hk]) { vw[hk] = true; fl.setHarvested && fl.setHarvested(true); } } else { if (vw[hk]) { vw[hk] = false; fl.setHarvested && fl.setHarvested(false); } fl.setGrowth && fl.setGrowth(E.fieldGrowth(S, b)); /* Ж10: поле растёт несколько суток (у мельницы дола - за день, как было) */ } if (fl.update) fl.update(time); }
      if (vw.fieldMill && b.state === 'done') { const mm = vw.fieldMill.g.children[0]; if (mm) mm.traverse((o) => { if (o.userData && o.userData.update && o.userData.rotor !== undefined) o.userData.update(time, 0.7); }); }   // п.3: крылья мельницы у поля
      if (vw.mill && b.state === 'done') { const mm = vw.millG.children[0]; mm.traverse((o) => { if (o.userData && o.userData.update && o.userData.rotor !== undefined) o.userData.update(time, 0.7); }); }   // крылья мельницы крутятся
    }
    // лагеря: появляются с землёй, дымят
    for (const c of camps) { const up = !!S.lands[c.c.key]; if (up && !c.on) { c.on = true; onGround(c.m, c.c.x, c.c.z, c.m.rotation.y); } if (c.on) { c.m.userData.update && c.m.userData.update(time); c.smokeT -= dt; if (c.smokeT <= 0) { c.smokeT = 0.5; const s = c.m.userData.smoke; fx.smoke(c.c.x + s.x * 0.5, height(c.c.x, c.c.z) + s.y, c.c.z + s.z * 0.5, 0.25); } } }
    tripStep(dt); handStep(); haulStep();
    hareStep(dt, time); offerStep(dt); /* 28.11 охота-истукан */ dropStep(dt); farStep(dt); popStep(dt); tagStep(dt);
  }
  // очко убитого зайца на земле (пункт 14 теста руками 2): лежит, пока охотник не подберёт; подпрыгивает и блестит
  const dropViews = new Map();
  function dropStep(dt) {
    const alive = new Set();
    for (const d of S.drops) { alive.add(d.id); let v = dropViews.get(d.id); if (!v) { const m = lootMesh({ kind: 'faith' }); m.scale.setScalar(0.9); world.add(m); v = { m, t: 0 }; dropViews.set(d.id, v); }
      v.t += dt; v.m.position.set(d.x, height(d.x, d.z) + 0.06 + Math.abs(Math.sin(v.t * 3)) * 0.05 * Math.max(0, 1 - v.t / 6), d.z); v.m.rotation.y = v.t * 2; }
    for (const [id, v] of dropViews) if (!alive.has(id)) { world.remove(v.m); dropViews.delete(id); }
  }
  // тачка: стоит у склада, едет перед работником (ручки у него в руках), брошенная - стоит, где бросили
  function cartStep(b, vw, dt) {
    // в ходке с тачкой (п.5, дух) в тачке груз ходки vw.tripN, у правил тачка стоит пустой
    const c = vw.cart, cs = b.cart, n = S.spirit && CART_TRIPS ? vw.tripN || 0 : cs.n; vw.cargo.forEach((m, i) => { m.visible = i < n; });
    const by = vw.tripBy || (cs.state === 'moving' ? cs.by : 0);
    if (by) {
      const f = folk.get(by); if (!f || !f.v.alive) { if (vw.tripBy) { vw.tripBy = 0; vw.dropAt = { x: c.position.x, z: c.position.z, ry: c.rotation.y }; } return; }
      const v = f.v, ry = v.ry, k = vw.telega ? -0.95 : 0.36;   // тачку толкают перед собой, телегу тянут за собой
      c.position.set(v.x + Math.sin(ry) * k, height(v.x + Math.sin(ry) * k, v.z + Math.cos(ry) * k), v.z + Math.cos(ry) * k); c.rotation.set(0, ry, 0);
      vw.cartK += dt * (v.state === 'walk' ? 1 : 0); c.userData.update(vw.cartK, true, vw.telega ? 0.3 : 0.4);
      if (v.state !== 'walk' && (f.trip || (f.p.task && (f.p.task.type === 'cartOut' || f.p.task.type === 'cartBack')))) v.ecoClip = 'cart_idle';
    } else if (cs.state === 'dropped' || vw.dropAt) { const d = vw.dropAt || cs; if (vw.cartDrop !== d.x + d.z) { vw.cartDrop = d.x + d.z; c.position.set(d.x, height(d.x, d.z), d.z); c.rotation.set(0.12, vw.dropAt ? d.ry : c.rotation.y, 0.1); } }
    else { const q = parkOf(b); vw.cartDrop = null; c.position.set(q.x, height(q.x, q.z), q.z); c.rotation.set(0, q.ry, 0); }
  }
  // где тачка стоит у склада
  const parkOf = (b) => { const p = b.storePos, a = Math.atan2(b.x - p.x, b.z - p.z) + 1.9; return { x: p.x + Math.sin(a) * 0.45, z: p.z + Math.cos(a) * 0.45, ry: a + Math.PI / 2 }; };

  // ---------------------------------------------------------------- ходки с тачкой в город (тест руками 3, пункт 5)
  // Направление "Дух": груз постройки - дань у неё (spirit.js), тачки правил не ездят (Д23, Д24). Для вида: набралась полная
  // тачка (3 груза; у поля и мельницы - урожай дня) - работник берёт её у склада и катит по дороге к костру (лесоруб брёвна,
  // жнец снопы, рыбак рыбу), у костра разгружает и везёт пустую обратно, потом снова за работу. Правила о ходке не знают:
  // для них работник на месте и постройка работает (Д24: из-за тачки добыча не встаёт), дань остаётся у постройки.
  // Ходка - только если успевает до колокола (оценка econ-rules.js tripS). Новое дело правил (колокол, пора с дальней земли
  // домой) - тачку бросает, где стоит; следующая ходка начнётся с неё. CART_TRIPS = false - тачки стоят у склада, как было
  const trips = new Set();
  const tripWalk = (f, speed, clip) => { f.v.speedK = speed / RULES.speed; f.v.walkClip = clip; };
  function tripTry(b, vw) {
    if (!S.spirit || !CART_TRIPS || S.phase !== 'day' || b.state !== 'done' || b.worker === null) return;
    const cap = Math.min(E.cartCap(b), vw.cargo.length), P = RULES.prod[b.type]; if (vw.load < Math.min(cap, P && P.at ? P.n : cap)) return;
    const f = folk.get(b.worker); if (!f || f.trip || !f.v.alive || f.route) return;
    const p = f.p, v = f.v; if (!p.task || p.task.type !== 'work' || v.state !== 'do') return;
    if (S.dayT + E.tripS(S, b) + 8 > RULES.dayS || (b.far && E.farLate(S, b.workPos))) { vw.load = Math.min(vw.load, cap); return; }   // до колокола не успеет: ждёт утра
    const n = Math.min(cap, vw.load); vw.load -= n; vw.tripN = Math.min(cap, (vw.tripN || 0) + n);
    f.trip = { b, vw, phase: 'fetch', t: 0 }; trips.add(f); p.cartTrip = true;
    const at = vw.dropAt || parkOf(b);
    if (Math.hypot(at.x - v.x, at.z - v.z) > 0.6) { tripWalk(f, RULES.roleRun, 'run!'); walkTo(f, at.x, at.z, { r: 0.02, fx: at.x, fz: at.z }); }   // сначала к тачке
    else tripArrive(f);
  }
  function tripArrive(f) {
    const T = f.trip, v = f.v, b = T.b, vw = T.vw;
    if (T.phase === 'fetch') {   // взялся за ручки: по дороге к костру, с той стороны, откуда пришла дорога
      T.phase = 'out'; vw.tripBy = f.p.id; vw.dropAt = null;
      const P = RULES.prod[b.type]; tripWalk(f, vw.telega && P.cartSpeed ? P.cartSpeed : RULES.cartRun, vw.telega ? '' : 'cart_walk');
      const pts = cartRoute(b, v, { x: 0, z: 0 }), e = pts.length ? pts[pts.length - 1] : [v.x, v.z], a = Math.atan2(e[1], e[0]) + RR(-0.35, 0.35);
      const end = () => life.ecoGo(v, Math.cos(a) * 1.5, Math.sin(a) * 1.5, { r: 0.05, fx: 0, fz: 0 });
      if (pts.length) follow(f, pts, end); else end();
      return;
    }
    if (T.phase === 'out') {   // у костра: разгрузка
      T.phase = 'unload'; T.t = 2.4; v.act = 'idle'; v.ecoClip = 'cart_idle'; v.face = Math.atan2(-v.x, -v.z);
      vw.tripN = 0; audio.at('pop', v.x, v.z); for (let i = 0; i < 6; i++) fx.smoke(v.x + RR(-0.3, 0.3), height(v.x, v.z) + 0.15, v.z + RR(-0.3, 0.3), 0.25);
      return;
    }
    if (T.phase === 'back') tripEnd(f);   // тачка у склада: снова за работу
  }
  function tripStep(dt) {
    for (const f of trips) {
      const T = f.trip; if (!T) { trips.delete(f); continue; }
      if (T.phase !== 'unload' || f.v.state !== 'do') continue;
      if ((T.t -= dt) > 0) continue;
      T.phase = 'back'; tripWalk(f, RULES.cartRun, T.vw.telega ? '' : 'cart_walk');
      const q = parkOf(T.b), pts = cartRoute(T.b, f.v, T.b.storePos), end = () => life.ecoGo(f.v, q.x, q.z, { r: 0.02, fx: T.b.x, fz: T.b.z });
      if (pts.length) follow(f, pts, end); else end();
    }
  }
  function tripEnd(f) { const T = f.trip; T.vw.tripBy = 0; f.trip = null; trips.delete(f); f.p.cartTrip = false; goal(f); }
  function tripStop(f) {
    const T = f.trip, c = T.vw.cart;
    if (T.vw.tripBy) T.vw.dropAt = { x: c.position.x, z: c.position.z, ry: c.rotation.y };
    T.vw.tripBy = 0; f.trip = null; trips.delete(f); f.p.cartTrip = false;
  }
  // сноп для тачки жнеца: связка стеблей, колосья с одного конца, перевясло посередине
  function sheaf() {
    const parts = [paint(xf(cyl(0.03, 0.026, 0.15, 7), { r: [0, 0, Math.PI / 2] }), 0xc9a24e), paint(xf(sph(0.042, 7, 5), { p: [0.09, 0, 0], s: [1.25, 0.95, 0.95] }), 0xe2bf62), paint(xf(cyl(0.033, 0.033, 0.016, 7), { p: [-0.005, 0, 0], r: [0, 0, Math.PI / 2] }), 0x7a5a32)];
    return new THREE.Mesh(merge(parts), matVC);
  }

  // ---------------------------------------------------------------- тест руками 3, пункт 13: ноша охотника
  // Зайцы - в руке (сколько в сумке, до 2), подвешены за задние лапы; не над головой. Туша оленя (если охота на оленей
  // включена флагом П) - на тачке, которую охотник катит к костру, а не на голове
  const hands = new Map(), _hw = new THREE.Vector3(), HANDS_WALK_ONLY = true;
  function handStep() {
    for (const f of folk.values()) {
      // тест руками 4, п.5: заяц в руке - только пока охотник несёт добычу днём (идёт с полной или неполной сумкой: к следующему
      // зайцу, к воротам, к костру). Стоит у ворот и ждёт духа (Д23: сумка у правил остаётся - дух заберёт), ночью на посту,
      // с луком и в бою, внутри дома - рука пустая. HANDS_WALK_ONLY = false - как было (видно всё время, пока сумка не пуста)
      // 28.11 охота-истукан (HUNT_TOTEM): в руках - дичь за выход (p.game), а не очки сумки: дух забрал очки лично - зайцы
      // остаются в руках до истукана; видно и на обходе, и по дороге к истукану (дело 'idol')
      const game = E.HUNT_TOTEM && S.spirit, p = f.p, v = f.v, tt = p.task ? p.task.type : '';
      const carryNow = !HANDS_WALK_ONLY || (S.phase === 'day' && v.state === 'walk' && !!p.task && (tt === 'hunt' || tt === 'watch' || tt === 'deposit' || tt === 'loot' || (game && (tt === 'idol' || tt === 'patrol'))) && !v.brave);
      const n = carryNow && p.kind === 'peasant' && p.role === 'guard' && v.alive && v.root.visible ? Math.min(2, (game ? p.game : p.bag) || 0) : 0;
      let h = hands.get(p.id); if (!n && !h) continue;
      if (!h) { h = [0, 1].map(() => { const m = new THREE.Mesh(hareGeo, matVC); m.castShadow = false; m.visible = false; m.scale.setScalar(0.5); world.add(m); return m; }); hands.set(p.id, h); }   // житель ростом около 0.5 - заяц в руке вдвое меньше зайца на лугу
      if (n) { const bone = v.rig && v.rig.bones && v.rig.bones.RightHand; if (bone) { bone.updateWorldMatrix(true, false); _hw.setFromMatrixPosition(bone.matrixWorld); } else _hw.set(v.x, v.root.position.y + 0.3, v.z); }
      h.forEach((m, i) => { m.visible = i < n; if (!m.visible) return; const s = i ? 0.022 : -0.022; m.position.set(_hw.x + Math.cos(v.ry) * s, _hw.y - 0.065, _hw.z - Math.sin(v.ry) * s); m.rotation.set(Math.PI / 2, v.ry + i * 0.5, 0, 'YXZ'); });
    }
    for (const [id, h] of hands) if (!folk.has(id)) { h.forEach((m) => world.remove(m)); hands.delete(id); }
  }
  // 28.11 охота-истукан: сданная дичь лежит у подножия истукана (до 4 зайцев, каждый - OFFER_S секунд, потом тает) - видно, что
  // охотник принёс добычу. Очки - отдельно, стопкой над истуканом (spirit.js)
  const offers = [], OFFER_MAX = 4, OFFER_S = 40;
  function offerGame(ev) {
    const s = life.praySpot; if (!s) return;
    for (let i = 0; i < Math.min(2, ev.n || 1); i++) {
      if (offers.length >= OFFER_MAX) { const o = offers.shift(); world.remove(o.m); }
      const k = (S.ids + i * 7 + offers.length * 3) % 12, a = Math.atan2(-s.z, -s.x) + (k / 12 - 0.5) * 1.6, r = 0.42 + (k % 3) * 0.06;   // к костру, веером
      const m = new THREE.Mesh(hareGeo, matVC); m.scale.setScalar(0.62); const x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r;
      m.position.set(x, height(x, z) + 0.01, z); m.rotation.set(0, a + 1.2 * (i ? 1 : -1), Math.PI / 2 - 0.2); world.add(m); offers.push({ m, t: 0 });
    }
    audio.at('plop', s.x, s.z, 0.7);
  }
  function offerStep(dt) {
    for (let i = offers.length - 1; i >= 0; i--) { const o = offers[i]; o.t += dt; if (o.t > OFFER_S) { const k = Math.max(0, 1 - (o.t - OFFER_S) / 2); o.m.scale.setScalar(0.62 * k + 0.001); if (k <= 0) { world.remove(o.m); offers.splice(i, 1); } } }
  }
  function haulStart(f, loot) {
    const c = noShadow(wheelbarrow({ seed: f.p.id })), m = cargo(loot.cargo); m.position.set(0, c.userData.cargoAt.y + 0.02, c.userData.cargoAt.z); m.scale.setScalar(0.7); c.add(m); world.add(c);
    f.haul = { c, k: 0 };
  }
  function haulStep() {
    for (const f of folk.values()) {
      const h = f.haul; if (!h) continue;
      if (!f.p.carry || !f.v.alive) { world.remove(h.c); f.haul = null; continue; }   // у костра сдал или бросил по колоколу
      const v = f.v, k = 0.36; h.c.position.set(v.x + Math.sin(v.ry) * k, height(v.x + Math.sin(v.ry) * k, v.z + Math.cos(v.ry) * k), v.z + Math.cos(v.ry) * k); h.c.rotation.set(0, v.ry, 0);
      h.k += 1 / 60 * (v.state === 'walk' ? 1 : 0); h.c.userData.update(h.k, true, 0.4);
    }
  }


  // Пролом (правило 37): жители у костра бегут на другой край деревни, прочь от чудиков; чудики ушли - назад к костру
  let fleeT = 0;
  function fleeStep(dt) {
    fleeT -= dt; if (fleeT > 0) return; fleeT = 0.4;
    const sg = ctx.siegeState; if (!sg || S.phase === 'day') return;
    const inside = sg.walkers.filter((w) => w.passed && ['in', 'grab', 'hit', 'out', 'cheer', 'scratch'].includes(w.state));
    for (const p of S.people) {
      if (p.kind !== 'peasant' || Math.hypot(p.x, p.z) > 4.6) continue;
      const t = p.task ? p.task.type : '';
      let near = null, nd = 1e9; for (const w of inside) { const d = Math.hypot(w.x - p.x, w.z - p.z); if (d < nd) { nd = d; near = w; } }
      if (near && nd < 3.0 && (t === 'shelter' || t === 'fire' || t === 'gate' || t === 'watch' || (t === 'flee' && p.arrived && nd < 2))) {
        // прочь от всех чудиков рядом сразу (ближние толкают сильнее), не дальше края деревни (4.2 от костра)
        let fx0 = 0, fz0 = 0; for (const w of inside) { const dx = p.x - w.x, dz = p.z - w.z, d2 = Math.max(0.25, dx * dx + dz * dz); if (d2 < 25) { fx0 += dx / d2; fz0 += dz / d2; } }
        const l = Math.hypot(fx0, fz0) || 1; let tx = p.x + fx0 / l * 2.6, tz = p.z + fz0 / l * 2.6; const r = Math.hypot(tx, tz);
        if (r > 4.2) { tx *= 4.2 / r; tz *= 4.2 / r; }
        E.flee(S, p.id, { x: tx, z: tz });
      } else if (t === 'flee' && (!near || nd > 4.5)) E.backToShelter(S, p.id);
    }
  }

  // ---------------------------------------------------------------- ручки для проверок (window.__dbg.econ)
  const dbg = {
    S, RULES, plots,
    state: () => E.summary(S),
    people: () => S.people.map((p) => { const f = folk.get(p.id); return { id: p.id, kind: p.kind, decor: p.decor, role: p.role, task: p.task && p.task.type, x: +(f ? f.v.x : p.x).toFixed(2), z: +(f ? f.v.z : p.z).toFixed(2), look: f && f.v.rig ? f.v.rig.look || f.v.rig.kind : null, clip: f && f.v.rig ? f.v.rig.name : null, state: f && f.v.state }; }),
    order: (plotId, type) => orderPlot(plotId, type),
    open: () => S.plots.filter((p) => E.plotOpen(S, p.id)).map((p) => ({ id: p.id, kind: p.kind, land: p.land, x: p.x, z: p.z })),
    upgrade: () => E.upgradeTent(S),
    fieldUp: (id) => { const b = id ? E.building(S, id) : S.buildings.find((q) => q.type === 'field'); return b ? fieldUpAt(b) : 'none'; },   // Ж10
    hire: (id) => { const p = id ? E.byId(S, id) : S.people.find((q) => q.kind === 'tramp'); return p ? hireTramp(p) : 'none'; },
    // Ж7 (тест руками 6): удар чудика по жителю по шагам Б2, как ночью (для проверки "выбитый бредёт к лагерю")
    knock: (id) => { const r = E.nightHit(S, { p: id }, RULES, { steps: true }); for (const ev of S.events) onEvent(ev); S.events.length = 0; return r; },
    buy: (type) => { const b = S.buildings.find((q) => q.type === type && q.rack); return b ? buyAt(b) : 'none'; },
    // нажатие на стойку конкретного здания (две лесопилки - buy('sawmill') взял бы первую): tools/playthrough.mjs
    buyAt: (id, tool) => { const b = E.building(S, id); return b && b.rack ? buyAt(b, tool) : 'none'; },
    // меню здания профессии и найма как от нажатия (для снимков и проверок)
    rackMenu: (id) => { const b = E.building(S, id); return b && b.rack ? rackMenu(b, innerWidth / 2, innerHeight / 2) : false; },
    hireMenu: (id) => { const p = id ? E.byId(S, id) : S.people.find((q) => q.kind === 'tramp'); return p ? hireMenu(p, innerWidth / 2, innerHeight / 2) : false; },
    seats: () => seats.map((q) => ({ x: q.x, z: q.z, by: q.by })),
    tags: () => tagList.filter((t) => !t.el.hidden).map((t) => t.txt),
    // нажатие по экранной точке мира: открыть меню площадки и т. п. (как палец)
    tapAt: (x, z) => { const cam = ctx.camera, v = new THREE.Vector3(x, height(x, z), z).project(cam); const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(v.x, v.y), cam); return tap(ray.ray, { clientX: (v.x + 1) / 2 * innerWidth, clientY: (1 - v.y) / 2 * innerHeight }); },
    // поставить сразу готовым (для снимков и замеров): вера на постройку добавляется
    build: (plotId, type) => { S.wallet.n += E.costOf(S, type); /* 27.11 ревью 7: order берёт costOf (первый дом 2) - было +4 за дом и -2: даровые 2 веры в прогонах */ const r = E.order(S, plotId, type); if (r !== 'ok') return r; const b = S.buildings.at(-1); E.finishNow(S, b.id); for (const ev of S.events) onEvent(ev); S.events.length = 0; return b.id; },
    menu: () => (menuEl.hidden ? null : [...menuEl.querySelectorAll('button')].map((b) => ({ type: b.dataset.type, ok: !b.disabled, text: b.textContent }))),
    menuPick: (type) => { const b = menuEl.querySelector('button[data-type="' + type + '"]'); if (!b || b.disabled) return false; b.click(); return true; },
    meadows,
    // поправка 3.6: дальние земли - площадки, работы, олени, ягоды, лодка
    far: () => ({ plots: S.plots.filter((p) => p.far).map((p) => ({ id: p.id, kind: p.kind, land: p.land, open: E.plotOpen(S, p.id), cleared: p.cleared, parts: p.parts, building: p.building, job: (E.plotJob(S, p.id) || {}).work })), deer: S.deer.length, berries: S.berry && S.berry.ripe, boat: S.boat }),
    farPlot: (kind) => S.plots.findIndex((p) => p.kind === kind),
    // тест руками 3, п.5: ходки с тачкой в город сейчас (кто, фаза, от какой постройки, где)
    trips: () => [...trips].filter((f) => f.trip).map((f) => ({ id: f.p.id, phase: f.trip.phase, b: f.trip.b.type, n: f.trip.vw.tripN, x: +f.v.x.toFixed(2), z: +f.v.z.toFixed(2) })),
    // тест руками 4, п.2: контуры построек для замера "житель внутри постройки" (tools/obst-check.mjs). Каждая часть группы
    // здания (сруб, поленница, горн, мельница у поля; поле - не постройка, по нему ходят) - прямоугольник в осях здания
    // по вершинам на высоте 0.02-0.6 над землёй (стены, не свесы крыши). inv - обратная матрица группы: мир -> оси здания
    footprints: () => {
      const out = [];
      for (const vw of views.values()) { const b = vw.b; if (!b || b.state !== 'done' || b.type === 'tent') continue; const { e, parts } = partsOf(vw.millG || vw.g, [vw.field, vw.field2].filter(Boolean)); for (const q of parts) out.push({ b: b.id, type: b.type, e, ...q }); }
      return out;
    },
    // заяц в руке (п.5 раунда 4): у кого сейчас виден, с какой сумкой, дело и ходьба
    hands: () => [...hands].filter(([, h]) => h.some((m) => m.visible)).map(([id]) => { const f = folk.get(id); return { id, bag: f && f.p.bag, game: f && f.p.game, task: f && f.p.task && f.p.task.type, state: f && f.v.state }; }), offers: () => offers.length,   /* 28.11 охота-истукан: дичь в руках и у истукана */
    // препятствия-прямоугольники готовых зданий (п.2 раунда 4)
    boxes: () => [...views.values()].flatMap((vw) => (vw.obs || []).filter((o) => o.box).map((o) => ({ b: vw.b && vw.b.type, ...o.box }))),
    // сколько видимых сеток (и сколько из них отбрасывают тень) у вещей экономики: для замера вызовов отрисовки
    meshes: () => { const cnt = (objs) => { let n = 0, sh = 0; for (const o of objs) if (o) o.traverseVisible((m) => { if (m.isMesh) { n++; if (m.castShadow) sh++; } }); return [n, sh]; };
      const V = [...views.values()]; return { buildings: cnt(V.map((v) => v.g)), racks: cnt(V.map((v) => v.rack)), piles: cnt(V.map((v) => v.pile)), carts: cnt(V.map((v) => v.cart)), camps: cnt(camps.map((c) => c.m)), hares: cnt([...hares.values()].map((h) => h.m)),
        folk: cnt([...folk.values()].filter((f) => f.v.alive).map((f) => f.v.root)) }; },
  };
  // ворота частокола (siege.js): работа плотникам в общую очередь стройки
  const work = (key, x, z, need, face, first = false) => E.orderWork(S, { key, x, z, need, face, first });
  const workOf = (key) => E.workOf(S, key);
  // для обороны (siege.js, defense.js): фигурка жителя по номеру правил, меню, всплывающая вера
  const figureOf = (id) => { const f = folk.get(id); return f && f.v.alive ? f.v : null; };
  dbg.fig = figureOf;
  return { update, tap, hover, closeMenu, state: S, dbg, work, workOf, toast, figureOf, openMenu, popup, tag, menuOpen: () => !menuEl.hidden };
}
