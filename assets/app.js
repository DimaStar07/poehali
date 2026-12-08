/* Поехали — рендер главной, города и маршрута из JSON.
   Без фреймворков. Всё на одной странице-приложении. */
(function () {
  'use strict';

  var ICONS = {
    arrow: '<svg viewBox="0 0 20 20" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10h11M11 5l5 5-5 5"/></svg>',
    pin: '<svg viewBox="0 0 20 20" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 17s5-4.6 5-9a5 5 0 1 0-10 0c0 4.4 5 9 5 9z"/><circle cx="10" cy="8" r="1.8"/></svg>',
    clock: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M10 6v4.3l2.7 1.6"/></svg>',
    check: '<svg viewBox="0 0 20 20" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10.5l3.6 3.5L16 6"/></svg>',
    print: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 7V3h8v4"/><rect x="3" y="7" width="14" height="7" rx="1.5"/><path d="M6 12h8v5H6z"/></svg>',
    info: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M10 9v5M10 6.6v.1"/></svg>',
    wallet: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="14" height="11" rx="2"/><path d="M3 8h14M14 12.5h1"/></svg>',
    clockSmall: '<svg viewBox="0 0 20 20" fill="none" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M10 6v4.3l2.7 1.6"/></svg>',
    train: '<svg viewBox="0 0 20 20" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2.5" width="10" height="13" rx="2.5"/><path d="M5 9h10M7.5 18l1-2.5M12.5 18l-1-2.5"/><circle cx="7.6" cy="12" r=".8"/><circle cx="12.4" cy="12" r=".8"/></svg>',
    warn: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3l7 12.5H3z"/><path d="M10 8v3.2M10 13.6v.1"/></svg>'
  };

  var TYPE_LABEL = {
    transport: 'транспорт', place: 'место', food: 'еда',
    walk: 'прогулка', checkin: 'жильё'
  };

  var DAYS_WORD = ['', '1 день', '2 дня', '3 дня', '4 дня'];

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function rub(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009') + '\u00A0₽';
  }
  function fmtDate(iso) {
    var p = iso.split('-');
    return p[2] + '.' + p[1] + '.' + p[0];
  }
  // Сколько в маршруте стоит на билеты и входы — сумма строк сметы про
  // билеты/музеи. Раньше тут было жёстко написано «вход бесплатный»,
  // хотя билетов в маршруте на 800–1200 ₽.
  function ticketTotal(r) {
    var sum = 0;
    for (var i = 0; i < (r.budget || []).length; i++) {
      var b = r.budget[i];
      if (/билет|вход|музе/i.test(b.label || '')) sum += Number(b.value) || 0;
    }
    return sum;
  }
  function hm(m) {
    if (!m) return '';
    var h = Math.floor(m / 60), min = m % 60;
    return h ? (h + '\u00A0ч' + (min ? '\u00A0' + min + '\u00A0мин' : '')) : (min + '\u00A0мин');
  }

  function plural(n, one, few, many) {
    var m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
    return many;
  }

  var SITE = 'https://dimastar07.github.io/poehali/';

  // Красивые адреса: /gorod/tula/ и /marshrut/tula-1d/.
  // Строим от корня сайта, чтобы работать и в корне, и в подпапке /poehali/.
  function cityUrl(slug) { return siteRoot() + 'gorod/' + encodeURIComponent(slug) + '/'; }
  function routeUrl(slug) { return siteRoot() + 'marshrut/' + encodeURIComponent(slug) + '/'; }
  function homeUrl() { return siteRoot(); }

  function canonicalFor() {
    var p = location.pathname.replace(/index\.html$/, '');
    if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return location.origin + p;
    // Локально сайт открыт по адресу с подпапкой — убираем её, чтобы не удвоить.
    var sitePath = new URL(SITE).pathname;
    if (p.indexOf(sitePath) === 0) p = '/' + p.slice(sitePath.length);
    return SITE.replace(/\/$/, '') + p;
  }

  // Что открыто: старый адрес с ?slug= или новый /gorod/... и /marshrut/...
  function routeInfo() {
    var m = location.pathname.match(/\/(gorod|marshrut)\/([^/]+)\/?$/);
    if (m) {
      return {
        page: m[1] === 'gorod' ? 'city' : 'route',
        slug: decodeURIComponent(m[2])
      };
    }
    return { page: null, slug: new URLSearchParams(location.search).get('slug') || '' };
  }

  // Канонические адреса и OG — от фактического URL, а не от шаблона страницы.
  function setMeta(opts) {
    var url = canonicalFor();
    var link = document.querySelector('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'canonical';
      document.head.appendChild(link);
    }
    link.setAttribute('href', url);

    function og(prop, val) {
      var el = document.querySelector('meta[property="' + prop + '"]');
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute('property', prop);
        document.head.appendChild(el);
      }
      el.setAttribute('content', val);
    }
    og('og:url', url);
    if (opts.title) og('og:title', opts.title);
    if (opts.description) og('og:description', opts.description);
  }

  // Страницы лежат во вложенных папках (/gorod/tula/), поэтому все пути
  // считаем от корня сайта, а не от текущей папки.
  function siteRoot() {
    var m = location.pathname.match(/^(.*?)\/(gorod|marshrut)\/[^/]+\/?$/);
    if (m) return m[1] + '/';
    var m2 = location.pathname.match(/^(.*\/)[^/]*$/);
    return m2 ? m2[1] : '/';
  }

  function getJSON(url) {
    return fetch(siteRoot() + url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status + ' для ' + url);
      return r.json();
    });
  }

  /* ---------- выбор города по slug ---------- */
  function bySlug(list, slug) {
    for (var i = 0; i < list.length; i++) if (list[i].slug === slug) return list[i];
    return null;
  }

  /* ---------- Город отправления ---------- */
  // Раньше здесь был объект `var SPB` с ценами, вписанными руками. Именно
  // из-за него в карточке Великого Новгорода стояло «3 ч 40 мин, 1 090 ₽,
  // Московский вокзал» при реальных 2 ч 51 мин, 717 ₽ и Ладожском вокзале.
  // Теперь города из Петербурга — обычные записи cities.json с полем `from`,
  // и всё считается из расписания теми же скриптами, что и московские.
  var FROM_MSK = 'Москва';
  var FROM_SPB = 'Санкт-Петербург';

  function citiesFrom(all, from) {
    return all.filter(function (c) { return (c.from || FROM_MSK) === from; });
  }

  function fromWord(from) {
    return from === FROM_SPB ? 'из Петербурга' : 'из Москвы';
  }

  // Родительный падеж для плашки: «Поездки из Москвы».
  function fromGen(from) {
    return from === FROM_SPB ? 'Петербурга' : 'Москвы';
  }

  // Плашка «вы смотрите поездки из …» на страницах города и маршрута.
  // Раньше город отправления выбирался один раз на главной, и вернуться
  // к выбору с этих страниц было нельзя: только через «Главная» и догадку,
  // что там где-то есть мелкая ссылка. Теперь плашка стоит под шапкой,
  // показывает текущий город и меняет его одним кликом.
  // Город берём из данных страницы (c.from / r.from), а не из localStorage:
  // иначе в предрендеренных петербургских страницах плашка врала бы
  // про Москву.
  function paintDepartureBar(from) {
    var bar = document.getElementById('depBar');
    if (!bar) return;
    var cur = from === FROM_SPB ? FROM_SPB : FROM_MSK;

    function btn(f) {
      var cur2 = f === cur;
      return '<a href="' + homeUrl() + '" data-dep-go="' + (f === FROM_SPB ? 'spb' : 'msk') + '"' +
        (cur2 ? ' class="on" aria-current="true"' : '') + '>' +
        'Из ' + esc(fromGen(f)) + '</a>';
    }

    bar.hidden = false;
    bar.innerHTML = '<div class="depbar-in">' +
      '<span class="depbar-lbl">Поездки из ' + esc(fromGen(cur)) + '</span>' +
      '<span class="depbar-seg" role="group" aria-label="Город отправления">' + btn(FROM_MSK) + btn(FROM_SPB) + '</span>' +
      '<a class="depbar-all" href="' + homeUrl() + '">Все города</a>' +
      '</div>';

    // Клик по другому городу: запоминаем выбор и уходим на главную, где
    // initDeparture соберёт список уже для него.
    bar.querySelectorAll('[data-dep-go]').forEach(function (a) {
      a.addEventListener('click', function () {
        try { localStorage.setItem('trips:dep', a.dataset.depGo); } catch (e) { /* приватный режим */ }
      });
    });
  }

  // Карточка города в блоке «из Петербурга» — та же, что на главной,
  // только без фильтров: у Петербурга их пока нет.
  function spbCard(c) {
    var ready = c.routes.filter(function (r) { return r.status === 'ready'; });
    return '<a class="city-card" href="' + cityUrl(c.slug) + '">' +
      '<div class="cc-top cc-photo cc-top-tall" style="background:' + esc(c.gradient) + '">' +
      (c.photo ? '<img class="cc-img" src="assets/img/' + esc(c.photo) + '" alt="' + esc(c.name) + ' — ' + esc(c.oneDay) + '" loading="lazy" width="640" height="400">' : '') +
      '<span class="cc-tag">' + esc(c.tag || '') + '</span>' +
      '<span class="cc-time">' + esc(c.travelTime) + ' в пути</span>' +
      '<span class="cc-badge">' + (ready.length ? 'готовый маршрут' : 'в разработке') + '</span>' +
      '</div>' +
      '<div class="cc-body">' +
      '<span class="cc-region">' + esc(c.region) + '</span>' +
      '<h2 class="cc-name">' + esc(c.name) + ICONS.arrow + '</h2>' +
      '<p class="cc-what">' + esc(c.oneDay) + '</p>' +
      '<div class="cc-facts">' +
      '<div class="cc-fact"><b>от ' + rub(c.priceFrom) + '</b><span>билет</span></div>' +
      '<div class="cc-fact"><b>от ' + rub(c.dayCost) + '</b><span>день</span></div>' +
      '<div class="cc-fact"><b>' + esc(c.travelTime) + '</b><span>в пути</span></div>' +
      '</div>' +
      '</div></a>';
  }

  // Риббон главной. Считаем из данных, а не хардкодим: у Москвы и Петербурга
  // разные направления, цены и количество.
  function paintRibbon(dep, cities) {
    var ribbon = document.getElementById('ribbon');
    if (!ribbon) return;

    // Фильтруем всегда, а не только для Петербурга: сюда приходит общий список
    // из 16 городов, и без фильтра «из Москвы» показывал 1 ч 2 мин до Выборга
    // и «16 направлений».
    var list = citiesFrom(cities || [], dep === 'spb' ? FROM_SPB : FROM_MSK);
    if (!list.length) return;
    var pick = list.slice().sort(function (a, b) { return a.travelMinutes - b.travelMinutes; })[0];
    var total = list.length;
    // «От» — это минимум по всем направлениям группы, а не цифры самого
    // быстрого города: иначе стояло «день от 2 700 ₽», хотя в Рязани 2 040 ₽.
    var minPrice = Math.min.apply(null, list.map(function (c) { return c.priceFrom; }));
    var minDay = Math.min.apply(null, list.map(function (c) { return c.dayCost; }));
    var caption = dep === 'spb'
      ? 'Считаем по реальному расписанию РЖД: это плановые рейсы Ласточки.'
      : 'Считаем по реальному расписанию РЖД, а не «в среднем».';

    ribbon.innerHTML =
      '<div class="ribbon-track">' +
        '<div class="rb-item"><b>' + esc(pick.travelTime) + '</b><span>до ' + esc(pick.nameGen || pick.name) + '</span></div>' +
        '<div class="rb-line"></div>' +
        '<div class="rb-item"><b>от ' + rub(minPrice) + '</b><span>билет в одну сторону</span></div>' +
        '<div class="rb-line"></div>' +
        '<div class="rb-item"><b>от ' + rub(minDay) + '</b><span>день на человека</span></div>' +
      '</div>' +
      '<div class="ribbon-cap"><span>' + esc(caption) + '</span><b>' + total +
      ' ' + plural(total, 'направление', 'направления', 'направлений') +
      (dep === 'spb' ? ' из Петербурга' : ' из Москвы') + '</b></div>';
  }

  function selectDeparture(dep) {
    // Кнопки выбора остаются на месте: выбранная подсвечивается, вторая
    // остаётся кликабельной. Раньше после выбора они прятались, и поменять
    // город можно было только по мелкой ссылке, которую никто не находил.
    var pick = document.getElementById('depPick');
    if (pick) {
      pick.querySelectorAll('[data-dep]').forEach(function (b) {
        var on = b.dataset.dep === dep;
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.classList.toggle('on', on);
      });
    }
    // Риббон и заголовок не должны врать: у Петербурга другое направление и цены.
    paintRibbon(dep, window.__cities || []);

    // Заголовок документа и описание — тоже под выбранный город.
    var spbCount = citiesFrom(window.__cities || [], FROM_SPB).length;
    var mskCount = citiesFrom(window.__cities || [], FROM_MSK).length;
    document.title = dep === 'spb'
      ? 'Куда на выходные из Петербурга — маршруты по часам и сметой | Поехали'
      : 'Куда на выходные из Москвы — маршруты по часам и сметой | Поехали';
    var md = document.querySelector('meta[name="description"]');
    if (md) md.setAttribute('content', dep === 'spb'
      ? spbCount + ' ' + plural(spbCount, 'город', 'города', 'городов') + ' из Петербурга с маршрутами по часам: во сколько выйти, на каком поезде и сколько это стоит. Остальные — через нейросеть.'
      : mskCount + ' ' + plural(mskCount, 'город', 'города', 'городов') + ' из Москвы с маршрутами по часам: во сколько выйти, на каком поезде, что делать в 14:20 и сколько это стоит. Без регистрации.');

    var eyebrow = document.getElementById('heroEyebrow');
    var title = document.getElementById('heroTitle');
    var lead = document.getElementById('heroLead');
    var citiesTitle = document.getElementById('citiesTitle');
    var citiesLead = document.getElementById('citiesLead');

    if (window.TripsOwnCity) window.TripsOwnCity.setFrom(dep);

    if (dep === 'spb') {
      var spbCities = citiesFrom(window.__cities || [], FROM_SPB);
      var n = spbCities.length || 6;
      if (eyebrow) eyebrow.innerHTML = n + ' направлений из Петербурга<span class="dot"></span>1–2 дня';
      if (title) title.innerHTML = 'Куда на выходные<br>из Петербурга';
      if (lead) lead.innerHTML = 'Быстрые поездки с Московского, Финляндского и Ладожского: <b>во сколько выйти из дома</b>, что успеете и когда обратно. Всё по настоящему расписанию Ласточки. Любой другой город — через нейросеть: она предложит черновик и покажет его на карте.';
      if (citiesTitle) citiesTitle.textContent = 'Куда поехать из Петербурга';
      if (citiesLead) citiesLead.textContent = 'Шесть направлений с готовыми маршрутами по часам: Выборг, Великий Новгород, Тверь, Псков, Москва, Петрозаводск. Время и цены — по расписанию tutu.ru. Обратный рейс в будни и на выходных может быть другим поездом и другой ценой — это написано в шаге.';

      var spb = document.getElementById('spbBlock');
      if (spb) {
        spb.hidden = false;
        spb.innerHTML = spbCities.length
          ? '<div class="city-grid">' + spbCities.map(spbCard).join('') + '</div>'
          : '';
      }
      var grid = document.getElementById('cityGrid');
      if (grid) grid.innerHTML = '';
      var found = document.getElementById('found');
      if (found) found.innerHTML = 'Найдено <b>' + n + '</b> ' + plural(n, 'направление', 'направления', 'направлений') + ' из Петербурга. Остальные города — через нейросеть ниже: назовите город, она предложит черновик.';
      var filters = document.getElementById('filters');
      if (filters) filters.hidden = true;
      var cities = document.getElementById('cities');
      if (cities) cities.style.marginTop = '26px';
    } else {
      var mskCities = citiesFrom(window.__cities || [], FROM_MSK);
      if (eyebrow) eyebrow.innerHTML = mskCities.length + ' направлений из Москвы<span class="dot"></span>1–2 дня';
      if (title) title.innerHTML = 'Куда на выходные<br>из Москвы';
      if (lead) lead.innerHTML = 'Не «ТОП-10 достопримечательностей», а расписание: <b>во сколько выйти из дома</b>, на каком поезде, что делать в 14:20, сколько это стоит и когда обратный рейс. Коротко — на вопрос «я успею?» здесь есть ответ.';
      if (citiesTitle) citiesTitle.textContent = 'Выберите город';
      if (citiesLead) citiesLead.textContent = 'Время в пути, цена билета и бюджет дня — по нижней границе. Цифры проверены 4–5 декабря 2026 года. Фильтр по длительности показывает только те варианты, для которых есть готовый маршрут; бюджет считается по смете маршрута.';
      var spb2 = document.getElementById('spbBlock');
      if (spb2) { spb2.hidden = true; spb2.innerHTML = ''; }
      var filters2 = document.getElementById('filters');
      if (filters2) filters2.hidden = false;
      var cities2 = document.getElementById('cities');
      if (cities2) cities2.style.marginTop = '38px';
      if (window.__paintHome) window.__paintHome();
    }
  }

  function initDeparture() {
    var pick = document.getElementById('depPick');
    if (!pick) return;
    var saved = '';
    try { saved = localStorage.getItem('trips:dep') || ''; } catch (e) { saved = ''; }

    pick.querySelectorAll('[data-dep]').forEach(function (b) {
      b.addEventListener('click', function () {
        var dep = b.dataset.dep;
        try { localStorage.setItem('trips:dep', dep); } catch (e) { /* приватный режим */ }
        selectDeparture(dep);
        // Прокрутку не делаем специально: переключатель должен остаться
        // на виду — иначе поменять город второй раз опять придётся искать.
        // Что выбор сработал, видно по заголовку, риббону и числу направлений.
      });
    });

    // Свои снимки: клик по карточке из Петербурга сразу заполняет город в нейросети.
    document.addEventListener('click', function (e) {
      var card = e.target.closest ? e.target.closest('[data-seed-city]') : null;
      if (!card) return;
      var to = document.getElementById('ocTo');
      if (to) to.value = card.dataset.seedCity;
    });

    // Начальное состояние: сохранённый город, иначе Москва. Без этого
    // на свежей загрузке ни одна кнопка не была подсвечена, хотя список
    // уже показывал московские города.
    selectDeparture(saved === 'spb' ? 'spb' : 'msk');
  }

  /* ---------- Главная ---------- */
  function renderHome(root, data) {
    // На главной по умолчанию — города из Москвы. Петербургские показываются
    // отдельным блоком при выборе «Из Петербурга», а не в общей сетке.
    var cities = citiesFrom(data.cities, FROM_MSK);
    window.__cities = data.cities;
    var daysFilter = 0;   // 0 = все
    var priceFilter = 0;  // 0 = все
    var query = '';
    var grid = document.getElementById('cityGrid');
    var found = document.getElementById('found');
    var filterWrap = document.getElementById('filters');

    paintRibbon('msk', cities);

    function countFor(pred) {
      return cities.filter(pred).length;
    }

    // Готовый маршрут города на нужное число дней (только реальные, без прикидок).
    function routeFor(c, days) {
      for (var i = 0; i < c.routes.length; i++) {
        if (c.routes[i].days === days && c.routes[i].status === 'ready') return c.routes[i];
      }
      return null;
    }
    // В фильтре длительности показываем только те варианты, которые реально есть.
    function feasible(c, days) {
      if (!days) return c.routes.some(function (r) { return r.status === 'ready'; });
      return !!routeFor(c, days);
    }
    // Стоимость поездки — только по реальной смете готового маршрута.
    function tripCost(c, days) {
      if (!days) {
        var ready = c.routes.filter(function (r) { return r.status === 'ready'; });
        if (!ready.length) return Infinity;
        return Math.min.apply(null, ready.map(function (r) { return r.totalFrom; }));
      }
      var route = routeFor(c, days);
      return route ? route.totalFrom : Infinity;
    }

    // Длительности берём из данных: никаких кнопок под пустые варианты.
    var availableDays = {};
    cities.forEach(function (c) {
      c.routes.forEach(function (r) { if (r.status === 'ready') availableDays[r.days] = true; });
    });
    var dayOpts = [{ v: 0, label: 'Все' }];
    Object.keys(availableDays).map(Number).sort(function (a, b) { return a - b; }).forEach(function (d) {
      dayOpts.push({ v: d, label: DAYS_WORD[d] || (d + ' дн.') });
    });
    var priceOpts = [
      { v: 0, label: 'Любой бюджет' },
      { v: 7000, label: 'до 7 000 ₽' },
      { v: 10000, label: 'до 10 000 ₽' },
      { v: 20000, label: 'до 20 000 ₽' }
    ];

    function chipSet(opts, current, attr) {
      return opts.map(function (o) {
        // Счётчик показывает, сколько городов с готовым маршрутом останется
        // при этом выборе вместе с фильтром из соседней группы.
        var pred = attr === 'days'
          ? function (c) { return (o.v === 0 || feasible(c, o.v)) && (!priceFilter || tripCost(c, o.v) <= priceFilter); }
          : function (c) { return (o.v === 0 || tripCost(c, daysFilter) <= o.v) && (daysFilter ? feasible(c, daysFilter) : feasible(c, 0)); };
        var n = countFor(pred);
        var pressed = current === o.v;
        return '<button class="chip" type="button" data-' + attr + '="' + o.v + '" aria-pressed="' + pressed + '">' +
          esc(o.label) + ' <span class="cnt">' + n + '</span></button>';
      }).join('');
    }


    function paintFilters() {
      filterWrap.innerHTML =
        '<div class="filter-row"><span class="filter-label">Длительность</span>' + chipSet(dayOpts, daysFilter, 'days') + '</div>' +
        '<div class="filter-row"><span class="filter-label">Бюджет</span>' + chipSet(priceOpts, priceFilter, 'price') + '</div>';
      filterWrap.querySelectorAll('button[data-days]').forEach(function (b) {
        b.addEventListener('click', function () { daysFilter = +b.dataset.days; paintFilters(); paintGrid(); });
      });
      filterWrap.querySelectorAll('button[data-price]').forEach(function (b) {
        b.addEventListener('click', function () { priceFilter = +b.dataset.price; paintFilters(); paintGrid(); });
      });
    }

    function matches(c) {
      if (daysFilter && !feasible(c, daysFilter)) return false;
      if (priceFilter && tripCost(c, daysFilter) > priceFilter) return false;
      if (query && c.name.toLowerCase().indexOf(query) === -1 && c.region.toLowerCase().indexOf(query) === -1) return false;
      return true;
    }

    function paintGrid() {
      var list = cities.filter(matches);
      if (!list.length) {
        grid.innerHTML = '<div class="empty" style="grid-column:1/-1"><h2 style="font-size:24px;margin-bottom:8px">Под фильтр ничего не подошло</h2><p>Снимите ограничение по бюджету: в один день реально уложиться в 4 000–5 000 ₽, но с ночёвкой сумма выше. Или выберите «Все» по длительности.</p></div>';
        found.innerHTML = 'Найдено <b>0</b> городов';
        return;
      }
      grid.innerHTML = list.map(function (c, i) {
        var ready = c.routes.filter(function (r) { return r.status === 'ready'; }).length;
        var badge = ready
          ? '<span class="cc-badge">' + (ready === 1 ? 'готовый маршрут' : ready + ' готовых') + '</span>'
          : '<span class="cc-badge draft">в разработке</span>';
        var route = c.routes.filter(function (r) { return r.days === 1; })[0] || c.routes[0];
        return '<a class="city-card" href="' + cityUrl(c.slug) + '">' +
          '<div class="cc-top cc-photo" style="background:' + esc(c.gradient) + '">' +
          (c.photo ? '<img class="cc-img" src="assets/img/' + esc(c.photo) + '" alt="' + esc(c.name) + ' — ' + esc(c.oneDay) + '" loading="lazy" width="640" height="400">' : '') +
          '<span class="cc-idx">' + String(cities.indexOf(c) + 1).padStart(2, '0') + '</span>' +
          '<span class="cc-time">' + esc(c.travelTime) + ' в пути</span>' + badge +
          '</div>' +
          '<div class="cc-body">' +
          '<span class="cc-region">' + esc(c.region) + '</span>' +
          '<h2 class="cc-name">' + esc(c.name) + ICONS.arrow + '</h2>' +
          '<p class="cc-what">' + esc(c.oneDay) + '</p>' +
          '<div class="cc-facts">' +
          '<div class="cc-fact"><b>от ' + rub(c.priceFrom) + '</b><span>билет</span></div>' +
          '<div class="cc-fact"><b>от ' + rub(c.dayCost) + '</b><span>день</span></div>' +
          '<div class="cc-fact"><b>' + esc(c.routes.map(function (r) { return r.days; }).join('/')) + '</b><span>дней</span></div>' +
          '</div></div></a>';
      }).join('');
      found.innerHTML = 'Найдено <b>' + list.length + '</b> ' + plural(list.length, 'город', 'города', 'городов') +
        (daysFilter ? ' на ' + DAYS_WORD[daysFilter] : '') +
        (priceFilter ? ', поездка до ' + rub(priceFilter) + ' на человека' : '');
    }

    function plural(n, one, few, many) {
      var m10 = n % 10, m100 = n % 100;
      if (m10 === 1 && m100 !== 11) return one;
      if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
      return many;
    }

    var readyCount = cities.reduce(function (a, c) { return a + c.routes.filter(function (r) { return r.status === 'ready'; }).length; }, 0);
    var minPrice = Math.min.apply(null, cities.map(function (c) { return c.priceFrom; }));
    var hero = document.getElementById('hero');
    if (hero) {
      hero.querySelector('[data-stat-cities]').textContent = cities.length;
      hero.querySelector('[data-stat-ready]').textContent = readyCount;
      hero.querySelector('[data-stat-price]').textContent = 'от ' + rub(minPrice);
    }

    var search = document.getElementById('citySearch');
    if (search) {
      search.addEventListener('input', function () { query = search.value.trim().toLowerCase(); paintGrid(); });
    }

    var side = document.getElementById('citySide');
    if (side) {
      side.innerHTML = cities.map(function (c) {
        return '<a href="' + cityUrl(c.slug) + '">' +
          '<span>' + esc(c.name) + '</span>' +
          '<span class="n">' + (c.routes.some(function (r) { return r.status === 'ready'; }) ? '✓' : '—') + '</span></a>';
      }).join('');
    }
    var chips = document.getElementById('cityChips');
    if (chips) chips.innerHTML = cities.map(function (c) {
      return '<a href="' + cityUrl(c.slug) + '">' + esc(c.name) + '</a>';
    }).join('');
    window.__paintHome = function () { paintFilters(); paintGrid(); };
    paintFilters();
    paintGrid();
  }

  /* ---------- Страница города ---------- */
  function renderCity(root, data, slug) {
    var c = bySlug(data.cities, slug);
    var app = document.getElementById('app');
    if (!c) { paintNotFound(app, 'Такого города нет'); return; }

    citySidebar(data, c.slug);
    var daysList = c.routes.filter(function (r) { return r.status === 'ready'; })
      .map(function (r) { return r.days; }).sort(function (a, b) { return a - b; });
    var daysText = daysList.length > 1
      ? daysList.slice(0, -1).join(', ') + ' и ' + daysList[daysList.length - 1]
      : String(daysList[0] || 1);
    var from = c.from || FROM_MSK;
    var fromWhere = from === FROM_SPB ? 'из Петербурга' : 'из Москвы';
    paintDepartureBar(from);
    var cityTitle = c.name + ' — маршрут на ' + daysText + ' ' + plural(daysList[daysList.length - 1] || 1, 'день', 'дня', 'дней') + ' ' + fromWhere + ' | Поехали';
    var cityDesc = 'Маршрут по ' + (c.nameDat || c.name) + ' ' + fromWhere + ': сколько ехать, во сколько выходить, что успеваете за ' + daysText + ' ' + plural(daysList[daysList.length - 1] || 1, 'день', 'дня', 'дней') + ' и сколько это стоит.';
    document.title = cityTitle;
    var md = document.querySelector('meta[name="description"]');
    if (md) md.setAttribute('content', cityDesc);
    setMeta({ title: cityTitle, description: cityDesc });

    var ready = c.routes.filter(function (r) { return r.status === 'ready'; });
    var durRows = c.routes.map(function (r) {
      var isReady = r.status === 'ready';
      var url = isReady ? routeUrl(r.slug) : routeUrl(slug).replace(/\/$/, '') + '?draft=' + r.days;
      return '<a class="dur-card" href="' + url + '">' +
        '<div class="dur-days"><b>' + r.days + '</b><span>' + plural(r.days, 'день', 'дня', 'дней') + '</span></div>' +
        '<div class="dur-main"><h3>' + esc(r.title) +
        (isReady ? '<span class="badge ok">готов</span>' : '<span class="badge wait">в разработке</span>') + '</h3>' +
        '<ul>' + r.preview.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul></div>' +
        '<span class="dur-go">' + (isReady ? 'Открыть' : 'Что успеешь') + ICONS.arrow + '</span></a>';
    }).join('');

    app.innerHTML =
      '<nav class="crumbs" aria-label="Хлебные крошки"><a href="' + homeUrl() + '">Главная</a>' + ICONS.arrow + '<span class="now">' + esc(c.name) + '</span></nav>' +
      '<header class="cp-hero">' +
      '<div><span class="eyebrow">' + esc(c.region) + '<span class="dot"></span>' + esc(c.travelTime) + ' ' + fromWhere + '</span>' +
      '<h1>' + esc(c.name) + '</h1>' +
      '<p class="lead">' + esc(c.intro) + '</p></div>' +
      '<aside class="cp-facts">' +      '<div class="cp-fact"><span>Дорога</span><b>' + esc(c.travelTime) + '</b></div>' +
      '<div class="cp-fact"><span>Билет от</span><b>' + rub(c.priceFrom) + '</b></div>' +
      '<div class="cp-fact"><span>День на человека</span><b>от ' + rub(c.dayCost) + '</b></div>' +
      '<div class="cp-fact"><span>Вокзал</span><b style="font-size:13px;line-height:1.4">' + esc(c.station) + '</b></div>' +
      '</aside></header>' +
      (c.photo ? '<figure class="cp-photo"><img src="assets/img/' + esc(c.photo) + '" alt="' + esc(c.name) + ' — ' + esc(c.oneDay) + '" width="960" height="600" loading="lazy">' +
        (c.photoCredit ? '<figcaption class="cp-credit">Фото: ' + esc(c.photoCredit) + '</figcaption>' : '') + '</figure>' : '') +

      '<section class="block" style="margin-top:32px">' +
      '<h2>Маршрут</h2>' +
      '<p class="section-lead">В ' + esc(c.nameIn || c.name) + ' ' + (ready.length > 1 ? 'есть готовые маршруты на ' + daysText + ' ' + plural(daysList[daysList.length - 1], 'день', 'дня', 'дней') : daysList.length === 1 ? 'готов маршрут на ' + daysText + ' ' + plural(daysList[0], 'день', 'дня', 'дней') : 'маршруты пока готовятся') + '. Расписание по часам: во сколько выйти, на чём ехать и сколько это стоит.</p>' +
      '<div class="dur-grid" style="margin-top:16px">' + durRows + '</div></section>' +

      '<section class="block"><h2>Что успеваешь в ' + esc(c.nameIn || c.name) + '</h2>' +
      '<p class="section-lead" style="margin-bottom:14px">Ключевые точки, которые есть в готовом маршруте.</p>' +
      '<div class="spots">' + c.spots.map(function (s) {
        return '<div class="spot"><b>' + esc(s.name) + '</b><span>' + esc(s.note) + '</span></div>';
      }).join('') + '</div></section>' +

      '<div class="btn-row"><a class="btn ghost" href="' + homeUrl() + '">Все города</a>' +
      '<a class="btn" href="' + routeUrl((ready[0] || {}).slug || slug) + '">' +
      (ready.length ? 'Открыть готовый маршрут' : 'Посмотреть заготовку') + ICONS.arrow + '</a></div>';
  }

  /* ---------- Маршрут ---------- */
  function renderRoute(root, data, slug) {
    var city = null, route = null;
    for (var i = 0; i < data.cities.length; i++) {
      var rr = data.cities[i].routes.filter(function (r) { return r.slug === slug; })[0];
      if (rr) { city = data.cities[i]; route = rr; break; }
    }
    var app = document.getElementById('app');

    if (!city || !route) {
      city = bySlug(data.cities, slug);
      if (!city) { paintNotFound(app, 'Маршрут не найден'); return; }
      var qd = parseInt(new URLSearchParams(location.search).get('draft') || '1', 10);
      renderDraftRoute(app, data, city, qd);
      return;
    }
    if (route.status !== 'ready') {
      var d = parseInt(new URLSearchParams(location.search).get('draft') || String(route.days), 10);
      renderDraftRoute(app, data, city, d);
      return;
    }

    getJSON('data/routes/' + slug + '.json').then(function (r) {
      var rFrom = r.from || FROM_MSK;
      var rWhere = rFrom === FROM_SPB ? 'из Петербурга' : 'из Москвы';
      paintDepartureBar(rFrom);
      document.title = r.title + ': расписание по часам и смета | Поехали';
      var routeDesc = r.title + ' по часам: транспорт с номерами, смета от ' + r.totalFrom + ' ₽, карта и совет, что вычеркнуть, если отстаёте.';
      var md = document.querySelector('meta[name="description"]');
      if (md) md.setAttribute('content', routeDesc);
      setMeta({ title: r.title, description: routeDesc });
      injectTripLD(r, city);

      citySidebar(data, city.slug);
      app.innerHTML = routeHTML(r, city);
      bindRoute(app, r);
      if (window.TripsBuild && city.routes.some(function (x) { return x.slug === slug; })) {
        var tb = document.createElement('div');
        tb.id = 'tripBuildSlot';
        var extra = app.querySelector('.rt-extra');
        if (extra && !extra.querySelector('#tripBuildSlot')) {
          var host = extra.querySelector('.ask-block') || extra.firstChild;
          extra.insertBefore(tb, host);
          tb.innerHTML = window.TripsBuild.html({ to: city.slug, from: rFrom === FROM_SPB ? 'spb' : 'msk' });
          window.TripsBuild.bind(tb);
        }
      }
    }).catch(function (err) {
      paintNotFound(app, 'Не удалось загрузить маршрут', err.message);
    });
  }

  // Разметка для поиска. Раньше каждый шаг был TouristAttraction — включая
  // «Поезд 713Г домой» и «Обед». По схеме itinerary — это упорядоченный
  // список пунктов, и у каждого свой тип: транспорт, еда, место.
  function injectTripLD(r, city) {
    var LD_TYPE = {
      transport: 'TaxiService',
      food: 'FoodEstablishment',
      place: 'TouristAttraction',
      walk: 'TouristAttraction',
      checkin: 'LodgingBusiness'
    };
    var ld = {
      '@context': 'https://schema.org',
      '@type': 'TouristTrip',
      name: r.title,
      description: r.lead,
      touristType: 'самостоятельная поездка',
      itinerary: {
        '@type': 'ItemList',
        numberOfItems: r.steps.length,
        itemListElement: r.steps.map(function (s, i) {
          return {
            '@type': 'ListItem',
            position: i + 1,
            item: {
              '@type': LD_TYPE[s.type] || 'TouristAttraction',
              name: s.title,
              description: s.note
            }
          };
        })
      },
      offers: { '@type': 'Offer', price: r.totalFrom, priceCurrency: 'RUB' },
      provider: { '@type': 'Organization', name: 'Поехали' }
    };
    var el = document.createElement('script');
    el.type = 'application/ld+json';
    el.textContent = JSON.stringify(ld);
    document.head.appendChild(el);
  }

  function stepHTML(s) {
    var price = s.price > 0 ? '<span class="price">' + rub(s.price) + '</span>' : '<span class="price">бесплатно</span>';
    var dur = s.duration > 0 ? '<span>' + ICONS.clockSmall + hm(s.duration) + '</span>' : '';
    return '<div class="step" data-type="' + esc(s.type) + '">' +
      '<div class="st-time">' + esc(s.time) + '</div>' +
      '<div class="st-rail"><span class="st-dot"></span></div>' +
      '<div class="st-card"><div class="st-top"><span class="st-type">' + esc(TYPE_LABEL[s.type] || s.type) + '</span>' +
      '<h3 class="st-title">' + esc(s.title) + '</h3></div>' +
      '<p class="st-note">' + esc(s.note) + '</p>' +
      '<div class="st-meta">' + dur + '<span>' + ICONS.wallet + price + '</span></div>' +
      '</div></div>';
  }

  function dayGroups(steps) {
    var map = {}, order = [];
    steps.forEach(function (s) {
      if (!map[s.day]) { map[s.day] = []; order.push(s.day); }
      map[s.day].push(s);
    });
    return order.map(function (d) { return { day: d, steps: map[d] }; });
  }

  // Интервал дня для заголовка. Если последний шаг раньше первого, значит
  // день кончается за полночь: иначе стояло «04:35 — 00:17», и это читается
  // как пустой промежуток, а не как «вернулись в начале первого».
  function daySpan(g) {
    var a = g.steps[0].time;
    var b = g.steps[g.steps.length - 1].time;
    var tm = function (s) { var p = String(s).split(':'); return (+p[0]) * 60 + (+p[1]); };
    return a + ' — ' + b + (tm(b) < tm(a) ? ', следующий день' : '');
  }

  // Печатная версия дня: настоящая таблица, чтобы PDF не рвался и читался.
  function printDayTable(g, label) {
    var rows = g.steps.map(function (s) {
      var price = s.price > 0 ? rub(s.price) : 'бесплатно';
      return '<tr>' +
        '<td class="pt-time">' + esc(s.time) + '</td>' +
        '<td class="pt-main"><b>' + esc(s.title) + '</b><br><span>' + esc(s.note) + '</span></td>' +
        '<td class="pt-num">' + (s.duration > 0 ? hm(s.duration) : '—') + '</td>' +
        '<td class="pt-num">' + price + '</td>' +
        '</tr>';
    }).join('');
    return '<section class="print-day" aria-hidden="true">' +
      '<h2 class="print-day-h">' + esc(label) + ' <span>' + daySpan(g) + '</span></h2>' +
      '<table class="print-table">' +
      '<colgroup><col class="c-time"><col><col class="c-num"><col class="c-num"></colgroup>' +
      '<thead><tr>' +
      '<th>Время</th><th>Шаг</th><th>Длит.</th><th>Цена</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></section>';
  }

  function routeHTML(r, city) {
    var groups = dayGroups(r.steps);
    var dayLabels = r.dayLabels || {};
    var days = groups.map(function (g, idx) {
      return '<section class="day-block" id="day-' + g.day + '" aria-label="День ' + g.day + '">' +
        '<div class="day-head"><h2>' + esc(dayLabels[g.day] || ('День ' + g.day)) + '</h2>' +
        '<span>' + daySpan(g) + '</span></div>' +
        '<div class="timeline">' + g.steps.map(stepHTML).join('') + '</div></section>';
    }).join('');
    var daysPrint = groups.map(function (g) {
      return printDayTable(g, dayLabels[g.day] || ('День ' + g.day));
    }).join('');

    var budget = r.budget.map(function (b) {
      return '<div class="budget-row"><span class="lbl">' + esc(b.label) + '</span>' +
        '<span class="dots"></span><span class="val">' + rub(b.value) + '</span></div>';
    }).join('');

    // Дубль сметы для печати: в PDF она идёт сразу после шапки, до таймлайна.
    var budgetPrint = '<div class="print-budget">' +
      '<div class="pb-head"><span class="pb-title">Смета на человека</span>' +
      '<span class="pb-total">от ' + rub(r.totalFrom) + '</span></div>' +
      '<div class="pb-rows">' + r.budget.map(function (b) {
        return '<div class="pb-row"><span>' + esc(b.label) + '</span><b>' + rub(b.value) + '</b></div>';
      }).join('') + '</div>' +
      '<p class="pb-note">Минимум по всем строкам: дорога, жильё, еда, билеты. Цены — информация, не оферта.</p>' +
      '</div>';

    var mapUrl = 'https://yandex.ru/maps/?ll=' + encodeURIComponent(r.map.ll) + '&z=' + r.map.z;
    var pt = (r.map.points || []).map(function (p) { return 'pt=' + encodeURIComponent(p.ll) + ',pm2gnm'; }).join('&');
    var mapImg = 'https://static-maps.yandex.ru/1.x/?ll=' + encodeURIComponent(r.map.ll) + '&z=' + r.map.z + '&size=650,340&l=map' + (pt ? '&' + pt : '');

    var sources = (r.sources || []).map(function (s) {
      return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.label) + '</a>';
    }).join('<br>');

    return '<nav class="crumbs" aria-label="Хлебные крошки"><a href="' + homeUrl() + '">Главная</a>' +
      ICONS.arrow + '<a href="' + cityUrl(city.slug) + '">' + esc(city.name) + '</a>' +
      ICONS.arrow + '<span class="now">' + esc(r.title) + '</span></nav>' +

      '<header class="rt-hero">' +
      '<span class="eyebrow">' + esc(r.from) + ' → ' + esc(r.to) + '<span class="dot"></span>' + DAYS_WORD[r.days] + '</span>' +
      '<h1>' + esc(r.title) + '</h1>' +
      '<p class="lead">' + esc(r.lead) + '</p>' +
      '<div class="verified">' + ICONS.check + '<span>Расписание и цены собраны <b>' + fmtDate(r.verified) + '</b> с tutu.ru. Перед поездкой сверьтесь с расписанием.</span></div>' +
      '<div class="rt-summary">' + r.summary.map(function (s) {
        var i = s.indexOf(' ');
        var head = s.slice(0, i), tail = s.slice(i + 1);
        // Жирным — время, если оно есть; иначе первые два слова как смысловой заголовок.
        if (!/^\d{1,2}:\d{2}$/.test(head)) {
          var parts = s.split(' ');
          head = parts.slice(0, 2).join(' ');
          tail = parts.slice(2).join(' ');
        }
        return '<div class="rs-item"><b>' + esc(head) + '</b><span>' + esc(tail) + '</span></div>';
      }).join('') + '</div>' +
      '<div class="rt-actions">' +
      '<button class="btn" type="button" id="pdfBtn">' + ICONS.print + 'Скачать PDF</button>' +
      '<a class="btn ghost" href="' + cityUrl(city.slug) + '">Другие длительности</a>' +
      '<span class="hint">PDF открывается через «Печать» → «Сохранить как PDF»</span>' +
      '</div></header>' +

      '<div class="print-budget-wrap">' + budgetPrint + '</div>' +

      '<div class="rt-grid" data-days="' + r.days + '">' +
      '<div class="rt-main"><div class="rt-days">' + days + '</div>' +
      '<div class="print-days">' + daysPrint + '</div>' +
      '<div class="rt-extra">' +
      '<section class="block"><h2>Как будем добираться</h2>' +
      '<div class="transport-note">' + esc(r.transportNote) + '</div></section>' +
      '<section class="block"><h2>Если не успеваете</h2>' +
      '<div class="callout"><b>План Б.</b> ' + esc(r.tip) + '</div></section>' +
      '<section class="block"><h2>Что взять</h2>' +
      '<ul class="pack">' + r.packing.map(function (p) {
        return '<li>' + ICONS.check + '<span>' + esc(p) + '</span></li>';
      }).join('') + '</ul></section>' +
      (window.TripsAsk ? window.TripsAsk.html(r, city) : '') +
      '<section class="block"><h2>На карте</h2>' +
      '<div class="map-box"><a href="' + esc(mapUrl) + '" target="_blank" rel="noopener" aria-label="Открыть маршрут на Яндекс Картах">' +
      '<img src="' + esc(mapImg) + '" width="650" height="340" alt="Карта точек маршрута: ' + esc(r.to) + '">' +
      '</a></div>' +
      '<div class="map-cap"><span>Точки маршрута отмечены на карте. Клик открывает Яндекс Карты.</span>' +
      '<span>Схема, не навигация</span></div></section>' +
      '<section class="block"><h2>Откуда данные</h2>' +
      '<p class="sources">Расписание и цены на билеты — tutu.ru, собрано ' + fmtDate(r.verified) + '. Это нижняя граница сидячего/плацкартного класса: в кассах и на разные даты цифры отличаются. Цены музеев — с официальных страниц или из открытых источников. ' + sources + '</p></section>' +
      '<p class="print-only" style="margin-top:10px;font-size:7.5pt;color:#444">Распечатано с сайта «Поехали». Данные на ' + fmtDate(r.verified) + '. Цены — информация, не оферта.</p>' +
      '</div></div>' +

      '<aside class="rt-aside">' +
      '<div class="panel">' +
      '<div class="panel-h">Смета на человека</div>' +
      '<div class="total"><b>' + rub(r.totalFrom).replace('\u00A0₽', '') + '</b><span>₽ от</span></div>' +
      '<p class="total-note">Сумма минимума по всем строкам. Реально потратите больше, если возьмёте купе вместо плацкарта и будете ужинать в ресторане.</p>' +
      budget +
      '<div class="budget-row" style="border-top:1.5px solid var(--line);margin-top:4px;padding-top:10px">' +
      '<span class="lbl" style="color:var(--ink);font-weight:650">Итого от</span><span class="dots"></span>' +
      '<span class="val" style="font-size:16px;color:var(--accent)">' + rub(r.totalFrom) + '</span></div>' +
      '<button class="btn" type="button" id="pdfBtn2" style="margin-top:14px">' + ICONS.print + 'Скачать PDF</button>' +
      '</div>' +
      '<div class="panel"><div class="panel-h">Коротко</div><div class="mini-facts">' +
      '<div class="mini-fact"><span>Дней</span><b>' + r.days + '</b></div>' +
      '<div class="mini-fact"><span>Шагов</span><b>' + r.steps.length + '</b></div>' +
      '<div class="mini-fact"><span>Дорога</span><b>' + esc(city.travelTime) + '</b></div>' +
      '<div class="mini-fact"><span>Проверено</span><b>' + fmtDate(r.verified) + '</b></div>' +
      '<div class="mini-fact"><span>Билеты</span><b>' + (ticketTotal(r) > 0 ? rub(ticketTotal(r)) : 'бесплатно') + '</b></div>' +
      '</div></div>' +
      '<div class="side-note no-print"><strong>Без регистрации.</strong> Открыли, прочитали, поехали. Ничего сохранять не нужно — распечатайте PDF или оставьте вкладку открытой.</div>' +
      '</aside></div>';
  }

  function bindRoute(app, r) {
    function pdf() { window.print(); }
    ['pdfBtn', 'pdfBtn2'].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.addEventListener('click', pdf);
    });
    if (window.TripsAsk) {
      var host = app.querySelector('#askLlm');
      if (host) window.TripsAsk.bind(host, r, {});
    }
  }

  /* ---------- Заготовка маршрута ---------- */
  function renderDraftRoute(app, data, city, days) {
    var variant = city.routes.filter(function (r) { return r.days === days; })[0] || city.routes[0];
    document.title = city.name + ' за ' + plural(days, 'один день', days + ' дня', days + ' дней') + ' — маршрут в разработке | Поехали';
    var draftDesc = 'Маршрут по ' + city.name + ' на ' + days + ' дн. в разработке: ключевые точки уже собраны, время и цены уточняются.';
    var draftMd = document.querySelector('meta[name="description"]');
    if (draftMd) draftMd.setAttribute('content', draftDesc);
    setMeta({ title: city.name + ' — маршрут в разработке', description: draftDesc });
    citySidebar(data, city.slug);

    // Из Петербурга — это другой город отправления, и врать про «из Москвы» нельзя.
    var draftFrom = city.from || FROM_MSK;
    var draftWhere = draftFrom === FROM_SPB ? 'из Петербурга' : 'из Москвы';
    var draftWhereGen = draftFrom === FROM_SPB ? 'Петербурга' : 'Москвы';
    paintDepartureBar(draftFrom);

    app.innerHTML =
      '<nav class="crumbs" aria-label="Хлебные крошки"><a href="' + homeUrl() + '">Главная</a>' +
      ICONS.arrow + '<a href="' + cityUrl(city.slug) + '">' + esc(city.name) + '</a>' +
      ICONS.arrow + '<span class="now">' + esc(variant.title) + '</span></nav>' +

      '<header class="rt-hero"><span class="eyebrow">' + esc(city.region) + '<span class="dot"></span>' + esc(city.travelTime) + ' ' + draftWhere + '</span>' +
      '<h1>' + esc(variant.title) + '</h1>' +
      '<p class="lead">Ключевые точки этого маршрута уже собраны, но почасовой таймлайн и смета ещё проверяются. Ниже — честный список того, что стоит успеть. Готовые маршруты с расписанием по часам есть на странице города.</p>' +
      '<div class="draft-banner" style="margin-top:18px">' + ICONS.warn +
      '<div><b>Маршрут в разработке: время и цены уточняются</b>' +
      '<p>Мы не выдумываем номера поездов и цены. Как только проверим расписание и билеты по этому направлению — добавим таймлайн и смету.</p></div></div></header>' +

      '<div class="rt-grid"><div class="rt-main">' +
      '<section class="block" style="margin-top:0"><h2>Что успеешь</h2>' +
      '<div class="spots">' + city.spots.map(function (s) {
        return '<div class="spot"><b>' + esc(s.name) + '</b><span>' + esc(s.note) + '</span></div>';
      }).join('') + '</div></section>' +

      '<section class="block"><h2>Как добраться</h2>' +
      '<div class="transport-note">Из ' + esc(draftWhereGen) + ' до ' + esc(city.nameAcc || city.name) + ' — ' + esc(city.travelTime) + ', билет от ' + rub(city.priceFrom) + '. ' +
      'Точный вокзал и номер рейса уточним перед публикацией: ' + esc(city.station) + ' — проверьте на tutu.ru.</div></section>' +

      '<section class="block"><h2>Ориентир по бюджету</h2>' +
      '<div class="callout"><b>От ' + rub(city.dayCost) + ' на человека за день</b> — без дороги, с едой и одним музеем. Дорога туда-обратно — от ' + rub(city.priceFrom * 2) + '. Точная смета появится вместе с таймлайном.</div></section>' +

      '<section class="block"><h2>На карте</h2>' +
      (function () {
        var ll = city.coords, z = city.mapZoom;
        return '<div class="map-box"><a href="https://yandex.ru/maps/?ll=' + encodeURIComponent(ll) + '&z=' + z + '" target="_blank" rel="noopener">' +
          '<img src="https://static-maps.yandex.ru/1.x/?ll=' + encodeURIComponent(ll) + '&z=' + z + '&size=650,340&l=map" width="650" height="340" alt="Карта: ' + esc(city.name) + '"></a></div>' +
          '<div class="map-cap"><span>Обзорная карта города. Точки появятся вместе с таймлайном.</span></div>';
      })() + '</section>' +

      '<div class="btn-row"><a class="btn" href="' + cityUrl(city.slug) + '">Все варианты по ' + esc(city.nameDat || city.name) + '</a>' +
      '<a class="btn ghost" href="' + routeUrl('tula-1d') + '">Посмотреть готовый пример: Тула за день</a></div>' +
      '</div>' +
      '<aside class="rt-aside no-print">' +
      '<div class="panel"><div class="panel-h">Статус</div>' +
      '<div class="mini-facts"><div class="mini-fact"><span>Готовность</span><b>заготовка</b></div>' +
      '<div class="mini-fact"><span>Точек</span><b>' + city.spots.length + '</b></div>' +
      '<div class="mini-fact"><span>Дорога</span><b>' + esc(city.travelTime) + '</b></div>' +
      '<div class="mini-fact"><span>Бюджет дня</span><b>от ' + rub(city.dayCost) + '</b></div></div>' +
      '<a class="btn light" href="' + routeUrl('tula-1d') + '" style="margin-top:14px">Готовый маршрут</a></div>' +
      '<div class="side-note"><strong>Почему так.</strong> Лучше честная заготовка, чем красивый таймлайн с выдуманными поездами. Готовые маршруты проверены по расписаниям.</div>' +
      '</aside></div>' +
      '<p class="print-only" style="margin-top:18px;font-size:9pt;color:#333">Распечатано с сайта «Поехали». Данные на ' + fmtDate(data.updated) + '. Цены — информация, не оферта.</p>';
  }

  /* ---------- Sidebar ---------- */
  function citySidebar(data, active) {
    var side = document.getElementById('citySide');
    if (!side) return;
    // Два города отправления — два блока. Иначе в списке смешаются
    // «Тверь из Москвы» и «Тверь из Петербурга» с одинаковым названием.
    function link(c) {
      var current = c.slug === active;
      return '<a href="' + cityUrl(c.slug) + '"' + (current ? ' aria-current="page"' : '') + '>' +
        '<span>' + esc(c.name) + '</span>' +
        '<span class="n">' + (c.routes.some(function (r) { return r.status === 'ready'; }) ? '✓' : '—') + '</span></a>';
    }
    var msk = citiesFrom(data.cities, FROM_MSK);
    var spb = citiesFrom(data.cities, FROM_SPB);
    var html = '';
    if (msk.length) html += '<p class="side-group">Из Москвы</p>' + msk.map(link).join('');
    if (spb.length) html += '<p class="side-group">Из Петербурга</p>' + spb.map(link).join('');
    side.innerHTML = html;

    var chips = document.getElementById('cityChips');
    if (chips) {
      chips.innerHTML = data.cities.map(function (c) {
        var current = c.slug === active;
        return '<a href="' + cityUrl(c.slug) + '"' + (current ? ' aria-current="page"' : '') + '>' + esc(c.name) + '</a>';
      }).join('');
    }
  }

  function paintNotFound(app, msg, detail) {
    if (!app) return;
    document.title = msg + ' — Поехали';
    var nd = 'Страница не найдена. Все маршруты по часам — на главной.';
    var md = document.querySelector('meta[name="description"]');
    if (md) md.setAttribute('content', nd);
    setMeta({ path: '', title: msg + ' — Поехали', description: nd });
    app.innerHTML = '<div class="empty"><h1>' + esc(msg) + '</h1>' +
      '<p>' + (detail ? esc(detail) : 'Проверьте адрес или вернитесь на главную — там все маршруты.') + '</p>' +
      '<div class="btn-row" style="justify-content:center"><a class="btn" href="' + homeUrl() + '">На главную</a></div></div>';
  }

  /* ---------- Boot ---------- */
  function boot() {
    var page = document.body.getAttribute('data-page');
    var app = document.getElementById('app');
    // Вложенные адреса (/gorod/tula/) отдают ту же страницу, но slug берём из пути.
    var info = routeInfo();
    if (info.page) page = info.page;
    getJSON('data/cities.json').then(function (data) {
      if (page === 'home') {
        renderHome(app, data);
        initDeparture();
        var slot = document.getElementById('ownCitySlot');
        if (slot && window.TripsOwnCity) {
          slot.innerHTML = window.TripsOwnCity.html();
          window.TripsOwnCity.bind(slot);
        }
        var tbSlot = document.getElementById('tripBuildSlot');
        if (tbSlot && window.TripsBuild) {
          tbSlot.innerHTML = window.TripsBuild.html();
          window.TripsBuild.bind(tbSlot);
        }
      }
      else if (page === 'city') renderCity(app, data, info.slug);
      else if (page === 'route') renderRoute(app, data, info.slug);
      else if (page === 'how') { citySidebar(data, ''); }
      else if (page) { citySidebar(data, ''); paintNotFound(app, 'Страница не найдена'); }
      var y = document.getElementById('year');
      if (y) y.textContent = new Date().getFullYear();
      var upd = document.querySelectorAll('[data-updated]');
      upd.forEach(function (el) { el.textContent = fmtDate(data.updated); });
    }).catch(function (err) {
      if (app && page !== 'how') paintNotFound(app, 'Не удалось загрузить данные', err.message);
      console.error(err);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
