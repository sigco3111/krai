// Проба нового чудика на скелете Mixamo: assets/anim/chudik.glb (модель + 13 клипов, собирает tools/pack-chudik.mjs)
// и наряд кодом (chudik2-dress.js) на костях. Четыре фигуры: два лесных и два водяных, у каждой свой seed - свой наряд и пропорции.
// Панель: фигура или "все", клип; смена плавная (crossFade 0.3 с). ?eve=1 ночь, ?rot=1 камера вращается. Служебная страница, в игру не входит.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { dressChudik2, attachChudik2Dress } from './chudik2-dress.js';
import { mulberry32 } from './util.js';

const Q = new URLSearchParams(location.search), EVE = Q.get('eve') === '1';
const BASE = new URL('assets/', document.baseURI).href;
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.shadowMap.enabled = true;
// свет и земля - как в прежней пробе
const scene = new THREE.Scene(); scene.background = new THREE.Color(EVE ? 0x111a30 : 0x9fc0dc);
scene.add(new THREE.HemisphereLight(EVE ? 0x34457a : 0xdcecff, EVE ? 0x14121c : 0x6f6a50, EVE ? 0.6 : 1.4));
const sun = new THREE.DirectionalLight(EVE ? 0x7d93dd : 0xfff1dd, EVE ? 0.5 : 2.4); sun.position.set(3, 6, 4); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2 }); sun.shadow.bias = -0.0005; scene.add(sun);
const ground = new THREE.Mesh(new THREE.CircleGeometry(8, 40), new THREE.MeshStandardMaterial({ color: 0x5f8f38, roughness: 1 })); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const camera = new THREE.PerspectiveCamera(30, 1, 0.02, 100);
const controls = new OrbitControls(camera, canvas); controls.autoRotate = Q.get('rot') === '1'; controls.autoRotateSpeed = 0.6;
camera.position.set(0.4, 0.75, 3.1); controls.target.set(0, 0.36, 0); controls.update();

// ---------- фигуры: вид, seed, место, оттенок материала (водяным чуть голубоватый, лесным нейтральный)
const FIGS = [
  { kind: 'forest', seed: 1, x: -0.75, tint: 0xffffff, title: 'Лесной 1', clip: 'idle' },
  { kind: 'forest', seed: 4, x: -0.25, tint: 0xffffff, title: 'Лесной 4', clip: 'idle2' },
  { kind: 'water', seed: 2, x: 0.25, tint: 0xc8d6ea, title: 'Водяной 2', clip: 'walk' },
  { kind: 'water', seed: 7, x: 0.75, tint: 0xd4e0ee, title: 'Водяной 7', clip: 'bang2' },
];
const figs = [], CLIPS = {}, META = {};
const ui = document.getElementById('ui'), labels = document.getElementById('labels');
let sel = 0, all = false, paused = false, time = 0;

// кривая корня клипа emerge (метаданные root): подъём из-под земли и шаг вперёд, в конце 0
function rootAt(m, t) {
  const r = m.root; if (!r) return [0, 0];
  const f = Math.max(0, Math.min(r.y.length - 1, t * r.fps)), i = Math.floor(f), j = Math.min(r.y.length - 1, i + 1), u = f - i;
  return [r.y[i] + (r.y[j] - r.y[i]) * u, r.z[i] + (r.z[j] - r.z[i]) * u];
}
function play(f, name, fade = 0.3) {
  const clip = CLIPS[name]; if (!clip) return;
  const act = f.mixer.clipAction(clip), once = !META[name].loop;
  act.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); act.clampWhenFinished = once;
  if (f.action !== act) {
    act.reset(); act.setEffectiveTimeScale(1); act.setEffectiveWeight(1); act.play();
    if (f.action && fade > 0) f.action.crossFadeTo(act, fade, false); else if (f.action) f.action.stop();
  }
  f.action = act; f.name = name; f.once = once; f.wait = 0;
  f.label.querySelector('b').textContent = name + (once ? ' (разовый)' : '');
  markList();
}
// корень: у emerge - по кривой, у остальных плавно возвращается к нулю (если клип сменили посреди подъёма)
function placeRoot(f, dt) {
  const m = META[f.name];
  if (m.root) { const [y, z] = rootAt(m, f.action.time); f.off[0] = y; f.off[1] = z; }
  else { const k = dt > 0 ? Math.min(1, dt / 0.3) : 1; f.off[0] -= f.off[0] * k; f.off[1] -= f.off[1] * k; }
  f.root.position.set(f.x, f.off[0] * f.k, f.off[1] * f.k);
}
function markList() {
  ui.querySelectorAll('button[data-c]').forEach((b) => b.classList.toggle('on', !all && figs[sel] && b.dataset.c === figs[sel].name));
  ui.querySelectorAll('button[data-f]').forEach((b) => b.classList.toggle('on', b.dataset.f === 'all' ? all : !all && +b.dataset.f === sel));
}

