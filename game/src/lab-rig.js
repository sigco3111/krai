// Проба жителей по профессиям (тест руками 2, пункты 5, 9, 16, 17): ряд жителей на villager-rig.js - та же сборка, что в игре
// (одежда, головной убор, инструмент, копьё двумя руками). Плюс постройки и ворота кодом. Только для снимков: lab-rig.html.
// Адрес: lab-rig.html?show=people|build|gate|boat. window.lab.at(t) - кадр клипов на время t.
import * as THREE from 'three';
import * as VR from './villager-rig.js';
import { gate } from './coded.js';
import * as CE from './coded-eco.js';
const { loadRig, makeVillager } = VR, PROFS = VR.PROFS || {};
import { createSky } from './sky.js';

const Q = new URLSearchParams(location.search), SHOW = Q.get('show') || 'people';
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true; renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xbfd9ee);
const camera = new THREE.PerspectiveCamera(26, innerWidth / innerHeight, 0.05, 200);
try { const sky = createSky(renderer); scene.environment = sky.envDay; scene.environmentIntensity = 0.6; } catch (e) { /* без неба */ }
const sun = new THREE.DirectionalLight(0xfff1dd, 3.0); sun.position.set(3, 6, 4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 }); scene.add(sun, new THREE.HemisphereLight(0xcfe4ff, 0x7f7350, 0.8));
const ground = new THREE.Mesh(new THREE.CircleGeometry(30, 48), new THREE.MeshStandardMaterial({ color: 0x5f8f38, roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const figs = [];
const lab = { figs, scene, camera, cam(x, y, z, tx, ty, tz) { camera.position.set(x, y, z); camera.lookAt(tx, ty, tz); render(); } };
window.lab = lab;
function render() { renderer.render(scene, camera); }
lab.render = render;
// t секунд от начала клипа у всех
lab.at = (t, clip) => { lab.pause = true; for (const f of figs) { if (clip) f.v.play(clip, 0); else f.v.play(f.clip, 0); f.v.update(0); f.v.mixer.setTime(0); f.v.update(t); } render(); return figs.map((f) => f.v.name); };
lab.zoom = (i, side = 0) => { const x = figs[i].v.root.position.x; lab.cam(x + side * 1.3, 0.4, 1.3 * (1 - Math.abs(side) * 0.9) + 0.02, x, 0.27, 0); };
lab.solo = (i, ang = 0.5, d = 1.25, y = 0.3) => { figs.forEach((f, k) => { f.v.root.visible = k === i; }); const x = figs[i].v.root.position.x; lab.cam(x + Math.sin(ang) * d, y + 0.12, Math.cos(ang) * d, x, y, 0); };
lab.clip = (i, name) => { figs[i].clip = name; };

loadRig().then((lib) => {
  if (SHOW === 'people') {
    const list = (Q.get('profs') || 'carpenter,archer,spear,fisher,sawyer,reaper,smith,idle,tramp,woman').split(',');
    const CLIP = { carpenter: 'hammer', archer: 'bow_shoot', spear: 'spear_stab', fisher: 'cast', sawyer: 'chop', reaper: 'scythe', smith: 'forge', idle: 'idle', tramp: 'sad_idle', woman: 'talk', worker: 'hammer' };
    list.forEach((p, i) => {
      const kind = p === 'woman' ? 'woman' : p === 'tramp' ? 'tramp' : 'peasant';
      const v = makeVillager(kind, { color: 'blue', tools: true, shadow: true });
      if (kind === 'peasant') v.setLook(p === 'idle' ? 'idle' : 'worker');
      if (PROFS[p] && v.setProf) v.setProf(p);
      if (p === 'archer') v.setKeep('bow'); if (p === 'spear') v.setKeep('spear');
      const x = (i - (list.length - 1) / 2) * 0.42; v.root.position.set(x, 0, 0); scene.add(v.root);
      const clip = Q.get('clip') || CLIP[p] || 'idle';
      v.play(clip, 0); figs.push({ v, clip, p });
    });
    const W = list.length * 0.42;
    camera.position.set(0, 0.42, W * 1.05 + 0.3); camera.lookAt(0, 0.26, 0);
  } else if (SHOW === 'build') {
    for (const [i, k] of [['carpentry', -1.2], ['smithy', 1.2]].entries()) { const w = CE.workshop({ kind: k[0], seed: 3 + i }); w.position.x = k[1]; w.rotation.y = 0.5; scene.add(w); }
    camera.position.set(1.5, 2.6, 5.4); camera.lookAt(0, 0.4, 0);
  } else if (SHOW === 'gate') {
    const g = gate({ w: 0.86, open: 0 }); scene.add(g); camera.position.set(0.3, 0.8, 2.4); camera.lookAt(0, 0.45, 0);
  } else if (SHOW === 'boat') {
    const b = CE.rowboat(); scene.add(b);
    const v = makeVillager('peasant', { color: 'blue', tools: true, shadow: true }); v.setLook('worker'); if (v.setProf) v.setProf('fisher'); scene.add(v.root); figs.push({ v, clip: 'row', p: 'fisher' }); v.play('row', 0);
    lab.boat = b;
    camera.position.set(1.4, 1.0, 1.6); camera.lookAt(0, 0.2, 0);
  }
  let last = performance.now();
  const loop = () => { const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now; if (!lab.pause) for (const f of figs) f.v.update(dt); render(); requestAnimationFrame(loop); };
  loop();
  window.__ready = true;
});
