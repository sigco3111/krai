// Krai: океан с прибоем, живая трава и лес, скалы, свободная камера.
// Новые земли бог поднимает из моря. Миниатюрность даёт съёмка: тилт-шифт и высокий угол.
import { SHOWCASE } from './showcase.js';   // ?showcase - витрина: всё построено, память браузера не трогается (первым: подменяет её до остальных)
import * as THREE from 'three';
import './embed.js';   // модели и текстуры Mixamo внутри файла игры (до people.js: тот просит жителя при загрузке модуля)
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { height, levels, clamp, lerp } from './terrain.js';
import { canvasTex } from './util.js';
import { WORLD } from './layout.js';
import { createSky } from './sky.js';
import { createWater } from './water.js';
import { createGround } from './ground.js';
import { createGrass, createForest, windU, setLeafCoverage } from './veg.js';
import { createMountain, createStones } from './rocks.js';
import { setWindowGlow } from './village.js';
import { createTorches } from './torches.js';   // свет в окнах жилых домов (тест руками 3, п.24)
import { createRegions } from './regions.js';
import { createPost } from './post.js';
import { createLife, ALTAR_FAITH } from './life.js';   // П8 (тест руками 6): вера на алтаре - подсказка
import { createCult } from './cult.js';
import { createFar } from './far.js';
import { createStats, VERSION } from './stats.js';
import { createTelemetry } from './telemetry.js';
import { createFeedback } from './feedback.js';
import { createSave } from './save.js';
import { createSiege } from './siege.js';
import { RULES } from './siege-rules.js';
import { loads } from './assets.js';
import { createDeskQ, DQ } from './deskq.js';
import { createEcon } from './econ.js';
import { createDial } from './dial.js';
import { landCost } from './locs-rules.js';
import { SPIRIT_ON, SPIRIT } from './spirit-rules.js';   // направление "Дух": выключатель в одном месте (spirit-rules.js)
import { createSpiritView } from './spirit.js';
import { initMobileInput } from './mobile-input.js';   // телефон: джойстик, касание - пробел, щипок - зум (на компьютере ничего)
import { createOnboard, ONB_KEY } from './onboard.js';   // онбординг духа: короткие шаги со стрелкой (тест руками 2, пункт 12)
import { createFolkHud } from './folk-hud.js';   // 27.11 UI: плашка жителей под "Вера" (флаг FOLK_HUD там же)
import './menu.js';
import { PERF, FPS_ON, staticDirty, TILT, createDynRes, applyAniso, countPixels } from './perf.js';
import { createShadowFit } from './shadow-fit.js';   // оптимизация кадра 27.11: флаги шагов, ?perf=0 - как было, ?fps - счётчик в углу   // меню настроек вместо нижней панели (26.11 14:27): ставит свои обработчики при загрузке, до spirit.js и кнопок ниже
const LOC_HINTS = false;   // 28.11 Лёша: плашки про части острова и что там можно сделать (олень, логово, подъём земли) убраны

// телефон: палец вместо мыши и слабее видеокарта, поэтому меньше травы и людей, тени проще
const MOBILE = window.matchMedia('(pointer: coarse)').matches && Math.min(window.screen.width, window.screen.height) < 900;
const TEST = /[?&]lite/.test(location.search), LITE = TEST || MOBILE;
// ?all - весь остров сразу, как в прошлых версиях: для проверок и чтобы показать поздние этапы
const ALL = SHOWCASE || /[?&]all/.test(location.search);
// ?new - начать с чистого листа: стереть сохранение острова, ночи и обороны (и подсказки), убрать ?new из адреса,
// чтобы обновление страницы не стирало прогресс снова. Облако Telegram не трогаем: его стирает кнопка "다시 시작"
const NEW = /[?&]new\b/.test(location.search);
// тест руками 5, П3: "다시 시작" (меню и экран проигрыша) стирает то же, что ?new, - и пройденные шаги онбординга
const FRESH_KEYS = ['island_save_v2', 'island-siege-v1', 'island-defense-v1', 'island-hint-raid', 'island-onb-v1', 'island-hint-tribute', 'island-hint-full'];   // 28.11 охота-истукан: тост 'склад полон' (spirit.js FULL_HINT) - заново с новой партией; 27.11 UI: подсказка дани (spirit.js TRIBUTE_HINT) - заново с новой партией
const wipeFresh = () => { try { for (const k of FRESH_KEYS) localStorage.removeItem(k); } catch (err) { /* нет памяти */ } };
if (NEW) { try { wipeFresh(); history.replaceState(null, '', location.pathname + location.search.replace(/([?&])new\b(=[^&]*)?&?/, '$1').replace(/[?&]$/, '') + location.hash); } catch (err) { /* нет памяти */ } }
// ?dev - ручные переключатели для проверок: кнопка "Вечер" и клавиша E
const DEV = /[?&]dev/.test(location.search);
const canvas = document.getElementById('scene');
// Telegram Mini App: если страница открыта внутри Telegram, подключаем его библиотеку, разворачиваем окно на весь экран
// и запрещаем сворачивание свайпом вниз, иначе жест камеры закрывал бы игру. Вне Telegram этот блок ничего не делает.
let tg = null, tele = null; const stats = createStats(), save = createSave();
const IN_TG = !!(window.TelegramWebviewProxy || /tgWebApp/.test(location.hash));
if (IN_TG) {
  const sc = document.createElement('script'); sc.src = 'https://telegram.org/js/telegram-web-app.js';
  sc.onload = () => { try { tg = window.Telegram.WebApp; tg.ready(); tg.expand(); tg.disableVerticalSwipes && tg.disableVerticalSwipes(); tg.setHeaderColor && tg.setHeaderColor('#17110d'); tg.setBackgroundColor && tg.setBackgroundColor('#17110d'); document.body.classList.add('tg'); save.setTelegram(tg); stats.ready(tg); tele && tele.telegram(tg); } catch (err) { tg = null; } };
  document.head.appendChild(sc);
}
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false; // карту теней обновляем сами, через кадр: это самый дорогой проход
renderer.info.autoReset = false;
renderer.toneMapping = THREE.NoToneMapping;
// На телефоне экран мелкий и плотный: рисуем минимум в двойной плотности, иначе картинка рассыпается на пиксели.
let pixelRatio = TEST ? 1 : Math.min(window.devicePixelRatio || 1, MOBILE ? 2 : PERF.sharp ? 2 : 1.5);   // PERF.sharp (оптимизация 27.11, шаг 5): на компьютере холст и потолок подстройки - до плотности экрана (2 на ретине)
if (PERF.sharp) { DQ.OK_HI_S = 6; DQ.PROBE_S = 6; }   // шаг 5: выше 1.0 подстройка пробует чаще (было 10 с запаса кадра на ступень), откат - как был
// плотность самого холста на компьютере: постоянная. Подстройка под скорость меняет только внутреннюю картинку (см. resize)
const CANVAS_PR = pixelRatio;
// Внутренняя картинка на компьютере - в плотности 1.0, холст остаётся 1.5, чтобы буквы и кнопки были чёткими.
// Замер Лёши (мак, экран x2): кадр упирается в число пикселей, при 1.5 их в 2.25 раза больше, кадр 126 мс.
// Выше 1.0 подстройка (deskq.js) поднимает, только если кадр долго быстрый, и откатывает, если проба не удалась.
if (!MOBILE && !TEST) pixelRatio = Math.min(CANVAS_PR, 1.0);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xbfd9ee, 90, 400);
const camera = new THREE.PerspectiveCamera(26, 1, 1.5, 900);
camera.position.set(-10, 33, 39);
// Старт (проверка 26.11): первое дело - нажать на бурлящую воду, где встанет долина, а она была у нижнего края кадра под
// панелью кнопок (на телефоне - за кадром). Точка обзора на 2.3 южнее, на узком экране камера в 1.75 раза дальше:
// в кадре и палатка с тотемом, и бурлящая вода
const START_K = window.innerWidth / Math.max(1, window.innerHeight) < 1 ? 1.75 : 1;
if (!ALL) camera.position.set(-0.2 - 6.3 * START_K, 1.0 + 16 * START_K, -5.0 + 19.3 * START_K);
const world = new THREE.Group(); scene.add(world);

const sky = createSky(renderer); scene.add(sky.mesh);
scene.environment = sky.envDay;
const water = createWater(sky); world.add(water.mesh);
const ground = createGround(); world.add(ground.mesh);
// Порядок отрисовки. Библиотека рисует непрозрачное по номеру материала, а не от ближнего к дальнему,
// поэтому небо и море закрашивались целиком, даже там, где их потом перекрывает остров.
// Теперь большие дальние поверхности идут последними: видеокарта отбрасывает их пиксели, закрытые чем-то ближним, ещё до закраски.
ground.mesh.renderOrder = 1; water.mesh.renderOrder = 4; sky.mesh.renderOrder = 5;
const grass = createGrass(world, LITE, MOBILE ? 32000 : 0);
const forest = createForest(world, LITE);
const stones = createStones(world, LITE);
// вместо скалы с пещерой в начале стоят деревенские избы (life.js, решение Лёши); гора не строится
const mountain = { group: new THREE.Group(), glow: new THREE.PointLight(0xffa050, 0, 4), obstacles: [] };
const far = createFar(scene);

const texDot = canvasTex(64, 64, (g, s) => { const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, s, s); }, { wrap: false });
const hooks = {}, pScale = { value: 600 };
const ctx = { scene, world, ground, water, camera, texDot, hooks, LITE, ALL, mountain, sky, pScale };
ctx.grass = grass;   // econ.js: трава под заложенной постройкой убирается (grass.clearUnder)
// когда земля зарастает, вместе с травой появляются её деревья и камни
ctx.onGrow = () => { const g = regions.grows(); forest.grow(g); stones.grow(g); grass.show(); };
const regions = createRegions(ctx);
ctx.regions = regions;
// слушатель: куда смотрит камера, как высоко, и где точка острова на экране (нужно, чтобы звучало только то, что в кадре)
const _lv = new THREE.Vector3(), _ln = [0, 0];
const listener = { x: 0, z: 0, dist: 30, ndc(x, z) { _lv.set(x, 0.4, z).project(camera); if (_lv.z > 1) { _ln[0] = 9; _ln[1] = 9; } else { _ln[0] = _lv.x; _ln[1] = _lv.y; } return _ln; } };
ctx.listener = listener;
const life = createLife(ctx);
ctx.life = life;
// первая ночь: частокол на кольце вокруг деревни и набег чудиков (siege.js, правила в siege-rules.js).
// В режиме ?all прогресс не сохраняется, как и остров
const siege = createSiege(ctx, { persist: !ALL });
const torches = createTorches(ctx, siege);   // факелы у ворот и башен снаружи (тест руками 3, п.27, torches.js)
ctx.siegeState = siege.state;
// день: вера, жители, стройка, инструменты, груз и тачки (econ.js, правила - econ-rules.js)
const econ = createEcon(ctx); ctx.econ = econ;

