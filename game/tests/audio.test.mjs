// Звук (audio.js) без браузера: WebAudio подменён заглушкой, считаем, сколько осцилляторов запущено.
// Ревью раунда 6: потолок звуков работы (HIT_CAP, П5) не должен глушить звон оплаты духа и должен сбрасываться при пересборке контекста.
// Запуск: node tests/audio.test.mjs
import assert from 'node:assert/strict';

let passed = 0, failed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + e.message); } };

// ---- заглушка WebAudio: любой узел - вызываемый объект, у которого есть всё (connect, gain.value, frequency.setValueAtTime...)
const any = () => new Proxy(function () {}, {
  get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : k in t ? t[k] : (t[k] = any())),
  apply: () => any(), set: (t, k, v) => { t[k] = v; return true; },
});
let osc = 0;
const contexts = [];
class FakeAC {
  constructor() { this.state = 'running'; this.sampleRate = 4000; this.t = 0; this.destination = any(); contexts.push(this); }
  get currentTime() { return this.t; }
  createOscillator() { osc++; return any(); }
  createBuffer(c, len) { const d = new Float32Array(len); return { getChannelData: () => d, length: len, numberOfChannels: c }; }
  resume() { return Promise.resolve(); }
  close() { this.state = 'closed'; return Promise.resolve(); }
}
for (const k of ['createGain', 'createBiquadFilter', 'createBufferSource', 'createConvolver', 'createDelay', 'createDynamicsCompressor', 'createStereoPanner', 'createWaveShaper']) FakeAC.prototype[k] = function () { return any(); };
// 27.11 звук: анализатор с управляемым "не числом" (nan - этот, allNaN - все): проверка лечения сторожа
const analysers = []; let allNaN = false;
FakeAC.prototype.createAnalyser = function () { const an = { fftSize: 256, nan: false, ctx: this, getFloatTimeDomainData(b) { b.fill(this.nan || allNaN ? NaN : 0.1); }, connect() {}, disconnect() {} }; analysers.push(an); return an; };
const listeners = {};
const target = { addEventListener: (t, f) => { (listeners[t] || (listeners[t] = [])).push(f); }, removeEventListener() {} };
globalThis.window = Object.assign(target, { AudioContext: FakeAC, matchMedia: () => ({ matches: false }), screen: { width: 1280, height: 800 } });
globalThis.document = Object.assign({ visibilityState: 'visible' }, { addEventListener: target.addEventListener });
const realSI = globalThis.setInterval; globalThis.setInterval = () => 0;   // pump по таймеру не нужен
const { createAudio } = await import('../src/audio.js');
globalThis.setInterval = realSI;

// pump (сторож) по таймеру - ловим функцию и зовём руками; часы страницы - свои
let pumpFn = null, nowMs = 100000; globalThis.setInterval = (f) => { pumpFn = f; return 1; }; performance.now = () => nowMs;
const a = createAudio(); a.setOn(true);
globalThis.setInterval = realSI;
const ac = () => contexts[contexts.length - 1];
// слушатель над точкой (0, 0), камера близко - звуки у (0, 0) слышны
const lis = { x: 0, z: 0, dist: 8, ndc: () => [0, 0] };
a.frame(0.016, lis, { eve: 0, ready: [false, false, false], spots: [], regs: [], cult: null, fire: true, forestE: true, forestW: true, pond: true, village: true });
const plays = (name, n) => { const o0 = osc; for (let i = 0; i < n; i++) a.at(name, 0, 0); return osc - o0; };

test('П5: звон удара работника (tinkW) - не больше 3 за секунду по сцене', () => {
  const one = plays('tinkW', 1); assert.ok(one > 0, 'звук есть');
  ac().t += 0.01; const more = plays('tinkW', 5);
  assert.equal(more, one * 2, 'из следующих пяти прозвучали два (всего 3 за секунду)');
  ac().t += 1.2; assert.equal(plays('tinkW', 1), one, 'через секунду снова звучит');
});
test('ревью раунда 6: звон оплаты духа (tink) потолком не режется, даже рядом со стройкой', () => {
  ac().t += 2; plays('tinkW', 3);   // три удара работников в эту же секунду
  const one = plays('tink', 1); assert.ok(one > 0);
  assert.equal(plays('tink', 4), one * 4, 'все пять звонов оплаты слышны');
});
test('ревью раунда 6: после пересборки контекста (часы снова с нуля) удары не молчат', () => {
  ac().t = 500; plays('tinkW', 3); assert.equal(plays('tinkW', 1), 0, 'потолок набран');
  const n0 = contexts.length; ac().state = 'closed';
  for (const f of listeners.pointerdown || []) f({ type: 'pointerdown' });   // wake: закрытый контекст - пересборка
  assert.equal(contexts.length, n0 + 1, 'контекст пересобран'); assert.equal(ac().t, 0);
  a.frame(0.016, lis, { eve: 0, ready: [false, false, false], spots: [], regs: [], cult: null, fire: true, forestE: true, forestW: true, pond: true, village: true });
  assert.ok(plays('tinkW', 1) > 0, 'удар в новом контексте звучит (метки старого контекста сброшены)');
});

