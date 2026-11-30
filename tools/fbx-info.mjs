// разбор FBX анимации Mixamo через FBXLoader из three (пакет игры): node fbx-info.mjs <three root> <file.fbx> [out.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const [,, threeRoot, file, out] = process.argv;
globalThis.self = globalThis; globalThis.window = globalThis; globalThis.document = { createElementNS: () => ({ style: {} }), createElement: () => ({ style: {}, getContext: () => null }) };
const THREE = await import(pathToFileURL(threeRoot + '/build/three.module.js').href);
const { FBXLoader } = await import(pathToFileURL(threeRoot + '/examples/jsm/loaders/FBXLoader.js').href);
const buf = readFileSync(file); console.log('файл', buf.length, 'байт, заголовок:', JSON.stringify(buf.slice(0, 20).toString('latin1')));
const obj = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
const bones = []; let skinned = 0; obj.traverse((o) => { if (o.isBone) bones.push(o.name); if (o.isSkinnedMesh) skinned++; });
console.log('костей', bones.length, 'сеток со скелетом', skinned, 'масштаб корня', obj.scale.toArray());
for (const c of obj.animations) {
  console.log('клип', JSON.stringify(c.name), 'длина', c.duration.toFixed(3), 'дорожек', c.tracks.length);
  const kinds = {}; for (const t of c.tracks) { const k = t.name.split('.').pop(); kinds[k] = (kinds[k] || 0) + 1; } console.log(kinds);
  const h = c.tracks.find((t) => /Hips\.position/.test(t.name)); if (h) { const v = h.values; let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (let i = 0; i < v.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], v[i + k]); mx[k] = Math.max(mx[k], v[i + k]); } console.log('бёдра, ход:', mn.map((x) => +x.toFixed(1)), mx.map((x) => +x.toFixed(1)), 'ключей', h.times.length, 'шаг', (h.times[1] - h.times[0]).toFixed(4)); }
  // когда правая кисть дальше всего впереди и когда быстрее всего движется - момент выброса
  const mixer = new THREE.AnimationMixer(obj), act = mixer.clipAction(c); act.play();
  const hand = obj.getObjectByName('mixamorigRightHand'), lh = obj.getObjectByName('mixamorigLeftHand'), hips = obj.getObjectByName('mixamorigHips'), p = new THREE.Vector3(), q = new THREE.Vector3(), hp = new THREE.Vector3(); const rows = []; let prev = null, prevL = null;
  for (let t = 0; t <= c.duration + 1e-6; t += 1 / 30) { mixer.setTime(t); obj.updateMatrixWorld(true); hand.getWorldPosition(p); lh.getWorldPosition(q); hips.getWorldPosition(hp); const rel = p.clone().sub(hp), relL = q.clone().sub(hp); rows.push({ t: +t.toFixed(3), r: rel.toArray().map((x) => +x.toFixed(1)), vr: prev ? +(rel.distanceTo(prev) * 30).toFixed(0) : 0, l: relL.toArray().map((x) => +x.toFixed(1)), vl: prevL ? +(relL.distanceTo(prevL) * 30).toFixed(0) : 0, hips: hp.toArray().map((x) => +x.toFixed(1)) }); prev = rel; prevL = relL; }
  for (const r of rows.filter((_, i) => i % 3 === 0)) console.log(JSON.stringify(r));
  if (out) writeFileSync(out, JSON.stringify({ name: c.name, duration: c.duration, tracks: c.tracks.map((t) => ({ name: t.name, times: Array.from(t.times), values: Array.from(t.values) })) }));
}
console.log('кости:', bones.slice(0, 70).join(' '));
