// Проба анимаций жителей с Mixamo (assets/anim/villager.glb): четыре фигуры на одной модели - крестьянин в шляпе,
// женщина с косой, ребёнок, бродяга. У каждой свой клип, смена плавная (crossFade 0.3 с). В игру пока не встроено.
// Параметры адреса: ?post=0 без постобработки, ?rot=0 камера стоит.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { createSky } from './sky.js';
import { createPost } from './post.js';
import { blondeTexture, dirtyTexture, headBox, makeHair, makeTool, TOOL, TOOL_HAND } from './villager-rig.js';

const Q = new URLSearchParams(location.search), POST = Q.get('post') !== '0';
const BASE = new URL('assets/', document.baseURI).href;
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !POST, powerPreference: 'high-performance', preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.NoToneMapping; renderer.info.autoReset = false;
const scene = new THREE.Scene(); scene.fog = new THREE.Fog(0xbfd9ee, 30, 120);
const camera = new THREE.PerspectiveCamera(26, 1, 0.05, 900);
const sky = createSky(renderer); scene.add(sky.mesh); sky.set(0);
scene.environment = sky.envDay; scene.environmentIntensity = 0.62;
const sun = new THREE.DirectionalLight(0xfff1dd, 3.3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 1, far: 80 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.01; sun.shadow.radius = 3;
sun.position.copy(sky.day.dir).multiplyScalar(30); scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight(0xcfe4ff, 0x7f7350, 0.5));
const ground = new THREE.Mesh(new THREE.CircleGeometry(40, 48), new THREE.MeshStandardMaterial({ color: 0x5f8f38, roughness: 1, envMapIntensity: 0.25 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const post = POST ? createPost(renderer, camera, 4) : null;
const controls = new OrbitControls(camera, canvas); controls.enableDamping = true;
controls.autoRotate = Q.get('rot') !== '0'; controls.autoRotateSpeed = 0.6;
camera.position.set(0.15, 1.25, 4.4); controls.target.set(-0.25, 0.22, 0); controls.update();

// ---------- загрузка
const loadTex = (p) => new Promise((ok) => new THREE.TextureLoader().load(BASE + p, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; ok(t); }, undefined, () => ok(null)));
const loadImg = (p) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = BASE + p; });
const gltfP = new Promise((ok, no) => new GLTFLoader().load(BASE + 'anim/villager.glb', ok, undefined, no));

// светлые волосы, грязная одежда бродяги и волосы женщины - общие с игрой: villager-rig.js

// инструменты в руке (makeTool, TOOL) - тоже из villager-rig.js

// ---------- фигуры
const FIGS = [
  { key: 'man', title: 'Крестьянин', tex: 'green', clip: 'idle', x: -0.9 },
  { key: 'woman', title: 'Женщина', tex: 'yellow', clip: 'talk', x: -0.3 },
  { key: 'kid', title: 'Ребёнок', tex: 'blue', clip: 'play', x: 0.3 },
  { key: 'tramp', title: 'Бродяга', tex: 'brown', clip: 'sad_idle', x: 0.9 },
];
const figs = [];
let CLIPS = {}, ALIASES = {}, META = {};
const qAdd = new THREE.Quaternion(), eAdd = new THREE.Euler();

