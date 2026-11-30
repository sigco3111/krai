// Тест стиля: каменный век на столе моделиста.
// Одна сцена, три набора материалов (макет / крашеное дерево / пластилин),
// тилт-шифт постобработкой, жители считаются на 12 кадрах в секунду.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// ---------- утилиты ----------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(11);
const R = (a, b) => a + (b - a) * rand();
const pick = (arr) => arr[(rand() * arr.length) | 0];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const easeOutBack = (k) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); };
const easeOutElastic = (k) => (k === 0 || k === 1) ? k : Math.pow(2, -10 * k) * Math.sin((k * 10 - 0.75) * (2 * Math.PI / 3)) + 1;

let style = 0;        // текущий набор материалов
const T = 4;          // размер кусочка
const GY = 0.02;      // высота земли
const STEP = 1 / 12;  // шаг "кукольной" анимации

// ---------- рендерер ----------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.NoToneMapping;
let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.75);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x241a13, 45, 100);
const camera = new THREE.PerspectiveCamera(26, 1, 2, 220);
camera.position.set(9, 19, 21);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.38;

const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.4, 0.3);
controls.enablePan = false;
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 13;
controls.maxDistance = 40;
controls.minPolarAngle = 0.55;
controls.maxPolarAngle = 1.08;
controls.autoRotate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
controls.autoRotateSpeed = 0.45;
controls.update();

// ---------- текстуры из канваса ----------
function canvasTex(size, draw, { repeat = 1, srgb = false, wrap = true } = {}, h = size) {
  const c = document.createElement('canvas');
  c.width = size; c.height = h;
  const g = c.getContext('2d');
  draw(g, size, h);
  const t = new THREE.CanvasTexture(c);
  if (wrap) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const tr = mulberry32(5);
const texSpeckle = canvasTex(256, (g, s) => {
  g.fillStyle = '#808080'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 7000; i++) {
    const v = 40 + tr() * 190 | 0;
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.beginPath(); g.arc(tr() * s, tr() * s, 0.5 + tr() * 1.3, 0, 6.3); g.fill();
  }
}, { repeat: 2 });
const texFlock = canvasTex(256, (g, s) => {
  g.fillStyle = '#dcdcdc'; g.fillRect(0, 0, s, s);
  const tones = ['255,250,210', '70,90,40', '255,255,255', '120,110,60', '40,60,30'];
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(${tones[(tr() * tones.length) | 0]},${0.25 + tr() * 0.5})`;
    g.fillRect(tr() * s, tr() * s, 1 + tr() * 1.6, 1 + tr() * 1.6);
  }
}, { repeat: 3, srgb: true });
const texClay = canvasTex(256, (g, s) => {
  g.fillStyle = '#808080'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 70; i++) {
    const x = tr() * s, y = tr() * s, r = 18 + tr() * 46;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    const v = tr() > 0.5 ? 255 : 0;
    gr.addColorStop(0, `rgba(${v},${v},${v},0.22)`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  g.lineWidth = 1.2;
  for (let i = 0; i < 16; i++) {
    const x = tr() * s, y = tr() * s;
    for (let r = 4; r < 34; r += 3.2) {
      g.strokeStyle = `rgba(${tr() > 0.5 ? 255 : 0},${0},${0},0)`;
      g.strokeStyle = r % 6.4 < 3.2 ? 'rgba(255,255,255,0.13)' : 'rgba(0,0,0,0.13)';
      g.beginPath(); g.ellipse(x, y, r, r * 0.72, 0.6, 0, 6.3); g.stroke();
    }
  }
}, { repeat: 1 });
const texWood = canvasTex(256, (g, s) => {
  g.fillStyle = '#f6efe6'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 80; i++) {
    const y0 = tr() * s, amp = 2 + tr() * 5, ph = tr() * 6;
    g.strokeStyle = `rgba(120,78,40,${0.04 + tr() * 0.09})`;
    g.lineWidth = 0.6 + tr() * 1.8;
    g.beginPath();
    for (let x = 0; x <= s; x += 8) { const y = y0 + Math.sin(x / 40 + ph) * amp; x ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
  }
}, { repeat: 1, srgb: true });
const texDesk = canvasTex(512, (g, s) => {
  g.fillStyle = '#6f4c33'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 260; i++) {
    const y0 = tr() * s, ph = tr() * 6;
    g.strokeStyle = tr() > 0.5 ? `rgba(40,22,10,${0.1 + tr() * 0.25})` : `rgba(170,120,80,${0.06 + tr() * 0.14})`;
    g.lineWidth = 0.6 + tr() * 2.4;
    g.beginPath();
    for (let x = 0; x <= s; x += 16) { const y = y0 + Math.sin(x / 90 + ph) * 5; x ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
  }
}, { repeat: 7, srgb: true });
const texMat = canvasTex(1024, (g, s, h) => {
  g.fillStyle = '#1d4a3d'; g.fillRect(0, 0, s, h);
  for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(255,255,255,${tr() * 0.035})`; g.fillRect(tr() * s, tr() * h, 2, 2); }
  for (let x = 0; x <= s; x += 16) {
    g.strokeStyle = x % 160 === 0 ? 'rgba(230,245,235,0.42)' : x % 80 === 0 ? 'rgba(230,245,235,0.22)' : 'rgba(230,245,235,0.09)';
    g.lineWidth = x % 160 === 0 ? 2 : 1;
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
  }
  for (let y = 0; y <= h; y += 16) {
    g.strokeStyle = y % 160 === 0 ? 'rgba(230,245,235,0.42)' : y % 80 === 0 ? 'rgba(230,245,235,0.22)' : 'rgba(230,245,235,0.09)';
    g.lineWidth = y % 160 === 0 ? 2 : 1;
    g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke();
  }
  g.strokeStyle = 'rgba(230,245,235,0.5)'; g.lineWidth = 6; g.strokeRect(14, 14, s - 28, h - 28);
}, { srgb: true, wrap: false }, 704);
const texBackdrop = canvasTex(1024, (g, s, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#15100c'); gr.addColorStop(0.45, '#3b2a1d'); gr.addColorStop(0.62, '#2b1f16'); gr.addColorStop(1, '#17110d');
  g.fillStyle = gr; g.fillRect(0, 0, s, h);
  // окно мастерской: мягкий холодный свет с одной стороны
  const wg = g.createRadialGradient(s * 0.2, h * 0.4, 10, s * 0.2, h * 0.4, 260);
  wg.addColorStop(0, 'rgba(190,215,240,0.75)'); wg.addColorStop(0.5, 'rgba(150,180,215,0.25)'); wg.addColorStop(1, 'rgba(150,180,215,0)');
  g.fillStyle = wg; g.fillRect(0, 0, s, h);
  g.globalCompositeOperation = 'lighter';
  const cols = ['255,207,138', '255,230,192', '255,157,92', '159,208,255'];
  for (let i = 0; i < 46; i++) {
    const x = tr() * s, y = h * (0.22 + tr() * 0.36), r = 8 + tr() * 30;
    const c = cols[(tr() * cols.length) | 0], a = 0.1 + tr() * 0.3;
    const bg = g.createRadialGradient(x, y, r * 0.55, x, y, r);
    bg.addColorStop(0, `rgba(${c},${a})`); bg.addColorStop(0.85, `rgba(${c},${a * 0.9})`); bg.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = bg; g.beginPath(); g.arc(x, y, r, 0, 6.3); g.fill();
  }
}, { srgb: true }, 512);
texBackdrop.wrapT = THREE.ClampToEdgeWrapping;