// ---- 27.11 звук: "не число" (AUDIO_NAN_GUARD)
const ST = { eve: 0, ready: [false, false, false], spots: [], regs: [], cult: null, fire: true, forestE: true, forestW: true, pond: true, village: true };
const tick = (ms) => { nowMs += ms; ac().t += ms / 1000; a.frame(0.016, lis, ST); pumpFn(); };
// AUDIO_NAN_GUARD = false - проверки лечения пропускаем (поведение как было)
const gtest = a._dbg.guard ? test : (name) => console.log('skip ' + name + ' (AUDIO_NAN_GUARD = false)');
gtest('27.11 звук: не число в частоте - голос пропущен без исключения', () => {
  const o0 = osc; a._dbg.raw('tam', 0, 0, [NaN, 1]); assert.equal(osc - o0, 0, 'ни одного генератора с "не числом"');
  const o1 = osc; a._dbg.raw('coin', 0, 0, NaN); assert.equal(osc - o1, 0, 'громкость "не число" - тишина');
  const o2 = osc; a._dbg.raw('coin', 0, 0, 1); assert.ok(osc - o2 > 0, 'обычный звон звучит');
});
gtest('27.11 звук: "не число" в одном голосе - глушим голос, контекст тот же', () => {
  tick(600); tick(600);
  const n0 = contexts.length, rb0 = a._dbg.rebuilds, h0 = a._dbg.heals, k0 = analysers.length;
  a.at('coin', 0, 0); const mine = analysers.slice(k0);
  if (!mine.length) return;   // 28.11: анализаторы по голосам выключены (VOICE_ANALYSERS = false, щелчки на маке) - проверять нечего
  assert.ok(mine.length >= 1, 'у голоса свой анализатор');
  const cur = analysers.filter((x) => x.ctx === ac()), preA = cur[0];
  mine.forEach((x) => { x.nan = true; }); preA.nan = true;   // голос и смесь отдают "не число"
  tick(600);
  assert.equal(a._dbg.heals, h0 + 1, 'лечение было'); assert.equal(contexts.length, n0, 'новый контекст не создан'); assert.equal(a._dbg.rebuilds, rb0);
  assert.ok(/heal voice:coin/.test(a._dbg.why[a._dbg.why.length - 1]), 'в why - чей голос: ' + a._dbg.why.join(', '));
  preA.nan = false; nowMs += 4000; tick(600); assert.equal(a._dbg.heals, h0 + 1, 'дальше чисто - лечения нет');
});
gtest('27.11 звук: не лечится - весь граф в том же контексте, потом новый контекст', () => {
  const n0 = contexts.length, rb0 = a._dbg.rebuilds; allNaN = true;
  const h0 = a._dbg.heals; tick(600); assert.equal(a._dbg.heals, h0 + 1, 'сначала лечение по месту (здесь "не число" везде - и в слоях): ' + a._dbg.why.join(', '));
  tick(600); assert.ok(/heal graph/.test(a._dbg.why.join(',')), 'потом граф: ' + a._dbg.why.join(', ')); assert.equal(contexts.length, n0, 'контекст тот же');
  tick(600); assert.equal(contexts.length, n0 + 1, 'и только потом новый контекст'); assert.equal(a._dbg.rebuilds, rb0 + 1);
  allNaN = false;
});
gtest('27.11 звук: контекст не создался - создаём в ближайшем жесте (touchstart)', () => {
  const AC = window.AudioContext; window.AudioContext = function () { throw new Error('нет вывода'); };
  ac().state = 'closed'; for (const f of listeners.pointerdown || []) f({ type: 'pointerdown' });
  assert.equal(a.on, false, 'звука нет: контекст не создан');
  window.AudioContext = AC; const n0 = contexts.length;
  for (const f of listeners.touchstart || []) f({ type: 'touchstart' });
  assert.equal(contexts.length, n0 + 1, 'жест создал контекст'); assert.equal(a.on, true);
  const o0 = osc; a.frame(0.016, lis, ST); a.at('coin', 0, 0); assert.ok(osc > o0, 'звуки снова идут');
});

console.log('\n' + passed + ' прошло, ' + failed + ' упало');
process.exit(failed ? 1 : 0);   // таймеры звука (setTimeout в синтезе) держали бы процесс
