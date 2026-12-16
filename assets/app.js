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

  // ISO 8601 для timeRequired: «PT183M» валиден по букве стандарта, но
  // минуты сверх часа читалки и поиск разбирают плохо. Нормализуем:
  // 183 минуты → PT3H3M.
  function isoDuration(m) {
    var total = Math.max(0, Math.round(Number(m) || 0));
    var h = Math.floor(total / 60), min = total % 60;
    return 'PT' + (h ? h + 'H' : '') + (min ? min + 'M' : h ? '' : '0M');
  }

  function plural(n, one, few, many) {
    var m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
    return many;
  }

  var SITE = 'https://dimastar07.github.io/poehali/';
  var PUBLIC_URL = SITE.replace(/\/$/, '');

  // Красивые адреса: /gorod/tula/ и /marshrut/tula-1d/.
  // Строим от корня сайта, чтобы работать и в корне, и в подпапке /poehali/.
  function cityUrl(slug) { return siteRoot() + 'gorod/' + encodeURIComponent(slug) + '/'; }
  function routeUrl(slug) { return siteRoot() + 'marshrut/' + encodeURIComponent(slug) + '/'; }
  function walkUrl(slug) { return siteRoot() + 'progulka/' + encodeURIComponent(slug) + '/'; }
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
    var m = location.pathname.match(/\/(gorod|marshrut|progulka)\/([^/]+)\/?$/);
    if (m) {
      var page = m[1] === 'gorod' ? 'city' : m[1] === 'marshrut' ? 'route' : 'walk';
      return { page: page, slug: decodeURIComponent(m[2]) };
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
    // Превью ссылки: у каждой страницы своя обложка из мест этого маршрута.
    // Имя совпадает с ключами data/og-ключи (scripts/build-og-images.mjs).
    if (opts.ogKey) {
      // Адрес обложки — публичный, а не location.origin. При предрендере
      // страница открыта на localhost:8713, и location.origin туда и попадал:
      // в готовом HTML оставался http://localhost:8713/assets/og/home.jpg.
      // Соцсети JS не выполняют и видели именно localhost.
      var imgUrl = PUBLIC_URL + '/assets/og/' + opts.ogKey + '.jpg';
      og('og:image', imgUrl);
      og('og:image:width', '1200');
      og('og:image:height', '630');
      var tw = document.querySelector('meta[name="twitter:image"]');
      if (!tw) {
        tw = document.createElement('meta');
        tw.setAttribute('name', 'twitter:image');
        document.head.appendChild(tw);
      }
      tw.setAttribute('content', imgUrl);
      // twitter:card без него не показывает крупную картинку.
      var tc = document.querySelector('meta[name="twitter:card"]');
      if (!tc) {
        tc = document.createElement('meta');
        tc.setAttribute('name', 'twitter:card');
        document.head.appendChild(tc);
      }
      tc.setAttribute('content', 'summary_large_image');
      // X берёт заголовок и описание из twitter:*, а не из og:*.
      function twMeta(name, val) {
        if (!val) return;
        var el = document.querySelector('meta[name="' + name + '"]');
        if (!el) {
          el = document.createElement('meta');
          el.setAttribute('name', name);
          document.head.appendChild(el);
        }
        el.setAttribute('content', val);
      }
      twMeta('twitter:title', opts.title);
      twMeta('twitter:description', opts.description);
    }
  }

  // Страницы лежат во вложенных папках (/gorod/tula/), поэтому все пути
  // считаем от корня сайта, а не от текущей папки.
  function siteRoot() {
    var m = location.pathname.match(/^(.*?)\/(gorod|marshrut|progulka)\/[^/]+\/?$/);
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
  function paintDepartureBar(from, kind) {
    var bar = document.getElementById('depBar');
    if (!bar) return;
    var cur = from === FROM_SPB ? FROM_SPB : FROM_MSK;
    var walk = kind === MODE_WALK;

    function btn(f) {
      var cur2 = f === cur;
      return '<a href="' + homeUrl() + '" data-dep-go="' + (f === FROM_SPB ? 'spb' : 'msk') + '"' +
        (cur2 ? ' class="on" aria-current="true"' : '') + '>' +
        'Из ' + esc(fromGen(f)) + '</a>';
    }

    bar.hidden = false;
    bar.innerHTML = '<div class="depbar-in">' +
      '<span class="depbar-lbl">' + (walk
        ? 'Прогулки по ' + (cur === FROM_SPB ? 'Петербургу' : 'Москве')
        : 'Поездки из ' + esc(fromGen(cur))) + '</span>' +
      '<span class="depbar-seg" role="group" aria-label="Город отправления">' + btn(FROM_MSK) + btn(FROM_SPB) + '</span>' +
      '<a class="depbar-all" href="' + homeUrl() + '">' + (walk ? 'Все прогулки' : 'Все города') + '</a>' +
      '</div>';

    // Клик по другому городу: запоминаем выбор и уходим на главную, где
    // initDeparture соберёт список уже для него.
    bar.querySelectorAll('[data-dep-go]').forEach(function (a) {
      a.addEventListener('click', function () {
        try {
          localStorage.setItem('trips:dep', a.dataset.depGo);
          localStorage.setItem('trips:mode', kind || MODE_TRIP);
        } catch (e) { /* приватный режим */ }
      });
    });
  }

  // ---------- Тип плана: поездка или прогулка ----------
  // Шаг 2 главной. Раньше сайт умел только поездки, и «погулять по Москве»
  // некуда было положить. Теперь после выбора города появляется развилка,
  // а фильтры внутри зависят от неё: у поездок — длительность и бюджет,
  // у прогулок — с кем, какой и сколько времени (data/taxonomy.json).
  var MODE_TRIP = 'trip';
  var MODE_WALK = 'walk';
  var CURRENT_MODE = MODE_TRIP;
  var TAX = null;
  var WALKS = [];
  // Коллажи карточек: slug -> 2–4 фото мест с подписями (data/walk-collages.json).
  var COLLAGES = {};

  function modeOf(dep) {
    return (dep === 'spb' ? FROM_SPB : FROM_MSK);
  }

  // Шаг 2 открывается после того, как город действительно выбран: либо
  // кликом, либо из сохранённого выбора. Обратной дороги (спрятать) нет —
  // иначе снова ловушка «выбрал и застрял».
  function revealMode() {
    var modePick = document.getElementById('modePick');
    if (modePick) modePick.hidden = false;
  }

  function paintModePick(mode) {
    var pick = document.getElementById('modePick');
    if (!pick) return;
    pick.querySelectorAll('[data-mode]').forEach(function (b) {
      var on = b.dataset.mode === mode;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.classList.toggle('on', on);
    });
  }

  // В режиме прогулок шапка не должна рассказывать про поезда: «6 направлений
  // из Петербурга» и риббон с билетами относятся к поездкам.
  function paintWalkHero(dep) {
    var city = dep === 'spb' ? 'Петербургу' : 'Москве';
    var total = (typeof WALKS !== 'undefined' && WALKS || []).filter(function (w) {
      return w.city === (dep === 'spb' ? FROM_SPB : FROM_MSK);
    }).length;
    var eyebrow = document.getElementById('heroEyebrow');
    var title = document.getElementById('heroTitle');
    var lead = document.getElementById('heroLead');
    if (eyebrow) eyebrow.innerHTML = 'прогулки по ' + city + '<span class="dot"></span>' +
      (total ? total + ' ' + plural(total, 'маршрут', 'маршрута', 'маршрутов') : '2–6 часов');
    if (title) title.innerHTML = 'Гуляем по <br>' + city;
    if (lead) lead.innerHTML = 'Без вокзала и билетов: <b>вышли из дома</b>, прошли 2–9 км, вернулись к ужину. Точки по часам, километраж, что посмотреть по пути — и факты из Википедии, а не «красивые места».';
    var ribbon = document.getElementById('ribbon');
    if (ribbon) ribbon.hidden = true;
    // Статистика «16 городов / билет от 399 ₽» — про поездки. В прогулках
    // она бы читалась как обещание, которого там нет.
    var stats = document.querySelector('.hero-stats');
    if (stats) stats.hidden = true;
  }

  function applyMode(mode, dep) {
    paintModePick(mode);
    var citiesSec = document.getElementById('cities');
    var walksSec = document.getElementById('walks');
    if (!citiesSec || !walksSec) return;
    if (mode === MODE_WALK) {
      citiesSec.hidden = true;
      walksSec.hidden = false;
      paintWalkHero(dep);
      renderWalks(dep);
      // selectDeparture ставит заголовок поездок; в прогулках он должен
      // называть прогулки, иначе вкладка врёт о том, что открыто.
      document.title = 'Прогулки по ' + (dep === 'spb' ? 'Петербургу' : 'Москве') + ' — маршруты на 2–6 часов | Поехали';
    } else {
      walksSec.hidden = true;
      citiesSec.hidden = false;
      var ribbon = document.getElementById('ribbon');
      if (ribbon) ribbon.hidden = false;
      var stats = document.querySelector('.hero-stats');
      if (stats) stats.hidden = false;
      // Шапку возвращаем к поездкам: её переписал paintWalkHero.
      selectDeparture(dep);
    }
  }

  function walkTagsText(w) {
    if (!TAX) return '';
    var out = [];
    ['audience', 'style', 'time'].forEach(function (axis) {
      var vals = axis === 'time' ? [w.tags && w.tags.time] : ((w.tags && w.tags[axis]) || []);
      vals.forEach(function (id) {
        (TAX[axis].values || []).forEach(function (v) { if (v.id === id) out.push(v.label); });
      });
    });
    return out.join(' · ');
  }

  function walkCard(w) {    var facts = '';
    if (w.durationMin) facts += '<div class="cc-fact"><b>' + hm(w.durationMin) + '</b><span>идти</span></div>';
    if (w.distanceKm) facts += '<div class="cc-fact"><b>' + String(w.distanceKm).replace('.', ',') + ' км</b><span>путь</span></div>';
    facts += '<div class="cc-fact"><b>' + (w.price > 0 ? 'от ' + rub(w.price) : 'бесплатно') + '</b><span>вход</span></div>';
    return '<a class="city-card" href="' + walkUrl(w.slug) + '">' +
      walkCardTop(w) +
      '<div class="cc-body">' +
      '<span class="cc-region">' + esc(walkTagsText(w)) + '</span>' +
      '<h2 class="cc-name">' + esc(w.title) + ICONS.arrow + '</h2>' +
      '<p class="cc-what">' + esc(w.lead || '') + '</p>' +
      '<div class="cc-facts">' + facts + '</div>' +
      '</div></a>';
  }

  // Коллаж из мест маршрута — вместо пустого градиента.
  //
  // Фото — это конкретные точки в порядке прогулки, а не «немного Москвы».
  // Подпись у каждой плитки появляется при наведении, на телефоне — только
  // у первой: иначе четыре подписи закрывают весь кадр. Под коллажем —
  // строка «Смоленская площадь · Арбат · …», чтобы человек понял, что увидит,
  // ещё до клика. Автор и лицензия — в title плитки и на странице прогулки.
  function walkCollage(w) {
    var c = COLLAGES[w.slug];
    if (!c || !c.length) return '';
    var tiles = c.map(function (p, i) {
      var credit = p.artist ? (p.artist + (p.license ? ', ' + p.license : '')) : (p.license || '');
      return '<span class="cw-t"' + (i === 0 ? '' : ' aria-hidden="true"') + '>' +
        '<img src="assets/img/' + esc(p.file) + '" alt="' + esc(p.label || p.place) + '" loading="lazy" decoding="async" width="200" height="200">' +
        '<i>' + esc(p.label || p.place) + '</i>' +
        (credit ? '<u title="' + esc(credit) + '">©</u>' : '') +
        '</span>';
    }).join('');
    var names = c.map(function (p) { return p.label || p.place; });
    return '<div class="cc-collage" data-n="' + c.length + '" role="img" aria-label="Фотографии по пути: ' + esc(names.join(', ')) + '">' +
      tiles + '</div>';
  }

  function walkCardTop(w) {
    var collage = walkCollage(w);
    var single = (!collage && w.photo)
      ? '<img class="cc-img" src="assets/img/' + esc(w.photo) + '" alt="' + esc(w.title) + '" loading="lazy" width="640" height="400">'
      : '';
    return '<div class="cc-top cc-photo' + (collage ? ' cc-top-collage' : '') + '" style="background:' +
      esc(w.gradient || 'linear-gradient(135deg,#0E6E5C,#2E9B7E)') + '">' +
      single + collage +
      '<span class="cc-time">' + esc(w.city) + '</span>' +
      '<span class="cc-badge">прогулка</span>' +
      '</div>';
  }

  // Прогулки: фильтры из таксономии, данные из data/walks.json.
  // Пока список пуст — не рисуем пустую сетку с «0», а честно говорим,
  // что маршруты собираются, и оставляем человеку поездки.
  function renderWalks(dep) {
    var grid = document.getElementById('walkGrid');
    var found = document.getElementById('walkFound');
    var filters = document.getElementById('walkFilters');
    if (!grid) return;

    var city = modeOf(dep);
    var title = document.getElementById('walksTitle');
    var lead = document.getElementById('walksLead');
    if (title) title.textContent = 'Прогулки по ' + (city === FROM_SPB ? 'Петербургу' : 'Москве');
    if (lead) lead.textContent = 'Маршруты без вокзала: вышли из дома, погуляли и вернулись. Фильтр по компании, теме и времени — под то, как вы гуляете.';

    var list = WALKS.filter(function (w) { return w.city === city; });

    var state = { audience: '', style: '', time: '' };

    function has(list2, id) { return list2 && list2.indexOf(id) !== -1; }

    function matches(w) {
      var t = w.tags || {};
      if (state.audience && !has(t.audience, state.audience)) return false;
      if (state.style && !has(t.style, state.style)) return false;
      if (state.time && t.time !== state.time) return false;
      return true;
    }

    function paintFilters() {
      // Пока прогулок нет, пустые фильтры только сбивают: человек нажимает
      // «С детьми» и получает то же «собираем». Поэтому прячем всю панель.
      if (filters) filters.hidden = !list.length;
      if (!list.length) { if (filters) filters.innerHTML = ''; return; }
      if (!TAX) { filters.innerHTML = ''; return; }
      filters.innerHTML = ['audience', 'style', 'time'].map(function (axis) {
        var val = state[axis];
        var chips = [{ id: '', label: 'Все' }].concat(TAX[axis].values).map(function (v) {
          return '<button class="chip" type="button" data-ax="' + axis + '" data-val="' + esc(v.id) + '" aria-pressed="' + (val === v.id) + '">' +
            esc(v.label) + '</button>';
        }).join('');
        return '<div class="filter-row"><span class="filter-label">' + esc(TAX[axis].label) + '</span>' + chips + '</div>';
      }).join('');
      filters.querySelectorAll('button[data-ax]').forEach(function (b) {
        b.addEventListener('click', function () {
          state[b.dataset.ax] = b.dataset.val;
          paintFilters();
          paintGrid();
        });
      });
    }

    function paintGrid() {
      var shown = list.filter(matches);
      if (!list.length) {
        grid.innerHTML = '<div class="walk-empty" style="grid-column:1/-1">' +
          '<b>Прогулки по ' + esc(city === FROM_SPB ? 'Петербургу' : 'Москве') + ' ещё собираем</b>' +
          '<p>Сейчас проверяем точки, километры и часы работы — чтобы не выдумывать «красивые места» и не отправлять вас к закрытой калитке. Пока можно выбрать готовую поездку в другой город: там всё уже по часам и со сметой.</p>' +
          '<button class="btn ghost" type="button" id="backToTrips">Вернуться к поездкам</button></div>';
        var back = document.getElementById('backToTrips');
        if (back) back.addEventListener('click', function () { switchMode(MODE_TRIP); });
      } else if (!shown.length) {
        grid.innerHTML = '<div class="empty" style="grid-column:1/-1"><h2 style="font-size:24px;margin-bottom:8px">Под фильтр ничего не подошло</h2><p>Снимите один из фильтров — скорее всего, маршрут есть, но с другой компанией или на другое время.</p></div>';
      } else {
        grid.innerHTML = shown.map(walkCard).join('');
      }
      if (found) {
        found.innerHTML = list.length
          ? 'Найдено <b>' + shown.length + '</b> ' + plural(shown.length, 'прогулка', 'прогулки', 'прогулок') + ' по ' + esc(city === FROM_SPB ? 'Петербургу' : 'Москве')
          : '';
      }
    }

    paintFilters();
    paintGrid();
  }

  // Переключение типа плана с запоминанием и без «пропажи» выбора.
  function switchMode(mode) {
    if (mode !== MODE_WALK) mode = MODE_TRIP;
    CURRENT_MODE = mode;
    try { localStorage.setItem('trips:mode', mode); } catch (e) { /* приватный режим */ }
    var dep = 'msk';
    try { dep = localStorage.getItem('trips:dep') === 'spb' ? 'spb' : 'msk'; } catch (e) { dep = 'msk'; }
    applyMode(mode, dep);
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

  function selectDeparture(dep, opts) {    // Кнопки выбора остаются на месте: выбранная подсвечивается, вторая
    // остаётся кликабельной. Раньше после выбора они прятались, и поменять
    // город можно было только по мелкой ссылке, которую никто не находил.
    // opts.press === false — первый заход: контент рисуем, но ни одну кнопку
    // не подсвечиваем, потому что человек ещё ничего не выбрал.
    var press = !opts || opts.press !== false;
    var pick = document.getElementById('depPick');
    if (pick) {
      pick.querySelectorAll('[data-dep]').forEach(function (b) {
        var on = press && b.dataset.dep === dep;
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
      ? 'Выходные из Петербурга: маршруты по часам | Поехали'
      : 'Выходные из Москвы: маршруты по часам | Поехали';
    var md = document.querySelector('meta[name="description"]');
    if (md) md.setAttribute('content', dep === 'spb'
      ? spbCount + ' ' + plural(spbCount, 'город', 'города', 'городов') + ' из Петербурга с маршрутами по часам: во сколько выйти, на каком поезде и сколько это стоит. Остальные — через нейросеть.'
      : mskCount + ' ' + plural(mskCount, 'город', 'города', 'городов') + ' из Москвы с маршрутами по часам: во сколько выйти, на каком поезде, что делать в 14:20 и сколько это стоит. Без регистрации.');
    setMeta({
      title: document.title,
      description: md ? md.getAttribute('content') : '',
      ogKey: 'home'
    });

    var eyebrow = document.getElementById('heroEyebrow');
    var title = document.getElementById('heroTitle');
    var lead = document.getElementById('heroLead');
    var citiesTitle = document.getElementById('citiesTitle');
    var citiesLead = document.getElementById('citiesLead');

    if (window.TripsOwnCity) window.TripsOwnCity.setFrom(dep);

    // Боковое меню и чипы — тоже по выбранному городу. Иначе при Петербурге
    // слева висели Тула, Калуга и Суздаль, которых из Петербурга нет.
    (function paintNav() {
      var nav = citiesFrom(window.__cities || [], dep === 'spb' ? FROM_SPB : FROM_MSK);
      var side = document.getElementById('citySide');
      if (side) {
        side.innerHTML = nav.map(function (c) {
          return '<a href="' + cityUrl(c.slug) + '">' +
            '<span>' + esc(c.name) + '</span>' +
            '<span class="n">' + (c.routes.some(function (r) { return r.status === 'ready'; }) ? '✓' : '—') + '</span></a>';
        }).join('');
      }
      var chips = document.getElementById('cityChips');
      if (chips) chips.innerHTML = nav.map(function (c) {
        return '<a href="' + cityUrl(c.slug) + '">' + esc(c.name) + '</a>';
      }).join('');
    })();

    // Статистика в hero — про выбранный город: иначе при Петербурге
    // оставалось «10 городов / от 399 ₽» из московской выборки.
    (function paintStats() {
      var list = citiesFrom(window.__cities || [], dep === 'spb' ? FROM_SPB : FROM_MSK);
      if (!list.length) return;
      var ready = list.reduce(function (a, c) {
        return a + c.routes.filter(function (r) { return r.status === 'ready'; }).length;
      }, 0);
      var minP = Math.min.apply(null, list.map(function (c) { return c.priceFrom; }));
      var el;
      el = document.querySelector('[data-stat-cities]'); if (el) el.textContent = list.length;
      el = document.querySelector('[data-stat-ready]'); if (el) el.textContent = ready;
      el = document.querySelector('[data-stat-price]'); if (el) el.textContent = 'от ' + rub(minP);
    })();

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
    var savedMode = '';
    try { savedMode = localStorage.getItem('trips:mode') || ''; } catch (e) { savedMode = ''; }

    pick.querySelectorAll('[data-dep]').forEach(function (b) {
      b.addEventListener('click', function () {
        var dep = b.dataset.dep;
        try { localStorage.setItem('trips:dep', dep); } catch (e) { /* приватный режим */ }
        revealMode();
        selectDeparture(dep);
        // Прогулки зависят от города: переключили Петербург — там свои.
        // Прокрутку не делаем специально: переключатель должен остаться
        // на виду — иначе поменять город второй раз опять придётся искать.
        applyMode(CURRENT_MODE, dep);
      });
    });

    var modePick = document.getElementById('modePick');
    if (modePick) {
      modePick.querySelectorAll('[data-mode]').forEach(function (b) {
        b.addEventListener('click', function () { switchMode(b.dataset.mode); });
      });
    }

    // Свои снимки: клик по карточке из Петербурга сразу заполняет город в нейросети.
    document.addEventListener('click', function (e) {
      var card = e.target.closest ? e.target.closest('[data-seed-city]') : null;
      if (!card) return;
      var to = document.getElementById('ocTo');
      if (to) to.value = card.dataset.seedCity;
    });

    // Начальное состояние. Первый заход: показываем московские города, но
    // ни одну кнопку не подсвечиваем и шаг 2 не открываем — человек ещё
    // ничего не выбрал. Возврат: восстанавливаем город, тип плана и шаг 2,
    // чтобы не проходить развилку заново после каждой перезагрузки.
    var hasChoice = saved === 'msk' || saved === 'spb';
    CURRENT_MODE = savedMode === MODE_WALK ? MODE_WALK : MODE_TRIP;
    if (hasChoice) {
      revealMode();
      selectDeparture(saved);
      applyMode(CURRENT_MODE, saved);
    } else {
      selectDeparture('msk', { press: false });
      var citiesSec = document.getElementById('cities');
      if (citiesSec) citiesSec.hidden = false;
      var walksSec = document.getElementById('walks');
      if (walksSec) walksSec.hidden = true;
    }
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

    // Данные маршрута нужны для блоков «день по часам» и «смета». Ждём их
    // до отрисовки: если рисовать сразу, предрендер снимет страницу без
    // этих блоков, и получится та же тонкая страница, от которой уходим.
    var firstReady = c.routes.filter(function (r) { return r.status === 'ready'; })[0];
    var wait = firstReady ? getJSON('data/routes/' + firstReady.slug + '.json')
      .catch(function () { return null; }) : Promise.resolve(null);
    wait.then(function (routeData) {
      paintCity(app, data, c, slug, routeData);
    });
  }

  function paintCity(app, data, c, slug, readied) {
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
    // Description из шаблона «сколько ехать, что успеваете, сколько стоит» —
    // это один и тот же текст у 16 городов, и поиск видел 16 почти одинаковых
    // сниппетов. Собираем из фактов города: зацепка из intro + числа.
    // Бюджет 170 знаков: хук до 66, остальное — факты. Длиннее обрезается
    // в выдаче, и проверка audit-seo валит сборку.
    var cityHook = String(c.intro || '').split('. ')[0].replace(/\s*—\s*$/, '');
    if (cityHook.length > 66) cityHook = cityHook.slice(0, 64).replace(/[,\s]+\S*$/, '') + '…';
    var cityDesc = (cityHook ? cityHook + ' ' : '') +
      'Дорога ' + c.travelTime + ', билет от ' + c.priceFrom + ' ₽, день от ' + c.dayCost +
      ' ₽: расписание по часам и смета.';
    document.title = cityTitle;
    var md = document.querySelector('meta[name="description"]');
    if (md) md.setAttribute('content', cityDesc);
    setMeta({ title: cityTitle, description: cityDesc, ogKey: 'gorod-' + c.slug });
    injectCityLD(c);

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

    // Числа дня на странице города: расписание и смету раньше видел только
    // тот, кто уходил в маршрут. Страница города из-за этого была тонкой —
    // 2,5 тыс. знаков текста на весь город, и поиск считал её слабой.
    // Данные уже есть в JSON маршрута, выдумывать нечего.
    var dayData = null;
    var dayBlock = '';
    var moneyBlock = '';
    if (ready.length && readied) {
      dayData = readied;
      if (dayData.summary && dayData.summary.length) {
        dayBlock = '<section class="block"><h2>День по часам</h2>' +
          '<p class="section-lead">Коротко: когда выходить, когда поезд и когда вы дома.</p>' +
          '<div class="city-day">' + dayData.summary.map(function (s) {
            // «08:05 выход из дома» — время первым, оно и есть главное.
            // «поезд № 725Щ» — тут времени нет, значит жирным первое слово.
            var m = s.match(/^(\d{1,2}:\d{2})\s+(.+)$/);
            var head, tail;
            if (m) { head = m[1]; tail = m[2]; }
            else {
              var i = s.indexOf(' ');
              head = i > 0 ? s.slice(0, i) : s;
              tail = i > 0 ? s.slice(i + 1) : '';
            }
            return '<div class="cd-row"><b>' + esc(head) + '</b><span>' + esc(tail) + '</span></div>';
          }).join('') + '</div>' +
          (dayData.transportNote ? '<p class="cd-note">' + esc(dayData.transportNote) + '</p>' : '') +
          '</section>';
      }      if (dayData.budget && dayData.budget.length) {
        moneyBlock = '<section class="block"><h2>Из чего складывается сумма</h2>' +
          '<p class="section-lead">Нижняя граница на человека: билеты, вход и еда. Проверено ' +
          fmtDate(dayData.verified) + '.</p>' +
          '<div class="city-money">' + dayData.budget.map(function (b) {
            return '<div class="cm-row"><span class="lbl">' + esc(b.label) + '</span>' +
              '<span class="dots"></span><span class="val">' + rub(b.value) + '</span>' +
              (b.note ? '<em>' + esc(b.note) + '</em>' : '') + '</div>';
          }).join('') +
          (dayData.totalFrom ? '<div class="cm-row cm-total"><span class="lbl">Итого от</span>' +
            '<span class="dots"></span><span class="val">' + rub(dayData.totalFrom) + '</span></div>' : '') +
          '</div></section>';
      }
    }

    // «Как добраться» — из полей station/travelTime/travelMinutes/priceFrom.
    // Раньше эти числа были только в плашке справа мелким шрифтом, без
    // объяснения: от какого вокзала, сколько это в часах и минутах, сколько
    // стоит билет в одну сторону. Данные уже есть, выдумывать нечего.
    var howBlock = '';
    if (c.station && c.travelTime) {
      var minLine = '';
      if (c.travelMinutes) {
        var hMin = Math.floor(c.travelMinutes / 60), mMin = c.travelMinutes % 60;
        minLine = '<div class="hg-row"><b>' + hMin + ' ч' + (mMin ? ' ' + mMin + ' мин' : '') +
          '</b><span>дорога в одну сторону</span></div>';
      }
      howBlock = '<section class="block"><h2>Как добраться</h2>' +
        '<p class="section-lead">' + esc(fromWhere) + ' — прямой поезд, без пересадок.</p>' +
        '<div class="how-go">' +
        '<div class="hg-row"><b>' + esc(c.station) + '</b><span>вокзал и станция приезда</span></div>' +
        minLine +
        (c.priceFrom ? '<div class="hg-row"><b>от ' + rub(c.priceFrom) + '</b><span>билет в одну сторону, сидячий или плацкарт</span></div>' : '') +
        '<div class="hg-row"><b>от ' + rub(c.dayCost) + '</b><span>весь день на человека: билеты туда-обратно, вход и еда</span></div>' +
        '</div>' +
        // Ссылка на маршрут не отдельной кнопкой, а в тексте: человек, который
        // читает «как добраться», как раз ищет номера поездов и время.
        '<p class="cd-note">Номера поездов и время по шагам — в ' +
        (ready[0] ? '<a href="' + routeUrl(ready[0].slug) + '">маршруте «' + esc(ready[0].title) + '»</a>'
          : 'маршруте') + '. Цены проверены ' +
        fmtDate(data.updated) + ', перед поездкой сверьтесь.</p></section>';
    }

    // FAQ: вопросы, на которые у нас есть точный ответ в данных. Числа берём
    // только из JSON. FAQPage-разметку кладём ровно на то, что видно на
    // странице: скрытые вопросы — нарушение правил Google.
    var faqPairs = [];
    function faq(q, a) { if (q && a) faqPairs.push({ q: q, a: a }); }

    if (c.station && c.travelTime) {
      faq('Сколько ехать до ' + (c.nameGen || c.name) + ' ' + fromWhere + '?',
        c.travelTime + ' на прямом поезде, ' + c.station + '. Туда и обратно получается около ' +
        (c.travelMinutes ? Math.round(c.travelMinutes * 2 / 60) : '4') + ' часов в дороге, если ехать днём.');
    }
    if (c.priceFrom) {
      faq('Сколько стоит поездка в ' + (c.nameAcc || c.name) + ' на один день?',
        'Билет в одну сторону от ' + rub(c.priceFrom) + '. Весь день на человека — от ' + rub(c.dayCost) +
        ': дорога туда-обратно, входные билеты и еда.');
    }
    if (dayData && dayData.summary && dayData.summary.length) {
      var faqFirst = dayData.summary[0], faqLast = dayData.summary[dayData.summary.length - 1];
      faq('Во сколько выходить из дома и когда вернётесь?',
        'По готовому маршруту: «' + faqFirst + '», назад — «' + faqLast + '».');
    }
    if (dayData && dayData.transportNote) {
      var faqBack = dayData.transportNote.match(/Обратно\s*—\s*([^.]*)\./);
      if (faqBack) {
        faq('Какой поезд обратно?',
          'В маршруте заложен ' + faqBack[1].trim() + '. Номера и время сверяйте перед поездкой: график меняется по датам.');
      }
    }
    if (dayData && dayData.packing) {
      // packing в JSON — массив строк. Раньше он попадал в esc() целиком и
      // склеивался запятыми в одну кашу. Собираем обычным перечислением.
      var pack = (Array.isArray(dayData.packing) ? dayData.packing : [dayData.packing])
        .filter(function (x) { return x; }).map(function (x) {
          return String(x).trim().replace(/[.;]$/, "");
        });
      if (pack.length) faq('Что взять с собой?', pack.join('. ') + '.');
    }
    if (dayData && dayData.tip) faq('Что делать, если отстаю от графика?', dayData.tip);
    if (c.oneDay) {
      faq('Хватит ли одного дня?',
        'Да, если не пытаться объять всё: ' + c.oneDay + '.');
    }

    var faqBlock = '';
    if (faqPairs.length >= 3) {
      faqBlock = '<section class="block"><h2>Частые вопросы</h2>' +
        '<div class="faq">' + faqPairs.map(function (p) {
          return '<details class="faq-item"><summary>' + esc(p.q) + '</summary>' +
            '<p>' + esc(p.a) + '</p></details>';
        }).join('') + '</div></section>';
      injectFaqLD(faqPairs);
    }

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
      howBlock +

      '<section class="block" style="margin-top:32px">' +
      '<h2>Маршрут</h2>' +
      '<p class="section-lead">В ' + esc(c.nameIn || c.name) + ' ' + (ready.length > 1 ? 'есть готовые маршруты на ' + daysText + ' ' + plural(daysList[daysList.length - 1], 'день', 'дня', 'дней') : daysList.length === 1 ? 'готов маршрут на ' + daysText + ' ' + plural(daysList[0], 'день', 'дня', 'дней') : 'маршруты пока готовятся') + '. Расписание по часам: во сколько выйти, на чём ехать и сколько это стоит.</p>' +
      '<div class="dur-grid" style="margin-top:16px">' + durRows + '</div></section>' +

      '<section class="block"><h2>Что успеваешь в ' + esc(c.nameIn || c.name) + '</h2>' +
      '<p class="section-lead" style="margin-bottom:14px">Ключевые точки, которые есть в готовом маршруте.</p>' +
      '<div class="spots">' + c.spots.map(function (s) {
        return '<div class="spot"><b>' + esc(s.name) + '</b><span>' + esc(s.note) + '</span></div>';
      }).join('') + '</div></section>' +
      dayBlock +
      moneyBlock +
      faqBlock +

      '<div class="btn-row"><a class="btn ghost" href="' + homeUrl() + '">Все города</a>' +
      '<a class="btn" href="' + routeUrl((ready[0] || {}).slug || slug) + '">' +
      (ready.length ? 'Открыть готовый маршрут' : 'Посмотреть заготовку') + ICONS.arrow + '</a></div>' +
      // Прогулки по городу приезда. Их видят только те, кто уже на странице
      // этого города в разделе «прогулки»; со страницы поездки в тот же город
      // (Москва из Петербурга, Тверь из Петербурга) ссылки не было ни одной —
      // 10 готовых прогулок по Москве были недостижимы оттуда.
      walksNearCity(c.name) +
      nearSection('Ещё города ' + fromWhere,
        tripLinks(data, from, 6, c.slug), 'С тем же принципом: туда утром, обратно вечером.');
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
      // «Тверь за один день из Петербурга: расписание по часам и смета»
      // вместе с «| Поехали» не влезает в 60 знаков выдачи — город уезжает
      // за многоточие. Город отправления уже виден в крошках и в шапке,
      // поэтому в title он коротко: «из СПб».
      var titleCity = r.title.replace(/ из Петербурга$/, ' из СПб');
      var titleTail = ': по часам и смета | Поехали';
      // «Великий Новгород за один день» + хвост = 64 знака, и в выдаче
      // многоточие съедает город. «за день» короче на 4 знака и значит то же.
      if ((titleCity + titleTail).length > 62) {
        titleCity = titleCity.replace(' за один день', ' за день');
      }
      document.title = titleCity + titleTail;
      // Описание маршрута — из конкретных рейсов, а не из шаблона.
      // Раньше я брал первую фразу lead, но она часто обрывалась на середине
      // («Суздаль — единственный город в списке, куда нельзя…  поезд № 713М»):
      // обрезанный кусок плюс кусок расписания читались как мусор.
      // Расписание в transportNote одно и то же по форме у всех маршрутов,
      // поэтому разбираем его и собираем фразу целиком.
      var dep = r.transportNote.match(/Туда\s*—\s*поезд\s*№\s*([^,]+),\s*(\d{1,2}:\d{2})\s*→\s*(\d{1,2}:\d{2})/);
      var ret = r.transportNote.match(/Обратно\s*—\s*поезд\s*№\s*([^,]+),\s*(\d{1,2}:\d{2})\s*→\s*(\d{1,2}:\d{2})/);
      var routeDesc;
      if (dep && ret) {
        routeDesc = r.title + ': поезд № ' + dep[1].trim() + ' ' + dep[2] + ' → ' + dep[3] +
          ' туда, № ' + ret[1].trim() + ' ' + ret[2] + ' → ' + ret[3] + ' обратно. План по часам, карта и смета от ' +
          r.totalFrom + ' ₽.';
      } else {
        routeDesc = r.title + ': план по часам, карта и смета от ' + r.totalFrom + ' ₽ на человека.';
      }
      var md = document.querySelector('meta[name="description"]');
      if (md) md.setAttribute('content', routeDesc);
      setMeta({ title: r.title, description: routeDesc, ogKey: 'marshrut-' + r.slug });
      injectTripLD(r, city);

      citySidebar(data, city.slug);
      // FAQ маршрута — из его же цифр: во сколько поезд, сколько где стоим,
      // сколько всего, что в смете. Вопросы такие, какие задают в чате перед
      // поездкой, и ответ на каждый есть в JSON.
      var rq = [];
      var places = r.steps.filter(function (s) { return s.type === 'place'; }).length;
      var feeding = r.steps.filter(function (s) { return s.type === 'food'; }).length;
      if (dep && ret) {
        rq.push(['Во сколько поезд туда и обратно?',
          'Туда — № ' + dep[1].trim() + ' в ' + dep[2] + ', прибытие в ' + dep[3] + '. Обратно — № ' +
          ret[1].trim() + ' в ' + ret[2] + ', дома в ' + ret[3] + '. Номера и время сверяйте перед поездкой.']);
      }
      if (r.summary && r.summary.length) {
        // Время первой остановки-места: если её нет (маршрут из одних
        // переездов), фразу не собираем — «c undefined до 20:33» нельзя.
        var firstPlace = r.steps.filter(function (s) { return s.type === 'place'; })[0];
        if (firstPlace) {
          rq.push(['Сколько времени выходит на сам город?',
            'Из дома в ' + r.summary[0].split(' ')[0] + ', обратно к ' + r.steps[r.steps.length - 1].time +
            '. Первая точка — в ' + firstPlace.time + ', поезд домой в ' + (ret ? ret[2] : 'вечером') +
            ': ' + places + ' ' + plural(places, 'остановка', 'остановки', 'остановок') +
            ' и ' + feeding + ' ' + plural(feeding, 'перерыв', 'перерыва', 'перерывов') + ' на еду.']);
        }
      }
      if (r.totalFrom) {
        rq.push(['Из чего складывается ' + r.totalFrom + ' ₽?',
          r.budget.map(function (b) { return b.label.charAt(0).toLowerCase() + b.label.slice(1) + ' — ' + b.value + ' ₽'; }).join(', ') +
          '. Это нижняя граница: билеты по самому дешёвому классу, еда — столовая, а не ресторан.']);
      }
      if (r.tip) rq.push(['Что делать, если отстаю от плана?', r.tip]);
      if (r.packing && r.packing.length) {
        rq.push(['Что взять с собой?', r.packing.slice(0, 4).join('. ') + '.']);
      }

      var faqHtml = '';
      if (rq.length >= 3) {
        faqHtml = '<section class="block"><h2>Частые вопросы</h2><div class="faq">' +
          rq.map(function (p) {
            return '<details class="faq-item"><summary>' + esc(p[0]) + '</summary><p>' + esc(p[1]) + '</p></details>';
          }).join('') + '</div></section>';
        injectFaqLD(rq.map(function (p) { return { q: p[0], a: p[1] }; }));
      }

      app.innerHTML = routeHTML(r, city, faqHtml);
      bindRoute(app, r);
      // Перелинковка: с маршрута — соседние маршруты того же отправления и
      // прогулки по городу отправления. Без этого страница — лист в никуда.
      var nearHost = document.createElement('div');
      nearHost.className = 'near-host';
      nearHost.innerHTML =
        nearSection('Ещё маршруты из ' + whereFrom(rFrom),
          tripLinks(data, rFrom, 6, city.slug), 'Туда утром, обратно вечером — план на выходные.') +
        (rFrom === FROM_MSK
          ? nearSection('Остаться в Москве: прогулки пешком',
            walksLinks(walksNear({ city: FROM_MSK, slug: '', durationMin: 180 }, 5)),
            'Если на поезд не хочется: два-три часа по городу.')
          : '');
      if (nearHost.innerHTML) app.appendChild(nearHost);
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
  // Обрезать по границе слова, а не посреди слова. Многоточие съедает
  // один знак, поэтому предел чуть меньше целевого.
  function clip(text, max) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    if (t.length <= max) return t;
    var cut = t.slice(0, max - 1);
    var sp = cut.lastIndexOf(' ');
    if (sp > max * 0.6) cut = cut.slice(0, sp);
    return cut.replace(/[,;:.\-—–\s]+$/, '') + '…';
  }

  // Общий помощник: один блок JSON-LD на страницу.
  function injectLD(ld) {
    var old = document.querySelector('script[data-ld="page"]');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var el = document.createElement('script');
    el.type = 'application/ld+json';
    el.setAttribute('data-ld', 'page');
    el.textContent = JSON.stringify(ld);
    document.head.appendChild(el);
  }

  // FAQPage — отдельным блоком, потому что data-ld="page" занимает основная
  // разметка страницы и второй injectLD её затирает.
  function injectFaqLD(pairs) {
    var old = document.querySelector('script[data-ld="faq"]');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var el = document.createElement('script');
    el.type = 'application/ld+json';
    el.setAttribute('data-ld', 'faq');
    el.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: pairs.map(function (p) {
        return {
          '@type': 'Question',
          name: p.q,
          acceptedAnswer: { '@type': 'Answer', text: p.a }
        };
      })
    });
    document.head.appendChild(el);
  }

  // Хлебные крошки — не только для красоты в выдаче: у прогулок и городов
  // раньше не было никакой разметки, и поисковик видел просто текст.
  function crumbLD(items) {
    return {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: items.map(function (it, i) {
        return {
          '@type': 'ListItem',
          position: i + 1,
          name: it.name,
          item: it.url
        };
      })
    };
  }

  function placeLD(name, description, photo, opts) {
    var o = opts || {};
    var ld = {
      '@context': 'https://schema.org',
      '@type': 'TouristAttraction',
      name: name,
      description: description,
      address: { '@type': 'PostalAddress', addressCountry: 'RU', addressLocality: o.city || '' },
      isAccessibleForFree: o.free !== false
    };
    if (photo) ld.image = photo;
    if (o.geo) ld.geo = { '@type': 'GeoCoordinates', latitude: o.geo[1], longitude: o.geo[0] };
    return ld;
  }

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
      offers: {
        '@type': 'Offer',
        price: r.totalFrom,
        priceCurrency: 'RUB',
        // Без url offer неполный, и поиск не показывает цену в сниппете.
        url: PUBLIC_URL + '/marshrut/' + r.slug + '/'
      },
      provider: { '@type': 'Organization', name: 'Поехали' }
    };
    // Сколько длится вся поездка — сумма шагов плюс дорога туда и обратно.
    // Без этого поля страница маршрута «короче», чем она есть.
    if (r.steps && r.steps.length) {
      var stepMin = r.steps.reduce(function (sum, s) { return sum + (Number(s.duration) || 0); }, 0);
      if (stepMin > 0) ld.timeRequired = isoDuration(stepMin);
    }
    injectLD(ld);
    var crumbs = crumbLD([
      { name: 'Главная', url: PUBLIC_URL + '/' },
      { name: city.name, url: PUBLIC_URL + '/gorod/' + city.slug + '/' },
      { name: r.title, url: PUBLIC_URL + '/marshrut/' + r.slug + '/' }
    ]);
    var el2 = document.createElement('script');
    el2.type = 'application/ld+json';
    el2.setAttribute('data-ld', 'crumbs');
    el2.textContent = JSON.stringify(crumbs);
    document.head.appendChild(el2);
  }

  // Прогулка: маршрут + его точки. У прогулок разметки не было вообще,
  // хотя это самый «гуглимый» тип страницы — «что посмотреть в Коломне».
  function injectWalkLD(w) {
    var places = (w.steps || []).filter(function (s) { return s.type !== 'walk'; });
    var ld = {
      '@context': 'https://schema.org',
      '@type': 'TouristTrip',
      name: w.title,
      description: w.lead,
      touristType: 'самостоятельная прогулка',
      itinerary: {
        '@type': 'ItemList',
        numberOfItems: places.length,
        itemListElement: places.map(function (s, i) {
          return {
            '@type': 'ListItem',
            position: i + 1,
            item: placeLD(s.title, s.note || '', null, {
              city: w.city,
              free: !(s.price > 0)
            })
          };
        })
      },
      provider: { '@type': 'Organization', name: 'Поехали' }
    };
    if (w.distanceKm) ld.distance = { '@type': 'QuantitativeValue', value: w.distanceKm, unitCode: 'KMT' };
    if (w.durationMin) ld.timeRequired = isoDuration(w.durationMin);
    if (!(w.price > 0)) ld.isAccessibleForFree = true;
    injectLD(ld);

    var el2 = document.createElement('script');
    el2.type = 'application/ld+json';
    el2.setAttribute('data-ld', 'crumbs');
    el2.textContent = JSON.stringify(crumbLD([
      { name: 'Главная', url: PUBLIC_URL + '/' },
      { name: 'Прогулки', url: PUBLIC_URL + '/' },
      { name: w.title, url: PUBLIC_URL + '/progulka/' + w.slug + '/' }
    ]));
    document.head.appendChild(el2);
  }

  // Город-направление: «Тула — маршрут на 1 день».
  function injectCityLD(c) {
    var ld = {
      '@context': 'https://schema.org',
      '@type': 'TouristDestination',
      name: c.name,
      description: c.intro || c.oneDay || '',
      touristType: 'поездка на выходные',
      address: {
        '@type': 'PostalAddress',
        addressCountry: 'RU',
        addressLocality: c.name,
        addressRegion: c.region || ''
      }
    };
    if (c.photo) ld.image = PUBLIC_URL + '/assets/img/' + c.photo;
    if (c.coords) {
      var ll = String(c.coords).split(',');
      if (ll.length === 2) {
        ld.geo = { '@type': 'GeoCoordinates', longitude: Number(ll[0]), latitude: Number(ll[1]) };
      }
    }
    if (c.routes && c.routes.length) {
      // includesAttraction — список достопримечательностей, а не поездок.
      // TouristTrip здесь неверный тип: поиск его не поймёт как «что посмотреть».
      ld.includesAttraction = c.routes.filter(function (r) { return r.status === 'ready'; }).map(function (r) {
        return { '@type': 'TouristAttraction', name: r.title || c.name, url: PUBLIC_URL + '/marshrut/' + r.slug + '/' };
      });
    }
    injectLD(ld);

    var el2 = document.createElement('script');
    el2.type = 'application/ld+json';
    el2.setAttribute('data-ld', 'crumbs');
    el2.textContent = JSON.stringify(crumbLD([
      { name: 'Главная', url: PUBLIC_URL + '/' },
      { name: c.name, url: PUBLIC_URL + '/gorod/' + c.slug + '/' }
    ]));
    document.head.appendChild(el2);
  }

  function stepHTML(s) {
    var price = s.price > 0 ? '<span class="price">' + rub(s.price) + '</span>' : '<span class="price">бесплатно</span>';
    var dur = s.duration > 0 ? '<span>' + ICONS.clockSmall + hm(s.duration) + '</span>' : '';
    // «По пути» — то, что человек видит по дороге. Не отдельная остановка,
    // а маленькие зацепки на линии: ДК, мост, сад, мимо которых просто идёшь.
    var sights = '';
    if (s.sights && s.sights.length) {
      sights = '<div class="st-sights">' + s.sights.map(function (x) {
        return '<div class="sight">' +
          '<span class="sight-stem" aria-hidden="true"></span>' +
          '<div class="sight-body">' +
          '<span class="sight-tag">по пути</span>' +
          '<b class="sight-name">' + esc(x.name) + '</b>' +
          (x.note ? '<p class="sight-note">' + esc(x.note) + '</p>' : '') +
          '<p class="sight-fact">' + esc(x.fact) +
          ' <a class="sight-src" href="' + esc(x.url) + '" target="_blank" rel="noopener">Википедия</a></p>' +
          '</div></div>';
      }).join('') + '</div>';
    }
    // «Что это за место»: короткая справка из Википедии со ссылкой.
    // Без неё таймлайн — список названий, и человек не понимает, куда пришёл.
    var fact = '';
    if (s.fact && s.fact.text) {
      fact = '<div class="st-fact">' +
        '<span class="st-fact-tag">что это за место</span>' +
        '<p class="st-fact-text">' + esc(s.fact.text) + '</p>' +
        '<a class="st-fact-src" href="' + esc(s.fact.url) + '" target="_blank" rel="noopener">Википедия</a>' +
        '</div>';
    }
    return '<div class="step" data-type="' + esc(s.type) + '">' +
      '<div class="st-time">' + esc(s.time) + '</div>' +
      '<div class="st-rail"><span class="st-dot"></span></div>' +
      '<div class="st-card"><div class="st-top"><span class="st-type">' + esc(TYPE_LABEL[s.type] || s.type) + '</span>' +
      '<h3 class="st-title">' + esc(s.title) + '</h3></div>' +
      '<p class="st-note">' + esc(s.note) + '</p>' +
      fact +
      sights +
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

  function routeHTML(r, city, faqHtml) {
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
      (faqHtml || '') +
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

  /* ---------- Перелинковка ---------- */
  // Внутренние ссылки — бесплатный способ показать поиску, что на сайте
  // полсотни страниц, а человеку — что рядом есть ещё маршруты. Раньше со
  // страницы прогулки вели только меню и «на главную»: тупик и для того,
  // и для другого.
  function nearLink(url, name, meta) {
    return '<a class="near-card" href="' + url + '">' +
      '<b>' + esc(name) + '</b>' +
      (meta ? '<span>' + esc(meta) + '</span>' : '') + '</a>';
  }

  function nearSection(head, links, lead, id) {
    if (!links || !links.length) return '';
    return '<section class="block near"' + (id ? ' id="' + id + '"' : '') + '><h2>' + esc(head) + '</h2>' +
      (lead ? '<p class="section-lead">' + esc(lead) + '</p>' : '') +
      '<div class="near-grid">' + links.join('') + '</div></section>';
  }

  function walkMeta(w) {
    var parts = [hm(w.durationMin)];
    if (w.distanceKm) parts.push(String(w.distanceKm).replace('.', ',') + ' км');
    parts.push(w.price > 0 ? 'вход от ' + rub(w.price) : 'бесплатно');
    return parts.join(' · ');
  }

  // Похожие прогулки того же города: сначала близкие по длительности, а не
  // первые по алфавиту — иначе рядом с двухчасовой прогулкой встаёт
  // пятичасовая, и это выглядит случайным набором.
  // Соседи по городу. Раньше брал 4 ближайших по длительности — и самая
  // короткая прогулка (spb-neva-vecher, 2 ч 38 мин) не попадала ни к кому в
  // список: для всех остальных она «самая далёкая». Страница с нулём входящих
  // ссылок живёт на одном sitemap'е. Кладём пять, и первыми — самая короткая
  // и самая длинная: так в графе нет тупиков, а не только «похожие по часам».
  function walksNear(w, limit) {
    var others = WALKS.filter(function (x) { return x.city === w.city && x.slug !== w.slug; });
    if (!others.length) return [];
    var short = others.slice().sort(function (a, b) { return a.durationMin - b.durationMin; })[0];
    var long = others.slice().sort(function (a, b) { return b.durationMin - a.durationMin; })[0];
    var rest = others.slice().sort(function (a, b) {
      return Math.abs(a.durationMin - w.durationMin) - Math.abs(b.durationMin - w.durationMin);
    });
    var out = [];
    [short, long].concat(rest).forEach(function (x) {
      if (out.length < (limit || 5) && out.indexOf(x) === -1) out.push(x);
    });
    return out;
  }

  function walksLinks(list) {
    return list.map(function (w) { return nearLink(walkUrl(w.slug), w.titleShort || w.title, walkMeta(w)); });
  }

  // Прогулки по городу приезда — со страницы поездки в этот город.
  // c.name в данных — «Москва», «Тверь», а w.city — «Москва»/«Санкт-Петербург»,
  // то есть сравниваем по названию, а не по slug: у поездки и прогулки
  // слаг один и тот же только для Москвы.
  function walksNearCity(cityName) {
    var list = WALKS.filter(function (w) { return w.city === cityName; });
    if (!list.length) return '';
    return nearSection('Прогулки по ' + (cityName === 'Санкт-Петербург' ? 'Петербургу' : cityName) +
      ' — без вокзала',
      walksLinks(list.slice(0, 6)),
      'Если остаётесь в городе или хотите второй день: ' + list.length + ' маршрутов на 2–6 часов без билетов.');
  }

  // Города того же отправления — с готовым маршрутом, иначе ссылка ведёт в
  // заготовку, и это обманка.
  function tripLinks(data, from, limit, excludeSlug) {
    return data.cities.filter(function (c) {
      return (c.from || FROM_MSK) === from && c.slug !== excludeSlug &&
        c.routes.some(function (r) { return r.status === 'ready'; });
    }).slice(0, limit || 6).map(function (c) {
      return nearLink(cityUrl(c.slug), c.name, c.travelTime + ' в пути из ' + (from === FROM_SPB ? 'Петербурга' : 'Москвы'));
    });
  }

  function whereFrom(from) { return from === FROM_SPB ? 'Петербурга' : 'Москвы'; }

  /* ---------- Sidebar ---------- */
  function citySidebar(data, active, onlyFrom) {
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
    // На странице прогулки город отправления уже известен. Показывать рядом
    // города из другого города — приглашение в тупик: из Петербурга в Тулу
    // никто не поедет «на выходные».
    if (onlyFrom === FROM_SPB) { msk = []; } else if (onlyFrom === FROM_MSK) { spb = []; }
    var html = '';
    if (msk.length) html += '<p class="side-group">Из Москвы</p>' + msk.map(link).join('');
    if (spb.length) html += '<p class="side-group">Из Петербурга</p>' + spb.map(link).join('');
    side.innerHTML = html;

    var chips = document.getElementById('cityChips');
    if (chips) {
      var list = chipsList();
      chips.innerHTML = list.map(function (c) {
        var current = c.slug === active;
        return '<a href="' + cityUrl(c.slug) + '"' + (current ? ' aria-current="page"' : '') + '>' + esc(c.name) + '</a>';
      }).join('');
    }
    function chipsList() {
      if (onlyFrom === FROM_SPB) return citiesFrom(data.cities, FROM_SPB);
      if (onlyFrom === FROM_MSK) return citiesFrom(data.cities, FROM_MSK);
      return data.cities;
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

  /* ---------- Прогулка ---------- */
  // Прогулка — тот же маршрут, только без транспорта между городами.
  // Поэтому таймлайн, смета и карта собираются теми же функциями, что
  // и у поездки: stepHTML, dayGroups, printDayTable.
  // Полоса фотографий на странице прогулки: те же места, что в коллаже,
  // но крупно и с честной подписью «автор, лицензия» — фотографии чужие,
  // и это должно быть видно, а не спрятано в метаданные.
  function walkGallery(w) {
    var c = COLLAGES[w.slug];
    if (!c || !c.length) return '';
    var tiles = c.map(function (p) {
      var credit = [p.artist, p.license].filter(Boolean).join(', ');
      // width/height обязательны: без них браузер не знает пропорции, картинка
      // встаёт после загрузки и сдвигает весь текст ниже (CLS в Lighthouse).
      // Размеры берём из данных — фото с Викисклада бывают любых пропорций
      // (400×169, 400×599), и одна константа на всех их бы сплющила.
      // Пишет их scripts/build-walk-collages.mjs.
      var dim = (p.w && p.h) ? ' width="' + p.w + '" height="' + p.h + '"' : '';
      return '<figure class="wg-item">' +
        '<img src="assets/img/' + esc(p.file) + '" alt="' + esc(p.label || p.place) + '"' + dim + ' loading="lazy" decoding="async">' +
        '<figcaption><span>' + esc(p.label || p.place) + '</span>' +
        (credit ? '<em>' + esc(credit) + '</em>' : '') +
        '</figcaption></figure>';
    }).join('');
    var first = c[0];
    return '<div class="wg">' +
      '<div class="wg-head"><h2>Что увидите</h2>' +
      '<span class="wg-cap">Фотографии мест по маршруту — главные снимки статей Википедии' +
      (first && first.page ? '. <a href="' + esc(first.page) + '" target="_blank" rel="noopener nofollow">Викисклад</a>' : '') +
      '</span></div>' +
      '<div class="wg-grid" data-n="' + c.length + '">' + tiles + '</div>' +
      '</div>';
  }

  function renderWalk(app, data, slug) {
    var w = null;
    for (var i = 0; i < WALKS.length; i++) if (WALKS[i].slug === slug) { w = WALKS[i]; break; }
    if (!w) {
      paintNotFound(app, 'Прогулка не найдена', 'Такой прогулки пока нет — они только собираются. Готовые поездки по часам ждут на главной.');
      return;
    }
    var from = w.city === FROM_SPB ? FROM_SPB : FROM_MSK;
    paintDepartureBar(from, MODE_WALK);
    citySidebar(data, '', from);

    var groups = dayGroups(w.steps || []);
    var dayLabels = w.dayLabels || {};

    // FAQ прогулки — из своих же чисел. Вопросы, которые задают перед
    // выходом из дома: сколько идти, где начать, нужно ли платить, во
    // сколько лучше выйти. Все ответы есть в JSON прогулки.
    var wq = [];
    if (w.durationMin) {
      wq.push(['Сколько идти и сколько километров?',
        hm(w.durationMin) + (w.distanceKm ? ' и ' + String(w.distanceKm).replace('.', ',') + ' км' : '') +
        ' в ' + (w.pace === 'active' ? 'активном темпе, с остановками на фото' :
          w.pace === 'medium' ? 'среднем темпе' : 'спокойном темпе, без спешки') + '.']);
    }
    if (w.start && w.start.name) {
      // howToGet начинается с «Начало на Смоленской площади» — повторять
      // «старт — Смоленская площадь» перед ним значит сказать два раза.
      wq.push(['Где начинать и где заканчивать?',
        'Старт — ' + w.start.name + (w.finish ? ', финиш — ' + w.finish.name + '. ' : '. ') +
        (w.howToGet || '')]);
    }
    if (w.budget && w.budget.length) {
      var wsum = w.budget.reduce(function (a, b) { return a + (b.value || 0); }, 0);
      wq.push(['Сколько денег нужно?',
        w.price > 0
          ? 'Вход от ' + rub(w.price) + ' на человека, плюс по смете ' + w.budget.map(function (b) {
              return b.label.toLowerCase() + ' — ' + b.value + ' ₽';
            }).join(', ') + '. Всего около ' + rub(wsum) + '.'
          : 'Вход бесплатный. По смете — ' + w.budget.map(function (b) {
              return b.label.toLowerCase() + ' — ' + b.value + ' ₽';
            }).join(', ') + '. Можно пройти и за ноль, если не заходить в кафе.']);
    }
    if (w.bestTime) {
      var when = { day: 'днём', evening: 'вечером', morning: 'утром' }[w.bestTime] || w.bestTime;
      // tip начинается с заглавной («На Арбате много…»), а идёт после
      // двоеточия — строчная буква читается нормально, заглавная режет глаз.
      var tipText = (w.tip || '').replace(/^(\S)/, function (c) { return c.toLowerCase(); });
      wq.push(['Когда лучше идти?', 'Лучше ' + when + ': ' + (tipText || 'так меньше людей и лучше свет для фото')]);
    }
    if (w.packing && w.packing.length) {
      wq.push(['Что взять?', w.packing.join('. ') + '.']);
    }
    if (w.steps && w.steps.length) {
      wq.push(['Сколько остановок в маршруте?',
        w.steps.length + ' ' + plural(w.steps.length, 'точка', 'точки', 'точек') +
        ' по порядку, с временем на каждую. Можно идти по часам, а можно переставлять места.']);
    }
    var wFaq = '';
    if (wq.length >= 3) {
      wFaq = '<section class="block near"><h2>Частые вопросы</h2><div class="faq">' +
        wq.map(function (p) {
          return '<details class="faq-item"><summary>' + esc(p[0]) + '</summary><p>' + esc(p[1]) + '</p></details>';
        }).join('') + '</div></section>';
      injectFaqLD(wq.map(function (p) { return { q: p[0], a: p[1] }; }));
    }

    var days = groups.map(function (g) {
      return '<section class="day-block" aria-label="' + esc(dayLabels[g.day] || 'Прогулка') + '">' +
        '<div class="day-head"><h2>' + esc(dayLabels[g.day] || 'Прогулка') + '</h2>' +
        '<span>' + daySpan(g) + '</span></div>' +
        '<div class="timeline">' + g.steps.map(stepHTML).join('') + '</div></section>';
    }).join('');

    var budget = (w.budget || []).map(function (b) {
      return '<div class="budget-row"><span class="lbl">' + esc(b.label) + '</span>' +
        '<span class="dots"></span><span class="val">' + rub(b.value) + '</span></div>';
    }).join('');

    var mapBlock = '';
    if (w.map && w.map.ll) {
      var mapUrl = 'https://yandex.ru/maps/?ll=' + encodeURIComponent(w.map.ll) + '&z=' + (w.map.z || 14);
      var pt = (w.map.points || []).map(function (p) { return 'pt=' + encodeURIComponent(p.ll) + ',pm2gnm'; }).join('&');
      // Линия маршрута по реальным тротуарам: pl= рисует путь, а не
      // «между точками по прямой». Если геометрии нет — карта с точками.
      var pl = '';
      if (w.map.path && w.map.path.length > 1) {
        var flat = w.map.path.map(function (c) { return c[0] + ',' + c[1]; }).join(',');
        pl = '&pl=' + encodeURIComponent('c:0E6E5C,w:4,' + flat);
      }
      var mapImg = 'https://static-maps.yandex.ru/1.x/?ll=' + encodeURIComponent(w.map.ll) + '&z=' + (w.map.z || 14) +
        '&size=650,340&l=map' + (pt ? '&' + pt : '') + pl;
      mapBlock = '<section class="block"><h2>На карте</h2>' +
        '<div class="map-box"><a href="' + esc(mapUrl) + '" target="_blank" rel="noopener" aria-label="Открыть прогулку на Яндекс Картах">' +
        '<img src="' + esc(mapImg) + '" width="650" height="340" alt="Карта прогулки: ' + esc(w.title) + '">' +
        '</a></div>' +
        '<div class="map-cap"><span>Зелёная линия — путь по тротуарам, точки — остановки. Клик открывает Яндекс Карты.</span><span>Схема, не навигация</span></div></section>';
    }

    // «Прогулка по Москве» в title висит в конце и вытесняет название:
    // в выдаче важнее «о чём», а город виден в крошках. Короткий хвост.
    // В выдаче важнее «о чём», чем «прогулка по Москве»: город виден в крошках
    // и в eyebrow. titleShort уже короткий, режем только если его нет.
    document.title = clip(w.titleShort || w.title, 40) + ' — прогулка | Поехали';
    // Описание до 155 знаков: Гугл показывает примерно столько, остальное
    // обрезает многоточием. Раньше сюда шёл весь вводный абзац (300–480
    // знаков), и в выдаче обрубок кончался на полуслове.
    var leadTxt = clip(w.lead || w.title, 118);
    var tail = hm(w.durationMin) + (w.distanceKm ? ', ' + String(w.distanceKm).replace('.', ',') + ' км' : '') + '.';
    // Если абзац обрезан, «…» и « — » рядом дают «пруды… — 3 ч» — в выдаче
    // это выглядит как сбой. Обрезанный текст продолжаем через точку-разделитель.
    var desc = (/…$/.test(leadTxt) ? leadTxt.replace(/…$/, ' · ') : leadTxt + ' — ') + tail;
    // В мета-описании неразрывные пробелы не нужны: это текст для выдачи,
    // а не абзац вёрстки. Иначе Гугл получает «4&nbsp;ч&nbsp;43&nbsp;мин».
    desc = desc.replace(/\u00A0/g, ' ');
    var md = document.querySelector('meta[name="description"]');
    if (md) md.setAttribute('content', desc);
    setMeta({ title: w.title, description: desc, ogKey: 'progulka-' + w.slug });
    injectWalkLD(w);

    app.innerHTML =
      '<nav class="crumbs" aria-label="Хлебные крошки"><a href="' + homeUrl() + '">Главная</a>' +
      ICONS.arrow + '<span class="now">' + esc(w.title) + '</span></nav>' +

      '<header class="rt-hero">' +
      '<span class="eyebrow">' + esc(w.city) + '<span class="dot"></span>прогулка</span>' +
      '<h1>' + esc(w.title) + '</h1>' +
      '<p class="lead">' + esc(w.lead || '') + '</p>' +
      (w.verified ? '<div class="verified">' + ICONS.check + '<span>Точки и цены проверены <b>' + fmtDate(w.verified) + '</b>. Перед выходом сверьтесь с часами работы.</span></div>' : '') +
      (w.howToGet ? '<div class="howto"><b>Как добраться до старта</b><p>' + esc(w.howToGet) + '</p></div>' : '') +
      '<div class="rt-summary">' +
      '<div class="rs-item"><b>' + hm(w.durationMin) + '</b><span>идти</span></div>' +
      (w.distanceKm ? '<div class="rs-item"><b>' + String(w.distanceKm).replace('.', ',') + ' км</b><span>путь</span></div>' : '') +
      '<div class="rs-item"><b>' + (w.price > 0 ? rub(w.price) : 'бесплатно') + '</b><span>вход</span></div>' +
      '</div>' +
      '<div class="rt-actions">' +
      '<button class="btn" type="button" id="pdfBtn">' + ICONS.print + 'Скачать PDF</button>' +
      '<a class="btn ghost" href="' + homeUrl() + '">Все прогулки</a>' +
      '<span class="hint">PDF открывается через «Печать» → «Сохранить как PDF»</span>' +
      '</div>' +
      walkGallery(w) +
      '</header>' +

      '<div class="rt-grid" data-days="1">' +
      '<div class="rt-main">' + (days || '<div class="empty"><p>Таймлайн этой прогулки ещё собирается.</p></div>') +
      (mapBlock ? '<div class="rt-extra">' + mapBlock + '</div>' : '') +
      (w.tip ? '<section class="block"><h2>Если не успеваете</h2><div class="callout"><b>План Б.</b> ' + esc(w.tip) + '</div></section>' : '') +
      (w.packing && w.packing.length ? '<section class="block"><h2>Что взять</h2><ul class="pack">' +
        w.packing.map(function (p) { return '<li>' + ICONS.check + '<span>' + esc(p) + '</span></li>'; }).join('') + '</ul></section>' : '') +
      '</div>' +
      '<aside class="rt-aside">' +
      '<div class="panel"><div class="panel-h">Сколько стоит</div>' +
      budget +
      '<p class="total-note">Вход и билеты на человека. Еда и напитки — отдельно.</p></div>' +
      '<div class="panel"><div class="panel-h">Коротко</div><div class="mini-facts">' +
      '<div class="mini-fact"><span>Город</span><b>' + esc(w.city) + '</b></div>' +
      '<div class="mini-fact"><span>Шагов</span><b>' + (w.steps || []).length + '</b></div>' +
      '<div class="mini-fact"><span>Темп</span><b>' + esc(w.pace === 'active' ? 'активный' : w.pace === 'medium' ? 'средний' : 'спокойный') + '</b></div>' +
      '</div></div></aside>' +
      '</div>' +
      nearSection('Ещё прогулки по ' + (w.city === FROM_SPB ? 'Петербургу' : 'Москве'),
        walksLinks(walksNear(w, 5)), 'Похожие по времени — чтобы не читать всё подряд.') +
      wFaq +
      nearSection('А если на все выходные — за город',
        tripLinks(data, from, 6), 'Поездки на день из ' + whereFrom(from) + ' с расписанием по часам.');

    var pdf = document.getElementById('pdfBtn');
    if (pdf) pdf.addEventListener('click', function () { window.print(); });
  }

  /* ---------- Boot ---------- */
  function boot() {
    var page = document.body.getAttribute('data-page');
    var app = document.getElementById('app');
    // Вложенные адреса (/gorod/tula/) отдают ту же страницу, но slug берём из пути.
    var info = routeInfo();
    if (info.page) page = info.page;
    var taxReady = getJSON('data/taxonomy.json').then(function (t) { TAX = t; })
      .catch(function () { TAX = null; });
    var walksReady = getJSON('data/walks.json').then(function (w) { WALKS = (w && w.walks) || []; })
      .catch(function () { WALKS = []; });
    // Коллажи необязательны: если файла нет, карточки просто останутся
    // с градиентом, а не с битыми картинками.
    var collagesReady = getJSON('data/walk-collages.json').then(function (c) { COLLAGES = c || {}; })
      .catch(function () { COLLAGES = {}; });
    Promise.all([taxReady, walksReady, collagesReady]).then(function () {
      return getJSON('data/cities.json');
    }).then(function (data) {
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
      else if (page === 'walk') renderWalk(app, data, info.slug);
      else if (page === 'how') { citySidebar(data, ''); }
      else if (page) { citySidebar(data, ''); paintNotFound(app, 'Страница не найдена'); }
      var y = document.getElementById('year');
      if (y) y.textContent = new Date().getFullYear();
      var upd = document.querySelectorAll('[data-updated]');
      upd.forEach(function (el) { el.textContent = fmtDate(data.updated); });
    }).catch(function (err) {
      console.error(err);
      // Нет сети или данные не пришли: вместо голого «не удалось загрузить»
      // показываем понятную плашку с мини-игрой. Текст остаётся доступным.
      if (app && page !== 'how') {
        if (window.TripsOffline && window.TripsOffline.show) {
          window.TripsOffline.show(app, err && err.message);
        } else {
          paintNotFound(app, 'Не удалось загрузить данные', err.message);
        }
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