// ---------- палитры и материалы ----------
const STYLE_NAMES = ['Макет', 'Крашеное дерево', 'Пластилин'];
const PAL = [
  { // макет моделиста: приглушённые краски, матовая присыпка
    grassA: 0x637c38, grassB: 0x748c40, sand: 0xb89862, soil: 0x5f4129, rock: 0x928e86, rockDark: 0x716c66,
    trunk: 0x6b4a30, pine: 0x345c38, leaf: 0x587f36, hide: 0xb88c5a, hideDark: 0x7a5434, bone: 0xefe6cf,
    skin: 0xd9a47c, fur1: 0x7a4f2e, fur2: 0xa46b3b, fur3: 0x4f3626, hair: 0x2e221a, water: 0x1c6f78,
    smoke: 0xdedad2, cloud: 0xe2dfd7, berry: 0xb3262b, mammoth: 0x6f4a33, flower: 0xe9c94a, flowerW: 0xf4f1e6,
    base: 0x2c2019, spring: 0x3fb3b0,
  },
  { // крашеные деревянные кубики: чистые игрушечные цвета, лак
    grassA: 0x58a542, grassB: 0x6db44c, sand: 0xe0b259, soil: 0xdbab70, rock: 0x9aa4ae, rockDark: 0x7d8893,
    trunk: 0x9b6234, pine: 0x2f9e5b, leaf: 0x4fb84a, hide: 0xe3703a, hideDark: 0xb24a25, bone: 0xfff3d6,
    skin: 0xf2c79b, fur1: 0xc0562b, fur2: 0xe0a12f, fur3: 0x2f7fbf, hair: 0x3a2a20, water: 0x2f8fd6,
    smoke: 0xeceae4, cloud: 0xeeece6, berry: 0xe0303a, mammoth: 0xa4673a, flower: 0xffd23a, flowerW: 0xffffff,
    base: 0x2c2019, spring: 0x57c8e8,
  },
  { // пластилин: сочные цвета, неровности, отпечатки
    grassA: 0x4fb04e, grassB: 0x66bf55, sand: 0xe2a655, soil: 0x9a5a36, rock: 0x978fab, rockDark: 0x77708f,
    trunk: 0x8a5132, pine: 0x2fae7a, leaf: 0x45c25d, hide: 0xf08a4b, hideDark: 0xc9602f, bone: 0xfff1dc,
    skin: 0xf4b58a, fur1: 0xd2603a, fur2: 0xf0a43a, fur3: 0x8c4a2f, hair: 0x40261c, water: 0x37b6e0,
    smoke: 0xe9e2d8, cloud: 0xece4d8, berry: 0xef3d55, mammoth: 0xb0683f, flower: 0xffd84a, flowerW: 0xfffaf0,
    base: 0x2c2019, spring: 0x6fe0e6,
  },
];
const BUMPY = new Set(['grassA', 'grassB', 'pine', 'leaf', 'cloud', 'smoke', 'sand']);
const WATERY = new Set(['water', 'spring']);

