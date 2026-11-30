// Сквозной прогон всей игры в браузере без экрана: бот "средний игрок" (стратегия Middle из прогона ботов
// sim/2026-11-25_sim-v34b.py, раздел "Критерии и итог прогона" спецификации) играет настоящую игру от палатки до
// "Остров очищен" или потушенного костра. Ходит только через то, что делает игрок: подъём земли (как нажатие на бурлящую
// воду), меню площадок, стойки, найм бродяг, ворота, места башен, логова, шары у тотема. Состояние руками не трогает.
// Время идёт настоящими шагами игры (__dbg.advance, шаг 1/30 с), просто без отрисовки - игра считается честно.
// Направление "Дух" (spirit.js, флаг SPIRIT_ON): бот ходит духом - те же желания, но каждое действие - дойти до знака места
// и держать пробел; между делами собирает дань с самой "жирной" постройки, ночью стоит у костра и убегает от чудиков.
// SPIRIT=0 - старая игра и старый бот (адрес с ?spirit=0).
// Запуск из папки island-check после сборки (cd game && node build.mjs):
//   node tools/playthrough.mjs [забегов=3] [первое зерно=1] [shots]   - shots: снимки ключевых моментов первого забега
//                                                                     (shots/pt-*.png)
// Прогон баланса 26.11: PT_CFG='{"strat":"mid|careful|greedy","rules":{"spirit":{...},"siege":{...},"econ":{...}}}' - стратегия бота
// и числа правил поверх сборки (без пересборки); PT_ROOT - папка с другой сборкой index.html. Обвязка и сводка: sim/sb-run.sh, sim/sb-sum.py.
// Зерно задаёт Math.random страницы: жребий логов, раскладку чудиков, разброс жителей. Порт 8206 (PORT=... - другой).
// В консоль: по суткам - вера, жители по ролям, постройки, ворота, ночь (пришло, убито, унесли, сломано), походы; в конце -
// таблица забегов и всё, что ломает прохождение (застрявшие жители, тачки, сторожа не на посту, походы без возврата,
// ошибки страницы, рост числа объектов от ночи к ночи).
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = process.env.PT_ROOT || join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8206);
const RUNS = +(process.argv[2] || 3), SEED0 = +(process.argv[3] || 1), SHOTS = process.argv.includes('shots'), MAX_DAYS = +(process.env.MAX_DAYS || 14);
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end('no'); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