// ---------- свет ----------
const sun = new THREE.DirectionalLight(0xfff1dd, 3.3);
sun.castShadow = true;
sun.shadow.mapSize.set(TEST ? 1024 : MOBILE ? 2048 : 4096, TEST ? 1024 : MOBILE ? 2048 : 4096);
if (PERF.shadowFit) sun.shadow.mapSize.set(TEST ? 1024 : MOBILE ? 1024 : 2048, TEST ? 1024 : MOBILE ? 1024 : 2048);   // оптимизация 27.11, шаг 1: охват по кадру, карта меньше (shadow-fit.js)
Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 21, bottom: -21, near: 1, far: 150 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05; sun.shadow.radius = 4;
scene.add(sun); scene.add(sun.target);
const islandCenter = new THREE.Vector3(0, 0, -0.5); sun.target.position.copy(islandCenter);
const hemi = new THREE.HemisphereLight(0xcfe4ff, 0x7f7350, 0.5);
scene.add(hemi);
// оптимизация 27.11, шаг 1 (PERF.shadowFit): теневая камера по видимой земле, неподвижное (земля, лес, камни) - в отдельной
// карте, которая перерисовывается только при перемене (shadow-fit.js). Подъём земли меняет неподвижное
const shadowFit = PERF.shadowFit ? createShadowFit(renderer, sun, camera, { useStatic: PERF.shadowStatic, staticList: () => [ground.mesh, ...forest.meshes, ...stones.meshes] }) : null;
if (PERF.treeLod) sun.shadow.camera.layers.enableAll();   // шаг 3: прежние сетки леса (слой 2) - только в карту теней
if (shadowFit) { const up0 = ground.updateRegion; ground.updateRegion = (...a) => { staticDirty(); return up0(...a); }; }
const moonDir = new THREE.Vector3(0.35, 0.72, -0.45).normalize(), lightDir = new THREE.Vector3();
// Свет в трёх состояниях: день, закат (низкое тёплое солнце) и ночь (луна: холодный слабый свет сверху).
// Закат - переход, поэтому смешиваем по очереди: день -> закат по eveK, затем -> ночь по nightK (см. tick).
const sunDay = new THREE.Color(0xfff1dd), sunEve = new THREE.Color(0xffa25a), sunNight = new THREE.Color(0x7d96e0);   // тест руками 3, п.16: луна светлее (было 0x6d86d6)
const duskDir = new THREE.Vector3(-0.8, 0.28, 0.3).normalize(), dawnDir = new THREE.Vector3();   // солнце на закате низко, но не у самой воды: тени длинные, а не во весь остров
const hemiSkyDay = new THREE.Color(0xcfe4ff), hemiSkyEve = new THREE.Color(0x8a6a7a), hemiSkyNight = new THREE.Color(0x2b3f7c);   // п.16 (было 0x1d2c5c)
const hemiGrDay = new THREE.Color(0x7f7350), hemiGrEve = new THREE.Color(0x3a2620), hemiGrNight = new THREE.Color(0x171c36);   // п.16 (было 0x0b0d1c)
const ambDay = new THREE.Color().setRGB(0.42, 0.5, 0.6), ambEve = new THREE.Color().setRGB(0.2, 0.12, 0.12), ambNight = new THREE.Color().setRGB(0.025, 0.04, 0.09), fogTmp = new THREE.Color();

// ---------- камера: вращение, перетаскивание, зум к курсору, двойной клик ----------
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.7, -0.6); if (!ALL) controls.target.set(-0.2, 1.0, -5.0);
// палец двигает камеру, два пальца приближают и поворачивают
controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
// Инерция камеры. Библиотека гасит её на долю за вызов, то есть за кадр: при 12 кадрах в секунду камера
// докатывалась впятеро дольше, чем при 60, а при неровных кадрах (30, 40, 30 мс) катилась толчками.
// Поэтому долю пересчитываем от времени кадра в draw(): за 1/60 с гасится 9%, как и было задумано, при любой частоте кадров.
const DAMP60 = 0.09;
controls.enableDamping = true; controls.dampingFactor = DAMP60;
controls.enablePan = true; controls.screenSpacePanning = false; controls.panSpeed = 0.9;
controls.zoomToCursor = true;
controls.minDistance = 4.5; controls.maxDistance = 88;
controls.minPolarAngle = 0.4; controls.maxPolarAngle = 1.45;
controls.autoRotate = !LITE && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
controls.autoRotateSpeed = 0.35;
controls.update();
const tmp = new THREE.Vector3();
function keepTarget(dt) { // точка обзора не уходит с острова и лежит на земле
  const t = controls.target, far = camera.position.distanceTo(t), zk = SPIRIT_ON ? 0 : clamp((far - 56) / 30, 0, 1) * 0.09; // чем дальше камера, тем сильнее остров тянется в центр кадра (дух: на карте середину ставит spirit.js follow)
  const nx = lerp(clamp(t.x, -WORLD.camX, WORLD.camX), 0, zk), nz = lerp(clamp(t.z, -WORLD.camZ, WORLD.camZ), -0.5, zk), ny = Math.max(height(nx, nz), 0) + 0.3;
  // по высоте точка подтягивается к земле плавно: 12% разницы за 1/60 с, при любой частоте кадров (раньше - 12% за кадр)
  tmp.set(nx - t.x, (ny - t.y) * (1 - Math.pow(0.88, dt * 60)), nz - t.z);
  t.add(tmp); camera.position.add(tmp);
}
let fly = null;
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), seaPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitP = new THREE.Vector3();
function pointer(e) { const r = canvas.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1)); ray.setFromCamera(ndc, camera); }
function seaPoint(e) { pointer(e); return ray.ray.intersectPlane(seaPlane, hitP) ? hitP : null; }
let down = null;
// игрок взял камеру сам (мышь, палец или клавиши): облёт и автоповорот прекращаются
function takeCamera() { controls.autoRotate = false; if (fly && fly.auto) { if (fly.spin) { stats.send('finale.tour_skipped', { at_s: Math.round(fly.t * fly.dur) }); fb.hurry(); } fly = null; cult.cancelTour(); } }
canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; takeCamera(); document.body.classList.remove('ui-hidden'); life.audio && life.audio.unlock(); });
let lastTap = { t: 0, x: 0, y: 0 }, denied = 0;
const landsUp = () => regions.regs.filter((x) => x.state >= 3).length;
const faithHit = (e) => { const r = canvas.getBoundingClientRect(); return life.faithAt(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1), r.width / r.height); };
canvas.addEventListener('pointerup', (e) => {
  if (SPIRIT_ON) return;   // дух: клик по месту ничего не покупает - платит дух пробелом (spirit.js)
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > (e.pointerType === 'touch' ? 12 : 6)) return;
  // шар веры у тотема: собрать
  const fi = faithHit(e); if (fi >= 0) { if (life.collect(fi)) stats.send('faith.collected', { faith_n: ctx.faith.n, faith_total: ctx.faith.total, lands_count: landsUp(), active_s: Math.round(tele.active) }); tg && tg.HapticFeedback && tg.HapticFeedback.impactOccurred('light'); return; }
  // двойное касание переносит камеру, как двойной клик мышью
  if (e.pointerType === 'touch') { const now = performance.now(); if (now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) { flyToPointer(e); lastTap.t = 0; tele.doubleTap(); return; } lastTap = { t: now, x: e.clientX, y: e.clientY }; }
  // экономика: бродяга, стойка, палатка, свободная площадка (меню постройки)
  pointer(e); if (econ.tap(ray.ray, e)) { tg && tg.HapticFeedback && tg.HapticFeedback.impactOccurred('light'); return; }
  // участок частокола: строится за очко веры. Проверяем раньше земель; отказ без веры - тот же, что у земли
  const si = siege.pick(ray.ray);
  if (si >= 0) { if (siege.build(si) === 'ok') { tg && tg.HapticFeedback && tg.HapticFeedback.notificationOccurred('success'); } else { hintEl.classList.remove('nudge'); void hintEl.offsetWidth; hintEl.classList.add('nudge'); } return; }
  const p = seaPoint(e), i = p ? regions.spotAt(p.x, p.z) : -1;
  // нажатие, на которое игра не отвечает: запоминаем, по чему нажали. Так видно, с чем игрок хотел что-то сделать
  if (i < 0) { pointer(e); tele.emptyTap(ray.ray); return; }
  // земля поднимается за очко веры
  if (life.spend(regions.regs[i])) { regions.raise(i); stats.send('land.raise_started', { land_key: regions.regs[i].key, land_kind: regions.regs[i].kind, lands_count: landsUp(), faith_left: ctx.faith.n, active_s: Math.round(tele.active) }); tg && tg.HapticFeedback && tg.HapticFeedback.notificationOccurred('success'); }
  else { hintEl.classList.remove('nudge'); void hintEl.offsetWidth; hintEl.classList.add('nudge'); { const c = landCost(regions.regs[i].key); if (LOC_HINTS && c > 1 && econ.toast) econ.toast(regions.regs[i].name + ': 먼 땅 융기 - ' + c + ' 믿음'); } if (denied++ < 15) stats.send('land.denied', { land_key: regions.regs[i].key, faith_ripe: ctx.faith.ripe, lands_count: landsUp() }); }
});
canvas.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'touch' || SPIRIT_ON) return; if (faithHit(e) >= 0) { canvas.style.cursor = 'pointer'; return; } const p = seaPoint(e); siege.ringHover(ray.ray); canvas.style.cursor = (p && regions.spotAt(p.x, p.z) >= 0) || siege.pick(ray.ray) >= 0 || econ.hover(ray.ray) ? 'pointer' : 'grab'; });
canvas.addEventListener('pointerleave', () => siege.ringHover(null));
function flyToPointer(e) {
  pointer(e);
  const hit = ray.intersectObject(ground.mesh, false)[0];
  const p = hit && hit.point.y > 0 ? hit.point : (ray.ray.intersectPlane(seaPlane, hitP) ? hitP.clone() : null);
  if (!p) return;
  fly = { t: 0, from: controls.target.clone(), to: p.clone(), d0: camera.position.distanceTo(controls.target), d1: Math.min(camera.position.distanceTo(controls.target), 13) };
}
canvas.addEventListener('dblclick', flyToPointer);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------- интерфейс ----------
let soundPref = true; try { soundPref = localStorage.getItem('island-sound') !== '0'; } catch (err) { /* нет памяти */ }
const ui = { phase: 'day', evening: false, eveK: 0, nightK: 0, tilt: true, tiltK: 1, sound: soundPref, blur: 1 };
const $ = (id) => document.getElementById(id);
let uiSent = 0;
const uiEvent = (control, value) => { if (uiSent++ < 30) stats.send('ui.toggled', { control, value }); };
function toggle(id, key) { ui[key] = !ui[key]; $(id).setAttribute('aria-pressed', String(ui[key])); uiEvent(key, ui[key] ? 1 : 0); }
// ---- сутки идут сами: день, закат, ночь (длины - в siege-rules.js RULES, 150 + 20 + 100 с) ----
// dayT - секунда суток от начала дня. Закат - переход: свет за 20 с уходит от дневного через тёплый к ночному.
// Ночью идёт набег, ворота закрыты. ui.evening - "сейчас ночь" (его же видит телеметрия, как раньше).
// В проверочных запусках (?lite) часы стоят, чтобы снимки не зависели от времени; ?cycle включает их обратно.
// Кнопка "Вечер" и клавиша E остались только для проверок (?dev): переключают день и ночь сразу.
const DAY_S = RULES.dayS, DUSK_S = RULES.duskS, NIGHT_S = RULES.nightS, CYCLE_S = DAY_S + DUSK_S + NIGHT_S;
const dial = createDial();   // поправка 3.6: полуциферблат вверху по центру (метки "успеют / не успеют" не нужны - решение 22:06)
const CYCLE = !TEST || /[?&]cycle/.test(location.search); let dayT = 0;
ctx.clock = { get dayT() { return dayT; }, get phase() { return ui.phase; }, set(t) { dayT = clamp(t, 0, CYCLE_S - 0.01); setPhase(phaseOf(dayT), false, false); } };   // часы суток для жителей, экономики и ночи (set - правило 2: день 1 с подъёма долины)
const phaseOf = (t) => (t < DAY_S ? 'day' : t < DAY_S + DUSK_S ? 'dusk' : 'night');
const PHASE_T = { day: 0, dusk: DAY_S, night: DAY_S + DUSK_S };
function setPhase(name, byPlayer, jump = true) { if (jump) dayT = PHASE_T[name]; ui.phase = name; ui.evening = name === 'night'; $('btn-evening').setAttribute('aria-pressed', String(ui.evening)); if (byPlayer) uiEvent('evening', ui.evening ? 1 : 0); }
// куда стремится свет в эту секунду суток: eve - закатность (0..1), night - ночь поверх заката (0..1)
// Тест руками 5, В7 (исполнитель В): рассвет - закат наоборот. Раньше ночь в первую секунду дня сменялась днём за ~4 с
// (запаздывание света). Теперь свет начинает светлеть за DAWN_S секунд до конца ночи: сначала уходит ночь (тёплый горизонт,
// солнце у воды на востоке), потом уходит закатность - к первой секунде дня уже день. Правила не трогаем: ночь, волны,
// колокол и смена фазы идут по прежним часам, рассвет только в свете, небе и тумане (берёт последние DAWN_S секунд ночи).
// Птицы и дневные аккорды (audio.js) идут за закатностью света - вступают в середине рассвета. DAWN_S = 0 - как было
const DAWN_S = 18;
function lightAt(t) {
  if (t < DAY_S) return [0, 0];
  if (DAWN_S > 0 && t >= CYCLE_S - DAWN_S) { const u = 1 - (t - (CYCLE_S - DAWN_S)) / DAWN_S; return [smooth01(u / 0.55), smooth01((u - 0.45) / 0.55)]; }   // рассвет: закат в обратную сторону
  if (t >= DAY_S + DUSK_S) return [1, 1];
  const u = (t - DAY_S) / DUSK_S; return [smooth01(u / 0.55), smooth01((u - 0.45) / 0.55)];   // тёплое небо к середине заката, к концу - уже ночь
}
const smooth01 = (x) => { const k = clamp(x, 0, 1); return k * k * (3 - 2 * k); };
if (DEV) { $('btn-evening').hidden = false; $('btn-evening').addEventListener('click', () => setPhase(ui.evening ? 'day' : 'night', true)); }
// размытие: кнопка открывает ползунок силы. Ноль - резкая картинка без эффекта миниатюры
const blurBox = $('blur-box'), blurIn = $('blur');
// пункт 21 теста руками 3: новый ключ памяти - выключенное когда-то размытие (старый ключ island-blur = 0) не тянется в новую версию
const BLUR_KEY = 'island-blur2';
const setBlur = (v) => { ui.blur = v; ui.tilt = v > 0.02; blurIn.value = String(Math.round(v * 100)); $('blur-val').textContent = Math.round(v * 100) + '%'; $('btn-tilt').setAttribute('aria-pressed', String(ui.tilt)); try { localStorage.setItem(BLUR_KEY, String(v)); } catch (err) { /* без памяти тоже работает */ } };
$('btn-tilt').addEventListener('click', () => { blurBox.hidden = !blurBox.hidden; $('btn-tilt').setAttribute('aria-expanded', String(!blurBox.hidden)); });
blurIn.addEventListener('input', () => setBlur(+blurIn.value / 100));
blurIn.addEventListener('change', () => uiEvent('blur', +blurIn.value));
canvas.addEventListener('pointerdown', () => { blurBox.hidden = true; });
{ let v = 1; try { const q = parseFloat(localStorage.getItem(BLUR_KEY)); if (isFinite(q)) v = clamp(q, 0, 1.5); } catch (err) { /* нет доступа к памяти */ } setBlur(v); }
let blurBack = 1;
$('btn-sound').setAttribute('aria-pressed', String(ui.sound));
$('btn-sound').addEventListener('click', () => { toggle('btn-sound', 'sound'); life.audio && life.audio.setOn(ui.sound); try { localStorage.setItem('island-sound', ui.sound ? '1' : '0'); } catch (err) { /* нет памяти */ } });
// Звук включён с самого начала. Браузер не даёт играть до первого касания, поэтому запускаем его на первом же нажатии куда угодно.
// Только после кнопки "Играть": нажатия на экране загрузки звук не включают (раньше любой клик до "Играть" запускал музыку).
{ const start = () => { if (!started) return; window.removeEventListener('pointerdown', start, true); window.removeEventListener('keydown', start, true); if (ui.sound && life.audio) life.audio.setOn(true); };
  window.addEventListener('pointerdown', start, true); window.addEventListener('keydown', start, true); }
