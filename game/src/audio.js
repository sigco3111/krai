// Звук без файлов: всё синтезируется на лету через WebAudio.
// Три слоя, которые меняются с высотой камеры:
//  1. Эмбиент - медленные аккорды и редкие ноты. Звучит на общем плане, вблизи стихает.
//  2. Места и события - костёр, лес, пещера, топор, барабаны. Слышны только вблизи и только если они в кадре.
//  3. Большие события - подъём земли. Слышны всегда и приглушают остальное.
import { PHONE } from './quality.js';
import { LAY } from './layout.js';
import { SHRINES_ON } from './terrain.js';   // святыни выключены - их звуков нет
// 27.11 звук: баг Лёши 17:52 (Chrome на Mac) - на 165-й секунде сторож увидел "не число" и пересобрал контекст, звук пропал
// насовсем, хотя других пересборок не было (новый контекст для сторожа "здоров"). Что делаем при AUDIO_NAN_GUARD:
//  1. источник: параметры каждого голоса (tone, hit, grind, env, bus) проверяются на число и зажимаются в допустимый диапазон
//     (частота 10 Гц..0.48 частоты дискретизации, добротность 0.05..20, пик 0.0002..4, длительности > 0) - "не число" в
//     параметре больше не роняет звук на полпути, а просто пропускает голос;
//  2. заслон перед выходом: AudioWorklet меняет "не число" и бесконечность на ноль. Нашли (tools/audio-nan-check.mjs, раздел
//     "сколько живёт не число"): одно "не число" в фильтре держится в нём навсегда, в эхо с обратной связью - навсегда,
//     в зале - 2.2 с. Раньше оно 2 с (шаг сторожа) уходило прямо в вывод браузера; на Mac это, по всей видимости, и глушит
//     вывод вкладки целиком - новый контекст после пересборки звучит для сторожа, но не слышен. Заслон ещё и будит сторожа сразу;
//  3. сторож лечит по месту, а не пересобирает контекст: у каждого голоса и постоянного слоя свой анализатор; "не число" в
//     голосе - глушим голос, в слое - пересоздаём слой, и всегда - новые зал, эхо и сжатие в том же контексте. Не помогло
//     за 3 с - весь граф заново в том же контексте; и только потом - новый контекст (как было);
//  4. восстановление: контекст, который не удалось создать или который спит, будим и создаём в ближайшем жесте (и touchstart).
// AUDIO_NAN_GUARD = false - как было
const AUDIO_NAN_GUARD = true;
// 28.11 Лёша: "звук прыгает прерывисто". Подозрение - нагрузка на звуковой поток: AudioWorklet-заслон (в Chrome весь граф
// переезжает в поток ворклета, у него ниже приоритет - щелчки при тяжёлом кадре) и анализатор на каждом голосе. Оба выключены;
// проверка чисел у голосов (fin/fq/clamp) и сторож по постоянным слоям остаются. true - как было 27.11
const NAN_WORKLET = false, VOICE_ANALYSERS = false;
// 28.11: пересборка контекста не чаще раза в 20 с (на iPhone 39 пересборок за 10 минут - каждая щёлкает и рвёт звук)
const REBUILD_GAP = 20000;
// 27.11 звук: заслон "не число" -> 0 (и всё, что больше 4 по модулю), раз в 0.25 с сообщает, что поймал
const FW_SRC = "registerProcessor('krai-nan-gate', class extends AudioWorkletProcessor { constructor() { super(); this.last = -1e9; }" +
  ' process(ins, outs) { const i = ins[0], o = outs[0]; let bad = 0, nan = 0, big = 0;' +
  ' for (let c = 0; c < o.length; c++) { const a = i && (i[c] || i[0]), b = o[c]; if (!a) { b.fill(0); continue; }' +
  ' for (let k = 0; k < b.length; k++) { const x = a[k]; if (x > -4 && x < 4) b[k] = x; else { b[k] = 0; bad++; if (x !== x) nan++; else if (Math.abs(x) > big) big = Math.abs(x); } } }' +
  ' if (bad && currentTime - this.last > 0.25) { this.last = currentTime; this.port.postMessage([bad, nan, big, currentTime]); } return true; } });';
