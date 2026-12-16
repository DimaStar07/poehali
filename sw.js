/* Service worker «Поехали»: сайт открывается без сети, а если страницы нет
   в кеше — показываем мини-игру вместо ошибки браузера.

   Стратегии:
   - HTML и данные: сначала сеть, при обрыве — кеш (данные меняются редко,
     но устаревшее расписание хуже, чем свежее).
   - Картинки, CSS, JS: сначала кеш, сеть только при промахе.
   - Нет ни сети, ни кеша: offline.html. */

var VERSION = 'poehali-v24';
var CORE = [
  './',
  './index.html',
  './how.html',
  './offline.html',
  './assets/app.css',
  './assets/theme.css',
  './assets/app.js',
  './assets/ui.js',
  './assets/train-game.js',
  './assets/llm-client.js',
  './assets/own-city.js',
  './assets/planner.js',
  './assets/trip-build.js',
  './data/cities.json',
  './data/taxonomy.json',
  './data/walks.json',
  // Иконки и manifest: без них «Добавить на главный экран» в офлайне не
  // находит иконку и ставит серый квадрат.
  './manifest.json',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/apple-touch-icon.png',
  // Без этого файла карточки прогулок в офлайне остались бы без фотографий:
  // сами снимки кешируются при первом показе, а список коллажей нужен сразу.
  './data/walk-collages.json'
];

self.addEventListener('install', function (e) {
  self.skipWaiting();
  e.waitUntil(
    caches.open(VERSION).then(function (cache) {
      // Каждый файл отдельно: один недоступный не должен ронять установку.
      return Promise.all(CORE.map(function (url) {
        return cache.add(new Request(url, { cache: 'reload' })).catch(function () {});
      }));
    })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== VERSION) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

function isAsset(url) {
  return /\.(css|js|mjs|png|jpe?g|webp|avif|svg|woff2?|ico)$/i.test(url.pathname);
}

function cachePut(req, res) {
  if (!res || !res.ok || res.type === 'opaque') return res;
  var copy = res.clone();
  caches.open(VERSION).then(function (c) { c.put(req, copy); }).catch(function () {});
  return res;
}

/* Запасная страница с игрой. Отдаётся по любому адресу, поэтому относительные
   пути вида assets/app.css в ней надо привязать к корню сайта: иначе браузер
   ищет /progulka/неизвестный/assets/app.css и остаётся без стилей и скриптов. */
function offlinePage() {
  return caches.match('./offline.html').then(function (hit) {
    if (!hit) {
      return new Response(
        '<!doctype html><meta charset="utf-8"><title>Нет сети</title>' +
        '<p style="font:16px system-ui;padding:24px">Интернета нет, а эта страница не сохранена в браузере.</p>',
        { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
      );
    }
    return hit.text().then(function (html) {
      var base = self.registration.scope;
      var patched = /<head[^>]*>/i.test(html)
        ? html.replace(/<head[^>]*>/i, function (m) { return m + '\n<base href="' + base + '">'; })
        : '<base href="' + base + '">' + html;
      return new Response(patched, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
      });
    });
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== location.origin) return;   // чужие домены не трогаем

  // Навигация: сеть → кеш → страница с игрой.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(function (res) {
        return cachePut(req, res);
      }).catch(function () {
        return caches.match(req).then(function (hit) {
          return hit || offlinePage();
        });
      })
    );
    return;
  }

  // Ресурсы: кеш → сеть.
  if (isAsset(url)) {
    e.respondWith(
      caches.match(req).then(function (hit) {
        if (hit) return hit;
        return fetch(req).then(function (res) { return cachePut(req, res); }).catch(function () {
          return new Response('', { status: 504, statusText: 'offline' });
        });
      })
    );
    return;
  }

  // Данные и всё остальное: сеть → кеш.
  e.respondWith(
    fetch(req).then(function (res) { return cachePut(req, res); }).catch(function () {
      return caches.match(req).then(function (hit) {
        if (hit) return hit;
        return new Response('{"offline":true}', {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      });
    })
  );
});