function resolve(name) {   // имя клипа или замены -> { clip, timeScale, add }
  const a = ALIASES[name];
  if (a) return { clip: CLIPS[a.clip], timeScale: a.timeScale ?? 1, add: a.add || null, tool: TOOL[name] || TOOL[a.clip] };
  return { clip: CLIPS[name], timeScale: 1, add: null, tool: TOOL[name] };
}
function play(f, name, fade = 0.3) {
  const r = resolve(name); if (!r.clip) return;
  const act = f.mixer.clipAction(r.clip), once = !META[r.clip.name]?.loop;
  act.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); act.clampWhenFinished = once;
  if (f.action === act) { act.setEffectiveTimeScale(r.timeScale); }
  else {
    act.reset(); act.setEffectiveTimeScale(r.timeScale); act.setEffectiveWeight(1); act.play();
    if (f.action && fade > 0) f.action.crossFadeTo(act, fade, false); else if (f.action) f.action.stop();
  }
  f.action = act; f.name = name; f.addFrom = f.addCur; f.addTo = r.add; f.addK = fade > 0 ? 0 : 1; f.once = once; f.wait = 0;
  if (f.tool) { f.tool.parent.remove(f.tool); f.tool = null; }
  if (r.tool && showTools) { f.tool = makeTool(r.tool); (TOOL_HAND[r.tool] ? f.bones[TOOL_HAND[r.tool]] : f.hand).add(f.tool); }
  f.label.querySelector('b').textContent = name + (ALIASES[name] ? ' = ' + ALIASES[name].clip + (r.timeScale !== 1 ? ' ×' + r.timeScale : '') : '') + (once ? ' (разовый)' : '');
  if (f === figs[sel]) markList();
}
// добавочные повороты костей поверх клипа: постоянная поза фигуры + доворот замены (плавно, вместе с переходом)
function applyAdd(f, dt) {
  f.addK = Math.min(1, f.addK + dt / 0.3);
  const acc = {};
  const put = (add, w) => { if (add) for (const [b, r] of Object.entries(add)) { const a = acc[b] || (acc[b] = [0, 0, 0]); a[0] += r[0] * w; a[1] += r[1] * w; a[2] += r[2] * w; } };
  put(f.base, 1); put(f.addFrom, 1 - f.addK); put(f.addTo, f.addK);
  f.addCur = f.addK >= 1 ? f.addTo : f.addCur;
  f.saved = [];
  for (const [b, r] of Object.entries(acc)) { const bone = f.bones[b]; if (!bone) continue; f.saved.push([bone, bone.quaternion.clone()]); bone.quaternion.multiply(qAdd.setFromEuler(eAdd.set(r[0], r[1], r[2]))); }
}
// Важно: AnimationMixer пишет в кость, только если значение дорожки изменилось. Поэтому перед mixer.update доворот снимаем,
// иначе на неподвижной дорожке (или на паузе) он копится каждый кадр.
function undoAdd(f) { if (f.saved) for (const [bone, q] of f.saved) bone.quaternion.copy(q); f.saved = null; }

const ui = document.getElementById('ui'), labels = document.getElementById('labels');
let sel = 0, showTools = true, paused = false;
function markList() { ui.querySelectorAll('button[data-c]').forEach((b) => b.classList.toggle('on', b.dataset.c === figs[sel].name)); ui.querySelectorAll('button[data-f]').forEach((b) => b.classList.toggle('on', +b.dataset.f === sel)); }

