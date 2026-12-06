/* Блок «Собрать поездку»: откуда, куда, дата, время выезда.
   Берёт реальное расписание из data/schedule и строит план по часам.

   Честность:
   - если на дату нет рейсов — говорим прямо, а не подставляем чужое;
   - часы музеев, которых не знаем, помечаем «уточните»;
   - ссылки на билеты ведут в tutu на конкретный рейс;
   - карта строится из реальных координат, а если их нет — карты просто нет. */
(function (global) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function rub(n) {
    var v = Number(n);
    if (!isFinite(v) || v <= 0) return '';
    return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009') + '\u00A0₽';
  }

  // Внешние сервисы: билеты, гостиницы. Ссылки — на поиск с датой и городом.
  function serviceLinks(cityName, date, citySlug) {
    var d = date ? date.split('-').reverse().join('.') : '';
    var q = encodeURIComponent(cityName);
    return {
      hotels: 'https://travel.yandex.ru/hotels/?text=' + q + (d ? '&checkinDate=' + date + '&checkoutDate=' + date : ''),
      hotels2: 'https://www.tutu.ru/hotel/search/?city=' + q + (d ? '&date=' + d : ''),
      tickets: 'https://www.tutu.ru/poezda/',
      afisha: 'https://afisha.yandex.ru/' + encodeURIComponent(citySlug || '') + '?date=' + date
    };
  }

  function todayISO() {
    return new Date().toISOString().slice(0, 10);
  }

  function fmtDateRu(iso) {
    var months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
    var d = new Date(iso + 'T12:00:00');
    var days = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
    return d.getDate() + ' ' + months[d.getMonth()] + ', ' + days[d.getDay()];
  }

  var TYPE = {
    transport: 'дорога', place: 'место', food: 'еда', walk: 'прогулка', note: 'важно'
  };

  function html(opts) {
    opts = opts || {};
    var t = todayISO();
    var defaultTo = opts.to || '';
    var defaultFrom = opts.from || 'msk';
    return '<section class="block no-print" id="tripBuild">' +
      '<h2>Собрать поездку на дату</h2>' +
      '<p class="section-lead">Выберите день и время выезда — соберу план по часам по настоящему расписанию: какой поезд, во сколько приезд, что успеете и когда обратный. Время работы музеев проверяйте на их сайтах: по датам оно меняется.</p>' +
      '<form id="tbForm" class="tb-form" autocomplete="off">' +
      '<label class="tb-field"><span>Откуда</span>' +
      '<select id="tbFrom">' +
      '<option value="msk"' + (defaultFrom === 'msk' ? ' selected' : '') + '>Москва</option>' +
      '<option value="spb"' + (defaultFrom === 'spb' ? ' selected' : '') + '>Санкт-Петербург</option>' +
      '</select></label>' +
      '<label class="tb-field"><span>Куда</span>' +
      '<select id="tbTo" data-default="' + esc(defaultTo) + '"></select></label>' +
      '<label class="tb-field"><span>Дата поездки</span>' +
      '<input id="tbDate" type="date" min="' + t + '" value="' + t + '" required></label>' +
      '<label class="tb-field"><span>Выезд</span>' +
      '<select id="tbTime">' +
      '<option value="morning">Утром, с ночёвкой обратно в тот же день</option>' +
      '<option value="any">Любое время, подберите сами</option>' +
      '</select></label>' +
      '<button class="btn" type="submit">Собрать план</button>' +
      '</form>' +
      '<div id="tbOut" class="tb-out" hidden aria-live="polite"></div>' +
      '<p class="tb-hint" id="tbHint">План строится по рейсам tutu.ru на выбранную дату. Это помощник, а не билетная касса: перед поездкой сверьтесь с расписанием на вокзале.</p>' +
      '</section>';
  }

  function setOptions(cities) {
    var sel = document.getElementById('tbTo');
    if (!sel) return;
    var opts = [];
    for (var k in cities) {
      if (!Object.prototype.hasOwnProperty.call(cities, k)) continue;
      opts.push('<option value="' + esc(k) + '">' + esc(cities[k].name || cities[k].cityName || k) + '</option>');
    }
    sel.innerHTML = opts.join('');
    var want = sel.getAttribute('data-default');
    if (want) {
      for (var i = 0; i < sel.options.length; i++) {
        if (sel.options[i].value === want) { sel.selectedIndex = i; break; }
      }
    }
  }

  // Загрузка собранного расписания. Туда и обратно — разные файлы:
  // `msk-tula.json` (Москва → Тула) и `tula-msk.json` (Тула → Москва).
  function loadSchedule(from, to) {
    function get(name) {
      return fetch('data/schedule/' + name + '.json', { cache: 'no-cache' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; });
    }
    return Promise.all([get(from + '-' + to), get(to + '-' + from)]).then(function (pair) {
      var out = pair[0];
      if (!out) throw new Error('нет расписания «' + from + ' → ' + to + '»');
      return { out: out, back: pair[1] };
    });
  }

  // Пешеходный маршрут по Яндекс.Картам: список точек через ~, режим пешком (pd).
  function routeUrl(steps, place) {
    var pts = [];
    for (var i = 0; i < steps.length; i++) {
      var s = steps[i];
      if (s.type !== 'place') continue;
      var spot = findSpot(place, s.title);
      if (spot && spot.lat && spot.lon) pts.push(spot.lon + ',' + spot.lat);
    }
    if (pts.length < 2) return null;
    // rtext: первая точка без префикса, остальные через ~; rtt=pd — пешком.
    return 'https://yandex.ru/maps/?rtext=' + pts.join('~') + '&rtt=pd';
  }

  function findSpot(place, title) {
    var spots = (place && place.spots) || [];
    for (var i = 0; i < spots.length; i++) {
      if (spots[i].name === title) return spots[i];
    }
    return null;
  }

  function staticMap(steps, place) {
    var pts = [];
    for (var i = 0; i < steps.length; i++) {
      if (steps[i].type !== 'place') continue;
      var s = findSpot(place, steps[i].title);
      if (s && s.lat && s.lon) pts.push(s);
    }
    if (pts.length < 1) return null;
    var lats = pts.map(function (p) { return p.lat; });
    var lons = pts.map(function (p) { return p.lon; });
    var cLat = (Math.min.apply(null, lats) + Math.max.apply(null, lats)) / 2;
    var cLon = (Math.min.apply(null, lons) + Math.max.apply(null, lons)) / 2;
    var pt = pts.map(function (p) { return 'pt=' + p.lon + ',' + p.lat + ',pm2gnm'; }).join('&');
    return 'https://static-maps.yandex.ru/1.x/?ll=' + cLon + ',' + cLat + '&z=13&size=650,340&l=map&' + pt;
  }

  // Ссылка на билеты: tutu отдаёт seatsUrl на конкретный рейс, но без даты.
  // Добавляем дату параметром — так касса открывается уже на нужный день.
  function ticketUrl(seatsUrl, date) {
    if (!seatsUrl) return null;
    if (!date) return seatsUrl;
    var sep = seatsUrl.indexOf('?') >= 0 ? '&' : '?';
    return seatsUrl + sep + 'date=' + encodeURIComponent(date);
  }

  function stepRow(s, date) {
    var price = s.price > 0 ? rub(s.price) : 'бесплатно';
    var dur = s.duration > 0
      ? (Math.floor(s.duration / 60) ? Math.floor(s.duration / 60) + ' ч ' : '') + (s.duration % 60 ? (s.duration % 60) + ' мин' : '')
      : '';
    return '<div class="tb-step" data-type="' + esc(s.type) + '">' +
      '<div class="tb-time">' + esc(s.time) + '</div>' +
      '<div class="tb-main">' +
      '<div class="tb-top"><span class="tb-type">' + esc(TYPE[s.type] || s.type) + '</span>' +
      '<b>' + esc(s.title) + '</b></div>' +
      '<p>' + esc(s.note) + '</p>' +
      '<div class="tb-meta">' +
      (dur ? '<span>' + esc(dur) + '</span>' : '') +
      '<span>' + esc(price) + '</span>' +
      (s.link ? '<a href="' + esc(ticketUrl(s.link, date)) + '" target="_blank" rel="noopener">Билет на tutu →</a>' : '') +
      '</div></div></div>';
  }

  function render(out, pack) {
    var plan = pack.plan, place = pack.place, sched = pack.schedule, date = pack.date;
    var mapLink = routeUrl(plan.steps, place);
    var mapImg = staticMap(plan.steps, place);

    var head = '<div class="tb-head">' +
      '<h3>' + esc(place.cityName || pack.toName) + ' · ' + esc(fmtDateRu(date)) + '</h3>' +
      (plan.viable ? '<span class="tb-total">День от ' + rub(plan.total) + '</span>' : '') +
      '</div>';

    if (!plan.viable) {
      out.hidden = false;
      out.className = 'tb-out warn';
      out.innerHTML = head + '<p>' + esc(plan.reason || 'На эту дату рейс не подходит для однодневной поездки.') + '</p>' +
        '<p class="tb-note">Выберите другую дату или город.</p>';
      return;
    }

    out.hidden = false;
    out.className = 'tb-out ok';
    var links = serviceLinks(place.cityName || pack.toName, date, pack.toSlug);
    out.innerHTML = head +
      '<div class="tb-steps">' + plan.steps.map(function (s) { return stepRow(s, date); }).join('') + '</div>' +
      (mapImg ? '<div class="tb-map"><a href="' + esc(mapLink || '#') + '" target="_blank" rel="noopener">' +
        '<img src="' + esc(mapImg) + '" width="650" height="340" alt="Карта точек: ' + esc(place.cityName) + '" loading="lazy">' +
        '</a><p class="tb-map-cap">Клик — пеший маршрут по точкам в Яндекс.Картах' +
        (mapLink ? '' : ' (недостаточно координат, ссылка недоступна)') + '.</p></div>' : '') +
      '<div class="tb-links">' +
      '<a href="' + esc(links.hotels) + '" target="_blank" rel="noopener">Гостиница на ' + esc(fmtDateRu(date)) + ' →</a>' +
      '<a href="' + esc(links.hotels2) + '" target="_blank" rel="noopener">Отели на tutu →</a>' +
      '<a href="' + esc(links.afisha) + '" target="_blank" rel="noopener">События в городе →</a>' +
      '</div>' +
      '<p class="tb-src">Расписание: tutu.ru, собрано ' + esc(sched.collected) + '. Поездов туда: ' +
      esc((sched.trains || []).filter(function (t) { return (t.dates || []).indexOf(date) >= 0; }).length) +
      (pack.back ? ', обратно: ' + esc((pack.back.trains || []).filter(function (t) { return (t.dates || []).indexOf(date) >= 0; }).length) : '') +
      '. Обратный рейс — из отдельного расписания «' + esc(pack.toName || sched.to) + ' → ' +
      esc(sched.from === 'spb' ? 'Петербург' : 'Москва') + '». Часы музеев не проверял — уточните на сайтах.</p>';
  }

  function bind(root) {
    var form = root.querySelector('#tbForm');
    if (!form) return;

    var state = { schedule: null, key: null };

    fetch('data/places.json', { cache: 'no-cache' })
      .then(function (r) { return r.ok ? r.json() : { cities: {} }; })
      .then(function (j) { setOptions((j && j.cities) || {}); })
      .catch(function () { /* без списка останется пустой селект */ });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var from = document.getElementById('tbFrom').value;
      var to = document.getElementById('tbTo').value;
      var date = document.getElementById('tbDate').value;
      var mode = document.getElementById('tbTime').value;
      var out = document.getElementById('tbOut');
      var btn = form.querySelector('button[type="submit"]');

      if (!to) { out.hidden = false; out.className = 'tb-out err'; out.textContent = 'Выберите город.'; return; }
      if (!date) { out.hidden = false; out.className = 'tb-out err'; out.textContent = 'Выберите дату.'; return; }

      btn.disabled = true;
      btn.textContent = 'Собираю…';
      out.hidden = false;
      out.className = 'tb-out wait';
      out.textContent = 'Беру расписание на ' + fmtDateRu(date) + ' и считаю время…';

      var key = from + '-' + to;
      var load = state.key === key && state.schedule
        ? Promise.resolve(state.schedule)
        : loadSchedule(from, to).then(function (pair) {
            state.key = key;
            state.schedule = pair;
            // Границы собранных данных — прямо в поле выбора, чтобы не ловить «рейсов нет» на пустом месте.
            var inp = document.getElementById('tbDate');
            if (inp && pair.out.dateMin && pair.out.dateMax) {
              inp.min = pair.out.dateMin;
              inp.max = pair.out.dateMax;
              var hint = document.getElementById('tbHint');
              if (hint) {
                hint.textContent = 'Расписание собрано на ' + fmtDateRu(pair.out.dateMin) + ' — ' + fmtDateRu(pair.out.dateMax) +
                  (pair.back ? '' : '. Обратных рейсов в собранных данных нет — поездка может оказаться невозможной.') +
                  '. Выберите день из этого промежутка.';
              }
            }
            return pair;
          });

      Promise.all([
        load,
        fetch('data/places.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).catch(function () { return { cities: {} }; })
      ]).then(function (res) {
        var pair = res[0];
        var sched = pair.out;
        var back = pair.back;
        var cities = (res[1] && res[1].cities) || {};
        var place = cities[to] || { cityName: sched.to, spots: [] };

        var trains = (sched.trains || []).filter(function (t) { return (t.dates || []).indexOf(date) >= 0; });

        // Дата вне собранного диапазона — это не «рейсов нет», это «мы её не собирали».
        var min = sched.dateMin, max = sched.dateMax;
        var outside = min && max && (date < min || date > max);

        if (!trains.length) {
          out.className = 'tb-out err';
          if (outside) {
            out.innerHTML = '<p>На ' + esc(fmtDateRu(date)) + ' расписание ещё не собрано.</p>' +
              '<p class="tb-note">Мы собрали рейсы на ' + esc(fmtDateRu(min)) + ' — ' + esc(fmtDateRu(max)) +
              '. Выберите дату из этого промежутка — покажу поезда по часам. Врать, что рейсов нет, не буду: их просто ещё не проверяли.</p>';
          } else {
            out.innerHTML = '<p>На ' + esc(fmtDateRu(date)) + ' рейсов ' + esc(sched.from === 'spb' ? 'из Петербурга' : 'из Москвы') +
              ' в ' + esc(place.cityName || sched.to) + ' в расписании нет.</p>' +
              '<p class="tb-note">Это не сбой: в собранных данных нет поездов на эту дату. Попробуйте соседний день.</p>';
          }
          return;
        }

        // Обратный рейс — из отдельного файла. Если его нет, планировщик
        // честно скажет, что поездки нет, а не поставит поезд «в город».
        var pairPick = global.TripsPlan.pickPair(trains, back ? back.trains : [], date, place, sched.via);
        if (!pairPick) {
          out.className = 'tb-out err';
          out.innerHTML = '<p>На ' + esc(fmtDateRu(date)) + ' обратных рейсов ' +
            esc(sched.from === 'spb' ? 'в Петербург' : 'в Москву') + ' в собранных данных нет.</p>' +
            '<p class="tb-note">Без обратного поезда план построить нельзя: я не буду придумывать рейс. ' +
            'Выберите другой день.</p>';
          return;
        }

        if (pairPick.impossible) {
          out.className = 'tb-out warn';
          out.innerHTML = '<div class="tb-head"><h3>' + esc(place.cityName || sched.to) + ' · ' +
            esc(fmtDateRu(date)) + '</h3></div>' +
            (pairPick.overnightOnly
              ? '<p>На ' + esc(fmtDateRu(date)) + ' по этому направлению ходят только ночные поезда: выезд вечером, ' +
                'прибытие утром следующего дня. Однодневной поездки из этого не получится.</p>' +
                '<p class="tb-note">Такой план был бы обманом: в городе вы окажетесь, когда все музеи закрыты, ' +
                'и сразу поедете назад. Нужна поездка с ночёвкой — тогда я соберу два дня.</p>'
              : '<p>На ' + esc(fmtDateRu(date)) + ' есть поезда туда и обратно, но ни одна пара не оставляет ' +
                'в городе хотя бы ' + esc(global.TripsPlan.MIN_HOURS_IN_CITY) + ' часов.</p>' +
                '<p class="tb-note">Показывать «маршрут», в котором вы выходите из поезда и сразу садитесь обратно, ' +
                'я не стану. Выберите другую дату.</p>');
          return;
        }

        var outbound = pairPick.outbound;
        var inbound = pairPick.inbound;
        // «Любое время» — берём тот же умный подбор, но не ограничиваем утро.
        if (mode === 'any') outbound = outbound || trains[0];

        var plan = global.TripsPlan.buildPlan({
          city: to, place: place, outbound: outbound, inbound: inbound, date: date, via: sched.via
        });

        render(out, { plan: plan, place: place, schedule: sched, back: back, date: date, toName: place.cityName, toSlug: to });
      }).catch(function (err) {
        out.className = 'tb-out err';
        out.innerHTML = '<p>Не получилось собрать план: ' + esc(err.message) + '.</p>' +
          '<p class="tb-note">Скорее всего, для этого направления нет собранного расписания. Тогда честнее сказать об этом, чем придумать поезда.</p>';
      }).finally(function () {
        btn.disabled = false;
        btn.textContent = 'Собрать план';
      });
    });
  }

  global.TripsBuild = { html: html, bind: bind };
})(window);
