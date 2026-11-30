// Подстройка качества под скорость на компьютере (телефон идёт по своей лестнице LADDER в main.js).
// Чистая логика без three.js и без страницы: main.js кормит её временем кадра и применяет ответ.
// Так её можно прогнать в node на придуманных кадрах и проверить, что качество не качается вверх-вниз.
//
// Что крутим, от дешёвого для глаза к заметному:
// 1) плотность внутренней картинки (холст остаётся в своей плотности, итог растягивается на него, см. post.js);
// 2) на нижнем пределе плотности - реже трава (grassK 0.6: просто меньше пучков рисуется, геометрия не пересобирается);
// 3) там же, если всё ещё медленно, - без сглаживания краёв.
// Пункты 2 и 3 включаются один раз за игру и назад не возвращаются: иначе трава мигала бы гуще-реже.
export const DQ = {
  BASE: 1.0,      // плотность по умолчанию: замер на маке (экран x2) - кадр упирается в число пикселей, 1.5 давала 126 мс
  MIN: 0.7,       // нижний предел плотности
  JUMP: 0.8,      // кадр дольше JUMP_MS - сразу сюда, без ступенек: ступенька в 0.15 раз в 2.5 с шла бы до низа 10 с
  JUMP_MS: 60,
  SLOW: 23,       // кадр дольше - ступень вниз
  FAST: 18,       // кадр короче (экран 60 Гц держится) - можно пробовать ступень вверх
  DOWN: 0.15, UP: 0.15, UP_HI: 0.25,   // шаги; выше BASE шаг 0.25: 1.0 -> 1.25 -> 1.5
  OK_S: 6, OK_HI_S: 10,                // сколько секунд кадр должен быть быстрым перед шагом вверх (выше BASE - дольше)
  PROBE_S: 8, PROBE_BAD: 21,           // после шага вверх 8 с проверяем: стал кадр дольше 21 мс - шаг назад, и выше не пробуем
  COOL: 2.5, COOL_UP: 4,               // пауза после смены: среднее время кадра должно успеть отозваться
  RETRY_S: 25,                         // после спуска вверх не раньше, чем через 25 с x число спусков
  GRASS_MS: 35, GRASS_K: 0.6,          // на нижнем пределе и кадр дольше 35 мс - травы меньше
  AA_MS: 40,                           // на нижнем пределе и кадр дольше 40 мс - без сглаживания
  FLOOR_S: 2,                          // и так 2 с подряд, а не один тяжёлый миг
  HOLD_S: 0.6,                         // любой шаг вниз - только если кадр медленный 0.6 с подряд: одиночный рывок
                                       // (сборка шейдера, уборка памяти) поднимает среднее на 5 мс и за полсекунды уходит
};

// canvasPr - плотность холста (верх подстройки), aaLock - сглаживание задано адресом (?aa=), его не трогаем
export function createDeskQ(canvasPr, aaLock = false) {
  const base = Math.min(canvasPr, DQ.BASE);
  const S = { pr: base, base, top: canvasPr, grassK: 1, aaOff: false, t: 0, cool: DQ.COOL, okT: 0, floorT: 0, tries: 0, retryAt: 0, probe: null, slowT: 0 };
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  function down(to) { S.pr = Math.max(DQ.MIN, to); S.cool = DQ.COOL; S.okT = 0; S.floorT = 0; S.probe = null; S.tries++; S.retryAt = S.t + DQ.RETRY_S * S.tries; return 'pr'; }
  // ema - сглаженное время кадра, мс; sec - реальные секунды с прошлого кадра; aaOn - сглаживание сейчас есть
  // Ответ: '' - ничего не менять, 'pr' - новая плотность S.pr, 'grass' - новая S.grassK, 'aa' - выключить сглаживание
  function step(ema, sec, aaOn) {
    S.t += sec; S.cool -= sec;
    S.slowT = ema > DQ.PROBE_BAD ? S.slowT + sec : 0;
    const held = S.slowT >= DQ.HOLD_S;
    // проба вверх не удалась: назад, и эта плотность становится потолком до конца игры. Так качелей нет:
    // каждую ступень выше пробуем не больше одного раза
    if (S.probe && S.t - S.probe.at < DQ.PROBE_S && held) { S.top = S.probe.from; S.pr = S.probe.from; S.probe = null; S.cool = DQ.COOL; S.okT = 0; return 'pr'; }
    if (S.probe && S.t - S.probe.at >= DQ.PROBE_S) S.probe = null;
    if (S.cool > 0) return '';
    if (held && ema > DQ.JUMP_MS && S.pr > DQ.JUMP + 1e-6) return down(DQ.JUMP);
    if (held && ema > DQ.SLOW && S.pr > DQ.MIN + 1e-6) return down(S.pr - (S.pr > S.base + 1e-6 ? DQ.UP_HI : DQ.DOWN));
    if (ema > DQ.SLOW) {   // на нижнем пределе плотности
      S.okT = 0;
      const want = S.grassK > DQ.GRASS_K && ema > DQ.GRASS_MS ? 'grass' : aaOn && !aaLock && !S.aaOff && ema > DQ.AA_MS ? 'aa' : '';
      if (!want) { S.floorT = 0; return ''; }
      S.floorT += sec; if (S.floorT < DQ.FLOOR_S) return '';
      S.floorT = 0; S.cool = DQ.COOL;
      if (want === 'grass') S.grassK = DQ.GRASS_K; else S.aaOff = true;
      return want;
    }
    S.floorT = 0;
    if (ema < DQ.FAST && S.pr < S.top - 1e-6 && S.t > S.retryAt) {
      const hi = S.pr >= S.base - 1e-6;
      S.okT += sec; if (S.okT < (hi ? DQ.OK_HI_S : DQ.OK_S)) return '';
      const from = S.pr;
      S.pr = hi ? Math.min(S.top, S.pr + DQ.UP_HI) : Math.min(S.base, S.pr + DQ.UP);
      if (near(S.pr, from)) return '';
      S.probe = { at: S.t, from }; S.cool = DQ.COOL_UP; S.okT = 0; return 'pr';
    }
    S.okT = 0; return '';
  }
  return { step, S, get pr() { return S.pr; }, get grassK() { return S.grassK; } };
}
