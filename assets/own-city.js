/* «Свой город» — нейросеть строит черновик маршрута из выбранного города.
   Блок заметный, на главной. Модель возвращает покрытые поля (если поля нет —
   null, а не выдумка), кнопка «Показать на карте» ставит город по координатам.

   Ограничение, о котором говорим прямо: это черновик. Цены и расписание
   модель не проверяет — их сверяет человек перед публикацией. */
(function (global) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function rub(n) {
    var v = Number(n);
    if (!isFinite(v) || v <= 0) return null;
    return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009') + '\u00A0₽';
  }

  var SYSTEM = [
    'Ты — помощник сайта с маршрутами поездок. Пользователь называет город, откуда он едет',
    '(город отправления), и город, куда хочет поехать.',
    'Твоя задача — предложить честный черновик маршрута на 1 день.',
    'Правила:',
    '1) Отвечай ТОЛЬКО валидным JSON, без markdown и пояснений.',
    '2) Если про город или место ты не знаешь — ставь null. Не выдумывай названия, адреса и цены.',
    '3) Цены указывай только как ориентир, если уверен; иначе null.',
    '4) Время в пути — реальная оценка по железной дороге или автобусу, в минутах, ДО города, не считая дороги по городу.',
    '5) Координаты центра города — десятичные градусы, если знаешь; иначе null.',
    '6) Если дорога в одну сторону дольше 6 часов, это НЕ поездка на один день. Всё равно верни JSON,',
    '   но в travelMinutes поставь настоящее время, а в honest прямо напиши: «одним днём не успеть, нужна ночёвка»',
    '   и предложи план на два дня.',
    '7) Не придумывай номера поездов, названия музеев и кафе, если не уверен. Лучше назвать только то, что точно есть.',
    '8) Время работы: если не знаешь точно — пиши «уточните», а не «музей открыт до 20:00».',
    'Формат:',
    '{"city":"название как попросили","region":"область/регион или null",',
    '"travelMinutes":число_или_null,"travelNote":"поезд/автобус, коротко, или null",',
    '"priceFrom":число_в_рублях_или_null,"dayCost":число_в_рублях_или_null,',
    '"coords":"долгота,широта или null",',
    '"spots":[{"name":"место","note":"1 предложение, зачем оно","time":"во сколько, ЧЧ:ММ или null"}],',
    '"plan":["08:00 выехали","..."],"honest":"чего ты не знаешь или в чём не уверен"}',
    'spots: 5–7 штук, plan: 5–8 пунктов.'
  ].join('\n');

  function buildPrompt(from, to) {
    return 'Город отправления: ' + from + '. Куда едет: ' + to +
      '. Сделай черновик маршрута на один день. JSON по формату.';
  }

  function normalize(obj) {
    if (!obj || typeof obj !== 'object') return null;
    var spots = Array.isArray(obj.spots) ? obj.spots.filter(function (s) {
      return s && typeof s.name === 'string' && s.name.trim();
    }).slice(0, 8).map(function (s) {
      return {
        name: String(s.name).trim(),
        note: s.note ? String(s.note).trim() : '',
        time: /^\d{1,2}:\d{2}$/.test(String(s.time || '')) ? String(s.time) : ''
      };
    }) : [];
    var plan = Array.isArray(obj.plan) ? obj.plan.filter(function (p) {
      return typeof p === 'string' && p.trim();
    }).slice(0, 10) : [];
    var coords = null;
    if (typeof obj.coords === 'string') {
      var m = obj.coords.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
      if (m) coords = m[1] + ',' + m[2];
    }
    var tm = Number(obj.travelMinutes);
    return {
      city: obj.city ? String(obj.city).trim() : '',
      region: obj.region ? String(obj.region).trim() : '',
      travelMinutes: isFinite(tm) && tm > 0 ? Math.round(tm) : null,
      travelNote: obj.travelNote ? String(obj.travelNote).trim() : '',
      priceFrom: Number(obj.priceFrom) > 0 ? Math.round(Number(obj.priceFrom)) : null,
      dayCost: Number(obj.dayCost) > 0 ? Math.round(Number(obj.dayCost)) : null,
      coords: coords,
      spots: spots,
      plan: plan,
      honest: obj.honest ? String(obj.honest).trim() : ''
    };
  }

  function parseLoose(text) {
    var direct = null;
    try { direct = JSON.parse(text); } catch (e) { /* доразберём ниже */ }
    if (direct) return direct;
    var a = String(text).indexOf('{'), b = String(text).lastIndexOf('}');
    if (a >= 0 && b > a) {
      try { return JSON.parse(String(text).slice(a, b + 1)); } catch (e2) { return null; }
    }
    return null;
  }

  function html() {
    return '<section class="block no-print" id="ownCity">' +
      '<div class="oc-head">' +
      '<span class="oc-badge">нейросеть</span>' +
      '<h2>Свой город — нет в списке?</h2>' +
      '<p class="oc-lead">Напишите город, куда хотите поехать, — модель предложит черновик маршрута на день: что успеете, сколько ехать, где поесть. Если чего-то не знает, скажет прямо.</p>' +
      '</div>' +
      '<form id="ocForm" class="oc-form" autocomplete="off">' +
      '<label class="oc-field"><span>Откуда</span><input id="ocFrom" type="text" maxlength="60" value="Москва" readonly aria-readonly="true"></label>' +
      '<label class="oc-field"><span>Куда хотите поехать</span><input id="ocTo" type="text" maxlength="60" placeholder="Например: Псков, Коломна, Рыбинск" required></label>' +
      '<button class="btn" type="submit">Предложить маршрут</button>' +
      '</form>' +
      '<div class="oc-chips" id="ocChips" aria-label="Примеры городов">' +
      '<button type="button" class="chip" data-city="Псков">Псков</button>' +
      '<button type="button" class="chip" data-city="Коломна">Коломна</button>' +
      '<button type="button" class="chip" data-city="Рыбинск">Рыбинск</button>' +
      '<button type="button" class="chip" data-city="Великий Новгород">Великий Новгород</button>' +
      '<button type="button" class="chip" data-city="Смоленск">Смоленск</button>' +
      '</div>' +
      '<div id="ocOut" class="oc-out" hidden aria-live="polite"></div>' +
      '<p class="oc-hint" id="ocHint">Черновик, а не готовый маршрут: цены и время модель не проверяет по расписаниям. Проверенные маршруты — в списке городов выше.</p>' +
      '</section>';
  }

  function setFrom(dep) {
    var f = document.getElementById('ocFrom');
    if (f) f.value = dep === 'spb' ? 'Санкт-Петербург' : 'Москва';
    var hint = document.getElementById('ocHint');
    if (hint) {
      hint.textContent = dep === 'spb'
        ? 'Черновик из Петербурга: расстояния и поезда модель оценивает сама, по расписанию не сверяет. Проверенные маршруты выше — из Москвы.'
        : 'Черновик, а не готовый маршрут: цены и время модель не проверяет по расписаниям. Проверенные маршруты — в списке городов выше.';
    }
  }

  // Проверка ответа модели перед показом. Модель может сама написать
  // «в пути 24 часа» и всё равно выдать «маршрут на один день» — так делать
  // нельзя, это не маршрут, а двое суток в поезде.
  var MAX_ONE_DAY_MIN = 420; // 7 часов в одну сторону — уже не однодневная поездка

  // Если модель сама предложила ночёвку, ругать её «не хватает ночёвки»
  // неправильно: надо сказать, что это честно двухдневный вариант.
  // Но «План на два дня» при дороге 5 часов — сомнительно: чаще это
  // перестраховка модели, а не необходимость. Меняем заголовок только
  // когда дорога действительно не для одного дня.
  function saysTwoDays(data) {
    var all = [data.honest || '', (data.plan || []).join(' '), data.travelNote || ''].join(' ');
    return /ночёвк|ночевк|два дня|2 дня|на два дня|день 2|день второй/i.test(all);
  }

  function honestyWarning(data) {
    var tm = Number(data.travelMinutes);
    if (!tm) return '';
    if (tm >= MAX_ONE_DAY_MIN) {
      var h = Math.round(tm / 60);
      if (saysTwoDays(data)) {
        return 'Дорога в одну сторону — около ' + h + ' ч. Это не поездка на один день, ' +
          'и модель честно предлагает ночёвку. План ниже — на два дня, а не расписание одного дня.';
      }
      return 'Дорога в одну сторону — около ' + h + ' ч. Одним днём так не съездить: ' +
        'вы проведёте в поезде больше времени, чем в городе. Нужна ночёвка.';
    }
    return '';
  }

  function render(out, data) {
    var facts = [];
    if (data.travelMinutes) {
      var h = Math.floor(data.travelMinutes / 60), m = data.travelMinutes % 60;
      facts.push({ k: 'в пути', v: h ? h + ' ч' + (m ? ' ' + m + ' мин' : '') : m + ' мин' });
    }
    var p = rub(data.priceFrom);
    if (p) facts.push({ k: 'билет от', v: p });
    var d = rub(data.dayCost);
    if (d) facts.push({ k: 'день', v: d });

    var warn = honestyWarning(data);
    // «План дня» при ночёвке — неправда: это уже два дня. Но только когда
    // дорога сама по себе не однодневная — иначе это перестраховка модели.
    var planTitle = (Number(data.travelMinutes) >= MAX_ONE_DAY_MIN && saysTwoDays(data))
      ? 'План на два дня' : 'План дня';
    if (warn) out.className = 'oc-out warn';
    else out.className = 'oc-out ok';

    var spots = data.spots.length
      ? '<ol class="oc-spots">' + data.spots.map(function (s) {
          return '<li>' + (s.time ? '<b class="oc-time">' + esc(s.time) + '</b>' : '') +
            '<span class="oc-name">' + esc(s.name) + '</span>' +
            (s.note ? '<span class="oc-note">' + esc(s.note) + '</span>' : '') + '</li>';
        }).join('') + '</ol>'
      : '<p class="oc-empty">Модель не назвала конкретных мест по этому городу — это честнее выдуманных.</p>';

    var plan = data.plan.length
      ? '<div class="oc-plan">' + data.plan.map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('') + '</div>'
      : '';

    out.hidden = false;
    out.innerHTML =
      (warn ? '<p class="oc-warn">' + esc(warn) + '</p>' : '') +
      '<div class="oc-result-head">' +
      '<h3>' + esc(data.city || 'Город') + '</h3>' +
      (data.region ? '<span class="oc-region">' + esc(data.region) + '</span>' : '') +
      '</div>' +
      (facts.length ? '<div class="oc-facts">' + facts.map(function (f) {
        return '<div class="oc-fact"><b>' + esc(f.v) + '</b><span>' + esc(f.k) + '</span></div>';
      }).join('') + '</div>' : '') +
      (!p && !d
        ? '<p class="oc-way">Цену модель не назвала — не буду выдумывать. Смотрите билеты в tutu по ссылке ниже.</p>'
        : '') +
      (data.travelNote ? '<p class="oc-way">' + esc(data.travelNote) + '</p>' : '') +
      '<h4  class="oc-h4">Что успеете</h4>' + spots +
      (plan ? '<h4 class="oc-h4">' + planTitle + '</h4>' + plan : '') +
      (data.coords
        ? '<div class="oc-map-wrap"><img class="oc-map" loading="lazy" width="650" height="320" alt="Карта: ' + esc(data.city) + '"' +
          ' src="https://static-maps.yandex.ru/1.x/?ll=' + encodeURIComponent(data.coords) + '&z=11&size=650,320&l=map&pt=' +
          encodeURIComponent(data.coords) + ',pm2gnm"></div>'
        : '') +
      '<div class="oc-actions">' +
      (data.coords ? '<button type="button" class="btn ghost" id="ocMapBtn" data-coords="' + esc(data.coords) + '" data-city="' + esc(data.city) + '">Показать на карте</button>' : '') +
      '<button type="button" class="btn" id="ocExact">Точный план на дату</button>' +
      '<button type="button" class="btn ghost" id="ocAgain">Другой город</button>' +
      '</div>' +
      (data.honest ? '<p class="oc-honest"><b>Честно:</b> ' + esc(data.honest) + '</p>' : '') +
      '<p class="oc-src" id="ocSrc"></p>';
  }

  function bind(container) {
    var form = container.querySelector('#ocForm');
    var to = container.querySelector('#ocTo');
    var from = container.querySelector('#ocFrom');
    var out = container.querySelector('#ocOut');
    var src = null;
    if (!form) return;

    container.querySelectorAll('#ocChips .chip').forEach(function (b) {
      b.addEventListener('click', function () {
        to.value = b.dataset.city;
        to.focus();
      });
    });

    out.addEventListener('click', function (e) {
      var mapBtn = e.target.closest ? e.target.closest('#ocMapBtn') : null;
      if (mapBtn) {
        var coords = mapBtn.dataset.coords;
        var city = mapBtn.dataset.city || '';
        window.open('https://yandex.ru/maps/?ll=' + encodeURIComponent(coords) + '&z=11' +
          (city ? '&text=' + encodeURIComponent(city) : ''), '_blank', 'noopener');
        return;
      }
      var exact = e.target.closest ? e.target.closest('#ocExact') : null;
      if (exact) {
        // Точный план строит отдельный блок: у модели расписание приблизительное,
        // а тут — реальные рейсы на дату. Прокручиваем и подставляем город.
        var tb = document.getElementById('tripBuild');
        var tbTo = document.getElementById('tbTo');
        if (tb && tbTo) {
          var want = out.querySelector('.oc-result-head h3');
          var name = want ? want.textContent.trim() : '';
          var hit = false;
          for (var i = 0; i < tbTo.options.length; i++) {
            if (tbTo.options[i].text === name) { tbTo.selectedIndex = i; hit = true; break; }
          }
          tb.scrollIntoView({ behavior: 'smooth', block: 'start' });
          var hint = document.getElementById('tbHint');
          if (hint) {
            hint.textContent = hit
              ? 'Выбрал ' + name + ' из ответа модели. Ниже — реальные рейсы на дату, а не оценка.'
              : name + ' нет в собранных расписаниях. Модель дала черновик по памяти; точных поездов и цен у меня для этого города нет, и я не буду их придумывать.';
          }
        }
        return;
      }
      if (e.target.id === 'ocAgain') {
        out.hidden = true;
        to.value = '';
        to.focus();
      }
    });

    function show(msg, kind) {
      out.hidden = false;
      out.className = 'oc-out ' + (kind || '');
      out.innerHTML = '<p>' + esc(msg) + '</p>';
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var city = to.value.trim();
      if (!city) return;
      if (!global.TripsLlm) { show('Клиент модели не загрузился. Обновите страницу.', 'err'); return; }

      var btn = form.querySelector('button[type="submit"]');
      var prev = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Думаю…';
      show('Модель собирает черновик. Бесплатный канал отвечает за 5–20 секунд.', 'wait');

      global.TripsLlm.ask([
        { role: 'system', content: SYSTEM },
        { role: 'user', content: buildPrompt(from.value.trim() || 'Москва', city) }
      ], { json: true, maxTokens: 1200, temperature: 0.5 })
        .then(function (res) {
          var obj = parseLoose(res.text);
          var data = normalize(obj);
          if (!data) {
            show('Модель ответила не по формату. Попробуйте ещё раз или назовите город иначе.', 'err');
            return;
          }
          if (!data.spots.length && !data.plan.length) {
            show('Модель не знает этот город настолько, чтобы предложить маршрут. Это честный ответ: лучше так, чем выдуманные места.', 'err');
            return;
          }
          render(out, data);
          src = out.querySelector('#ocSrc');
          if (src) src.textContent = 'Ответила ' + res.engine + (res.cached ? ' · из кэша' : '') + '. Черновик, не проверенный маршрут.';
        })
        .catch(function (err) {
          var msg = err.message || 'Модель недоступна.';
          if (err.status === 429) msg = 'Слишком много запросов. Попробуйте через минуту.';
          show(msg, 'err');
        })
        .finally(function () {
          btn.disabled = false;
          btn.textContent = prev;
        });
    });
  }

  global.TripsOwnCity = { html: html, bind: bind, setFrom: setFrom };
})(window);
