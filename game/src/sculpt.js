// Лепка из кода. Тело описывается как набор мягких объёмов (капсулы и эллипсоиды), которые сливаются друг в друга,
// как пластилин. Из этого поля строится одна гладкая сетка, и каждая вершина привязывается к ближайшим костям.
// Итог: существо - цельное тело на скелете, а не набор шаров и цилиндров, и рисуется оно одним вызовом.
import * as THREE from 'three';

// объёмы: { a:[x,y,z], b:[x,y,z], ra, rb } - капсула с разной толщиной на концах;
//         { c:[x,y,z], r:[rx,ry,rz] } - эллипсоид. У каждого: bone (номер кости), col ([r,g,b]), k (насколько мягко сливается)
function compile(prims) {
  return prims.map((p) => {
    if (p.c) return { e: 1, cx: p.c[0], cy: p.c[1], cz: p.c[2], rx: p.r[0], ry: p.r[1], rz: p.r[2], rm: Math.min(p.r[0], p.r[1], p.r[2]), bone: p.bone | 0, col: p.col, k: p.k === undefined ? 0.02 : p.k, cut: !!p.cut };
    const ax = p.a[0], ay = p.a[1], az = p.a[2], dx = p.b[0] - ax, dy = p.b[1] - ay, dz = p.b[2] - az;
    return { e: 0, ax, ay, az, dx, dy, dz, il: 1 / Math.max(1e-9, dx * dx + dy * dy + dz * dz), ra: p.ra, rb: p.rb === undefined ? p.ra : p.rb, bone: p.bone | 0, col: p.col, k: p.k === undefined ? 0.02 : p.k, cut: !!p.cut };
  });
}
function dist(q, x, y, z) {
  if (q.e) { const px = x - q.cx, py = y - q.cy, pz = z - q.cz, a = px / q.rx, b = py / q.ry, c = pz / q.rz, k0 = Math.sqrt(a * a + b * b + c * c); if (k0 < 1e-6) return -q.rm; const a2 = a / q.rx, b2 = b / q.ry, c2 = c / q.rz, k1 = Math.sqrt(a2 * a2 + b2 * b2 + c2 * c2); return k0 * (k0 - 1) / k1; }
  const px = x - q.ax, py = y - q.ay, pz = z - q.az; let t = (px * q.dx + py * q.dy + pz * q.dz) * q.il; t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = px - q.dx * t, ey = py - q.dy * t, ez = pz - q.dz * t; return Math.sqrt(ex * ex + ey * ey + ez * ez) - (q.ra + (q.rb - q.ra) * t);
}
// мягкое объединение: там, где два объёма близко, поверхность плавно перетекает
const smin = (a, b, k) => { if (k <= 0) return a < b ? a : b; const h = Math.max(k - Math.abs(a - b), 0) / k; return (a < b ? a : b) - h * h * k * 0.25; };

/**
 * prims - объёмы; cell - шаг сетки (меньше - подробнее); bump(x,y,z) - необязательная неровность поверхности (мех, складки);
 * shade(col, x, y, z, nrm) - необязательная правка цвета вершины. Возвращает массивы для сетки на скелете.
 */
