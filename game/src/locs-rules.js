// Поправка 3.6 "Карта острова: локации и условия" (2026-11-25_spec-island-locations.md, решения Лёши 22:06).
// Чистые правила без three.js и страницы: цена подъёма земель и полуциферблат дня и ночи. Проверки - tests/locs.test.mjs.
// Правила самих мест (Глухой лагерь, расчистка и мельница дола, дубовая лесопилка, засидка и олени, корабль, ягодник) -
// в econ-rules.js: там жители, работы и грузы.

// Дальние земли (бывшие святыни и Отмель): без логов, подъём дороже. Ближние земли с логовом - как были (решение 22:06,
// пункт 3: ближние поднимать после прогона, иначе ломается первый день - старт 16 веры считан на 1)
// sacred - Мыс Древа (направление "Дух", sacred.js): дальняя земля, подъём тоже 4
export const FAR_LANDS = ['stones', 'tree', 'spring', 'shoal', 'sacred'];
export const LAND_COST = { near: 1, far: 4 };   // взял пока, проба
export const isFar = (key) => FAR_LANDS.includes(key);
export const landCost = (key) => (isFar(key) ? LAND_COST.far : LAND_COST.near);

// ---------------------------------------------------------------- полуциферблат (решение 22:06, пункт 7)
// Полукруг вверху по центру, как часы в Warcraft 3: дуга слева направо - день (150 с), закат (20 с), ночь (100 с).
// Стрелка - солнце днём и на закате, луна ночью; насечка колокола на 150-й секунде. Цифр нет, только показ.
// Углы - в долях полукруга: 0 - левый край (рассвет), 1 - правый (конец ночи, следующий рассвет).
export const DIAL = { dayS: 150, duskS: 20, nightS: 100 };
export const dialTotal = (D = DIAL) => D.dayS + D.duskS + D.nightS;
// где на дуге секунда суток: 0..1
export const dialAt = (t, D = DIAL) => Math.max(0, Math.min(1, t / dialTotal(D)));
// границы частей дуги (доли): конец дня = колокол, конец заката = ворота закрыты
export const dialMarks = (D = DIAL) => ({ bell: D.dayS / dialTotal(D), dusk: (D.dayS + D.duskS) / dialTotal(D) });
// что рисовать стрелкой: солнце (день и закат) или луна (ночь); k - доля пути по дуге
export function dialHand(t, D = DIAL) {
  const k = dialAt(t, D), m = dialMarks(D);
  return { k, sun: k < m.dusk, part: k < m.bell ? 'day' : k < m.dusk ? 'dusk' : 'night' };
}
// точка на полукруге: k 0..1 слева направо по верхней дуге; cx, cy - центр, r - радиус (экранные координаты, y вниз)
export function dialPoint(k, cx, cy, r) { const a = Math.PI * (1 - k); return { x: +(cx + Math.cos(a) * r).toFixed(2), y: +(cy - Math.sin(a) * r).toFixed(2) }; }