$('btn-hide').addEventListener('click', () => { document.body.classList.add('ui-hidden'); uiEvent('hide', 1); });
const typing = (e) => e.target && /^(TEXTAREA|INPUT)$/.test(e.target.tagName) && e.target.type !== 'range';
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || typing(e)) return;
  const k = e.key.toLowerCase();
  if (DEV && (k === 'e' || k === 'у')) setPhase(ui.evening ? 'day' : 'night', true);
  else if (k === 't' || k === 'е') { if (ui.blur > 0.02) { blurBack = ui.blur; setBlur(0); } else setBlur(blurBack || 1); }
  else if (k === 'm' || k === 'ь') $('btn-sound').click();
  else if (k === 'h' || k === 'р') document.body.classList.toggle('ui-hidden');
});
// ---- WASD и стрелки: камера едет вместе с точкой обзора вдоль земли, W - туда, куда смотрим ----
// Клавиши ловим по месту на клавиатуре (e.code), а не по букве: так работает и в русской раскладке (Ц Ф Ы В).
// Скорость растёт с высотой камеры: вблизи едем медленно и точно, с высоты быстрее. Разгон и торможение плавные.
// Пределы острова держит keepTarget(). Клавиши, нажатые в поле ввода или на ползунке размытия, камеру не двигают.
const MOVE = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
const held = new Set(), moveV = new THREE.Vector2(), _mv = new THREE.Vector3();
const inField = (e) => { const t = e.target; return !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable); };
window.addEventListener('keydown', (e) => { if (!MOVE[e.code] || e.metaKey || e.ctrlKey || e.altKey || inField(e)) return; e.preventDefault(); held.add(e.code); takeCamera(); });
window.addEventListener('keyup', (e) => { held.delete(e.code); });
window.addEventListener('blur', () => held.clear());   // окно потеряло фокус: отпускание клавиши не придёт, иначе камера уехала бы сама
function moveKeys(dt) {
  if (SPIRIT_ON) return;   // дух: WASD двигает духа (spirit.js), камера идёт за ним
  let ix = 0, iz = 0; for (const c of held) { ix += MOVE[c][0]; iz += MOVE[c][1]; }
  const t = controls.target, fx = t.x - camera.position.x, fz = t.z - camera.position.z, fl = Math.hypot(fx, fz) || 1;
  const camH = Math.max(camera.position.y - t.y, camera.position.distanceTo(t) * 0.5, 2);
  const speed = clamp(1 + camH * 0.38, 1.8, 20);   // ед./с: у земли около 3, с высоты обзора острова 13-20
  const il = Math.hypot(ix, iz) || 1, wx = (fx / fl * iz - fz / fl * ix) / il * speed, wz = (fz / fl * iz + fx / fl * ix) / il * speed;   // вперёд и вправо по земле
  const k = 1 - Math.exp(-dt * (ix || iz ? 5 : 7));   // разгон примерно за полсекунды, торможение чуть быстрее
  moveV.x += ((ix || iz ? wx : 0) - moveV.x) * k; moveV.y += ((ix || iz ? wz : 0) - moveV.y) * k;
  if (!ix && !iz && moveV.lengthSq() < 1e-4) { moveV.set(0, 0); return; }
  _mv.set(moveV.x * dt, 0, moveV.y * dt); t.add(_mv); camera.position.add(_mv);
}
// камера сама летит к месту: так игра показывает, что изменилось. Любое нажатие мыши возвращает управление
// phi - угол камеры к вертикали: чем больше, тем ниже взгляд и тем дальше видно
const _sp = new THREE.Spherical();
ctx.flyTo = (x, z, dist, dur = 1.6, phi, spin = 0) => { controls.autoRotate = false; _sp.setFromVector3(tmp.copy(camera.position).sub(controls.target)); fly = { t: 0, auto: true, dur, phi, phi0: _sp.phi, spin, th0: _sp.theta, from: controls.target.clone(), to: new THREE.Vector3(x, Math.max(height(x, z), 0) + 0.3, z), d0: camera.position.distanceTo(controls.target), d1: dist }; };
if (SPIRIT_ON) { ctx.flyTo = () => {}; controls.autoRotate = false; controls.enablePan = false; controls.zoomToCursor = false; }   // дух: камеру ведёт дух, сама не летает
ctx.far = far;
const cult = createCult(ctx);
hooks.onReady = (r, quick) => { life.onRegionReady && life.onRegionReady(r, quick); if (!quick && r.key === 'village') ctx.flyTo(0, -2.5, 40, 3.2); if (!quick) { const a = tele ? tele.active : 0; stats.send('land.raised', { land_key: r.key, land_kind: r.kind, lands_count: landsUp(), since_prev_s: Math.round(a - landAt), active_s: Math.round(a), faith_n: ctx.faith.n }); landAt = a; } };
let landAt = 0;
ctx.stats = stats;
// направление "Дух" (spirit.js): дух ходит, собирает дань и платит пробелом. Флаг SPIRIT_ON = false - старая игра
const spirit = SPIRIT_ON ? createSpiritView(ctx, { camera, controls, siege }) : null;
ctx.spirit = spirit;
if (spirit) initMobileInput({ spirit, controls, canvas, econ });
// онбординг (пункт 12): шаги найм - земля - плотницкая - молот - дом - закат; ?showcase и ?all - без него
const folkHud = spirit ? createFolkHud({ econ, born: () => spirit.born() }) : null;   // 27.11 UI: жители, свободные, бродяги, воины (до онбординга: его надпись у края обходит плашку)
const onboard = spirit && !ALL ? createOnboard(ctx, { spirit, econ, regions, camera, siege }) : null;
// ---- наблюдение за игрой ----
// Модуль телеметрии сам считает время, простои, жесты и ошибки. Отсюда он берёт только снимок состояния игры.
tele = createTelemetry(stats, { canvas, renderer, MOBILE, life, regions, state: () => ({ lands: landsUp(), sites: life.sites.filter((st) => st.done).length, faith: ctx.faith.n, ripe: ctx.faith.ripe, hint: hintKey, cult: cult.state, path: cult.chosen,
  frame: realEma, rung, tier: tierNow, px: pixelRatio, dist: camera.position.distanceTo(controls.target), evening: ui.evening, sound: ui.sound, blur: ui.blur }) });
