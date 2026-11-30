// Полуциферблат дня и ночи (поправка 3.6, решение Лёши 22:06, пункт 7): вверху по центру, как часы в Warcraft 3.
// Дерево и бронза в стиле интерфейса. Дуга слева направо: светлая - день (150 с), рыжая - закат (20 с), тёмная - ночь (100 с).
// Стрелка - солнце днём и на закате, луна ночью; бронзовая насечка - колокол на 150-й секунде. Цифр нет, нажатий нет:
// игрок сам видит, сколько осталось до колокола, и решает, успеет ли житель. Правила дуги - locs-rules.js (проверки - locs.test.mjs).
import { dialHand, dialMarks, dialPoint } from './locs-rules.js';

const W = 132, H = 70, CX = 66, CY = 64, R_BAND = 47, BAND = 13, R_HAND = 49;
// дуга полосы от доли a до доли b (0 - левый край, 1 - правый): толстая линия по радиусу R_BAND
const arc = (a, b, r = R_BAND) => { const p = dialPoint(a, CX, CY, r), q = dialPoint(b, CX, CY, r); return `M${p.x} ${p.y}A${r} ${r} 0 0 1 ${q.x} ${q.y}`; };

// idp - приставка id градиентов (П6, тест руками 5: второй циферблат на заставке - id не должны совпадать с игровым)
export function createDial(parent = document.body, idp = 'dl') {
  const m = dialMarks(), bell0 = dialPoint(m.bell, CX, CY, R_BAND - BAND / 2 - 2), bell1 = dialPoint(m.bell, CX, CY, R_BAND + BAND / 2 + 2);
  const el = document.createElement('div'); el.className = 'hud dial'; el.setAttribute('role', 'img'); el.setAttribute('aria-label', '시간대: 낮');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">
  <defs>
    <linearGradient id="dl-wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6b4528"/><stop offset="1" stop-color="#3d2716"/></linearGradient>
    <linearGradient id="dl-bronze" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f0c879"/><stop offset=".45" stop-color="#b9823a"/><stop offset="1" stop-color="#6e4a1e"/></linearGradient>
    <radialGradient id="dl-sun"><stop offset="0" stop-color="#fff6cf"/><stop offset=".6" stop-color="#f6c24a"/><stop offset="1" stop-color="#c47a1c"/></radialGradient>
    <radialGradient id="dl-moon"><stop offset="0" stop-color="#f4f1e4"/><stop offset="1" stop-color="#b8bcc8"/></radialGradient>
  </defs>
  <path d="M${CX - 62} ${CY}A62 62 0 0 1 ${CX + 62} ${CY}Z" fill="url(#dl-wood)" stroke="url(#dl-bronze)" stroke-width="3.2" stroke-linejoin="round"/>
  <path d="M${CX - 55} ${CY - 6}Q${CX} ${CY - 13} ${CX + 55} ${CY - 6}M${CX - 40} ${CY - 30}Q${CX} ${CY - 36} ${CX + 40} ${CY - 30}" fill="none" stroke="#2b1b0f" stroke-opacity=".35" stroke-width="1"/>
  <path d="${arc(0, m.bell)}" fill="none" stroke="#e9c97a" stroke-width="${BAND}"/>
  <path d="${arc(m.bell, m.dusk)}" fill="none" stroke="#d46a2e" stroke-width="${BAND}"/>
  <path d="${arc(m.dusk, 1)}" fill="none" stroke="#25304f" stroke-width="${BAND}"/>
  <path d="${arc(0, 1, R_BAND - BAND / 2)}" fill="none" stroke="#2b1b0f" stroke-opacity=".55" stroke-width="1.2"/>
  <path d="${arc(0, 1, R_BAND + BAND / 2)}" fill="none" stroke="#2b1b0f" stroke-opacity=".55" stroke-width="1.2"/>
  <path d="M${bell0.x} ${bell0.y}L${bell1.x} ${bell1.y}" stroke="url(#dl-bronze)" stroke-width="3" stroke-linecap="round"/>
  <g class="dl-hand">
    <path d="M${CX} ${CY}L${CX - R_HAND + 9} ${CY}" stroke="url(#dl-bronze)" stroke-width="2.6" stroke-linecap="round"/>
    <g class="dl-sun"><g stroke="#f6c24a" stroke-width="1.6" stroke-linecap="round">${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => { const r = Math.PI * a / 180; return `<path d="M${(CX - R_HAND + Math.cos(r) * 8.5).toFixed(2)} ${(CY + Math.sin(r) * 8.5).toFixed(2)}L${(CX - R_HAND + Math.cos(r) * 11).toFixed(2)} ${(CY + Math.sin(r) * 11).toFixed(2)}"/>`; }).join('')}</g><circle cx="${CX - R_HAND}" cy="${CY}" r="6.5" fill="url(#dl-sun)" stroke="#8a5a1c" stroke-width=".8"/></g>
    <g class="dl-moon" style="display:none"><circle cx="${CX - R_HAND}" cy="${CY}" r="6.5" fill="url(#dl-moon)" stroke="#6f7486" stroke-width=".8"/><circle cx="${CX - R_HAND + 3}" cy="${CY - 2}" r="5.4" fill="#25304f"/></g>
  </g>
  <circle cx="${CX}" cy="${CY}" r="5" fill="url(#dl-bronze)" stroke="#4a3014" stroke-width="1"/>
</svg>`;
  if (idp !== 'dl') el.innerHTML = el.innerHTML.replaceAll('id="dl-', 'id="' + idp + '-').replaceAll('url(#dl-', 'url(#' + idp + '-');
  parent.appendChild(el);
  const hand = el.querySelector('.dl-hand'), sun = el.querySelector('.dl-sun'), moon = el.querySelector('.dl-moon');
  let lastA = -1, lastPart = '', lastSun = true;
  const LABEL = { day: '낮', dusk: '해질녘, 곧 문이 닫힙니다', night: '밤' };
  return {
    el,
    // t - секунда суток (0..270); поворачиваем только при заметном сдвиге
    update(t) {
      const h = dialHand(t), a = +(h.k * 180).toFixed(1);   // 0 - стрелка влево, 180 - вправо (по верхней дуге)
      if (a !== lastA) { lastA = a; hand.setAttribute('transform', `rotate(${a} ${CX} ${CY})`); }
      if (h.sun !== lastSun) { lastSun = h.sun; sun.style.display = h.sun ? '' : 'none'; moon.style.display = h.sun ? 'none' : ''; }
      if (h.part !== lastPart) { lastPart = h.part; el.setAttribute('aria-label', '시간대: ' + LABEL[h.part]); el.dataset.part = h.part; }
    },
  };
}
