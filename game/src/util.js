// Общие помощники: случайные числа, шум, текстуры из канваса, сужающиеся трубки, покраска геометрии.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const rand = mulberry32(11);
export const R = (a, b) => a + (b - a) * rand();
export const pick = (arr) => arr[(rand() * arr.length) | 0];
export const easeOutElastic = (k) => (k === 0 || k === 1) ? k : Math.pow(2, -10 * k) * Math.sin((k * 10 - 0.75) * (2 * Math.PI / 3)) + 1;
export const easeInOut = (k) => k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
export const easeOutBack = (k) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); };

const h3 = (x, y, z) => { const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return n - Math.floor(n); };
const mix = (a, b, k) => a + (b - a) * k;
export function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const a = mix(mix(h3(xi, yi, zi), h3(xi + 1, yi, zi), u), mix(h3(xi, yi + 1, zi), h3(xi + 1, yi + 1, zi), u), v);
  const b = mix(mix(h3(xi, yi, zi + 1), h3(xi + 1, yi, zi + 1), u), mix(h3(xi, yi + 1, zi + 1), h3(xi + 1, yi + 1, zi + 1), u), v);
  return mix(a, b, w);
}
export const fbm3 = (x, y, z) => noise3(x, y, z) * 0.5 + noise3(x * 2.03 + 7, y * 2.03 + 3, z * 2.03 + 1) * 0.3 + noise3(x * 4.1 + 2, y * 4.1 + 9, z * 4.1 + 5) * 0.2;

export function canvasTex(w, h, draw, { repeat = 1, srgb = false, wrap = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (wrap) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// трубка вдоль кривой с меняющимся радиусом: стволы, ветки, бивни, хобот, рога
export function tube(points, radius, radial = 7, segs = 0) {
  const curve = new THREE.CatmullRomCurve3(points);
  const n = segs || Math.max(4, points.length * 3);
  const fr = curve.computeFrenetFrames(n, false);
  const pos = [], nor = [], uv = [], idx = [];
  const P = new THREE.Vector3(), N = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const t = i / n, r = typeof radius === 'function' ? radius(t) : radius;
    curve.getPointAt(t, P);
    for (let j = 0; j <= radial; j++) {
      const a = j / radial * Math.PI * 2;
      N.copy(fr.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(fr.binormals[i], Math.sin(a));
      pos.push(P.x + N.x * r, P.y + N.y * r, P.z + N.z * r); nor.push(N.x, N.y, N.z); uv.push(j / radial, t * 3);
    }
  }
  const row = radial + 1;
  for (let i = 0; i < n; i++) for (let j = 0; j < radial; j++) { const a = i * row + j, b = a + row; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
export const V = (x, y, z) => new THREE.Vector3(x, y, z);

// красим геометрию одним цветом по вершинам; fn(color, x, y, z) может менять цвет в каждой вершине
const _c = new THREE.Color();
export function paint(geo, hex, fn) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position, col = new Float32Array(p.count * 3), base = new THREE.Color(hex);
  for (let i = 0; i < p.count; i++) {
    _c.copy(base); if (fn) fn(_c, p.getX(i), p.getY(i), p.getZ(i));
    col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(p.count * 2), 2));
  return g;
}
// двигаем, поворачиваем, масштабируем геометрию и возвращаем её же
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
export function xf(geo, { p = [0, 0, 0], r = [0, 0, 0], s = 1 } = {}) {
  _e.set(r[0], r[1], r[2]); _q.setFromEuler(_e);
  Array.isArray(s) ? _s.set(s[0], s[1], s[2]) : _s.setScalar(s);
  _p.set(p[0], p[1], p[2]);
  return geo.applyMatrix4(_m.compose(_p, _q, _s));
}
export function merge(list) {
  const clean = list.map((g) => { const o = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(o.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) o.deleteAttribute(k); return o; });
  return mergeGeometries(clean, false);
}
export const sph = (r = 1, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h);
export const cyl = (rt, rb, h, seg = 10) => new THREE.CylinderGeometry(rt, rb, h, seg);
export const cap = (r, len, seg = 10) => new THREE.CapsuleGeometry(r, len, 4, seg);
// удар по жителю ('knockHit' ночи siege.js и похода defense.js): 5 искр и шлепок в (x, y, z); fx - life.fx, audio - life.audio.
// Ревью: было два одинаковых куска в defense.js и siege.js; здесь - потому что util.js импортируют оба (без новых циклов)
export function knockHitFx(fx, audio, x, y, z) { for (let i = 0; i < 5; i++) fx.spark(x, y + 0.5, z, 2.4, 1.2, 0.5); audio.at('plop', x, z, 0.6); }