export function sculpt(prims, { cell = 0.012, bump = null, shade = null, kw = 0.018, kc = 0.004 } = {}) {
  const P = compile(prims), n = P.length, ds = new Float32Array(n);
  const field = (x, y, z) => { let d = 1e9; for (let i = 0; i < n; i++) { const q = P[i]; if (q.cut) continue; d = smin(d, dist(q, x, y, z), q.k); } for (let i = 0; i < n; i++) { const q = P[i]; if (q.cut) d = Math.max(d, -dist(q, x, y, z)); } return bump ? d + bump(x, y, z) : d; };
  // границы
  let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
  for (const q of P) { if (q.cut) continue; const pts = q.e ? [[q.cx - q.rx, q.cy - q.ry, q.cz - q.rz], [q.cx + q.rx, q.cy + q.ry, q.cz + q.rz]] : [[q.ax - q.ra, q.ay - q.ra, q.az - q.ra], [q.ax + q.ra, q.ay + q.ra, q.az + q.ra], [q.ax + q.dx - q.rb, q.ay + q.dy - q.rb, q.az + q.dz - q.rb], [q.ax + q.dx + q.rb, q.ay + q.dy + q.rb, q.az + q.dz + q.rb]]; for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); z0 = Math.min(z0, p[2]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); z1 = Math.max(z1, p[2]); } }
  const pad = cell * 2.5; x0 -= pad; y0 -= pad; z0 -= pad;
  const nx = Math.ceil((x1 + pad - x0) / cell), ny = Math.ceil((y1 + pad - y0) / cell), nz = Math.ceil((z1 + pad - z0) / cell);
  const sx = nx + 1, sy = ny + 1, sxy = sx * sy, V = new Float32Array(sx * sy * (nz + 1));
  for (let k = 0, o = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++, o++) V[o] = field(x0 + i * cell, y0 + j * cell, z0 + k * cell);
  // сетка: по одной вершине в каждой клетке, которую пересекает поверхность
  const cellIdx = new Int32Array(nx * ny * nz).fill(-1), pos = [], idx = [], g = new Float32Array(8);
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const o = i + j * sx + k * sxy; let mask = 0;
    for (let c = 0; c < 8; c++) { const v = V[o + (c & 1) + ((c >> 1) & 1) * sx + ((c >> 2) & 1) * sxy]; g[c] = v; if (v < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let ax = 0, ay = 0, az = 0, cnt = 0;
    for (let e = 0; e < 12; e++) { const c0 = EDGES[e][0], c1 = EDGES[e][1], g0 = g[c0], g1 = g[c1]; if ((g0 < 0) === (g1 < 0)) continue; const t = g0 / (g0 - g1); ax += (c0 & 1) + ((c1 & 1) - (c0 & 1)) * t; ay += ((c0 >> 1) & 1) + (((c1 >> 1) & 1) - ((c0 >> 1) & 1)) * t; az += ((c0 >> 2) & 1) + (((c1 >> 2) & 1) - ((c0 >> 2) & 1)) * t; cnt++; }
    const ci = i + j * nx + k * nx * ny; cellIdx[ci] = pos.length / 3; pos.push(x0 + (i + ax / cnt) * cell, y0 + (j + ay / cnt) * cell, z0 + (k + az / cnt) * cell);
    // грани: по рёбрам клетки, выходящим из её нижнего угла
    const co = [i, j, k], st = [1, nx, nx * ny];
    for (let a = 0; a < 3; a++) {
      if ((g[0] < 0) === (g[1 << a] < 0)) continue; const u = (a + 1) % 3, v = (a + 2) % 3; if (co[u] === 0 || co[v] === 0) continue;
      const du = st[u], dv = st[v], A = cellIdx[ci], B = cellIdx[ci - du], C = cellIdx[ci - du - dv], D = cellIdx[ci - dv];
      if (B < 0 || C < 0 || D < 0) continue;
      if (g[0] < 0) idx.push(A, B, C, A, C, D); else idx.push(A, C, B, A, D, C);
    }
  }
  // нормали по наклону поля, цвет и кости по близости объёмов
  const nv = pos.length / 3, nrm = new Float32Array(nv * 3), col = new Float32Array(nv * 3), si = new Uint16Array(nv * 4), sw = new Float32Array(nv * 4), e = cell * 0.6, bw = new Map(), c = [0, 0, 0], nn = [0, 0, 0];
  for (let i = 0; i < nv; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    let gx = field(x + e, y, z) - field(x - e, y, z), gy = field(x, y + e, z) - field(x, y - e, z), gz = field(x, y, z + e) - field(x, y, z - e); const gl = Math.hypot(gx, gy, gz) || 1; gx /= gl; gy /= gl; gz /= gl;
    nrm[i * 3] = gx; nrm[i * 3 + 1] = gy; nrm[i * 3 + 2] = gz;
    let dm = 1e9; for (let q = 0; q < n; q++) { ds[q] = P[q].cut ? 1e9 : dist(P[q], x, y, z); if (ds[q] < dm) dm = ds[q]; }
    let cw = 0; c[0] = c[1] = c[2] = 0; bw.clear();
    for (let q = 0; q < n; q++) { if (ds[q] > dm + 0.08) continue; const wc = Math.exp(-(ds[q] - dm) / kc), ww = Math.exp(-(ds[q] - dm) / kw), pc = P[q].col; c[0] += pc[0] * wc; c[1] += pc[1] * wc; c[2] += pc[2] * wc; cw += wc; bw.set(P[q].bone, (bw.get(P[q].bone) || 0) + ww); }
    c[0] /= cw; c[1] /= cw; c[2] /= cw; if (shade) { nn[0] = gx; nn[1] = gy; nn[2] = gz; shade(c, x, y, z, nn); }
    col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
    const top = [...bw.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4); let ws = 0; for (const t of top) ws += t[1];
    for (let q = 0; q < 4; q++) { si[i * 4 + q] = q < top.length ? top[q][0] : 0; sw[i * 4 + q] = q < top.length ? top[q][1] / ws : 0; }
  }
  return { pos, nrm, col, si, sw, idx };
}

// Собрать одну сетку: вылепленное тело плюс жёсткие детали (глаза, бивни, копьё), каждая приклеена к своей кости
export function assemble(body, rigid = []) {
  const pos = [...body.pos], nrm = [...body.nrm], col = [...body.col], si = [...body.si], sw = [...body.sw], idx = [...body.idx];
  for (const { geo, bone } of rigid) {
    const o = pos.length / 3, p = geo.attributes.position, nr = geo.attributes.normal, c = geo.attributes.color;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nrm.push(nr.getX(i), nr.getY(i), nr.getZ(i)); if (c) col.push(c.getX(i), c.getY(i), c.getZ(i)); else col.push(1, 1, 1); si.push(bone, 0, 0, 0); sw.push(1, 0, 0, 0); }
    if (geo.index) for (let i = 0; i < geo.index.count; i++) idx.push(o + geo.index.getX(i)); else for (let i = 0; i < p.count; i++) idx.push(o + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4)); g.setIndex(idx);
  g.computeBoundingSphere(); g.boundingSphere.radius *= 1.6;
  return g;
}

// скелет из описания: [{ name, parent, pos:[x,y,z] в покое, в координатах корня }]
export function rig(defs) {
  const bones = [], by = {};
  defs.forEach((d, i) => { const b = new THREE.Bone(); b.name = d.name; const p = d.parent ? defs.find((q) => q.name === d.parent) : null; b.position.set(d.pos[0] - (p ? p.pos[0] : 0), d.pos[1] - (p ? p.pos[1] : 0), d.pos[2] - (p ? p.pos[2] : 0)); if (p) by[d.parent].add(b); bones.push(b); by[d.name] = b; d.i = i; });
  return { bones, by, root: bones[0] };
}
export function skinned(geo, mat, r, parent) {
  const m = new THREE.SkinnedMesh(geo, mat); parent.add(r.root); parent.add(m); parent.updateMatrixWorld(true);
  m.bind(new THREE.Skeleton(r.bones)); m.castShadow = true; m.receiveShadow = true; return m;
}
