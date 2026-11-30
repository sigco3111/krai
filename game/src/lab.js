// Проба: постройки и чудики кодом рядом с моделями из наборов. Свет, небо и постобработка - те же, что в игре.
// Параметры адреса: ?eve=1 ночь, ?post=0 без постобработки, ?tilt=0 без размытия, ?t=1.3 остановить время.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { createSky } from './sky.js';
import { createPost } from './post.js';
import { loadGLB, loadTex, dressModel } from './assets.js';
import { canvasTex } from './util.js';
import { stockade, stockadeArc, gate, izba, chudik, tris } from './coded.js';

const Q = new URLSearchParams(location.search), EVE = Q.get('eve') === '1' ? 1 : 0, POST = Q.get('post') !== '0', TILT = Q.has('tilt') ? +Q.get('tilt') : 0.6, FREEZE = Q.has('t') ? +Q.get('t') : null;
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !POST, powerPreference: 'high-performance', preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.NoToneMapping; renderer.info.autoReset = false;
const scene = new THREE.Scene(); scene.fog = new THREE.Fog(0xbfd9ee, 90, 400);
const camera = new THREE.PerspectiveCamera(26, 1, 0.5, 900);
const sky = createSky(renderer); scene.add(sky.mesh); sky.set(EVE);
scene.environment = EVE ? sky.envDusk : sky.envDay; scene.environmentIntensity = EVE ? 0.5 : 0.62;
const sun = new THREE.DirectionalLight(EVE ? 0x7d93dd : 0xfff1dd, EVE ? 0.7 : 3.3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 8, bottom: -8, near: 1, far: 150 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 4;
const dir = EVE ? new THREE.Vector3(0.35, 0.72, -0.45).normalize() : sky.day.dir; sun.position.copy(dir).multiplyScalar(60); scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight(EVE ? 0x2a3a68 : 0xcfe4ff, EVE ? 0x181420 : 0x7f7350, EVE ? 0.34 : 0.5));
const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 48), new THREE.MeshStandardMaterial({ color: 0x5f8f38, roughness: 1, envMapIntensity: 0.25 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const post = POST ? createPost(renderer, camera, 4) : null;
const controls = new OrbitControls(camera, canvas); controls.enableDamping = true;
const setCam = (p, t) => { camera.position.set(...p); controls.target.set(...t); controls.update(); };
setCam([0.8, 12, 19], [0.8, 0.3, 2.4]);

// подписи
function label(text, x, z, y = 0.02, w = 3.2) {
  const tex = canvasTex(512, 64, (g, W, H) => { g.clearRect(0, 0, W, H); g.font = '600 34px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = 'rgba(20,16,10,0.72)'; g.fillRect(0, 0, W, H); g.fillStyle = '#f6efdc'; g.fillText(text, W / 2, H / 2 + 2); }, { srgb: true, wrap: false });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 8), new THREE.MeshBasicMaterial({ map: tex, transparent: true })); m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); scene.add(m); return m;
}
const counts = {}, anim = [];
const tag = (name, n, x, z, w = 2.3) => label(n ? name + ' · ' + n.toLocaleString('ru') + ' тр.' : name, x, z, 0.02, w);

// --- избы: слева из набора, справа кодом
const ready = [];
ready.push(loadGLB('castle/house1.glb').then((gl) => { if (!gl) return; const m = gl.scene.clone(); dressModel(m, (2 * 0.84 * 0.98) / 2.15); m.rotation.y = Math.PI; m.position.set(-5.0, 0, 0); scene.add(m); counts.houseBought = tris(m); tag('из набора', counts.houseBought, -5.0, 1.35); }));
const hut = izba({ seed: 3 }); hut.position.set(-2.7, 0, 0); scene.add(hut); counts.houseCoded = tris(hut); tag('кодом', counts.houseCoded, -2.7, 1.35);

// --- частокол: дальний ряд из набора, ближний кодом, с воротами
function peasantAt(x, z, ry, texI) {
  return Promise.all([loadGLB('peasant/peasant.glb'), loadTex('peasant/' + ['green', 'blue', 'brown', 'yellow'][texI] + '.jpg')]).then(([g, tex]) => {
    if (!g) return 0; const o = cloneSkinned(g.scene); o.scale.setScalar(0.52 / 1.75); const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, envMapIntensity: 0.4 });
    o.traverse((m) => { if (m.isMesh) { m.material = mat; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; } });
    o.position.set(x, 0, z); o.rotation.y = ry; scene.add(o);
    const mixer = new THREE.AnimationMixer(o), idle = g.animations.find((a) => /idle/i.test(a.name)); if (idle) mixer.clipAction(idle).play(); anim.push((t, dt) => mixer.update(dt));
    return tris(o);
  });
}
ready.push(new Promise((ok) => new FBXLoader().load('ref/stockade/Meshes/Clutter/StockadeWall01.fbx', async (o) => {
  const tex = await new THREE.TextureLoader().loadAsync('ref/stockade/Textures/Clutter/Logs01.png').catch(() => null); if (tex) tex.colorSpace = THREE.SRGBColorSpace;
  o.traverse((m) => { if (m.isMesh) { m.material = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, envMapIntensity: 0.3 }); m.castShadow = m.receiveShadow = true; } });
  const b = new THREE.Box3().setFromObject(o), s = b.getSize(new THREE.Vector3()), k = 0.66 / s.y, one = tris(o), w = s.x * k;
  for (let i = 0; i < 4; i++) { const c = i ? o.clone() : o; if (!i) c.scale.multiplyScalar(k); c.position.set(1.2 + (i - 1.5) * w - (b.min.x + s.x / 2) * k, -b.min.y * k, -1.3); scene.add(c); }
  counts.stockBought = one; counts.stockBoughtW = +w.toFixed(2); tag('из набора, секция ' + w.toFixed(2) + ' ед.', one, 1.2, -0.75, 2.6); ok();
}, undefined, () => ok())));
const wall = new THREE.Group(); wall.position.set(1.2, 0, 0.5);
for (const [x, s] of [[-1.5, 11], [-0.5, 12], [1.5, 14]]) { const m = stockade(1, { seed: s }); m.position.x = x; wall.add(m); }
const gt = gate({ w: 0.72, open: 0.45 }); gt.position.x = 0.5; wall.add(gt); scene.add(wall);
counts.stockCoded = tris(wall.children[0]); counts.gate = tris(gt); tag('кодом, секция 1 ед.', counts.stockCoded, 1.2, 1.35, 2.6);
anim.push((t) => gt.userData.setOpen(0.5 + 0.5 * Math.sin(t * 0.8)));
ready.push(peasantAt(1.7, 1.0, 0.4, 2));   // крестьянин у ворот для масштаба

