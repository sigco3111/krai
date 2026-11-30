// Частицы: дым, пар, брызги (обычное смешивание) и огонь, искры, духи (свечение).
// Каждая частица живёт своё время, летит со скоростью, меняет размер и прозрачность.
import * as THREE from 'three';

function system(max, map, additive, pScale) {
  const pos = new Float32Array(max * 3), data = new Float32Array(max * 2), col = new Float32Array(max * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aData', new THREE.BufferAttribute(data, 2));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  const tint = { value: new THREE.Color(1, 1, 1) };
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { uMap: { value: map }, uScale: pScale, uTint: tint },
    vertexShader: `attribute vec2 aData; attribute vec3 aColor; uniform float uScale; varying float vA; varying vec3 vC;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aData.x * uScale / max(-mv.z, 0.1); vA = aData.y; vC = aColor; }`,
    fragmentShader: `uniform sampler2D uMap; uniform vec3 uTint; varying float vA; varying vec3 vC;
      void main(){ float a = texture2D(uMap, gl_PointCoord).a * vA; if (a < 0.004) discard; gl_FragColor = vec4(vC * uTint, a); }`,
  });
  const points = new THREE.Points(geo, mat); points.frustumCulled = false; points.renderOrder = additive ? 4 : 3;
  const P = []; for (let i = 0; i < max; i++) P.push({ life: 0 });
  let cursor = 0;
  function emit(o) {
    const p = P[cursor]; cursor = (cursor + 1) % max;
    p.x = o.x; p.y = o.y; p.z = o.z; p.vx = o.vx || 0; p.vy = o.vy || 0; p.vz = o.vz || 0;
    p.life = p.max = o.life || 1; p.s0 = o.s0 || 0.2; p.s1 = o.s1 === undefined ? p.s0 : o.s1; p.a = o.a === undefined ? 1 : o.a;
    p.r = o.r; p.g = o.g; p.b = o.b; p.r1 = o.r1 === undefined ? o.r : o.r1; p.g1 = o.g1 === undefined ? o.g : o.g1; p.b1 = o.b1 === undefined ? o.b : o.b1;
    p.grav = o.grav || 0; p.drag = o.drag || 0; p.fadeIn = o.fadeIn || 0.12; p.wob = o.wob || 0;
  }
  function update(dt) {
    for (let i = 0; i < max; i++) {
      const p = P[i];
      if (p.life <= 0) { data[i * 2] = 0; data[i * 2 + 1] = 0; continue; }
      p.life -= dt; const k = 1 - Math.max(p.life, 0) / p.max;
      if (p.wob) { p.vx += (Math.random() - 0.5) * p.wob * dt; p.vz += (Math.random() - 0.5) * p.wob * dt; p.vy += (Math.random() - 0.5) * p.wob * dt * 0.5; }
      p.vy -= p.grav * dt; const d = Math.max(0, 1 - p.drag * dt); p.vx *= d; p.vy *= d; p.vz *= d;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
      data[i * 2] = p.s0 + (p.s1 - p.s0) * k;
      data[i * 2 + 1] = p.a * Math.min(1, k / p.fadeIn) * (1 - k * k);
      col[i * 3] = p.r + (p.r1 - p.r) * k; col[i * 3 + 1] = p.g + (p.g1 - p.g) * k; col[i * 3 + 2] = p.b + (p.b1 - p.b) * k;
    }
    geo.attributes.position.needsUpdate = geo.attributes.aData.needsUpdate = geo.attributes.aColor.needsUpdate = true;
  }
  return { points, emit, update, tint };
}

export function createParticles(ctx) {
  const soft = system(ctx.LITE ? 500 : 1300, ctx.texDot, false, ctx.pScale);
  const glow = system(ctx.LITE ? 400 : 900, ctx.texDot, true, ctx.pScale);
  ctx.world.add(soft.points, glow.points);
  const r = Math.random, rr = (a, b) => a + (b - a) * r();
  return {
    soft, glow,
    update(dt, eve) { soft.tint.value.setScalar(1 - eve * 0.72); soft.update(dt); glow.update(dt); },
    smoke(x, y, z, k = 1) { soft.emit({ x: x + rr(-0.05, 0.05), y, z: z + rr(-0.05, 0.05), vx: rr(0.1, 0.3), vy: rr(0.5, 0.8), vz: rr(-0.08, 0.08), life: rr(3.2, 4.6), s0: 0.22 * k, s1: 1.2 * k, a: 0.34, r: 0.5, g: 0.48, b: 0.46, r1: 0.8, g1: 0.8, b1: 0.82, drag: 0.12 }); },
    flame(x, y, z, k = 1) { glow.emit({ x: x + rr(-0.12, 0.12) * k, y: y + rr(0, 0.08), z: z + rr(-0.12, 0.12) * k, vx: rr(-0.1, 0.1), vy: rr(0.7, 1.25) * k, vz: rr(-0.1, 0.1), life: rr(0.35, 0.7), s0: 0.42 * k, s1: 0.06, a: 0.9, r: 3.4, g: 1.9, b: 0.5, r1: 2.2, g1: 0.25, b1: 0.02, fadeIn: 0.05 }); },
    ember(x, y, z) { glow.emit({ x, y, z, vx: rr(-0.25, 0.4), vy: rr(1.0, 1.9), vz: rr(-0.25, 0.25), life: rr(1.0, 2.2), s0: 0.05, s1: 0.02, a: 1, r: 4, g: 1.6, b: 0.3, r1: 2, g1: 0.3, b1: 0.05, grav: -0.1, drag: 0.5, fadeIn: 0.02 }); },
    steam(x, y, z, k = 1) { soft.emit({ x: x + rr(-0.35, 0.35) * k, y, z: z + rr(-0.3, 0.3) * k, vx: rr(0.02, 0.14), vy: rr(0.25, 0.5), vz: rr(-0.05, 0.05), life: rr(2, 3.4), s0: 0.2, s1: 0.85, a: 0.28, r: 0.95, g: 0.98, b: 1.0, drag: 0.2 }); },
    spray(x, y, z, power = 1) { soft.emit({ x, y, z, vx: rr(-0.9, 0.9) * power, vy: rr(1.2, 3.2) * power, vz: rr(-0.9, 0.9) * power, life: rr(0.7, 1.4), s0: 0.1, s1: 0.4, a: 0.75, r: 0.95, g: 0.98, b: 1.0, grav: 4.2, drag: 0.4, fadeIn: 0.05 }); },
    spark(x, y, z, r0, g0, b0) { glow.emit({ x, y, z, vx: rr(-0.5, 0.5), vy: rr(0.3, 1.4), vz: rr(-0.5, 0.5), life: rr(0.8, 1.8), s0: 0.1, s1: 0.02, a: 1, r: r0, g: g0, b: b0, drag: 1.2, grav: -0.2, fadeIn: 0.05 }); },
  };
}
