// Кружки мест под стройку (поправка 3.5, решение Лёши 18:04): светлое кольцо на земле, лежит по рельефу.
// Отличие от зон на воде (water.js uSpot): там бирюзовое бурление пены и пузыри, здесь тонкое тёплое кольцо без
// пены, с еле заметной заливкой внутри и медленным дыханием яркости (период около 6 с). Виды мест чуть разного оттенка.
// Все кружки - одна сетка и один вызов отрисовки. Видимость каждого кружка - альфа его вершин: меняем её, только
// когда кружок появляется или гаснет (плавно, за полсекунды), поэтому каждый кадр сетка не пересобирается.
import * as THREE from 'three';
import { lit } from './quality.js';

// оттенки видов (линейный цвет): деревня - сливочный, у стен - соломенный, лесопилка - тёплый древесный, башня - розоватый
export const RING_TINT = {
  core: [1.0, 0.93, 0.76],
  house: [1.0, 0.93, 0.5],
  field: [0.78, 1.0, 0.5],
  sawmill: [1.0, 0.7, 0.4],
  fishery: [0.6, 0.9, 1.0],
  tower: [1.0, 0.62, 0.58],
  // поправка 3.6: дальние земли
  rye: [0.78, 1.0, 0.5],
  oakmill: [1.0, 0.7, 0.4],
  stand: [0.85, 1.0, 0.7],
  wreck: [0.6, 0.9, 1.0],
};
// Проверка 26.11 (снимок p1-dusk-arrows): кольца 0.075 + края по 0.05 с заливкой 0.07 при полной яркости заливали кадр
// толстыми белыми обручами. Теперь кольцо вдвое тоньше, заливка почти незаметна, а яркость - по уровням (setWanted):
// тихо (места есть, веры на постройку нет), заметнее (вера на самое дешёвое здесь есть), ярко - под курсором
const BAND = 0.036, FADE = 0.03, FILL = 0.025, LIFT = 0.045;   // ширина кольца, мягкий край, заливка внутри, подъём над землёй
export const RING_LEVEL = { quiet: 0.22, can: 0.42, hover: 1 };
// Режим духа (бриф 26.11 08:14): яркость кружков ведёт дух - все тусклые, место, с которым дух сейчас взаимодействует, ярче,
// пока платит - ещё ярче. spirit.js ставит RING_FOCUS.fn(p, i, want) -> доля яркости; want - что решил siege.js (0 - не виден).
// Сетка кружков одна на игру (siege.js), поэтому крючок общий на модуль
export const RING_FOCUS = { fn: null };

// list: [{ x, z, r, kind }]. height(x, z) - высота земли
export function createPlotRings(list, height) {
  // ряды вершин от середины наружу: середина, начало заливки у кольца, внутренний мягкий край, кольцо, внешний мягкий край
  const rows = [[0, FILL * 0.15], [-BAND / 2 - FADE, FILL], [-BAND / 2, 1], [BAND / 2, 1], [BAND / 2 + FADE, 0]];
  const pos = [], col = [], idx = [], meta = [];
  for (const p of list) {
    const n = Math.max(28, Math.round(p.r * 44)), base = pos.length / 3, t = RING_TINT[p.kind] || RING_TINT.core;
    meta.push({ p, base, count: 1 + n * (rows.length - 1), alpha: [], k: 0, want: 0 });
    const m = meta[meta.length - 1];
    pos.push(p.x, 0, p.z); col.push(t[0], t[1], t[2], 0); m.alpha.push(rows[0][1]);
    for (let j = 1; j < rows.length; j++) for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, rr = p.r + rows[j][0]; pos.push(p.x + Math.cos(a) * rr, 0, p.z + Math.sin(a) * rr); col.push(t[0], t[1], t[2], 0); m.alpha.push(rows[j][1]); }
    // заливка: веер от середины к первому ряду; кольцо: полосы между соседними рядами
    for (let i = 0; i < n; i++) { const i2 = (i + 1) % n; idx.push(base, base + 1 + i2, base + 1 + i); }
    for (let j = 1; j < rows.length - 1; j++) for (let i = 0; i < n; i++) { const i2 = (i + 1) % n, a0 = base + 1 + (j - 1) * n, a1 = base + 1 + j * n; idx.push(a0 + i, a0 + i2, a1 + i, a0 + i2, a1 + i2, a1 + i); }
  }
  const geo = new THREE.BufferGeometry();
  const aPos = new THREE.Float32BufferAttribute(pos, 3), aCol = new THREE.Float32BufferAttribute(col, 4);
  geo.setAttribute('position', aPos); geo.setAttribute('color', aCol); geo.setIndex(idx);
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  // освещённое кольцо: днём светлое, ночью гаснет вместе с землёй; лёгкое свечение, чтобы читалось и в сумерках
  const mat = lit({ vertexColors: true, transparent: true, depthWrite: false, roughness: 1, metalness: 0, envMapIntensity: 0, emissive: 0xfff0d0, emissiveIntensity: 0.06, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const mesh = new THREE.Mesh(geo, mat); mesh.renderOrder = 2; mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true;

  // уложить кружки на землю (высота меняется, когда поднимается земля)
  function drape() {
    for (let v = 0; v < aPos.count; v++) aPos.setY(v, height(aPos.getX(v), aPos.getZ(v)) + LIFT);
    aPos.needsUpdate = true; geo.computeBoundingSphere();
  }
  function writeAlpha(m) { for (let v = 0; v < m.count; v++) aCol.setW(m.base + v, m.alpha[v] * m.k); }
  // on(p, i) - яркость кружка i: 0 - не виден, дальше доля (RING_LEVEL); true - как 1
  let dirty = false;
  function setWanted(on) { meta.forEach((m, i) => { const v = on(m.p, i); m.want = v === true ? 1 : Math.max(0, Math.min(1, +v || 0)); }); }
  function update(dt, time) {
    const F = RING_FOCUS.fn;
    for (let i = 0; i < meta.length; i++) { const m = meta[i], w = F ? Math.max(0, Math.min(1, F(m.p, i, m.want))) : m.want; if (m.k === w) continue;
      m.k = w > m.k ? Math.min(w, m.k + dt * (F ? 5 : 3)) : Math.max(w, m.k - dt * 3); writeAlpha(m); dirty = true; }
    if (dirty) { aCol.needsUpdate = true; dirty = false; }
    mesh.visible = meta.some((m) => m.k > 0);
    mat.opacity = 0.82 + 0.18 * Math.sin(time * 1.05);   // медленное дыхание, не пульс
  }
  drape();
  return { mesh, drape, setWanted, update, list: meta.map((m) => m.p), shown: () => meta.filter((m) => m.k > 0).length, levels: () => meta.map((m) => +m.k.toFixed(2)) };
}