// --- существа: крестьянин из набора и чудики кодом
ready.push(peasantAt(4.6, 0.2, 0.3, 1).then((n) => { counts.peasant = n; if (n) tag('из набора', n, 4.6, 1.35, 1.5); }));
const crew = [chudik({ kind: 'water', seed: 1 }), chudik({ kind: 'forest', seed: 2 }), chudik({ kind: 'water', seed: 5, carry: true }), chudik({ kind: 'forest', seed: 7 }), chudik({ kind: 'water', seed: 9 })];
crew.forEach((c, i) => { c.position.set(5.5 + i * 0.6, 0, 0.2 + (i % 2) * 0.3); c.rotation.y = 0.3 - i * 0.12; scene.add(c); anim.push((t) => c.userData.update(t + i * 0.37, i !== 1 && i !== 4)); });
counts.chudik = Math.round(crew.reduce((a, c) => a + tris(c), 0) / crew.length); tag('чудики кодом, в среднем', counts.chudik, 6.7, 1.35, 2.6);

// --- параметры: стадии стройки, усиленный частокол дугой, чудики на ходу
const ZS = 5.2;
[0.3, 0.7, 0.9].forEach((p, i) => { const h = izba({ seed: 9 + i, progress: p }); h.position.set(-5.9 + i * 2.1, 0, ZS); h.rotation.y = 0.3; scene.add(h); });
tag('стройка избы: 30%, 70%, 90%', 0, -3.8, ZS + 1.4, 3.2);
const arc = stockadeArc(2.6, Math.PI * 0.2, Math.PI * 0.8, { gateAt: [Math.PI / 2], level: 2, seed: 4, open: 0 }); arc.position.set(2.2, 0, ZS - 2.3); scene.add(arc);
counts.arc = tris(arc); tag('усиленный частокол дугой', counts.arc, 2.2, ZS + 1.4, 3.4);
const ring = []; for (let i = 0; i < 6; i++) { const c = chudik({ kind: i % 2 ? 'forest' : 'water', seed: 20 + i, carry: i === 3 }); scene.add(c); ring.push(c); }
anim.push((t) => ring.forEach((c, i) => { const r = 1.1, a = -t * c.userData.speed / r * 0.9 + i / ring.length * 6.283; c.position.set(6.6 + Math.cos(a) * r, 0, ZS - 0.2 + Math.sin(a) * r); c.rotation.y = -a + Math.PI; c.userData.update(t + i, true); }));
tag('идут по кругу', 0, 6.6, ZS + 1.4, 1.8);

const info = document.getElementById('info');
function report() {
  const row = (n, a, b) => `<tr><td>${n}</td><td>${a ? a.toLocaleString('ru') : '-'}</td><td>${b.toLocaleString('ru')}</td><td>${a ? 'в ' + (a / b).toFixed(0) + ' раз легче' : ''}</td></tr>`;
  info.innerHTML = '<table><tr><th></th><th>набор</th><th>кодом</th><th></th></tr>' + row('Изба', counts.houseBought, counts.houseCoded) + row('Частокол, секция', counts.stockBought, counts.stockCoded) + row('Чудик / крестьянин', counts.peasant, counts.chudik) + '</table>';
}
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
Promise.all(ready).then(() => { report(); window.__lab = { counts, setCam, setTime(t) { time = t; }, frameTris: () => renderer.info.render.triangles }; requestAnimationFrame(() => requestAnimationFrame(() => { window.__ready = true; })); });
frame();
