// Телефон или компьютер. На телефоне существа лепятся грубее: человечек на экране ростом в три десятка пикселей,
// и девять тысяч треугольников на него - лишняя работа и для видеокарты, и при загрузке.
import * as THREE from 'three';

export const PHONE = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches && Math.min(window.screen.width, window.screen.height) < 900;
export const coarse = (cell, k = 1.6) => (PHONE ? cell * k : cell);

// Материал поверхности. На компьютере - полный: блики, отражение неба, рельеф. На телефоне - простой рассеянный свет.
// Замер на Mali-G57 показал, что кадр съедает закраска пикселей: листва из полупрозрачных карточек лежит в десять слоёв,
// и каждый слой считался по полной формуле. Простой материал в разы дешевле на пиксель.
// gain немного поднимает яркость: простой материал не получает подсветку от неба.
export function lit(o, gain = 1.2) {
  if (!PHONE) return new THREE.MeshStandardMaterial(o);
  const { roughness, metalness, envMapIntensity, bumpMap, bumpScale, alphaToCoverage, ...rest } = o;
  const m = new THREE.MeshLambertMaterial(rest); m.color.multiplyScalar(gain); return m;
}
