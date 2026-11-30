// Факелы (тест руками 3, п.27, исполнитель В): маленькие факелы снаружи у подножия башен лучников и у ворот - для света ночью.
// Ставятся сами, когда построены ворота (участок частокола с воротами, не калитка) или башня, и пропадают, если их нет
// (башня или ворота убраны флагом). Свет - не настоящий источник (лишний источник утяжелил бы все материалы), а тёплое
// пятно на земле со сложением цвета: днём его нет, к ночи разгорается. Пламя видно всегда, ночью ярче (постобработка).
import * as THREE from 'three';
import { height } from './terrain.js';
import { LAY } from './layout.js';
import { torch } from './coded-eco.js';

import { PHONE } from './quality.js';

// 28.11 Лёша (iPhone 12): у нижних (южных) ворот факелы не светили. Пятно лежит по земле на 0.025 выше точной высоты рельефа,
// а меш земли на телефоне грубее и точность глубины ниже - на склоне у ворот пятно уходило под землю. Теперь пятно выше
// (на телефоне ещё выше) и со смещением глубины к камере. POOL_LIFT = 0.025 и без смещения - как было
const POOL_LIFT = PHONE ? 0.11 : 0.05, POOL_OFFSET = true;
const TORCH_FIRE = true, TORCH_K = 0.2;   // п.6 раунда 4: огонь костра на факеле; размер - 0.2 от полного костра (костёр сейчас 0.5)

export function createTorches(ctx, siege) {
  const { world } = ctx, items = new Map();
  const poolMat = new THREE.MeshBasicMaterial({ map: ctx.texDot, color: new THREE.Color(1.0, 0.55, 0.2), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, polygonOffset: POOL_OFFSET, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
  // пятно света лежит по земле: сетка, вершины подняты на высоту земли под ними
  function pool(x, z, r) {
    const geo = new THREE.PlaneGeometry(r * 2, r * 2, 8, 8).rotateX(-Math.PI / 2), P = geo.attributes.position, y0 = height(x, z);
    for (let i = 0; i < P.count; i++) P.setY(i, Math.max(height(x + P.getX(i), z + P.getZ(i)), 0) - y0 + POOL_LIFT);
    const m = new THREE.Mesh(geo, poolMat); m.renderOrder = 2; m.frustumCulled = true; return m;
  }
  function add(key, x, z) {
    const g = torch({ seed: key.length * 7 + Math.round(x * 13 + z * 7) }); g.position.set(x, height(x, z) - 0.01, z); g.rotation.y = Math.atan2(x, z);
    g.traverse((m) => { if (m.isMesh) m.castShadow = false; });
    const p = pool(x, z, 0.95); p.position.set(x, height(x, z), z);
    world.add(g); world.add(p); items.set(key, { g, p, k: 0, on: true });
  }
  // где нужны факелы сейчас: снаружи (от середины деревни) у ворот - пара по бокам проёма, у башни - один у подножия
  function want() {
    const out = [], S = siege.state, D = siege.dbg.defense && siege.dbg.defense.D;
    LAY.ring1.gates.forEach((gt, i) => {
      const p = S.plots[i]; if (!p || p.wicket || (p.state !== 'built' && p.state !== 'broken')) return;
      const l = Math.hypot(gt.x, gt.z) || 1, ox = gt.x / l, oz = gt.z / l;
      for (const s of [-1, 1]) out.push(['g' + i + s, gt.x + ox * 0.42 - oz * s * 0.62, gt.z + oz * 0.42 + ox * s * 0.62]);
    });
    if (D) for (const t of D.towers) {
      if (t.off || t.state !== 'built') continue;
      const l = Math.hypot(t.x, t.z) || 1; out.push(['t' + t.id, t.x + t.x / l * 0.6, t.z + t.z / l * 0.6]);
    }
    return out;
  }
  let scanT = 0;
  function update(dt, time, glow) {
    scanT -= dt;
    if (scanT <= 0) {
      scanT = 0.5; const w = want(), keys = new Set(w.map((q) => q[0]));
      for (const [key, x, z] of w) { const it = items.get(key); if (!it) add(key, x, z); else it.on = true; }
      for (const [key, it] of items) if (!keys.has(key)) it.on = false;
    }
    poolMat.opacity = 0.42 * glow; for (const it of items.values()) it.p.visible = glow > 0.02 && it.k > 0.5;
    // тест руками 4, п.6 (исполнитель Ж): пламя факела - тот же огонь, что у костра (life.js fireFx: языки пламени, искры, дымок
    // частицами), уменьшенный до факела (TORCH_K от размера костра). Горит с заката и ночью (glow), днём факел не горит.
    // Конусы-пламя модели torch() прячутся. TORCH_FIRE = false - как было (конусы, видны всегда)
    const fire = TORCH_FIRE && ctx.life && ctx.life.fireFx, eve = Math.min(1, glow);
    for (const it of items.values()) {
      it.k = Math.max(0, Math.min(1, it.k + dt * (it.on ? 2 : -3))); const s = Math.max(0.0001, it.k);
      it.g.visible = it.k > 0.001; it.g.scale.setScalar(s); if (it.g.visible) it.g.userData.update(time);
      if (fire) { it.g.userData.flame.visible = false; if (glow > 0.05 && it.k > 0.5) { const y = it.g.position.y + (it.g.userData.top - 0.045) * s; fire(it.g.position.x, y - 0.12 * TORCH_K, it.g.position.z, TORCH_K, dt, eve, 0.35 * Math.min(1, glow * 1.4), 0.12); } }
    }
  }
  return { update, count: () => [...items.values()].filter((it) => it.on).length };
}