if (tg) tele.telegram(tg);
const fb = createFeedback(stats, () => ({ path: cult.chosen || '', lands_count: landsUp(), active_s: Math.round(tele.active) }));
// Смены состояний, о которых модули не сообщают сами: вопрос вождя, выбор пути, конец перемен, достроенные здания.
// Проще и надёжнее заметить их отсюда, чем расставлять отправку событий по всем модулям.
let cultPrev = 'idle', offerAt = 0, previews = 0, watchT = 0, watching = false; const sitesSeen = new Set();
document.querySelectorAll('.card').forEach((c) => c.addEventListener('click', () => { if (cult.state === 'asking') { previews++; stats.send('path.previewed', { path: c.dataset.path, since_offer_s: Math.round(tele.active - offerAt) }); } }));
function watchReset() { cultPrev = cult.state; sitesSeen.clear(); life.sites.forEach((st, i) => { if (st.done) sitesSeen.add(i); }); }
function watch(dt) {
  if (!watching) return;
  if (cult.state !== cultPrev) {
    const a = Math.round(tele.active);
    if (cult.state === 'asking') { offerAt = tele.active; previews = 0; stats.send('path.offered', { lands_count: landsUp(), active_s: a }); }
    else if (cult.state === 'changing') stats.send('path.chosen', { path: cult.chosen, decide_s: Math.round(tele.active - offerAt), previews_count: previews, lands_count: landsUp(), active_s: a }, true);
    else if (cult.state === 'done') stats.send('finale.reached', { path: cult.chosen, lands_count: landsUp(), active_s: a });
    cultPrev = cult.state;
  }
  watchT += dt; if (watchT > 1) { watchT = 0; life.sites.forEach((st, i) => { if (st.done && !sitesSeen.has(i)) { sitesSeen.add(i); stats.send('building.completed', { site_index: i, land_key: st.key, sites_done: sitesSeen.size, sites_total: life.sites.length, active_s: Math.round(tele.active) }); } }); }
}
// начать заново: кнопка появляется, когда подняты все земли. Первый клик спрашивает, второй перезапускает
const againBtn = $('btn-again'); let againT = 0;
againBtn.addEventListener('click', () => { if (performance.now() - againT > 3500) { againT = performance.now(); againBtn.textContent = '정말 다시 시작할까요?'; stats.send('game.restart_asked', { active_s: Math.round(tele.active) }); setTimeout(() => { againBtn.textContent = '다시 시작'; }, 3500); return; }
  // пометка о рестарте лежит в двух местах: в некоторых окнах Telegram память сессии не переживает перезагрузку страницы
  try { sessionStorage.setItem('island-restart', '1'); } catch (err) { /* нет памяти сессии */ } try { localStorage.setItem('island-restart', String(Date.now())); } catch (err) { /* нет памяти */ }
  stats.send('game.restarted', { path: cult.chosen || '', lands_count: landsUp(), active_s: Math.round(tele.active) }); stats.flush(true);
  saveOn = false; againBtn.disabled = true; siege.clearSave(); if (onboard) onboard.wipe(); wipeFresh(); save.clear(() => location.reload()); });
// экран "Костёр потушен" (siege.js): начать заново без второго вопроса
ctx.restartGame = () => { saveOn = false; siege.clearSave(); if (onboard) onboard.wipe(); wipeFresh(); try { localStorage.setItem('island-restart', String(Date.now())); } catch (err) { /* нет памяти */ } save.clear(() => location.reload()); };
hooks.onRiseStart = (r) => { life.onRiseStart && life.onRiseStart(r); };
const hintEl = $('hint'), faithEl = $('faith'), faithN = $('faith-n'), faithBar = $('faith-bar'); let hintKey = '';
function hud() { // подсказка и счётчик веры
  const F = ctx.faith, left = regions.regs.filter((r) => r.state === 0 && !regions.off(r)).length, can = regions.regs.some((r) => regions.available(r));   // ревью: выключенные земли (Отмель при SHOAL_ON = false) в left не считаются
  faithN.textContent = SPIRIT_ON ? F.n + '/' + SPIRIT.wallet : F.n; faithBar.style.width = (F.ripe >= F.max && !(SPIRIT_ON && ALTAR_FAITH) ? 100 : F.frac * 100).toFixed(1) + '%';   // П8 (6): полный алтарь - не полоска тотема
  let key = cult.state !== 'idle' || left === 0 ? 'none' : F.ripe > 0 ? 'ripe' : F.n > 0 && can ? 'go' : F.total === 0 ? 'first' : 'wait';
  if (spirit) key = !spirit.born() ? 'pray' : onboard && onboard.active() ? 'onb' : regions.byKey.village.state === 0 ? 'go' : F.ripe > 0 ? 'ripe' : onboard ? 'none' : 'wait';   // дух: свои подсказки; шаг онбординга - надпись у места, вверху пусто; после онбординга не навязываем
  if (key === hintKey) return; hintKey = key; hintEl.classList.toggle('done', key === 'none'); hintEl.classList.toggle('go', key === 'go' || key === 'ripe');
  if (SPIRIT_ON) { hintEl.classList.toggle('done', key === 'none' || key === 'onb'); hintEl.textContent = key === 'pray' ? '사람들이 우상 앞에서 기도하고 있어요...' : key === 'ripe' ? (ALTAR_FAITH ? '제단의 믿음 - 다가가서 받아가세요' : '토템 옆 믿음 구슬 - 다가가세요') : key === 'go' ? '영혼으로 해안의 끓는 물에 다가가 스페이스바를 누르세요' : key === 'first' ? 'WASD - 이동, Shift - 달리기, 스페이스 - 점 던지기, 장소에서 길게 누르기 - 지불, 휠과 +/- - 확대' : '영혼이 건물에서 공물을 모아 스페이스로 씁니다'; return; }
  hintEl.textContent = key === 'ripe' ? '믿음 점이 준비됐어요: 토템 옆 빛나는 구슬을 누르세요' : key === 'go' ? '믿음 점이 있어요: 바다의 끓는 물을 누르세요' : key === 'first' ? '부족이 토템 앞에서 기도 중입니다. 곧 믿음 점이 생겨요' : '부족이 새 땅을 위해 믿음을 모으고 있어요';
}
hooks.onRising = (r, k, dt) => { shake = Math.sin(k * Math.PI) * 0.05; life.onRising && life.onRising(r, k, dt); };
hooks.onLand = (r) => { shake = 0; life.onLand && life.onLand(r); };
let shake = 0;

// ---------- размер и постобработка ----------
// Сглаживание краёв. На компьютере двукратное (было 4: на маке оно стоило 22 мс из 126, двукратное - примерно половину),
// если кадр совсем медленный, подстройка выключает его (deskq.js). В проверочном режиме нет. На телефоне выключено:
// замер на Mali-G57 показал, что оно стоит 11 мс из 36, а плотность картинки поднять дешевле и результат чётче.
// Адрес с ?aa=0, ?aa=2 или ?aa=4 задаёт его жёстко.
const AAFORCE = /[?&]aa=([024])/.exec(location.search);
const aaOk = renderer.capabilities.maxSamples >= 4 && (renderer.extensions.has('EXT_color_buffer_half_float') || renderer.extensions.has('EXT_color_buffer_float'));
const AA = AAFORCE ? (aaOk ? +AAFORCE[1] : 0) : TEST || MOBILE ? 0 : 2;
const post = createPost(renderer, camera, AA);
if (MOBILE || AAFORCE) setLeafCoverage(AA > 0);
// ---- уровни качества ----
// Компьютер: всё в полную силу. Телефон идёт по лестнице: [плотность картинки, уровень эффектов].
// Игра сама спускается, если кадров мало, и поднимается, если запас есть. Адрес с ?q=0, ?q=1 или ?q=2 задаёт уровень эффектов жёстко.
const QFORCE = /[?&]q=([012])/.exec(location.search), DPR = window.devicePixelRatio || 1;
// Сначала растёт чёткость, и только на самом верху добавляются эффекты: мутная картинка раздражает сильнее, чем их отсутствие.
const LADDER = [[1.0, 0], [1.25, 0], [1.5, 0], [1.75, 0], [2.0, 0], [2.0, 1]];
let tierNow = -1, shadowEvery = 2, grassK = 1, rung = -1, rungTop = LADDER.length - 1, slowT = 0, upAt = -99, emaBeforeUp = 16, lodNow = 1;
function applyTier(q) {
  if (q === tierNow) return; tierNow = q; post.setTier(q); water.setQuality(q);
  const size = TEST ? 1024 : PERF.shadowFit ? (q === 2 ? 2048 : 1024) : q === 0 ? 1024 : q === 1 ? 2048 : 4096;   // PERF.shadowFit: охват по кадру - карта меньше
  if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  shadowEvery = q === 0 ? 3 : 2; grassK = q === 0 ? 0.45 : 1; lodNow = -1; // на слабом телефоне тени обновляются реже и травы вдвое меньше
}
function setRung(n) { rung = Math.max(0, Math.min(LADDER.length - 1, n)); pixelRatio = Math.min(LADDER[rung][0], Math.max(1, DPR)); applyTier(QFORCE ? +QFORCE[1] : LADDER[rung][1]); try { localStorage.setItem('island-q2', JSON.stringify({ r: rung, top: rungTop, t: Date.now() })); } catch (err) { /* нет памяти */ } }
let W = 2, H = 2, outNow = 0, outW = 0, outH = 0;
const dyn = PERF.dynRes && !TEST ? createDynRes(MOBILE ? 35 : 20) : null;   // оптимизация 27.11, шаг 4: только по ?dynres (perf.js)
function resize() {
  const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
  // На телефоне размер самого холста от ступени качества не зависит: меняется только внутренняя картинка, а итог растягивается на холст.
  // Иначе при каждой смене ступени холст очищался, и экран на миг чернел.
  // На компьютере так же: холст всегда в плотности CANVAS_PR, а подстройка под скорость меняет только внутреннюю картинку.
  // Раньше здесь стояла сама pixelRatio, и каждый её шаг вниз (первые секунды, пока грузятся модели и кадры медленные)
  // менял ширину холста уже после отрисовки кадра: холст стирался, и на экран уходил пустой, чёрный кадр.
  // Холст поэтому часто плотнее внутренней картинки (экран x2: холст 1.5, картинка до 0.7). Постобработка (post.js)
  // считает всё во внутреннем размере и только растягивает готовый кадр на холст, так что плотный холст почти ничего не стоит.
  const out = rung >= 0 ? Math.min(Math.max(1, DPR), Math.max(1.5, pixelRatio)) : CANVAS_PR;
  if (out !== outNow || w !== outW || h !== outH) { outNow = out; outW = w; outH = h; renderer.setPixelRatio(out); renderer.setSize(w, h, false); }
  const dk = dyn ? dyn.k : 1;   // оптимизация 27.11, шаг 4 (?dynres): ступень динамического разрешения
  W = Math.max(8, Math.floor(w * pixelRatio * dk)); H = Math.max(8, Math.floor(h * pixelRatio * dk));
  post.resize(W, H);
  camera.aspect = W / H; camera.updateProjectionMatrix();
  pScale.value = H / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
}
if (MOBILE && !TEST) { let r0 = 2; try { const q = JSON.parse(localStorage.getItem('island-q2') || 'null'); if (q && typeof q === 'object') { r0 = q.r | 0; if (Date.now() - q.t < 864e5 && q.top >= 0) rungTop = Math.min(rungTop, q.top | 0); } } catch (err) { /* нет памяти */ } setRung(Math.min(r0, rungTop)); } // начинаем с уровня, на котором телефон остановился в прошлый раз
else applyTier(QFORCE ? +QFORCE[1] : 2);
window.addEventListener('resize', resize); resize();