function wobble(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed += normalize(objectNormal) * (
        sin(position.x * 9.0 + position.y * 7.0) * cos(position.z * 8.0 - position.y * 5.0) * 0.011 +
        sin(position.x * 2.3 + position.z * 1.7 + position.y * 2.9) * 0.022);`);
  };
  return mat;
}
function makeMat(style, slot, hex) {
  const color = new THREE.Color(hex);
  if (WATERY.has(slot)) {
    return new THREE.MeshPhysicalMaterial({
      color, roughness: style === 2 ? 0.22 : 0.05, clearcoat: 1, clearcoatRoughness: 0.06,
      envMapIntensity: [1.7, 1.3, 1.1][style],
      bumpMap: style === 2 ? texClay : null, bumpScale: 1.2,
    });
  }
  if (style === 0) {
    const figure = ['skin', 'fur1', 'fur2', 'fur3', 'hair', 'base', 'bone', 'berry', 'mammoth'].includes(slot);
    return new THREE.MeshStandardMaterial({
      color, roughness: figure ? 0.55 : 0.96, metalness: 0, map: BUMPY.has(slot) ? texFlock : null,
      bumpMap: texSpeckle, bumpScale: BUMPY.has(slot) ? 3.2 : 0.7, envMapIntensity: figure ? 0.7 : 0.3,
    });
  }
  if (style === 1) {
    return new THREE.MeshPhysicalMaterial({
      color, roughness: 0.36, clearcoat: 0.75, clearcoatRoughness: 0.22, map: texWood, envMapIntensity: 0.95,
    });
  }
  return wobble(new THREE.MeshPhysicalMaterial({
    color, roughness: 0.72, sheen: 0.22, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xffffff),
    bumpMap: texClay, bumpScale: 2.6, envMapIntensity: 0.32,
  }));
}
const SHARED = { // одинаковые во всех стилях
  black: new THREE.MeshBasicMaterial({ color: 0x0b0806 }),
  flameO: new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(3.2, 0.9, 0.12) }),
  flameY: new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(3.6, 2.2, 0.5) }),
  glow: new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.5, 2.4, 3.0) }),
};
const MATS = PAL.map((p, i) => {
  const out = {};
  for (const k in p) out[k] = makeMat(i, k, p[k]);
  return Object.assign(out, SHARED);
});

// ---------- сборка мешей ----------
const allMeshes = [];
const styleOnly = [];
const GEO = {
  sphere: new THREE.SphereGeometry(1, 20, 14),
  ico1: new THREE.IcosahedronGeometry(1, 1),
  ico2: new THREE.IcosahedronGeometry(1, 2),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 16),
  cone: new THREE.ConeGeometry(1, 1, 10),
  caps: new THREE.CapsuleGeometry(1, 1, 5, 12),
};
const boxCache = new Map();
function rbox(w, h, d, r) {
  const k = [w, h, d, r].join();
  if (!boxCache.has(k)) boxCache.set(k, new RoundedBoxGeometry(w, h, d, 3, r));
  return boxCache.get(k);
}
function add(parent, geo, slot, o = {}) {
  const m = new THREE.Mesh(geo, MATS[style][slot]);
  m.userData.slot = slot;
  if (o.p) m.position.set(o.p[0], o.p[1], o.p[2]);
  if (o.s !== undefined) Array.isArray(o.s) ? m.scale.set(o.s[0], o.s[1], o.s[2]) : m.scale.setScalar(o.s);
  if (o.r) m.rotation.set(o.r[0], o.r[1], o.r[2]);
  m.castShadow = o.cast !== false;
  m.receiveShadow = o.recv !== false;
  if (o.only) { m.userData.only = o.only; styleOnly.push(m); }
  allMeshes.push(m);
  parent.add(m);
  return m;
}
function grp(parent, x = 0, y = 0, z = 0) { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; }

const world = grp(scene);
const OBST = [];   // круги, которые жители обходят
const SPOTS = [];  // точки интереса
const swayers = []; // кроны, которые покачиваются

function tile(gx, gz, top, parent = world) {
  const g = grp(parent, gx * T, 0, gz * T);
  add(g, rbox(3.86, 1.0, 3.86, 0.2), 'soil', { p: [0, -0.6, 0] });
  add(g, rbox(3.86, 0.34, 3.86, 0.15), top, { p: [0, -0.15, 0] });
  return g;
}
function pine(p, x, z, s = 1) {
  const g = grp(p, x, GY, z); g.scale.setScalar(s); g.rotation.y = R(0, 6);
  add(g, GEO.cyl, 'trunk', { p: [0, 0.22, 0], s: [0.09, 0.44, 0.09] });
  const top = grp(g, 0, 0.4, 0);
  add(top, GEO.cone, 'pine', { p: [0, 0.38, 0], s: [0.56, 0.8, 0.56] });
  add(top, GEO.cone, 'pine', { p: [0, 0.88, 0], s: [0.44, 0.7, 0.44] });
  add(top, GEO.cone, 'pine', { p: [0, 1.32, 0], s: [0.3, 0.6, 0.3] });
  swayers.push({ o: top, ph: R(0, 6), a: 0.035 });
  return g;
}
function roundTree(p, x, z, s = 1) {
  const g = grp(p, x, GY, z); g.scale.setScalar(s); g.rotation.y = R(0, 6);
  add(g, GEO.cyl, 'trunk', { p: [0, 0.4, 0], s: [0.1, 0.8, 0.1] });
  const top = grp(g, 0, 0.8, 0);
  add(top, GEO.sphere, 'leaf', { p: [0, 0.35, 0], s: 0.52 });
  add(top, GEO.sphere, 'leaf', { p: [0.34, 0.16, 0.1], s: 0.36 });
  add(top, GEO.sphere, 'leaf', { p: [-0.3, 0.2, -0.12], s: 0.38 });
  add(top, GEO.sphere, 'leaf', { p: [0.02, 0.2, 0.33], s: 0.3 });
  swayers.push({ o: top, ph: R(0, 6), a: 0.05 });
  return g;
}
function rock(p, x, z, s = 0.4, slot = 'rock') {
  return add(p, GEO.ico1, slot, { p: [x, GY + s * 0.32, z], s: [s * R(0.8, 1.25), s * R(0.55, 0.9), s * R(0.8, 1.25)], r: [R(0, 3), R(0, 3), R(0, 3)] });
}
function bush(p, x, z, s = 1, berries = true) {
  const g = grp(p, x, GY, z); g.scale.setScalar(s);
  add(g, GEO.sphere, 'leaf', { p: [0, 0.16, 0], s: [0.26, 0.22, 0.26] });
  add(g, GEO.sphere, 'leaf', { p: [0.2, 0.12, 0.05], s: 0.18 });
  add(g, GEO.sphere, 'leaf', { p: [-0.18, 0.12, -0.06], s: 0.19 });
  if (berries) for (let i = 0; i < 6; i++) {
    const a = R(0, 6.28), rr = R(0.12, 0.26);
    add(g, GEO.sphere, 'berry', { p: [Math.cos(a) * rr, R(0.14, 0.33), Math.sin(a) * rr], s: 0.045, cast: false });
  }
  return g;
}
function flowers(p, x0, z0, n) {
  for (let i = 0; i < n; i++) {
    add(p, GEO.sphere, pick(['flower', 'flowerW', 'flowerW', 'berry']), { p: [x0 + R(-1.7, 1.7), GY + 0.035, z0 + R(-1.7, 1.7)], s: [0.05, 0.035, 0.05], cast: false });
  }
}
const huts = [];
function hut(p, x, z, rot, s = 1) {
  const g = grp(p, x, GY, z); g.rotation.y = rot; g.scale.setScalar(s);
  add(g, GEO.cone, 'hide', { p: [0, 0.675, 0], s: [0.8, 1.35, 0.8] });
  const ring = add(g, new THREE.TorusGeometry(0.52, 0.04, 6, 22), 'hideDark', { p: [0, 0.47, 0], r: [Math.PI / 2, 0, 0] });
  ring.castShadow = false;
  add(g, new THREE.TorusGeometry(0.3, 0.032, 6, 18), 'hideDark', { p: [0, 0.85, 0], r: [Math.PI / 2, 0, 0], cast: false });
  add(g, GEO.sphere, 'black', { p: [0, 0.27, 0.57], s: [0.24, 0.36, 0.14], cast: false, recv: false });
  for (let i = 0; i < 3; i++) add(g, GEO.cyl, 'trunk', { p: [0, 1.38, 0], s: [0.022, 0.5, 0.022], r: [0.32, i * 2.1, 0.3] });
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * 6.28 + 0.6; if (Math.abs(Math.sin(a)) < 0.3 && Math.cos(a) > 0) continue;
    add(g, GEO.ico1, pick(['rock', 'rockDark']), { p: [Math.sin(a) * 0.84, 0.06, Math.cos(a) * 0.84], s: [0.11, 0.08, 0.1], r: [R(0, 3), R(0, 3), 0] });
  }
  OBST.push({ x, z, r: 0.98 * s });
  const d = 1.2 * s;
  SPOTS.push({ type: 'hut', x: x + Math.sin(rot) * d, z: z + Math.cos(rot) * d, r: 0.1, fx: x, fz: z, w: 1 });
  huts.push({ g, x, z, rot });
  return g;
}
function logPile(p, x, z, rot) {
  const g = grp(p, x, GY, z); g.rotation.y = rot;
  [[-0.12, 0.07], [0.12, 0.07], [0, 0.07 + 0.19], [0.24, 0.07 + 0.01], [-0.24, 0.07]].forEach(([dx, y], i) => {
    add(g, GEO.cyl, 'trunk', { p: [dx * 0.95, y, 0], s: [0.085, 0.9, 0.085], r: [Math.PI / 2, 0, 0] });
  });
}
function rack(p, x, z, rot) {
  const g = grp(p, x, GY, z); g.rotation.y = rot;
  add(g, GEO.cyl, 'trunk', { p: [-0.5, 0.33, 0], s: [0.03, 0.66, 0.03] });
  add(g, GEO.cyl, 'trunk', { p: [0.5, 0.33, 0], s: [0.03, 0.66, 0.03] });
  add(g, GEO.cyl, 'trunk', { p: [0, 0.64, 0], s: [0.022, 1.1, 0.022], r: [0, 0, Math.PI / 2] });
  ['hide', 'fur2', 'fur1'].forEach((sl, i) => add(g, rbox(0.24, 0.34, 0.03, 0.012), sl, { p: [-0.3 + i * 0.3, 0.45, 0], r: [0, 0, R(-0.08, 0.08)] }));
}

// --- жители ---
const villagers = [];
function makeFigure(parent, furSlot, withSpear) {
  const g = grp(parent);
  add(g, GEO.cyl, 'base', { p: [0, 0.012, 0], s: [0.125, 0.024, 0.125], only: [0] });
  const body = grp(g);
  add(body, new THREE.CapsuleGeometry(0.085, 0.13, 5, 12), furSlot, { p: [0, 0.2, 0] });
  add(body, GEO.sphere, 'skin', { p: [0, 0.385, 0], s: 0.088 });
  add(body, GEO.sphere, 'hair', { p: [0, 0.415, -0.02], s: [0.094, 0.075, 0.094] });
  const armL = grp(body, -0.1, 0.29, 0), armR = grp(body, 0.1, 0.29, 0);
  add(armL, new THREE.CapsuleGeometry(0.027, 0.09, 4, 8), 'skin', { p: [0, -0.07, 0], only: [0, 2] });
  add(armR, new THREE.CapsuleGeometry(0.027, 0.09, 4, 8), 'skin', { p: [0, -0.07, 0], only: [0, 2] });
  add(g, GEO.cyl, 'skin', { p: [-0.04, 0.05, 0], s: [0.03, 0.09, 0.03], only: [0, 2] });
  add(g, GEO.cyl, 'skin', { p: [0.04, 0.05, 0], s: [0.03, 0.09, 0.03], only: [0, 2] });
  if (withSpear) {
    add(body, GEO.cyl, 'trunk', { p: [0.14, 0.3, 0.02], s: [0.011, 0.56, 0.011] });
    add(body, GEO.cone, 'bone', { p: [0.14, 0.61, 0.02], s: [0.028, 0.08, 0.028] });
  }
  const carry = {
    log: add(body, GEO.cyl, 'trunk', { p: [0, 0.53, 0], s: [0.04, 0.3, 0.04], r: [0, 0, Math.PI / 2] }),
    berry: add(body, GEO.sphere, 'berry', { p: [0, 0.53, 0], s: 0.065 }),
    fish: add(body, GEO.sphere, 'bone', { p: [0, 0.52, 0], s: [0.05, 0.04, 0.13] }),
  };
  for (const k in carry) carry[k].visible = false;
  return { g, body, armL, armR, carry };
}
function addVillager(x, z) {
  const f = makeFigure(world, pick(['fur1', 'fur2', 'fur3', 'fur1', 'fur2']), rand() < 0.25);
  const s = R(0.95, 1.2); f.g.scale.setScalar(s);
  const v = Object.assign(f, { x, z, tx: x, tz: z, state: 'do', act: 'idle', timer: R(0, 1.5), speed: R(1.9, 2.8), k: (rand() * 8) | 0, carrying: null, spot: null, walkT: 0 });
  f.g.position.set(x, GY, z);
  villagers.push(v);
  return v;
}

// --- мамонт ---
function makeMammoth(parent) {
  const g = grp(parent);
  const body = grp(g);
  add(body, GEO.sphere, 'mammoth', { p: [0, 0.52, 0], s: [0.4, 0.36, 0.52] });
  add(body, GEO.sphere, 'fur3', { p: [0, 0.82, -0.02], s: [0.3, 0.14, 0.4] });
  const head = grp(body, 0, 0.6, 0.48);
  add(head, GEO.sphere, 'mammoth', { s: [0.27, 0.28, 0.26] });
  add(head, GEO.sphere, 'fur3', { p: [0, 0.24, -0.02], s: [0.17, 0.1, 0.16] });
  add(head, GEO.sphere, 'fur3', { p: [-0.27, 0.04, -0.08], s: [0.05, 0.17, 0.14] });
  add(head, GEO.sphere, 'fur3', { p: [0.27, 0.04, -0.08], s: [0.05, 0.17, 0.14] });
  add(head, new THREE.CapsuleGeometry(0.07, 0.2, 4, 8), 'mammoth', { p: [0, -0.2, 0.22], r: [0.35, 0, 0] });
  add(head, new THREE.CapsuleGeometry(0.055, 0.14, 4, 8), 'mammoth', { p: [0, -0.4, 0.27], r: [-0.25, 0, 0] });
  add(head, GEO.cone, 'bone', { p: [-0.13, -0.2, 0.28], s: [0.045, 0.36, 0.045], r: [1.15, 0, 0.12] });
  add(head, GEO.cone, 'bone', { p: [0.13, -0.2, 0.28], s: [0.045, 0.36, 0.045], r: [1.15, 0, -0.12] });
  add(head, GEO.sphere, 'black', { p: [-0.13, 0.08, 0.22], s: 0.028, cast: false });
  add(head, GEO.sphere, 'black', { p: [0.13, 0.08, 0.22], s: 0.028, cast: false });
  const legs = [[-0.2, 0.28], [0.2, 0.28], [-0.2, -0.28], [0.2, -0.28]].map(([x, z]) => add(g, GEO.cyl, 'mammoth', { p: [x, 0.17, z], s: [0.09, 0.34, 0.09] }));
  return { g, body, head, legs };
}

// ---------- остров ----------
// задний ряд
const tNW = tile(-1, -1, 'grassB'), tN = tile(0, -1, 'grassA'), tNE = tile(1, -1, 'grassB');
// средний ряд
tile(-1, 0, 'sand'); tile(0, 0, 'sand'); tile(1, 0, 'sand');
// передний ряд
tile(-1, 1, 'grassA'); tile(0, 1, 'grassB'); tile(1, 1, 'grassA');

// пещера на заднем кусочке
add(world, GEO.ico2, 'rock', { p: [0, 1.0, -4.5], s: [2.0, 1.85, 1.5], r: [0.3, 0.5, 0.1] });
add(world, GEO.ico2, 'rockDark', { p: [-1.35, 0.7, -4.5], s: [1.15, 1.2, 1.1], r: [1, 0.2, 0.4] });
add(world, GEO.ico2, 'rockDark', { p: [1.4, 0.8, -4.55], s: [1.25, 1.4, 1.15], r: [0.2, 1.2, 0.7] });
add(world, GEO.ico2, 'rock', { p: [0.25, 2.35, -4.6], s: [1.1, 0.8, 1.0], r: [0.6, 0.1, 0.9] });
add(world, GEO.sphere, 'black', { p: [0, 0.5, -3.08], s: [0.6, 0.78, 0.34], cast: false, recv: false });
[[-0.75, -2.75, 0.3], [0.8, -2.8, 0.34], [-1.7, -3.0, 0.28], [1.75, -3.1, 0.26]].forEach(([x, z, s]) => rock(world, x, z, s, 'rockDark'));
pine(world, -1.55, -5.5, 0.9); pine(world, 1.6, -5.55, 1.0);
OBST.push({ x: -1.4, z: -4.6, r: 1.45 }, { x: 1.45, z: -4.6, r: 1.5 }, { x: 0, z: -4.9, r: 1.75 });
SPOTS.push({ type: 'cave', x: 0, z: -2.35, r: 0.22, fx: 0, fz: -4, w: 2 });

// бивни-ворота перед пещерой
{
  const tg = new THREE.TorusGeometry(1.0, 0.065, 8, 18, Math.PI * 0.56);
  const a = add(world, tg, 'bone', { p: [0.16, GY, -1.75] });
  const b = add(world, tg, 'bone', { p: [-0.16, GY, -1.75], r: [0, Math.PI, 0] });
  a.rotation.y = 0; b.rotation.y = Math.PI;
}

// лес и скалы по углам заднего ряда
[[2.6, -2.9, 1], [3.5, -3.6, 1.15], [4.6, -3.0, 0.95], [5.4, -4.0, 1.1], [2.8, -4.7, 1.2], [4.0, -5.0, 1.0], [5.2, -5.3, 0.9], [3.3, -5.6, 0.85]].forEach(([x, z, s]) => pine(world, x, z, s));
[[-2.7, -3.3, 1.05], [-3.7, -4.6, 1.2], [-5.2, -5.2, 1.0], [-2.9, -5.5, 0.9]].forEach(([x, z, s]) => pine(world, x, z, s));
roundTree(world, -4.9, -3.2, 1.05); roundTree(world, -5.4, -4.1, 0.8);
rock(world, -4.2, -3.9, 0.7); rock(world, -3.5, -3.1, 0.38, 'rockDark'); rock(world, -4.9, -4.9, 0.45, 'rockDark'); rock(world, 4.9, -2.4, 0.3);
flowers(world, -4, -4, 10); flowers(world, 4, -4, 6);
SPOTS.push({ type: 'forest', x: 3.9, z: -2.5, r: 0.7, fx: 4, fz: -4, w: 2 }, { type: 'forest', x: -3.2, z: -2.5, r: 0.5, fx: -3.5, fz: -4.5, w: 1 });

// деревня
hut(world, 3.0, -1.0, -0.9, 1.0); hut(world, 5.0, 0.1, -1.5, 1.12); hut(world, 3.3, 1.25, -1.9, 0.9);
hut(world, -3.35, -0.75, 1.0, 1.05); hut(world, -4.85, 0.5, 1.5, 0.95);
rack(world, -3.1, 1.25, 0.3);
SPOTS.push({ type: 'rack', x: -3.1, z: 0.75, r: 0.3, fx: -3.1, fz: 1.25, w: 1 });
logPile(world, 1.25, -1.2, 0.5);
[[1.1, 0.35, 1.9], [-1.15, 0.2, 1.3], [0.2, 1.25, 0.2]].forEach(([x, z, r]) => add(world, GEO.cyl, 'trunk', { p: [x, GY + 0.07, z], s: [0.08, 0.6, 0.08], r: [Math.PI / 2, 0, r] }));

// костёр
const fire = grp(world, 0, GY, 0);
for (let i = 0; i < 10; i++) { const a = i / 10 * 6.28; add(fire, GEO.ico1, pick(['rock', 'rockDark']), { p: [Math.cos(a) * 0.42, 0.06, Math.sin(a) * 0.42], s: [0.12, 0.09, 0.11], r: [R(0, 3), R(0, 3), 0] }); }
for (let i = 0; i < 4; i++) add(fire, GEO.cyl, 'trunk', { p: [0, 0.12, 0], s: [0.05, 0.6, 0.05], r: [1.15, i * 1.57 + 0.4, 0] });
const flames = [
  add(fire, GEO.cone, 'flameO', { p: [0, 0.34, 0], s: [0.2, 0.52, 0.2], cast: false, recv: false }),
  add(fire, GEO.cone, 'flameY', { p: [0.04, 0.27, 0.03], s: [0.12, 0.36, 0.12], cast: false, recv: false }),
  add(fire, GEO.cone, 'flameO', { p: [-0.09, 0.24, -0.05], s: [0.1, 0.3, 0.1], cast: false, recv: false }),
];
const fireLight = new THREE.PointLight(0xff8a3c, 6, 11, 2);
fireLight.position.set(0, 0.7, 0); world.add(fireLight);
OBST.push({ x: 0, z: 0, r: 0.72 });
SPOTS.push({ type: 'fire', x: 0, z: 0, ring: 0.98, fx: 0, fz: 0, w: 4 });

// передний ряд: ягоды, пруд, мастерская
[[-4.6, 3.3], [-3.5, 4.6], [-5.1, 4.9], [-3.1, 3.2], [-4.2, 5.4]].forEach(([x, z]) => bush(world, x, z, R(0.9, 1.3)));
roundTree(world, -5.2, 3.9, 1.1); roundTree(world, -2.9, 5.3, 0.85);
rock(world, -2.6, 4.1, 0.3); flowers(world, -4, 4, 14);
SPOTS.push({ type: 'bush', x: -4.0, z: 3.9, r: 0.5, fx: -4.2, fz: 4.4, w: 2 });

const pondC = { x: 0, z: 4.05 };
add(world, GEO.cyl, 'sand', { p: [pondC.x, GY + 0.004, pondC.z], s: [1.08, 0.02, 1.02], cast: false });
add(world, GEO.cyl, 'water', { p: [pondC.x, GY + 0.012, pondC.z], s: [0.92, 0.03, 0.86], cast: false });
for (let i = 0; i < 9; i++) { const a = R(0, 6.28); add(world, GEO.cyl, 'pine', { p: [pondC.x + Math.cos(a) * 0.98, GY + 0.16, pondC.z + Math.sin(a) * 0.94], s: [0.016, R(0.24, 0.4), 0.016], r: [R(-0.15, 0.15), 0, R(-0.15, 0.15)], cast: false }); }
rock(world, 0.75, 3.2, 0.22); rock(world, -0.85, 4.75, 0.2, 'rockDark');
OBST.push({ x: pondC.x, z: pondC.z, r: 1.0 });
SPOTS.push({ type: 'pond', x: -1.62, z: 2.75, r: 0.12, fx: 0, fz: 4, w: 1 }, { type: 'pond', x: 1.62, z: 5.35, r: 0.12, fx: 0, fz: 4, w: 1 });
flowers(world, 0, 4, 8);

hut(world, 4.6, 4.9, -2.5, 0.92);
logPile(world, 3.0, 5.0, 1.2);
roundTree(world, 5.3, 3.0, 0.95);
add(world, GEO.ico1, 'rock', { p: [3.9, GY + 0.1, 3.3], s: [0.42, 0.13, 0.34], r: [0, 0.6, 0] });
[[3.6, 3.75], [4.25, 3.6], [3.8, 2.85]].forEach(([x, z]) => add(world, GEO.ico1, 'rockDark', { p: [x, GY + 0.04, z], s: [0.07, 0.05, 0.08], r: [R(0, 3), R(0, 3), 0] }));
SPOTS.push({ type: 'work', x: 3.4, z: 3.5, r: 0.25, fx: 3.9, fz: 3.3, w: 1 });
flowers(world, 4, 4, 8);

// мамонт ходит вокруг пруда, охотники то крадутся, то удирают
const mammoth = makeMammoth(world);
const MAM = { th: 0.5, dir: 1, timer: 9, gap: 1.2, k: 0, r: 1.45, x: 0, z: 0 };
const hunters = [0, 1, 2].map(() => { const f = makeFigure(world, pick(['fur1', 'fur3']), true); f.g.scale.setScalar(1.05); return f; });

for (let i = 0; i < 22; i++) addVillager(R(-5, 5), R(-1.6, 1.8));

// птицы: мелкие тени на земле сильно помогают иллюзии макета
const birds = [];
for (let i = 0; i < 5; i++) {
  const g = grp(world);
  const wl = add(g, GEO.cone, 'bone', { p: [-0.07, 0, 0], s: [0.05, 0.16, 0.012], r: [0, 0, Math.PI / 2] });
  const wr = add(g, GEO.cone, 'bone', { p: [0.07, 0, 0], s: [0.05, 0.16, 0.012], r: [0, 0, -Math.PI / 2] });
  birds.push({ g, wl, wr, r: R(3.5, 7), sp: R(0.25, 0.5) * (rand() < 0.5 ? 1 : -1), ph: R(0, 6.28), y: R(2.6, 3.6) });
}

// ---------- дым ----------
const smokes = [];
function smokeEmitter(parent, x, y, z, n, rise, size, slot, drift = 0.5) {
  const e = { puffs: [], rise, size, drift, on: true };
  for (let i = 0; i < n; i++) e.puffs.push({ m: add(parent, GEO.sphere, slot, { p: [x, y, z], s: 0.001, recv: false }), life: i / n, ox: x, oy: y, oz: z, ph: R(0, 6.28) });
  smokes.push(e);
  return e;
}
smokeEmitter(world, 0, GY + 0.6, 0, 9, 3.4, 0.3, 'smoke');

// ---------- кусочки в тумане ----------
const fogPieces = [];
const cloudMeshes = [];
function fogPiece(gx, gz, build) {
  const cx = gx * T, cz = gz * T;
  const hidden = grp(world); hidden.visible = false;
  const content = [];
  const t = tile(gx, gz, build.top, hidden);
  build.fill(hidden, cx, cz, content);
  const cg = grp(world, cx, 0, cz);
  const clouds = [];
  for (let i = 0; i < 11; i++) {
    const s = R(0.62, 1.0);
    const m = add(cg, GEO.sphere, 'cloud', { p: [R(-1.3, 1.3), R(0.2, 0.8) + (i < 3 ? 0.5 : 0), R(-1.3, 1.3)], s: [s, s * 0.78, s] });
    m.userData.piece = fogPieces.length;
    clouds.push({ m, s, ph: R(0, 6.28), bx: m.position.x, by: m.position.y, bz: m.position.z });
    cloudMeshes.push(m);
  }
  // тёмная подложка: под облаком угадывается пустое место под кусочек
  add(cg, rbox(3.86, 0.06, 3.86, 0.03), 'base', { p: [0, -1.06, 0], cast: false });
  fogPieces.push({ gx, gz, cx, cz, hidden, tile: t, content, cg, clouds, open: false, build });
}
fogPiece(2, 0, {
  top: 'sand',
  fill(p, cx, cz, content) { // горячий источник
    const g = grp(p, cx, 0, cz);
    add(g, GEO.cyl, 'spring', { p: [0, GY + 0.014, 0], s: [1.0, 0.03, 0.9], cast: false });
    for (let i = 0; i < 13; i++) { const a = i / 13 * 6.28; content.push(add(g, GEO.ico1, pick(['rock', 'rockDark']), { p: [Math.cos(a) * 1.08, GY + 0.08, Math.sin(a) * 0.98], s: [R(0.14, 0.24), R(0.1, 0.18), R(0.14, 0.22)], r: [R(0, 3), R(0, 3), 0] })); }
    content.push(pine(g, 1.45, -1.4, 0.9), pine(g, -1.5, -1.45, 0.75), bush(g, 1.45, 1.4, 1.1, false));
  },
  onOpen(pc) {
    const e = smokeEmitter(world, pc.cx, GY + 0.1, pc.cz, 7, 1.7, 0.24, 'smoke', 0.25);
    e.puffs.forEach((p) => { p.ox += R(-0.5, 0.5); p.oz += R(-0.4, 0.4); });
    OBST.push({ x: pc.cx + 1.45, z: pc.cz - 1.4, r: 0.3 });
    SPOTS.push({ type: 'spring', x: pc.cx, z: pc.cz, r: 0.55, fx: pc.cx, fz: pc.cz, w: 5 });
  },
});
fogPiece(-2, 0, {
  top: 'grassA',
  fill(p, cx, cz, content) { // круг стоячих камней
    const g = grp(p, cx, 0, cz);
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * 6.28 + 0.3, h = R(0.8, 1.2);
      content.push(add(g, rbox(0.34, 1.2, 0.24, 0.07), i % 2 ? 'rock' : 'rockDark', { p: [Math.cos(a) * 1.25, GY + h * 0.5, Math.sin(a) * 1.25], s: [1, h / 1.2, 1], r: [R(-0.06, 0.06), -a + 1.57, R(-0.08, 0.08)] }));
    }
    content.push(add(g, rbox(0.5, 0.5, 0.5, 0.12), 'rock', { p: [0, GY + 0.22, 0], r: [0, 0.6, 0] }));
    const glow = add(g, GEO.ico1, 'glow', { p: [0, GY + 0.78, 0], s: 0.15, cast: false, recv: false });
    glow.userData.spin = true; content.push(glow);
    const l = new THREE.PointLight(0x66ddff, 0, 6, 2); l.position.set(0, 1.0, 0); g.add(l);
    this.light = l; this.glow = glow;
    flowers(g, 0, 0, 10);
  },
  onOpen(pc) {
    pc.build.light.intensity = 5;
    OBST.push({ x: pc.cx, z: pc.cz, r: 0.5 });
    SPOTS.push({ type: 'stones', x: pc.cx, z: pc.cz, ring: 0.8, fx: pc.cx, fz: pc.cz, w: 5 });
  },
});
fogPiece(2, 1, {
  top: 'grassB',
  fill(p, cx, cz, content) { // ягодная роща
    const g = grp(p, cx, 0, cz);
    [[-1.1, -1.0], [0.2, -1.3], [1.2, -0.4], [-0.6, 0.3], [0.9, 1.0], [-1.3, 1.2], [0.0, 1.5]].forEach(([x, z]) => content.push(bush(g, x, z, R(1.1, 1.5))));
    content.push(roundTree(g, 1.35, -1.4, 1.15), roundTree(g, -1.45, -0.1, 0.9));
    flowers(g, 0, 0, 12);
  },
  onOpen(pc) { SPOTS.push({ type: 'bush', x: pc.cx, z: pc.cz + 0.5, r: 0.7, fx: pc.cx, fz: pc.cz, w: 5 }); },
});

// ---------- стол мастерской ----------
const desk = grp(scene, 0, -1.1, 0);
function fixed(parent, geo, mat, p, s, r, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(p[0], p[1], p[2]);
  if (s) Array.isArray(s) ? m.scale.set(s[0], s[1], s[2]) : m.scale.setScalar(s);
  if (r) m.rotation.set(r[0], r[1], r[2]);
  m.castShadow = shadow; m.receiveShadow = true; parent.add(m); return m;
}
const deskMat = new THREE.MeshStandardMaterial({ map: texDesk, roughness: 0.55 });
fixed(desk, new THREE.PlaneGeometry(220, 220), deskMat, [0, 0, 0], null, [-Math.PI / 2, 0, 0], false);
fixed(desk, new THREE.PlaneGeometry(30, 20.6), new THREE.MeshStandardMaterial({ map: texMat, roughness: 0.85 }), [0, 0.012, 0.6], null, [-Math.PI / 2, 0, 0], false);
const jarGeo = new THREE.CylinderGeometry(1, 1, 1, 28);
function jar(x, z, hex, s = 1) {
  fixed(desk, jarGeo, new THREE.MeshPhysicalMaterial({ color: hex, roughness: 0.12, clearcoat: 1 }), [x, 1.3 * s, z], [1.3 * s, 2.6 * s, 1.3 * s]);
  fixed(desk, jarGeo, new THREE.MeshStandardMaterial({ color: 0x1b1b1d, roughness: 0.4 }), [x, 2.8 * s, z], [1.36 * s, 0.42 * s, 1.36 * s]);
}
jar(-12.5, -12.5, 0xc7402d); jar(-16, -9, 0xe8b93a, 0.9); jar(13, -13.5, 0x2f6fb0, 1.05); jar(16.6, -9.5, 0xf2f2ee, 0.85); jar(-17.5, 6, 0x3c8f5a, 0.8);
// кисть
const brush = grp(desk, 3, 0.36, -14.2); brush.rotation.y = 0.12;
fixed(brush, jarGeo, new THREE.MeshPhysicalMaterial({ color: 0xb5352b, roughness: 0.3, clearcoat: 0.8 }), [0, 0, 0], [0.3, 9, 0.3], [0, 0, Math.PI / 2]);
fixed(brush, jarGeo, new THREE.MeshStandardMaterial({ color: 0xc9c9cf, roughness: 0.25, metalness: 0.9 }), [5.1, 0, 0], [0.34, 1.3, 0.34], [0, 0, Math.PI / 2]);
fixed(brush, new THREE.ConeGeometry(0.36, 1.5, 14), new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.9 }), [6.45, 0, 0], null, [0, 0, -Math.PI / 2]);
// линейка и карандаш на переднем плане: крупные размытые предметы задают масштаб
fixed(desk, rbox(17, 0.1, 1.7, 0.04), new THREE.MeshStandardMaterial({ color: 0xbfc3c9, roughness: 0.3, metalness: 0.85 }), [-3, 0.07, 13.2], null, [0, 0.06, 0]);
const pencil = grp(desk, 14.5, 0.3, 8.5); pencil.rotation.y = 1.05;
fixed(pencil, new THREE.CylinderGeometry(0.3, 0.3, 9, 6), new THREE.MeshPhysicalMaterial({ color: 0xf2b21b, roughness: 0.35, clearcoat: 0.6 }), [0, 0, 0], null, [0, 0, Math.PI / 2]);
fixed(pencil, new THREE.ConeGeometry(0.3, 1.0, 6), new THREE.MeshStandardMaterial({ color: 0xe8c9a0, roughness: 0.8 }), [5.0, 0, 0], null, [0, 0, -Math.PI / 2]);
fixed(pencil, new THREE.ConeGeometry(0.11, 0.36, 6), new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.5 }), [5.32, 0, 0], null, [0, 0, -Math.PI / 2]);

const backdropMat = new THREE.MeshBasicMaterial({ map: texBackdrop, side: THREE.BackSide, fog: false });
const backdrop = new THREE.Mesh(new THREE.SphereGeometry(110, 40, 20), backdropMat);
backdrop.position.y = 8; scene.add(backdrop);

// ---------- свет ----------
const sun = new THREE.DirectionalLight(0xfff0dc, 3.0);
sun.position.set(-9, 16, 8);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 50 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 2.5;
scene.add(sun);
const hemi = new THREE.HemisphereLight(0xdde8ff, 0x8c6a48, 0.5);
scene.add(hemi);
const hutLights = [huts[1], huts[3]].map((h) => { const l = new THREE.PointLight(0xffa050, 0, 6, 2); l.position.set(h.x + Math.sin(h.rot) * 0.8, 0.5, h.z + Math.cos(h.rot) * 0.8); world.add(l); return l; });

// ---------- стили ----------
function applyStyle(i) {
  const M = MATS[i];
  for (let k = 0; k < allMeshes.length; k++) { const m = allMeshes[k]; m.material = M[m.userData.slot]; }
  for (let k = 0; k < styleOnly.length; k++) { const m = styleOnly[k]; m.visible = m.userData.only.includes(i); }
}
applyStyle(0);

// ---------- постобработка: тилт-шифт ----------
let rt = null;
const post = new THREE.ShaderMaterial({
  depthTest: false, depthWrite: false,
  uniforms: {
    tColor: { value: null }, tDepth: { value: null }, uTexel: { value: new THREE.Vector2() },
    uNear: { value: camera.near }, uFar: { value: camera.far }, uFocus: { value: 26 },
    uRange: { value: 1.1 }, uFalloff: { value: 5.5 }, uMaxBlur: { value: 12 },
    uCompare: { value: 0 }, uTime: { value: 0 }, uExposure: { value: 0.96 }, uSat: { value: 1.16 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: `
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 uTexel;
    uniform float uNear, uFar, uFocus, uRange, uFalloff, uMaxBlur, uCompare, uTime, uExposure, uSat;
    float viewDist(vec2 uv){ float d = texture2D(tDepth, uv).x; return (uNear * uFar) / (uFar - d * (uFar - uNear)); }
    float coc(vec2 uv){ return clamp((abs(viewDist(uv) - uFocus) - uRange) / uFalloff, 0.0, 1.0) * uMaxBlur; }
    vec2 keep(vec2 uv){
      if (uCompare > 0.5) { float t = floor(vUv.x * 3.0); uv.x = clamp(uv.x, t / 3.0 + uTexel.x, (t + 1.0) / 3.0 - uTexel.x); }
      return clamp(uv, vec2(0.0), vec2(1.0));
    }
    vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      float c = coc(vUv);
      vec3 col;
      if (c < 0.5) { col = texture2D(tColor, vUv).rgb; }
      else {
        vec3 acc = vec3(0.0); float ws = 0.0; float jit = hash(vUv * 531.0 + uTime) * 6.2831853;
        for (int i = 0; i < 40; i++) {
          float fi = float(i);
          float r = sqrt((fi + 0.5) / 40.0);
          float a = fi * 2.39996323 + jit;
          vec2 uv = keep(vUv + vec2(cos(a), sin(a)) * r * c * uTexel);
          vec3 s = texture2D(tColor, uv).rgb;
          float sc = coc(uv);
          float w = mix(0.12, 1.0, smoothstep(r * c - 1.5, r * c + 0.5, sc));
          w *= 1.0 + dot(s, vec3(0.3, 0.5, 0.2)) * 0.6; // яркие точки дают круглые блики
          acc += s * w; ws += w;
        }
        col = acc / ws;
      }
      col *= uExposure;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = max(mix(vec3(l), col, uSat), 0.0);
      col = aces(col);
      vec2 q = vUv;
      if (uCompare > 0.5) q.x = fract(vUv.x * 3.0);
      float vig = smoothstep(1.25, 0.35, length((q - 0.5) * vec2(1.15, 1.3)));
      col *= mix(0.62, 1.0, vig);
      col = pow(col, vec3(1.0 / 2.2));
      col += (hash(vUv * 917.0 + uTime) - 0.5) * 0.022;
      if (uCompare > 0.5) {
        float d = min(abs(vUv.x - 1.0 / 3.0), abs(vUv.x - 2.0 / 3.0));
        col = mix(vec3(0.05, 0.04, 0.03), col, smoothstep(0.0008, 0.0022, d));
      }
      gl_FragColor = vec4(col, 1.0);
    }`,
});
const postScene = new THREE.Scene();
const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const postQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), post);
postQuad.frustumCulled = false; postScene.add(postQuad);

let W = 1, H = 1;
function resize() {
  const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(w, h, false);
  W = Math.max(2, Math.floor(w * pixelRatio)); H = Math.max(2, Math.floor(h * pixelRatio));
  if (rt) { rt.depthTexture.dispose(); rt.dispose(); }
  rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(W, H) });
  post.uniforms.tColor.value = rt.texture;
  post.uniforms.tDepth.value = rt.depthTexture;
  post.uniforms.uTexel.value.set(1 / W, 1 / H);
}
window.addEventListener('resize', resize);
resize();

// ---------- состояние интерфейса ----------
const ui = { mode: 0, compare: false, evening: false, eveK: 0, tilt: true, tiltK: 1 };
const $ = (id) => document.getElementById(id);
function setMode(i) {
  ui.compare = i === 3;
  if (!ui.compare) { ui.mode = i; style = i; applyStyle(i); }
  document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.mode === i)));
  $('compare-labels').hidden = !ui.compare;
  document.body.classList.toggle('is-compare', ui.compare);
}
document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(+b.dataset.mode)));
function toggle(id, key) { ui[key] = !ui[key]; $(id).setAttribute('aria-pressed', String(ui[key])); }
$('btn-evening').addEventListener('click', () => toggle('btn-evening', 'evening'));
$('btn-tilt').addEventListener('click', () => toggle('btn-tilt', 'tilt'));
$('btn-hide').addEventListener('click', () => document.body.classList.add('ui-hidden'));
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k >= '1' && k <= '4') setMode(+k - 1);
  else if (k === 'e' || k === 'у') toggle('btn-evening', 'evening');
  else if (k === 't' || k === 'е') toggle('btn-tilt', 'tilt');
  else if (k === 'h' || k === 'р') document.body.classList.toggle('ui-hidden');
});

// ---------- клики по облакам ----------
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let down = null;
function toNdc(e) {
  const r = canvas.getBoundingClientRect();
  let x = (e.clientX - r.left) / r.width; const y = (e.clientY - r.top) / r.height;
  if (ui.compare) x = (x * 3) % 1;
  ndc.set(x * 2 - 1, -(y * 2 - 1));
}
function cloudAt(e) {
  toNdc(e);
  camera.aspect = (ui.compare ? W / 3 : W) / H; camera.zoom = ui.compare ? 0.62 : 1; camera.updateProjectionMatrix();
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(cloudMeshes.filter((m) => m.visible), false)[0];
  return hit ? fogPieces[hit.object.userData.piece] : null;
}
canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; document.body.classList.remove('ui-hidden'); });
canvas.addEventListener('pointerup', (e) => {
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
  const pc = cloudAt(e); if (pc && !pc.open) reveal(pc);
});
canvas.addEventListener('pointermove', (e) => { if (e.buttons) return; const pc = cloudAt(e); canvas.style.cursor = pc && !pc.open ? 'pointer' : 'grab'; });

const tweens = [];
function tween(delay, dur, fn, done) { tweens.push({ t: -delay, dur, fn, done }); }
function reveal(pc) {
  pc.open = true;
  pc.clouds.forEach((c, i) => {
    const dx = c.bx, dz = c.bz, d = Math.hypot(dx, dz) + 0.001;
    tween(i * 0.025, 0.55, (k) => {
      const e = 1 - Math.pow(1 - k, 3);
      c.m.position.set(c.bx + dx / d * e * 1.6, c.by + e * 1.1, c.bz + dz / d * e * 1.6);
      c.m.scale.set(c.s, c.s * 0.78, c.s).multiplyScalar(1 - e);
    }, () => { c.m.visible = false; });
  });
  pc.hidden.visible = true;
  pc.tile.position.y = 5; pc.tile.scale.setScalar(0.6);
  pc.content.forEach((o) => { o.userData.s0 = o.scale.clone(); o.scale.setScalar(0.0001); });
  tween(0.2, 0.75, (k) => { const e = easeOutBack(k); pc.tile.position.y = lerp(5, 0, Math.min(1, e)); pc.tile.scale.setScalar(lerp(0.6, 1, e)); });
  pc.content.forEach((o, i) => tween(0.75 + i * 0.045, 0.6, (k) => o.scale.copy(o.userData.s0).multiplyScalar(Math.max(0.0001, easeOutElastic(k)))));
  tween(0.9, 0.01, () => {}, () => {
    pc.build.onOpen(pc);
    const spot = SPOTS[SPOTS.length - 1];
    villagers.map((v) => ({ v, d: Math.hypot(v.x - pc.cx, v.z - pc.cz) })).sort((a, b) => a.d - b.d).slice(0, 6).forEach(({ v }) => { if (v.state !== 'inside') goTo(v, spot); });
  });
  if (fogPieces.every((p) => p.open)) $('hint').classList.add('done');
}

// ---------- логика жителей (12 раз в секунду) ----------
const HOP = [0, 0.065, 0.095, 0.045];
function weightedSpot(exclude) {
  let sum = 0; for (const s of SPOTS) if (s !== exclude) sum += s.w;
  let r = rand() * sum;
  for (const s of SPOTS) { if (s === exclude) continue; r -= s.w; if (r <= 0) return s; }
  return SPOTS[0];
}
function goTo(v, s) {
  v.spot = s; v.state = 'walk'; v.walkT = 0; v.g.visible = true;
  if (s.ring) { const a = rand() * 6.28; v.tx = s.x + Math.cos(a) * s.ring; v.tz = s.z + Math.sin(a) * s.ring; }
  else { v.tx = s.x + R(-s.r, s.r); v.tz = s.z + R(-s.r, s.r); }
  resetPose(v);
}
function resetPose(v) {
  v.body.rotation.set(0, 0, 0); v.body.position.y = 0; v.body.scale.set(1, 1, 1);
  v.armL.rotation.set(0, 0, 0); v.armR.rotation.set(0, 0, 0);
  for (const k in v.carry) v.carry[k].visible = v.carrying === k;
  if (v.carrying) { v.armL.rotation.z = -2.7; v.armR.rotation.z = 2.7; }
}
function avoid(v) {
  for (let i = 0; i < OBST.length; i++) {
    const o = OBST[i], dx = v.x - o.x, dz = v.z - o.z, d = Math.hypot(dx, dz);
    if (d < o.r && d > 1e-4) { v.x = o.x + dx / d * o.r; v.z = o.z + dz / d * o.r; }
  }
  const dx = v.x - MAM.x, dz = v.z - MAM.z, d = Math.hypot(dx, dz);
  if (d < 0.8 && d > 1e-4) { v.x = MAM.x + dx / d * 0.8; v.z = MAM.z + dz / d * 0.8; }
}
function arrive(v) {
  const s = v.spot; v.state = 'do'; v.k = 0;
  v.g.rotation.y = Math.atan2(s.fx - v.x, s.fz - v.z);
  const t = s.type;
  if (t === 'fire') { if (v.carrying) { v.carrying = null; v.act = 'cheer'; v.timer = R(0.8, 1.4); } else { v.act = rand() < 0.5 ? 'sit' : 'cheer'; v.timer = R(1.2, 3); } }
  else if (t === 'forest') { v.act = 'work'; v.timer = R(1.2, 2); v.next = 'log'; }
  else if (t === 'bush') { v.act = 'work'; v.timer = R(1, 1.8); v.next = 'berry'; }
  else if (t === 'pond') { v.act = 'work'; v.timer = R(1.5, 2.8); v.next = rand() < 0.7 ? 'fish' : null; }
  else if (t === 'cave' || t === 'hut') { v.act = 'inside'; v.timer = R(1.2, 3); v.g.visible = false; }
  else if (t === 'spring') { v.act = 'bathe'; v.timer = R(4, 7); }
  else if (t === 'stones') { v.act = 'bow'; v.timer = R(2, 3.5); }
  else { v.act = 'work'; v.timer = R(1.2, 2.2); }
  resetPose(v);
}
function tickVillager(v) {
  v.k++;
  if (v.state === 'walk') {
    v.walkT += STEP;
    let dx = v.tx - v.x, dz = v.tz - v.z; const d = Math.hypot(dx, dz);
    if (d < 0.16 || v.walkT > 8) { v.x = lerp(v.x, v.tx, d < 0.16 ? 1 : 0); arrive(v); v.g.position.set(v.x, GY, v.z); return; }
    dx /= d; dz /= d;
    const st = Math.min(d, v.speed * (v.carrying ? 0.8 : 1) * STEP);
    v.x += dx * st; v.z += dz * st; avoid(v);
    v.g.rotation.y = Math.atan2(dx, dz);
    v.g.position.set(v.x, GY + HOP[v.k & 3], v.z);
    v.body.rotation.x = 0.22;
    if (!v.carrying) { const sw = (v.k & 3) < 2 ? 0.9 : -0.9; v.armL.rotation.x = sw; v.armR.rotation.x = -sw; }
    return;
  }
  v.timer -= STEP;
  const a = v.act, k = v.k;
  if (a === 'cheer') { v.g.position.y = GY + ((k & 1) ? 0.12 : 0); v.armL.rotation.z = -2.6; v.armR.rotation.z = 2.6; }
  else if (a === 'work') { v.body.rotation.x = (k & 3) < 2 ? 0.55 : 0.1; v.armL.rotation.x = v.armR.rotation.x = (k & 3) < 2 ? -1.6 : -0.4; v.g.position.y = GY; }
  else if (a === 'sit') { v.body.scale.y = 0.8; v.g.position.y = GY; v.armL.rotation.x = v.armR.rotation.x = -1.1 + ((k >> 1) & 1) * 0.3; }
  else if (a === 'bathe') { v.g.position.y = GY - 0.2; if ((k % 12) < 3) { v.armL.rotation.z = -2.6; v.armR.rotation.z = 2.6; } else { v.armL.rotation.z = 0; v.armR.rotation.z = 0; } }
  else if (a === 'bow') { v.body.rotation.x = (k % 6) < 3 ? 1.0 : 0; v.g.position.y = GY; }
  else { v.g.position.y = GY; }
  if (v.timer <= 0) {
    if (v.next !== undefined) { v.carrying = v.next; v.next = undefined; }
    v.g.position.y = GY;
    const fireSpot = SPOTS.find((s) => s.type === 'fire');
    goTo(v, v.carrying ? fireSpot : weightedSpot(v.spot));
  }
}
function tickMammoth() {
  MAM.k++; MAM.timer -= STEP;
  if (MAM.timer <= 0) { MAM.dir *= -1; MAM.timer = MAM.dir > 0 ? R(7, 10) : R(3.5, 5); MAM.rear = 5; }
  const rearing = MAM.rear > 0; if (rearing) MAM.rear--;
  const chase = MAM.dir < 0;
  if (!rearing) MAM.th += MAM.dir * (chase ? 1.5 : 0.5) * STEP;
  MAM.gap = clamp(MAM.gap + (chase ? 0.75 : -0.16) * STEP, 0.62, 1.9);
  MAM.x = pondC.x + Math.cos(MAM.th) * MAM.r; MAM.z = pondC.z + Math.sin(MAM.th) * MAM.r * 0.96;
  const m = mammoth;
  m.g.position.set(MAM.x, GY + (MAM.k & 1 ? 0.02 : 0), MAM.z);
  m.g.rotation.y = Math.atan2(-Math.sin(MAM.th) * MAM.dir, Math.cos(MAM.th) * MAM.dir);
  m.body.rotation.x = rearing ? -0.45 : 0; m.body.position.y = rearing ? 0.12 : 0;
  m.head.rotation.x = rearing ? -0.5 : ((MAM.k >> 1) & 1) * 0.08;
  m.legs.forEach((l, i) => { l.position.y = 0.17 + (((MAM.k >> (chase ? 0 : 1)) + i) & 1 ? 0.05 : 0); });
  hunters.forEach((h, i) => {
    const th = MAM.th - (MAM.gap + i * 0.3);
    const rr = MAM.r + (i - 1) * 0.16;
    const x = pondC.x + Math.cos(th) * rr, z = pondC.z + Math.sin(th) * rr * 0.96;
    h.g.position.set(x, GY + (rearing ? 0 : HOP[(MAM.k + i) & 3] * (chase ? 1.3 : 0.5)), z);
    h.g.rotation.y = Math.atan2(-Math.sin(th) * MAM.dir, Math.cos(th) * MAM.dir);
    h.body.rotation.x = chase ? 0.4 : 0.15;
    const up = chase && !rearing; h.armL.rotation.z = up ? -2.7 : 0; h.armR.rotation.z = up ? 2.7 : 0;
    if (!up) { const sw = ((MAM.k + i) & 3) < 2 ? 0.5 : -0.5; h.armL.rotation.x = sw; h.armR.rotation.x = -sw; } else { h.armL.rotation.x = 0; h.armR.rotation.x = 0; }
  });
}
function tickFire() {
  flames.forEach((f, i) => { const s = R(0.8, 1.25); f.scale.y = [0.52, 0.36, 0.3][i] * s; f.position.y = [0.34, 0.27, 0.24][i] * (0.9 + s * 0.1); f.rotation.y = R(0, 6); });
  fireLight.userData.flick = R(0.82, 1.15);
}

// ---------- кадр ----------
let last = performance.now();
let acc = 0, time = 0, frames = 0, slow = 0;
const sunDay = new THREE.Color(0xfff0dc), sunEve = new THREE.Color(0x6f86c9);
const hemiSkyDay = new THREE.Color(0xdde8ff), hemiSkyEve = new THREE.Color(0x2a3a66);
const hemiGrDay = new THREE.Color(0x8c6a48), hemiGrEve = new THREE.Color(0x1a1420);
const fogDay = new THREE.Color(0x241a13), fogEve = new THREE.Color(0x0a0a12);

function frame() {
  requestAnimationFrame(frame);
  const now = performance.now(); const dt = Math.min((now - last) / 1000, 0.1); last = now;
  time += dt; acc += dt;
  let steps = 0;
  while (acc >= STEP && steps < 4) { acc -= STEP; steps++; for (let i = 0; i < villagers.length; i++) tickVillager(villagers[i]); tickMammoth(); tickFire(); }
  if (steps === 4) acc = 0;

  // плавные вещи
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i]; tw.t += dt;
    if (tw.t < 0) continue;
    const k = Math.min(1, tw.t / tw.dur); tw.fn(k);
    if (k >= 1) { tw.done && tw.done(); tweens.splice(i, 1); }
  }
  for (const e of smokes) for (const p of e.puffs) {
    p.life += dt * 0.28; if (p.life > 1) p.life -= 1;
    const l = p.life, s = e.size * Math.sin(Math.min(1, l * 1.15) * Math.PI) * (0.6 + l * 1.3);
    p.m.position.set(p.ox + Math.sin(p.ph + l * 5) * e.drift * l + l * e.drift * 1.2, p.oy + l * e.rise, p.oz + Math.cos(p.ph + l * 4) * e.drift * l * 0.6);
    p.m.scale.setScalar(Math.max(0.0001, s));
  }
  for (const pc of fogPieces) if (!pc.open) for (const c of pc.clouds) {
    c.m.position.y = c.by + Math.sin(time * 0.7 + c.ph) * 0.09;
    c.m.position.x = c.bx + Math.sin(time * 0.4 + c.ph * 2) * 0.06;
  }
  for (const s of swayers) { s.o.rotation.z = Math.sin(time * 1.3 + s.ph) * s.a; s.o.rotation.x = Math.cos(time * 1.1 + s.ph) * s.a * 0.6; }
  for (const b of birds) {
    const a = b.ph + time * b.sp;
    b.g.position.set(Math.cos(a) * b.r, b.y + Math.sin(time * 0.8 + b.ph) * 0.2, Math.sin(a) * b.r * 0.8);
    b.g.rotation.y = -a + (b.sp > 0 ? Math.PI : 0);
    const fl = Math.sin(time * 14 + b.ph) * 0.6; b.wl.rotation.y = 0; b.wl.rotation.x = 0; b.wl.rotation.z = Math.PI / 2 + fl; b.wr.rotation.z = -Math.PI / 2 - fl;
  }
  for (const pc of fogPieces) if (pc.build.glow) { pc.build.glow.rotation.y = time * 1.5; pc.build.glow.position.y = GY + 0.78 + Math.sin(time * 2) * 0.05; }

  // день и вечер
  ui.eveK = lerp(ui.eveK, ui.evening ? 1 : 0, 1 - Math.pow(0.02, dt));
  ui.tiltK = lerp(ui.tiltK, ui.tilt ? 1 : 0, 1 - Math.pow(0.002, dt));
  const e = ui.eveK;
  sun.intensity = lerp(3.0, 0.5, e); sun.color.lerpColors(sunDay, sunEve, e);
  hemi.intensity = lerp(0.5, 0.28, e); hemi.color.lerpColors(hemiSkyDay, hemiSkyEve, e); hemi.groundColor.lerpColors(hemiGrDay, hemiGrEve, e);
  scene.environmentIntensity = lerp(0.38, 0.1, e);
  scene.fog.color.lerpColors(fogDay, fogEve, e);
  backdropMat.color.setScalar(lerp(1, 0.22, e));
  fireLight.intensity = lerp(5, 46, e) * (fireLight.userData.flick || 1);
  hutLights.forEach((l) => { l.intensity = e * 9 * (fireLight.userData.flick || 1); });

  controls.update();
  const u = post.uniforms;
  u.uFocus.value = camera.position.distanceTo(controls.target);
  u.uMaxBlur.value = 13 * (H / 900) * ui.tiltK;
  u.uSat.value = lerp(1.0, 1.16, ui.tiltK);
  u.uCompare.value = ui.compare ? 1 : 0;
  u.uTime.value = time % 10;

  renderer.shadowMap.needsUpdate = true;
  renderer.setRenderTarget(rt);
  if (ui.compare) {
    const w3 = Math.floor(W / 3);
    camera.aspect = w3 / H; camera.zoom = 0.62; camera.updateProjectionMatrix();
    rt.scissorTest = true;
    for (let i = 0; i < 3; i++) {
      applyStyle(i);
      rt.viewport.set(i * w3, 0, w3, H); rt.scissor.set(i * w3, 0, w3, H);
      renderer.setRenderTarget(rt);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.shadowMap.needsUpdate = false;
    }
  } else {
    camera.aspect = W / H; camera.zoom = 1; camera.updateProjectionMatrix();
    rt.scissorTest = false; rt.viewport.set(0, 0, W, H); rt.scissor.set(0, 0, W, H);
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(scene, camera);
  }
  renderer.setRenderTarget(null);
  renderer.render(postScene, postCam);

  // если видеокарта не тянет, один раз снижаем разрешение
  frames++; if (dt > 0.034) slow++;
  if (frames === 120) { if (slow > 70 && pixelRatio > 1) { pixelRatio = 1; resize(); } }
}
setMode(0);
window.__ready = true;
window.__dbg = { ui, setMode, fogPieces, reveal, controls, camera };
frame();
