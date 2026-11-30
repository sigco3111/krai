// Наблюдение за сессией: сколько игрок реально играл, чего ждал, по чему нажимал и на каком устройстве.
// Сама игра сообщает о своих событиях (земля поднята, путь выбран) через stats.send в main.js.
// Здесь лежит всё, что считается фоном: время, простои, жесты, ошибки, снимок состояния раз в полминуты.
//
// Зачем три таймера простоя. По подсказке на экране видно, чем занят игрок:
//   first и wait - делать нечего, вера ещё копится (скука);
//   ripe - шар веры готов, но его не собирают (не заметил или отвлёкся);
//   go - вера есть, земля доступна, но игрок не поднимает (не понял, что можно, или рассматривает остров).
// Доля каждого в сессии показывает, чего игре не хватает: занятия или ясности.
import { height } from './terrain.js';
import { LAY } from './layout.js';

export function createTelemetry(stats, env) {
  const { canvas, renderer, MOBILE, life, regions, state } = env;
  let active = 0, hbAt = 30, hiddenAt = 0, lastHide = -9, started = false, tgInfo = null, errs = 0, emptySent = 0, lost = 0;
  const idle = { first: 0, wait: 0, ripe: 0, go: 0, none: 0 };
  const g = { taps: 0, drags: 0, pinches: 0, wheels: 0, doubles: 0 }, empty = {};
  // снимок: кладётся в регулярную отметку и в событие "страницу свернули". По последнему снимку видно, на чём игрок ушёл
  const snap = () => {
    const s = state();
    return { active_s: Math.round(active), lands_count: s.lands, sites_done: s.sites, faith_n: s.faith, faith_ripe: s.ripe, hint: s.hint, cult: s.cult, path: s.path || '',
      frame_ms: Math.round(s.frame * 10) / 10, rung: s.rung, tier: s.tier, px_ratio: s.px, cam_dist: Math.round(s.dist),
      first_wait_s: Math.round(idle.first), wait_s: Math.round(idle.wait), ripe_idle_s: Math.round(idle.ripe), go_idle_s: Math.round(idle.go),
      taps: g.taps, drags: g.drags, pinches: g.pinches, wheels: g.wheels, double_taps: g.doubles, empty_taps: { ...empty }, evening: !!s.evening, sound: !!s.sound, blur: Math.round(s.blur * 100) };
  };
  const tgProps = (tg) => { const u = tg.initDataUnsafe || {}; return { platform: String(tg.platform || ''), tg_version: String(tg.version || ''), lang: String((u.user && u.user.language_code) || ''), start_param: String(u.start_param || '').slice(0, 64) }; };

  // ---------- жесты: тап, перетаскивание, щипок ----------
  const ptrs = new Map(); let pinched = false, wheelT = 0;
  canvas.addEventListener('pointerdown', (e) => { ptrs.set(e.pointerId, [e.clientX, e.clientY]); if (ptrs.size === 2 && !pinched) { pinched = true; g.pinches++; } });
  const up = (e) => { const p = ptrs.get(e.pointerId); if (!p) return; ptrs.delete(e.pointerId); if (!pinched) { if (Math.hypot(e.clientX - p[0], e.clientY - p[1]) > (e.pointerType === 'touch' ? 12 : 6)) g.drags++; else g.taps++; } if (ptrs.size === 0) pinched = false; };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', (e) => { ptrs.delete(e.pointerId); if (ptrs.size === 0) pinched = false; });
  canvas.addEventListener('wheel', () => { const now = performance.now(); if (now - wheelT > 400) g.wheels++; wheelT = now; }, { passive: true });

  // ---------- страницу свернули или закрыли ----------
  // Отдельного события "игрок ушёл" в браузере нет. Надёжнее всего момент, когда страница перестала быть видимой:
  // шлём снимок сразу, потому что следующего шанса может не быть.
  const hide = () => { if (!started || active - lastHide < 1) return; lastHide = active; hiddenAt = Date.now(); stats.send('session.hidden', snap()); stats.flush(true); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') hide(); else if (hiddenAt && started) { stats.send('session.resumed', { away_s: Math.round((Date.now() - hiddenAt) / 1000), active_s: Math.round(active) }); hiddenAt = 0; } });
  window.addEventListener('pagehide', hide);

  // ---------- ошибки и потеря видеокарты ----------
  const err = (msg, src, line) => { if (errs++ >= 8) return; stats.send('error.caught', { message: String(msg || '').slice(0, 160), source: String(src || '').split('/').pop().slice(0, 40), line: line | 0, active_s: Math.round(active) }); };
  window.addEventListener('error', (e) => err(e.message, e.filename, e.lineno));
  window.addEventListener('unhandledrejection', (e) => err('promise: ' + ((e.reason && e.reason.message) || e.reason), '', 0));
  // браузер может отобрать у страницы видеокарту: экран чернеет, пока она не вернётся. На телефонах это частая причина "чёрного экрана на секунду"
  canvas.addEventListener('webglcontextlost', () => { lost = performance.now(); stats.send('render.context_lost', { active_s: Math.round(active), frame_ms: Math.round(state().frame) }, true); });
  canvas.addEventListener('webglcontextrestored', () => { stats.send('render.context_restored', { away_ms: Math.round(performance.now() - lost) }, true); });

  // ---------- по чему нажали ----------
  // Точка под пальцем: идём вдоль луча от камеры, пока не окажемся под землёй. Дешевле, чем искать пересечение с сеткой острова.
  function groundPoint(ray) {
    const o = ray.origin, d = ray.direction; if (d.y > -0.02) return null;
    const tSea = Math.min(-o.y / d.y, 400), N = 140; let t0 = 0;
    for (let i = 1; i <= N; i++) {
      const t = (tSea * i) / N, x = o.x + d.x * t, z = o.z + d.z * t, y = o.y + d.y * t;
      if (y <= Math.max(height(x, z), 0)) { let a = t0, b = t; for (let k = 0; k < 7; k++) { const m = (a + b) / 2; if (o.y + d.y * m <= Math.max(height(o.x + d.x * m, o.z + d.z * m), 0)) b = m; else a = m; } return { x: o.x + d.x * b, z: o.z + d.z * b, y: o.y + d.y * b }; }
      t0 = t;
    }
    return { x: o.x + d.x * tSea, z: o.z + d.z * tSea, y: 0 };
  }
  const near = (p, x, z, r) => Math.hypot(p.x - x, p.z - z) < r;
  function whatAt(ray) {
    const p = groundPoint(ray); if (!p) return 'sky';
    if (Math.hypot(p.x, p.z + 0.5) > 34) return 'horizon'; // дальние земли с чужими огнями
    let best = null, bd = 0.8;
    for (const v of life.folk) { if (!v.alive || v.act === 'inside') continue; const d = Math.hypot(p.x - v.x, p.z - v.z); if (d < bd) { bd = d; best = v; } }
    if (best) return best.chief ? 'chief' : best.shaman ? 'shaman' : best.kid ? 'child' : 'villager';
    const R = regions.byKey;
    if (R.pond.state >= 3 && life.herd && (near(p, life.herd.at.x, life.herd.at.z, 2.2) || near(p, life.herd.baby.root.position.x, life.herd.baby.root.position.z, 1.3))) return 'mammoth';
    if (R.tree.state >= 3 && life.stag && life.stag.on && near(p, life.stag.cx, life.stag.cz, 1.6)) return 'stag';
    if (near(p, life.totemAt.x, life.totemAt.z, 1.1) && R.village.state >= 3) return 'totem';
    if (near(p, -1.55, -6.25, 1.1)) return 'totem';
    if (R.village.state >= 3 && near(p, LAY.fire.x, LAY.fire.z, 1.0)) return 'fire';
    for (const st of life.sites) { const r = regions.byKey[st.key]; if (r && r.state >= 3 && near(p, st.x, st.z, (st.spot.ring || 1.1) + 0.25)) return st.done ? 'building' : 'site'; }
    if (near(p, LAY.cave.x, LAY.cave.z, 1.6)) return 'cave';
    if (near(p, LAY.mount.x, LAY.mount.z, 3.6)) return 'mountain';
    for (const r of regions.regs) if (r.kind === 'shrine' && r.state >= 3 && near(p, r.x, r.z, r.r * 0.8)) return 'shrine_' + r.key;
    if (p.y <= 0.03) { for (const r of regions.regs) if (r.state === 0 && near(p, r.x, r.z, r.r)) return 'sea_locked'; return 'sea'; }
    let land = '', ld = 1e9; for (const r of regions.regs) { if (r.kind !== 'land' || r.state < 3) continue; const d = Math.hypot(p.x - r.x, p.z - r.z) / r.r; if (d < ld) { ld = d; land = r.key; } }
    return land ? 'land_' + land : 'ground';
  }
  const DULL = /^(sea|sky|ground|land_)/; // по воде и траве нажимают, чтобы двигать камеру: считаем, но отдельной строкой не шлём

  return {
    get active() { return active; },
    // Telegram загрузился: от него приходят платформа, язык и параметр ссылки запуска
    telegram(tg) { tgInfo = tgProps(tg); if (started) stats.send('session.telegram', tgInfo); },
    // игра готова: одна строка о том, с чем игрок зашёл
    start(info) {
      started = true;
      const p = { ...info, device: MOBILE ? 'phone' : 'desktop', screen_w: window.screen.width, screen_h: window.screen.height, view_w: window.innerWidth, view_h: window.innerHeight, dpr: Math.round((window.devicePixelRatio || 1) * 100) / 100,
        cores: navigator.hardwareConcurrency || 0, memory_gb: navigator.deviceMemory || 0, reduced_motion: window.matchMedia('(prefers-reduced-motion: reduce)').matches };
      try { const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); p.gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)).slice(0, 120); } catch (e) { p.gpu = ''; }
      // модель телефона и версия системы: нужны, чтобы понять, на каких устройствах игра тормозит. Полную строку браузера не храним
      const ua = navigator.userAgent || '', an = /Android ([\d.]+)(?:; ([^;)]+))?/.exec(ua), ios = /(?:iPhone|iPad).*? OS (\d+[_\d]*)/.exec(ua);
      p.os = an ? 'android ' + an[1] : ios ? 'ios ' + ios[1].replace(/_/g, '.') : /Mac OS X/.test(ua) ? 'macos' : /Windows/.test(ua) ? 'windows' : /Linux/.test(ua) ? 'linux' : '';
      p.model = an && an[2] ? an[2].trim().slice(0, 40) : '';
      let num = 1; try { num = (parseInt(localStorage.getItem('island-sessions'), 10) || 0) + 1; localStorage.setItem('island-sessions', String(num)); } catch (e) { /* нет памяти */ }
      p.session_number = num;
      if (tgInfo) Object.assign(p, tgInfo);
      stats.send('session.started', p, true);
    },
    // каждый кадр: dt - настоящее время кадра в секундах, hint - что сейчас написано в подсказке
    tick(dt, hint) {
      if (!started) return;
      active += dt; if (idle[hint] !== undefined) idle[hint] += dt;
      if (active >= hbAt) { hbAt += active < 600 ? 30 : 60; stats.send('session.heartbeat', snap()); }
    },
    doubleTap() { g.doubles++; },
    // нажатие, на которое игра никак не ответила
    emptyTap(ray) {
      let target = 'unknown'; try { target = whatAt(ray); } catch (e) { /* классификация не должна ломать игру */ }
      empty[target] = (empty[target] || 0) + 1;
      if (!DULL.test(target) && emptySent++ < 60) stats.send('tap.empty', { target, lands_count: state().lands, active_s: Math.round(active) });
      return target;
    },
    snap,
  };
}
