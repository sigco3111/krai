// Проба моделей экономики (coded-eco.js) рядом с избой и крестьянином. Свет, небо и постобработка - как в игре и в lab.js.
// Параметры адреса: ?eve=1 ночь, ?post=0 без постобработки, ?tilt=0 без размытия, ?t=1.3 остановить время.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { createSky } from './sky.js';
import { createPost } from './post.js';
import { loadGLB, loadTex } from './assets.js';
import { canvasTex } from './util.js';
import { izba, chudik, tris } from './coded.js';
import { field, mill, sawmill, fishery, toolRack, tool, cargo, cargoPile, camp, lair, wheelbarrow, TOOL_KINDS, CARGO_KINDS } from './coded-eco.js';

const Q = new URLSearchParams(location.search), EVE = Q.get('eve') === '1' ? 1 : 0, POST = Q.get('post') !== '0', TILT = Q.has('tilt') ? +Q.get('tilt') : 0.6, FREEZE = Q.has('t') ? +Q.get('t') : null;
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !POST, powerPreference: 'high-performance', preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.NoToneMapping; renderer.info.autoReset = false;
const scene = new THREE.Scene(); scene.fog = new THREE.Fog(0xbfd9ee, 90, 400);
const camera = new THREE.PerspectiveCamera(26, 1, 0.5, 900);
const sky = createSky(renderer); scene.add(sky.mesh); sky.set(EVE);
scene.environment = EVE ? sky.envDusk : sky.envDay; scene.environmentIntensity = EVE ? 0.5 : 0.62;
const sun = new THREE.DirectionalLight(EVE ? 0x7d93dd : 0xfff1dd, EVE ? 0.7 : 3.3); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 150 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 4;
const dir = EVE ? new THREE.Vector3(0.35, 0.72, -0.45).normalize() : sky.day.dir; sun.position.copy(dir).multiplyScalar(60).add(new THREE.Vector3(0, 0, 6)); sun.target.position.set(0, 0, 6); scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight(EVE ? 0x2a3a68 : 0xcfe4ff, EVE ? 0x181420 : 0x7f7350, EVE ? 0.34 : 0.5));
const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 48), new THREE.MeshStandardMaterial({ color: 0x5f8f38, roughness: 1, envMapIntensity: 0.25 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
// полоса воды под омутами: проверить, как прозрачный край водоворота ложится на воду
const pond = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 2.9), new THREE.MeshStandardMaterial({ color: 0x2f7f96, roughness: 0.25, envMapIntensity: 0.8 }));
pond.rotation.x = -Math.PI / 2; pond.position.set(7.2, 0.004, 4.6); pond.receiveShadow = true; scene.add(pond);
const post = POST ? createPost(renderer, camera, 4) : null;
const controls = new OrbitControls(camera, canvas); controls.enableDamping = true;
const setCam = (p, t) => { camera.position.set(...p); controls.target.set(...t); controls.update(); };
setCam([0, 21, 34], [0, 0.3, 5.6]);

function label(text, x, z, w = 2.3) {
  const tex = canvasTex(512, 64, (g, W, H) => { g.clearRect(0, 0, W, H); g.font = '600 32px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = 'rgba(20,16,10,0.72)'; g.fillRect(0, 0, W, H); g.fillStyle = '#f6efdc'; g.fillText(text, W / 2, H / 2 + 2); }, { srgb: true, wrap: false });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 8), new THREE.MeshBasicMaterial({ map: tex, transparent: true })); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.02, z); scene.add(m); return m;
}
const counts = {}, anim = [], ready = [];
// поставить модель, посчитать треугольники, подписать
function show(name, o, x, z, { ry = 0, lz = 1.5, w = 2.3, count = true, key = null } = {}) {
  o.position.set(x, 0, z); o.rotation.y = ry; scene.add(o);
  const n = tris(o); if (key) counts[key] = n;
  label(count ? name + ' · ' + n.toLocaleString('ru') + ' тр.' : name, x, z + lz, w);
  if (o.userData.update) anim.push((t) => o.userData.update(t));
  return o;
}
function peasantAt(x, z, ry, texI, hold = null, load = null) {
  return Promise.all([loadGLB('peasant/peasant.glb'), loadTex('peasant/' + ['green', 'blue', 'brown', 'yellow'][texI] + '.jpg')]).then(([g, tex]) => {
    if (!g) return 0; const o = cloneSkinned(g.scene); o.scale.setScalar(0.52 / 1.75); const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, envMapIntensity: 0.4 });
    o.traverse((m) => { if (m.isMesh) { m.material = mat; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; } });
    o.position.set(x, 0, z); o.rotation.y = ry; scene.add(o);
    const mixer = new THREE.AnimationMixer(o), idle = g.animations.find((a) => /idle/i.test(a.name)); if (idle) mixer.clipAction(idle).play(); anim.push((t, dt) => mixer.update(dt));
    if (hold) { const m = tool(hold); m.position.set(x + 0.13, 0.27, z + 0.06); m.rotation.y = ry; scene.add(m); }   // инструмент у руки (без привязки к кости: это проба масштаба)
    if (load) { const m = cargo(load); m.position.set(x, 0.56, z); m.rotation.y = ry; scene.add(m); }
    return tris(o);
  });
}