// ---------- кадр ----------
let last = performance.now(), time = 0, frames = 0;
// разрешение подстраивается под скорость: медленно - снижаем, стало легко - пробуем вернуть.
// Телефон - лестница LADDER (ниже), компьютер - deskq.js: плотность, на нижнем пределе реже трава и без сглаживания
const desk = !MOBILE && !TEST ? createDeskQ(CANVAS_PR, !!AAFORCE) : null;
let ema = 16, cool = 3, okT = 0;
const perfEl = document.getElementById('perf'); let perfOn = false, perfT = 0, fpsN = 0, fpsT = 0, fps = 0, realEma = 16, simEma = 0, drawEma = 0;
// ---- замер на устройстве ----
// Отвечает на вопрос "что именно тормозит": по очереди выключает части картинки и смотрит, насколько ускорился кадр.
// Запуск: включить счётчик (клавиша P или пять касаний по заголовку) и нажать на него.
const BENCH = { on: false, done: false, nosim: false, nopost: false, noshadow: false, notilt: false, sim: 0, draw: 0 };   // notilt - 27.11 perf2
async function runBench() {
  if (BENCH.on) return; BENCH.on = true; BENCH.done = false;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), rows = [];
  const cats = { grass: [], leaf: [], inst: [], skin: [], small: [] };
  scene.traverse((o) => { if (!o.isMesh || o === water.mesh || o === sky.mesh) return; const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3;
    if (o.isSkinnedMesh) cats.skin.push(o); else if (o.isInstancedMesh) (g.attributes.aSag ? cats.grass : o.customDepthMaterial || o.userData.leaf ? cats.leaf : cats.inst).push(o); else if (n < 60000) cats.small.push(o); });
  const hide = (list) => { const was = list.map((o) => o.visible); list.forEach((o) => { o.visible = false; }); return () => list.forEach((o, i) => { o.visible = was[i]; }); };
  // 27.11 perf2: строки, которые меняют только видимость, uniform или пропускают проход (шейдеры не пересобираются), - сначала.
  // "틸트시프트 없음" - размытие 0 тем же шейдером, проходы размытия не идут; "с травой-старой" (PERF.grassOp) - участки травы
  // на прежнем материале, он собран на загрузке (veg.js alt). Строки, после которых шейдеры пересобираются ("пустая сцена"
  // прячет и огни - если в кадре останется что-то освещённое, его шейдер соберётся заново под другое число огней; "без эффектов"
  // рисует сразу на экран - другой вывод цвета, пересобираются все), - строго в конце. Если за строку собрались новые шейдеры,
  // у неё пометка [+N шейдеров]: её цифры недостоверны (так бывает и у "плотность x2", когда картинка сравнялась с холстом -
  // итоговый проход идёт прямо на экран)
  const steps = [['기본값', () => () => {}], ['그림자 이동 없음', () => { BENCH.noshadow = true; return () => { BENCH.noshadow = false; }; }],
    ['풀 없음', () => hide(cats.grass)], ...(grass.alt ? [[grass.alt.label, () => { grass.alt.use(true); return () => grass.alt.use(false); }]] : []),
    ['틸트시프트 없음', () => { BENCH.notilt = true; return () => { BENCH.notilt = false; }; }],
    ['잎 없음', () => hide(cats.leaf)], ['줄기와 바위 없음', () => hide(cats.inst)], ['바다 없음', () => hide([water.mesh])], ['사람과 짐승 없음', () => hide(cats.skin)],
    ['건물과 소품 없음', () => hide(cats.small)], ['생활 계산 없음', () => { BENCH.nosim = true; return () => { BENCH.nosim = false; }; }], ['하늘 없음', () => hide([sky.mesh])],
    ['가장자리 매끄럼 없음', () => { const n = post.samples; post.setSamples(0); return () => post.setSamples(n); }],
    ...[1.5, 2].map((k) => ['화면 밀도 x' + k + ' (현재 대비)', () => { const pr = pixelRatio; pixelRatio = pr * k; resize(); return () => { pixelRatio = pr; resize(); }; }]),
    ['빈 장면 (불빛 숨김)', () => hide([world])],
    ['효과 없음 (마지막: 이후 셰이더 재조립)', () => { BENCH.nopost = true; return () => { BENCH.nopost = false; }; }]];
  for (let i = 0; i < steps.length; i++) {
    perfEl.textContent = '측정 ' + (i + 1) + '/' + steps.length + ': ' + steps[i][0] + '...';
    const progs0 = new Set(renderer.info.programs);   // 27.11 perf2: собрались ли за строку новые шейдеры
    const undo = steps[i][1](); const f0 = frames; await sleep(1000); for (let w = 0; w < 40 && frames - f0 < 6; w++) await sleep(200);
    const f1 = frames, t1 = performance.now(); BENCH.sim = 0; BENCH.draw = 0; await sleep(2400);
    const n = Math.max(1, frames - f1), ms = (performance.now() - t1) / n, fresh = renderer.info.programs.filter((p) => !progs0.has(p)).length;
    rows.push([steps[i][0] + (fresh ? ' [+' + fresh + ' 셰이더]' : ''), ms, BENCH.sim / n, BENCH.draw / n, renderer.info.render.calls, renderer.info.render.triangles]); undo();
  }
  let gpu = '?'; try { const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); } catch (err) { /* не дали узнать */ }
  const txt = ['측정 ' + W + 'x' + H + ' x' + pixelRatio.toFixed(2) + ' (캔버스 x' + outNow.toFixed(2) + ') 효과 ' + tierNow + (rung >= 0 ? ' 단계 ' + rung : '') + ' 매끄럼 ' + post.samples + ' 풀 ' + grassK.toFixed(2) + (desk ? ' 상한 x' + desk.S.top.toFixed(2) : ''), '그래픽카드: ' + gpu, '화면 x' + DPR + ', 코어 ' + (navigator.hardwareConcurrency || '?') + ', 메모리 ' + (navigator.deviceMemory || '?') + ' GB', '프레임 ms | 계산 | 렌더 | 호출 | 천 삼각형',
    ...rows.map((r) => r[0] + ': ' + r[1].toFixed(0) + ' | ' + r[2].toFixed(1) + ' | ' + r[3].toFixed(1) + ' | ' + r[4] + ' | ' + Math.round(r[5] / 1000))].join('\n');
  perfEl.textContent = txt + '\nГотово. Пришли снимок этого окна.'; BENCH.on = false; BENCH.done = true; window.__bench = txt;
  try { navigator.clipboard && navigator.clipboard.writeText(txt).catch(() => {}); } catch (err) { /* буфер недоступен */ }
}
if (perfEl) perfEl.addEventListener('pointerdown', (e) => { e.stopPropagation(); if (BENCH.done) { BENCH.done = false; return; } runBench(); });
window.addEventListener('keydown', (e) => { const k = e.key.toLowerCase(); if ((k === 'p' || k === 'з') && !e.metaKey && !e.ctrlKey && !typing(e) && perfEl) { perfOn = !perfOn; perfEl.hidden = !perfOn; } });
// на телефоне клавиш нет: счётчик кадров включается пятью быстрыми касаниями по заголовку
{ let taps = 0, tapT = 0; const tp = document.querySelector('.title'); if (tp && perfEl) tp.addEventListener('pointerdown', () => { const now = performance.now(); taps = now - tapT < 450 ? taps + 1 : 1; tapT = now; if (taps >= 5) { taps = 0; perfOn = !perfOn; perfEl.hidden = !perfOn; } }); }
// ?fps (бриф оптимизации 27.11): маленький счётчик в углу - кадров в секунду, время кадра, вызовы отрисовки, треугольники
// и размер карты теней. Только по параметру адреса; на игру не влияет. Сравнение версий: ?perf=0&fps против ?fps
const fpsEl = FPS_ON ? document.createElement('div') : null; let fpsAcc = 0, fpsCnt = 0, fpsMax = 0;
if (fpsEl) { fpsEl.style.cssText = 'position:fixed;right:6px;top:6px;z-index:70;padding:2px 6px;border-radius:5px;background:rgba(0,0,0,.55);color:#e8f0d8;font:11px/1.35 ui-monospace,monospace;pointer-events:none;white-space:pre'; document.body.appendChild(fpsEl); }
function fpsTick(ms) {
  if (ms > 0 && ms < 5000) { fpsAcc += ms; fpsCnt++; fpsMax = Math.max(fpsMax, ms); }
  if (fpsAcc < 500) return;
  const r = renderer.info.render, avg = fpsAcc / fpsCnt;
  fpsEl.textContent = (1000 / avg).toFixed(0) + ' fps  ' + avg.toFixed(1) + ' ms (max ' + fpsMax.toFixed(0) + ')\n' + r.calls + ' calls  ' + (r.triangles / 1e3).toFixed(0) + 'k tris\nshadow ' + sun.shadow.mapSize.x + '  x' + pixelRatio.toFixed(2) + (dyn ? ' dyn ' + dyn.k : '') + '  ' + W + 'x' + H + (PERF.shadowFit || PERF.grassTiles || PERF.treeLod ? '  perf' : '  perf=0');
  fpsAcc = 0; fpsCnt = 0; fpsMax = 0;
}
let nightMus = 0;   // П4 (тест руками 6): 0 - дневная музыка, 1 - ночная
function tick(dt) {
  time += dt;
  windU.uTime.value = time; water.U.uTime.value = time; sky.U.uTime.value = time;
  // П2 (тест руками 6): пока идёт онбординг до дома включительно, день стоит (onboard.js holdDay) - солнце на циферблате
  // не двигается, ночь не наступает. Держим только дневную фазу: закат и ночь, поставленные проверкой, идут как обычно
  const holdDay = !!(onboard && onboard.holdDay && onboard.holdDay()) && dayT < DAY_S - 1;
  if (CYCLE && !holdDay) { dayT += dt; if (dayT >= CYCLE_S) dayT -= CYCLE_S; }
  { const ph = phaseOf(dayT); if (ph !== ui.phase) setPhase(ph, false, false); }
  dial.update(dayT);   // полуциферблат дня и ночи (поправка 3.6): только показ
  // свет идёт за часами с небольшим запаздыванием: на рассвете (ночь сразу сменяется днём) переход занимает секунды четыре
  const [eT, nT] = lightAt(dayT), lk = 1 - Math.pow(0.03, dt / 4);
  ui.eveK = lerp(ui.eveK, eT, lk); ui.nightK = lerp(ui.nightK, nT, lk);
  ui.tiltK = lerp(ui.tiltK, ui.tilt ? 1 : 0, 1 - Math.pow(0.002, dt));
  const e = ui.eveK, n = ui.nightK;
  // карта отражений меняется посреди перехода, там же её сила проседает, чтобы смена не была заметна
  scene.environment = n > 0.5 ? sky.envNight : e < 0.5 ? sky.envDay : sky.envDusk;
  scene.environmentIntensity = (n > 0.02 ? lerp(0.5, 0.4, n) * (0.35 + 0.65 * Math.abs(n - 0.5) * 2) : lerp(0.62, 0.5, e) * (0.35 + 0.65 * Math.abs(e - 0.5) * 2));
  // В7: на рассвете низкое солнце встаёт на востоке - направление заката зеркально по x (вторая половина ночи и утро)
  const east = DAWN_S > 0 && (dayT >= DAY_S + DUSK_S + NIGHT_S / 2 || dayT < DAY_S / 3) ? 1 : 0;
  sky.set(e, n, east); dawnDir.copy(duskDir); if (east) dawnDir.x = -dawnDir.x;
  lightDir.copy(sky.day.dir).lerp(dawnDir, e).normalize().lerp(moonDir, n).normalize();
  sun.position.copy(islandCenter).addScaledVector(lightDir, 75);
  // Тест руками 3, п.16 (исполнитель В): ночь светлее, чтобы чудиков было видно и вдали от костра. Луна 0.42 -> 0.78,
  // небо 0.2 -> 0.4, отражения 0.32 -> 0.4. Ночь остаётся ночью: холодный синий свет, костёр и факелы - самые яркие пятна
  sun.intensity = lerp(lerp(3.3, 1.9, e), 0.78, n); sun.color.lerpColors(sunDay, sunEve, e).lerp(sunNight, n);
  hemi.intensity = lerp(lerp(0.5, 0.42, e), 0.4, n); hemi.color.lerpColors(hemiSkyDay, hemiSkyEve, e).lerp(hemiSkyNight, n); hemi.groundColor.lerpColors(hemiGrDay, hemiGrEve, e).lerp(hemiGrNight, n);
  // туман - цвет неба у горизонта; ночью ближе к верху неба, чтобы дальнее море уходило в темноту, а не в оранжевую полосу
  fogTmp.copy(sky.U.uHor.value).lerp(sky.U.uTop.value, e * 0.55 * (1 - n) + n * 0.35); scene.fog.color.copy(fogTmp);
  water.U.uFogCol.value.copy(fogTmp); water.U.uAmb.value.lerpColors(ambDay, ambEve, e).lerp(ambNight, n);
  mountain.glow.intensity = e * 4;
  // раунд 4, п. 4: чудики светились "как духи" - контур в 3 раза слабее (RIM_K), ночью видно только силуэт. RIM_K = 1 - как было
  if (ctx.chudikRim) ctx.chudikRim.value = Math.max(n, e * 0.35) * RIM_K;   // п.16: контур чудиков светится ночью (siege.js withRim)
  setWindowGlow(Math.max(n, smooth01((e - 0.45) / 0.55) * 0.6));
  torches.update(dt, time, Math.max(n, smooth01((e - 0.3) / 0.7) * 0.7));   // п.24: окна жилых домов светятся с заката (village.js)
  regions.update(dt, time, e);
  listener.x = controls.target.x; listener.z = controls.target.z; listener.dist = camera.position.distanceTo(controls.target);
  life.update(dt, time, e);
  // П4 (тест руками 6): ночная тема музыки - с закатом плавно (около 3 с), на рассвете обратно
  nightMus += ((ui.phase !== 'day' ? 1 : 0) - nightMus) * (1 - Math.exp(-dt / 3)); if (life.audio.setNight) life.audio.setNight(nightMus);
  siege.update(dt, ui.phase === 'night');
  econ.update(dt);
  if (spirit) spirit.update(dt);
  if (onboard) onboard.update(dt);
  if (folkHud) folkHud.update(dt);   // 27.11 UI: числа раз в 0.5 с
  cult.update(dt, time, e);
  watch(dt);
  far.update(dt, time);
  for (let i = 0; i < levels.length; i++) windU.uLevel.value[i] = levels[i];
  forest.settle(levels); stones.settle(levels);
  hud();
  if (saveOn) { saveT += dt; if (saveT > 2) { saveT = 0; save.write(snapshot()); } }
  if (fly) {
    fly.t = Math.min(1, fly.t + dt / (fly.dur || 0.9)); let k = fly.auto ? fly.t * fly.t * (3 - 2 * fly.t) : 1 - Math.pow(1 - fly.t, 3);
    // облёт по кругу: камера за первые секунды встаёт на место, а дальше только едет вокруг острова
    const kSpin = fly.t * fly.t * (3 - 2 * fly.t); if (fly.spin) { const u = Math.min(1, fly.t * fly.dur / 3.2); k = u * u * (3 - 2 * u); }
    const want = tmp.copy(fly.from).lerp(fly.to, k), delta = want.sub(controls.target);
    controls.target.add(delta); camera.position.add(delta);
    const d = lerp(fly.d0, fly.d1, k), off = camera.position.clone().sub(controls.target); off.setLength(d);
    if (fly.phi !== undefined) { _sp.setFromVector3(off); _sp.phi = lerp(fly.phi0, fly.phi, k); _sp.radius = d; if (fly.spin) _sp.theta = fly.th0 + fly.spin * kSpin; off.setFromSpherical(_sp); }
    camera.position.copy(controls.target).add(off);
    if (fly.t >= 1) { if (fly.spin) stats.send('finale.tour_watched', { active_s: Math.round(tele.active) }); fly = null; }
  }
}
// Тилт-шифт от высоты камеры: у самой земли размытие сильное, как у макросъёмки игрушечной деревни,
// с высоты обзора острова почти пропадает, иначе весь остров тонет в мути. Ползунок "Размытие" умножает поверх.
// Высота - над точкой, куда смотрим: 4 и ниже - 1.25, 16 (старт игры) - около 1, 32 (весь остров) - 0.25, от 42 - 0.05.
const blurAt = (h) => lerp(1.25, 0.05, smooth01((h - 4) / 38));
// режим духа (правка Лёши 26.11 12:11, п. 6) - наоборот: чем выше камера, тем сильнее размытие. Ступень "близко" (12) - 20%,
// "карта" (78) - 100% (1.0 - сила blurAt на средней высоте); между ними - по расстоянию. Ползунок "Размытие" умножает поверх
// Тест руками 3, пункт 21: "размытие выключено изначально" - ползунок стоял на 100%, но на ступени игры (15) эта кривая давала
// 0.24 от силы, кадр выглядел резким. Теперь: 12 (полное приближение) - 0.3, 15 (старт игры) - 0.75, 78 (карта) - 1.15.
// Флаг BLUR_V1 = true - прежняя кривая.
const BLUR_V1 = false;
const RIM_K = 0.33;
// Раунд 4, п. 3: при полном отдалении (78) - 100%, при полном приближении (12) - 10%, между ними - линейно по высоте камеры
// над точкой обзора (h); ползунок "Сила" (ui.blur) умножает всю кривую (post.js: uMaxBlur = tilt * blur).
// Высоты ступеней с наклоном камеры spirit.js (phiOf): 12 -> h 6.5, 15 -> 9.3, 78 -> 55.4. BLUR_V2 = false - кривая п. 21 (0.3/0.75/1.15)
const BLUR_V2 = true, BLUR_H = [12 * Math.cos(1.0), 78 * Math.cos(0.78)];
const spiritBlurV2L = (h) => lerp(0.1, 1.0, clamp((h - BLUR_H[0]) / (BLUR_H[1] - BLUR_H[0]), 0, 1));
// Тест руками 7, П2: "нет разницы между зум ин и зум аут" - по линейной кривой на ступени игры (15, h 9.3) было 15%, глазом не
// видно. Кривая с подъёмом раньше (степень < 1): вплотную (12) - 10%, ступень игры (15) - BLUR_GAME (взял пока: 50%), весь
// остров (78) - 100%. Степень считается из этих трёх точек. BLUR_V3 = false - линейная кривая раунда 4
const BLUR_V3 = true, BLUR_GAME = 0.5, BLUR_HG = 15 * Math.cos(0.9);
const BLUR_P = Math.log((BLUR_GAME - 0.1) / 0.9) / Math.log((BLUR_HG - BLUR_H[0]) / (BLUR_H[1] - BLUR_H[0]));
const spiritBlurV2 = (h) => (BLUR_V3 ? 0.1 + 0.9 * Math.pow(clamp((h - BLUR_H[0]) / (BLUR_H[1] - BLUR_H[0]), 0, 1), BLUR_P) : spiritBlurV2L(h));
const spiritBlur = (d) => (BLUR_V2 ? spiritBlurV2(camera.position.y - controls.target.y) : BLUR_V1 ? lerp(0.2, 1.0, clamp((d - 12) / (78 - 12), 0, 1))
  : d <= 15 ? lerp(0.3, 0.75, clamp((d - 12) / 3, 0, 1)) : lerp(0.75, 1.15, clamp((d - 15) / (78 - 15), 0, 1)));
