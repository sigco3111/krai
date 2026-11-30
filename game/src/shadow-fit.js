// Шаг 1 оптимизации кадра (бриф 27.11): тени.
// 1) Теневая камера охватывает только то, что видно в кадре (раньше - весь остров 50x42 при любой камере).
//    Солнце светит параллельно, поэтому тень на видимой земле отбрасывает только то, что лежит на тех же лучах:
//    достаточно накрыть видимую землю (с запасом на высоту построек), глубина теневой камеры остаётся прежней.
//    Охват - прямоугольник в осях солнца, стороны ступенями (x1.2), середина стоит на сетке в 1/16 охвата: при ходьбе карта не дрожит
//    (сдвиг кратен целому числу клеток карты) и меняется редко - только когда видимая земля вышла за край.
// 2) Карта теней меньше (компьютер 2048 вместо 4096, телефон 1024 вместо 2048): охват меньше, клеток на единицу
//    земли на ступенях игры и приближения больше, чем было; при виде на весь остров - 41 на единицу, а пиксель
//    экрана там около 0.05 ед. (20 пикселей на единицу) - разницы не видно.
// 3) Неподвижное (земля, лес, камни) рисуется в карту теней только когда что-то сменилось: камера теней сдвинулась,
//    солнце повернулось (закат, рассвет), земля поднялась, лес вырос, дальние деревья сменили модель. Эта карта
//    хранится отдельно; в обычном кадре теней она копируется в рабочую (одно копирование глубины), и поверх
//    дорисовываются только подвижные и прочие (жители, звери, дух, постройки).
import * as THREE from 'three';
import { PSTATE } from './perf.js';

const BOX = { x0: -24.5, x1: 24.5, z0: -17.5, z1: 17 }, Y0 = 0, Y1 = 2.6, SMIN = 8, STEP = 1.2, SMAX = 72;
const NDC = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

