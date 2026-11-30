// Постобработка в четыре шага:
// 1) затенение в стыках (AO) по карте глубины, 2) тени облаков и AO накладываются на кадр,
// 3) свечение ярких мест (костёр, руны, блики), 4) тилт-шифт, цветокоррекция, виньетка, зерно,
// 5) если холст плотнее внутренней картинки - растяжение готового кадра на холст (одна выборка на пиксель).
// Уровни качества (setTier): 2 - для компьютера: затенение полное, размытие в половинном разрешении (с 2026-11-25,
// замер на маке: полноэкранные проходы стоили ~20 мс); 1 - для телефона: размытие тоже в половинном, затенение проще,
// и резкая часть подчёркивается; 0 - для слабого телефона: без затенения, размытие ещё легче.
// Самое дорогое - полноэкранные проходы с десятками выборок на пиксель, их и режем.
import * as THREE from 'three';
import { PERF } from './perf.js';   // 27.11 perf2: blurHalf, postMerge

const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const DEPTH = `
  float ss(float a, float b, float x){ float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
  uniform sampler2D tDepth; uniform float uNear, uFar; uniform vec2 uTan; uniform vec3 uCen;
  // оптимизация 27.11, шаг 5 (PERF.sharp): полоса по середине кадра по высоте всегда резкая - размытие от uCen.x до uCen.y от середины
  float cen(vec2 uv){ return mix(1.0, ss(uCen.x, uCen.y, abs(uv.y - 0.5)), uCen.z); }
  float viewZ(vec2 uv){ float d = texture2D(tDepth, uv).x; return (uNear * uFar) / (uFar - d * (uFar - uNear)); }
  vec3 viewPos(vec2 uv){ float z = viewZ(uv); vec2 n = uv * 2.0 - 1.0; return vec3(n.x * uTan.x * z, n.y * uTan.y * z, -z); }
  float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`;

// 27.11 perf2 (PERF.postMerge): затенение в стыках (AO) и тени облаков - функциями, теми же формулами, что в проходе lit ниже.
// Их зовут итоговый проход (резкая часть кадра), подготовка половинного кадра для размытия и выборка ярких мест для свечения
const LITF = `
  uniform sampler2D tAO; uniform vec2 uAOTexel; uniform mat4 uCam; uniform float uTimeC, uCloud, uAO;
  float noiseC(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  float cloudAt(vec2 uv){
    float z = viewZ(uv); if (z >= uFar * 0.5) return 1.0;
    vec3 w = (uCam * vec4(viewPos(uv), 1.0)).xyz; vec2 p = w.xz * 0.055 + vec2(uTimeC * 0.02, uTimeC * 0.008);
    float c = noiseC(p) * 0.6 + noiseC(p * 2.1 + 7.0) * 0.4; return 1.0 - ss(0.52, 0.74, c) * 0.42 * uCloud; }
  float aoBlur(vec2 uv){ float o = 0.0; for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) o += texture2D(tAO, uv + vec2(float(x), float(y)) * uAOTexel * 1.6).r; return mix(1.0, o / 9.0, uAO); }`;
const litU = () => ({ tAO: { value: null }, uAOTexel: { value: new THREE.Vector2() }, uCam: { value: new THREE.Matrix4() }, uTimeC: { value: 0 }, uCloud: { value: 1 }, uAO: { value: 1 } });

