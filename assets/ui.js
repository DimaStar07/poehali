/* Оформление: переходы между страницами, появление блоков, живая шапка,
   слайды в hero и офлайн-режим с мини-игрой. Всё необязательное:
   без этого файла сайт работает как раньше. */
(function () {
  'use strict';

  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- 1. Переходы между страницами ---------- */
  function initPageTransitions() {
    document.documentElement.classList.add('page-entering');
    window.addEventListener('pageshow', function () {
      document.documentElement.classList.remove('page-leaving');
    });

    var bar = document.createElement('div');
    bar.className = 'page-bar';
    document.body.appendChild(bar);

    function isInternal(a, e) {
      if (!a || !a.getAttribute) return false;
      var href = a.getAttribute('href');
      if (!href) return false;
      if (a.target && a.target !== '_self') return false;
      if (e && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)) return false;
      if (/^(mailto:|tel:|javascript:|#)/i.test(href)) return false;
      if (/^https?:\/\//i.test(href)) {
        try { if (new URL(href).host !== location.host) return false; } catch (err) { return false; }
      }
      // На тот же адрес (якорь) — не перезагружаем.
      var u;
      try { u = new URL(href, location.href); } catch (err) { return false; }
      if (u.pathname === location.pathname && u.search === location.search) return false;
      return true;
    }

    document.addEventListener('click', function (e) {
      if (reduceMotion) return;
      var a = e.target && e.target.closest ? e.target.closest('a') : null;
      if (!isInternal(a, e)) return;
      bar.classList.remove('done');
      bar.classList.add('on');
      document.documentElement.classList.add('page-leaving');
    });

    // Кнопка «назад» из кеша браузера: снимаем уход, иначе страница пустая.
    window.addEventListener('pageshow', function (e) {
      if (e.persisted) {
        document.documentElement.classList.remove('page-leaving');
        bar.classList.remove('on');
      }
    });
  }

  /* ---------- 2. Шапка при прокрутке ---------- */
  function initStickyHeader() {
    var bar = document.querySelector('.topbar');
    if (!bar) return;
    var on = false;
    function check() {
      var need = window.scrollY > 8;
      if (need !== on) {
        on = need;
        bar.classList.toggle('scrolled', on);
      }
    }
    window.addEventListener('scroll', check, { passive: true });
    check();
  }

  /* ---------- 3. Появление блоков ---------- */
  // Класс .reveal ставит только скрипт: без JS текст остаётся видимым,
  // и поисковик видит обычную страницу.
  function initReveal() {
    if (reduceMotion || !('IntersectionObserver' in window)) return;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add('in');
          io.unobserve(en.target);
        }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.06 });

    var SEL = 'section, .block, .info-grid, .cp-facts, .dur-grid, .spots, .ask-form, #ownCity, #tripBuild, .found';

    function mark(root) {
      if (!root || !root.querySelectorAll) return;
      root.querySelectorAll(SEL).forEach(function (el) {
        if (el.classList.contains('reveal') || el.closest('.hero-stage')) return;
        if (el.matches('.city-grid, #cityGrid, #walkGrid')) return;
        // Блок выше экрана уже «прочитан»: прятать его бессмысленно,
        // а пустое место при прокрутке вверх выглядит поломкой.
        if (el.getBoundingClientRect().bottom < 0) return;
        el.classList.add('reveal');
        io.observe(el);
      });
    }

    mark(document);

    // Приложение рисует содержимое после загрузки данных — подхватываем.
    var app = document.getElementById('app');
    if (app && 'MutationObserver' in window) {
      var mo = new MutationObserver(function (list) {
        var added = false;
        list.forEach(function (m) { if (m.addedNodes && m.addedNodes.length) added = true; });
        if (added) mark(app);
      });
      mo.observe(app, { childList: true, subtree: false });
    }

    // Страховка: если наблюдатель почему-то не сработал, через 2,5 с
    // показываем всё, что ещё спрятано. Пустых экранов быть не должно.
    setTimeout(function () {
      document.querySelectorAll('.reveal:not(.in)').forEach(function (el) {
        var r = el.getBoundingClientRect();
        if (r.top < window.innerHeight) el.classList.add('in');
      });
    }, 2500);
  }

  /* ---------- 4. Слайды в hero ---------- */
  var heroTimer = 0;
  var heroIndex = 0;
  var heroPaused = false;

  function heroNodes() {
    return {
      slides: Array.prototype.slice.call(document.querySelectorAll('.hero-slide')),
      dots: Array.prototype.slice.call(document.querySelectorAll('.hero-dots button')),
      credit: document.getElementById('heroCredit')
    };
  }

  function showHero(n) {
    var nodes = heroNodes();
    if (!nodes.slides.length) return;
    heroIndex = (n + nodes.slides.length) % nodes.slides.length;
    nodes.slides.forEach(function (s, k) { s.classList.toggle('on', k === heroIndex); });
    nodes.dots.forEach(function (d, k) { d.setAttribute('aria-current', k === heroIndex ? 'true' : 'false'); });
    if (nodes.credit) {
      var s = nodes.slides[heroIndex];
      if (s && s.dataset.label) nodes.credit.textContent = s.dataset.label;
    }
  }

  function startHeroTimer() {
    if (heroTimer) clearInterval(heroTimer);
    if (reduceMotion) return;
    heroTimer = setInterval(function () {
      if (heroPaused || document.hidden) return;
      var nodes = heroNodes();
      if (nodes.slides.length > 1) showHero(heroIndex + 1);
    }, 6500);
  }

  function initHeroSlides() {
    var stage = document.querySelector('.hero-stage');
    if (!stage) return;

    // Клики по точкам: делегирование, потому что точки пересобираются.
    var dotsWrap = document.getElementById('heroDots');
    if (dotsWrap) {
      dotsWrap.addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (!b) return;
        var list = Array.prototype.slice.call(dotsWrap.children);
        showHero(list.indexOf(b));
        startHeroTimer();
      });
    }

    stage.addEventListener('mouseenter', function () { heroPaused = true; });
    stage.addEventListener('mouseleave', function () { heroPaused = false; });

    showHero(0);
    startHeroTimer();
  }

  /* 4б. Кадры под выбранный город отправления.
     Фотографии берём из data/cities.json — те же, что на карточках, поэтому
     кадр в hero честно соответствует городу, а не «атмосферной картинке». */
  function initHeroCities() {
    var wrap = document.getElementById('heroSlides');
    var dots = document.getElementById('heroDots');
    if (!wrap || !dots) return;

    var base = (function () {
      var m = location.pathname.match(/^(.*?)\/(gorod|marshrut|progulka)\/[^/]+\/?$/);
      if (m) return m[1] + '/';
      var m2 = location.pathname.match(/^(.*\/)[^/]*$/);
      return m2 ? m2[1] : '/';
    })();

    function label(c) {
      return c.name + ' · фото города';
    }

    function paintCities(cities, dep) {
      var from = dep === 'spb' ? 'Санкт-Петербург' : 'Москва';
      var list = cities.filter(function (c) { return (c.from || 'Москва') === from && c.photo; }).slice(0, 5);
      if (!list.length) return;
      // Путь относительный: на собранных страницах его разрешает <base>,
      // на локальном сервере — сам адрес страницы.
      wrap.innerHTML = list.map(function (c, i) {
        return '<div class="hero-slide' + (i === 0 ? ' on' : '') + '" data-label="' + label(c) + '"' +
          ' style="background-image:url(\'assets/img/' + c.photo + '\')"></div>';
      }).join('');
      dots.innerHTML = list.map(function (c, i) {
        return '<button type="button" aria-current="' + (i === 0 ? 'true' : 'false') + '" aria-label="' + c.name + '"></button>';
      }).join('');
      showHero(0);
      startHeroTimer();
    }

    var saved = '';
    try { saved = localStorage.getItem('trips:dep') || ''; } catch (e) { saved = ''; }

    fetch(base + 'data/cities.json', { cache: 'force-cache' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.cities) return;
        paintCities(d.cities, saved);
        // Переключение города на главной: кадры должны смениться вместе с ним.
        document.addEventListener('click', function (e) {
          var b = e.target.closest && e.target.closest('[data-dep]');
          if (b) paintCities(d.cities, b.dataset.dep);
        });
      })
      .catch(function () { /* остаются статические кадры из шаблона */ });
  }

  /* ---------- 5. Офлайн: плашка и мини-игра ---------- */
  var OFFLINE_HTML =
    '<div class="offline-block">' +
      '<div class="offline-head">' +
        '<span class="offline-kicker">нет связи</span>' +
        '<h2>Пока поезд стоит</h2>' +
        '<p>Данные не загрузились: похоже, интернета нет. Ниже — короткая игра, чтобы не скучать. Когда сеть вернётся, обновите страницу.</p>' +
      '</div>' +
      '<div id="offlineGame"></div>' +
      '<div class="offline-actions">' +
        '<button class="btn sm" type="button" data-offline-retry>Попробовать снова</button>' +
        '<a class="btn ghost sm" href="index.html">На главную</a>' +
      '</div>' +
    '</div>';

  function showOffline(host, detail) {
    if (!host) return;
    if (host.querySelector('.offline-block')) return;
    host.innerHTML = (detail
      ? '<div class="offline-note"><svg viewBox="0 0 20 20" fill="none" stroke-width="1.8" stroke-linecap="round"><path d="M2 6a14 14 0 0 1 16 0M5 9.5a9.5 9.5 0 0 1 10 0M8 13a5 5 0 0 1 4 0"/><circle cx="10" cy="16.4" r="1.1" fill="currentColor" stroke="none"/></svg>' +
          '<span><b>Не удалось загрузить данные.</b> ' + escapeHtml(detail) + '</span></div>'
      : '') + OFFLINE_HTML;

    var slot = host.querySelector('#offlineGame');
    if (slot && window.TrainGame) {
      window.TrainGame.mount(slot, { height: 280 });
    }
    var retry = host.querySelector('[data-offline-retry]');
    if (retry) retry.addEventListener('click', function () { location.reload(); });
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  // Офлайн-плашка вверху страницы, если связь пропала посреди чтения.
  function initConnectionBanner() {
    var enabled = true;
    function paint() {
      var old = document.querySelector('.conn-banner');
      if (navigator.onLine) { if (old) old.remove(); return; }
      if (!enabled || old) return;
      var el = document.createElement('div');
      el.className = 'conn-banner';
      el.innerHTML = '<span>Интернета нет. Страница открыта из кеша.</span>' +
        '<button type="button" data-conn-retry>Обновить</button>';
      document.body.insertBefore(el, document.body.firstChild);
      el.querySelector('[data-conn-retry]').addEventListener('click', function () { location.reload(); });
    }
    window.addEventListener('online', paint);
    window.addEventListener('offline', paint);
    paint();
  }

  window.TripsOffline = { show: showOffline };

  /* ---------- 6. Service worker: сайт открывается без сети ---------- */
  function initServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    // На локальном сервере не регистрируем: предрендер и проверки должны
    // видеть свежие файлы, а не кеш воркера. Исключение — явный ?sw=1,
    // чтобы можно было проверить офлайн-режим до публикации.
    var force = /[?&]sw=1\b/.test(location.search);
    if (!force && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return;
    navigator.serviceWorker.register('sw.js', { scope: './' }).catch(function () { /* не критично */ });
  }

  function boot() {
    initPageTransitions();
    initStickyHeader();
    initReveal();
    initHeroCities();
    initHeroSlides();
    initConnectionBanner();
    initServiceWorker();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