export function createShadowFit(renderer, sun, camera, { useStatic = true, staticList = () => [] } = {}) {
  const sc = sun.shadow.camera, m4 = new THREE.Matrix4(), ax = new THREE.Vector3(), ay = new THREE.Vector3(), az = new THREE.Vector3();
  const p = new THREE.Vector3(), d = new THREE.Vector3(), c = new THREE.Vector3(), L = new THREE.Vector3(), O = new THREE.Vector3(0, 0, 0), UP = new THREE.Vector3(0, 1, 0);
  const cur = { Su: 0, Sv: 0, cu: 0, cv: 0, lx: 9, ly: 9, lz: 9, changes: 0 };
  // многоугольник на плоскости y, обрезанный по прямоугольнику острова (Сазерленд - Ходжмен)
  const clip = (poly, k, lim, keepLess) => { const out = []; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], ia = keepLess ? a[k] <= lim : a[k] >= lim, ib = keepLess ? b[k] <= lim : b[k] >= lim; if (ia) out.push(a); if (ia !== ib) { const t = (lim - a[k]) / (b[k] - a[k]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } } return out; };
  const qz = (req) => { let S = SMIN; while (S < req * 1.12 && S < SMAX) S *= STEP; return S; };
  // ---- видимая земля -> прямоугольник в осях солнца
  function fit(lightDir) {
    L.copy(lightDir).normalize();
    m4.lookAt(L, O, UP); ax.setFromMatrixColumn(m4, 0); ay.setFromMatrixColumn(m4, 1); az.setFromMatrixColumn(m4, 2);
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const y of [Y0, Y1]) {
      let poly = [];
      for (const [nx, ny] of NDC) {
        p.set(nx, ny, 0.5).unproject(camera); d.copy(p).sub(camera.position).normalize();
        let t = d.y < -1e-3 ? (y - camera.position.y) / d.y : 160; if (t < 0) t = 0; t = Math.min(t, 160);
        poly.push([camera.position.x + d.x * t, camera.position.z + d.z * t]);
      }
      poly = clip(clip(clip(clip(poly, 0, BOX.x0, false), 0, BOX.x1, true), 1, BOX.z0, false), 1, BOX.z1, true);
      for (const [x, z] of poly) { p.set(x, y, z); const u = p.dot(ax), v = p.dot(ay); u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    }
    if (u0 > u1) { p.set(camera.position.x, 0, camera.position.z); u0 = u1 = p.dot(ax); v0 = v1 = p.dot(ay); }   // смотрим в море - охват минимальный
    const M = 1.0; u0 -= M; u1 += M; v0 -= M; v1 += M;   // запас: размытие края тени и тень духа у края кадра
    const turned = Math.abs(L.x - cur.lx) + Math.abs(L.y - cur.ly) + Math.abs(L.z - cur.lz) > 1e-5;
    const ru = u1 - u0, rv = v1 - v0, hu = cur.Su / 2, hv = cur.Sv / 2, LO = STEP * STEP * STEP;
    const inside = !turned && cur.Su > 0 && u0 >= cur.cu - hu && u1 <= cur.cu + hu && v0 >= cur.cv - hv && v1 <= cur.cv + hv;
    if (inside && ru > cur.Su / LO && rv > cur.Sv / LO) { place(); return false; }   // всё видимое в охвате и охват не слишком велик: карта та же
    let Su = qz(ru), Sv = qz(rv);
    for (let k = 0; k < 3; k++) {
      const gu = Su / 16, gv = Sv / 16, cu = Math.round((u0 + u1) / 2 / gu) * gu, cv = Math.round((v0 + v1) / 2 / gv) * gv;
      const okU = u0 >= cu - Su / 2 && u1 <= cu + Su / 2, okV = v0 >= cv - Sv / 2 && v1 <= cv + Sv / 2;
      if ((okU && okV) || k === 2) { Object.assign(cur, { Su, Sv, cu, cv }); break; }
      if (!okU) Su *= STEP; if (!okV) Sv *= STEP;
    }
    cur.lx = L.x; cur.ly = L.y; cur.lz = L.z; cur.changes++;
    place();
    Object.assign(sc, { left: -cur.Su / 2, right: cur.Su / 2, top: cur.Sv / 2, bottom: -cur.Sv / 2 }); sc.updateProjectionMatrix();
    return true;
  }
  // солнце и его цель - каждый кадр: main.js tick ставит солнце над серединой острова (как было без флага)
  function place() { c.copy(ax).multiplyScalar(cur.cu).addScaledVector(ay, cur.cv); sun.target.position.copy(c); sun.position.copy(c).addScaledVector(L, 75); }
  // ---- неподвижное отдельно
  const sm = renderer.shadowMap, render0 = sm.render.bind(sm), clear0 = renderer.clear.bind(renderer);
  let cache = null, key = '', restoring = false, stats = { full: 0, dyn: 0 };
  function cacheFor(size) {
    if (cache && cache.width === size) return cache;
    if (cache) { cache.depthTexture.dispose(); cache.dispose(); }
    cache = new THREE.WebGLRenderTarget(size, size, { depthBuffer: true });
    cache.depthTexture = new THREE.DepthTexture(size, size, THREE.UnsignedIntType); cache.depthTexture.format = THREE.DepthFormat;
    renderer.initRenderTarget(cache); key = ''; return cache;
  }
  // вместо очистки карты теней - копия карты неподвижного
  renderer.clear = function (color, depth, stencil) {
    if (restoring && sun.shadow.map && renderer.getRenderTarget() === sun.shadow.map) {
      renderer.copyTextureToTexture(cache.depthTexture, sun.shadow.map.depthTexture); renderer.setRenderTarget(sun.shadow.map); return;
    }
    return clear0(color, depth, stencil);
  };
  let forceFull = false;
  sm.render = function (lights, scene, cam) {
    if (!useStatic || (sm.autoUpdate === false && sm.needsUpdate === false)) return render0(lights, scene, cam);
    const st = new Set(staticList()), size = sun.shadow.mapSize.x;
    const k = [cur.Su, cur.Sv, cur.cu, cur.cv, cur.lx, cur.ly, cur.lz, size, PSTATE.staticVer].join(',');
    if (k !== key || forceFull || !sun.shadow.map) {
      // 1) неподвижное: всё прочее на этот проход без тени
      const off = []; scene.traverse((o) => { if (o.castShadow && (o.isMesh || o.isPoints || o.isLine) && !st.has(o)) { off.push(o); o.castShadow = false; } });
      render0(lights, scene, cam); for (const o of off) o.castShadow = true;
      renderer.copyTextureToTexture(sun.shadow.map.depthTexture, cacheFor(size).depthTexture);
      key = k; forceFull = false; stats.full++; sm.needsUpdate = true;
    }
    // 2) подвижное и прочее - поверх копии неподвижного
    const on = []; for (const o of st) if (o.castShadow) { on.push(o); o.castShadow = false; }
    restoring = true; try { render0(lights, scene, cam); } finally { restoring = false; for (const o of on) o.castShadow = true; }
    stats.dyn++;
  };
  return { fit, cur, stats, invalidate() { forceFull = true; } };
}