Promise.all([gltfP, ...['green', 'yellow', 'blue', 'brown'].map((c) => loadTex('peasant/' + c + '.jpg')), loadImg('peasant/brown.jpg'), loadImg('peasant/green.jpg'), loadImg('peasant/yellow.jpg')]).then(([gltf, tG, tY, tB, tBr, iBr, iG, iY]) => {
  const tex = { green: tG, yellow: iY ? blondeTexture(iY) : tY, blue: tB, brown: iBr && iG ? dirtyTexture(iBr, iG) : tBr };
  const info = gltf.scene.userData.anim || {}; ALIASES = { ...(info.aliases || {}), bow_shoot: { clip: 'shoot', timeScale: 3.4, note: 'лучник (кузня)' }, spear_stab: { clip: 'hit', timeScale: 1.6, note: 'копейщик (кузня)' }, spear_hold: { clip: 'look', note: 'копейщик стоит' } };
  for (const c of gltf.animations) { CLIPS[c.name] = c; META[c.name] = c.userData || {}; }
  for (const d of FIGS) {
    const o = cloneSkinned(gltf.scene);
    const mat = new THREE.MeshStandardMaterial({ map: tex[d.tex], roughness: 0.9, envMapIntensity: 0.4 });
    let skin = null; o.traverse((m) => { if (m.isMesh) { m.material = mat; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; } if (m.isSkinnedMesh) skin = m; });
    const bones = {}; o.traverse((b) => { if (b.isBone) bones[b.name.replace('mixamorig', '')] = b; });
    const hat = o.getObjectByName('hat');
    const f = { ...d, root: o, bones, hand: bones.RightHand, mixer: new THREE.AnimationMixer(o), base: null, addCur: null };
    if (d.key !== 'man') hat.visible = false;
    if (d.key === 'woman') {
      bones.Head.add(makeHair(headBox(skin, bones.Head), 0xd9b96c));
      for (const s of ['Left', 'Right']) bones[s + 'Arm'].position.multiplyScalar(0.84);   // плечи уже: сустав плеча ближе к шее, руки той же длины
      o.scale.setScalar(0.96);
    }
    if (d.key === 'kid') { o.scale.setScalar(0.62); bones.Head.scale.setScalar(1.25); }
    if (d.key === 'tramp') f.base = { Spine: [0.08, 0, 0], Spine1: [0.14, 0, 0], Spine2: [0.12, 0, 0], Head: [0.08, 0, 0] };   // сутулый: спина вперёд, голова вниз
    o.position.set(d.x, 0, 0); scene.add(o);
    const el = document.createElement('div'); el.className = 'lab'; el.innerHTML = `${d.title}<br><b></b>`; labels.appendChild(el); f.label = el;
    figs.push(f); play(f, d.clip, 0);
    f.action.time = 0;
  }
  // список: фигуры, клипы, замены
  const names = Object.keys(CLIPS), al = Object.keys(ALIASES);
  ui.innerHTML = '<div class="row">' + figs.map((f, i) => `<button data-f="${i}">${f.title}</button>`).join('') + '<button data-f="all">все</button><button id="mini">свернуть</button></div>'
    + '<div class="row"><label><input type="checkbox" id="rot" ' + (controls.autoRotate ? 'checked' : '') + '> вращать</label> <label><input type="checkbox" id="tools" checked> инструменты</label> <label><input type="checkbox" id="pause"> пауза</label></div>'
    + '<div class="h">клипы</div><div class="row">' + names.map((n) => `<button data-c="${n}" title="${META[n].src || ''}">${n}${META[n].loop ? '' : '·'}</button>`).join('') + '</div>'
    + '<div class="h">замены</div><div class="row">' + al.map((n) => `<button data-c="${n}" title="${ALIASES[n].note || ''}">${n}</button>`).join('') + '</div>'
    + '<div class="h">· - разовый клип (повтор через секунду)</div>';
  let all = false;
  ui.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.f !== undefined) { all = b.dataset.f === 'all'; if (!all) sel = +b.dataset.f; markList(); ui.querySelector('[data-f="all"]').classList.toggle('on', all); return; }
    if (b.dataset.c) (all ? figs : [figs[sel]]).forEach((f) => play(f, b.dataset.c));
  });
  ui.querySelector('#mini').addEventListener('click', (e) => { e.stopPropagation(); const m = ui.classList.toggle('mini'); e.target.textContent = m ? 'развернуть' : 'свернуть'; });
  ui.querySelector('#rot').addEventListener('change', (e) => { controls.autoRotate = e.target.checked; });
  ui.querySelector('#tools').addEventListener('change', (e) => { showTools = e.target.checked; figs.forEach((f) => play(f, f.name)); });
  ui.querySelector('#pause').addEventListener('change', (e) => { paused = e.target.checked; });
  markList();
  // для снимков: поставить клип и кадр (доля длительности) без перехода
  window.__lab = {
    pose(i, name, frac = 0.5) { const f = figs[i]; undoAdd(f); play(f, name, 0); f.mixer.update(0); f.action.time = frac * f.action.getClip().duration; f.addK = 1; f.addFrom = null; paused = true; },
    poseAll(names, frac = 0.5) { names.forEach((n, i) => n && this.pose(i, n, frac)); },
    cam(p, t) { camera.position.set(...p); controls.target.set(...t); controls.autoRotate = false; controls.update(); },
    clips: () => names, aliases: () => al, tris: () => renderer.info.render.triangles,
    feet(i) { const f = figs[i]; f.root.updateMatrixWorld(true); const y = (n) => new THREE.Vector3().setFromMatrixPosition(f.bones[n].matrixWorld).y; return { l: +y('LeftToeBase').toFixed(4), r: +y('RightToeBase').toFixed(4), hips: +y('Hips').toFixed(4), head: +y('Head').toFixed(4) }; },
  };
  requestAnimationFrame(() => requestAnimationFrame(() => { window.__ready = true; }));
}).catch((e) => { document.getElementById('ui').textContent = 'не загрузилось: ' + e; console.error(e); });

// ---------- кадр
let W = 2, H = 2;
function resize() { const w = innerWidth, h = innerHeight; renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); renderer.setSize(w, h, false); W = w; H = h; if (post) post.resize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
let last = performance.now(), time = 0; const v = new THREE.Vector3();
function frame() {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now; time += dt;
  sky.U.uTime.value = time;
  for (const f of figs) {
    undoAdd(f);
    if (!paused) {
      f.mixer.update(dt);
      if (f.once && !f.action.isRunning()) { f.wait += dt; if (f.wait > 1) { f.action.reset().play(); f.wait = 0; } }
    } else f.mixer.update(0);
    applyAdd(f, paused ? 1 : dt);
    f.root.updateMatrixWorld(true);
    v.setFromMatrixPosition(f.bones.Head.matrixWorld); v.y += 0.12 * f.root.scale.y; v.project(camera);
    f.label.style.transform = `translate(${((v.x + 1) / 2 * W).toFixed(0)}px, ${((1 - v.y) / 2 * H).toFixed(0)}px) translate(-50%, -100%)`;
  }
  controls.update(); renderer.info.reset();
  if (post) post.render(scene, { time, focus: camera.position.distanceTo(controls.target), tilt: 0, cloud: 1, exposure: 1.0 }); else renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
frame();
