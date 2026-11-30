// Сохранение прогресса.
// В Telegram прогресс лежит в облачном хранилище бота (CloudStorage): оно привязано к паре "пользователь + бот"
// и само переезжает между телефоном и компьютером. Вне Telegram - в localStorage браузера.
// Локальная копия пишется всегда: она читается мгновенно и выручает, если облако не ответило.
// острова у всех обнулены (решение Лёши: замок, коровы, избы, истукан): игра читает новый ключ.
// Старые сохранения (island_save_v1) не стираются: вернуть прогресс можно, вернув ключ.
const KEY = 'island_save_v2';

export function createSave() {
  let tg = null, last = '', pending = null, timer = 0, cloudRead = false, onLate = null;
  // откуда поднялся прогресс: это уходит в статистику, чтобы видеть, работает ли сохранение у игроков
  const info = { source: 'none', cloud: 'off' };
  const local = {
    get() { try { return localStorage.getItem(KEY); } catch (e) { return null; } },
    set(v) { try { if (v === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, v); } catch (e) { /* хранилище закрыто */ } },
  };
  const cloudOk = () => !!(tg && tg.CloudStorage && (!tg.isVersionAtLeast || tg.isVersionAtLeast('6.9')));
  const parse = (s) => { try { const o = JSON.parse(s); return o && o.v === 1 ? o : null; } catch (e) { return null; } };
  const flush = () => { timer = 0; if (pending === null || !cloudOk() || !cloudRead) return; const v = pending; pending = null; try { tg.CloudStorage.setItem(KEY, v, () => {}); } catch (e) { /* не вышло - попробуем на следующем изменении */ } };
  const readCloud = (cb) => { try { tg.CloudStorage.getItem(KEY, (err, val) => { if (err) return cb(false, null); cloudRead = true; cb(true, parse(val)); if (pending !== null && !timer) timer = setTimeout(flush, 1500); }); } catch (e) { cb(false, null); } };

  return {
    setTelegram(webApp) { tg = webApp; },
    info,
    // Отдаёт самое свежее сохранение из двух мест. Облако ждём не дольше wait мс, чтобы игра не висела на заставке.
    // Если облако ответило позже, сохранение придёт в late(): игра решит, применять ли его.
    load(inTelegram, late, wait = 2500) {
      onLate = late;
      return new Promise((resolve) => {
        const loc = parse(local.get()); info.source = loc ? 'local' : 'none'; if (!inTelegram) return resolve(loc);
        let done = false, armed = false; const t0 = Date.now();
        const giveUp = () => { if (!done) { done = true; info.cloud = armed ? 'timeout' : 'no_telegram'; resolve(loc); } };
        const finish = (cl) => { if (done) { info.cloud = cl ? 'late' : 'late_empty'; if (cl && onLate) onLate(cl); return; } done = true; info.cloud = cl ? 'ok' : 'empty'; const useCloud = cl && (!loc || (cl.t || 0) >= (loc.t || 0)); if (useCloud) info.source = 'cloud'; resolve(useCloud ? cl : loc); };
        // Отсчёт ожидания идёт с момента запроса к облаку, а не с загрузки страницы:
        // иначе долгая сборка острова съедала бы всё время, и облако не успевало бы ответить.
        const poll = () => {
          if (cloudOk()) { if (!armed) { armed = true; setTimeout(giveUp, wait); } readCloud((ok, cl) => { if (ok) finish(cl); else if (Date.now() - t0 < 20000) setTimeout(poll, 1500); }); }
          else if (Date.now() - t0 < 20000) setTimeout(poll, 80);
        };
        poll(); setTimeout(() => { if (!armed) giveUp(); }, 5000); // библиотека Telegram так и не загрузилась
      });
    },
    // Пишет, только если что-то изменилось. В облако - не чаще раза в полторы секунды
    // и только после того, как оттуда удалось прочитать: иначе пустая новая игра затёрла бы прогресс.
    write(state) {
      const core = JSON.stringify(state); if (core === last) return false; last = core;
      const full = JSON.stringify({ ...state, t: Date.now() }); local.set(full); pending = full;
      if (!timer) timer = setTimeout(flush, 1500);
      return true;
    },
    clear(cb) {
      last = ''; pending = null; clearTimeout(timer); timer = 0; local.set(null);
      let done = false; const fin = () => { if (!done) { done = true; cb && cb(); } };
      if (cloudOk()) { try { tg.CloudStorage.removeItem(KEY, fin); } catch (e) { fin(); } setTimeout(fin, 1200); } else fin();
    },
  };
}