export function createPost(renderer, camera, samples0 = 4) {
  let samples = samples0; // сглаживание краёв: сколько раз на пиксель проверяется, попал ли в него край
  const scn = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null); quad.frustumCulled = false; scn.add(quad);
  const run = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); renderer.render(scn, cam); };
  const shared = { uNear: { value: camera.near }, uFar: { value: camera.far }, uTan: { value: new THREE.Vector2() }, tDepth: { value: null }, uCen: { value: new THREE.Vector3(0.1, 0.3, 0) } };
  const SM = (uniforms, fs, defines = {}) => new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, defines, uniforms: Object.assign(uniforms, shared), vertexShader: VS, fragmentShader: 'precision highp float; varying vec2 vUv;' + DEPTH + fs });

  const ao = SM({ uRadius: { value: 0.8 }, uTime: { value: 0 }, uPx: { value: new THREE.Vector2() } }, `
    uniform float uRadius, uTime; uniform vec2 uPx;
    void main(){
      float z = viewZ(vUv);
      if (z > uFar * 0.5) { gl_FragColor = vec4(1.0); return; }
      vec3 p = viewPos(vUv);
      // нормаль по широкой разности: травинки и листья её не шатают
      vec2 px = vec2(uPx.x * 3.0, 0.0), py = vec2(0.0, uPx.y * 3.0);
      vec3 n = normalize(cross(viewPos(vUv + px) - viewPos(vUv - px), viewPos(vUv + py) - viewPos(vUv - py)));
      float rUv = uRadius / (z * uTan.y) * 0.5;
      float a0 = hash(vUv * 733.0) * 6.2831853, occ = 0.0;
      for (int i = 0; i < AON; i++) {
        float fi = float(i), r = sqrt((fi + 0.5) / float(AON)) * rUv, a = fi * 2.39996 + a0;
        vec3 q = viewPos(vUv + vec2(cos(a), sin(a) * (uTan.x / uTan.y)) * r);
        vec3 v = q - p; float d2 = dot(v, v);
        occ += max(dot(n, v) - 0.001 * z - 0.05, 0.0) / (d2 + 0.01) * (1.0 - ss(uRadius * uRadius, uRadius * uRadius * 4.0, d2));
      }
      float o = clamp(1.0 - occ * 0.085 * 12.0 / float(AON), 0.45, 1.0);
      gl_FragColor = vec4(o, o, o, 1.0);
    }`, { AON: 12 });

  const lit = SM({ tColor: { value: null }, tAO: { value: null }, uAOTexel: { value: new THREE.Vector2() }, uCam: { value: new THREE.Matrix4() }, uTime: { value: 0 }, uCloud: { value: 1 }, uAO: { value: 1 } }, `
    uniform sampler2D tColor, tAO; uniform vec2 uAOTexel; uniform mat4 uCam; uniform float uTime, uCloud, uAO;
    float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
    void main(){
      vec3 col = texture2D(tColor, vUv).rgb;
      float o = 1.0;
      #if AOB == 2
        // 3x3 выборки через 1.6 клетки карты затенения с линейной фильтрацией: почти то же пятно, что 5x5 (было 25 выборок на пиксель)
        o = 0.0; for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) o += texture2D(tAO, vUv + vec2(float(x), float(y)) * uAOTexel * 1.6).r;
        o /= 9.0;
      #elif AOB == 1
        vec2 d = uAOTexel * 1.1;
        o = (texture2D(tAO, vUv + d).r + texture2D(tAO, vUv - d).r + texture2D(tAO, vUv + vec2(d.x, -d.y)).r + texture2D(tAO, vUv + vec2(-d.x, d.y)).r) * 0.25;
      #endif
      o = mix(1.0, o, uAO);
      float z = viewZ(vUv);
      float cs = 1.0;
      if (z < uFar * 0.5) {
        vec3 w = (uCam * vec4(viewPos(vUv), 1.0)).xyz;
        vec2 p = w.xz * 0.055 + vec2(uTime * 0.02, uTime * 0.008);
        float c = noise(p) * 0.6 + noise(p * 2.1 + 7.0) * 0.4;
        cs = 1.0 - ss(0.52, 0.74, c) * 0.42 * uCloud;
      }
      gl_FragColor = vec4(col * o * cs, 1.0);
    }`, { AOB: 2 });

  const bright = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { tColor: { value: null }, uTexel: { value: new THREE.Vector2() } }, vertexShader: VS, fragmentShader: `
    precision highp float; varying vec2 vUv; uniform sampler2D tColor; uniform vec2 uTexel;
    float ss(float a, float b, float x){ float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
    void main(){ vec3 c = vec3(0.0);
      c += texture2D(tColor, vUv + uTexel * vec2(-1.0, -1.0)).rgb; c += texture2D(tColor, vUv + uTexel * vec2(1.0, -1.0)).rgb;
      c += texture2D(tColor, vUv + uTexel * vec2(-1.0, 1.0)).rgb; c += texture2D(tColor, vUv + uTexel * vec2(1.0, 1.0)).rgb; c *= 0.25;
      float l = max(c.r, max(c.g, c.b));
      gl_FragColor = vec4(min(c * ss(1.05, 1.9, l), vec3(12.0)), 1.0); }` });
  const kawase = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { tColor: { value: null }, uTexel: { value: new THREE.Vector2() }, uOff: { value: 0.5 } }, vertexShader: VS, fragmentShader: `
    precision highp float; varying vec2 vUv; uniform sampler2D tColor; uniform vec2 uTexel; uniform float uOff;
    void main(){ vec2 o = uTexel * uOff; vec3 c = vec3(0.0);
      c += texture2D(tColor, vUv + vec2(o.x, o.y)).rgb; c += texture2D(tColor, vUv + vec2(-o.x, o.y)).rgb;
      c += texture2D(tColor, vUv + vec2(o.x, -o.y)).rgb; c += texture2D(tColor, vUv + vec2(-o.x, -o.y)).rgb;
      gl_FragColor = vec4(c * 0.25, 1.0); }` });

  const final = SM({ tColor: { value: null }, tBloom: { value: null }, tBlur: { value: null }, uTexel: { value: new THREE.Vector2() }, uFocus: { value: 30 }, uRange: { value: 1 }, uFalloff: { value: 6 }, uMaxBlur: { value: 12 }, uTime: { value: 0 }, uExposure: { value: 1.0 }, uSat: { value: 1.15 }, uBloom: { value: 0.7 }, uSharp: { value: 0.55 }, ...litU() }, `
    uniform sampler2D tColor, tBloom, tBlur; uniform vec2 uTexel; uniform float uFocus, uRange, uFalloff, uMaxBlur, uTime, uExposure, uSat, uBloom, uSharp;
    #ifdef MERGE
    ${LITF}
    #endif
    float coc(vec2 uv){ return clamp((abs(viewZ(uv) - uFocus) - uRange) / uFalloff, 0.0, 1.0) * uMaxBlur * cen(uv); }
    vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
    void main(){
      float c = coc(vUv); vec3 col;
      if (c < 0.5) {
        col = texture2D(tColor, vUv).rgb;
        #ifdef MERGE
        col *= aoBlur(vUv) * cloudAt(vUv);   // 27.11 perf2: AO и тени облаков здесь, а не отдельным проходом lit
        #endif
        #ifdef HALF
        // Телефон рисует в низком разрешении, и резкая полоса выходит мягкой. Подчёркиваем в ней границы:
        // сравниваем пиксель с четырьмя соседями и усиливаем разницу. Размытую часть кадра не трогаем.
        vec3 nb = texture2D(tColor, vUv + vec2(uTexel.x, 0.0)).rgb + texture2D(tColor, vUv - vec2(uTexel.x, 0.0)).rgb + texture2D(tColor, vUv + vec2(0.0, uTexel.y)).rgb + texture2D(tColor, vUv - vec2(0.0, uTexel.y)).rgb;
        col = max(col + (col - nb * 0.25) * uSharp * (1.0 - c * 2.0), 0.0);
        #endif
      } else {
        #ifdef BLURHALF
        #ifdef MERGE
        // 27.11 perf2: размытый кадр уже с AO и облаками (подготовка половинного кадра); резкий - только там, где он ещё виден
        float kb = ss(0.5, 2.6, c); col = texture2D(tBlur, vUv).rgb;
        if (kb < 0.999) col = mix(texture2D(tColor, vUv).rgb * aoBlur(vUv) * cloudAt(vUv), col, kb);
        #else
        col = mix(texture2D(tColor, vUv).rgb, texture2D(tBlur, vUv).rgb, ss(0.5, 2.6, c)); // размытый кадр уже посчитан в половинном разрешении
        #endif
        #else
        vec3 acc = vec3(0.0); float ws = 0.0, jit = 0.0;
        #ifdef JIT
        jit = hash(vUv * 531.0) * 6.2831853;
        #endif
        for (int i = 0; i < DTAPS; i++) {
          float fi = float(i), r = sqrt((fi + 0.5) / float(DTAPS)), a = fi * 2.39996323 + jit;
          vec2 uv = clamp(vUv + vec2(cos(a), sin(a)) * r * c * uTexel, vec2(0.0), vec2(1.0));
          vec3 s = min(texture2D(tColor, uv).rgb, vec3(8.0));
          float w = mix(0.12, 1.0, ss(r * c - 1.5, r * c + 0.5, coc(uv)));
          w *= 1.0 + dot(s, vec3(0.3, 0.5, 0.2)) * 0.5;
          acc += s * w; ws += w;
        }
        col = acc / ws;
        #endif
      }
      col += texture2D(tBloom, vUv).rgb * uBloom;
      col *= uExposure;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = max(mix(vec3(l), col, uSat), 0.0);
      col = aces(col);
      col *= mix(0.74, 1.0, ss(1.25, 0.35, length((vUv - 0.5) * vec2(1.15, 1.3))));
      col = pow(col, vec3(1.0 / 2.2));
      col += (hash(vUv * 917.0 + uTime) - 0.5) * 0.018;
      gl_FragColor = vec4(col, 1.0);
    }`, { DTAPS: 28, JIT: 1 });
  // размытие тилт-шифт отдельным проходом в половинном разрешении: вчетверо меньше пикселей и втрое меньше выборок
  const dof = SM({ tColor: { value: null }, uTexel: { value: new THREE.Vector2() }, uFocus: { value: 30 }, uRange: { value: 1 }, uFalloff: { value: 6 }, uMaxBlur: { value: 12 } }, `
    uniform sampler2D tColor; uniform vec2 uTexel; uniform float uFocus, uRange, uFalloff, uMaxBlur;
    float coc(vec2 uv){ return clamp((abs(viewZ(uv) - uFocus) - uRange) / uFalloff, 0.0, 1.0) * uMaxBlur * cen(uv); }
    void main(){
      float c = coc(vUv); vec3 col;
      if (c < 0.5) col = texture2D(tColor, vUv).rgb;
      else {
        vec3 acc = vec3(0.0); float ws = 0.0, jit = 0.0;
        #ifdef JIT
        jit = hash(vUv * 531.0) * 6.2831853;
        #endif
        for (int i = 0; i < DTAPS; i++) {
          float fi = float(i), r = sqrt((fi + 0.5) / float(DTAPS)), a = fi * 2.39996323 + jit;
          vec2 uv = clamp(vUv + vec2(cos(a), sin(a)) * r * c * uTexel, vec2(0.0), vec2(1.0));
          vec3 s = min(texture2D(tColor, uv).rgb, vec3(8.0));
          float w = mix(0.12, 1.0, ss(r * c - 1.5, r * c + 0.5, coc(uv)));
          w *= 1.0 + dot(s, vec3(0.3, 0.5, 0.2)) * 0.5;
          acc += s * w; ws += w;
        }
        col = acc / ws;
      }
      gl_FragColor = vec4(col, 1.0);
    }`, { DTAPS: 12, JIT: 1 });

  // 27.11 perf2 (PERF.blurHalf, компьютер): размытие тилт-шифта из подготовленного половинного кадра. Было: проход dof в половинном
  // разрешении брал на каждый пиксель 16 точек полного кадра и для каждой ещё глубину (32 чтения из полноразмерных текстур,
  // разбросанных по кругу - плохо для кэша текстур). Теперь сначала подготовка (down): половинный кадр, в каждом пикселе - средний
  // цвет 2x2 (одна выборка с линейной фильтрацией) и сила размытия в альфе; затем размытие (dofP) - 16 выборок из него, цвет и
  // сила размытия в одной выборке. Резкая середина кадра (шаг 5, cen) - та же: сила размытия считается той же функцией coc.
  // При PERF.postMerge подготовка сразу накладывает AO и тени облаков (в половинном разрешении)
  const down = SM({ tColor: { value: null }, uFocus: { value: 30 }, uRange: { value: 1 }, uFalloff: { value: 6 }, uMaxBlur: { value: 12 }, ...litU() }, `
    uniform sampler2D tColor; uniform float uFocus, uRange, uFalloff, uMaxBlur;
    #ifdef MERGE
    ${LITF}
    #endif
    float coc(vec2 uv){ return clamp((abs(viewZ(uv) - uFocus) - uRange) / uFalloff, 0.0, 1.0) * uMaxBlur * cen(uv); }
    void main(){
      vec3 col = texture2D(tColor, vUv).rgb;
      #ifdef MERGE
      col *= mix(1.0, texture2D(tAO, vUv).r, uAO) * cloudAt(vUv);
      #endif
      gl_FragColor = vec4(min(col, vec3(8.0)), coc(vUv));
    }`);
  const dofP = SM({ tP: { value: null }, uTexel: { value: new THREE.Vector2() } }, `
    uniform sampler2D tP; uniform vec2 uTexel;
    void main(){
      vec4 c0 = texture2D(tP, vUv); float c = c0.a; vec3 col;
      if (c < 0.5) col = c0.rgb;
      else {
        vec3 acc = vec3(0.0); float ws = 0.0, jit = 0.0;
        #ifdef JIT
        jit = hash(vUv * 531.0) * 6.2831853;
        #endif
        for (int i = 0; i < DTAPS; i++) {
          float fi = float(i), r = sqrt((fi + 0.5) / float(DTAPS)), a = fi * 2.39996323 + jit;
          vec4 s = texture2D(tP, clamp(vUv + vec2(cos(a), sin(a)) * r * c * uTexel, vec2(0.0), vec2(1.0)));
          float w = mix(0.12, 1.0, ss(r * c - 1.5, r * c + 0.5, s.a));
          w *= 1.0 + dot(s.rgb, vec3(0.3, 0.5, 0.2)) * 0.5;
          acc += s.rgb * w; ws += w;
        }
        col = acc / ws;
      }
      gl_FragColor = vec4(col, 1.0);
    }`, { DTAPS: 16, JIT: 1 });
  // 27.11 perf2 (PERF.postMerge): выборка ярких мест для свечения - из кадра сцены, с AO (одна выборка) и тенью облаков
  const brightM = SM({ tColor: { value: null }, uTexel: { value: new THREE.Vector2() }, ...litU() }, `
    uniform sampler2D tColor; uniform vec2 uTexel;
    ${LITF}
    void main(){ vec3 c = vec3(0.0);
      c += texture2D(tColor, vUv + uTexel * vec2(-1.0, -1.0)).rgb; c += texture2D(tColor, vUv + uTexel * vec2(1.0, -1.0)).rgb;
      c += texture2D(tColor, vUv + uTexel * vec2(-1.0, 1.0)).rgb; c += texture2D(tColor, vUv + uTexel * vec2(1.0, 1.0)).rgb; c *= 0.25;
      c *= mix(1.0, texture2D(tAO, vUv).r, uAO) * cloudAt(vUv);
      float l = max(c.r, max(c.g, c.b));
      gl_FragColor = vec4(min(c * ss(1.05, 1.9, l), vec3(12.0)), 1.0); }`);
  let half = false, merge = false, rtP = null;   // 27.11 perf2: включены ли blurHalf и postMerge на этом уровне (setTier)

  // Растяжение готового кадра на холст: одна выборка на пиксель. Холст на компьютере и телефоне держит постоянную
  // плотность (иначе при смене плотности он стирается и мигает чёрным), а внутренняя картинка бывает мельче.
  // Все дорогие проходы, включая итоговый с тилт-шифтом (до 28 выборок на пиксель), считаются во внутреннем размере,
  // а в размере холста работает только этот проход. Раньше итоговый проход шёл прямо в холст: при экране x2 и
  // внутренней плотности 0.7 это в 4.6 раза больше пикселей, чем у самой картинки.
  const blit = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { tSrc: { value: null } }, vertexShader: VS,
    fragmentShader: 'precision highp float; varying vec2 vUv; uniform sampler2D tSrc; void main(){ gl_FragColor = texture2D(tSrc, vUv); }' });
  const outSize = new THREE.Vector2();
  let tier = 2, rtD = null, rtOut = null;
  function setTier(q) {
    tier = q; ao.defines.AON = q === 2 ? 12 : 6; lit.defines.AOB = q;
    // слабый телефон: десять точек без дрожания. Размытие на телефоне слабее (см. main.js), поэтому точки стоят плотно и зерна нет.
    // Раньше считали в четверть разрешения: яркие огни расплывались квадратами.
    // Компьютер (2) тоже считает размытие отдельно в половинном разрешении, 16 точек: раньше итоговый проход брал
    // до 28 точек на каждый пиксель полного кадра, и у каждой ещё глубину - 56 чтений на пиксель. Теперь - в 7 раз меньше.
    dof.defines = q === 2 ? { DTAPS: 16, JIT: 1 } : q === 1 ? { DTAPS: 12, JIT: 1 } : { DTAPS: 10 };
    final.defines = q < 2 ? { DTAPS: 28, JIT: 1, HALF: 1, BLURHALF: 1 } : { DTAPS: 28, JIT: 1, BLURHALF: 1 };
    // 27.11 perf2: только компьютер (уровень 2). postMerge - только вместе с blurHalf: размытой части кадра AO и облака
    // накладывает подготовка половинного кадра
    half = PERF.blurHalf && q === 2; merge = half && PERF.postMerge;
    if (merge) { final.defines.MERGE = 1; down.defines = { MERGE: 1 }; } else down.defines = {};
    for (const m of [ao, lit, dof, final, down, dofP, brightM]) m.needsUpdate = true;
    if (W > 2) resize(W, H);
  }
  let rtScene, rtAO, rtLit, rtA, rtB, W = 2, H = 2;
  const mk = (w, h, type) => new THREE.WebGLRenderTarget(w, h, { type, depthBuffer: false });
  function resize(w, h) {
    W = w; H = h;
    for (const t of [rtScene, rtAO, rtLit, rtA, rtB, rtD, rtOut, rtP]) if (t) { if (t.depthTexture) t.depthTexture.dispose(); t.dispose(); }
    rtP = half ? mk(W >> 1, H >> 1, THREE.HalfFloatType) : null;   // 27.11 perf2: половинный кадр с силой размытия в альфе (blurHalf)
    // готовый кадр во внутреннем размере: цвет уже в гамме экрана, поэтому хватает 8 бит; растягивается с линейной фильтрацией
    rtOut = mk(W, H, THREE.UnsignedByteType);
    rtScene = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples, depthTexture: new THREE.DepthTexture(W, H) });
    rtAO = mk(W >> 1, H >> 1, THREE.UnsignedByteType); rtLit = merge ? null : mk(W, H, THREE.HalfFloatType);   // 27.11 perf2: при postMerge прохода lit нет - и его кадра полного размера
    rtA = mk(W >> 2, H >> 2, THREE.HalfFloatType); rtB = mk(W >> 2, H >> 2, THREE.HalfFloatType); rtD = mk(W >> 1, H >> 1, THREE.HalfFloatType);
    shared.tDepth.value = rtScene.depthTexture;
    lit.uniforms.uAOTexel.value.set(2 / W, 2 / H); ao.uniforms.uPx.value.set(2 / W, 2 / H);
    final.uniforms.uTexel.value.set(1 / W, 1 / H); dof.uniforms.uTexel.value.set(1 / W, 1 / H);
    dofP.uniforms.uTexel.value.set(1 / W, 1 / H); for (const m of [final, down, brightM]) m.uniforms.uAOTexel.value.set(2 / W, 2 / H);   // 27.11 perf2
  }
  function render(scene, o) {
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    shared.uTan.value.set(t * camera.aspect, t); shared.uNear.value = camera.near; shared.uFar.value = camera.far;
    shared.uCen.value.z = o.center ? 1 : 0;   // шаг 5: резкая середина кадра (main.js, PERF.sharp)
    renderer.setRenderTarget(rtScene); renderer.clear(); renderer.render(scene, camera);
    if (tier > 0) { ao.uniforms.uTime.value = o.time; run(ao, rtAO); }
    // На слабом телефоне нет ни затенения, ни теней облаков, значит и отдельный проход ради них не нужен: берём кадр как есть.
    let base = rtScene.texture;
    // 27.11 perf2 (PERF.postMerge): прохода lit полного размера нет - AO и облака накладывают итоговый проход, подготовка
    // половинного кадра и выборка ярких мест (их общие uniform - ниже)
    if (merge) for (const m of [final, down, brightM]) { const v = m.uniforms; v.tAO.value = rtAO.texture; v.uCam.value.copy(camera.matrixWorld); v.uTimeC.value = o.time; v.uCloud.value = o.cloud; }
    else if (tier > 0) { lit.uniforms.tColor.value = rtScene.texture; lit.uniforms.tAO.value = rtAO.texture; lit.uniforms.uCam.value.copy(camera.matrixWorld);
      lit.uniforms.uTime.value = o.time; lit.uniforms.uCloud.value = o.cloud; run(lit, rtLit); base = rtLit.texture; }
    if (merge) { brightM.uniforms.tColor.value = base; brightM.uniforms.uTexel.value.set(1 / W, 1 / H); run(brightM, rtA); }
    else { bright.uniforms.tColor.value = base; bright.uniforms.uTexel.value.set(1 / W, 1 / H); run(bright, rtA); }
    kawase.uniforms.uTexel.value.set(4 / W, 4 / H);
    let src = rtA, dst = rtB;
    // пять шагов и на телефоне: при трёх свечение выходило квадратным
    for (const off of [0.5, 1.5, 2.5, 3.5, 4.5]) { kawase.uniforms.tColor.value = src.texture; kawase.uniforms.uOff.value = off; run(kawase, dst); const s = src; src = dst; dst = s; }
    const u = final.uniforms;
    u.tColor.value = base; u.tBloom.value = src.texture; u.uTime.value = o.time % 10;
    u.uFocus.value = o.focus; u.uRange.value = o.focus * 0.035; u.uFalloff.value = o.focus * 0.17; u.uMaxBlur.value = 13 * (H / 900) * o.tilt * (o.blur === undefined ? 1 : o.blur);   // blur - сила размытия от высоты камеры (main.js)
    u.uSat.value = 1.0 + 0.17 * o.tilt; u.uExposure.value = o.exposure;
    if (o.noTilt) u.uMaxBlur.value = 0;   // 27.11 perf2: строка ЗАМЕРа "без тилт-шифта" - тот же шейдер, размытие 0, проходы размытия не идут
    if (half) { const d = down.uniforms; d.tColor.value = base; d.uFocus.value = u.uFocus.value; d.uRange.value = u.uRange.value; d.uFalloff.value = u.uFalloff.value; d.uMaxBlur.value = u.uMaxBlur.value;
      if (u.uMaxBlur.value > 0.3) { run(down, rtP); dofP.uniforms.tP.value = rtP.texture; run(dofP, rtD); } u.tBlur.value = rtD.texture; }   // 27.11 perf2 (blurHalf)
    else { const d = dof.uniforms; d.tColor.value = base; d.uFocus.value = u.uFocus.value; d.uRange.value = u.uRange.value; d.uFalloff.value = u.uFalloff.value; d.uMaxBlur.value = u.uMaxBlur.value; if (u.uMaxBlur.value > 0.3) run(dof, rtD); u.tBlur.value = rtD.texture; }
    // Внутренняя картинка совпадает с холстом - итог сразу в холст. Иначе итог во внутреннем размере и дешёвое растяжение.
    renderer.getDrawingBufferSize(outSize);
    if (outSize.x === W && outSize.y === H) run(final, null);
    else { run(final, rtOut); blit.uniforms.tSrc.value = rtOut.texture; run(blit, null); }
  }
  function precompile(scene) { try { renderer.setRenderTarget(rtScene); renderer.compile(scene, camera); } catch (e) { /* не страшно: соберётся по ходу */ } renderer.setRenderTarget(null); }
  // То же для экрана загрузки, но не замораживая страницу: видеокарта собирает шейдеры параллельно, а полоса прогресса живёт.
  // Спрятанное (избы, которые ещё не начали строить, барабаны, лесопилки) на время сборки делаем видимым:
  // библиотека собирает шейдеры только для видимого, и иначе первый показ избы дал бы паузу посреди игры.
  function precompileAsync(scene) {
    const hidden = []; scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    let p;
    // без расширения KHR_parallel_shader_compile параллельной сборки нет: собираем сразу (страница замрёт, но за заставкой)
    try { renderer.setRenderTarget(rtScene); if (renderer.extensions.has('KHR_parallel_shader_compile')) p = renderer.compileAsync(scene, camera); else { renderer.compile(scene, camera); p = Promise.resolve(); } } catch (e) { p = Promise.resolve(); }
    for (const o of hidden) o.visible = false;
    renderer.setRenderTarget(null);
    return p.catch(() => {});
  }
  // Если видеокарта не смогла собрать буфер со сглаживанием, кадр был бы чёрным. Проверяем один раз и откатываемся.
  function verify() {
    if (!samples) return true;
    try { const gl = renderer.getContext(), p = renderer.properties.get(rtScene), fb = p.__webglMultisampledFramebuffer || p.__webglFramebuffer; if (!fb) return true;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb); const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; renderer.resetState(); renderer.setRenderTarget(null);
      if (!ok) { samples = 0; resize(W, H); } return ok; } catch (e) { return true; }
  }
  return { resize, render, precompile, precompileAsync, setTier, verify, setSamples(n) { if (n !== samples) { samples = n; if (W > 2) resize(W, H); } }, get samples() { return samples; }, get tier() { return tier; } };
}
