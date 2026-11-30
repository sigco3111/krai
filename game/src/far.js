// Другие земли на горизонте: туманные острова далеко в море. Мир больше одного острова.
// На их вершинах могут загораться сигнальные огни - по одному на каждую деревню, выбравшую тот же путь.
import * as THREE from 'three';
import { rockGeo, matRock } from './rocks.js';
import { mulberry32 } from './util.js';

export function createFar(scene) {
  const rnd = mulberry32(77), R = (a, b) => a + (b - a) * rnd();
  const geos = [rockGeo(401, 5, { squash: 0.7, rough: 0.3, moss: 0.95, tone: 0x5f6f5c }), rockGeo(402, 5, { squash: 0.55, rough: 0.34, moss: 0.9, tone: 0x7a8474 })];
  // огонь не тонет в дымке: иначе с такого расстояния его не видно
  const matFire = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(7, 3.4, 0.7), fog: false });
  const fireGeo = new THREE.SphereGeometry(1, 8, 6), fires = [];
  // вершина каждой заготовки острова: огонь ставится ровно на неё, а не висит над склоном
  const tops = geos.map((g) => { const p = g.attributes.position; let b = 0; for (let i = 1; i < p.count; i++) if (p.getY(i) > p.getY(b)) b = i; return new THREE.Vector3(p.getX(b), p.getY(b), p.getZ(b)); }), tv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * 6.283 + R(-0.22, 0.22), d = R(150, 235), g = new THREE.Group(); g.position.set(Math.cos(a) * d, 0, Math.sin(a) * d);
    const n = 2 + ((rnd() * 3) | 0);
    for (let k = 0; k < n; k++) {
      const m = new THREE.Mesh(geos[k % 2], matRock), sx = R(14, 34), sy = R(9, 24); m.scale.set(sx, sy, R(12, 26)); m.position.set(R(-30, 30), -sy * 0.28, R(-20, 20)); m.rotation.y = R(0, 6.28); g.add(m);
      if (k < 2) { const f = new THREE.Mesh(fireGeo, matFire); tv.copy(tops[k % 2]).multiply(m.scale).applyAxisAngle(up, m.rotation.y).add(m.position); f.position.set(tv.x, tv.y + 0.7, tv.z); f.scale.setScalar(0.0001); g.add(f); fires.push({ m: f, k: 0, order: rnd() }); }
    }
    scene.add(g);
  }
  fires.sort((a, b) => a.order - b.order);
  let lit = 0;
  return {
    max: fires.length,
    light(n) { lit = Math.max(0, Math.min(fires.length, n | 0)); },
    update(dt, time) { for (let i = 0; i < fires.length; i++) { const f = fires[i], want = i < lit ? 1 : 0; if (f.k === want && !want) continue; f.k += (want - f.k) * Math.min(1, dt * (0.6 + i * 0.08)); f.m.scale.setScalar(Math.max(0.0001, f.k * (1.2 + 0.3 * Math.sin(time * 6 + i * 2.1)))); } },
  };
}
