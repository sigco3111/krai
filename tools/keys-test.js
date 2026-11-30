// WASD и стрелки: синтетические нажатия, позиция цели до и после; клавиши в поле ввода не двигают камеру; E без ?dev ничего не делает
(async () => {
  const D = __dbg, t = D.controls.target, P = () => [+t.x.toFixed(2), +t.z.toFixed(2)], wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const key = (type, code, target = window) => target.dispatchEvent(new KeyboardEvent(type, { code, key: code.replace('Key', '').toLowerCase(), bubbles: true }));
  const cam = D.camera.position, fwd = () => { const x = t.x - cam.x, z = t.z - cam.z, l = Math.hypot(x, z); return [+(x / l).toFixed(2), +(z / l).toFixed(2)]; };
  const out = { start: P(), fwd: fwd(), h: +(cam.y - t.y).toFixed(1) };
  const press = async (code, ms) => { const a = P(), f0 = D.frames; key('keydown', code); await wait(ms); const mid = P(), v = +Math.hypot(D.moveV.x, D.moveV.y).toFixed(2); key('keyup', code); await wait(1500); const b = P(); return { code, from: a, held: mid, after: b, moved: +Math.hypot(b[0] - a[0], b[1] - a[1]).toFixed(2), coastAfterRelease: +Math.hypot(b[0] - mid[0], b[1] - mid[1]).toFixed(2), speedWhileHeld: v, dir: [+((b[0] - a[0]) / Math.hypot(b[0] - a[0], b[1] - a[1])).toFixed(2), +((b[1] - a[1]) / Math.hypot(b[0] - a[0], b[1] - a[1])).toFixed(2)], frames: D.frames - f0 }; };
  out.W = await press('KeyW', 2000); out.D = await press('KeyD', 2000); out.ArrowDown = await press('ArrowDown', 2000);
  // высоко: та же клавиша, скорость больше
  D.camera.position.set(t.x + 10, 45, t.z + 25); D.controls.update(); await wait(600); out.highH = +(cam.y - t.y).toFixed(1); out.Whigh = await press('KeyW', 2000);
  // фокус на ползунке размытия: стрелки двигают ползунок, а не камеру
  const box = document.getElementById('blur-box'); box.hidden = false; const inp = document.getElementById('blur'); inp.focus(); await wait(3000); const a = P(); key('keydown', 'ArrowLeft', inp); const heldIn = D.held.size; await wait(1000); key('keyup', 'ArrowLeft', inp); await wait(800); const b = P(); box.hidden = true; inp.blur();
  out.inRange = { heldKeys: heldIn, moved: +Math.hypot(b[0] - a[0], b[1] - a[1]).toFixed(3) };
  // остальные клавиши: E без ?dev, T (размытие), H (панель)
  const ph = D.ui.phase; window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', code: 'KeyE' })); out.E = { phaseBefore: ph, phaseAfter: D.ui.phase, eveningBtnHidden: document.getElementById('btn-evening').hidden };
  const bl = D.ui.blur; window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', code: 'KeyT' })); out.T = { blurBefore: bl, blurAfter: D.ui.blur }; window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', code: 'KeyT' }));
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', code: 'KeyH' })); out.H = document.body.classList.contains('ui-hidden'); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', code: 'KeyH' }));
  return JSON.stringify(out);
})()
