// Онбординг (onboard.js) без браузера: только правило "день стоит" (П2 теста руками 6) и его пределы.
// Ревью раунда 6: в стоящем дне лучники охотились без ночей и набегов до 15 мин - после шага "2 лука" день держим не дольше 2 мин.
// Запуск: node tests/onboard.test.mjs
import assert from 'node:assert/strict';
import { ONB_KEY } from '../src/onboard.js';

let passed = 0, failed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + e.message); } };

// ---- заглушки страницы: элементы, память браузера
const el = () => ({ className: '', hidden: true, dataset: {}, style: {}, classList: { toggle() {}, add() {} }, setAttribute() {}, appendChild() {}, firstChild: { textContent: '' }, offsetWidth: 100 });
const store = {};
globalThis.document = { createElement: el, head: el(), body: el() };
globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
const { createOnboard } = await import('../src/onboard.js');

// онбординг с пройденными шагами done; дух ещё не родился (update считает только время дня), построек нет
function onb(done) {
  store[ONB_KEY] = JSON.stringify(done);
  const ES = { people: [], buildings: [], plots: [], camps: [], lands: {}, phase: 'day' };
  return createOnboard({ world: { add() {} } }, { spirit: { dbg: { born: false, sp: { x: 0, z: 0 } } }, econ: { state: ES, figureOf: () => null }, regions: { byKey: { village: { state: 0 } } }, camera: null });
}
const run = (o, s) => { for (let t = 0; t < s; t += 0.5) o.update(0.5); };

test('П2: новая партия - день стоит; до шага "2 лука" и через 5 мин стоит', () => {
  const o = onb({}); assert.equal(o.holdDay(), true); run(o, 300); assert.equal(o.holdDay(), true);
});
test('ревью раунда 6: после шага "2 лука" день стоит не дольше 2 мин (лучники не охотятся без ночей до 15 мин)', () => {
  const o = onb({ hire: 1, land: 1, build: 1, tool: 1, smithy: 1, bows: 1 });
  run(o, 110); assert.equal(o.holdDay(), true, 'через 110 с ещё стоит - время построить дом');
  run(o, 15); assert.equal(o.holdDay(), false, 'через 125 с сутки пошли');
});
test('П2: первая ночь уже была (done.dusk) - день не держим', () => { assert.equal(onb({ dusk: 1 }).holdDay(), false); });
test('П2: страховка HOLD_MAX - дольше 15 мин не держим и без луков', () => { const o = onb({}); run(o, 905); assert.equal(o.holdDay(), false); });

console.log('\n' + passed + ' прошло, ' + failed + ' упало');
process.exit(failed ? 1 : 0);
