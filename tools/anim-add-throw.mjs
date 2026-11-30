// Добавить в villager.game.glb клип "throw" - бросок из "Frisbee Throw.fbx" (Mixamo, тот же скелет): только верх тела
// (спина, шея, голова, руки, пальцы), только повороты, кусок клипа [from, to] с шагом 1/30, время с нуля.
// node add-throw.mjs <throw-raw.json от fbx-info.mjs> <glb in> <glb out> [from=0.6] [to=2.0] [release=1.33]
import { readFileSync, writeFileSync } from 'node:fs';
const [,, rawF, inF, outF, a0 = '0.6', a1 = '2.0', rel = '1.33'] = process.argv; const from = +a0, to = +a1, FPS = 30;
const raw = JSON.parse(readFileSync(rawF, 'utf8'));
const b = readFileSync(inF), jl = b.readUInt32LE(12), j = JSON.parse(b.slice(20, 20 + jl).toString()), binOff = 20 + jl, bl = b.readUInt32LE(binOff), bin = b.slice(binOff + 8, binOff + 8 + bl);
// LEGS=1 (28.11, Лёша прислал видео: бросок - стойка всем телом): добавляются ноги и высота бёдер (extras.hipsY - доля стоячего роста бёдер, по ключам клипа)
const LEGS = !!process.env.LEGS, HIPS_STAND = +(process.env.HIPS_STAND || 0.96);
const UPPER = LEGS ? /^mixamorig(Hips|Spine|Spine1|Spine2|Neck|Head|(Left|Right)(Shoulder|Arm|ForeArm|Hand|HandIndex[123]|UpLeg|Leg|Foot|ToeBase))$/ : /^mixamorig(Hips|Spine|Spine1|Spine2|Neck|Head|(Left|Right)(Shoulder|Arm|ForeArm|Hand|HandIndex[123]))$/;
j.animations = j.animations.filter((q) => q.name !== 'throw');
const n = Math.round((to - from) * FPS) + 1, times = new Float32Array(n); for (let i = 0; i < n; i++) times[i] = i / FPS;
const slerp = (A, B, t) => { let d = A[0] * B[0] + A[1] * B[1] + A[2] * B[2] + A[3] * B[3], s = d < 0 ? -1 : 1; d = Math.abs(d); let ka = 1 - t, kb = t; if (d < 0.9995) { const th = Math.acos(d), sn = Math.sin(th); ka = Math.sin((1 - t) * th) / sn; kb = Math.sin(t * th) / sn; } const o = [0, 1, 2, 3].map((k) => A[k] * ka + B[k] * kb * s), l = Math.hypot(...o); return o.map((x) => x / l); };
const chunks = [Buffer.from(times.buffer)], chans = [];
for (const tr of raw.tracks) {
  const [name, prop] = tr.name.split('.'); if (prop !== 'quaternion' || !UPPER.test(name)) continue;
  const node = j.nodes.findIndex((q) => q.name === name); if (node < 0) { console.log('нет кости в glb:', name); continue; }
  const out = new Float32Array(n * 4), T = tr.times, V = tr.values; let prev = null;
  for (let i = 0; i < n; i++) { const t = from + i / FPS; let k = 0; while (k < T.length - 2 && T[k + 1] < t) k++; const f = Math.max(0, Math.min(1, (t - T[k]) / (T[k + 1] - T[k]))); let q = slerp(V.slice(k * 4, k * 4 + 4), V.slice(k * 4 + 4, k * 4 + 8), f); if (prev && q[0] * prev[0] + q[1] * prev[1] + q[2] * prev[2] + q[3] * prev[3] < 0) q = q.map((x) => -x); out.set(q, i * 4); prev = q; }
  chunks.push(Buffer.from(out.buffer)); chans.push(node);
}
const add = Buffer.concat(chunks), pad = (4 - (bin.length % 4)) % 4, start = bin.length + pad;
const bin2 = Buffer.concat([bin, Buffer.alloc(pad), add]);
const bv = j.bufferViews.length; j.bufferViews.push({ buffer: 0, byteOffset: start, byteLength: add.length });
const accT = j.accessors.length; j.accessors.push({ bufferView: bv, byteOffset: 0, componentType: 5126, count: n, type: 'SCALAR', min: [0], max: [times[n - 1]] });
const anim = { name: 'throw', channels: [], samplers: [], extras: { src: 'Frisbee Throw.fbx', loop: false, duration: +(times[n - 1]).toFixed(3), cut: [from, to], release: +(+rel - from).toFixed(3), upper: !LEGS, legs: LEGS } };
if (LEGS) { const hp = raw.tracks.find((q) => q.name === 'mixamorigHips.position'); anim.extras.hipsY = Array.from({ length: n }, (_, i) => { const t = from + i / FPS, T = hp.times; let k = 0; while (k < T.length - 2 && T[k + 1] < t) k++; const f = Math.max(0, Math.min(1, (t - T[k]) / (T[k + 1] - T[k]))); return +((hp.values[k * 3 + 1] * (1 - f) + hp.values[(k + 1) * 3 + 1] * f) / HIPS_STAND).toFixed(3); }); }
chans.forEach((node, i) => { const acc = j.accessors.length; j.accessors.push({ bufferView: bv, byteOffset: n * 4 + i * n * 16, componentType: 5126, count: n, type: 'VEC4' }); anim.samplers.push({ input: accT, output: acc, interpolation: 'LINEAR' }); anim.channels.push({ sampler: i, target: { node, path: 'rotation' } }); });
j.animations.push(anim); j.buffers[0].byteLength = bin2.length;
let js = Buffer.from(JSON.stringify(j)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
const bp = Buffer.concat([bin2, Buffer.alloc((4 - (bin2.length % 4)) % 4)]);
const head = Buffer.alloc(12); head.write('glTF'); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + js.length + 8 + bp.length, 8);
const h1 = Buffer.alloc(8); h1.writeUInt32LE(js.length, 0); h1.write('JSON', 4); const h2 = Buffer.alloc(8); h2.writeUInt32LE(bp.length, 0); h2.write('BIN\0', 4);
writeFileSync(outF, Buffer.concat([head, h1, js, h2, bp]));
console.log('throw: дорожек', chans.length, 'ключей', n, 'добавлено байт', add.length, 'файл', b.length, '->', 12 + 8 + js.length + 8 + bp.length, JSON.stringify(anim.extras));