// отрисовка кадра без шага жизни: её же зовёт экран загрузки, чтобы шейдеры и тени собрались до показа острова
let probeShadow = null;
function draw(warm, dt = 1 / 60) {
  controls.dampingFactor = 1 - Math.pow(1 - DAMP60, dt * 60);
  controls.update(dt); keepTarget(dt);   // с dt и автоповорот идёт с постоянной скоростью в секунду, а не в кадр
  if (shake > 0) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; }
  sky.mesh.position.copy(camera.position);
  const camDist = camera.position.distanceTo(controls.target);
  // с высоты рисуем не каждый пучок травы
  if (PERF.grassTiles || PERF.treeLod) { const tl = TILT.focus.value, tk = ui.tiltK * ui.blur * (MOBILE ? 0.5 : 1), bl = SPIRIT_ON ? spiritBlur(camDist) : blurAt(camera.position.y - controls.target.y); tl[0] = camDist; tl[1] = camDist * 0.035; tl[2] = camDist * 0.17; tl[3] = 13 * (H / 900) * tk * bl; TILT.cen.value[2] = PERF.sharp ? 1 : 0; }   // тилт-шифт кадра - как в post.render ниже (cen - резкая середина, шаг 5)
  if (PERF.treeLod) forest.update(camera);   // оптимизация 27.11, шаг 3: какие деревья в кадре и какой моделью (veg.js)
  if (PERF.grassTiles) grass.update(camera, grassK, H);   // оптимизация 27.11, шаг 2: доля травы по расстоянию каждого пучка (veg.js); 27.11 perf2: H - для простого пучка вдали (PERF.grassOp)
  else { const lod = camDist < 26 ? 1 : camDist > 70 ? 0.5 : 1 - (camDist - 26) / 88; if (Math.abs(lod - lodNow) > 0.04) { lodNow = lod; grass.setLod(lod * grassK); } }
  renderer.shadowMap.needsUpdate = probeShadow !== null ? probeShadow : warm || (!BENCH.noshadow && (TEST || frames % shadowEvery === 0));   // probeShadow - только замер (__dbg.probe)
  if (shadowFit) { shadowFit.fit(lightDir); if (warm) shadowFit.invalidate(); }
  renderer.info.reset();
  if (BENCH.nopost) { renderer.setRenderTarget(null); renderer.render(scene, camera); return; }
  // На телефоне размытие вдвое мягче: экран маленький, картинка грубее, и полная сила тилт-шифта превращала её в кашу.
  // Ночь не высветляем выдержкой: она должна быть тёмной. Закат чуть ярче дня, чтобы тёплые цвета не грязнели.
  post.render(scene, { time, focus: camDist, tilt: ui.tiltK * ui.blur * (MOBILE ? 0.5 : 1), blur: SPIRIT_ON ? spiritBlur(camDist) : blurAt(camera.position.y - controls.target.y), cloud: 1 - ui.eveK, exposure: lerp(lerp(1.0, 1.12, ui.eveK), 1.06, ui.nightK), center: PERF.sharp, noTilt: BENCH.notilt });   // noTilt - 27.11 perf2, строка ЗАМЕРа
}
function frame(ts) {
  requestAnimationFrame(frame);
  // Время кадра берём из отметки, которую браузер передаёт в requestAnimationFrame: она привязана к смене кадров на экране.
  // performance.now() в начале функции дрожит на несколько мс от загрузки страницы, и шаг движения выходил неровным.
  const t0 = performance.now(), now = ts > 0 ? ts : t0;
  if (window.__dbg.pause) { last = now; return; }
  const realMs = Math.max(0, now - last), dt = Math.min(realMs / 1000, 0.1); last = now;
  // настоящее время кадра, без потолка: по нему счётчик не врёт на медленном телефоне.
  // Разрыв дольше секунды - это не кадр, а пауза (страницу сворачивали): в среднее он не идёт, иначе статистика показывает 200 мс там, где было 34
  if (realMs < 1000) realEma += (realMs - realEma) * 0.08;
  if (!BENCH.nosim) tick(dt); else { time += dt; windU.uTime.value = time; water.U.uTime.value = time; }
  tele.tick(Math.min(realMs / 1000, 1), hintKey); fb.update(Math.min(realMs / 1000, 1), cult.state === 'done', !!fly || !$('cult').hidden || !blurBox.hidden);
  const tSim = performance.now();
  if (spirit) spirit.follow(dt); else moveKeys(dt);
  draw(false, dt);
  frames++;
  if (PERF.sharp && frames % 240 === 1) applyAniso(scene, Math.min(8, renderer.capabilities.getMaxAnisotropy()));   // шаг 5: чёткость текстур под углом (perf.js)
  if (frames === 1) window.__ready = true;   // первый кадр после старта игры нарисован: по этому флагу проверки (shot.mjs) делают снимки
  { const tEnd = performance.now(); simEma += (tSim - t0 - simEma) * 0.08; drawEma += (tEnd - tSim - drawEma) * 0.08; BENCH.sim += tSim - t0; BENCH.draw += tEnd - tSim; }
  const ms = dt * 1000; ema += (ms - ema) * 0.06; cool -= dt; fpsN++; fpsT += dt; if (fpsT >= 0.5) { fps = fpsN / fpsT; fpsN = 0; fpsT = 0; }
  if (BENCH.on || window.__dbg.hold) { /* во время замера (и в проверках с __dbg.hold) качество не трогаем */ }
  else if (dyn && frames > 30 && document.visibilityState === 'visible' && dyn.step(ema, Math.min(realMs / 1000, 0.25))) resize();   // шаг 4 (?dynres): сначала быстрые мелкие ступени разрешения; прежняя подстройка - ниже, когда они кончились
  else if (dyn && !dyn.floor) { /* динамическое разрешение ещё не на нижней ступени: прежнюю подстройку не зовём */ }
  else if (rung >= 0 && frames > 90 && cool <= 0 && document.visibilityState === 'visible') {
    // Телефон: цель - ровные 30 кадров и как можно более чёткая картинка. Кадр дольше 35 мс - ступень вниз.
    // Есть запас - пробуем ступень вверх. Откатываемся, если стало медленно или если телефон держал 60 кадров и потерял их.
    if (upAt > 0 && time - upAt < 9 && (ema > 35 || (emaBeforeUp < 19 && ema > 23))) { rungTop = rung - 1; setRung(rung - 1); resize(); cool = 2.5; slowT = 0; okT = 0; upAt = -99; }
    else if (ema > 35 && rung > 0) { okT = 0; slowT += dt; if (slowT > 1.2) { setRung(rung - 1); resize(); cool = 2.5; slowT = 0; } }
    else if (ema < 29 && rung < rungTop) { slowT = 0; okT += dt; if (okT > 7) { emaBeforeUp = ema; setRung(rung + 1); resize(); upAt = time; cool = 3; okT = 0; } }
    else { slowT = 0; okT = 0; }
  } else if (desk && document.visibilityState === 'visible') {
    // Компьютер. Часы подстройки - реальные секунды, а не шаг игры (он не больше 0.1 с): при кадре 126 мс иначе всё шло бы на 20% медленнее.
    // Раньше подстройка ждала 90 кадров - при 8 к/с это 11 с; теперь первая пауза 2.5 с, сглаженное время кадра за неё набирается.
    const act = desk.step(ema, Math.min(realMs / 1000, 0.25), post.samples > 0);
    if (act === 'pr') { pixelRatio = desk.pr; resize(); }
    else if (act === 'grass') { grassK = desk.grassK; lodNow = -1; }   // только число рисуемых пучков (veg.js setLod), геометрия та же
    else if (act === 'aa') post.setSamples(0);   // буфер кадра пересоздаётся один раз; мягкие края листьев без сглаживания работают как обычный срез по прозрачности
  }
  if (fpsEl) fpsTick(realMs);
  if (perfOn && !BENCH.on && !BENCH.done) { perfT -= dt; if (perfT <= 0) { perfT = 0.5; perfEl.textContent = (1000 / realEma).toFixed(1) + ' fps, 프레임 ' + realEma.toFixed(0) + ' ms (계산 ' + simEma.toFixed(1) + ', 렌더 ' + drawEma.toFixed(1) + '), 호출 ' + renderer.info.render.calls + ', 삼각형 ' + (renderer.info.render.triangles / 1e6).toFixed(2) + ' 백만, x' + pixelRatio.toFixed(2) + ', 효과 ' + tierNow + (rung >= 0 ? ', 단계 ' + rung + '/' + rungTop : '') + ', ' + W + 'x' + H + ', 매끄럼 ' + post.samples + ', 풀 ' + grassK.toFixed(2) + '\nНажми сюда для замера (около минуты, не трогай экран)'; } }   // 27.11 perf2: строк замера больше - около минуты
}
// начальное состояние света и камеры; шейдеры собирает экран загрузки (prepare), когда придут модели
tick(0.016); controls.update();
if (ALL) { for (const r of regions.regs) if (r.kind === 'land') regions.instant(r.i); }
// отладка: ?shrines поднимает и святыни (замок, круг камней, древо); ?cam=x,y,z,tx,ty,tz ставит камеру
if (ALL && /[?&]shrines/.test(location.search)) { for (const r of regions.regs) if (r.kind !== 'land') regions.instant(r.i); }
{ const m = /[?&]raise=(\d)/.exec(location.search); if (m) setTimeout(() => regions.raise(+m[1]), 500); }   // отладка: поднять землю обычным путём, с анимацией
{ const m = /[?&]cam=([-\d.,]+)/.exec(location.search); if (m) { const c = m[1].split(',').map(Number); camera.position.set(c[0], c[1], c[2]); controls.target.set(c[3], c[4], c[5]); controls.update(); } }
// ---- сохранение прогресса ----
// Запоминаем немного: какие земли подняты, какие стройки закончены, сколько веры и какой путь выбран.
// При входе остров собирается в то же состояние мгновенно, без повторного показа.
let saveOn = false, saveT = 0;
const snapshot = () => ({ v: 1, lands: regions.regs.filter((r) => r.state >= 1).map((r) => r.key), sites: life.sites.map((st, i) => (st.done ? i : -1)).filter((i) => i >= 0), faith: [ctx.faith.n, ctx.faith.ripe, ctx.faith.total], path: cult.chosen || null });
function restore(s) {
  if (!s || !Array.isArray(s.lands) || !s.lands.length) return false;
  ctx.restore = { sites: new Set(s.sites || []) };
  for (const key of s.lands) { const r = regions.byKey[key]; if (r) regions.instant(r.i); }
  ctx.restore = null;
  const f = s.faith || []; ctx.faith.n = Math.max(0, f[0] | 0); ctx.faith.ripe = Math.max(0, Math.min(ctx.faith.max, f[1] | 0)); ctx.faith.total = Math.max(ctx.faith.total, f[2] | 0); ctx.faith.frac = 0;
  if (s.path && !cult.chosen) cult.choose(s.path, true);
  fly = null; if (!SPIRIT_ON) { controls.target.set(0, 0.7, -0.6); camera.position.set(-10, 33, 39); } controls.update();   // дух: камера остаётся у духа
  return true;
}
const lateSave = (s) => { if (s && Array.isArray(s.lands) && s.lands.length > regions.regs.filter((r) => r.state >= 1).length) { restore(s); watchReset(); stats.send('save.late_applied', { lands_count: landsUp(), path: cult.chosen || '', active_s: Math.round(tele.active) }); } };
// ---- экран загрузки ----
// Остров показываем, только когда всё готово: пришли модели и текстуры (assets.js считает их), собраны шейдеры
// и нарисованы первые кадры за заставкой. Иначе игрок видел бы, как жители и замок появляются по одному, а первые
// кадры замирают на сборке шейдеров. Кнопка "Играть" - первое нажатие: только после него браузер разрешает звук.
// В проверочном режиме (?lite) кнопку нажимаем сами, чтобы снимки шли без участия человека.
const loadEl = $('loading'), loadBar = $('load-bar'), loadTrack = $('load-track'), loadNote = $('load-note'), playBtn = $('btn-play');
let loadWant = 0.08, loadShown = 0.04, loadMs = 0, started = false;
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// полоса прогресса догоняет настоящую долю плавно: так скачки по крупным файлам не выглядят рывками
// П6 (тест руками 5): на заставке над названием - полуциферблат, по нему за загрузку проходят сутки: доля загрузки = доля
// суток от рассвета до конца ночи. Между настоящими шагами (сборка шейдеров долго стоит на 70%) стрелка не стоит, а
// ползёт равномерно, не дальше следующего шага; при готовности доходит до конца ночи. LOAD_DIAL = false - прежняя полоса
const LOAD_DIAL = true, loadDial = LOAD_DIAL ? createDial(document.querySelector('.load-box'), 'ld') : null;
if (loadDial) { loadDial.el.classList.add('load-dial'); loadDial.el.setAttribute('role', 'progressbar'); loadDial.el.setAttribute('aria-label', '불러오는 중'); loadDial.el.setAttribute('aria-valuemin', '0'); loadDial.el.setAttribute('aria-valuemax', '100');
  loadDial.el.parentNode.insertBefore(loadDial.el, $('load-h')); loadEl.classList.add('has-dial'); loadTrack.removeAttribute('role'); loadDial.update(0); }