// --- ряд 1: изба для масштаба и постройки
const Z1 = 0;
show('изба (coded.js)', izba({ seed: 3 }), -9.2, Z1, { key: 'izba' });
ready.push(peasantAt(-7.9, Z1 + 0.7, 0.3, 1));
show('мельница', mill({ seed: 2 }), -6.2, Z1, { key: 'mill' });
show('лесопилка', sawmill({ seed: 4 }), -2.9, Z1, { key: 'sawmill' });
ready.push(peasantAt(-2.8, Z1 + 1.0, 2.6, 2, 'saw'));
show('рыбацкий навес', fishery({ seed: 6 }), 0.6, Z1 + 0.3, { key: 'fishery', lz: 1.2 });
show('лагерь бродяг', camp({ seed: 1 }), 4.2, Z1, { key: 'camp' });
ready.push(peasantAt(5.5, Z1 + 0.5, -1.2, 3));
show('нора', lair({ kind: 'land', seed: 1 }), 7.6, Z1, { key: 'lairLand', lz: 1.6, w: 1.8 });
const lc = chudik({ kind: 'forest', seed: 7 }); lc.position.set(8.5, 0, Z1 + 1.1); lc.rotation.y = -0.6; scene.add(lc); anim.push((t) => lc.userData.update(t, false));
show('нора разорена', lair({ kind: 'land', seed: 2, cleared: true }), 10.4, Z1, { count: false, lz: 1.6, w: 1.8 });

// --- ряд 2: поле по стадиям и омуты на воде
const Z2 = 4.6;
[[0.12, 'всходы 0.12'], [0.5, 'рост 0.5'], [1, 'спелое 1.0']].forEach(([k, name], i) => { const f = show(i === 2 ? 'поле, ' + name : name, field({ seed: 1 + i, growth: k }), -9.0 + i * 2.9, Z2, { lz: 1.25, count: i === 2, key: i === 2 ? 'field' : null }); });
const fh = show('убрано', field({ seed: 5, growth: 1, harvested: true }), -0.3, Z2, { lz: 1.25, count: false });
ready.push(peasantAt(-1.85, Z2 + 1.0, 0.4, 0, 'scythe'));
const wb0 = show('тачка', wheelbarrow(), 1.9, Z2 + 0.3, { lz: 0.6, w: 1.4, key: 'wheelbarrow', ry: -0.6 });
{ const c = cargo('sack'); c.position.copy(new THREE.Vector3(0, wb0.userData.cargoAt.y, wb0.userData.cargoAt.z)); wb0.add(c); }
const wb1 = wheelbarrow(); wb1.position.set(2.9, 0, Z2 - 0.6); wb1.rotation.y = 0.5; scene.add(wb1); { const c = cargo('logs'); c.position.set(0, wb1.userData.cargoAt.y, wb1.userData.cargoAt.z); c.rotation.y = Math.PI / 2; wb1.add(c); }
const wb2 = wheelbarrow(); wb2.position.set(1.4, 0, Z2 - 0.7); wb2.rotation.y = 2.4; scene.add(wb2); { const c = cargo('fish'); c.position.set(0, wb2.userData.cargoAt.y, wb2.userData.cargoAt.z); wb2.add(c); }
ready.push(peasantAt(1.72, Z2 + 0.62, 2.5, 2));
show('омут', lair({ kind: 'water', seed: 1 }), 5.9, Z2, { key: 'lairWater', lz: 1.55, w: 1.8 });
const wc = chudik({ kind: 'water', seed: 5 }); wc.position.set(7.2, 0, Z2 + 0.9); scene.add(wc); anim.push((t) => wc.userData.update(t, false));
show('омут разорён', lair({ kind: 'water', seed: 2, cleared: true }), 8.5, Z2, { count: false, lz: 1.55, w: 1.8 });

