// Просмотр одной модели: ?f=путь.fbx[&tex=картинка]. Служебная страница песочницы, в репозиторий не идёт.
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { TDSLoader } from 'three/addons/loaders/TDSLoader.js';
import { TGALoader } from 'three/addons/loaders/TGALoader.js';
const q = new URLSearchParams(location.search), canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight, false);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x9fb4c8);
scene.add(new THREE.HemisphereLight(0xffffff, 0x556070, 1.6)); const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(3, 5, 4); scene.add(sun);
const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.01, 5000);
(/\.obj$/i.test(q.get('f')) ? new OBJLoader() : /\.3ds$/i.test(q.get('f')) ? new TDSLoader() : new FBXLoader()).load(q.get('f'), async (o) => {
  let n = 0; const names = [];
  const tex = q.get('tex') ? await (/\.tga$/i.test(q.get('tex')) ? new TGALoader() : new THREE.TextureLoader()).loadAsync(q.get('tex')) : null; if (tex) tex.colorSpace = THREE.SRGBColorSpace;
  o.traverse((m) => { if (m.isMesh) { const g = m.geometry; n += (g.index ? g.index.count : g.attributes.position.count) / 3; names.push(m.name); if (tex) m.material = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }); for (const mt of [].concat(m.material)) mt.side = THREE.DoubleSide; } });
  scene.add(o); o.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(o), s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3()), r = Math.max(s.x, s.y, s.z);
  const views = [[0.9, 0.25, 1.6], [-1.6, 0.2, 0.3], [0, 0.1, -1.8]];
  window.__v = { tris: Math.round(n), size: s.toArray().map((v) => +v.toFixed(2)), names: names.slice(0, 8), anims: (o.animations || []).map((a) => a.name), set(i) { const v = views[i]; camera.position.set(c.x + v[0] * r * 1.25, c.y + v[1] * r * 1.25, c.z + v[2] * r * 1.25); camera.lookAt(c); renderer.render(scene, camera); } };
  window.__v.set(0); window.__ready = true;
}, undefined, (e) => { window.__err = String(e); window.__ready = true; });
