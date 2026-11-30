// События партии Krai для продуктовых решений (план - 2026-11-26_krai-tracking-plan.md).
// Модуль не вмешивается в игру: раз в 0.4 с смотрит на её состояние через ручки проверок window.__dbg
// (экономика, ночь, дух, оборона, олень) и, когда что-то изменилось, пишет событие в журнал stats.
// Так ни в один чужой файл не нужно вставлять отправку: их параллельно правят другие исполнители.
// Чего здесь нет: личных данных. Только числа и короткие строки (тип постройки, ключ логова).
//
// Сравнение идёт по счётчикам, а не по флагам: если проверка проматывает время рывком (__dbg.advance),
// ночь, начавшаяся и закончившаяся между двумя взглядами, всё равно даст и night.start, и night.end.
const CAP = { 'spirit.hit': 40, 'build.paid': 80, 'build.done': 60, 'tool.bought': 40, 'folk.hired': 40, 'night.start': 40, 'night.end': 40 };
// шаги онбординга: номер - место в задуманном порядке; игрок может пройти их и не по порядку
const STEPS = ['', 'born', 'moved', 'coin', 'hire', 'valley', 'build', 'tool', 'house', 'night1', 'dawn1'];   // порядок онбординга 26.11 (onboard.js ORDER)

export function startWatch(stats) {
  if (typeof window === 'undefined') return;
  const wait = setInterval(() => { const D = window.__dbg; if (!D || !D.econ || !D.siege || !D.tele) return; clearInterval(wait); run(stats, D); }, 300);
}