let loadT0 = performance.now();
(function barLoop() {
  if (started) return;
  const now = performance.now(), dt = Math.min(0.1, (now - loadT0) / 1000); loadT0 = now;
  loadShown += (LOAD_DIAL ? Math.max(0, loadWant - loadShown) : loadWant - loadShown) * 0.12;
  if (loadDial && loadWant < 1) loadShown = Math.min(Math.max(loadShown, loadShown + dt * 0.03), Math.min(0.97, loadWant + 0.18));   // ползёт ~3% в секунду до следующего шага
  if (loadWant >= 1 && loadShown > 0.995) loadShown = 1;
  loadBar.style.width = (loadShown * 100).toFixed(1) + '%'; loadTrack.setAttribute('aria-valuenow', String(Math.round(loadShown * 100)));
  if (loadDial) { loadDial.update(loadShown * CYCLE_S * 0.9999); loadDial.el.setAttribute('aria-valuenow', String(Math.round(loadShown * 100))); }
  requestAnimationFrame(barLoop);
})();
async function prepare() {
  // 1. модели и текстуры: 10-70% полосы. Ждём не дольше 25 с: если файл завис, играем без него
  const until = performance.now() + 25000;
  while (loads.done < loads.total && performance.now() < until) { loadWant = 0.1 + 0.6 * loads.done / Math.max(1, loads.total); await sleep(50); }
  loadWant = 0.7; await sleep(0);   // обработчики загрузок (одеть жителей, поставить замок) уже отработали
  // 2. шейдеры: 70-90%. Видеокарта собирает их параллельно, страница не замирает
  loadNote.textContent = '물감을 섞는 중'; await post.precompileAsync(scene); loadWant = 0.9;
  // 3. два кадра за заставкой: собираются проходы постобработки и теней. Здесь же проверка сглаживания (post.verify),
  //    раньше она шла через 0.4 с после старта и при откате пересобирала листву уже на глазах у игрока
  loadNote.textContent = '모닥불을 피우는 중';
  for (let i = 0; i < 2; i++) { await nextFrame(); tick(0.016); draw(true); }
  if (!post.verify()) { setLeafCoverage(false); await nextFrame(); draw(true); }
  await nextFrame(); loadWant = 1; loadMs = Math.round(performance.now());
}
// старт игры. byPlayer - нажата кнопка: включаем звук в том же нажатии
function startGame(byPlayer) {
  if (started) return; started = true;
  if (byPlayer && ui.sound && life.audio) life.audio.setOn(true);
  loadBar.style.width = '100%';
  document.body.classList.add('ready'); setTimeout(() => { loadEl.hidden = true; }, 700);   // заставка гаснет за 0.6 с (стиль .ready #loading)
  saveOn = !ALL;
  // рестарт или обычный заход: пометку оставила кнопка "다시 시작" перед перезагрузкой страницы
  let restart = false; try { restart = sessionStorage.getItem('island-restart') === '1'; sessionStorage.removeItem('island-restart'); } catch (err) { /* нет памяти сессии */ }
  try { const t = +localStorage.getItem('island-restart'); if (t && Date.now() - t < 90000) restart = true; localStorage.removeItem('island-restart'); } catch (err) { /* нет памяти */ }
  watchReset(); watching = true;
  tele.start({ restart, lands_restored: restoredN, path_restored: cult.chosen || '', save_source: save.info.source, save_cloud: save.info.cloud, load_ms: loadMs });
  last = performance.now(); frame();
}
playBtn.addEventListener('click', () => startGame(true));
let restoredN = 0;
const begin = async (s) => {
  try { if (!ALL && restore(s)) restoredN = landsUp(); } catch (err) { console.error(err); }
  try { await prepare(); } catch (err) { console.error(err); }   // что бы ни случилось при подготовке, играть можно
  if (TEST) { startGame(false); return; }
  // полоса догоняет долю плавно (barLoop) и при медленных кадрах отставала: "섬이 준비됐어요" и кнопка при полосе на 60%
  // (проверка 26.11, снимок vp-01-splash). Готово - полоса полная сразу
  loadShown = 1; loadBar.style.width = '100%'; loadTrack.setAttribute('aria-valuenow', '100'); if (loadDial) { loadDial.update(CYCLE_S * 0.9999); loadDial.el.setAttribute('aria-valuenow', '100'); }
  loadNote.textContent = '섬이 준비됐어요'; playBtn.hidden = false; playBtn.focus();
};
// кадры начинаются только после того, как сохранение прочитано
(NEW ? Promise.resolve(null) : save.load(IN_TG, lateSave)).then(begin, () => begin(null));
window.__dbg = { get dayT() { return dayT; }, stats, tele, version: VERSION, get pixelRatio() { return pixelRatio; }, get size() { return [W, H, outW * outNow, outH * outNow]; }, get aa() { return post.samples; }, get grassK() { return grassK; }, get desk() { return desk && desk.S; }, hold: false,
  // для проверок: задать качество руками (плотность, сглаживание, доля травы); вместе с hold = true подстройка его не меняет
  setQuality(pr, aa, g) { if (pr) { pixelRatio = pr; resize(); } if (aa !== undefined) post.setSamples(aa); if (g) { grassK = g; lodNow = -1; } }, get rung() { return rung; }, get tier() { return tierNow; }, setRung(n) { setRung(n); resize(); }, height, scene, ui, regions, controls, camera, levels, renderer, life, cult, far, pause: false, tick, get frames() { return frames; }, get blurK() { return SPIRIT_ON ? spiritBlur(camera.position.distanceTo(controls.target)) : blurAt(camera.position.y - controls.target.y); }, moveV, held, advance(sec) { for (let t = 0; t < sec; t += 1 / 30) tick(1 / 30); },
  // для снимков: кадры рисуются, а время игры стоит (камешек в полёте, падающий чудик)
  get freeze() { return BENCH.nosim; }, set freeze(v) { BENCH.nosim = !!v; } };
