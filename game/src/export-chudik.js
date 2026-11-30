// Служебная страница: выгрузка чудика в позе для авториггера Mixamo (OBJ без цвета). В игру не идёт.
import * as THREE from 'three';
import { chudik } from './coded.js';
const out = {};
for (const [name, kind, seed] of [['chudik', 'water', 1]]) {
  const g = chudik({ kind, seed }); g.userData.tpose(); g.updateMatrixWorld(true);
  let s = '# Krai - чудик кодом, поза для авториггера\no ' + name + '\n', base = 1; const v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
  const box = new THREE.Box3();
  g.traverse((m) => {
    if (!m.isMesh || !m.visible) return; let vis = true; for (let p = m; p; p = p.parent) if (!p.visible) vis = false; if (!vis) return;
    const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry, P = geo.attributes.position, N = geo.attributes.normal; nm.getNormalMatrix(m.matrixWorld);
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld); box.expandByPoint(v); s += 'v ' + v.x.toFixed(5) + ' ' + v.y.toFixed(5) + ' ' + v.z.toFixed(5) + '\n'; }
    for (let i = 0; i < P.count; i++) { n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); s += 'vn ' + n.x.toFixed(4) + ' ' + n.y.toFixed(4) + ' ' + n.z.toFixed(4) + '\n'; }
    for (let i = 0; i < P.count; i += 3) { const a = base + i, b = a + 1, c = a + 2; s += 'f ' + a + '//' + a + ' ' + b + '//' + b + ' ' + c + '//' + c + '\n'; }
    base += P.count;
  });
  out[name] = { obj: s, size: box.getSize(new THREE.Vector3()).toArray(), min: box.min.toArray(), tris: (base - 1) / 3 };
}
window.__out = out; window.__ready = true;