const loadTex = (p) => new Promise((ok) => new THREE.TextureLoader().load(BASE + p, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; ok(t); }, undefined, () => ok(null)));
const gltfP = new Promise((ok, no) => new GLTFLoader().load(BASE + 'anim/chudik.glb', ok, undefined, no));
Promise.all([gltfP, loadTex('chudik2/chudik.jpg')]).then(([gltf, tex]) => {
  const info = gltf.scene.userData.anim || {};
  for (const c of gltf.animations) { CLIPS[c.name] = c; META[c.name] = c.userData || {}; }
  for (const d of FIGS) {
    const o = cloneSkinned(gltf.scene);
    const mat = new THREE.MeshStandardMaterial({ map: tex, color: d.tint, roughness: 0.92, flatShading: true });
    let skin = null; o.traverse((m) => { if (m.isMesh) { m.material = mat; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; } if (m.isSkinnedMesh) skin = m; });
    const bones = {}; o.traverse((b) => { if (b.isBone) bones[b.name.replace('mixamorig', '')] = b; });
    // разброс пропорций по seed: рост, длина рук (вся рука от плеча), голова - каждое ±10%
    const rnd = mulberry32(d.seed * 53 + 7), R = (a, b) => a + (b - a) * rnd();
    const k = R(0.9, 1.1), armK = R(0.9, 1.1), headK = R(0.9, 1.1);
    o.scale.setScalar(k);
    bones.LeftArm.scale.setScalar(armK); bones.RightArm.scale.setScalar(armK * R(0.97, 1.03));
    bones.Head.scale.setScalar(headK);
    const dress = attachChudik2Dress(dressChudik2({ kind: d.kind, seed: d.seed }), skin, info.scale);
    scene.add(o);
    const el = document.createElement('div'); el.className = 'lab'; el.innerHTML = `${d.title}<br><b></b>`; labels.appendChild(el);
    const f = { ...d, root: o, skin, bones, dress, k, armK, headK, label: el, mixer: new THREE.AnimationMixer(o), off: [0, 0] };
    figs.push(f); play(f, d.clip, 0);
  }
  const names = Object.keys(CLIPS);
  ui.innerHTML = '<div class="row">' + figs.map((f, i) => `<button data-f="${i}">${f.title}</button>`).join('') + '<button data-f="all">все</button><button id="mini">свернуть</button></div>'
    + '<div class="row"><label><input type="checkbox" id="rot" ' + (controls.autoRotate ? 'checked' : '') + '> вращать</label> <label><input type="checkbox" id="pause"> пауза</label></div>'
    + '<div class="h">клипы</div><div class="row">' + names.map((n) => `<button data-c="${n}" title="${META[n].src || ''}">${n}${META[n].loop ? '' : '·'}</button>`).join('') + '</div>'
    + '<div class="h">· - разовый клип (повтор через секунду)</div>';
  ui.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.f !== undefined) { all = b.dataset.f === 'all'; if (!all) sel = +b.dataset.f; markList(); return; }
    if (b.dataset.c) (all ? figs : [figs[sel]]).forEach((f) => play(f, b.dataset.c));
  });
  ui.querySelector('#mini').addEventListener('click', (e) => { e.stopPropagation(); const m = ui.classList.toggle('mini'); e.target.textContent = m ? 'развернуть' : 'свернуть'; });
  ui.querySelector('#rot').addEventListener('change', (e) => { controls.autoRotate = e.target.checked; });
  ui.querySelector('#pause').addEventListener('change', (e) => { paused = e.target.checked; });
  markList();
  // для снимков: поставить клип и кадр (доля длительности) без перехода
  const wp = (o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  window.__lab = {
    pose(i, name, frac = 0.5) { const f = figs[i]; play(f, name, 0); f.mixer.update(0); f.action.time = frac * f.action.getClip().duration; f.mixer.update(0); placeRoot(f, 0); paused = true; },
    poseAll(names, frac = 0.5) { names.forEach((n, i) => n && this.pose(i, n, frac)); },
    cam(p, t) { camera.position.set(...p); controls.target.set(...t); controls.autoRotate = false; controls.update(); },
    hide(ids) { figs.forEach((f, i) => { f.root.visible = !ids.includes(i); f.label.style.display = f.root.visible ? '' : 'none'; }); },
    labels(v) { labels.style.display = v ? '' : 'none'; ui.style.display = v ? '' : 'none'; },
    clips: () => names, meta: () => META, info: () => info, tris: () => renderer.info.render.triangles,
    props: () => figs.map((f) => ({ t: f.title, k: +f.k.toFixed(3), arm: +f.armK.toFixed(3), head: +f.headK.toFixed(3) })),
    feet(i) { const f = figs[i]; f.root.updateMatrixWorld(true); const y = (n) => +wp(f.bones[n]).y.toFixed(4); return { l: y('LeftToeBase'), r: y('RightToeBase'), lf: y('LeftFoot'), rf: y('RightFoot'), hips: y('Hips'), head: y('Head'), x: +wp(f.bones.Hips).x.toFixed(4), z: +wp(f.bones.Hips).z.toFixed(4) }; },
    // где сидят рог/глаз относительно кости головы (в мире) - для проверки, что наряд едет с головой
    dressAt(i) { const f = figs[i]; f.root.updateMatrixWorld(true); const h = wp(f.bones.Head), e = wp(f.dress.glows[0]); return { head: h.toArray().map((x) => +x.toFixed(3)), eye: e.toArray().map((x) => +x.toFixed(3)), d: +h.distanceTo(e).toFixed(4) }; },
  };
  requestAnimationFrame(() => requestAnimationFrame(() => { window.__ready = true; }));
}).catch((e) => { ui.textContent = 'не загрузилось: ' + e; console.error(e); });

// ---------- кадр
let W = 2, H = 2;
function resize() { W = innerWidth; H = innerHeight; renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
const v = new THREE.Vector3(); let lastT = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now(), dt = Math.min(0.05, (now - lastT) / 1000); lastT = now; time += dt;
  for (const f of figs) {
    if (!paused) {
      f.mixer.update(dt);
      if (f.once && !f.action.isRunning()) { f.wait += dt; if (f.wait > 1) { f.action.reset().play(); f.wait = 0; } }
    }
    placeRoot(f, paused ? 0 : dt);
    f.dress.update(time);   // глаза пульсируют
    f.root.updateMatrixWorld(true);
    v.setFromMatrixPosition(f.bones.Head.matrixWorld); v.y += 0.2 * f.k; v.project(camera);
    f.label.style.transform = `translate(${((v.x + 1) / 2 * W).toFixed(0)}px, ${((1 - v.y) / 2 * H).toFixed(0)}px) translate(-50%, -100%)`;
  }
  controls.update(); renderer.info.reset(); renderer.render(scene, camera);
});
renderer.info.autoReset = false;