// ручки частокола для проверок: построить участок, включить ночь или день, посмотреть состояние
window.__dbg.econ = econ.dbg;
window.__dbg.folk = folkHud;   // 27.11 UI: плашка жителей (counts, refresh)
window.__dbg.spot = (i) => { const u = water.U.uSpot.value[i]; return u ? [+u.x.toFixed(2), +u.y.toFixed(2), +u.z.toFixed(2)] : null; };   // П6 (тест руками 6): где бурление земли i (проверки)
window.__dbg.spirit = spirit ? spirit.dbg : null; window.__dbg.SPIRIT_ON = SPIRIT_ON; window.__dbg.onboard = onboard; window.__dbg.loadDial = loadDial;   // П6: циферблат заставки (снимки)
window.__dbg.siege = Object.assign(siege.dbg, { night: () => setPhase('night', false), day: () => setPhase('day', false), dusk: () => setPhase('dusk', false) });
// часы суток для проверок: __dbg.setTime(160) - середина заката; instant - свет сразу, без перехода
window.__dbg.setTime = (t, instant) => { dayT = clamp(t, 0, CYCLE_S - 0.01); setPhase(phaseOf(dayT), false, false); if (instant) { const [a, b] = lightAt(dayT); ui.eveK = a; ui.nightK = b; } };
// замер кадра для оптимизации (бриф 27.11, tools/perf-check.mjs): вызовы отрисовки и треугольники одного кадра -
// с полным обновлением теней (full), с обычным обновлением теней (typ: при PERF.shadowStatic - только подвижное) и без
// обновления теней (main). Теневой проход = typ - main. Плюс размер карты теней и её охват в единицах мира
window.__dbg.probe = () => {
  const r = renderer.info.render, sc = sun.shadow.camera, o = {};
  probeShadow = true; draw(true, 0); o.full = [r.calls, r.triangles];
  draw(false, 0); o.typ = [r.calls, r.triangles];
  probeShadow = false; draw(false, 0); o.main = [r.calls, r.triangles];
  probeShadow = null;
  o.map = sun.shadow.mapSize.x; o.ext = [+(sc.right - sc.left).toFixed(1), +(sc.top - sc.bottom).toFixed(1)]; o.texPerUnit = +(o.map / Math.max(o.ext[0], o.ext[1])).toFixed(1);
  o.cam = [+camera.position.distanceTo(controls.target).toFixed(1)]; o.px = [W, H]; if (shadowFit) o.fit = { ...shadowFit.stats, changes: shadowFit.cur.changes }; if (forest.lod) o.trees = { ...forest.lod.stats };
  return o;
};
// 27.11 perf2: закраска для проверок (perf.js countPixels): __dbg.px('grass') - трава, 'ground' - земля, 'all' - всё в кадре
window.__dbg.px = (kind = 'grass') => { draw(false, 0); const pick = kind === 'all' ? () => true : kind === 'ground' ? (o) => o === ground.mesh : (o) => !!(o.isInstancedMesh && o.geometry.attributes.aSag); return countPixels(THREE, renderer, scene, camera, W, H, pick); };
window.__dbg.perf = PERF; window.__dbg.dyn = dyn; window.__dbg.grass = grass; window.__dbg.forest = forest; window.__dbg.shadowFit = shadowFit;   // для tools/perf-check.mjs func