// ---------------------------------------------------------------- бот (живёт в странице)
// Стратегия "средний" (Middle в sim-v34b.py), по приоритету, раз в 2 с дня, до 4 действий за раз:
//   начало как в Kingdom: долина, плотницкая, кузня, молот, рогатка;
//   поход: показавшееся логово (большое - когда разорены все малые), если хватает свободных сторожей и времени до колокола;
//   restock: молот, если плотника нет; инструмент на постройку без работника; найм под висящий инструмент и до 3 безработных
//            у костра (нет места - дом на свободной площадке или улучшить палатку);
//   со 2-го дня после полудня - ворота на сторонах со знаками (и починка), с 3-го - башни там же;
//   ворота ур. 1 на сторонах проснувшихся логов и большого, и там, где прошли прошлой ночью;
//   новая земля - не чаще одной в день, когда постройка на прежней стоит и проснувшиеся стороны закрыты;
//   сторожа: со 2-го дня один на две дороги проснувшихся логов; с 3-го - через раз до 4, башня, по сторожу на дорогу;
//   экономика по списку прогона: лес, лесопилка, пила, берег, рыбаки, сеть, ... мыс, поле, коса, Водопой;
//   поправка 3.6: в Восточном лесу лесопилки нет (там Глухой лагерь - найм); после ближних земель - дальние (подъём 4 веры):
//   Ржаной дол (расчистка, мельница, коса), Старая роща (дубовая лесопилка, пила), Олений луг (засидка), Отмель (корабль);
//   остаток - ворота на остальных сторонах, доп. башни на второй земле, сторожа до 8. После 100-й секунды держит 2 веры на ночь.
function botInit(cfg) {
  const D = window.__dbg, EC = D.econ, ES = EC.S, SG = D.siege, S = SG.S, DF = SG.defense, DD = DF.D, LIFE = D.life, REG = D.regions;
  const uniq = (a) => [...new Set(a)];
  // варианты чисел без пересборки (прогон баланса 26.11): PT_CFG='{"rules":{"spirit":{...},"siege":{...},"econ":{...}}}' -
  // значения вливаются в таблицы правил страницы до первого шага. В исходники не пишет
  { const merge = (dst, src) => { for (const k in src) { if (src[k] && typeof src[k] === 'object' && !Array.isArray(src[k]) && dst[k] && typeof dst[k] === 'object') merge(dst[k], src[k]); else dst[k] = src[k]; } };
    const r = cfg.rules || {}; if (r.spirit && D.spirit) { merge(D.spirit.SPIRIT, r.spirit); D.spirit.sp.max = D.spirit.SPIRIT.wallet; } if (r.siege) merge(SG.RULES, r.siege); if (r.econ) merge(EC.RULES, r.econ); if (r.defense && DF.RULES) merge(DF.RULES, r.defense); }
  const STRAT = cfg.strat || 'mid';   // стратегия бота: mid - средний, careful - осторожный, greedy - жадный
  const F = () => ES.wallet;
  const L = { actions: [], days: [], issues: [], raids: [], shots: [], marks: {}, leaks: [], t0: performance.now() };
  const issue = (kind, info) => { const k = kind + ':' + (info.key || ''); if (L.marks[k]) return; L.marks[k] = 1; L.issues.push({ kind, day: ES.day, t: Math.round(D.dayT), ph: D.ui.phase, ...info }); };
  const act = (what, r) => { L.actions.push([ES.day, Math.round(D.dayT), what, r]); return r; };
  const CHEAP = { land: 1, hire: 1, tool: 2, gate: 1, repair: 1, raid: 2, tower: 3, house: 2, upgrade: 2, carpentry: 1, smithy: 2, sawmill: 3, fishery: 4, field: 6, mill: 8, oakmill: 4, stand: 2, clear: 2, wreck: 0 };
  const FARL = ['stones', 'tree', 'spring', 'shoal'], landCost = (k) => (FARL.includes(k) ? 4 : 1);   // поправка 3.6 (locs-rules.js)
  // ворот двое (перенос Kingdom): логову нужна и своя сторона (стена с калиткой), и ворота, к которым его чудики идут в обход
  const sidesOf = (l) => uniq(l.roads.flatMap((r) => { const s = S.sideOf[r], a = S.around ? S.around[s] : -1; return a >= 0 ? [a, s] : [s]; }));
  const hotLairs = () => S.lairs.filter((l) => !l.cleared && (l.big || l.land));
  const hotSides = () => uniq(hotLairs().flatMap(sidesOf));
  const hotRoads = () => hotLairs().reduce((n, l) => n + l.roads.length, 0);
  const activeSides = () => uniq(S.lairs.filter((l) => !l.cleared).flatMap(sidesOf));
  const signSides = () => (S.drawn === S.night + 1 ? uniq(S.lairs.filter((l) => l.sign && !l.cleared).flatMap(sidesOf)) : []);
  const leaked = () => (S.last ? S.last.breach : []);
  const peasants = () => ES.people.filter((p) => p.kind === 'peasant');
  const guards = () => peasants().filter((p) => p.role === 'guard' && p.tool);
  const freeP = () => peasants().filter((p) => !p.role && !(p.task && p.task.type === 'fetch'));
  const bOf = (type) => ES.buildings.filter((b) => b.type === type);
  const done = (type) => bOf(type).some((b) => b.state === 'done');
  const has = (type) => bOf(type).length > 0;
  const tramps = () => ES.people.filter((p) => p.kind === 'tramp' && p.task && p.task.type === 'camp');
  const beds = () => ES.buildings.reduce((s, b) => s + (b.state !== 'done' ? 0 : b.type === 'tent' ? 2 : b.type === 'house' ? 4 : 0), 0);
  const gate = (i) => S.plots[i];
  const towerAt = (i) => DD.towers[i];
  const st = { land_day: 0, ei: 0, flip: false, wait: false, raidN: 0, smithN: 0 };
  // приход и расход веры по суткам: следим за кошельком (тот же объект ctx.faith), ничего в нём не меняя
  const flow = {}; const fl = () => (flow[ES.day] = flow[ES.day] || { inDay: 0, outDay: 0, inNight: 0, outNight: 0, spend: {} });
  const inc = (k, n) => { const f = fl(); f.src = f.src || {}; f.src[k] = (f.src[k] || 0) + n; };
  { const q = ES.events; q.push = function (...a) { for (const e of a) if (e.type === 'faith') inc(e.from || '?', e.n); return Array.prototype.push.apply(this, a); }; }
  { const q = DD.events; q.push = function (...a) { for (const e of a) { if (e.type === 'cleared') inc('raid', e.loot); if (e.type === 'raidFail' && lastRaid) lastRaid.why = e.why; if (e.type === 'knock' && lastRaid) lastRaid.knocks = (lastRaid.knocks || 0) + 1; } return Array.prototype.push.apply(this, a); }; }
  { const W = ES.wallet; let n = W.n; Object.defineProperty(W, 'n', { get: () => n, set: (v) => { const d = v - n, f = fl(), night = D.ui.phase !== 'day'; if (d > 0) f[night ? 'inNight' : 'inDay'] += d; else f[night ? 'outNight' : 'outDay'] -= d; n = v; }, configurable: true }); }
  // экономика по списку прогона (ECON в sim-v34b.py): площадки построек из раскладки (econ.plots)
  const plotOf = (kind, land) => EC.plots.findIndex((p) => p.kind === kind && p.land === land);
  // поправка 3.6: лесопилки в Восточном лесу нет (место выключено) - лес поднимают ради Глухого лагеря
  const BLD = { sawW: { type: 'sawmill', plot: plotOf('sawmill', 'forestW'), land: 'forestW' },
    fish: { type: 'fishery', plot: plotOf('fishery', 'beach'), land: 'beach' }, field: { type: 'field', plot: EC.plots.findIndex((p, i) => p.kind === 'field' && p.x > 0), land: 'village' },
    rye: { type: 'mill', plot: plotOf('rye', 'stones'), land: 'stones' }, oak: { type: 'oakmill', plot: plotOf('oakmill', 'tree'), land: 'tree' }, stand: { type: 'stand', plot: plotOf('stand', 'spring'), land: 'spring' },
    wreck: { type: 'wreck', plot: plotOf('wreck', 'shoal'), land: 'shoal' } };
  const ECON = [['land', 'forestE'], ['land', 'beach'], ['build', 'fish'], ['tool', 'fish'], ['hire'],
    ['land', 'forestW'], ['build', 'sawW'], ['tool', 'sawW'], ['hire'], ['tool', 'hammer'], ['land', 'east'], ['build', 'field'], ['tool', 'field'],
    ['land', 'pond'], ['hire'], ['hire'], ['hire'],
    // дальние земли (поправка 3.6): по одной, когда стоит всё ближнее
    ['land', 'stones'], ['clear', 'rye'], ['build', 'rye'], ['tool', 'rye'], ['land', 'tree'], ['build', 'oak'], ['tool', 'oak'],
    ['land', 'spring'], ['build', 'stand'], ['land', 'shoal'], ['wreck', 'wreck']];
  const landUp = (k) => REG.byKey[k].state >= 3, landGoing = (k) => REG.byKey[k].state >= 1;
  const bldOf = (k) => { const q = BLD[k]; const id = ES.plots[q.plot] && ES.plots[q.plot].building; return id ? ES.buildings.find((b) => b.id === id) : null; };
  const pendingTool = (b) => (b && b.rack ? b.rack.n : 0);
  // ---- действия игрока (те же функции, что зовут нажатия) ----
  const DO = {
    land: (k) => { const r = REG.byKey[k]; if (!REG.available(r) || F().n < landCost(k)) return 'no'; if (!LIFE.spend(r)) return 'nofaith'; REG.raise(r.i); st.land_day = ES.day; return 'ok'; },
    build: (plot, type) => EC.order(plot, type),
    // кузня (решение Лёши 21:51): каждый третий воин - копейщик (копьё 3 веры), остальные - лучники; веры на копьё нет - лук
    // тест руками 3, п.2: копья на кузне может не быть (рыбак-копейщик у навеса) - тогда только лук
    tool: (b) => { if (b.type !== 'smithy') return EC.buyAt(b.id); const sp = st.smithN % 3 === 2 && F().n >= 3 && (b.rack.tools || [b.rack.tool]).includes('spear'); const r = EC.buyAt(b.id, sp ? 'spear' : 'bow'); if (r === 'ok') st.smithN++; st.lastTool = sp ? 'spear' : 'bow'; return r; },
    hire: () => { const T = tramps(); if (!T.length) return 'notramp'; let best = T[0]; for (const p of T) if (Math.hypot(p.x, p.z) < Math.hypot(best.x, best.z)) best = p; return EC.hire(best.id); },
    gate: (i) => SG.tap(i),
    tower: (i) => { DF.tapTower(i); const ok = EC.menuPick('tower'); if (!ok) document.querySelector('.eco-menu').hidden = true; return ok ? 'ok' : 'no'; },
    raid: (k) => { DF.tapLair(k); const ok = EC.menuPick('raid'); if (!ok) document.querySelector('.eco-menu').hidden = true; return ok ? 'ok' : 'no'; },
    upgrade: () => EC.upgrade(),
  };
  const cost = (a) => (a[0] === 'gate' && S.plots[a[1]] && S.plots[a[1]].state === 'built' ? SG.RULES['cost' + (S.plots[a[1]].level + 1)] || 9 : a[0] === 'build' ? CHEAP[BLD[a[1]] ? BLD[a[1]].type : a[1]] : a[0] === 'shop' ? CHEAP[a[1]] : a[0] === 'land' ? landCost(a[1]) : CHEAP[a[0]] || 0);
  function run(a) {
    if (SPB) return spiritRun(a);   // дух: действие - это поход к месту и пробел (ниже)
    let r;
    if (a[0] === 'land') r = DO.land(a[1]);
    else if (a[0] === 'shop') { const p = EC.open().find((q) => q.kind === 'core'); r = p ? DO.build(p.id, a[1]) : 'noplot'; }
    else if (a[0] === 'build') r = DO.build(BLD[a[1]].plot, BLD[a[1]].type);
    else if (a[0] === 'clear' || a[0] === 'wreck') r = DO.build(BLD[a[1]].plot, a[0]);   // работы без здания (поправка 3.6)
    else if (a[0] === 'house') { const o = EC.open(), p = o.find((q) => q.kind === 'core') || o.find((q) => q.kind === 'house'); r = p ? DO.build(p.id, 'house') : 'noplot'; }
    else if (a[0] === 'tool') r = DO.tool(a[1]);
    else if (a[0] === 'hire') r = DO.hire();
    else if (a[0] === 'gate' || a[0] === 'repair') r = DO.gate(a[1]);
    else if (a[0] === 'tower') r = DO.tower(a[1]);
    else if (a[0] === 'raid') r = DO.raid(a[1]);
    else if (a[0] === 'upgrade') r = DO.upgrade();
    act(a.map((x) => (x && x.id ? x.type + '#' + x.id : x)).join(' '), r);
    if (r === 'ok' || r === true) { const k = a[0] === 'tool' ? 'tool:' + (a[1].type === 'smithy' ? st.lastTool : a[1].rack ? a[1].rack.tool : '?') : a[0] === 'build' || a[0] === 'shop' ? 'build' : a[0]; fl().spend[k] = (fl().spend[k] || 0) + cost(a); }
    return r === 'ok' || r === true;
  }
  // ---- желания (как в sim-v34b.py) ----
  const OPEN = [['shop', 'carpentry'], ['shop', 'smithy'], ['tool', 'hammer'], ['tool', 'sling']];
  let oi = 0;
  function opening() {
    while (oi < OPEN.length) {
      const a = OPEN[oi];
      if (a[0] === 'shop' && has(a[1])) { oi++; continue; }
      if (a[1] === 'hammer' && (peasants().some((p) => p.role === 'carpenter') || pendingTool(bOf('carpentry')[0]))) { oi++; continue; }
      if (a[1] === 'sling' && (guards().length || pendingTool(bOf('smithy')[0]))) { oi++; continue; }
      const shop = a[1] === 'hammer' ? 'carpentry' : 'smithy';
      // старт духа (тест руками 2, п.12): жителей нет, только бродяги у палатки - плотницкую строить некому; не ждём (hold),
      // а отдаём ход остальным желаниям: restock нанимает бродяг (тест руками 3: без этого бот стоял с 0 жителей до конца)
      if (a[0] === 'tool' && !done(shop)) { const rest = OPEN.slice(oi + 1).find((b) => b[0] === 'shop' && !has(b[1])); return rest || (peasants().length ? ['hold'] : null); }
      if (a[0] === 'tool') return ['tool', bOf(shop)[0]];
      return a;
    }
    return null;
  }
  function econ() {
    st.wait = false;
    while (st.ei < ECON.length) {
      const a = ECON[st.ei];
      const fp = (a[0] === 'clear' || a[0] === 'wreck') ? ES.plots[BLD[a[1]].plot] : null, job = fp && ES.queue.some((j) => j.plot === fp.id && !j.b);
      const ok = (a[0] === 'land' && landGoing(a[1])) || (a[0] === 'build' && bldOf(a[1])) || (a[0] === 'tool' && a[1] !== 'hammer' && bldOf(a[1]) && (bldOf(a[1]).worker !== null || pendingTool(bldOf(a[1]))))
        || (a[0] === 'clear' && (fp.cleared || job)) || (a[0] === 'wreck' && (fp.parts >= 3 || job));
      if (ok) { st.ei++; continue; }
      if (a[0] === 'build' && a[1] === 'stand' && window.__dbg.spirit && window.__dbg.spirit.deerStand === false) { st.ei++; continue; }   // тест руками 3, п. 13: засидки в игре нет
      if ((a[0] === 'clear' || a[0] === 'wreck') && !landUp(BLD[a[1]].land)) { st.wait = true; return null; }
      if (a[0] === 'build' && a[1] === 'rye' && !ES.plots[BLD.rye.plot].cleared) { st.wait = true; return null; }   // мельница - после расчистки
      if (a[0] === 'tool' && a[1] !== 'hammer') { const b = bldOf(a[1]); if (!b || b.state !== 'done') { st.wait = true; return null; } return ['tool', b]; }
      if (a[0] === 'build' && !landUp(BLD[a[1]].land)) { st.wait = true; return null; }
      if (a[0] === 'tool' && a[1] === 'hammer') { const c = bOf('carpentry')[0]; if (!c || c.state !== 'done' || peasants().filter((p) => p.role === 'carpenter').length + pendingTool(c) >= 2) { st.ei++; continue; } return ['tool', c]; }
      return a;
    }
    return null;
  }
  function nextEcon() {
    let e = econ();
    while (e && e[0] === 'hire') { st.ei++; e = econ(); }   // 3.4: найм - под инструменты (restock), а не по списку
    return e;
  }
  function housing() {
    if (peasants().length >= 24) return null;
    if (ES.buildings.some((b) => b.type === 'house' && b.state !== 'done') || ES.buildings.some((b) => b.upgrading)) return null;
    const o = EC.open(); if (o.some((q) => q.kind === 'core' || q.kind === 'house')) return ['house'];
    const t = ES.buildings.find((b) => b.type === 'tent'); if (t && !t.upgrading) return ['upgrade'];
    return null;
  }
  const room = () => peasants().length < Math.min(24, beds());
  const hire = () => (room() ? ['hire'] : housing());
  function restock() {
    const c = bOf('carpentry')[0];
    if (c && c.state === 'done' && !peasants().some((p) => p.role === 'carpenter') && !pendingTool(c)) return ['tool', c];
    for (const k in BLD) { const b = bldOf(k); if (b && b.rack && b.state === 'done' && b.worker === null && !pendingTool(b)) return ['tool', b]; }   // у засидки стойки нет
    const pend = ES.buildings.some((b) => pendingTool(b) > 0), fp = freeP().length, fetching = peasants().filter((p) => p.task && p.task.type === 'fetch').length;
    if (tramps().length && peasants().length < 24 && ((pend && fp < 1) || fp + fetching < 3)) return hire();
    return null;
  }
  function walls(sides) {
    for (const i of sides) { const g = gate(i); if (!g.land) continue; if (g.state === 'broken') return ['repair', i]; if (g.state === 'none') return ['gate', i]; }
    return null;
  }
  // улучшение ворот (перенос Kingdom, уровни стен): настоящие ворота (не калитка), стоят целые, до уровня lv
  function upg(lv) {
    if (!S.plots.some((p) => p.wicket) || !peasants().some((p) => p.role === 'carpenter')) return null;
    for (const i of hotSides()) { const g = gate(i); if (g.state === 'built' && !g.wicket && !g.up && g.level < Math.min(lv, SG.RULES.gateMax || 1)) return ['gate', i]; }
    return null;
  }
  const UPG = ({ mid: [[3, 2], [5, 3]], careful: [[2, 2], [4, 3]], greedy: [[4, 2], [7, 3]] })[STRAT] || [];   // [с какого дня, до какого уровня]
  const upgWish = () => { let lv = 1; for (const [d0, l] of UPG) if (ES.day >= d0) lv = l; return lv > 1 ? upg(lv) : null; };
  function tower() {
    const built = DD.towers.filter((t) => t.kind === 'gate' && t.state !== 'none').length;
    if (guards().length <= built) return null;
    for (const i of signSides()) if (gate(i).state === 'built' && towerAt(i).state === 'none') return ['tower', i];
    return null;
  }
  function hintDef() {
    if (ES.day < 2 || S.drawn !== S.night + 1) return null;
    for (const i of signSides()) { const g = gate(i); if (!g.land) continue; if (g.state === 'broken') return ['repair', i]; if (g.state === 'none') return ['gate', i]; }
    if (ES.day >= 3) return tower();
    return null;
  }
  function newLand(greedy) {
    if (ES.day < 2 || st.land_day === ES.day) return null;
    for (const k in BLD) { const q = BLD[k]; if (q.land !== 'village' && landUp(q.land) && !bldOf(k)) return null; }
    if (!greedy && hotSides().some((i) => gate(i).land && gate(i).state !== 'built' && gate(i).state !== 'building')) return null;
    for (const k of ['forestE', 'beach', 'forestW', 'east', 'pond']) if (!landGoing(k)) return ['land', k];
    return null;
  }
  function guard(want) {
    const sm = bOf('smithy')[0]; if (!sm || sm.state !== 'done') return null;
    if (guards().length + pendingTool(sm) >= want) return null;
    if (pendingTool(sm) >= 4) return null;
    if (freeP().length < 1) return tramps().length ? hire() : null;
    return ['tool', sm];
  }
  function farTower() {
    const far = DD.towers.filter((t) => t.kind === 'far' && t.state !== 'none').length;
    if (guards().length < 2 + far) return null;
    for (const t of DD.towers) if (t.kind === 'far' && t.state === 'none' && t.dry && gate(t.side).state === 'built' && S.lairs.some((l) => !l.big && l.land && !l.cleared && sidesOf(l).includes(t.side))) return ['tower', t.id];
    return null;
  }
  function raidWish() {
    if (DD.raid) return null;
    const small = S.lairs.filter((l) => !l.big && !l.cleared), l = small.length ? small.find((q) => q.land && q.shown) : S.lairs.find((q) => q.big && !q.cleared);
    if (!l) return null;
    const free = Math.min(4, guards().filter((p) => !(p.task && p.task.type === 'raid')).length), need = l.big ? 4 : 3;
    if (free < need) return null;
    const m = DF.mouth(l.key), dist = Math.hypot(m.at.x, m.at.z) * 1.25 / 0.45, every = l.big ? 10 : Math.max(7, 16 - ES.day), rate = free / 6 - 3 / every;
    if (rate <= 0 || D.dayT + dist + (l.big ? 30 : 16) / rate + 5 > 150) return null;
    return ['raid', l.key];
  }
  const spare = (a) => (a && !(st.wait && F().n - cost(a) < 2) ? a : null);
  function wish() {
    const e = nextEcon(), nr = hotRoads();
    let d = ES.day >= 2 ? guard(Math.ceil(nr / 2)) : null;
    if (!d && ES.day >= 3) { st.flip = !st.flip; d = guard(4) || tower() || guard(nr); if (st.flip && e) d = null; }
    return restock() || hintDef() || walls(hotSides()) || walls(leaked()) || newLand() || d || e || spare(walls(activeSides())) || spare(farTower()) || guard(8);
  }
  // дух: кошелёк - броня ночью (удар по пустому кошельку - гибель), после 90-й секунды держит 6 [взял пока]
  // дух: кошелёк - броня ночью (удар по пустому кошельку - гибель). Запас = сколько ударов готов принять x сила удара
  // в ближайшую ночь: средний - 3 удара с 90-й секунды, осторожный - 6 ударов с 45-й, жадный - ничего не держит
  const reserve = () => (SPB ? (D.dayT >= PRM.resFrom ? Math.min(SPR.wallet - 4, PRM.resK * knockN(S.night + 1)) : PRM.resDay) : D.dayT >= 100 ? 2 : 0);
  // желания духа списком по убыванию важности (стратегии: средний - как wish(); осторожный - сперва ворота на всех живых
  // сторонах и лишний сторож, земля позже; жадный - сперва земля и постройки, оборона после)
  function wishes() {
    const e = nextEcon(), nr = hotRoads();
    let d = ES.day >= 2 ? guard(Math.ceil(nr / 2)) : null;
    if (!d && ES.day >= 3) { st.flip = !st.flip; d = guard(4) || tower() || guard(nr); if (st.flip && e) d = null; }
    if (STRAT === 'careful') { const d2 = guard(Math.max(2, Math.ceil(nr / 2) + 1)) || (ES.day >= 2 ? tower() : null); return [restock(), hintDef(), walls(hotSides()), walls(leaked()), walls(activeSides()), d2, upgWish(), d, guards().length >= 2 ? newLand() : null, e, farTower(), guard(8)]; }
    if (STRAT === 'greedy') return [restock(), newLand(true), e, hintDef(), walls(hotSides()), walls(leaked()), d, spare(upgWish()), spare(walls(activeSides())), guard(8)];
    return [restock(), hintDef(), walls(hotSides()), walls(leaked()), newLand(), d, upgWish(), e, spare(walls(activeSides())), spare(farTower()), guard(8)];
  }
  const blocked = new Map(), aKey = (a) => a[0] + ':' + (a[1] && a[1].id !== undefined ? a[1].id : a[1] === undefined ? '' : a[1]);
  const block = (a, s) => blocked.set(aKey(a), ES.day * 1000 + D.dayT + s), isBlocked = (a) => (blocked.get(aKey(a)) || 0) > ES.day * 1000 + D.dayT;
  function decideSpirit() {
    if (job && (job.kind === 'buy' || job.kind === 'night')) return;
    const o = opening(), list = (o ? [o] : [raidWish(), ...wishes()]).filter(Boolean);
    for (const a of list) {
      if (a[0] === 'hold') return;
      if (isBlocked(a)) continue;
      if (F().n - cost(a) < (o ? 0 : reserve())) return;   // копит на главное
      if (spiritRun(a)) return;
    }
  }
  function decide() {
    if (D.ui.phase !== 'day' || D.dayT >= 150) return;
    if (SPB) return decideSpirit();
    for (let k = 0; k < 4; k++) {
      const o = opening(), a = o || raidWish() || wish();
      if (!a || a[0] === 'hold') return;
      if (F().n - cost(a) < (o ? 0 : reserve())) return;
      if (!run(a)) return;
    }
  }
  // ---- наблюдение: застревания, посты, тачки, походы, ночь ----
  const still = new Map(), lastPos = new Map(), postT = new Map();   // postT: сторож -> { seq отправки на пост, сколько секунд ночи с неё }
  let nightRec = null, dayRec = null, lastRaid = null, raidEnd = null;
  const deadSeen = new Set(), brokeSeen = new Set();
  function roles() { const r = {}; for (const p of peasants()) { const k = p.role || 'free'; r[k] = (r[k] || 0) + 1; } return r; }
  function snapshotDay() {
    return { faith: F().n, ripe: F().ripe, people: peasants().length, beds: beds(), tramps: ES.people.filter((p) => p.kind === 'tramp').length, roles: roles(),
      buildings: ES.buildings.filter((b) => b.state === 'done').map((b) => b.type).sort().join(','), queue: ES.queue.length,
      gates: S.plots.map((p) => (p.state === 'built' ? (p.wicket ? 'k' : String(p.level || 1)) : ({ none: '-', building: 'c', broken: 'X' })[p.state] || '?')).join(''), towers: DD.towers.filter((t) => t.state === 'built').map((t) => t.id).join(','),
      lands: ['forestE', 'beach', 'forestW', 'east', 'pond'].filter(landUp).length, far: FARL.filter(landUp).join(','), cleared: S.lairs.filter((l) => l.cleared).map((l) => l.key),
      // поправка 3.6: как идут дальние земли - поле дола расчищено, части корабля, олени, ягоды, лодка
      farInfo: (() => { const q = (k) => ES.plots[BLD[k].plot]; return `дол ${q('rye').cleared ? 'чисто' : 'валуны'}${bldOf('rye') ? '+мельница' : ''}, корабль ${q('wreck') ? q('wreck').parts : '-'}/3, олени ${ES.deer.length}, ягоды сегодня ${ES.berry ? ES.berry.today : 0}, лодка ${ES.boat ? 'да' : 'нет'}`; })() };
  }
  function countObjects() { let n = 0; D.scene.traverse(() => { n++; }); return n; }
  // кадр с одной и той же камеры (весь остров сверху): сколько вызовов отрисовки и треугольников - от ночи к ночи
  function drawProbe() {
    const c = D.camera, t = D.controls.target, cp = c.position.clone(), tp = t.clone();
    t.set(0, 0.5, 0); c.position.set(-12, 34, 22); c.lookAt(t); c.updateMatrixWorld();
    const R = D.renderer; R.info.autoReset = false; R.info.reset(); R.render(D.scene, c); const out = { calls: R.info.render.calls, tris: Math.round(R.info.render.triangles / 1000) }; R.info.autoReset = true;
    c.position.copy(cp); t.copy(tp); D.controls.update();
    return out;
  }
  function leakProbe() {
    const m = SG.meshes(), dp = drawProbe();
    return { night: S.night, scene: countObjects(), walkers: S.walkers.length, bodies: m.bodies, spare: m.spare, ground: S.ground.length, aims: DD.aims.length, shots: DD.shots.length,
      people: ES.people.length, queue: ES.queue.length, ev: ES.events.length + S.events.length + DD.events.length, posts: Object.keys(ES.posts).length, cd: Object.keys(DD.cd).length,
      calls: dp.calls, ktris: dp.tris, geo: D.renderer.info.memory.geometries, tex: D.renderer.info.memory.textures, heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : 0 };
  }
  let wasPhase = D.ui.phase, nightT0 = 0;
  function observe(dt) {
    const ph = D.ui.phase;
    // фигурки: кто долго стоит с делом "идти"
    const figs = EC.people();
    for (const f of figs) {
      const p = ES.people.find((q) => q.id === f.id); if (!p || !p.task || f.state !== 'walk') { still.delete(f.id); continue; }
      const key = f.id + ':' + p.seq, lp = lastPos.get(f.id);
      lastPos.set(f.id, { x: f.x, z: f.z });
      const moved = lp ? Math.hypot(f.x - lp.x, f.z - lp.z) : 1;
      let s = still.get(f.id); if (!s || s.key !== key) { s = { key, still: 0, age: 0 }; still.set(f.id, s); }
      s.age += dt; s.still = moved < 0.01 ? s.still + dt : 0;
      if (s.still >= 12) issue('stuck', { key, id: f.id, who: p.kind, role: p.role, task: p.task.type, x: f.x, z: f.z, gx: p.goal && +p.goal.x.toFixed(2), gz: p.goal && +p.goal.z.toFixed(2), state: f.state });
      if (s.age >= 120) issue('slow', { key, id: f.id, who: p.kind, role: p.role, task: p.task.type, x: f.x, z: f.z, gx: p.goal && +p.goal.x.toFixed(2), gz: p.goal && +p.goal.z.toFixed(2) });
    }
    // тачки: едут без возчика или слишком долго
    for (const b of ES.buildings) {
      if (!b.cart) continue; const c = b.cart;
      // счёт тачек: выезд с грузом (стояла у склада - поехала гружёной) по видам построек и суткам
      if (c.state === 'moving' && b._cs === 'parked' && c.n > 0) { const k = b.type; L.carts = L.carts || {}; L.carts[k] = L.carts[k] || {}; L.carts[k][ES.day] = (L.carts[k][ES.day] || 0) + 1; }
      b._cs = c.state;
      if (c.state === 'moving') { const p = ES.people.find((q) => q.id === c.by); if (!p || !p.task || !['cartOut', 'cartBack'].includes(p.task.type)) issue('cart-orphan', { key: b.id + ':' + ES.day, b: b.id, type: b.type, by: c.by, task: p && p.task && p.task.type });
        b._mv = (b._mv || 0) + dt; if (b._mv > 150) issue('cart-slow', { key: b.id + ':' + ES.day, b: b.id, type: b.type }); } else b._mv = 0;
      // брошенная по колоколу тачка: работник есть, а к полудню её так и не подобрал - поломка; работника нет, а в тачке груз -
      // груз лежит (правило 4: утром её довозит первый свободный крестьянин - в коде подбирает только работник)
      if (c.state === 'dropped' && ph === 'day' && D.dayT > 75) { const w = ES.people.find((q) => q.id === b.worker); if (w && !(w.task && w.task.type === 'cartPick')) issue('cart-stuck', { key: b.id + ':' + ES.day, b: b.id, type: b.type, n: c.n, worker: b.worker, task: w.task && w.task.type }); else if (!w && c.n > 0) issue('cart-noworker', { key: b.id + ':' + ES.day, b: b.id, type: b.type, n: c.n }); }
    }
    // стройка стоит: в очереди с плотниками, а работа не идёт
    if (ph === 'day') for (const j of ES.queue) { j._w = j._w === undefined ? j.work : j._w; if (j.work > j._w + 1e-6) { j._w = j.work; j._st = 0; } else if (j.builders.length) { j._st = (j._st || 0) + dt; if (j._st > 90) issue('build-stall', { key: (j.key || j.b) + ':' + ES.day, job: j.key || j.b, work: j.work, need: j.need, builders: j.builders.length }); } }
    // ночь: сторожа не на посту через 25 с после того, как их туда послали
    if (ph === 'night') {
      nightT0 += dt;
      // 25 с: кто ещё не на посту; 60 с: кто так и не дошёл (это уже поломка, а не долгий бег).
      // Время - от последней отправки на пост (p.seq), а не от начала ночи: при проломе сторожей тихих ворот посылают к
      // костру посреди ночи (defense-rules.js toFire), и сторож, посланный на 57-й секунде, на 60-й ещё бежит. Так было
      // в прогоне 26.11 (зерно 4, ночь 5): метка "post", а через 3 с оба сторожа стояли у костра.
      // Ворота в метке: B - стоят, X - сломаны, c - строятся, - - нет (раньше первая буква: built и broken - обе "b")
      for (const p of guards()) {
        const q = ES.posts[p.id]; if (!q) { postT.delete(p.id); continue; }
        let r = postT.get(p.id); if (!r || r.seq !== p.seq) { r = { seq: p.seq, t: 0 }; postT.set(p.id, r); }
        const t1 = r.t; r.t += dt; if (p.task && p.task.type === 'post' && p.arrived) continue;
        for (const [t0, kind] of [[25, 'post-late'], [60, 'post']]) if (t1 <= t0 && r.t > t0) { const v = EC.fig(p.id); issue(kind, { key: p.id + ':' + S.night, id: p.id, post: q.kind, side: q.side, task: p.task && p.task.type, x: +p.x.toFixed(2), z: +p.z.toFixed(2), qx: +q.x.toFixed(2), qz: +q.z.toFixed(2), fig: v && v.state, stuckT: v && +v.stuckT.toFixed(1), via: v && v.via && v.via.length, sent: +r.t.toFixed(1), night: +nightT0.toFixed(1), gates: S.plots.map((g) => ({ none: '-', building: 'c', built: 'B', broken: 'X' })[g.state] || '?').join('') }); }
      }
      for (const p of ES.people) if (p.task && p.task.type === 'raid') issue('raid-night', { key: p.id + ':' + S.night, id: p.id });
    } else { nightT0 = 0; postT.clear(); }
    // поход: начался, кончился, кто не вернулся
    if (DD.raid && (!lastRaid || lastRaid.key !== DD.raid.key || lastRaid.done)) { lastRaid = { key: DD.raid.key, day: ES.day, t: Math.round(D.dayT), squad: DD.raid.squad.slice(), cleared0: S.lairs.filter((l) => l.cleared).length }; L.raids.push(lastRaid); }
    if (DD.raid) { lastRaid.hits = DD.raid.hits; lastRaid.need = DD.raid.need; lastRaid.state = DD.raid.state; if (DD.raid.state === 'siege' && !lastRaid.siegeT) lastRaid.siegeT = Math.round(D.dayT); }
    if (!DD.raid && lastRaid && !lastRaid.done) { lastRaid.done = true; lastRaid.end = Math.round(D.dayT); const l = S.lairs.find((q) => q.key === lastRaid.key); lastRaid.ok = !!(l && l.cleared); lastRaid.lostSlings = lastRaid.squad.filter((id) => { const p = ES.people.find((q) => q.id === id); return !p || !p.tool; }).length; raidEnd = { at: performance.now(), squad: lastRaid.squad, t: 0 }; }
    // проверка 26.11: тот же отряд сразу ушёл в новый поход (pond -> beach через 2 с) - это не "не вернулся"
    if (raidEnd) { raidEnd.t += dt; if (raidEnd.t > 4) { for (const id of raidEnd.squad) { const p = ES.people.find((q) => q.id === id); if (p && p.task && p.task.type === 'raid' && !(DD.raid && DD.raid.squad.includes(id))) issue('raid-noreturn', { key: id + ':' + ES.day, id }); } raidEnd = null; } }
    // ночные события: убитые и сломанные ворота
    for (const w of S.walkers) if (w.state === 'dead' && !deadSeen.has(w.id)) { deadSeen.add(w.id); if (nightRec) nightRec.killed++; else if (dayRec) dayRec.killedDay = (dayRec.killedDay || 0) + 1; }
    S.plots.forEach((p, i) => { const k = S.night + ':' + i; if (p.state === 'broken' && !brokeSeen.has(k) && S.isNight) { brokeSeen.add(k); if (nightRec) nightRec.broke.push(i); } });
    // смена суток
    if (ph !== wasPhase) {
      if (wasPhase === 'day') { dayRec = Object.assign(dayRec || {}, { bell: snapshotDay() }); }
      if (ph === 'night') { nightRec = { N: S.night, killed: 0, broke: [], plan: S.queue.length, raid: S.lairs.filter((l) => l.raid).map((l) => l.key), revenge: S.revenge === S.night, gatesAtNight: S.plots.map((p) => ({ none: '-', building: 'c', built: 'B', broken: 'X' })[p.state] || '?').join(''), posts: Object.values(ES.posts).map((q) => q.kind + q.side).join(' ') }; }
      if (ph === 'day' && nightRec) {
        const last = S.last || {};
        nightRec.came = last.came; nightRec.stolen = last.stolen; nightRec.loot = (last.loot || []).map((x) => (x.kind || x)).join(','); nightRec.breach = last.breach;
        L.days.push({ day: ES.day - 1, ...dayRec, night: nightRec, dawn: snapshotDay(), raids: L.raids.filter((r) => r.day === ES.day - 1).map((r) => ({ key: r.key, ok: r.ok, why: r.why, knocks: r.knocks || 0, hits: r.hits, need: r.need, squad: r.squad.length, t: r.t, siegeT: r.siegeT, end: r.end, lostSlings: r.lostSlings })) });
        L.leaks.push(leakProbe());
        nightRec = null; dayRec = {};
      }
      wasPhase = ph;
    }
  }
  // ---- дух: действие = дойти до знака и держать пробел; дань; ночь за стенами, бегство и откуп ----
  const SPB = D.spirit; let job = null; const SPL = { jobs: 0, ok: 0, fail: [], walk: 0, collectS: 0, nightFlee: 0, bribes: 0, walkDay: {}, nights: {}, trace: [] };
  if (SPB) L.spirit = SPL;
  const RING = SG.RULES.ringR, SPR = SPB ? SPB.SPIRIT : null;
  const knockN = (N) => { let k = SPR.knock[0][1]; for (const [n, v] of SPR.knock) if (N >= n) k = v; return k; };
  // средняя скорость духа при честной смене бега и шага (Д9)
  const cruise = () => { const q = SPR.stamina / SPR.regenWalk, f = q / (1 + q); return f * SPR.run + (1 - f) * SPR.walk; };
  // стратегии: resK - сколько ударов держит в запасе к ночи, resFrom - с какой секунды дня, resDay - запас днём,
  // home - к какой секунде суток быть за стенами (ворота закрываются на 170-й), bribe - откупается ли брошенным очком
  const PRM = ({ mid: { resK: 3, resFrom: 90, resDay: 2, home: 164, bribe: true }, careful: { resK: 6, resFrom: 45, resDay: 3, home: 150, bribe: true }, greedy: { resK: 0, resFrom: 999, resDay: 0, home: 168, bribe: false } })[STRAT] || {};
  const plen = (pts, x0 = SPB.sp.x, z0 = SPB.sp.z) => { let l = 0; for (const [a, b] of pts) { l += Math.hypot(a - x0, b - z0); x0 = a; z0 = b; } return l; };
  const actName = (a) => a.map((x) => (x && x.id ? x.type + '#' + x.id : x)).join(' ');
  // где знак места для действия a (те же ключи, что spirit.js places)
  function placeOf(a) {
    const P0 = (id) => ({ key: 'plot' + id, x: ES.plots[id].x, z: ES.plots[id].z });
    if (a[0] === 'land') { const sh = SPB.shore()[a[1]]; return sh ? { key: 'land' + a[1], x: sh.x, z: sh.z } : null; }
    if (a[0] === 'shop') { const id = ES.plots.findIndex((q) => q.kind === 'core' && SPB.plotType(q.id) === a[1] && E_open(q.id)); return id >= 0 ? P0(id) : null; }
    if (a[0] === 'build' || a[0] === 'clear' || a[0] === 'wreck') return P0(BLD[a[1]].plot);
    if (a[0] === 'house') { const q = ES.plots.find((q) => E_open(q.id) && SPB.plotType(q.id) === 'house'); return q ? P0(q.id) : null; }
    if (a[0] === 'upgrade') { const t = ES.buildings.find((b) => b.type === 'tent'); return t ? { key: 'tent', x: t.x, z: t.z } : null; }
    if (a[0] === 'tool') { const b = a[1], tool = b.type === 'smithy' ? (st.smithN % 3 === 2 && F().n >= 3 && (b.rack.tools || [b.rack.tool]).includes('spear') ? 'spear' : 'bow') : b.rack.tool; const tools = b.rack.tools || [b.rack.tool], i = tools.indexOf(tool), o = tools.length > 1 ? (i - 0.5) * 0.9 : 0;
      return { key: 'rack' + b.id + ':' + tool, x: b.rackPos.x + Math.cos(b.rot || 0) * o, z: b.rackPos.z - Math.sin(b.rot || 0) * o, tool }; }
    if (a[0] === 'hire') { const T = tramps(); if (!T.length) return null; let best = T[0]; for (const p of T) if (Math.hypot(p.x - SPB.sp.x, p.z - SPB.sp.z) < Math.hypot(best.x - SPB.sp.x, best.z - SPB.sp.z)) best = p; const v = EC.fig(best.id); return { key: 'hire', x: v ? v.x : best.x, z: v ? v.z : best.z, tramp: best.id }; }
    if (a[0] === 'gate' || a[0] === 'repair') { const p = S.plots[a[1]]; const g = { x: Math.cos(p.angle) * RING, z: Math.sin(p.angle) * RING }; return { key: 'ring' + a[1], x: g.x * 0.86, z: g.z * 0.86 }; }
    if (a[0] === 'tower') { const t = DD.towers[a[1]]; return { key: 'tower' + a[1], x: t.x, z: t.z }; }
    if (a[0] === 'raid') { const l = SG.lairsAt().find((q) => q.key === a[1]); if (!l) return null;
      if (!S.lairs.find((q) => q.key === a[1]).big) return { key: 'lair' + a[1], x: l.x, z: l.z };
      // большое логово: знак на берегу у устья (spirit.js bigLairSign, довод 26.11) - дух платит у знака, как везде.
      // Прежний обход (вызов похода с берега мимо оплаты) убран: знак в море больше не стоит
      const at = SPB.lairSign(a[1]); return at ? { key: 'lair' + a[1], x: at.x, z: at.z } : null; }
    return null;
  }
  const E_open = (id) => EC.open().some((q) => q.id === id);
  // путь: прямо, если по прямой суша и нет стены; иначе через ворота (внутри и снаружи кольца) или через долину
  const segOk = (x0, z0, x1, z1) => { const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.3)); for (let k = 1; k <= n; k++) { const xa = x0 + (x1 - x0) * (k - 1) / n, za = z0 + (z1 - z0) * (k - 1) / n, xb = x0 + (x1 - x0) * k / n, zb = z0 + (z1 - z0) * k / n; if (!SPB.can(xb, zb, xa, za)) return false; } return true; };
  function pathTo(x, z) {
    const s0 = SPB.sp, len = (pts) => { let L = 0, px = s0.x, pz = s0.z; for (const [a, b] of pts) { L += Math.hypot(a - px, b - pz); px = a; pz = b; } return L; };
    const okPath = (pts) => { let px = s0.x, pz = s0.z; for (const [a, b] of pts) { if (!segOk(px, pz, a, b)) return false; px = a; pz = b; } return true; };
    if (segOk(s0.x, s0.z, x, z)) return [[x, z]];
    const cands = [];
    const gate = (p) => { const c = Math.cos(p.angle), sn = Math.sin(p.angle); return [[c * (RING - 0.8), sn * (RING - 0.8)], [c * (RING + 0.8), sn * (RING + 0.8)]]; };
    const inS = Math.hypot(s0.x, s0.z) < RING;
    for (const p of S.plots) { const [gi, go] = gate(p); cands.push(inS ? [gi, go, [x, z]] : [go, gi, [x, z]]); cands.push(inS ? [gi, go, [go[0] * 1.6, go[1] * 1.6], [x, z]] : [[x, z]]); }
    cands.push([[0, 0.5], [x, z]]);
    for (const p of S.plots) { const [gi, go] = gate(p); for (const q of S.plots) { const [hi, ho] = gate(q); cands.push(inS ? [[0, 0.5], hi, ho, [x, z]] : [go, gi, [0, 0.5], hi, ho, [x, z]]); } }
    let best = null; for (const c of cands) if (okPath(c) && (!best || len(c) < len(best))) best = c;
    return best || gridPath(s0.x, s0.z, x, z) || [[0, 0.5], [x, z]];
  }
  // простых путей нет (вода между землями, цель в воде): поиск по сетке 0.45 ед. по суше и через проёмы ворот (A*),
  // потом спрямление. Цель недостижима - путь до ближайшей к ней клетки суши
  function gridPath(x0, z0, x1, z1) {
    const H = 0.45, N = 112, o = -55 * H, ci = (v) => Math.max(0, Math.min(N - 1, Math.round((v - o) / H))), cv = (i) => o + i * H;
    const g = new Float32Array(N * N).fill(1e9), from = new Int32Array(N * N).fill(-1), done = new Uint8Array(N * N), open = [];
    let si = ci(x0), sj = ci(z0);
    if (!SPB.can(cv(si), cv(sj), x0, z0)) { let ok = false; for (let a = -1; a <= 1 && !ok; a++) for (let b = -1; b <= 1 && !ok; b++) if (SPB.can(cv(si + a), cv(sj + b), x0, z0)) { si += a; sj += b; ok = true; } if (!ok) return null; }
    const hh = (i, j) => Math.hypot(cv(i) - x1, cv(j) - z1), s = si * N + sj; g[s] = 0; open.push(s);
    let best = s, bh = hh(si, sj);
    while (open.length) {
      let k = 0, f = 1e9; for (let q = 0; q < open.length; q++) { const c = open[q], v = g[c] + hh((c / N) | 0, c % N); if (v < f) { f = v; k = q; } }
      const c = open[k]; open[k] = open[open.length - 1]; open.pop(); if (done[c]) continue; done[c] = 1;
      const i = (c / N) | 0, j = c % N, h0 = hh(i, j); if (h0 < bh) { bh = h0; best = c; } if (h0 < H * 0.75) break;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { if (!a && !b) continue; const ni = i + a, nj = j + b; if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue; const n = ni * N + nj; if (done[n]) continue;
        const w = g[c] + H * (a && b ? 1.414 : 1); if (w >= g[n]) continue; if (!SPB.can(cv(ni), cv(nj), cv(i), cv(j))) continue; g[n] = w; from[n] = c; open.push(n); }
    }
    const cells = []; for (let c = best; c >= 0 && c !== s; c = from[c]) cells.push([cv((c / N) | 0), cv(c % N)]); cells.reverse();
    if (!cells.length) return null;
    const out = []; let ax = x0, az = z0, k = 0;
    while (k < cells.length) { let m = k; for (let q = Math.min(cells.length - 1, k + 40); q > k; q--) if (segOk(ax, az, cells[q][0], cells[q][1])) { m = q; break; } out.push(cells[m]); ax = cells[m][0]; az = cells[m][1]; k = m + 1; }
    if (segOk(ax, az, x1, z1)) out.push([x1, z1]);
    return out;
  }
  function walk(dt, keep = 0.7) {
    if (!job || !job.pts.length) { SPB.stop(); return true; }
    const [x, z] = job.pts[0], d = Math.hypot(x - SPB.sp.x, z - SPB.sp.z), last = job.pts.length === 1;
    const r = last ? (job.r || 0.3) : 0.3;
    if (d <= r + 0.05) { job.pts.shift(); if (!job.pts.length) { SPB.stop(); return true; } return walk(dt, keep); }
    // бег, пока есть выносливость; до нуля не доводит (выдохся - 3 с ползком)
    const st0 = SPB.state(); SPB.seek(x, z, r, d > 1.2 && st0.stamina > keep && !st0.tired); SPL.walk += dt;
    if (job.kind !== 'night') { const lp = job.lp || (job.lp = { x: st0.x, z: st0.z, t: 0 }); lp.t += dt; if (Math.hypot(st0.x - lp.x, st0.z - lp.z) > 0.25) { lp.x = st0.x; lp.z = st0.z; lp.t = 0; } else if (lp.t >= 3) { lp.t = 0; job.stuck = (job.stuck || 0) + 1; const e = job.pts[job.pts.length - 1]; job.pts = gridPath(st0.x, st0.z, e[0], e[1]) || job.pts; } } if (D.ui.phase === 'day') SPL.walkDay[ES.day] = (SPL.walkDay[ES.day] || 0) + dt;
    return false;
  }
  function spiritRun(a) {
    if (job && job.kind !== 'collect') return false;
    const pl = placeOf(a); if (!pl) { block(a, 20); act(actName(a), 'noplace'); return false; }
    const pts = pathTo(pl.x, pl.z), eta = plen(pts) / cruise();
    if (D.dayT + eta + 4 > 150) { block(a, 12); return false; }   // до колокола не дойти - не идёт
    job = { a, ...pl, pts, t: 0, tmax: eta * 1.7 + 25, r: 0.35, kind: 'buy', n0: SPB.bought.length };
    SPL.jobs++; return true;
  }
  function finish(r) {
    const a = job.a; act(actName(a) + ' (дух)', r);
    if (r === 'ok') { SPL.ok++; const k = a[0] === 'tool' ? 'tool:' + (job.tool || '?') : a[0] === 'build' || a[0] === 'shop' ? 'build' : a[0]; fl().spend[k] = (fl().spend[k] || 0) + cost(a); if (a[0] === 'tool' && job.tool && a[1].type === 'smithy') st.smithN++; if (a[0] === 'land') st.land_day = ES.day; }
    else { SPL.fail.push([ES.day, Math.round(D.dayT), a[0] + ' ' + (a[1] && a[1].type || a[1] || ''), r]); if (r !== 'ok?') block(a, r === 'night' ? 0 : 25); }
    SPB.hold(false); job = null;
  }
  // дань: куда идти собирать - больше очков на секунду дороги; шары у тотема; очки на земле. Не идёт туда, откуда не успеть домой
  function collectTarget(homeBy) {
    const s0 = SPB.sp, room = SPB.sp.max - F().n; if (room <= 0) return null;
    let best = null, bs = 0; const v = cruise();
    const consider = (x, z, n, key) => { if (n <= 0 || (noCollect.get(key) || 0) > ES.day * 1000 + D.dayT) return; const d = Math.hypot(x - s0.x, z - s0.z); if (D.dayT + (d * 1.2 + Math.hypot(x, z) * 1.2) / v > homeBy) return; const sc = Math.min(n, room) / (d / v + 4); if (sc > bs) { bs = sc; best = { x, z, n, key }; } };
    for (const q of SPB.sources()) if (q.n > 0) consider(q.x, q.z, q.n, q.key);
    for (const g of S.ground) if (g.loot && !g.by && (g.loot.kind === 'faith' || g.loot.kind === 'orb' || g.loot.kind === 'cargo')) consider(g.x, g.z, g.loot.kind === 'cargo' ? 3 : 1, 'g' + g.id);
    return best;
  }
  // ночь: где стоять и куда бежать. Чудик видит духа только по свою сторону стены (оба внутри или оба снаружи)
  const noCollect = new Map();
  let nightHits0 = 0, nightLost0 = 0, nightN = -1, bribeT = 0;
  function nightTick() {
    const me = SPB.sp, s0 = SPB.state(), inMe = Math.hypot(me.x, me.z) < RING, W = SG.walkers();
    const thr = []; for (const w of W) { if (!['in', 'hit', 'grab', 'bang'].includes(w.state) || w.loot || !!w.passed !== inMe) continue; const d = Math.hypot(w.x - me.x, w.z - me.z); if (d < 6.5) thr.push({ x: w.x, z: w.z, d, st: w.state }); }
    bribeT -= 0.5;
    if (thr.length && inMe) {
      let near = 9; for (const q of thr) near = Math.min(near, q.d);
      // откуп (Д19, Д32): чудик вплотную, бежать нечем, удар дороже одного очка - бросить очко: схватит его и уйдёт
      if (PRM.bribe && near < 1.15 && (s0.stamina <= 0.7 || s0.tired) && F().n > 0 && knockN(S.night || 1) >= 2 && bribeT <= 0) { SPB.tap(); SPL.bribes++; bribeT = 1.5; }
      // куда: точка внутри кольца, до которой чудикам дальше всего, с поправкой на свою дорогу; не через чудика
      let best = null, bs = -1e9;
      for (let k = 0; k <= 12; k++) { const a = k / 12 * Math.PI * 2, rr = k === 12 ? 0 : RING - 1.1, px = Math.cos(a) * rr, pz = Math.sin(a) * rr, dm = Math.hypot(px - me.x, pz - me.z);
        let md = 9, bad = false; for (const q of thr) { md = Math.min(md, Math.hypot(q.x - px, q.z - pz)); const ux = (px - me.x) / (dm || 1), uz = (pz - me.z) / (dm || 1), tx = q.x - me.x, tz = q.z - me.z, al = tx * ux + tz * uz; if (al > 0 && al < dm && Math.abs(tx * uz - tz * ux) < 1.0 && q.d < 3) bad = true; }
        const sc = md - 0.3 * dm - (bad ? 5 : 0); if (sc > bs) { bs = sc; best = [px, pz]; } }
      job = { kind: 'night', pts: [best], r: 0.3 }; SPL.nightFlee += 0.5;
      walk(0.5, near < 3.6 ? 0.55 : 99); return;
    }
    // чудиков по мою сторону нет: стоять внутри, подальше от сторон, где колотят и где пробито
    if (!job || job.kind !== 'night' || !job.pts.length) {
      let sx = 0, sz = 0; for (const w of W) { if (w.passed || !['in', 'bang', 'emerge'].includes(w.state)) continue; const p = S.plots[S.sideOf[w.lane]]; if (p) { sx += Math.cos(p.angle); sz += Math.sin(p.angle); } }
      const l = Math.hypot(sx, sz), hx = l > 0.3 ? -sx / l * 2.6 : 0.9, hz = l > 0.3 ? -sz / l * 2.6 : 0.9;
      if (Math.hypot(me.x - hx, me.z - hz) > 1.2 || !inMe) job = { kind: 'night', pts: pathTo(hx, hz), r: 0.5 };
    }
    if (job && job.kind === 'night') { if (walk(0.5, inMe ? 99 : 0.55)) job = null; } else SPB.stop();
  }
  function spTick() {
    if (!SPB.born) return;
    if (S.isNight && nightN !== S.night) { nightN = S.night; nightHits0 = SPB.hits; nightLost0 = SPB.lost; }
    if (nightN >= 0) SPL.nights[nightN] = { hits: SPB.hits - nightHits0, lost: SPB.lost - nightLost0 };
    const s0 = SPB.state(); if (!s0.alive) return;
    if (s0.out) { job = null; return; }
    if (cfg.trace && Math.round(D.dayT * 2) % 10 === 0) SPL.trace.push([ES.day, Math.round(D.dayT), s0.x, s0.z, s0.n, s0.stamina, job ? job.kind + ':' + (job.key || '') : '-']);
    const homeEta = Math.max(0, Math.hypot(s0.x, s0.z) - 3) * 1.25 / cruise();
    const night = D.ui.phase === 'night' || D.dayT + homeEta >= PRM.home;
    if (night) {
      if (job && job.kind !== 'night') { if (job.kind === 'buy') finish('night'); job = null; SPB.hold(false); }
      nightTick(); return;
    }
    if (job && job.kind === 'night') job = null;
    if (job && job.kind === 'collect') {
      const q = job.key[0] === 'g' ? S.ground.find((g) => 'g' + g.id === job.key) : SPB.sources().find((z) => z.key === job.key);
      job.t += 0.5; SPL.collectS += 0.5;
      if (!q || (q.n !== undefined && q.n <= 0) || F().n >= SPB.sp.max || job.t > 60) { job = null; return; }
      if (job.key[0] === 'h' && job.t % 3 === 0) job.pts = pathTo(q.x, q.z);   // охотник ходит
      if (job.stuck >= 2) { noCollect.set(job.key, ES.day * 1000 + D.dayT + 30); SPL.stuck = (SPL.stuck || 0) + 1; job = null; SPB.stop(); return; }
      if (walk(0.5)) { job.stay = (job.stay || 0) + 0.5; if (job.stay > 6) job = null; }
      return;
    }
    if (job && job.kind === 'buy') {
      job.t += 0.5;
      if (job.t > job.tmax) { finish('timeout'); return; }
      if (job.stuck >= 3) { finish('stuck'); return; }
      if (job.a[0] === 'hire') { const tr = ES.people.find((p) => p.id === job.tramp); if (tr && tr.kind === 'tramp' && !job.tapped) { const v = EC.fig(tr.id), tx = v ? v.x : tr.x, tz = v ? v.z : tr.z; if (Math.hypot(tx - job.x, tz - job.z) > 0.6 && job.pts.length <= 1) { job.x = tx; job.z = tz; job.pts = [[tx, tz]]; } } }
      { const pn = job.a[0] !== 'hire' && !job.held ? SPB.places().find((p) => p.key === job.key) : null; if (pn && pn.d <= pn.r - 0.15 && (pn.why === 'ok' || pn.why === 'nofaith')) { SPB.stop(); job.pts = []; } }
      if (!walk(0.5)) return;
      if (job.a[0] === 'hire') { const tr = ES.people.find((p) => p.id === job.tramp); if (tr && tr.kind === 'tramp' && !job.tapped) { job.tapped = true; SPB.tap(); return; } finish(tr && tr.kind === 'peasant' ? 'ok' : job.tapped ? 'ok?' : 'gone'); return; }
      const pl = SPB.places().find((p) => p.key === job.key);
      if (SPB.bought.length > job.n0) { finish('ok'); return; }
      if (!pl) { finish(job.held ? 'ok?' : 'noplace'); return; }
      if (pl.d > pl.r) { job.pts = [[pl.x, pl.z]]; job.r = Math.max(0.2, pl.r - 0.4); return; }
      if (pl.why !== 'ok' && pl.why !== 'nofaith') { finish(pl.why); return; }
      if (F().n <= 0 && pl.paid < pl.cost) { finish('nofaith'); return; }
      if (!job.held) { job.held = true; SPB.hold(true); }
      return;
    }
    // дела нет: дань, если есть куда идти и кошелёк не полон
    const c = collectTarget(PRM.home - 3);
    if (c) { job = { kind: 'collect', key: c.key, pts: pathTo(c.x, c.z), t: 0, r: 0.6 }; walk(0.5); return; }
    // нечего собирать - к костру
    if (Math.hypot(SPB.sp.x - 0.9, SPB.sp.z - 0.9) > 1.5) { job = { kind: 'collect', key: 'fire', pts: pathTo(0.9, 0.9), t: 0, r: 0.5 }; walk(0.5); } else SPB.stop();
  }
  // ---- шаг: игра идёт кадрами 1/30 с, бот решает раз в 2 с дня, наблюдение - раз в 0.5 с ----
  let acc = 0, started = false;
  function step(sec) {
    for (let t = 0; t < sec - 1e-6; t += 0.5) {
      D.advance(0.5);
      if (SPB) { spTick(); if (!started) { const v = REG.byKey.village; if (v.state === 0 && !job && SPB.born) spiritRun(['land', 'village']); if (v.state >= 3 && D.dayT < 5) started = true; else continue; } }
      else {
      while (F().ripe > 0) { LIFE.collect(0); inc('totem', 1); }   // шары у тотема: собрать (как нажатие)
      if (!started) { const v = REG.byKey.village; if (v.state === 0) { if (LIFE.spend(v)) { REG.raise(v.i); act('land village', 'ok'); } } if (v.state >= 3 && D.dayT < 5) started = true; else continue; }
      }
      observe(0.5);
      acc += 0.5; if (acc >= 2) { acc = 0; decide(); }
      if (DD.won || S.lost) break;
    }
    return status();
  }
  function status() { return { day: ES.day, t: +D.dayT.toFixed(1), phase: D.ui.phase, night: S.night, won: DD.won, wonDay: DD.wonDay, lost: S.lost, lostBy: S.lostBy || '', spirit: SPB ? SPB.state() : null, faith: F().n, cleared: S.lairs.filter((l) => l.cleared).length, raid: DD.raid && { key: DD.raid.key, state: DD.raid.state, hits: DD.raid.hits }, broken: S.plots.filter((p) => p.state === 'broken').length, breach: S.isNight ? S.breach.map((b, i) => (b ? i : -1)).filter((i) => i >= 0) : [], started, game: Math.round(D.dayT + (ES.day - 1) * 270) }; }
  L.flow = flow;
  window.__pt = { step, status, L, snapshotDay, leakProbe, tail: () => {
    if (SPB) Object.assign(SPL, { hits: SPB.hits, lost: SPB.lost, outs: SPB.outs, bought: SPB.bought.length, deadAt: SPB.deadAt });
    // последние сутки (победа днём или костёр потушен ночью): ночь не дошла до рассвета - её числа берём из правил ночи сейчас
    if (nightRec) { nightRec.came = S.came; nightRec.stolen = S.stolen; nightRec.loot = S.loot.map((x) => x.kind || x).join(','); nightRec.breach = S.breach.map((b, i) => (b ? i : -1)).filter((i) => i >= 0); nightRec.lost = S.lost; }
    if (nightRec || dayRec) L.days.push({ day: ES.day, ...(dayRec || {}), night: nightRec, dawn: snapshotDay(), last: true, raids: L.raids.filter((r) => r.day === ES.day).map((r) => ({ key: r.key, ok: r.ok, why: r.why, knocks: r.knocks || 0, hits: r.hits, need: r.need, squad: r.squad.length, t: r.t, siegeT: r.siegeT, end: r.end })) });
    L.leaks.push(leakProbe()); return L; } };
  return true;
}

