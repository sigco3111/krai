// Модели и клипы Mixamo и их текстуры - внутри файла игры (index.html), а не отдельными файлами по прямой ссылке:
// условие Mixamo для заявки GamesUp42. Сборка (build.mjs, загрузчик base64 для .glb и .jpg) кладёт байты файлов
// строками base64 прямо в код; assets.js отдаёт их по тем же путям, что и раньше, без сетевых запросов.
// Подключает только main.js (игра). lab-*.html этот модуль не берут и грузят файлы из assets/ как раньше.
// Должен идти в main.js первым импортом своих модулей: people.js просит жителя (loadRig) уже при загрузке модуля.
import { embed } from './assets.js';
// клипы - ужатые копии для игры (tools/slim-anims.mjs: только клипы, что играет игра, ключи прорежены заново); lab-*.html берут полные
import villager from '../../assets/anim/villager.game.glb';
import chudik from '../../assets/anim/chudik.game.glb';
import chudikTex from '../../assets/chudik2/chudik.jpg';
import blue from '../../assets/peasant/blue.jpg';
import brown from '../../assets/peasant/brown.jpg';
import green from '../../assets/peasant/green.jpg';
import yellow from '../../assets/peasant/yellow.jpg';

embed('anim/villager.glb', villager);
embed('anim/chudik.glb', chudik);
embed('chudik2/chudik.jpg', chudikTex);
embed('peasant/blue.jpg', blue);
embed('peasant/brown.jpg', brown);
embed('peasant/green.jpg', green);
embed('peasant/yellow.jpg', yellow);
