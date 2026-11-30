// 27.11 UI: плашка жителей (folk-hud.js folkCounts) - кто считается жителем, свободным, бродягой в лагере и воином.
// Запуск: node tests/folk.test.mjs
import assert from 'node:assert/strict';
import { folkCounts } from '../src/folk-hud.js';

let passed = 0, failed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + e.message); } };
const P = (kind, o = {}) => ({ kind, role: null, tool: null, task: null, camp: -1, ...o });
const S = (people) => ({ people, buildings: [{ type: 'tent', state: 'done' }], camps: [{ key: 'start' }, { key: 'pond' }], lands: { start: true } });

test('жители - крестьяне; бродяги и декор не жители', () => {
  const c = folkCounts(S([P('peasant'), P('peasant', { role: 'carpenter', tool: 'hammer' }), P('tramp'), P('decor')]));
  assert.equal(c.people, 2);
});
test('свободные - без роли и не идут за инструментом', () => {
  const c = folkCounts(S([P('peasant'), P('peasant', { task: { type: 'fetch' } }), P('peasant', { task: { type: 'build' } }), P('peasant', { role: 'sawyer', tool: 'saw' })]));
  assert.equal(c.free, 2, 'безработный у костра и безработный на стройке; идущий за инструментом и пильщик - нет');
});
test('бродяги - только сидящие в лагере на поднятой земле', () => {
  const c = folkCounts(S([P('tramp', { task: { type: 'camp' }, camp: 0 }), P('tramp', { task: { type: 'camp' }, camp: 1 }), P('tramp', { task: { type: 'walk' }, camp: 0 })]));
  assert.equal(c.tramps, 1);
});
test('воины - сторожа с оружием: лучники и копейщики; выбитый без оружия - не воин', () => {
  const c = folkCounts(S([P('peasant', { role: 'guard', tool: 'bow' }), P('peasant', { role: 'guard', tool: 'bow' }), P('peasant', { role: 'guard', tool: 'spear' }), P('peasant', { role: 'guard' })]));
  assert.deepEqual([c.guards, c.archers, c.spears], [3, 2, 1]);
});

console.log('\n' + passed + ' прошло, ' + failed + ' упало');
process.exit(failed ? 1 : 0);
