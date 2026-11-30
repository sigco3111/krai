// Оптимизация кадра (бриф 27.11, после раунда 6): все новые ускорения - за флагами в одном месте.
// Адрес:
//   ?perf=0           - всё как было в раунде 6 (сравнить с новым на своём маке: ?perf=0&fps против ?fps);
//   без параметра     - новое: тени по видимой области, трава плитками, простые дальние деревья;
//   ?perfoff=grass,lod - выключить отдельные шаги (имена - ключи PERF ниже), остальное новое;
//   ?dynres           - динамическое разрешение (шаг 4), по умолчанию выключено.
//   ?fps              - маленький счётчик кадров в углу (вызовы отрисовки, треугольники, тени).
const Q = typeof location !== 'undefined' ? location.search : '';
const OFF = /[?&]perf=0\b/.test(Q);
const OFFS = new Set(((/[?&]perfoff=([\w,.]+)/.exec(Q) || [])[1] || '').split(/[,.]/).filter(Boolean));   // через запятую или точку: perfoff=grass,lod
const on = (k, def = true) => !OFF && def && !OFFS.has(k);
export const PERF = {
  // шаг 1. Тени: теневая камера охватывает только видимую часть острова (а не весь остров), карта меньше при той же
  // или лучшей чёткости, мелочь (камни) тень не отбрасывает, неподвижное (земля, лес, камни) рисуется в карту теней
  // редко и хранится отдельно - каждый кадр теней дорисовываются только жители, звери, дух и постройки
  shadowFit: on('shadow'),
  shadowStatic: on('shadow') && on('static'),
  shadowSmall: on('shadow'),
  // шаг 2. Трава и цветы плитками с отсечением по кадру, дальние плитки реже
  grassTiles: on('grass'),
  // шаг 3. Дальние деревья проще (меньше карточек листвы), с учётом размытия тилт-шифта
  treeLod: on('lod'),
  // шаг 5. Выигрыш кадра - в чёткость: на компьютере потолок плотности картинки до плотности экрана (2 на ретине, было 1.5),
  // центр кадра (полоса вокруг середины по высоте) всегда резкий, тилт-шифт - только вверху и внизу, чёткость текстур
  // земли и построек под углом (анизотропная фильтрация)
  sharp: on('sharp'),
  // шаг 4. Динамическое разрешение - только по ?dynres
  dynRes: !OFF && /[?&]dynres\b/.test(Q) && !OFFS.has('dynres'),
  // 27.11 perf2: второй раунд (замер на маке: видеокарта упирается в закраску пикселей, трава - самое дорогое).
  // grassOp - трава на компьютере: свет (небо, солнце с тенью, огни, отражение неба) считается в вершинах пучка, а не в каждом
  // пикселе; пиксель травы - только цвет и туман. Трава рисуется после построек, деревьев и людей (что закрыто ими -
  // отбрасывается по глубине до закраски), но до земли. ?perfoff=grassop - прежний материал (veg.js createGrass)
  grassOp: on('grassop'),
  // blurHalf - тилт-шифт на компьютере: половинный кадр готовится один раз (цвет и сила размытия в одной текстуре), размытие
  // берёт по 16 выборок из него, а не по 32 из полного кадра и глубины. ?perfoff=blurhalf - как было (post.js)
  blurHalf: on('blurhalf'),
  // postMerge - затенение в стыках и тени облаков накладываются в итоговом проходе, а не отдельным проходом полного размера
  // (один проход полного разрешения меньше). ?perfoff=postmerge - как было (post.js)
  postMerge: on('postmerge'),
};
export const FPS_ON = /[?&]fps\b/.test(Q);
// счётчик изменений неподвижного (земля поднялась, лес вырос или опустился, дальние деревья сменили модель):
// карта теней неподвижного перерисовывается, только когда он сменился (shadow-fit.js)
export const PSTATE = { staticVer: 0 };
// тилт-шифт этого кадра (main.js draw, те же числа, что уходят в post.js): фокус - расстояние до точки обзора, полоса резкости,
// спад, наибольшее размытие в пикселях. По нему трава и деревья знают, где кадр размыт (там их можно рисовать проще)
// cen - шаг 5 (PERF.sharp): полоса по середине кадра по высоте резкая всегда: размытие растёт от cen[0] до cen[1]
// (расстояние от середины по высоте в долях кадра), cen[2] - включено (post.js cen)
export const TILT = { focus: { value: new Float32Array([30, 1, 5, 0]) }, cen: { value: new Float32Array([0.1, 0.3, 0]) } };
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// размытие (в пикселях) на расстоянии z от камеры вдоль взгляда; uvd - расстояние от середины кадра по высоте (0..0.5)
export const cocAt = (z, uvd = 0.5) => { const t = TILT.focus.value, c = TILT.cen.value; return Math.min(1, Math.max(0, (Math.abs(z - t[0]) - t[1]) / t[2])) * t[3] * (c[2] ? ss(c[0], c[1], uvd) : 1); };
// ближайшее к середине кадра по высоте место шара (центр в координатах камеры v, радиус r): для cocAt
export const uvdOf = (v, r, proj) => { const z = Math.max(0.1, -v.z), ny = v.y * proj.elements[5] / z, nr = r * proj.elements[5] / z; return Math.max(0, Math.abs(ny) / 2 - nr / 2); };
export const staticDirty = () => { PSTATE.staticVer++; };
// Шаг 4 (только по ?dynres, по умолчанию выключено): динамическое разрешение. Если сглаженное время кадра дольше бюджета
// DYN.HOLD_S секунд подряд - внутренняя картинка на ступень мельче (1 -> 0.9 -> 0.825 -> 0.75 от нынешней плотности);
// если кадр долго (DYN.UP_S) с запасом быстрее бюджета - на ступень обратно. Холст и интерфейс не меняются, растяжение
// готового кадра на холст уже есть (post.js). Бюджет: ?dynres=20 - 20 мс; по умолчанию компьютер 20 мс (60 Гц с запасом),
// телефон 35 мс (его цель - ровные 30). Прежняя подстройка (deskq.js на компьютере, лестница на телефоне) включается,
// только когда динамическое разрешение уже на нижней ступени: сначала быстрый мелкий шаг, потом прежние.
export const DYN = { STEPS: [1, 0.9, 0.825, 0.75], HOLD_S: 0.5, UP_S: 3, UP_K: 0.78, COOL_S: 1.2 };
export function createDynRes(budgetMs) {
  const m = /[?&]dynres=(\d+)/.exec(Q), budget = m ? +m[1] : budgetMs;
  const S = { i: 0, slow: 0, fast: 0, cool: 2, budget };
  // ema - сглаженное время кадра, мс; sec - реальные секунды кадра. Ответ: true - ступень сменилась (S.k новая)
  function step(ema, sec) {
    S.cool -= sec; if (S.cool > 0) return false;
    S.slow = ema > budget ? S.slow + sec : 0; S.fast = ema < budget * DYN.UP_K ? S.fast + sec : 0;
    if (S.slow >= DYN.HOLD_S && S.i < DYN.STEPS.length - 1) { S.i++; S.slow = 0; S.cool = DYN.COOL_S; return true; }
    if (S.fast >= DYN.UP_S && S.i > 0) { S.i--; S.fast = 0; S.cool = DYN.COOL_S * 2; return true; }
    return false;
  }
  return { step, S, get k() { return DYN.STEPS[S.i]; }, get floor() { return S.i === DYN.STEPS.length - 1; } };
}
// Шаг 5: анизотропная фильтрация текстур земли, построек и людей (не инстансов - трава, листва, камни без текстур или
// с прозрачностью по альфе). Под углом камеры текстура не мылится. Обходим сцену раз в несколько секунд: новые
// постройки получают то же. Каждая текстура перезаливается один раз
const anisoDone = new WeakSet();
export function applyAniso(scene, n) {
  if (!(n > 1)) return 0; let k = 0;
  scene.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh) return;
    for (const m of [].concat(o.material)) if (m) for (const key of ['map', 'bumpMap', 'normalMap', 'roughnessMap']) {
      const t = m[key]; if (!t || anisoDone.has(t)) continue; anisoDone.add(t);
      if (t.isRenderTargetTexture || !t.image || t.anisotropy >= n) continue;
      t.anisotropy = n; t.needsUpdate = true; k++;
    }
  });
  return k;
}
// 27.11 perf2: счётчик закраски для проверок (tools/perf2-check.mjs, __dbg.px). В песочнице нет видеокарты и миллисекунды
// не показательны, поэтому меряем работу: сколько пикселей закрашивает выбранная часть сцены в обычном порядке отрисовки.
// Выбранные сетки рисуются копией своего материала, которая вместо цвета прибавляет 1 в пиксель; у остальных цвет не пишется,
// пишется только глубина. Итог: frags - закрашено пикселей с учётом перекрытий (то, что видеокарта посчитает при раннем
// отсеве по глубине), px - сколько пикселей кадра покрыто хоть раз. Без сглаживания, во внутреннем размере кадра.
// На игру не влияет: вызывается только руками.
export function countPixels(THREE, renderer, scene, camera, W, H, pick) {
  const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.UnsignedByteType, depthBuffer: true });
  const swaps = [], cw = new Map(), clones = new Map();
  const cnt = (m) => {
    if (clones.has(m)) return clones.get(m);
    const c = m.clone(), ob = m.onBeforeCompile, ck = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
    c.onBeforeCompile = (sh, r) => { if (ob) ob.call(m, sh, r); sh.fragmentShader = sh.fragmentShader.replace(/\}\s*$/, '\ngl_FragColor = vec4(vec3(1.0 / 255.0), 1.0); }\n'); };
    c.customProgramCacheKey = () => ck + '|px-count';
    if (m.uniforms) c.uniforms = m.uniforms;   // общие uniform (рост земли, ветер) - те же объекты
    c.blending = THREE.AdditiveBlending; c.transparent = false; c.colorWrite = true; c.depthWrite = m.depthWrite; c.depthTest = m.depthTest;
    clones.set(m, c); return c;
  };
  scene.traverse((o) => {
    if (!o.isMesh && !o.isPoints && !o.isLine && !o.isSprite) return;
    if (pick(o)) { swaps.push([o, o.material]); o.material = Array.isArray(o.material) ? o.material.map(cnt) : cnt(o.material); }
    else for (const m of [].concat(o.material)) if (m && !cw.has(m)) { cw.set(m, m.colorWrite); m.colorWrite = false; }
  });
  const prevT = renderer.getRenderTarget(), prevAuto = renderer.shadowMap.needsUpdate, cc = new THREE.Color(); renderer.getClearColor(cc); const ca = renderer.getClearAlpha();
  renderer.shadowMap.needsUpdate = false;
  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, camera);
  const buf = new Uint8Array(W * H * 4); renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf);
  renderer.setRenderTarget(prevT); renderer.setClearColor(cc, ca); renderer.shadowMap.needsUpdate = prevAuto;
  for (const [o, m] of swaps) o.material = m; for (const [m, v] of cw) m.colorWrite = v;
  for (const c of clones.values()) c.dispose(); rt.dispose();
  let frags = 0, px = 0; for (let i = 0; i < buf.length; i += 4) { frags += buf[i]; if (buf[i]) px++; }
  return { frags, px, total: W * H, over: +(frags / Math.max(1, px)).toFixed(2), cover: +(px / (W * H)).toFixed(3) };
}