// --- ряд 3: стадии стройки
const Z3 = 9.0;
[0.15, 0.45, 0.7, 0.9].forEach((p, i) => show('', mill({ progress: p, seed: 2 }), -9.6 + i * 1.75, Z3, { count: false, lz: 99 }));
label('мельница: 15%, 45%, 70%, 90%', -7.0, Z3 + 1.2, 3.2);
[0.2, 0.45, 0.7].forEach((p, i) => show('', sawmill({ progress: p, seed: 4 }), -1.2 + i * 2.6, Z3, { count: false, lz: 99 }));
label('лесопилка: 20%, 45%, 70%, 90%', 2.7, Z3 + 1.2, 3.2);
show('', sawmill({ progress: 0.9, seed: 4 }), 6.6, Z3, { count: false, lz: 99 });
[0.2, 0.45, 0.7, 0.9].forEach((p, i) => show('', fishery({ progress: p, seed: 6 }), -8.6 + i * 2.6, Z3 + 4.2, { count: false, lz: 99 }));
label('рыбацкий навес: 20%, 45%, 70%, 90%', -4.8, Z3 + 5.2, 3.4);

// --- ряд 4: стойки, инструменты, грузы
const Z4 = Z3 + 3.4;
const NAMES = { hammer: 'молот', saw: 'пила', net: 'сеть', scythe: 'коса', sling: 'рогатка' };
TOOL_KINDS.forEach((k, i) => { show(NAMES[k] + ' ×' + (4 - (i % 3)), toolRack({ kind: k, count: 4 - (i % 3) }), 1.4 + i * 1.75, Z4, { lz: 0.62, w: 1.25, count: false, key: 'rack_' + k }); counts['rack_' + k] = 0; });
TOOL_KINDS.forEach((k) => { counts['rack_' + k] = tris(toolRack({ kind: k, count: 4 })); counts['tool_' + k] = tris(tool(k)); });
const empty = show('пустая', toolRack({ kind: 'hammer', count: 0 }), 10.2, Z4, { lz: 0.62, w: 1.0, count: false });
ready.push(peasantAt(0.4, Z4 + 0.2, 0.5, 0, 'hammer'));
// инструменты и грузы россыпью, в настоящую величину
TOOL_KINDS.forEach((k, i) => { const m = tool(k); m.position.set(1.0 + i * 0.5, 0.08, Z4 + 1.9); m.rotation.x = -0.3; scene.add(m); });
label('tool(kind), как в руке', 2.0, Z4 + 2.3, 1.9);
CARGO_KINDS.forEach((k, i) => { const m = cargo(k); m.position.set(4.2 + i * 0.5, 0, Z4 + 1.9); scene.add(m); counts['cargo_' + k] = tris(m); });
label('cargo(kind)', 4.7, Z4 + 2.3, 1.4);
ready.push(peasantAt(5.9, Z4 + 1.9, 0.2, 3, null, 'logs')); ready.push(peasantAt(6.5, Z4 + 1.9, 0.2, 1, null, 'sack')); ready.push(peasantAt(7.1, Z4 + 1.9, 0.2, 2, null, 'fish'));
CARGO_KINDS.forEach((k, i) => { [6, 3, 1].forEach((n, j) => { const pl = cargoPile(k, n); pl.position.set(8.3 + j * 0.85, 0, Z4 + 1.2 + i * 0.75); scene.add(pl); if (!j) counts['pile_' + k] = tris(pl); }); });
label('cargoPile: 6, 3, 1', 9.15, Z4 + 3.3, 1.8);

const info = document.getElementById('info');
function report() { info.innerHTML = '<table>' + Object.entries(counts).map(([k, v]) => `<tr><td>${k}</td><td>${v.toLocaleString('ru')}</td></tr>`).join('') + '</table>'; }
let W = 2, H = 2;
function resize() { const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight; renderer.setPixelRatio(1); renderer.setSize(w, h, false); W = w; H = h; if (post) post.resize(W, H); camera.aspect = W / H; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
let time = FREEZE ?? 0, last = performance.now();
function frame() {
  const now = performance.now(), dt = FREEZE !== null ? 0 : Math.min(0.05, (now - last) / 1000); last = now; time += dt;
  sky.U.uTime.value = time; for (const f of anim) f(time, dt || 0.0001);
  controls.update(); renderer.info.reset();
  if (post) post.render(scene, { time, focus: camera.position.distanceTo(controls.target), tilt: TILT, cloud: 1 - EVE, exposure: EVE ? 1.2 : 1.0 }); else renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
Promise.all(ready).then(() => { report(); window.__lab = { counts, setCam, setTime(t) { time = t; }, hideInfo() { info.style.display = 'none'; }, frameTris: () => renderer.info.render.triangles }; requestAnimationFrame(() => requestAnimationFrame(() => { window.__ready = true; })); });
frame();
