// Небо: градиент, солнце, облака, звёзды. Из него же берём отражения для всех материалов.
import { PHONE } from './quality.js';
import * as THREE from 'three';

export const SKY_GLSL = `
  float ss(float a, float b, float x){ float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
  uniform vec3 uTop; uniform vec3 uHor; uniform vec3 uSunDir; uniform vec3 uSunCol;
  vec3 skyBase(vec3 d){
    float h = max(d.y, 0.0);
    vec3 c = mix(uHor, uTop, pow(h, 0.42));
    float s = max(dot(d, uSunDir), 0.0);
    return c + uSunCol * (pow(s, 12.0) * 0.22 + pow(s, 90.0) * 0.6);
  }`;

export function createSky(renderer) {
  const U = {
    uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() },
    uCloud: { value: new THREE.Color() }, uTime: { value: 0 }, uNight: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: U, defines: { SKYOCT: PHONE ? 3 : 5 }, // на телефоне облака из трёх слоёв шума вместо пяти
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec3 vDir; ${SKY_GLSL}
      uniform vec3 uCloud; uniform float uTime; uniform float uNight;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p){ float a = 0.5, v = 0.0; for (int i = 0; i < SKYOCT; i++) { v += a * noise(p); p = p * 2.03 + 11.0; a *= 0.5; } return v; }
      void main(){
        vec3 d = normalize(vDir);
        vec3 col = skyBase(d);
        float s = max(dot(d, uSunDir), 0.0);
        col += uSunCol * pow(s, 1800.0) * 14.0;
        vec2 p = d.xz / (max(d.y, 0.0) + 0.16) * 1.3 + vec2(uTime * 0.006, 0.0);
        float c = ss(0.48, 0.78, fbm(p)) * ss(0.015, 0.22, d.y);
        vec3 cl = uCloud * (0.75 + 0.5 * pow(s, 3.0));
        col = mix(col, cl, c * 0.9);
        vec2 sp = d.xz / (abs(d.y) + 0.35) * 90.0;
        float st = step(0.9965, hash(floor(sp))) * ss(0.05, 0.4, d.y);
        col += vec3(0.9, 0.95, 1.0) * st * uNight * (1.0 - c) * 1.6;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(700, 40, 20), mat);
  mesh.frustumCulled = false;

  // три состояния: день, закат и ночь. Закат - тёплый переход, ночь - тёмно-синяя, с луной и звёздами
  const C = (r, g, b) => new THREE.Color().setRGB(r, g, b);
  const day = { top: C(0.13, 0.33, 0.78), hor: C(0.66, 0.83, 0.97), sun: C(1.0, 0.92, 0.78), cloud: C(1.05, 1.03, 1.0), dir: new THREE.Vector3(-0.55, 0.62, 0.42).normalize(), night: 0 };
  const dusk = { top: C(0.02, 0.035, 0.13), hor: C(0.85, 0.3, 0.12), sun: C(1.3, 0.45, 0.12), cloud: C(0.55, 0.26, 0.24), dir: new THREE.Vector3(-0.82, 0.07, 0.3).normalize(), night: 1 };
  // ночью "солнце" неба - это луна: высоко, холодное и тусклое (в main.js с той же стороны светит лунный свет)
  const night = { top: C(0.004, 0.008, 0.032), hor: C(0.025, 0.05, 0.13), sun: C(0.12, 0.15, 0.24), cloud: C(0.05, 0.065, 0.11), dir: new THREE.Vector3(0.35, 0.72, -0.45).normalize() };
  const _c = new THREE.Color(), _d = new THREE.Vector3();
  // k - закат (0 день, 1 сумерки), n - ночь поверх заката (0 - нет, 1 - глубокая ночь)
  // east - рассвет (тест руками 5, В7): солнце и тёплое пятно горизонта на востоке, направление заката зеркально по x
  const _dd = new THREE.Vector3();
  function set(k, n = 0, east = 0) {
    U.uTop.value.lerpColors(day.top, dusk.top, k).lerp(night.top, n); U.uHor.value.lerpColors(day.hor, dusk.hor, k).lerp(night.hor, n);
    U.uSunCol.value.lerpColors(day.sun, dusk.sun, k).lerp(_c.copy(night.sun), n); U.uCloud.value.lerpColors(day.cloud, dusk.cloud, k).lerp(night.cloud, n);
    _dd.copy(dusk.dir); if (east) _dd.x = -_dd.x; _d.copy(day.dir).lerp(_dd, k).normalize(); U.uSunDir.value.copy(_d).lerp(night.dir, n).normalize(); U.uNight.value = Math.max(k * k * 0.5, n);
  }
  // карты отражений для дня, заката и ночи считаем один раз
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), mat));
  set(1, 1); const envNight = pm.fromScene(envScene, 0, 0.1, 200).texture;
  set(1); const envDusk = pm.fromScene(envScene, 0, 0.1, 200).texture;
  set(0); const envDay = pm.fromScene(envScene, 0, 0.1, 200).texture;
  return { mesh, U, set, envDay, envDusk, envNight, day, dusk, night };
}
