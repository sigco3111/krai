// Океан. Цвет зависит от глубины под точкой (карта высот рельефа), у берега бегут полосы пены,
// рябь даёт отражение неба и блики солнца. Места, где можно поднять землю, светятся и бурлят.
import * as THREE from 'three';
import { REGIONS, NREG, baseField, regionGauss, extras, heightFrom, POND_BOWL, POND_R } from './terrain.js';
import { LAY } from './layout.js';
import { SKY_GLSL } from './sky.js';

const HX = 54, HZ = 44, CX = 0, CZ = -0.5, TW = 384, TH = 312; // область карты высот

export function createWater(sky) {
  const data = new Uint16Array(TW * TH);
  const tex = new THREE.DataTexture(data, TW, TH, THREE.RedFormat, THREE.HalfFloatType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  const toHalf = THREE.DataUtils.toHalfFloat;
  // слагаемые высоты для каждой точки карты считаем один раз, тогда пересчёт при подъёме дешёвый
  const NT = TW * TH, FB = new Float32Array(NT), UND = new Float32Array(NT), MT = new Float32Array(NT), HILL = new Float32Array(NT), G = [];
  for (let k = 0; k < NREG; k++) G.push(new Float32Array(NT));
  for (let j = 0; j < TH; j++) for (let i = 0; i < TW; i++) {
    const x = CX - HX / 2 + (i + 0.5) / TW * HX, z = CZ - HZ / 2 + (j + 0.5) / TH * HZ, k = j * TW + i;
    FB[k] = baseField(x, z); for (let q = 0; q < NREG; q++) G[q][k] = regionGauss(q, x, z);
    const e = extras(x, z); UND[k] = e.und; MT[k] = e.mt; HILL[k] = e.hill;
  }
  function bake(x0 = 0, x1 = TW - 1, z0 = 0, z1 = TH - 1) {
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) { const k = j * TW + i; data[k] = toHalf(heightFrom(FB[k], G, k, UND[k], MT[k], HILL[k])); }
    tex.needsUpdate = true;
  }
  bake();
  // пока земля поднимается, пересчитываем только её окрестность
  const ix = (x) => Math.max(0, Math.min(TW - 1, Math.floor((x - (CX - HX / 2)) / HX * TW)));
  const iz = (z) => Math.max(0, Math.min(TH - 1, Math.floor((z - (CZ - HZ / 2)) / HZ * TH)));
  const boxes = REGIONS.map((r) => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const b of r.lobes) { const rad = b[2] * 2.2; x0 = Math.min(x0, b[0] - rad); x1 = Math.max(x1, b[0] + rad); z0 = Math.min(z0, b[1] - rad); z1 = Math.max(z1, b[1] + rad); } return [ix(x0), ix(x1), iz(z0), iz(z1)]; });
  function bakeRegion(i) { const b = boxes[i]; bake(b[0], b[1], b[2], b[3]); }

  const U = {
    tH: { value: tex }, uOrg: { value: new THREE.Vector2(CX - HX / 2, CZ - HZ / 2) }, uSize: { value: new THREE.Vector2(HX, HZ) },
    uTime: { value: 0 }, uDeep: { value: new THREE.Color(0x0b3f63) }, uShal: { value: new THREE.Color(0x35c6b4) },
    uSand: { value: new THREE.Color(0xd9c592) }, uFoam: { value: new THREE.Color(0xf4f8f6) }, uAmb: { value: new THREE.Color() },
    uFogCol: { value: new THREE.Color() }, uFogNear: { value: 90 }, uFogFar: { value: 400 },
    uSpot: { value: REGIONS.map((r) => new THREE.Vector3(r.x, r.z, 0)) }, // z: яркость метки: 0 скрыта, до 1 можно поднимать
    // П7 (тест руками 6): водопой (terrain.js POND_BOWL) - та же вода, темнее и тише: x, z середины, радиус кромки (0 - нет озера)
    uLake: { value: new THREE.Vector3(LAY.pond.x, LAY.pond.z, POND_BOWL ? POND_R : 0) }, uLakeDeep: { value: new THREE.Color(0x0c2f33) }, uLakeShal: { value: new THREE.Color(0x2a7f72) },
    uNight: sky.U.uNight, uTop: sky.U.uTop, uHor: sky.U.uHor, uSunDir: sky.U.uSunDir, uSunCol: sky.U.uSunCol,
  };
  const mat = new THREE.ShaderMaterial({
    defines: { WOCT: 4 }, // сколько слоёв ряби: телефону хватает трёх, слабому - двух
    uniforms: U,
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `
      precision highp float;
      varying vec3 vW;
      uniform sampler2D tH; uniform vec2 uOrg; uniform vec2 uSize; uniform float uTime;
      uniform vec3 uDeep, uShal, uSand, uFoam, uAmb, uFogCol; uniform float uFogNear, uFogFar;
      uniform vec3 uSpot[${NREG}]; uniform float uNight;
      uniform vec3 uLake, uLakeDeep, uLakeShal;
      ${SKY_GLSL}
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      float waves(vec2 p){
        float t = uTime;
        float h = noise(p * 1.7 + vec2(t * 0.35, t * 0.22)) * 0.5;
        h += noise(p * 3.9 - vec2(t * 0.5, t * 0.31)) * 0.28;
        #if WOCT > 2
        h += noise(p * 8.7 + vec2(t * 0.7, -t * 0.6)) * 0.14;
        #endif
        #if WOCT > 3
        h += noise(p * 19.0 - vec2(t * 0.9, t * 0.8)) * 0.08;
        #endif
        return h;
      }
      void main(){
        vec2 uv = (vW.xz - uOrg) / uSize;
        float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
        float h = mix(-1.7, texture2D(tH, uv).r, inside);
        float depth = max(-h, 0.0);
        float lake = uLake.z > 0.0 ? ss(uLake.z + 0.9, uLake.z + 0.25, length(vW.xz - uLake.xy)) : 0.0;   // П7: 1 - вода водопоя
        // ревью раунда 6: пока Водопой в море (земля не поднята), на его месте в открытом море стояло тёмно-зелёное пятно без
        // прибоя. Озёрная вода - только когда борт чаши (2 ед. от середины, 4 точки) над водой: растёт вместе с подъёмом земли
        if (lake > 0.0) { float rim = 1e3; for (int i = 0; i < 4; i++) { vec2 o = vec2(i == 0 ? 2.0 : i == 1 ? -2.0 : 0.0, i == 2 ? 2.0 : i == 3 ? -2.0 : 0.0);
          rim = min(rim, texture2D(tH, (uLake.xy + o - uOrg) / uSize).r); } lake *= ss(-0.1, 0.3, rim); }
        float dist = length(cameraPosition - vW);
        // рябь: наклон поверхности из разности высот шума, вдали сглаживаем
        float e = 0.06;
        float w0 = waves(vW.xz), wx = waves(vW.xz + vec2(e, 0.0)), wz = waves(vW.xz + vec2(0.0, e));
        float amp = 0.11 * ss(260.0, 20.0, dist) * (0.35 + 0.65 * ss(0.0, 0.5, depth)) * (1.0 - 0.55 * lake);
        vec3 N = normalize(vec3(-(wx - w0) / e * amp, 1.0, -(wz - w0) / e * amp));
        vec3 Vd = normalize(cameraPosition - vW);
        // ночью вдали (дальше 6, полностью с 30) отражение и блики луны считаем по сглаженной нормали и с более широким,
        // но тусклым бликом: мелкая рябь там мельче пикселя, и блик с показателем 220 вспыхивал в случайных пикселях -
        // море рябило белыми точками (проверка 26.11, п.4). Днём и вблизи - как было. Лишних выборок шума нет
        float far = ss(6.0, 30.0, dist) * uNight;
        vec3 Ns = normalize(vec3(N.x * (1.0 - 0.5 * far), 1.0, N.z * (1.0 - 0.5 * far)));
        float shin = 220.0 - 150.0 * far;
        float F = 0.03 + 0.97 * pow(1.0 - max(dot(Ns, Vd), 0.0), 5.0);
        vec3 refl = skyBase(reflect(-Vd, Ns));
        float sunL = max(uSunDir.y, 0.0);
        vec3 light = uAmb + uSunCol * (0.35 + 0.65 * sunL) * mix(1.0, 0.16, uNight);
        vec3 body = mix(mix(uShal, uLakeShal, lake), mix(uDeep, uLakeDeep, lake), ss(0.0, mix(1.25, 0.55, lake), depth));
        body = mix(uSand * 0.9, body, ss(0.0, 0.2, depth)) * light;
        vec3 col = mix(body, refl, F * 0.85);
        float sp = pow(max(dot(reflect(-uSunDir, Ns), Vd), 0.0), shin) * shin / 220.0;
        col += uSunCol * sp * 5.0 * (1.0 - 0.8 * uNight);   // ночью лунная дорожка мягче: блики луны рассыпались белым шумом по всему морю
        // прибой: полосы идут к берегу и рвутся шумом
        float n1 = noise(vW.xz * 2.3 + uTime * 0.15), n2 = noise(vW.xz * 7.0 - uTime * 0.3);
        float band = sin(depth * 21.0 + uTime * 1.5 + n1 * 5.0) * 0.5 + 0.5;
        float foam = ss(0.42, 0.0, depth) * ss(0.62, 0.9, band + n2 * 0.35) * (1.0 - 0.8 * lake);   // П7: у озера прибоя нет - пена только у кромки
        foam = max(foam, ss(0.075, 0.0, depth) * (0.55 + n2 * 0.5));
        foam *= inside;
        // места силы: кольцо света и пузыри там, где можно поднять землю
        for (int i = 0; i < ${NREG}; i++) {
          float d = length(vW.xz - uSpot[i].xy);
          // место силы: вода бурлит. Пятна пены ходят и лопаются, со дна поднимается светлая вода
          vec2 q = vW.xz - uSpot[i].xy; float m = ss(2.4, 0.5, d) * uSpot[i].z;
          if (m < 0.002) continue; // вдали от места силы шум не считаем: раньше эти 27 выборок шума шли на каждый пиксель моря
          float n1 = noise(q * 2.6 + vec2(uTime * 0.9, -uTime * 0.7)), n2 = noise(q * 6.5 - vec2(uTime * 1.9, uTime * 1.4)), n3 = noise(q * 15.0 + vec2(uTime * 0.6, uTime * 3.4));
          float boil = ss(0.5, 0.74, n1 * 0.55 + n2 * 0.45 + ss(1.5, 0.0, d) * 0.16), fizz = ss(0.7, 0.88, n3) * 0.55;
          col = mix(col, vec3(0.3, 0.86, 0.82) * light, m * 0.5);
          col += vec3(0.1, 0.5, 0.55) * m * (0.12 + 0.3 * uNight);
          foam = max(foam, clamp(boil + fizz, 0.0, 1.0) * m);
        }
        col = mix(col, uFoam * light, clamp(foam, 0.0, 1.0));
        col = mix(col, uFogCol, ss(uFogNear, uFogFar, dist));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(640, 72), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 1;
  return { mesh, U, bake, bakeRegion, setQuality(q) { const n = q === 2 ? 4 : q === 1 ? 3 : 2; if (mat.defines.WOCT !== n) { mat.defines.WOCT = n; mat.needsUpdate = true; } } };
}