// ---------------------------------------------------------------- снимки
const cam = (x, z, d = 9, h = 0.75) => `(()=>{const c=__dbg.camera,t=__dbg.controls.target;t.set(${x},__dbg.height(${x},${z})+0.3,${z});c.position.set(${x}-${d}*0.35,t.y+${d}*${h},${z}+${d}*0.6);__dbg.controls.update();})()`;
async function shot(pg, name, js) { if (js) await pg.evaluate(js); await pg.evaluate('__dbg.pause=false'); await pg.waitForTimeout(800); await pg.screenshot({ path: root + '/shots/pt-' + name + '.png' }); await pg.evaluate('__dbg.pause=true'); console.log('  снимок pt-' + name); }

// ---------------------------------------------------------------- забег
async function playOne(seed, takeShots) {
  const ctxB = await br.newContext({ viewport: { width: 1280, height: 800 } });
  // зерно страницы: Math.random - детерминированный ряд (mulberry32)
  await ctxB.addInitScript(`(()=>{let a=${seed * 7919 + 13}>>>0;Math.random=function(){a=(a+0x6d2b79f5)|0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;};})()`);
  const pg = await ctxB.newPage();
  const errs = []; pg.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) errs.push(m.text().slice(0, 300)); }); pg.on('pageerror', (e) => errs.push('pageerror: ' + String(e.stack || e).slice(0, 600)));
  await pg.goto(`http://localhost:${PORT}/index.html?lite&cycle${process.env.SPIRIT === '0' ? '&spirit=0' : ''}`); await pg.waitForFunction('window.__ready === true', null, { timeout: 180000 });
  await pg.evaluate('__dbg.pause=true; __dbg.hold=true; __dbg.ui.blur=0.3');
  await pg.evaluate(`(${botInit.toString()})(${process.env.PT_CFG || '{}'})`);
  const t0 = Date.now(); let s, shotN = 0, seen = {};
  const once = async (k, name, js) => { if (!takeShots || seen[k]) return; seen[k] = 1; await shot(pg, String(++shotN).padStart(2, '0') + '-' + name, js); };
  for (;;) {
    try { s = await pg.evaluate('__pt.step(5)'); } catch (e) { errs.push('step: ' + e.message.slice(0, 300)); break; }
    if (takeShots) {
      if (s.day === 1 && s.t > 120 && s.phase === 'day') await once('d1', 'day1-village', cam(0, 0.5, 13, 0.85));
      if (s.night === 1 && s.phase === 'night') { const w = await pg.evaluate('__dbg.siege.walkers().find(w=>w.state!=="emerge")'); if (w) await once('n1', 'night1', cam(w.x * 0.6, w.z * 0.6, 9, 0.8)); }
      if (s.day === 3 && s.t > 130 && s.phase === 'day') await once('d3', 'day3-island', cam(0, 0, 26, 0.9));
      if (s.raid && s.raid.state === 'siege' && s.raid.hits >= 3) { const M = await pg.evaluate(`__dbg.siege.defense.mouth('${s.raid.key}')`); await once('raid' + (s.raid.key === 'main' ? 'big' : ''), s.raid.key === 'main' ? 'big-siege' : 'raid-siege', cam((M.at.x + M.toward.x) / 2, (M.at.z + M.toward.z) / 2, 6, 1.0)); }
      if (s.phase === 'night' && s.breach.length) { const w = await pg.evaluate('__dbg.siege.walkers().find(w=>w.passed&&["in","grab","out"].includes(w.state))'); if (w) await once('breach', 'breach-night' + s.night, cam(w.x, w.z, 7, 0.85)); }
      if (s.day >= 5 && s.phase === 'night' && s.t > 200) await once('n5', 'night' + s.night + '-gates', cam(0, 0, 16, 0.85));
      if (s.day >= 6 && s.phase === 'day' && s.t > 100) await once('d6', 'day' + s.day + '-village', cam(0, 0.5, 15, 0.85));
    }
    if (s.won || s.lost || s.day > MAX_DAYS) break;
  }
  if (takeShots && (s.won || s.lost)) { await pg.evaluate('__dbg.advance(2)'); await shot(pg, String(++shotN).padStart(2, '0') + (s.won ? '-win' : '-lost'), cam(0, 0, 14, 0.85)); }
  const L = await pg.evaluate('__pt.tail()');
  const sec = (Date.now() - t0) / 1000;
  await ctxB.close();
  return { seed, s, L, errs, sec };
}