let fwUrl = null;
const fwModule = () => fwUrl || (fwUrl = URL.createObjectURL(new Blob([FW_SRC], { type: 'application/javascript' })));
export function createAudio() {
  const G = AUDIO_NAN_GUARD;
  let ambNear = null;   // пункт 25 теста руками 3: тише при полном приближении камеры (setAmbNear)
  let coinI = 0, ambFloor = 0, pre = null, preBuf = null, ac = null, out = null, mix = null, big = null, amb = null, rev = null, echo = null, on = false, nbuf = null, duckT = 0, pumpId = 0, watch = null, watchBuf = null, watchT = 0, rebuilds = 0, nextChord = 0, chordI = 0, nextPluck = 0;
  const L = { x: 0, z: 0, dist: 50, detail: 0, far: 1, amb: 1, ndc: () => [0, 0] };
  let S = { eve: 0, ready: [false, false, false], spots: [], regs: [], cult: null, fire: true, forestE: true, forestW: true, pond: true, village: true };
  const forestPts = () => FOREST.filter((p, i) => (i % 2 === 0 ? S.forestE : S.forestW)), anyForest = () => S.forestE || S.forestW;
  const loops = [], sched = [];
  const R = (a, b) => a + Math.random() * (b - a), clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const any = (a) => a[(Math.random() * a.length) | 0];
  // 27.11 звук: проверка чисел и диапазон частоты (выше 0.48 частоты дискретизации фильтр и генератор не нужны)
  const fin = (...a) => { for (let i = 0; i < a.length; i++) if (typeof a[i] !== 'number' || !isFinite(a[i])) return false; return true; };
  const fq = (f) => clamp(f, 10, (ac ? ac.sampleRate : 44100) * 0.48);
  // 27.11 звук: голоса с анализатором (bus, пэды, щипки, удары ночи) - чтобы найти голос с "не числом" и заглушить только его.
  // curName - чей это голос (имя из at(), фоновые звуки - по списку SCHED_NAMES, эмбиент - pad/pluck/boom)
  const voices = []; let curName = '', loopSrc = null, comp = null, rg = null, fb = null, ef = null, fw = null, fwHits = 0, fwBad = false, fwLast = null, healAudioT = 0, heals = 0, healAt = -1e9, healStreak = 0, wallM = 0;
  const chk = new Float32Array(256);
  const nanIn = (an) => { try { an.getFloatTimeDomainData(chk); } catch (e) { return false; } for (let i = 0; i < chk.length; i++) if (!isFinite(chk[i])) return true; return false; };
  function reg(node, holder, name, end) {
    // 27.11 ревью 9: на телефоне анализаторы по голосам не ставим - в Chrome каждый AnalyserNode держит свой входной буфер
    // (~256 КБ) и обрабатывается каждый квант даже без выхода; на поток монет и ударов это лишняя нагрузка и мусор. Телефон
    // лечится без поимённого поиска: новый зал/эхо/сжатие, через 3 с - весь граф в том же контексте (heal, softRebuild)
    if (!G || !ac || PHONE || !VOICE_ANALYSERS) return null;
    try { const an = ac.createAnalyser(); an.fftSize = 256; node.connect(an); const v = { node, an, name: name || curName || '?', end: end || ac.currentTime + 1.5 }; voices.push(v); if (holder) holder.__v = v; return v; } catch (e) { return null; }
  }
  function pruneVoices() {
    const t = ac.currentTime;
    for (let i = voices.length - 1; i >= 0; i--) { const v = voices[i]; if (t > v.end + 0.5) { try { v.node.disconnect(v.an); } catch (e) { /* уже отключён */ } voices.splice(i, 1); } }
  }
  const FOREST = [LAY.forestE, LAY.forestW, { x: LAY.forestE.x + 1.5, z: LAY.forestE.z + 2 }, { x: LAY.forestW.x - 1.5, z: LAY.forestW.z + 2 }, { x: 10, z: 3 }, { x: -11, z: -1 }];
  const MEADOW = [{ x: -5, z: 2.5 }, { x: 5, z: 3 }, { x: 0, z: -4.5 }, { x: 8, z: -1 }, { x: -8, z: -2 }, { x: -3, z: 7.5 }, { x: 8, z: 6 }, { x: -10, z: 4 }];
  const POND = LAY.pond, CAVE = { x: LAY.cave.x, z: LAY.cave.z - 0.8 }, FIRE = LAY.fire;

  const SHORE = []; for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283; SHORE.push({ x: Math.cos(a) * 14.5, z: Math.sin(a) * 12.5 - 0.5 }); }
  // слышимость точки: только если она в кадре, громче у центра кадра; с высоты детали пропадают совсем
  function spat(x, z) {
    const n = L.ndc(x, z), on = (1 - sm(0.7, 1.12, Math.abs(n[0]))) * (1 - sm(0.7, 1.15, Math.abs(n[1])));
    if (on <= 0) return [0, 0];
    const dx = x - L.x, dz = z - L.z, rad = 3 + L.dist * 0.32;
    return [L.detail * on * (0.3 + 0.7 / (1 + (dx * dx + dz * dz) / (rad * rad))), clamp(n[0], -1, 1) * 0.8];
  }
  // шина одного события: громкость, панорама, доля эха. x === null - событие слышно везде (большая шина)
  function bus(x, z, vol, wet = 0.12, ech = 0, force = false) {
    if (!ac || !on) return null;
    const glob = x === null, [g, p] = glob ? [1, z || 0] : spat(x, z); let v = vol * g;
    // не число в громкости или панораме - не звучим вовсе (пункт 4: "не число" в цепочке глушит фильтры до пересборки)
    if (!isFinite(v) || !isFinite(p) || v < 0.002 || live() > (PHONE ? 26 : 64) * (force ? 2 : 1)) return null;   // П2: и обязательным звукам потолок (вдвое выше), иначе поток монет без предела
    if (G) { v = Math.min(v, 4); if (!fin(wet, ech)) { wet = 0.12; ech = 0; } }   // 27.11 звук: громкость шины и доли зала/эха - в пределах
    const gn = ac.createGain(), pan = ac.createStereoPanner(); gn.gain.value = v; pan.pan.value = clamp(p, -1, 1); gn.connect(pan); pan.connect(glob ? big : mix);
    if (wet) { const s = ac.createGain(); s.gain.value = wet; pan.connect(s); s.connect(rev); }
    if (ech) { const s = ac.createGain(); s.gain.value = ech; pan.connect(s); s.connect(echo); }
    if (G) reg(pan, gn);   // 27.11 звук: голос под присмотром сторожа
    return gn;
  }
  const env = (g, t, a, peak, rel) => { if (G) { a = Math.max(0.001, a); rel = Math.max(0.005, rel); peak = clamp(peak, 0.0002, 4); } g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + rel); };   // 27.11 звук: нарастание и спад > 0, пик в пределах
  // сколько голосов звучит сейчас: считаем по времени окончания, а не по событиям браузера - они могут не прийти
  const ends = [];
  const track = (end, dst) => { ends.push(end); if (dst && dst.__v && end > dst.__v.end) dst.__v.end = end; };   // 27.11 звук: и до какого времени держать анализатор голоса
  const live = () => { const t = ac ? ac.currentTime : 0; let n = 0; for (let i = ends.length - 1; i >= 0; i--) { if (ends[i] > t) n++; else ends.splice(i, 1); } return n; };
  // Тест руками 6, П5: потолок звуков работы по всей сцене - не больше HIT_CAP[тип] за последнюю секунду (слышимых: за кадром не
  // считаем). Сами удары - в кадр клипа (life.js hitTick). HIT_CAP = {} - без потолка, как было
  // Ревью раунда 6: звон монеты при оплате духом и покупке на стойке - тоже 'tink' (spirit.js, econ.js), его потолок не касается:
  // оплата идёт по очку раз в 0.35 с, и рядом со стройкой звон оплаты пропадал. Удар работника звенит 'tinkW' (life.js workHit)
  const HIT_CAP = { chop: 3, tinkW: 3, forge: 3, construct: 3 }, capQ = {};
  function capped(name, x, z) {
    if (x === null || !(spat(x, z)[0] > 0.002)) return false;
    const t = ac.currentTime, q = capQ[name] || (capQ[name] = []);
    while (q.length && q[0] <= t - 1) q.shift();
    if (q.length >= HIT_CAP[name]) return true;
    q.push(t); return false;
  }
  function tone(dst, type, f0, f1, dur, peak, delay = 0, vib = 0, vibHz = 28, atk = 0.012) {
    if (!dst) return;
    if (G) { if (!fin(f0, f1, dur, peak, delay, vib, vibHz, atk)) return; f0 = fq(f0); f1 = fq(f1); dur = Math.max(0.005, dur); delay = Math.max(0, delay); atk = Math.max(0.001, atk); vib = clamp(vib, -2000, 2000); vibHz = clamp(vibHz, 0.1, 200); }   // 27.11 звук: не число - голос пропускаем, остальное в пределы
    const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    if (vib) { const v = ac.createOscillator(), vg = ac.createGain(); v.frequency.value = vibHz; vg.gain.value = vib; v.connect(vg); vg.connect(o.frequency); v.start(t); v.stop(t + dur + atk + 0.1); }
    env(g, t, atk, peak, dur); o.connect(g); g.connect(dst); o.start(t); o.stop(t + dur + atk + 0.1); track(t + dur + atk + 0.1, dst);
  }
  function hit(dst, ftype, freq, dur, peak, delay = 0, sweepTo = 0, q = 0.8, atk = 0) {
    if (!dst) return;
    if (G) { if (!fin(freq, dur, peak, delay, sweepTo, q, atk)) return; freq = fq(freq); if (sweepTo) sweepTo = fq(sweepTo); dur = Math.max(0.005, dur); delay = Math.max(0, delay); q = clamp(q, 0.05, 20); atk = Math.max(0, atk); }   // 27.11 звук: частота, добротность и время фильтра в пределах
    const t = ac.currentTime + delay, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = nbuf; s.loop = true; f.type = ftype; f.Q.value = q; f.frequency.setValueAtTime(freq, t); if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    env(g, t, atk || Math.min(0.05, dur * 0.2), peak, dur); s.connect(f); f.connect(g); g.connect(dst); s.start(t, Math.random() * 1.5); s.stop(t + dur + (atk || 0.05) + 0.2); track(t + dur + (atk || 0.05) + 0.2, dst);
  }

  // скрежет: шум через перегруз и частую дрожь громкости
  function grind(dst, freq, dur, peak, delay, tremHz) {
    if (!dst) return;
    if (G) { if (!fin(freq, dur, peak, delay, tremHz)) return; freq = fq(freq); dur = Math.max(0.01, dur); delay = Math.max(0, delay); }   // 27.11 звук
    const t = ac.currentTime + delay, s = ac.createBufferSource(), f = ac.createBiquadFilter(), sh = ac.createWaveShaper(), g = ac.createGain(), tr = ac.createGain(), l = ac.createOscillator(), lg = ac.createGain();
    s.buffer = nbuf; s.loop = true; f.type = 'bandpass'; f.Q.value = 2.2; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(freq * 0.6, t + dur);
    const c = new Float32Array(256); for (let i = 0; i < 256; i++) c[i] = Math.tanh((i / 128 - 1) * 6); sh.curve = c;
    env(g, t, dur * 0.45, peak, dur * 0.55); tr.gain.value = 0.5; l.type = 'sawtooth'; l.frequency.value = tremHz; lg.gain.value = 0.5; l.connect(lg); lg.connect(tr.gain);
    s.connect(f); f.connect(sh); sh.connect(g); g.connect(tr); tr.connect(dst); s.start(t, Math.random() * 1.5); l.start(t); s.stop(t + dur + 0.3); l.stop(t + dur + 0.3); track(t + dur + 0.3, dst);
  }
  // ---------- эмбиент: медленные аккорды и редкие ноты ----------
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const CH_DAY = [[38, 57, 62, 66, 69], [43, 59, 62, 67, 69], [47, 57, 62, 66, 71], [43, 57, 59, 62, 64]];
  const CH_EVE = [[35, 54, 59, 62, 66], [43, 55, 59, 62, 69], [40, 52, 55, 59, 62], [45, 52, 57, 62, 64]];
  const PENTA = [62, 64, 66, 69, 71, 74, 76, 78, 81];
  // Тест руками 6, П4: ночная тема - те же пэды, щипки и ревер, но минор (ре минор: i - VI - iv - V с до-диезом), ниже утренней,
  // аккорд реже; медленный пульс (двойной удар, как сердце, около 35 в минуту) и редкие глухие удары барабана. Включается с
  // закатом (setNight: main.js даёт 0..1, плавно), на рассвете обратно. Смена плавная: новый аккорд берётся из ночной темы,
  // прежний дневной ещё звучит 13 с; пульс и удары растут с nightK. NIGHT_MUSIC = false - как было (вечерние аккорды CH_EVE)
  const NIGHT_MUSIC = true;
  const CH_NIGHT = [[38, 50, 53, 57, 62], [34, 50, 53, 58, 62], [43, 50, 55, 58, 62], [33, 49, 52, 57, 61]];
  const PENTA_N = [50, 53, 55, 57, 60, 62, 65, 67];   // ре минорная пентатоника, на октаву ниже дневных щипков
  let nightK = 0, nextPulse = 0, nextBoom = 0;
  function boom(t, k) {   // глухой удар: низкий синус вниз и шум под фильтром, длинный хвост в ревер
    const g = ac.createGain(), sd = ac.createGain(); g.connect(amb); sd.gain.value = 0.6; g.connect(sd); sd.connect(rev); g.gain.value = 1;
    if (G) reg(g, g, 'boom', t + 1.3);   // 27.11 звук
    tone(g, 'sine', 72, 36, 1.1, 0.3 * k, t - ac.currentTime, 0, 28, 0.004); hit(g, 'lowpass', 180, 0.5, 0.14 * k, t - ac.currentTime, 60, 0.7, 0.004);
  }
  function pad(m, t, dur, peak, bass) {
    const g = ac.createGain(), f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = bass ? 320 : 1100; f.Q.value = 0.4;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + dur * 0.36); g.gain.setValueAtTime(peak, t + dur * 0.55); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    for (const [type, det, k] of bass ? [['sine', 0, 1], ['triangle', 3, 0.3]] : [['triangle', -5, 0.6], ['sine', 4, 0.8], ['sine', 1204, 0.12]]) { const o = ac.createOscillator(), og = ac.createGain(); o.type = type; o.frequency.value = hz(m); o.detune.value = det; og.gain.value = k; o.connect(og); og.connect(f); o.start(t); o.stop(t + dur + 0.1); }
    f.connect(g); g.connect(amb); const sd = ac.createGain(); sd.gain.value = 0.5; g.connect(sd); sd.connect(rev);
    if (G) reg(g, null, 'pad', t + dur + 0.2);   // 27.11 звук
  }
  function pluck(m, t, peak, pn) {
    const o = ac.createOscillator(), o2 = ac.createOscillator(), g = ac.createGain(), g2 = ac.createGain(), p = ac.createStereoPanner(), sd = ac.createGain();
    o.type = 'sine'; o.frequency.value = hz(m); o2.type = 'sine'; o2.frequency.value = hz(m) * 3.01; g2.gain.value = 0.12; p.pan.value = pn;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(p); p.connect(amb); sd.gain.value = 0.9; p.connect(sd); sd.connect(rev); o.start(t); o2.start(t); o.stop(t + 3.4); o2.stop(t + 3.4);
    if (G) reg(p, null, 'pluck', t + 3.5);   // 27.11 звук
  }
  function ambient(t) {
    if (L.amb < 0.02) { nextChord = Math.max(nextChord, t); nextPluck = Math.max(nextPluck, t); return; } // вблизи не тратим силы на то, чего не слышно
    if (t > nextChord - 0.3) {
      const night = NIGHT_MUSIC && nightK > 0.5, eve = S.eve > 0.5, c = (night ? CH_NIGHT : eve ? CH_EVE : CH_DAY)[chordI++ % 4], at = Math.max(nextChord, t + 0.05), up = S.cult === 'spirit' && !night ? 12 : 0;
      pad(c[0], at, 13, 0.16, true); if (S.cult === 'stone') pad(c[0] + 7, at, 13, 0.07, true);
      for (let i = 1; i < c.length; i++) pad(c[i] + (i === c.length - 1 ? up : 0), at + i * 0.35, 13 - i * 0.3, 0.05, false);
      nextChord = at + (night ? 11 : 9.5);
    }
    // П4: ночной пульс и редкие удары - громкость за nightK, днём молчат
    if (NIGHT_MUSIC && nightK > 0.03) {
      if (t > nextPulse) { const at = Math.max(nextPulse, t + 0.05); tone(amb, 'sine', 64, 41, 0.26, 0.16 * nightK, at - t, 0, 28, 0.006); tone(amb, 'sine', 58, 38, 0.3, 0.1 * nightK, at - t + 0.3, 0, 28, 0.006); nextPulse = at + 1.7; }
      if (t > nextBoom) { if (nextBoom > 0) { boom(t + 0.05, nightK); if (Math.random() < 0.4) boom(t + 0.05 + R(0.45, 0.6), nightK * 0.5); } nextBoom = t + R(7, 14); }
    } else { nextPulse = Math.max(nextPulse, t); nextBoom = Math.max(nextBoom, t + R(2, 5)); }
    if (t > nextPluck) {
      const night = NIGHT_MUSIC && nightK > 0.5, eve = S.eve > 0.5, n = Math.random() < (night ? 0.18 : 0.3) ? 3 : 1, pen = night ? PENTA_N : PENTA, base = (Math.random() * pen.length) | 0, pn = R(-0.7, 0.7);
      for (let i = 0; i < n; i++) pluck(night ? pen[(base + i * 2) % pen.length] : PENTA[(base + i * 2) % PENTA.length] - (eve ? 12 : 0) + (S.cult === 'spirit' ? 12 : 0), t + 0.05 + i * (night ? 0.34 : 0.22), night ? 0.075 : eve ? 0.07 : 0.09, pn);
      if (S.cult === 'steam') for (let i = 0; i < 8; i++) { const tt = t + 0.05 + i * 0.5, o = ac.createOscillator(), g = ac.createGain(); o.type = 'square'; o.frequency.value = i % 2 ? 1900 : 2400; g.gain.setValueAtTime(0.0001, tt); g.gain.exponentialRampToValueAtTime(0.012, tt + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.05); o.connect(g); g.connect(amb); o.start(tt); o.stop(tt + 0.08); } // тиканье механизма
      nextPluck = t + (S.cult === 'steam' ? 4 : R(1.4, 4.2) * (night ? 2.0 : eve ? 1.6 : 1));
    }
  }

  // Пункт 4 теста руками: в какой-то момент звук пропал насовсем. Что могло его убить и что теперь делаем:
  // - "не число" в цепочке: фильтры и сжатие замолкают навсегда. Раньше сторож смотрел только выход сжатия, а сжатие с
  //   испорченным состоянием отдаёт тишину (нули), а не "не число" - сторож молчал. Теперь смотрим и до сжатия (pre), и
  //   после; и ещё - мёртвую тишину: море звучит всегда, ровный ноль 3 проверки подряд при включённом звуке = поломка;
  // - закрытый или "прерванный" контекст (телефон, смена вкладки): пересобираем, пробуждаем по первому нажатию;
  // - исключение в синтезе (не число в частоте): ловим в at() и frame(), один звук пропадает, остальные живут.
  // Тест руками 5, П2 (звук опять пропал после покупки лука). В Chrome и WebKit на сценарии "лук пробелом -> лучник
  // охотится -> ночь" звук не пропал (pt5P/wk6.mjs: ни одного исключения в синтезе, ни одного "не числа"). Нашлись две
  // дыры сторожа, через которые тишина держалась до перезагрузки:
  //  1. Сторож складывал пик до сжатия (pre) и после (watch) в одно число. Если умирает хвост цепочки (сжатие, выход,
  //     эхо или зал отдают нули - так ведёт себя сжатие Safari с испорченным состоянием), смесь до сжатия жива, пик > 0,
  //     счётчик тишины не растёт - перезапуска нет. Теперь: смесь звучит, а после сжатия ровный ноль 3 проверки подряд = поломка.
  //  2. Сторож ходил по часам звука (ac.currentTime). Safari на Mac после смены выхода звука (наушники, монитор, сон)
  //     держит контекст "running", а часы встают: проверка "раз в 2 с по часам звука" не наступала никогда. Теперь сторож
  //     идёт по часам страницы, а вставшие часы звука при "running" дольше 1.5 с - поломка, пересборка.
  // Причина пересборки пишется в _dbg.why (последние 8), чтобы в следующий раз спросить __dbg.life.audio._dbg.why.
  // Ревью: вставшие часы пересобираем только в жесте игрока (wake): новый контекст, созданный вне жеста, Safari и телефоны
  // держат немым - пересборка из pump меняла тишину на тишину. pump только ставит clockStuck и ждёт нажатия.
  // Причина пересборки уходит и в статистику: одно событие error.caught на пересборку (не больше 6 за сессию) через
  // window.__dbg.stats (main.js) - без новых импортов; статистики нет (проверки, витрина) - ничего не шлём.
  let mute = 0, frameT = -9, duckAt = 0, waitT = 0, wakes = 0, deaf = 0, wallW = 0, clockAt = 0, clockT = -1, clockStuck = false, whySent = 0;
  const why = [];
  let brokeAt = -1e9;
  const tell = (r) => { try { const st = typeof window !== 'undefined' && window.__dbg && window.__dbg.stats; if (st && st.send && whySent < 6) { whySent++; st.send('error.caught', { message: 'audio.rebuild ' + r, source: 'audio.js', line: 0, rebuilds, why: why.join(', ').slice(0, 160) }); } } catch (e) { /* статистика не должна ломать звук */ } };
  const broke = (r) => { const n = performance.now(); if (r !== 'closed' && n - brokeAt < (G ? REBUILD_GAP : 5000)) return false; brokeAt = n; why.push(Math.round(n / 1000) + 's ' + r); if (why.length > 8) why.shift(); rebuild(); tell(r); return true; };   // не чаще раза в 5 с
  // 27.11 звук: лечение по месту (AUDIO_NAN_GUARD). Сторож заметил "не число" (анализаторы смеси и выхода раз в 0.5 с или
  // сразу - сигнал заслона): голоса и слои с "не числом" глушим/пересоздаём, зал, эхо и сжатие - новые в этом же контексте.
  // Снова "не число" в течение 3 с - весь граф заново в том же контексте ('graph'); и в третий раз - новый контекст (broke).
  // Причина - в why ('heal voice:имя', 'heal loop3', 'heal tail', 'heal graph') и в статистику (audio.heal ...), не чаще 6 за сессию.
  const note = (r) => { why.push(Math.round(performance.now() / 1000) + 's ' + r); if (why.length > 8) why.shift(); };
  const tellHeal = (r) => { try { const st = typeof window !== 'undefined' && window.__dbg && window.__dbg.stats; if (st && st.send && whySent < 6) { whySent++; st.send('error.caught', { message: 'audio.heal ' + r, source: 'audio.js', line: 0, rebuilds, heals, why: why.join(', ').slice(0, 160) }); } } catch (e) { /* статистика не должна ломать звук */ } };
  function heal() {
    const n = performance.now(); healStreak = n - healAt < 3000 ? healStreak + 1 : 1; healAt = n; heals++; healAudioT = ac.currentTime + 0.03;
    if (healStreak >= 3) { healStreak = 0; if (!broke('nan')) healAt = -1e9; return; }   // в этом контексте не лечится - новый контекст (как было)
    if (healStreak === 2) { softRebuild(); note('heal graph'); tellHeal('graph'); return; }
    const hit = [];
    for (let i = voices.length - 1; i >= 0; i--) { const v = voices[i]; if (nanIn(v.an)) { hit.push(v.name); try { v.node.disconnect(); } catch (e) { /* уже отключён */ } voices.splice(i, 1); } }
    for (const l of loops) if (l.an && nanIn(l.an)) { hit.push('loop' + l.i); stopLoop(l); makeLoop(l); }
    remakeTail();   // зал, эхо и сжатие могли набрать "не число" (эхо держит его навсегда) - новые
    const r = hit.length ? 'voice:' + [...new Set(hit)].slice(0, 4).join('+') : 'tail';
    note('heal ' + r); tellHeal(r);
  }
  // имена фоновых звуков (порядок P(...) в buildGraph) - для why и статистики
  const SCHED_NAMES = ['geyser', 'tinkSteam', 'drumStone', 'bellSpirit', 'crackle', 'log', 'birds', 'woodpecker', 'owl', 'crickets', 'frogs', 'pondPlop', 'caveDrops', 'wave', 'springs', 'crystals', 'treeChime', 'spotCall'];
  // проверка лечения (tools/audio-nan-check.mjs): "не число" в голос (держится 30 с, как застрявший фильтр), импульс в эхо
  // (эхо держит его навсегда), в слой или прямо в выход (лечится только новым графом)
  function poison(kind = 'voice') {
    if (!ac || !on) return false;
    const s = ac.createConstantSource(), w = ac.createWaveShaper(), t = ac.currentTime;
    if (kind === 'echo') { w.curve = new Float32Array([0, 0, 0, 0, NaN]); s.offset.setValueAtTime(0, t); s.offset.setValueAtTime(1, t + 0.05); s.offset.setValueAtTime(0, t + 0.06); s.connect(w); w.connect(echo); s.start(); s.stop(t + 0.5); return true; }
    w.curve = new Float32Array([NaN, NaN]); s.connect(w); s.start(); s.stop(t + 30);
    if (kind === 'voice') { curName = 'poison'; const b = bus(null, 0, 0.5, 0.12, 0, true); curName = ''; if (!b) return false; w.connect(b); if (b.__v) b.__v.end = t + 30; return true; }
    if (kind === 'loop') { w.connect(loops[1].g); return true; }
    if (kind === 'master') { w.connect(out); return true; }
    return false;
  }
  function stopLoop(l) {
    for (const s of l.src || []) { try { s.stop(); } catch (e) { /* не запущен */ } }
    for (const nd of [l.g, l.pan, l.send, l.an]) { if (nd) try { nd.disconnect(); } catch (e) { /* уже */ } }
  }
  function remakeTail() {
    for (const nd of [out, comp, rg, ef, fb, echo, rev, watch]) { if (nd) try { nd.disconnect(); } catch (e) { /* уже */ } }
    makeTail();
    for (const l of loops) { try { l.send.disconnect(); } catch (e) { /* уже */ } l.send.connect(rev); }
  }
  function resetState() {
    loops.length = 0; sched.length = 0; ends.length = 0; nextChord = 0; nextPluck = 0; nextPulse = 0; nextBoom = 0; duckT = 0; for (const k in capQ) capQ[k].length = 0;   // ревью раунда 6: часы нового контекста с нуля - метки потолка старого контекста глушили бы удары
    voices.length = 0; mute = 0; deaf = 0; duckAt = 0;
  }
  // весь граф заново в том же контексте: жеста не нужно, контекст уже звучит
  function softRebuild() {
    for (const l of loops) stopLoop(l);
    for (const v of voices) { try { v.node.disconnect(); } catch (e) { /* уже */ } }
    for (const nd of [mix, big, amb, out, comp, rg, ef, fb, echo, rev, pre, watch]) { if (nd) try { nd.disconnect(); } catch (e) { /* уже */ } }
    resetState(); buildGraph(); wallW = performance.now();
    out.gain.setTargetAtTime(on ? 0.9 : 0, ac.currentTime, 0.15);
  }
  function pump() {
    if (!ac || !on) return;
    if (ac.state === 'closed') { broke('closed'); return; }
    if (ac.state !== 'running') { if (!waitT) waitT = performance.now(); clockT = -1; ac.resume && ac.resume().catch(() => {}); return; }
    waitT = 0;
    const t = ac.currentTime, now = performance.now();
    if (t !== clockT) { clockT = t; clockAt = now; clockStuck = false; } else if (now - clockAt > (G ? 3000 : 1500) && document.visibilityState === 'visible') clockStuck = true;   // часы звука встали при "running" - пересборка по нажатию (wake)
    if (clockStuck) return;
    if (G) { curName = 'amb'; pruneVoices(); }
    try { amb.gain.setTargetAtTime(isFinite(L.amb) ? L.amb * 0.9 : 0.33, t, 0.4); ambient(t); } catch (e) { /* не число в эмбиенте - пропускаем такт */ }
    curName = '';
    // кадры встали (пауза меню и формы, вкладка в фоне), а приглушение большого события ещё держится - отпускаем по часам звука
    if (t - frameT > 0.5 && duckT > 0) { duckT = Math.max(0, duckT - Math.max(0, t - duckAt)); duckAt = t; if (duckT <= 0) mix.gain.setTargetAtTime(1, t, 0.9); }
    if (G) {
      // 27.11 звук: "не число" ищем раз в 0.5 с (и сразу по сигналу заслона), тишину - как раньше, раз в 2 с
      const fwNow = fwBad; fwBad = false;
      if (fwNow || now - wallW > 500) {
        wallW = now; watchT = t; let bad = fwNow; const pk = [0, 0];
        [[watch, watchBuf], [pre, preBuf]].forEach(([an, buf], j) => { an.getFloatTimeDomainData(buf); for (let i = 0; i < buf.length; i++) { const x = buf[i]; if (!isFinite(x)) { bad = true; break; } pk[j] = Math.max(pk[j], Math.abs(x)); } });
        if (bad) { mute = deaf = 0; heal(); }
        else if (now - wallM > 2000) {
          wallM = now; const loud = out.gain.value > 0.5 && t - frameT < 3;
          mute = loud && pk[0] === 0 && pk[1] === 0 ? mute + 1 : 0;
          deaf = loud && pk[0] === 0 && pk[1] > 1e-4 ? deaf + 1 : 0;
          if (mute >= 3) { mute = deaf = 0; broke('silent'); } else if (deaf >= 3) { mute = deaf = 0; broke('deaf'); }
        }
      }
      return;
    }
    if (now - wallW > 2000) {
      wallW = now; watchT = t; let bad = false; const pk = [0, 0];
      [[watch, watchBuf], [pre, preBuf]].forEach(([an, buf], j) => { an.getFloatTimeDomainData(buf); for (let i = 0; i < buf.length; i++) { const x = buf[i]; if (!isFinite(x)) { bad = true; break; } pk[j] = Math.max(pk[j], Math.abs(x)); } });
      const loud = out.gain.value > 0.5 && t - frameT < 3;   // тишина считается, только пока идут кадры (слои звучат)
      mute = loud && pk[0] === 0 && pk[1] === 0 ? mute + 1 : 0;
      deaf = loud && pk[0] === 0 && pk[1] > 1e-4 ? deaf + 1 : 0;   // смесь звучит, после сжатия - ноль (дыра 1)
      if (bad) { mute = deaf = 0; broke('nan'); } else if (mute >= 3) { mute = deaf = 0; broke('silent'); } else if (deaf >= 3) { mute = deaf = 0; broke('deaf'); }
    }
  }
  function rebuild() {
    rebuilds++; try { const c = ac.close(); if (c && c.catch) c.catch(() => {}); } catch (e) { /* уже закрыт */ }
    ac = null; fw = null; resetState(); healStreak = 0; healAudioT = 0;
    watchT = 0; frameT = -9; wallW = performance.now(); clockT = -1; clockStuck = false;   // тест руками 3 (раунд 4, п. 2): часы нового контекста идут с нуля - без сброса сторож молчал до прежнего времени
    unlock(); if (ac && on) { if (ac.resume) ac.resume().catch(() => {}); out.gain.setTargetAtTime(0.9, ac.currentTime, 0.15); }
  }

  // постоянные слои
  function addLoop(build, pts, base, cond) {
    const l = { build, pts, base, cond, i: loops.length }; makeLoop(l); loops.push(l);
  }
  // 27.11 звук: слой можно пересоздать (лечение): источники слоя собираются в l.src, свой анализатор - l.an
  function makeLoop(l) {
    const g = ac.createGain(), pan = ac.createStereoPanner(); g.gain.value = 0; g.connect(pan); pan.connect(mix);
    const send = ac.createGain(); send.gain.value = 0.15; pan.connect(send); send.connect(rev);
    loopSrc = []; l.build(g); l.src = loopSrc; loopSrc = null; l.g = g; l.pan = pan; l.send = send;
    if (G) { l.an = ac.createAnalyser(); l.an.fftSize = 256; pan.connect(l.an); }
  }
  const nz = (dst, type, freq, q, gain, lfoHz = 0, lfoGain = 0, lfoFreq = 0) => {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = nbuf; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = gain;
    s.connect(f); f.connect(g); g.connect(dst); s.start(0, Math.random() * 1.5); if (loopSrc) loopSrc.push(s);
    if (lfoHz) { const l = ac.createOscillator(); l.frequency.value = lfoHz; if (lfoGain) { const a = ac.createGain(); a.gain.value = lfoGain; l.connect(a); a.connect(g.gain); } if (lfoFreq) { const b = ac.createGain(); b.gain.value = lfoFreq; l.connect(b); b.connect(f.frequency); } l.start(); if (loopSrc) loopSrc.push(l); }
  };
  const osc = (dst, type, freq, gain, lfoHz = 0, lfoGain = 0) => {
    const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = freq; g.gain.value = gain; o.connect(g); g.connect(dst); o.start(); if (loopSrc) loopSrc.push(o);
    if (lfoHz) { const l = ac.createOscillator(), a = ac.createGain(); l.frequency.value = lfoHz; a.gain.value = lfoGain; l.connect(a); a.connect(g.gain); l.start(); if (loopSrc) loopSrc.push(l); }
  };

  function unlock() {
    if (ac) return;
    // На телефоне просим звук с запасом по времени: задержка в десятки миллисекунд не слышна, зато нет хрипа, когда процессор занят картинкой.
    try { const AC = window.AudioContext || window.webkitAudioContext; ac = PHONE ? new AC({ latencyHint: 'playback' }) : new AC(); } catch (e) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e2) { ac = null; return; } }
    buildGraph();
    // 27.11 звук: заслон перед выходом - модуль грузится раз на контекст; пока не загружен, сжатие идёт прямо в выход
    if (G && NAN_WORKLET && ac.audioWorklet && typeof AudioWorkletNode !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
      const my = ac;
      try {
        my.audioWorklet.addModule(fwModule()).then(() => {
          if (ac !== my || my.state === 'closed' || fw) return;
          fw = new AudioWorkletNode(my, 'krai-nan-gate', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
          fw.port.onmessage = (m) => { fwHits++; fwLast = m.data; if (!(m.data && m.data[3] < healAudioT)) fwBad = true; };   // сообщения, посланные до лечения (главный поток занят - приходят поздно), не считаем
          fw.connect(my.destination); try { comp.disconnect(my.destination); } catch (e) { /* уже */ } comp.connect(fw);
        }).catch(() => { /* нет модулей - без заслона, сторож остаётся */ });
      } catch (e) { /* без заслона */ }
    }
  }
  // 27.11 звук: хвост графа (сжатие, выход, зал, эхо) - отдельно, чтобы лечение могло заменить его в том же контексте
  function makeTail() {
    comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.knee.value = 8; comp.ratio.value = 9; comp.attack.value = 0.01; comp.release.value = 0.3; comp.connect(fw && fw.context === ac ? fw : ac.destination);
    out.connect(comp);
    watch = ac.createAnalyser(); watch.fftSize = 256; watchBuf = new Float32Array(256); comp.connect(watch);
    // эхо зала: затухающий шум вместо записи помещения
    // эхо - самая тяжёлая часть звука, на телефоне оно вдвое короче
    rev = ac.createConvolver(); { const n = (ac.sampleRate * (PHONE ? 1.0 : 2.2)) | 0, ir = ac.createBuffer(2, n, ac.sampleRate); for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.2); } rev.buffer = ir; }
    rg = ac.createGain(); rg.gain.value = 0.6; rev.connect(rg); rg.connect(out);
    // пещерное эхо: задержка с обратной связью
    echo = ac.createDelay(1); echo.delayTime.value = 0.31; fb = ac.createGain(); fb.gain.value = 0.48; ef = ac.createBiquadFilter(); ef.type = 'lowpass'; ef.frequency.value = 1800; echo.connect(ef); ef.connect(fb); fb.connect(echo); ef.connect(out);
  }
  function buildGraph() {
    out = ac.createGain(); out.gain.value = 0;
    pre = ac.createAnalyser(); pre.fftSize = 256; preBuf = new Float32Array(256);
    mix = ac.createGain(); mix.connect(out); mix.connect(pre); big = ac.createGain(); big.connect(out); amb = ac.createGain(); amb.gain.value = 0; amb.connect(mix);
    nbuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    { const d = nbuf.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = (b + 0.04 * w) / 1.04; d[i] = w * 0.35 + b * 4; } }
    makeTail();

    // море: с высоты тихая подложка под эмбиент, вблизи шумит только тот берег, что в кадре
    addLoop((d) => { nz(d, 'lowpass', 520, 0.4, 0.5, 0.11, 0.28); nz(d, 'bandpass', 2400, 0.5, 0.06, 0.07, 0.04); }, null, 0.11, () => 0.25 + 0.75 * L.far);
    addLoop((d) => { nz(d, 'lowpass', 620, 0.4, 0.5, 0.13, 0.3); nz(d, 'bandpass', 2600, 0.5, 0.09, 0.09, 0.05); }, () => SHORE, 0.42, () => 1);
    addLoop((d) => nz(d, 'bandpass', 640, 0.9, 1, 0.07, 0.35, 240), null, 0.05, () => 0.15 + L.far);                                                                                      // ветер на высоте
    addLoop((d) => { nz(d, 'highpass', 4200, 0.3, 0.6, 0.17, 0.3); nz(d, 'bandpass', 900, 0.6, 0.5, 0.06, 0.25, 300); }, null, 0.035, () => L.detail);                                    // воздух у земли: трава и лёгкий ветер                                                                                     // ветер у горы
    addLoop((d) => { nz(d, 'bandpass', 210, 0.7, 1, 0.31, 0.1); nz(d, 'lowpass', 90, 0.5, 0.8); }, () => [FIRE], 0.13, () => S.fire ? 0.7 + S.eve * 0.4 : 0);                                           // гул костра
    addLoop((d) => nz(d, 'highpass', 3400, 0.3, 1, 0.13, 0.55), forestPts, 0.15, () => 1);                                                                                              // листва
    addLoop((d) => { nz(d, 'lowpass', 130, 1.2, 1.4, 0.05, 0.4); osc(d, 'sine', 55, 0.25, 0.09, 0.12); osc(d, 'sine', 82.6, 0.1, 0.13, 0.06); }, () => [CAVE], 0.2, () => 1);               // пещера
    addLoop((d) => { nz(d, 'bandpass', 900, 2.5, 0.7, 6.3, 0.5, 300); nz(d, 'highpass', 5200, 0.4, 0.35, 0.21, 0.2); }, () => SHRINES_ON && S.regs.length && !S.regs[0].castle ? [S.regs[0]] : [], 0.2, () => S.ready[0] ? 1 : 0); // источники
    addLoop((d) => { osc(d, 'sine', 110, 0.5, 0.17, 0.22); osc(d, 'sine', 110.8, 0.45); osc(d, 'sine', 165.3, 0.22, 0.11, 0.12); osc(d, 'triangle', 220.4, 0.07, 0.23, 0.05); }, () => SHRINES_ON && S.regs.length ? [S.regs[1]] : [], 0.22, () => S.ready[1] ? 0.55 + S.eve * 0.45 : 0); // круг камней
    addLoop((d) => { osc(d, 'sine', 396, 0.3, 0.13, 0.2); osc(d, 'sine', 594.5, 0.22, 0.19, 0.15); osc(d, 'sine', 792, 0.13, 0.09, 0.1); osc(d, 'sine', 1188.6, 0.05, 0.31, 0.04); nz(d, 'bandpass', 2600, 6, 0.25, 0.1, 0.15, 500); }, () => SHRINES_ON && S.regs.length ? [S.regs[2]] : [], 0.16, () => S.ready[2] ? 0.6 + S.eve * 0.4 : 0); // древо духов
    addLoop((d) => { osc(d, 'sine', 62, 0.6, 0.31, 0.3); osc(d, 'sine', 93.4, 0.3, 0.23, 0.2); nz(d, 'bandpass', 420, 4, 0.5, 3.1, 0.4, 160); }, () => S.spots, 0.22, () => 1);                // места силы под водой

    // слой выбранного пути: слышен в деревне
    const VILL = [{ x: -1.7, z: -1.6 }, { x: 0, z: 0 }];
    addLoop((d) => { nz(d, 'bandpass', 170, 1.4, 1, 2.6, 0.9); nz(d, 'highpass', 5200, 0.4, 0.22, 2.6, 0.2); osc(d, 'sine', 73, 0.3, 5.2, 0.2); }, () => VILL, 0.3, () => S.cult === 'steam' ? 1 : 0);
    addLoop((d) => { osc(d, 'sine', 1056, 0.2, 0.21, 0.15); osc(d, 'sine', 1584, 0.14, 0.13, 0.1); osc(d, 'sine', 792, 0.25, 0.09, 0.18); nz(d, 'bandpass', 3200, 8, 0.2, 0.15, 0.15, 600); }, () => VILL, 0.14, () => S.cult === 'spirit' ? 1 : 0);
    addLoop((d) => { osc(d, 'sine', 73.4, 0.6, 0.11, 0.3); osc(d, 'sine', 110, 0.35, 0.07, 0.2); osc(d, 'triangle', 146.8, 0.1, 0.19, 0.06); }, () => VILL, 0.3, () => S.cult === 'stone' ? 1 : 0);
    const P = (rate, fn) => sched.push({ rate, fn });
    P(() => S.cult === 'steam' ? 0.5 : 0, () => E.geyser(VILL[0].x + R(-3, 4), VILL[0].z + R(-1, 3)));
    P(() => S.cult === 'steam' ? 2.5 : 0, () => E.tink(VILL[0].x + R(-0.5, 0.5), VILL[0].z + R(-0.5, 0.5)));
    P(() => S.cult === 'stone' ? 0.35 : 0, () => E.drum(VILL[0].x, VILL[0].z, 0.7));
    P(() => S.cult === 'spirit' ? 0.5 : 0, () => E.bell(R(-4, 4), R(-3, 4)));
    P(() => S.fire ? 6 : 0, () => hit(bus(R(-0.2, 0.2), R(-0.2, 0.2), 0.22 + S.eve * 0.1, 0.05), 'highpass', R(1800, 4200), R(0.01, 0.04), 1));                                    // треск костра
    P(() => S.fire ? 0.6 : 0, () => { const b = bus(0, 0, 0.4, 0.1); hit(b, 'bandpass', R(500, 900), 0.06, 1, 0, 0, 2); tone(b, 'sine', 240, 110, 0.06, 0.5); });                    // полено лопнуло
    P(() => anyForest() ? 0.7 * (1 - S.eve) : 0, () => { const p = any(forestPts()), b = bus(p.x + R(-2, 2), p.z + R(-2, 2), 0.28, 0.3), f = R(2300, 4300), n = 2 + (Math.random() * 4 | 0), kind = Math.random(); for (let i = 0; i < n; i++) kind < 0.5 ? tone(b, 'sine', f * R(0.9, 1.15), f * R(1.1, 1.4), 0.07, 0.6, i * 0.11) : tone(b, 'sine', f * 1.2, f * 0.8, 0.09, 0.6, i * 0.16, 90, 35); }); // птицы
    P(() => anyForest() ? 0.12 * (1 - S.eve) : 0, () => { const p = any(forestPts()), b = bus(p.x, p.z, 0.22, 0.25); for (let i = 0; i < 7; i++) hit(b, 'bandpass', 1300, 0.018, 1, i * 0.045 + (i > 3 ? 0.03 : 0), 0, 5); }); // дятел
    P(() => anyForest() ? 0.08 * S.eve : 0, () => { const p = any(forestPts()), b = bus(p.x, p.z, 0.3, 0.5); tone(b, 'sine', 420, 400, 0.22, 0.7, 0, 0, 0, 0.05); tone(b, 'sine', 400, 350, 0.45, 0.7, 0.36, 0, 0, 0.05); }); // сова
    P(() => S.village ? 2.2 * sm(0.4, 0.8, S.eve) : 0, () => { const p = any(MEADOW), b = bus(p.x + R(-2, 2), p.z + R(-2, 2), 0.09, 0.05); for (let i = 0; i < 6; i++) tone(b, 'sine', 4600, 4700, 0.03, 0.8, i * 0.055); }); // сверчки
    P(() => S.pond ? 0.25 + S.eve * 1.1 : 0, () => { const b = bus(POND.x + R(-1, 1), POND.z + R(-1, 1), 0.45, 0.15), f = R(170, 260); for (let i = 0; i < 2 + (Math.random() * 2 | 0); i++) tone(b, 'sawtooth', f, f * 1.25, 0.11, 0.5, i * 0.2, 30, 55); }); // лягушки
    P(() => S.pond ? 0.16 : 0, () => E.plop(POND.x + R(-0.7, 0.7), POND.z + R(-0.7, 0.7), 0.6));
    P(() => 0.6, () => { const b = bus(CAVE.x + R(-0.4, 0.4), CAVE.z - R(0, 1), 0.3, 0.3, 0.7); tone(b, 'sine', R(1500, 2300), 700, 0.05, 0.8); });                    // капли в пещере
    P(() => 0.45, () => { const q = any(SHORE), b = bus(q.x, q.z, 0.5, 0.1); hit(b, 'lowpass', 500, R(1.4, 2.4), 0.9, 0, 2400, 0.5, 0.9); hit(b, 'highpass', 3000, 1.2, 0.2, 1.0, 0, 0.5, 0.6); }); // накат волны
    P(() => SHRINES_ON && S.ready[0] && !(S.regs[0] && S.regs[0].castle) ? 6 : 0, () => { const r = S.regs[0], f = R(220, 520); tone(bus(r.x + R(-1.4, 1.4), r.z + R(-1, 1.8), 0.2, 0.1), 'sine', f, f * R(1.5, 2.2), R(0.04, 0.08), 0.9); }); // бульканье источников
    P(() => SHRINES_ON && S.ready[1] ? 0.3 : 0, () => { const r = S.regs[1], f = any([660, 742, 880, 990, 1320]); const b = bus(r.x + R(-1, 1), r.z + R(-1, 1), 0.2, 0.8); tone(b, 'sine', f, f * 1.002, 2.2, 0.6, 0, 0, 0, 0.02); tone(b, 'sine', f * 2.76, f * 2.75, 0.9, 0.12); }); // кристаллы звенят
    P(() => SHRINES_ON && S.ready[2] ? 1.1 : 0, () => { const r = S.regs[2], f = any([1188, 1336, 1584, 1782, 2376]); tone(bus(r.x + R(-2, 2), r.z + R(-2, 2), 0.1, 0.9), 'sine', f, f, R(0.5, 1.3), 0.7, 0, 0, 0, 0.08); }); // перезвон древа
    P(() => S.spots.length * 0.22, () => { const p = any(S.spots), b = bus(p.x, p.z, 0.35, 0.9); tone(b, 'sine', 520, 260, 0.5, 0.6, 0, 0, 0, 0.02); tone(b, 'sine', 780, 392, 0.4, 0.2, 0.05); for (let i = 0; i < 4; i++) tone(b, 'sine', R(300, 600), R(700, 1100), 0.05, 0.35, 0.2 + i * R(0.06, 0.14)); }); // зов места силы
  }

  // события с координатами
  const E = {
    chop(x, z) { const b = bus(x, z, 0.5, 0.2); tone(b, 'sine', 190, 85, 0.07, 0.9); hit(b, 'bandpass', R(800, 1200), 0.035, 0.8, 0, 0, 3); },
    pick(x, z) { tone(bus(x, z, 0.18, 0.1), 'triangle', R(800, 1100), R(1200, 1500), 0.04, 0.8); },
    tink(x, z) { const b = bus(x, z, 0.25, 0.2), f = R(1900, 2600); tone(b, 'triangle', f, f * 0.98, 0.03, 0.9); tone(b, 'sine', f * 1.5, f * 1.48, 0.06, 0.4); },
    tinkW(x, z) { E.tink(x, z); },   // ревью раунда 6: звон удара работника (под потолком HIT_CAP), тот же звук
    plop(x, z, k = 1) { const b = bus(x, z, 0.35 * k, 0.15); tone(b, 'sine', R(420, 560), 170, 0.09, 0.9); hit(b, 'highpass', 2600, 0.12, 0.25, 0.03); },
    splash(x, z, k = 1) { const b = bus(x, z, 0.5 * k, 0.15); hit(b, 'highpass', 1400, 0.5 + k * 0.4, 0.8, 0, 400, 0.5); tone(b, 'sine', 300, 120, 0.12, 0.5); },
    talk(x, z, kid) { const b = bus(x, z, 0.16, 0.08), f = kid ? R(700, 1000) : R(300, 560); for (let i = 0; i < 1 + (Math.random() * 3 | 0); i++) tone(b, 'triangle', f * R(0.9, 1.2), f * R(0.8, 1.35), R(0.06, 0.13), 0.8, i * R(0.11, 0.17), 30, 22); },
    cheer(x, z, kid) { const b = bus(x, z, 0.24, 0.15), f = kid ? R(650, 800) : R(330, 470); tone(b, 'triangle', f, f * 1.6, 0.16, 0.8, 0, 25, 20); tone(b, 'triangle', f * 1.5, f * 1.9, 0.2, 0.7, 0.15, 30, 20); },
    laugh(x, z) { const b = bus(x, z, 0.18, 0.1), f = R(900, 1200); for (let i = 0; i < 5; i++) tone(b, 'triangle', f * (1 - i * 0.07), f * (0.85 - i * 0.07), 0.05, 0.8, i * 0.085); },
    chant(x, z) { const b = bus(x, z, 0.3, 0.6), f = any([98, 110, 123.5, 130.8]); tone(b, 'sawtooth', f, f * 0.97, 1.3, 0.35, 0, 3, 5, 0.15); tone(b, 'sine', f * 2, f * 1.94, 1.2, 0.5, 0, 6, 5, 0.15); tone(b, 'sine', f * 3, f * 2.9, 0.9, 0.2, 0.05, 0, 0, 0.2); },
    drum(x, z, k = 1) { const b = bus(x, z, 0.75 * k, 0.25); tone(b, 'sine', 135, 52, 0.2, 1, 0, 0, 0, 0.004); hit(b, 'lowpass', 380, 0.06, 0.7); },
    drumHi(x, z, k = 1) { const b = bus(x, z, 0.4 * k, 0.2); tone(b, 'sine', 250, 150, 0.1, 0.9, 0, 0, 0, 0.004); hit(b, 'bandpass', 1500, 0.03, 0.5, 0, 0, 2); },
    stomp(x, z) { hit(bus(x, z, 0.16, 0.05), 'lowpass', 260, 0.05, 1); },
    step(x, z, k = 1) { const b = bus(x, z, 0.95 * k, 0.2); tone(b, 'sine', 74, 36, 0.17, 1, 0, 0, 0, 0.006); hit(b, 'lowpass', 190, 0.1, 0.8); },
    trumpet(x, z) { const b = bus(x, z, 0.75, 0.5, 0, true) || bus(null, 0, 0.05 * L.far, 0.6, 0, true); tone(b, 'sawtooth', 300, 620, 0.35, 0.5, 0, 18); tone(b, 'sawtooth', 620, 380, 0.45, 0.45, 0.33, 22); tone(b, 'square', 150, 310, 0.35, 0.15); hit(b, 'bandpass', 900, 0.7, 0.35, 0, 0, 1.5); },
    squeak(x, z) { const b = bus(x, z, 0.3, 0.3); tone(b, 'sawtooth', 700, 1150, 0.14, 0.4, 0, 20); tone(b, 'sawtooth', 1150, 800, 0.2, 0.35, 0.13, 25); },
    gull(x, z) { const b = bus(x, z, 0.3, 0.4), f = R(1250, 1500); for (let i = 0; i < 2 + (Math.random() * 2 | 0); i++) tone(b, 'sawtooth', f, f * 0.66, 0.2, 0.35, i * 0.27, 60, 30, 0.03); },
    serpent(x, z) { const b = bus(x, z, 1.0, 0.9, 0, true); tone(b, 'sine', 68, 112, 1.4, 0.8, 0, 2, 4, 0.3); tone(b, 'sine', 112, 58, 1.8, 0.7, 1.3, 2, 4, 0.2); tone(b, 'sine', 204, 330, 1.2, 0.12, 0.3, 4, 5, 0.3); hit(b, 'lowpass', 400, 2.6, 0.4, 0.2, 1600, 0.5, 0.8); },
    geyser(x, z) { const b = bus(x, z, 0.6, 0.3, 0, true); hit(b, 'bandpass', 1800, 1.7, 0.9, 0, 5200, 0.6, 0.15); hit(b, 'lowpass', 160, 1.6, 0.8); },
    // подъём земли: гул из глубины, треск и скрежет породы, рёв расходящейся воды, потом потоки с новых склонов
    rise(x, z) {
      const n = L.ndc(x, z), b = bus(null, clamp(n[0], -1, 1) * 0.5, 1.4, 0.45, 0, true); if (!b) return; duckT = 7.5;
      hit(b, 'lowpass', 58, 3.6, 1.0, 0, 0, 0.7, 2.3); hit(b, 'lowpass', 130, 3.2, 0.75, 0.2, 80, 0.7, 2.2); hit(b, 'lowpass', 230, 2.6, 0.4, 0.8, 120, 0.8, 1.8);
      tone(b, 'sine', 33, 47, 4.6, 0.8, 0, 4, 6.5, 1.6); tone(b, 'sine', 49, 29, 2.6, 0.6, 3.0, 3, 5, 0.6); tone(b, 'triangle', 66, 41, 3.4, 0.25, 0.8, 5, 8, 1.2);
      grind(b, 240, 3.8, 0.5, 0.3, 13); grind(b, 410, 2.8, 0.3, 1.2, 19); grind(b, 150, 3.2, 0.45, 1.6, 9);
      for (let i = 0; i < 22; i++) { const t = 0.25 + Math.pow(Math.random(), 0.8) * 4.6, k = R(0.45, 1); hit(b, 'bandpass', R(170, 680), R(0.12, 0.42), k, t, R(80, 190), 1.4, 0.004); tone(b, 'sine', R(72, 125), R(32, 50), R(0.18, 0.34), k * 0.7, t, 0, 0, 0.004); }
      for (let q = 0; q < 4; q++) { const t0 = R(0.8, 4.2); for (let i = 0; i < 5; i++) hit(b, 'bandpass', R(120, 260), 0.14, R(0.35, 0.6), t0 + i * R(0.07, 0.13), 90, 1.2, 0.004); }      // катятся валуны
      hit(b, 'highpass', 480, 3.4, 0.5, 0.2, 1500, 0.5, 2.0); hit(b, 'bandpass', 1300, 3.0, 0.36, 0.6, 2400, 0.6, 1.9);                                                                   // вода расходится
      hit(b, 'highpass', 1900, 3.8, 0.42, 3.0, 650, 0.5, 1.2); hit(b, 'bandpass', 900, 3.2, 0.3, 3.6, 380, 0.6, 0.9);                                                                     // потоки стекают
      for (let i = 0; i < 7; i++) hit(b, 'bandpass', R(900, 1700), R(0.5, 0.9), R(0.3, 0.5), R(0.6, 5.2), 320, 0.7, 0.03);
    },
    land(x, z, pink) {
      const n = L.ndc(x, z), b = bus(null, clamp(n[0], -1, 1) * 0.5, 1.3, 0.7, 0, true); if (!b) return; duckT = Math.max(duckT, 3.5);
      tone(b, 'sine', 62, 25, 1.3, 1.0, 0, 0, 0, 0.006); tone(b, 'sine', 93, 38, 0.8, 0.5, 0, 0, 0, 0.006); hit(b, 'lowpass', 150, 1.6, 0.9, 0, 60, 0.7, 0.01); hit(b, 'bandpass', 420, 0.5, 0.6, 0, 160, 1.2, 0.005);
      hit(b, 'highpass', 1100, 2.6, 0.4, 0.05, 320, 0.5, 0.2); hit(b, 'highpass', 2400, 1.8, 0.2, 0.3, 900);
      (pink ? [528, 792, 1056, 1584] : [660, 880, 1320, 1760]).forEach((f, i) => { tone(b, 'sine', f, f * 1.003, 2.2, 0.16, 1.0 + i * 0.13); tone(b, 'sine', f * 2.01, f * 2, 1.3, 0.05, 1.0 + i * 0.13); });
    },
    // тревога на закате (пункт 23): рог с той стороны, откуда придут чудики - панорама по месту ворот на экране
    alarm(x, z) { const n = L.ndc(x, z), b = bus(null, clamp(isFinite(n[0]) ? n[0] : 0, -1, 1) * 0.9, 0.7, 0.6, 0, true); if (!b) return; tone(b, 'sawtooth', 110, 104, 1.1, 0.35, 0, 3, 5, 0.12); tone(b, 'sawtooth', 165, 156, 1.0, 0.22, 0.05, 3, 5, 0.12); tone(b, 'sawtooth', 110, 98, 0.9, 0.3, 1.25, 3, 5, 0.1); hit(b, 'lowpass', 400, 1.6, 0.1, 0, 0, 0.5, 0.2); },
    // выбор пути: низкий рог и аккорд
    horn(x, z) { const b = bus(null, 0, 1, 0.8, 0, true); if (!b) return; duckT = Math.max(duckT, 4); tone(b, 'sawtooth', 98, 110, 2.4, 0.3, 0, 2, 5, 0.25); tone(b, 'sawtooth', 147, 165, 2.2, 0.22, 0.1, 2, 5, 0.3); tone(b, 'sine', 220, 220, 2.6, 0.3, 0.2, 0, 0, 0.4); hit(b, 'lowpass', 500, 2.0, 0.12, 0, 0, 0.5, 0.3); },
    // там-там: кожа с падающим тоном и шлепок ладони. Вблизи звучит в полную силу, с высоты вплетается в эмбиент
    tam(x, z, pv) { const f = pv[0], v = pv[1], sp = spat(x, z), b = bus(null, sp[0] > 0.02 ? sp[1] : 0, 0.75 * v * Math.max(sp[0], 0.34), 0.28, 0, true); tone(b, 'sine', f * 1.9, f, 0.22, 1, 0, 0, 0, 0.004); tone(b, 'triangle', f * 2.9, f * 1.6, 0.07, 0.3, 0, 0, 0, 0.003); hit(b, 'bandpass', f * 9, 0.035, 0.5, 0, 0, 2.5, 0.003); },
    shake(x, z, v = 1) { const sp = spat(x, z); hit(bus(null, 0, 0.1 * v * Math.max(sp[0], 0.3), 0.15, 0, true), 'highpass', 6500, 0.045, 1, 0, 0, 0.5, 0.004); },
    // очко веры готово: слышно на любой высоте
    faith() { const b = bus(null, 0, 0.55, 0.9, 0, true); [784, 1175, 1568, 2349].forEach((f, i) => { tone(b, 'sine', f, f * 1.002, 1.6, 0.4, i * 0.11, 0, 0, 0.01); tone(b, 'triangle', f / 2, f / 2, 0.9, 0.12, i * 0.11); }); },
    flute(x, z, deg = 0) { const f = hz(PENTA[deg % PENTA.length] + 12), b = bus(x, z, 0.3, 0.5); tone(b, 'sine', f, f, 0.2, 0.7, 0, 7, 5.5, 0.03); tone(b, 'triangle', f * 2, f * 2, 0.14, 0.12, 0, 0, 0, 0.03); },
    crumble(x, z) { const b = bus(x, z, 1.2, 0.4, 0, true) || bus(null, 0, 0.35, 0.4, 0, true); for (let i = 0; i < 9; i++) { const t = i * R(0.08, 0.2); hit(b, 'bandpass', R(160, 520), R(0.15, 0.4), R(0.5, 1), t, 100, 1.4, 0.004); tone(b, 'sine', R(70, 110), 36, 0.25, 0.6, t, 0, 0, 0.004); } hit(b, 'lowpass', 120, 1.6, 0.7, 0, 0, 0.7, 0.2); },
    build(x, z) { const b = bus(x, z, 0.6, 0.25) || bus(null, 0, 0.12, 0.25); const f = R(500, 900); tone(b, 'sine', f, f * 2, 0.09, 0.8); hit(b, 'bandpass', R(900, 1400), 0.04, 0.6, 0.02, 0, 3); tone(b, 'sine', 180, 90, 0.08, 0.6, 0.02); },
    pop(x, z) { const f = R(500, 900); tone(bus(x, z, 0.25, 0.3), 'sine', f, f * 2, 0.09, 0.8); },
    bell(x, z) { const b = bus(x, z, 0.28, 0.9); tone(b, 'sine', 880, 878, 2.4, 0.5, 0, 0, 0, 0.01); tone(b, 'sine', 1318, 1316, 1.6, 0.25); tone(b, 'sine', 2217, 2210, 0.7, 0.1); },
    // П3 (тест руками 6): колокол заката - тот же звон, но слышен с любой точки острова (дух может быть далеко от деревни):
    // общая шина, вблизи деревни громче, панорама - в сторону деревни
    bellTown(x, z) { const s = spat(x, z), b = bus(null, s[1] || 0, 0.16 + 0.16 * s[0], 0.9, 0, true); if (!b) return; tone(b, 'sine', 880, 878, 2.4, 0.5, 0, 0, 0, 0.01); tone(b, 'sine', 1318, 1316, 1.6, 0.25); tone(b, 'sine', 2217, 2210, 0.7, 0.1); tone(b, 'sine', 440, 439, 2.8, 0.18, 0, 0, 0, 0.01); },
    leaves(x, z) { hit(bus(x, z, 0.16, 0.1), 'highpass', 4200, 0.45, 0.8, 0, 0, 0.4, 0.15); },
    // ---------- дух (правки Лёши 26.11 12:11, п. 18 и 20) ----------
    // очко дани или с земли летит в духа: короткий звон, ноты по кругу вверх - слышно, что выдают по одному; k - громкость (частые тише)
    coin(x, z, k = 1) { const b = bus(x, z, 0.32 * k, 0.15, 0, true), f = [2093, 2349, 2637, 3136, 3520][coinI++ % 5]; tone(b, 'sine', f, f * 1.004, 0.11, 0.7, 0, 0, 0, 0.003); tone(b, 'triangle', f * 1.5, f * 1.49, 0.05, 0.18, 0.004); },
    // удар чудика по духу: глухой толчок и стеклянный треск сгустка
    spiritHit(x, z) { const b = bus(x, z, 0.7, 0.25, 0, true) || bus(null, 0, 0.3, 0.25, 0, true); tone(b, 'sine', 210, 70, 0.2, 0.9, 0, 0, 0, 0.004); hit(b, 'bandpass', 2200, 0.09, 0.6, 0, 900, 2.5, 0.002); tone(b, 'triangle', 1500, 620, 0.16, 0.25, 0.01, 40, 30); },
    // выбитые очки сыплются на землю: n звонов вниз, вразнобой
    coinsLost(x, z, n = 3) { const b = bus(x, z, 0.45, 0.2, 0, true); for (let i = 0; i < Math.min(6, Math.max(1, n | 0)); i++) { const f = R(1500, 2300) * (1 - i * 0.06), d = 0.05 + i * R(0.05, 0.09); tone(b, 'sine', f, f * 0.7, 0.09, 0.5, d, 0, 0, 0.002); hit(b, 'highpass', 3800, 0.03, 0.25, d + 0.06, 0, 1, 0.002); } },
    // дух погас до рассвета: свет уходит вниз
    spiritOut(x, z) { const b = bus(null, 0, 0.55, 0.7, 0, true); tone(b, 'sine', 660, 180, 1.2, 0.4, 0, 6, 5, 0.02); tone(b, 'sine', 990, 260, 1.0, 0.18, 0.05); hit(b, 'bandpass', 2400, 1.0, 0.25, 0, 300, 0.8, 0.05); },
    // дух уничтожен: слышно везде, несозвучие стекает вниз и гаснет
    spiritDeath() { const b = bus(null, 0, 0.9, 0.9, 0, true); if (!b) return; duckT = Math.max(duckT, 3); [[440, 0.3], [466, 0.25], [659, 0.18], [220, 0.35]].forEach(([f, pk], i) => tone(b, 'sawtooth', f, f * 0.42, 2.2, pk * 0.5, i * 0.06, 5, 4, 0.03)); tone(b, 'sine', 110, 40, 2.6, 0.7, 0, 0, 0, 0.01); hit(b, 'lowpass', 1800, 2.4, 0.5, 0, 120, 0.6, 0.02); },
    // вселение в оленя: материя перетекает - восходящий перелив и аккорд ре мажора
    possess(x, z) { const b = bus(x, z, 0.8, 0.8, 0, true) || bus(null, 0, 0.35, 0.8, 0, true); hit(b, 'bandpass', 600, 0.9, 0.3, 0, 4800, 0.9, 0.6); [62, 66, 69, 74, 78, 81].forEach((m, i) => tone(b, 'sine', hz(m), hz(m) * 1.002, 1.4, 0.16, 0.25 + i * 0.07, 0, 0, 0.01)); tone(b, 'sine', hz(38), hz(38), 1.8, 0.35, 0.2, 0, 0, 0.3); },
    // ---------- звуки для других модулей (п. 19 и 21): вызовы ставят siege.js / defense.js / econ.js, audio.at(имя, x, z[, k]) ----------
    chudikGrowl(x, z) { const b = bus(x, z, 0.4, 0.3), f = R(70, 95), o = ac.createBiquadFilter(); if (!b) return; o.type = 'lowpass'; o.frequency.value = 600; o.connect(b); tone(o, 'sawtooth', f, f * 0.85, 0.7, 0.8, 0, 9, 11, 0.12); tone(o, 'square', f * 1.5, f * 1.3, 0.6, 0.2, 0.05, 6, 13, 0.15); hit(b, 'bandpass', 420, 0.6, 0.2, 0, 300, 3, 0.15); },
    chudikAttack(x, z) { const b = bus(x, z, 0.5, 0.2); tone(b, 'sawtooth', 190, 85, 0.16, 0.6, 0, 12, 30, 0.005); hit(b, 'bandpass', 900, 0.08, 0.5, 0.02, 400, 1.5, 0.003); },
    chudikHurt(x, z) { const b = bus(x, z, 0.4, 0.2), f = R(480, 620); tone(b, 'triangle', f, f * 0.55, 0.14, 0.7, 0, 25, 24, 0.004); hit(b, 'lowpass', 300, 0.06, 0.4); },
    chudikDeath(x, z) { const b = bus(x, z, 0.55, 0.3); tone(b, 'sawtooth', 240, 55, 0.8, 0.45, 0, 14, 7, 0.02); tone(b, 'sine', 120, 40, 0.6, 0.4, 0.1); hit(b, 'lowpass', 700, 0.5, 0.4, 0.15, 150, 0.7, 0.02); },
    construct(x, z) { const b = bus(x, z, 0.45, 0.2); for (let i = 0; i < 3; i++) { hit(b, 'bandpass', R(800, 1100), 0.04, 0.8, i * 0.2, 0, 3); tone(b, 'sine', 170, 80, 0.07, 0.5, i * 0.2); } },
    forge(x, z) { const b = bus(x, z, 0.45, 0.35); [[1250, 0.5, 0.7], [1937, 0.3, 0.5], [2610, 0.2, 0.35], [3410, 0.1, 0.2]].forEach(([f, pk, d]) => tone(b, 'sine', f, f * 0.998, d, pk, 0, 0, 0, 0.002)); hit(b, 'highpass', 3000, 0.05, 0.6, 0, 0, 1, 0.002); },
    bowShot(x, z) { const b = bus(x, z, 0.4, 0.15); tone(b, 'triangle', 330, 260, 0.14, 0.6, 0, 18, 40, 0.002); hit(b, 'highpass', 1800, 0.22, 0.45, 0.02, 5200, 0.7, 0.01); },
    spearThrust(x, z) { const b = bus(x, z, 0.45, 0.15); hit(b, 'bandpass', 600, 0.16, 0.6, 0, 1800, 1.2, 0.03); tone(b, 'sine', 140, 70, 0.09, 0.5, 0.14, 0, 0, 0.003); },
    // рождение духа (направление "Дух", бриф 26.11 08:14): один раз, около 4.5 с, торжественно и таинственно. Из тишины
    // растут дрон ре и хор "а-а" (звук без терции - ни мажор, ни минор, загадка), шорох поднимается к мигу, когда сгусток
    // собрался (T - время сборки духа, spirit.js); в этот миг мягкий удар, колокола ре мажора и хор раскрывается в мажор
    // (ми -> фа-диез), дальше всё тает. Слышно на любой высоте, остальное приглушено; эмбиент вступает после, с аккорда ре
    birth(_x, _z, T = 1.8) {
      const b = bus(null, 0, 0.8, 0.7, 0, true); if (!b) return;
      const t0 = ac.currentTime + 0.03, end = T + 2.7;
      if (b.__v) b.__v.end = t0 + end + 0.3;   // 27.11 звук: анализатор голоса держим до конца музыки
      duckT = Math.max(duckT, end); nextChord = Math.max(nextChord, t0 + end - 0.6); chordI = 0; nextPluck = Math.max(nextPluck, t0 + end + 1);
      // нота с плавным нарастанием (линейно до пика к at), держится до hold и тает к end; m2 - куда скользит к T
      const note = (type, m, at, peak, hold, fin, m2 = m, det = 0, vib = 0, dst = b) => {
        const o = ac.createOscillator(), g = ac.createGain(), t = t0;
        o.type = type; o.detune.value = det; o.frequency.setValueAtTime(hz(m), t); if (m2 !== m) { o.frequency.setValueAtTime(hz(m), t + T - 0.12); o.frequency.exponentialRampToValueAtTime(hz(m2), t + T + 0.1); }
        if (vib) { const v = ac.createOscillator(), vg = ac.createGain(); v.frequency.value = 4.8 + Math.random() * 0.6; vg.gain.value = vib; v.connect(vg); vg.connect(o.detune); v.start(t); v.stop(t + fin + 0.1); }
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + at); g.gain.setValueAtTime(peak, t + hold); g.gain.exponentialRampToValueAtTime(0.0001, t + fin);
        o.connect(g); g.connect(dst); o.start(t); o.stop(t + fin + 0.1); track(t + fin + 0.1);
      };
      // дрон: ре и ля внизу, растут всю сборку
      note('sine', 38, T, 0.42, T + 0.6, end); note('sine', 45, T, 0.2, T + 0.5, end - 0.3); note('triangle', 50, T * 0.9, 0.06, T + 0.4, end - 0.5);
      // хор: пилы через две полосы гласной "а" (700 и 1150 Гц), с дрожью голоса
      const choir = ac.createGain(); choir.gain.value = 1; const f1 = ac.createBiquadFilter(), f2 = ac.createBiquadFilter(), lp = ac.createBiquadFilter();
      f1.type = 'bandpass'; f1.frequency.value = 700; f1.Q.value = 3.5; f2.type = 'bandpass'; f2.frequency.value = 1150; f2.Q.value = 5; lp.type = 'lowpass'; lp.frequency.value = 2400;
      const fg2 = ac.createGain(); fg2.gain.value = 0.6; choir.connect(f1); choir.connect(f2); f2.connect(fg2); f1.connect(lp); fg2.connect(lp); lp.connect(b);
      for (const [m, m2, pk] of [[50, 50, 0.05], [57, 57, 0.05], [62, 62, 0.045], [64, 66, 0.04]]) for (const det of [-8, 7]) note('sawtooth', m, T * 0.95, pk, T + 0.7, end - 0.2, m2, det, 9, choir);
      note('sawtooth', 69, T + 0.5, 0.03, T + 0.9, end - 0.3, 69, 5, 9, choir);   // ля сверху - вместе с колоколами
      // шорох: шум поднимается и светлеет к мигу сборки, потом короткий хвост
      { const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = nbuf; s.loop = true; f.type = 'bandpass'; f.Q.value = 0.9;
        f.frequency.setValueAtTime(500, t0); f.frequency.exponentialRampToValueAtTime(5200, t0 + T);
        g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.18, t0 + T); g.gain.exponentialRampToValueAtTime(0.0001, t0 + T + 0.7);
        s.connect(f); f.connect(g); g.connect(b); s.start(t0, Math.random() * 1.5); s.stop(t0 + T + 0.8); track(t0 + T + 0.8); }
      // колокольчики во время сборки: тихие, всё выше и чаще
      [81, 78, 83, 81, 86, 85, 88].forEach((m, i) => { const d = T * (0.18 + 0.78 * Math.sqrt(i / 6)); tone(b, 'sine', hz(m), hz(m) * 1.002, 0.9, 0.05 + i * 0.012, d, 0, 0, 0.006); });
      // миг рождения: мягкий удар и колокола ре мажора (созвучие колокола: 1, 2, 2.76, 5.4)
      tone(b, 'sine', 96, 42, 1.1, 0.55, T, 0, 0, 0.008); hit(b, 'lowpass', 300, 0.5, 0.25, T, 120, 0.7, 0.005);
      [74, 78, 81, 86].forEach((m, i) => { const f = hz(m), d = T + i * 0.085; [[1, 0.22, 2.4], [2.0, 0.09, 1.7], [2.76, 0.07, 1.1], [5.4, 0.025, 0.5]].forEach(([k, pk, dur]) => tone(b, 'sine', f * k, f * k * 0.999, dur, pk, d, 0, 0, 0.004)); });
    },
    whoosh(x, z) { hit(bus(x, z, 0.3, 0.2), 'bandpass', 500, 0.5, 0.9, 0, 1800, 1.2, 0.2); },
  };

  return {
    unlock,
    setOn(v) {
      on = v; if (!ac) unlock();
      if (ac) { if (ac.resume) ac.resume().catch(() => {}); out.gain.cancelScheduledValues(ac.currentTime); out.gain.setTargetAtTime(v ? 0.9 : 0, ac.currentTime, 0.15); }
      // Музыка и присмотр за звуком идут по таймеру, а не по кадрам: если окно ушло на задний план и кадры встали, эмбиент не обрывается.
      if (!pumpId) {
        pumpId = setInterval(pump, 250);
        // вкладка вернулась или нажатие: будим контекст; закрытый - пересобираем (только из жеста браузер даст ему звучать)
        // Раунд 4, п. 2 (звук пропал): Safari и телефоны после фона держат контекст "interrupted"/"suspended", а resume() вне
        // жеста отклоняют. Раньше будили только на pointerdown и keydown - на iPhone жестом для звука считается касание целиком
        // (touchend, click), а не pointerdown, поэтому джойстик и касания звук не будили. Теперь будим и на них; если контекст
        // не ожил дольше 1.5 с, в жесте пересобираем его (новый контекст, созданный в жесте, браузер пускает звучать)
        // 27.11 звук: и touchstart; контекста нет (не создался или пересборка не смогла) - создаём в этом жесте
        const GESTURE = new Set(['pointerdown', 'pointerup', 'touchstart', 'touchend', 'click', 'keydown']);
        const wake = (e) => {
          if (G && on && !ac && e && GESTURE.has(e.type)) { wakes++; rebuilds++; unlock(); if (ac) { if (ac.resume) ac.resume().catch(() => {}); out.gain.setTargetAtTime(0.9, ac.currentTime, 0.15); note('wake new'); } return; }
          if (!on || !ac) return; wakes++;
          if (ac.state === 'closed') { rebuild(); return; }
          if (clockStuck && e && GESTURE.has(e.type)) { broke('clock'); return; }   // ревью: вставшие часы - пересборка только в жесте
          if (ac.state === 'running') return;
          const p = ac.resume(); if (p && p.catch) p.catch(() => {});
          if (e && e.type !== 'visibilitychange' && waitT && performance.now() - waitT > 1500) { if (G) { broke('wait'); waitT = 0; return; } waitT = 0; rebuild(); }   // 28.11: через broke - не чаще раза в 20 с и с записью в статистику
        };
        document.addEventListener('visibilitychange', wake); window.addEventListener('pageshow', wake); window.addEventListener('focus', wake);
        for (const t of G ? ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'click', 'keydown'] : ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(t, wake, true);
      }
    },
    get on() { return on && !!ac; },
    // нижний предел громкости эмбиента (0..1): режим духа ставит 0.37 - как прежде на средней высоте камеры (около 26 ед.)
    // П4 (тест руками 6): ночная тема музыки, 0 - день, 1 - ночь (main.js ведёт плавно)
    setNight(k) { nightK = Math.max(0, Math.min(1, +k || 0)); },
    setAmbFloor(v) { ambFloor = Math.max(0, Math.min(1, +v || 0)); },
    // музыка тише вблизи (тест руками 3, п. 25): k - доля громкости при расстоянии камеры d0 и ближе, к d1 - снова полная; плавно
    setAmbNear(k, d0, d1) { ambNear = k >= 1 || !(d1 > d0) ? null : { k: Math.max(0, +k || 0), d0, d1 }; },
    get _dbg() { return { ac, out, live: ac ? live() : 0, amb, mix, big, rebuilds, mute, deaf, why, get clockStuck() { return clockStuck; }, L, frameT, duckT, wakes, get waitT() { return waitT; }, raw: (n, x, z, k) => E[n](x, z, k), spat, guard: G, get heals() { return heals; }, get fwHits() { return fwHits; }, get fw() { return !!fw; }, get fwLast() { return fwLast; }, get voices() { return voices.length; }, poison, nodes: () => ({ comp, rg, ef, fb, echo, rev, out, mix, big, amb, fw }) }; },   // raw - без перехвата ошибок (проверки)
    at(name, x, z, k) { if (ac && on && E[name]) { if (HIT_CAP[name] && capped(name, x, z)) return; curName = name; try { E[name](x, z, k); } catch (e) { /* не число в синтезе - этот звук пропадает, остальные живут */ } curName = ''; } },   // 27.11 звук: curName - чей голос
    // раз в кадр: где слушатель и что сейчас есть на острове
    frame(dt, lis, st) {
      if (!ac || !on) return;
      S = st; L.x = lis.x; L.z = lis.z; L.dist = lis.dist; L.ndc = lis.ndc; frameT = ac.currentTime;
      L.far = sm(16, 52, L.dist); L.detail = 1 - sm(15, 46, L.dist); L.amb = Math.max(ambFloor, sm(13, 44, L.dist)); if (ambNear) L.amb *= ambNear.k + (1 - ambNear.k) * sm(ambNear.d0, ambNear.d1, L.dist);   // ambFloor: режим духа - музыка слышна и вблизи (spirit.js)
      const t = ac.currentTime;
      // большое событие приглушает всё остальное
      // приглушение считаем по часам звука, а не по шагу игры: шаг кадра урезан до 0.1 с, на медленном кадре и на паузе
      // (меню, форма с жуком) приглушение 0.3 держалось в разы дольше задуманного (раунд 4, п. 2)
      duckT = Math.max(0, duckT - Math.max(0, Math.min(1, t - duckAt))); duckAt = t; mix.gain.setTargetAtTime(duckT > 0 ? 0.3 : 1, t, duckT > 0 ? 0.25 : 0.9);
      for (const l of loops) {
        let g = 1, p = 0;
        if (l.pts) { g = 0; const pts = l.pts(); for (let i = 0; i < pts.length; i++) { const s = spat(pts[i].x, pts[i].z); if (s[0] > g) { g = s[0]; p = s[1]; } } }
        const v = l.base * g * l.cond(); if (isFinite(v) && isFinite(p)) { l.g.gain.setTargetAtTime(v, t, 0.25); l.pan.pan.setTargetAtTime(p, t, 0.25); }
      }
      const d = Math.min(dt, 0.1);
      for (let i = 0; i < sched.length; i++) { const s = sched[i], r = s.rate() * d; if (r > 0 && Math.random() < r) { curName = SCHED_NAMES[i] || 'sched' + i; try { s.fn(); } catch (e) { /* см. at() */ } curName = ''; } }
    },
  };
}