function run(stats, D) {
  const spiritMode = !!D.spirit;
  stats.setBase({ mode: spiritMode ? 'spirit' : 'old' });
  const ES = D.econ.S, SG = D.siege.S, SP = D.spirit, DEF = D.siege.defense && D.siege.defense.D;
  const sent = {};
  const act = () => Math.round(D.tele.active || 0);
  const wallet = () => { try { return SP ? SP.state().n | 0 : ES.wallet ? ES.wallet.n | 0 : 0; } catch (e) { return 0; } };
  const folk = () => { try { return D.econ.state().people; } catch (e) { return 0; } };
  const phase = () => { try { return D.siege.S.isNight ? 'night' : (ES.phase || ''); } catch (e) { return ''; } };
  const send = (ev, p, urgent) => { const c = (sent[ev] = (sent[ev] || 0) + 1); if (CAP[ev] && c > CAP[ev]) return; stats.send(ev, { ...p, day: ES.day | 0, day_t: Math.round(D.dayT || 0), active_s: act() }, urgent); };   // day_t - секунда суток игры (идёт и в проверках с __dbg.advance, когда active_s стоит)
  // снимок для heartbeat, hidden, error и первой строки сессии
  stats.setSnap(() => ({ day: ES.day | 0, phase: phase(), night: SG.night | 0, wallet: wallet(), folk: folk(), born: SP ? !!SP.born : false, alive: SP ? !!SP.sp.alive : true, lairs_left: SG.lairs.filter((l) => !l.cleared).length }));

  let started = false, fresh = false, born = false, bought = 0, hits = 0, outs = 0, dead = false, lost = false, won = false, possessed = 0;
  let nightSeen = 0, inNight = false, atNight = null, bornAt = null, stepAt = 0; const steps = new Set(), cleared = new Set(), done = new Set(), gates = new Set();
  const step = (k) => { if (!fresh || steps.has(k)) return; steps.add(k); const a = act(); send('onboarding.step', { step: STEPS.indexOf(k), name: k, since_prev_s: a - stepAt }); stepAt = a; };
  const nightProps = () => ({ night: SG.night | 0, wallet: wallet(), folk: folk(), gates_built: SG.plots.filter((p) => p.state === 'built').length, gates_broken: SG.plots.filter((p) => p.state === 'broken').length });
  function nightEnd() {
    const L = SG.last && SG.last.night === nightSeen ? SG.last : SG;
    send('night.end', { ...nightProps(), night: nightSeen, hits: SP ? SP.hits - atNight.hits : 0, outs: SP ? SP.outs - atNight.outs : 0, came: L.came | 0, stolen: L.stolen | 0, held: L.held | 0, breach: (L.breach || []).filter((b) => b === true || typeof b === 'number').length, survived: !SG.lost });
    if (nightSeen === 1) step('dawn1');
  }

  function look() {
    if (!document.body.classList.contains('ready')) return;   // экран загрузки: игра ещё не началась
    if (!started) {
      // первый взгляд после "Играть": всё, что уже есть (сохранение), - не событие
      started = true; fresh = D.regions.regs.every((r) => r.state === 0) && !(SP && SP.born);
      born = SP ? !!SP.born : true; bought = SP ? SP.bought.length : 0; hits = SP ? SP.hits : 0; outs = SP ? SP.outs : 0; dead = !!(SP && SP.deadAt);
      lost = !!SG.lost; won = !!(DEF && DEF.won); possessed = SP && SP.sacred ? SP.sacred.d.possessed | 0 : 0;
      nightSeen = SG.night | 0; inNight = !!SG.isNight; atNight = { hits, outs };
      for (const l of SG.lairs) if (l.cleared) cleared.add(l.key);
      for (const b of ES.buildings) if (b.state === 'done') done.add(b.id);
      for (const p of SG.plots) if (p.state === 'built') gates.add(p.i);
      return;
    }
    if (SP) {
      if (!born && SP.born) { born = true; bornAt = { x: SP.sp.x, z: SP.sp.z }; send('spirit.born', {}); step('born'); }
      if (bornAt && !steps.has('moved') && Math.hypot(SP.sp.x - bornAt.x, SP.sp.z - bornAt.z) > 3) step('moved');
      if (born && SP.took + SP.picked > 0) step('coin');
      // покупки духа: [сутки, секунда суток, тип, ключ места]
      while (bought < SP.bought.length) {
        const [, , type, key] = SP.bought[bought++]; const k = String(key || '');
        if (type === 'hire') { send('folk.hired', { folk: folk(), wallet: wallet() }); step('hire'); }
        else if (k.startsWith('rack')) { send('tool.bought', { tool: String(type), wallet: wallet() }); step('tool'); }
        else { const kind = k.startsWith('plot') ? 'building' : k.startsWith('ring') ? 'gate' : k.startsWith('tower') ? 'tower' : k.startsWith('lair') ? 'raid' : k.startsWith('land') ? 'land' : k === 'tent' ? 'upgrade' : k === 'sacredPossess' ? 'sacred' : 'other';
          send('build.paid', { kind, type: String(type).slice(0, 24), wallet: wallet() }); if (kind === 'land' && k === 'landvillage') step('valley'); if (kind === 'building') step(/house/.test(String(type)) ? 'house' : 'build'); }
      }
      if (SP.hits > hits) { const k = SP.hits - hits; hits = SP.hits; send('spirit.hit', { night: SG.night | 0, wallet: wallet(), hits_n: k, lost_total: SP.lost | 0 }); }
      if (SP.outs > outs) { outs = SP.outs; send('spirit.out', { night: SG.night | 0, first_night: (SG.night | 0) <= 1 }, true); }
      if (!dead && SP.deadAt) { dead = true; const d = SP.deadAt; send('spirit.died', { night: d.night | 0, at_t: d.t | 0, wallet: wallet(), x: Math.round(SP.sp.x * 10) / 10, z: Math.round(SP.sp.z * 10) / 10, from_center: Math.round(Math.hypot(SP.sp.x, SP.sp.z + 0.5) * 10) / 10, folk: folk() }, true); }
      const sc = SP.sacred; if (sc && (sc.d.possessed | 0) > possessed) { possessed = sc.d.possessed | 0; send('sacred.possessed', { night: SG.night | 0, times: possessed }); }
    }
    if (!steps.has('valley') && D.regions.byKey.village && D.regions.byKey.village.state >= 1) step('valley');
    // ночь: номер растёт в начале ночи (siege-rules startNight), isNight гаснет на рассвете
    if ((SG.night | 0) > nightSeen) {
      if (inNight) nightEnd();
      nightSeen = SG.night | 0; atNight = { hits: SP ? SP.hits : 0, outs: SP ? SP.outs : 0 }; inNight = true;
      send('night.start', nightProps()); if (nightSeen === 1) step('night1');
    }
    if (inNight && !SG.isNight) { inNight = false; nightEnd(); }
    for (const b of ES.buildings) if (b.state === 'done' && !done.has(b.id)) { done.add(b.id); send('build.done', { type: String(b.type), n_done: done.size }); }
    for (const p of SG.plots) if (p.state === 'built' && !gates.has(p.i)) { gates.add(p.i); send('build.done', { type: 'gate', n_done: gates.size }); }
    for (const p of SG.plots) if (p.state !== 'built') gates.delete(p.i);
    for (const l of SG.lairs) if (l.cleared && !cleared.has(l.key)) { cleared.add(l.key); send('lair.raided', { lair: String(l.key), big: !!l.big, cleared_n: cleared.size, total: SG.lairs.length, night: SG.night | 0 }); }
    if (!won && DEF && DEF.won) { won = true; send('game.won', { nights: SG.night | 0, won_day: DEF.wonDay | 0, wallet: wallet(), folk: folk() }, true); stats.flush(true); }
    if (!lost && SG.lost) { lost = true; if (SG.lostBy !== 'spirit') send('game.lost', { by: String(SG.lostBy || 'fire'), night: SG.night | 0, folk: folk() }, true); }
  }
  setInterval(() => { try { look(); } catch (e) { /* наблюдение не должно ломать игру */ } }, 400);
  window.__dbg.kraiWatch = { look, get steps() { return [...steps]; } };   // для проверок: взглянуть сразу, не ждать 0.4 с
}
