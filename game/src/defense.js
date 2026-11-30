// Оборона: картинка. Правила - в defense-rules.js, здесь то, что видно и нажимается:
// - башни лучников (coded.js watchtower): растут, пока их строят плотники; сторож поднимается на площадку по колоколу;
// - места башен - кружки (siege.js plot-rings): нажатие открывает меню "Башня лучника";
// - выстрел: сторож играет клип выстрела (рогатка в руке, villager-rig.js), камешек летит по дуге, попадание - вспышка;
// - поход: нажатие на показавшееся логово днём - меню похода; отряд идёт, стреляет, логово трясётся и пылит;
//   разорённое логово - модель coded-eco.js lair (setCleared); вера из логова всплывает "+6";
// - экран "Остров очищен" (правило 45).
// Создаёт siege.js: ей принадлежат состояние ночи (S), логова на карте и маршруты дорог.
import * as THREE from 'three';
import { height } from './terrain.js';
import { merge, knockHitFx } from './util.js';
import { watchtower } from './coded.js';
import * as SR from './siege-rules.js';
import * as DR from './defense-rules.js';
import * as E from './econ-rules.js';

const KEY = 'island-defense-v1';
import { ICON } from './econ.js';
const LOC_HINTS = false;   // 28.11 Лёша: плашки про части острова и что там можно сделать (олень, логово, подъём земли) убраны
const WHY = { sea: '소굴이 물속에', hidden: '원정 후에 나타납니다', smalls: '먼저 작은 것 다섯', busy: '부대가 이미 원정 중', noguards: '전사가 없어요: 대장간에서 활이나 창을 사세요', nofaith: '믿음이 부족해요', night: '낮에만', no: '불가' };