// ---------------------------------------------------------------- отчёт
const R = [];
const pad = (v, n) => String(v).padEnd(n);
for (let k = 0; k < RUNS; k++) {
  const seed = SEED0 + k; console.log(`\n=== забег ${k + 1}, зерно ${seed} ===`);
  const r = await playOne(seed, SHOTS && k === 0); R.push(r);
  const { s, L } = r;
  for (const d of L.days) {
    const b = d.bell || d.dawn || {}, n = d.night || {}, dw = d.dawn || {};
    console.log(`д${d.day}: ${d.bell ? 'колокол' : 'конец'} вера ${b.faith} жит ${b.people}/${b.beds} ${JSON.stringify(b.roles || {})} постр [${b.buildings}] ворота ${b.gates} башни [${b.towers}] земель ${b.lands}${b.far ? ' дальние [' + b.far + '] ' + b.farInfo : ''}` +
      (n.N ? ` | ночь ${n.N}${n.revenge ? ' (месть)' : ''}: логова ${n.raid.join(',')}, пришло ${n.came}, убито ${n.killed}, унесли ${n.stolen} [${n.loot}], сломано [${n.broke.join(',')}], пробито [${(n.breach || []).join(',')}], посты ${n.posts}` : '') +
      (d.last ? '' : ` | утро вера ${dw.faith} жит ${dw.people}`) + (d.raids && d.raids.length ? ' | походы ' + d.raids.map((q) => `${q.key}:${q.ok ? 'ок' : 'нет (' + q.why + ')'} ${q.hits}/${q.need} x${q.squad} ${q.t}-${q.siegeT}-${q.end === undefined ? 'победа' : q.end}с выбито ${q.knocks}`).join('; ') : ''));
  }
  if (process.env.VERBOSE) for (const d in L.flow) { const f = L.flow[d]; console.log(`  вера д${d}: днём +${f.inDay} -${f.outDay}, ночью +${f.inNight} -${f.outNight}; доход ${JSON.stringify(f.src || {})}; траты ${JSON.stringify(f.spend)}`); console.log('    ' + L.actions.filter((a) => a[0] === +d).map((a) => a[1] + 'с ' + a[2] + (a[3] === 'ok' || a[3] === true ? '' : '=' + a[3])).join(', ')); }
  { // итог по забегу: откуда вера и куда ушла, ночи
    const src = {}, sp = {}; let stolen = 0, broke = 0, came = 0, killed = 0;
    for (const d in L.flow) { const f = L.flow[d]; for (const k in f.src || {}) src[k] = (src[k] || 0) + f.src[k]; for (const k in f.spend) sp[k] = (sp[k] || 0) + f.spend[k]; }
    for (const d of L.days) if (d.night && d.night.N) { stolen += d.night.stolen || 0; broke += d.night.broke.length; came += d.night.came || 0; killed += d.night.killed || 0; }
    const rr = L.raids; r.agg = { src, sp, stolen, broke, came, killed, raids: rr.length, raidsOk: rr.filter((q) => q.ok).length };
    console.log(`доход за забег ${JSON.stringify(src)}; траты ${JSON.stringify(sp)}; ночи: пришло ${came}, убито ${killed}, унесли ${stolen}, сломано ворот ${broke}; походов ${rr.length}, удачных ${r.agg.raidsOk}`);
  }
  const out = s.won ? 'победа' : s.lost ? (s.lostBy === 'spirit' ? 'дух уничтожен' : 'костёр потушен') : 'не успел за ' + MAX_DAYS + ' суток';
  if (L.spirit) { const q = L.spirit; console.log(`дух: дел ${q.jobs}, сделано ${q.ok}, ходьба ${Math.round(q.walk)} с, сбор ${Math.round(q.collectS)} с, бегство ночью ${q.nightFlee} с, откупов ${q.bribes}, ударов ${q.hits}, выбито ${q.lost}, погас ${q.outs}, купил ${q.bought}; ходьба по дням ${JSON.stringify(q.walkDay)}; удары по ночам ${Object.entries(q.nights).map(([n, v]) => n + ':' + v.hits + '/' + v.lost).join(' ')}; не вышло: ${q.fail.slice(0, 12).map((f) => 'д' + f[0] + ' ' + f[1] + 'с ' + f[2] + '=' + f[3]).join('; ')}`); }
  if (L.carts) console.log('тачек с грузом по суткам: ' + Object.entries(L.carts).map(([k, d]) => k + ' ' + JSON.stringify(d) + ' (в среднем ' + (Object.values(d).reduce((x, y) => x + y, 0) / Object.keys(d).length).toFixed(2) + ' в сутки работы)').join('; '));
  console.log(`итог: ${out}, сутки ${s.won ? s.wonDay : s.day}, ночей ${s.night}, игровых минут ${(s.game / 60).toFixed(0)}, зачищено ${s.cleared}, реальных секунд ${r.sec.toFixed(0)}`);
  if (L.issues.length) { console.log('проблемы:'); const by = {}; for (const i of L.issues) (by[i.kind] = by[i.kind] || []).push(i); for (const kk in by) console.log('  ' + kk + ' x' + by[kk].length + ': ' + by[kk].slice(0, 4).map((i) => JSON.stringify(i)).join(' ')); }
  console.log('объекты по ночам: ' + L.leaks.map((q) => `н${q.night} сцена ${q.scene} вызовов ${q.calls} тыс.треуг ${q.ktris} геом ${q.geo} чудиков ${q.walkers} тел ${q.bodies}+${q.spare} людей ${q.people} земля ${q.ground} ev ${q.ev} куча ${q.heap}`).join(' | '));
  if (L.spirit && L.spirit.trace.length) console.log('след: ' + L.spirit.trace.map((q) => q.join(',')).join(' | '));
  console.log(r.errs.length ? 'ошибки страницы:\n  ' + r.errs.slice(0, 10).join('\n  ') : 'ошибок страницы нет');
}
console.log('\n=== забеги ===');
console.log('зерно | итог | сутки | ночей | минут | логов | причина');
for (const r of R) { const s = r.s; const why = s.won ? 'разорены все 6' : s.lost ? (s.lostBy === 'spirit' ? 'дух уничтожен в ночь ' : 'обнесли всё, костёр потушен в ночь ') + s.night : 'зачищено ' + s.cleared + ' из 6'; console.log(`${pad(r.seed, 5)} | ${pad(s.won ? 'победа' : s.lost ? 'проигрыш' : 'не успел', 8)} | ${pad(s.won ? s.wonDay : s.day, 5)} | ${pad(s.night, 5)} | ${pad((s.game / 60).toFixed(0), 5)} | ${pad(s.cleared, 5)} | ${why}`); }
const wins = R.filter((r) => r.s.won).map((r) => r.s.wonDay).sort((a, b) => a - b);
console.log(`побед ${wins.length} из ${R.length}` + (wins.length ? `, медиана дня победы ${wins[(wins.length - 1) >> 1]}` : ''));
await br.close(); srv.close();