// lairs - логова на карте из siege.js: [{ l (правила), L (раскладка: x, z, name), o (модель) }]; routeOf(lane, fromLair)
export function createDefenseView(ctx, { S, lairs, routeOf, persist = true }) {
  const { world, life } = ctx, fx = life.fx, audio = life.audio;
  const D = DR.createDefense();
  const ES = () => ctx.econ && ctx.econ.state;
  if (persist) { try { DR.deserialize(D, JSON.parse(localStorage.getItem(KEY) || 'null')); } catch (err) { /* испорченная запись */ } }
  let wiped = false;   // ревью: после clearSave ("Начать заново") до перезагрузки не пишем, как onboard wiped
  const save = () => { if (!persist || wiped) return; try { localStorage.setItem(KEY, JSON.stringify(DR.serialize(D))); } catch (err) { /* нет памяти */ } };
  const clearSave = () => { wiped = true; try { localStorage.removeItem(KEY); } catch (err) { /* нет памяти */ } };
  let time = 0;

  // ---------------------------------------------------------------- башни
  const views = D.towers.map(() => null);
  function towerView(t) {
    const g = watchtower({ seed: 7 + t.id });
    g.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    g.position.set(t.x, height(t.x, t.z) - 0.03, t.z); g.rotation.y = Math.atan2(t.x, t.z);   // площадка к полю, лестница к деревне
    world.add(g); return { g, k: -1 };
  }
  // суша под местом доп. башни: середина и четыре точки вокруг выше воды (у ворот земля всегда есть)
  function towersDry() { for (const t of D.towers) if (t.kind === 'far') { let ok = height(t.x, t.z) > 0.1; for (let k = 0; ok && k < 4; k++) ok = height(t.x + Math.cos(k * 1.57) * 0.35, t.z + Math.sin(k * 1.57) * 0.35) > 0.05; t.dry = ok; } }
  function towersStep(dt) {
    for (const t of D.towers) {
      if (t.state === 'none') continue;
      const v = views[t.id] || (views[t.id] = towerView(t));
      const k = t.state === 'built' ? 1 : t.t / t.need;
      if (Math.abs(k - v.k) > 0.004) { v.k = k; v.g.userData.setStage(k); if (t.state === 'building' && t.t > 0 && Math.random() < dt * 4) fx.smoke(t.x + (Math.random() - 0.5) * 0.8, height(t.x, t.z), t.z + (Math.random() - 0.5) * 0.8, 0.3); }
      if (v.g.userData.update && k > 0.9) v.g.userData.update(time);   // флаг на ветру
    }
  }
  // сторож на башне: стоит на площадке (поднимается за 1 с, когда дошёл до неё; спускается, когда уходит)
  const climb = new Map();
  function guardsStep(dt) {
    const es = ES(); if (!es) return;
    for (const p of es.people) {
      if (p.role !== 'guard' && !climb.has(p.id)) continue;
      const v = ctx.econ.figureOf(p.id); if (!v) continue;
      const q = es.posts[p.id], up = q && (q.kind === 'tower' || q.kind === 'far') && p.task && p.task.type === 'post' && Math.hypot(v.x - q.x, v.z - q.z) < 0.3;
      let k = climb.get(p.id) || 0; k = up ? Math.min(1, k + dt) : Math.max(0, k - dt * 1.5);
      if (k <= 0) { climb.delete(p.id); continue; }
      climb.set(p.id, k);
      const t = q && q.tower !== undefined ? D.towers[q.tower] : null, top = t && views[t.id] ? views[t.id].g.userData.top : 0.8;
      v.root.position.y = height(v.x, v.z) + top * k;
    }
  }

  // ---------------------------------------------------------------- выстрел и камешки
  const shootT = new Map();   // сколько ещё играет клип выстрела
  // стрела (лук вместо рогатки, решение Лёши 21:51): древко с наконечником вдоль +Y, светлая - видно ночью. Копьё не летит
  const pebGeo = merge([new THREE.CylinderGeometry(0.006, 0.006, 0.26, 4), new THREE.ConeGeometry(0.016, 0.05, 4).translate(0, 0.15, 0), new THREE.BoxGeometry(0.03, 0.04, 0.003).translate(0, -0.11, 0)]);
  const pebMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(1.5, 1.35, 1.1) });
  const _up = new THREE.Vector3(0, 1, 0), _dir = new THREE.Vector3(), _p2 = new THREE.Vector3();
  const PEB = 48, pebs = new THREE.InstancedMesh(pebGeo, pebMat, PEB); pebs.count = 0; pebs.frustumCulled = false; pebs.castShadow = false; world.add(pebs);
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3();
  const from = new Map();   // где вылетел камешек (рука сторожа в момент выстрела): x, y, z
  function handY(id) { const v = ctx.econ && ctx.econ.figureOf(id); return v ? v.root.position.y + 0.46 : 0.5; }
  function targetY(tg, x, z) { return Math.max(height(x, z), tg.walker ? -0.05 : 0) + (tg.walker ? 0.36 : 0.25); }
  function pebStep() {
    let n = 0;
    for (const s of D.shots) {
      if (n >= PEB) break;
      let a = from.get(s.id); if (!a) { a = { x: s.from.x, y: handY(s.p), z: s.from.z }; from.set(s.id, a); }
      if (s.melee) continue;
      const ty = targetY(s.target, s.to.x, s.to.z), d = Math.hypot(s.to.x - a.x, s.to.z - a.z), at = (u) => _p.set(a.x + (s.to.x - a.x) * u, a.y + (ty - a.y) * u + 4 * u * (1 - u) * (0.12 + 0.05 * d), a.z + (s.to.z - a.z) * u);
      const u = Math.min(1, s.t / s.T); at(Math.min(1, u + 0.02)); _p2.copy(_p); at(u); _dir.subVectors(_p2, _p).normalize(); if (_dir.lengthSq() > 0.5) _q.setFromUnitVectors(_up, _dir);
      pebs.setMatrixAt(n++, _m.compose(_p, _q, _s));
    }
    pebs.count = n; pebs.instanceMatrix.needsUpdate = true;
  }
  function onAim(ev) {
    const v = ctx.econ && ctx.econ.figureOf(ev.p); if (!v) return;
    const tg = ev.target, w = tg.walker ? S.walkers.find((q) => q.id === tg.walker) : null, tx = w ? w.x : tg.x, tz = w ? w.z : tg.z;
    if (tx !== undefined) v.face = Math.atan2(tx - v.x, tz - v.z);
    // лучник - выстрел из лука (2.3 с игры), копейщик - выпад копьём
    if (ev.weapon === 'spear') { v.ecoClip = 'spear_stab'; shootT.set(ev.p, 1.9); audio.at('spearThrust', v.x, v.z); } else { v.ecoClip = 'bow_shoot'; shootT.set(ev.p, 2.3); audio.at('bowShot', v.x, v.z); }   // звуки (тест 2, п. 21)
  }
  function shootStep(dt) {
    for (const [id, t] of shootT) { const k = t - dt; if (k > 0) { shootT.set(id, k); continue; } shootT.delete(id); const v = ctx.econ && ctx.econ.figureOf(id); if (v && (v.ecoClip === 'sling' || v.ecoClip === 'bow_shoot' || v.ecoClip === 'spear_stab')) v.ecoClip = 'look'; }
  }

  // ---------------------------------------------------------------- логова: поход, осада, разорение
  const lairOf = (key) => lairs.find((q) => q.l.key === key);
  // где устье (откуда выходят чудики и куда стреляет отряд) и откуда к нему подходят: по маршруту дороги логова
  function mouth(q) {
    const rt = routeOf(q.l.roads[0], !q.l.big); if (!rt) return { at: { x: q.L.x, z: q.L.z }, toward: { x: q.L.x * 0.8, z: q.L.z * 0.8 } };
    const a = SR.pointAt(rt, 0), b = SR.pointAt(rt, 2.5), c = SR.pointAt(rt, Math.min(DR.RULES.raid.gatherD, rt.len * 0.5));   // c - точка сбора отряда на дороге (Б1 теста руками 7)
    return { at: { x: a.x, z: a.z }, toward: { x: b.x, z: b.z }, rally: { x: c.x, z: c.z } };
  }
  for (const q of lairs) if (q.l.cleared) { q.o.userData.setCleared(true); if (q.place) q.place(); }   // пункт 32: развалины сбоку от дороги (siege.js placeLair)
  // Пункт 16: показавшееся логово днём подсвечено - кольцо-пульс на земле и метка "Поход - 2 веры"; первый раз - подсказка
  // П10 (тест руками 5, правка исполнителя П): в режиме духа нет постоянного кольца-пульса и метки "Поход - 2 веры" над логовом:
  // место похода проступает, только когда дух подошёл (spirit.js). Подсказка о походе и меню без духа - как были. true - как было
  const LAIR_MARK_SPIRIT = false, LAIR_MARK = () => LAIR_MARK_SPIRIT || !ctx.spirit;
  const hiMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(2.6, 1.5, 0.4), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const hiGeo = new THREE.RingGeometry(1.05, 1.25, 40).rotateX(-Math.PI / 2);
  const raidable = (q) => !q.l.cleared && !S.isNight && (q.l.big ? S.lairs.every((l) => l.big || l.cleared) : q.l.land && q.l.shown);
  for (const q of lairs) {
    q.hi = new THREE.Mesh(hiGeo, hiMat); q.hi.visible = false; q.hi.renderOrder = 6; world.add(q.hi);
    q.mkTag = () => ctx.econ.tag({ at: () => (q.hi.visible ? { x: q.L.x, y: Math.max(height(q.L.x, q.L.z), 0) + 1.2, z: q.L.z } : null), text: () => (raidable(q) && ctx.econ.state.phase === 'day' ? '원정 - ' + DR.RULES.raid.cost + ' 믿음' : '') });
  }
  let tagsMade = false, hintShown = false; try { hintShown = localStorage.getItem('island-hint-raid') === '1'; } catch (err) { /* нет памяти */ }
  let shake = null;
  function lairStep(dt) {
    hiMat.opacity = 0.45 + 0.3 * Math.sin(time * 3);
    if (!tagsMade && ctx.econ && ctx.econ.tag) { tagsMade = true; for (const q of lairs) q.mkTag(); }   // экономика создаётся после обороны
    for (const q of lairs) {
      const on = q.o.visible && raidable(q) && ES() && ES().phase === 'day';
      q.hi.visible = on && LAIR_MARK(); if (q.hi.visible) { q.hi.position.set(q.L.x, Math.max(height(q.L.x, q.L.z), 0) + 0.04, q.L.z); q.hi.scale.setScalar(q.l.big ? 1.3 : 1); }
      if (on && !hintShown && !D.raid) { hintShown = true; try { localStorage.setItem('island-hint-raid', '1'); } catch (err) { /* нет памяти */ } LOC_HINTS && ctx.econ.toast('소굴 "' + q.L.name + '" 원정 가능: ' + (ctx.spirit ? '영혼으로 다가가 스페이스를 누른 채로' : '눌러 보세요') + (DR.RULES.raid.allIn ? ' - 빈 전사들이 부수러 갑니다 (' : ' - 최대 ' + DR.RULES.raid.squad + ' 전사가 부수러 갑니다 (') + DR.RULES.raid.cost + ' 믿음)', 6); }   // 27.11 ревью 7: цена и отряд - из правил (было '2 веры', 'до 4' при raid.cost 5 и allIn)
      if (q.l.cleared && !q.done) { q.done = true; q.o.userData.setCleared(true); if (q.place) q.place(); }
      if (shake && shake.q === q) { shake.t -= dt; const k = Math.max(0, shake.t) * 0.12; q.o.position.x = shake.x + Math.sin(time * 70) * k; q.o.position.z = shake.z + Math.cos(time * 63) * k; if (shake.t <= 0) { q.o.position.x = shake.x; q.o.position.z = shake.z; shake = null; if (q.l.cleared && q.place) q.place(); } }
    }
  }
  function raidMenu(q, sx, sy) {
    const es = ES(); if (!es) return false;
    const why = DR.canRaid(D, S, es, q.l.key), free = es.people.filter((p) => p.role === 'guard' && p.tool && !(p.task && p.task.type === 'raid')).length;
    const n = Math.min(DR.RULES.raid.squad, free), hp = q.l.big ? DR.RULES.raid.hpBig : DR.RULES.raid.hp;
    // пункт 16: "Поход: 2 веры, идут до 4 воинов" - цена и кто пойдёт видны в меню
    const c = DR.RULES.raid.cost, sub = '최대 ' + DR.RULES.raid.squad + ' 전사 (궁수와 창병), 지금 가능: ' + free + '. 소굴이 버티는 횟수 ' + hp + ' 타격; 종이 울리면 부대가 포위를 풉니다. 부수면 +' + DR.RULES.raid.loot + ' 믿음, 하지만 다음 밤에 보복이 옵니다.';
    ctx.econ.openMenu(q.L.name + (q.l.cleared ? ': 파괴됨' : ''), q.l.cleared ? [] : [{ type: 'raid', icon: ICON.raid, label: '원정: 가는 사람 ' + n + ' ' + (n === 1 ? '전사' : n >= 2 && n <= 4 ? '전사' : '전사'), cost: c, ok: why === 'ok', note: why === 'ok' ? c + ' 믿음' : WHY[why] || '', go: () => raid(q.l.key) }], sx, sy, 'lair' + q.l.key, q.l.cleared ? '' : sub);
    return true;
  }
  function raid(key) {
    const es = ES(), q = lairOf(key); if (!es || !q) return 'no';
    const m = mouth(q), res = DR.startRaid(D, S, es, key, m.at, m.toward, DR.RULES, m.rally);
    ctx.econ.toast(res === 'ok' ? '부대가 소굴로 갑니다 "' + q.L.name + '"' : WHY[res] || '불가');
    return res;
  }
  function towerMenu(t, sx, sy) {
    const es = ES(); if (!es) return false;
    const why = DR.canTower(D, S, t.id), ok = why === 'ok' && es.wallet.n >= DR.RULES.tower.cost;
    ctx.econ.openMenu(t.kind === 'gate' ? '문 옆 자리' : '둘째 땅의 자리', [{ type: 'tower', icon: ICON.tower, label: '궁수 탑 (5칸 사격)', cost: DR.RULES.tower.cost, ok, note: ok ? '' : why === 'ok' ? '믿음이 부족해요' : why === 'nogate' ? '먼저 문' : why === 'nogate2' ? '먼저 문 2단계' : why === 'noouter' ? '먼저 모든 집과 성벽 옆 밭' : '자리가 막혔어요', go: () => orderTower(t.id) }], sx, sy, 'tower' + t.id);
    return true;
  }
  function orderTower(i) {
    const es = ES(); if (!es) return 'no';
    const res = DR.orderTower(D, S, es, i);
    if (res === 'ok') { const anyB = es.people.some((p) => p.role === 'carpenter'); ctx.econ.toast('궁수 탑: ' + (anyB ? '목수들이 갑니다' : '공사가 목수를 기다립니다')); audio.at('pop', D.towers[i].x, D.towers[i].z); save(); }
    else ctx.econ.toast(res === 'nofaith' ? '탑 비용 ' + DR.RULES.tower.cost + ' 믿음' /* 27.11 ревью 7: из правил (было '3' при tower.cost 6) */ : res === 'nogate' ? '탑은 문을 지킵니다: 먼저 문' : '여기는 지금 지을 수 없어요');
    return res;
  }

  // ---------------------------------------------------------------- нажатие
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
  function ground(ray) { let y = 0.6; for (let k = 0; k < 3; k++) { plane.constant = -y; if (!ray.intersectPlane(plane, hit)) return null; y = Math.max(0, height(hit.x, hit.z)); } return hit; }
  function what(ray) {
    const h = ground(ray); if (!h) return null;
    for (const t of D.towers) if (t.state === 'none' && DR.canTower(D, S, t.id) === 'ok' && Math.hypot(t.x - h.x, t.z - h.z) < 0.6) return { kind: 'tower', t };
    if (S.isNight) return null;
    for (const q of lairs) { if (!q.o.visible) continue; const m = mouth(q); if (Math.hypot(q.L.x - h.x, q.L.z - h.z) < 1.4 || Math.hypot(m.at.x - h.x, m.at.z - h.z) < 0.9) return { kind: 'lair', q }; }
    return null;
  }
  function tap(ray, sx, sy) { const w = what(ray); if (!w) return false; return w.kind === 'tower' ? towerMenu(w.t, sx, sy) : raidMenu(w.q, sx, sy); }
  const hover = (ray) => !!what(ray);

  // ---------------------------------------------------------------- события правил
  function onEvent(ev) {
    if (ev.type === 'aim') onAim(ev);
    else if (ev.type === 'launch') audio.at('plop', 0, 0, 0.2);
    else if (ev.type === 'land') {
      from.delete(ev.shot);
      const y = Math.max(height(ev.x, ev.z), 0);
      if (ev.lair) { for (let i = 0; i < 5; i++) fx.soft.emit({ x: ev.x, y: y + 0.1, z: ev.z, vx: (Math.random() - 0.5) * 1.1, vy: 0.6 + Math.random(), vz: (Math.random() - 0.5) * 1.1, life: 0.7 + Math.random() * 0.4, s0: 0.08, s1: 0.2, a: 0.55, r: 0.36, g: 0.28, b: 0.18, grav: 3.5, drag: 0.3, fadeIn: 0.05 }); const q = lairOf(ev.lair); if (q && !shake) shake = { q, t: 0.35, x: q.o.position.x, z: q.o.position.z }; audio.at('plop', ev.x, ev.z, 0.6); }
      else if (ev.hit) { for (let i = 0; i < (ev.dead ? 10 : 4); i++) fx.spark(ev.x, y + 0.4, ev.z, 2.6, 2.2, 1.6); }
    } else if (ev.type === 'towerBuilt') { const t = D.towers[ev.tower]; audio.at('build', t.x, t.z); for (let i = 0; i < 8; i++) fx.smoke(t.x + (Math.random() - 0.5) * 0.7, height(t.x, t.z) + 0.2, t.z + (Math.random() - 0.5) * 0.7, 0.35); save(); }
    else if (ev.type === 'toFire') { /* бегут к костру - видно и так */ }
    else if (ev.type === 'raid') audio.at('cheer', 0, 0, 0.5);
    // Б7: защитник замахнулся - рык; удар по копейщику засчитан, копьё ещё в руках (держит 2)
    else if (ev.type === 'defSwing') { const w = S.walkers.find((q) => q.id === ev.walker); if (w) audio.at('chudikGrowl', w.x, w.z); }
    else if (ev.type === 'knockHit') { const v = ctx.econ.figureOf(ev.p); if (v) knockHitFx(fx, audio, v.x, v.root.position.y, v.z); }
    else if (ev.type === 'knock') ctx.econ.toast('소굴 수비수가 떨어뜨렸어요 ' + (ev.tool === 'spear' ? '창' : '활') + ': 전사가 집으로 갑니다', 3);   // рогатку заменили лук и копьё (решение 21:51)
    else if (ev.type === 'raidFail') ctx.econ.toast(ev.why === 'bell' ? '종: 부대가 포위를 풀었고 소굴은 멀쩡합니다' : '부대가 무기를 잃었어요: 원정 실패', 3.5);
    else if (ev.type === 'cleared') {
      const q = lairOf(ev.lair); if (q) { q.done = true; q.o.userData.setCleared(true); const y = Math.max(height(q.L.x, q.L.z), 0); for (let i = 0; i < 14; i++) fx.smoke(q.L.x + (Math.random() - 0.5) * 1.4, y + 0.2, q.L.z + (Math.random() - 0.5) * 1.4, 0.6); }
      if (ctx.econ.popup) ctx.econ.popup(ev.loot, ev.x, ev.z);
      if (!S.lairs.every((l) => l.cleared)) ctx.econ.toast('소굴 "' + (q ? q.L.name : ev.lair) + '" 파괴됨! 다음 밤에 보복: 모두 옵니다', 4.5);
      ctx.saveSiege && ctx.saveSiege();
    } else if (ev.type === 'won') showWin(ev);
  }

  // ---------------------------------------------------------------- экран победы (правило 45)
  const win = document.createElement('div'); win.className = 'hud siege-win'; win.hidden = true; win.setAttribute('role', 'alertdialog');
  win.style.cssText = 'position:fixed;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;background:rgba(20,16,8,.35);backdrop-filter:blur(2px)';
  win.innerHTML = '<div style="background:var(--panel,rgba(28,20,14,.9));border:1px solid var(--line,rgba(243,234,217,.2));border-radius:16px;padding:22px 26px;max-width:340px;text-align:center;color:var(--ink,#f3ead9)"><h2 style="margin:0 0 8px;font-size:22px">섬을 정화했습니다</h2><p style="margin:0 0 6px;font-size:14px;opacity:.9"></p><p style="margin:0 0 16px;font-size:13px;opacity:.75"></p><button type="button" style="font:inherit;font-size:15px;padding:10px 18px;border-radius:10px;border:1px solid rgba(243,234,217,.25);background:rgba(255,190,110,.18);color:inherit;cursor:pointer;min-height:44px">다시 시작</button></div>';
  document.body.appendChild(win);
  win.querySelector('button').addEventListener('click', () => { clearSave(); if (ctx.restartGame) ctx.restartGame(); else location.reload(); });
  function showWin(ev) {
    const day = ev.day || (ES() ? ES().day : S.night + 1), n = S.lairs.filter((l) => l.cleared).length;
    const [p1, p2] = win.querySelectorAll('p');
    p1.textContent = '소굴 모두 파괴: ' + n + '곳 / ' + day + ' ' + (day % 10 === 1 && day % 100 !== 11 ? '일' : '일') + '.';
    p2.textContent = '버틴 밤: ' + ev.nights + '. 이제 밤에 아무도 오지 않습니다.';
    win.hidden = false; audio.at('cheer', 0, 0); audio.at('faith', 0, 0);
    for (let i = 0; i < 30; i++) fx.spark((Math.random() - 0.5) * 2, height(0, 0) + 0.6, (Math.random() - 0.5) * 2, 3.4, 2.6, 0.9);
  }

  // ---------------------------------------------------------------- кадр
  let dryT = 0;
  // шаг правил: звать до шага ночи (siege-rules.js step)
  // Б3: все ли площадки у стен снаружи застроены (дом или поле стоит готовым) - от этого открываются места дальних башен
  function outerDone(es) { const vp = ctx.econ.dbg && ctx.econ.dbg.plots, o = vp ? es.plots.filter((p) => vp[p.id] && vp[p.id].outer) : []; return o.length > 0 && o.every((p) => { const b = p.building !== null && p.building !== undefined ? E.building(es, p.building) : null; return !!b && b.state === 'done'; }); }
  function stepRules(dt) { const es = ES(); if (es) { D.outerDone = outerDone(es); DR.step(D, S, es, dt, { routes: routeOf }); } }
  function update(dt) {
    time += dt;
    dryT -= dt; if (dryT <= 0) { dryT = 0.5; towersDry(); }
    for (const ev of D.events) onEvent(ev);
    D.events.length = 0;
    towersStep(dt); guardsStep(dt); shootStep(dt); pebStep(); lairStep(dt);
  }
  function hudText() {
    const r = D.raid; if (!r) return '';
    const q = lairOf(r.key); return '원정: ' + (q ? q.L.name : r.key) + (r.state === 'go' ? ' - 부대 이동 중' : ' - 타격 ' + r.hits + ' / ' + r.need) + ', 경비 ' + r.squad.length;
  }
  // кружок места башни виден, когда башню можно заказать
  const towerWanted = (id) => DR.canTower(D, S, id) === 'ok';
  const dbg = {
    D, RULES: DR.RULES, state: () => DR.summary(D, ES()),   // RULES - для прогона баланса (tools/playthrough.mjs PT_CFG rules.defense)
    tower: (i, finish = false) => { const es = ES(); if (!es) return 'no'; es.wallet.n += DR.RULES.tower.cost; const r = DR.orderTower(D, S, es, i); if (r === 'ok' && finish) { E.cancelWork(es, 'tower' + i); D.towers[i].state = 'built'; D.towers[i].t = D.towers[i].need; save(); } return r; },
    orderTower: (i) => orderTower(i),   // направление "Дух" (spirit.js): заказ башни после оплаты слотами
    raid: (key) => raid(key), mouth: (key) => mouth(lairOf(key)), tapTower: (i) => towerMenu(D.towers[i], innerWidth / 2, innerHeight / 2), tapLair: (key) => raidMenu(lairOf(key), innerWidth / 2, innerHeight / 2),
    win: () => showWin({ day: ES() ? ES().day : 1, nights: S.night }),
  };
  return { D, update, stepRules, tap, hover, hudText, towerWanted, dbg, clearSave, save };
}
