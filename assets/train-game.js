/* Мини-игра на офлайн: поезд «Поехали» бежит по рельсам, прыгает через
   препятствия, считает метры и рекорд. Без картинок и зависимостей —
   всё рисуется на canvas, поэтому работает, когда интернета нет вообще.

   Использование:
     TrainGame.mount(document.getElementById('host'), { height: 280 });
   Клавиши: пробел / ↑ / Enter / клик / тап. */
(function () {
  'use strict';

  var RECORD_KEY = 'trips:trainRecord';

  function roundRect(g, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  function readRecord() {
    try { return parseInt(localStorage.getItem(RECORD_KEY) || '0', 10) || 0; } catch (e) { return 0; }
  }
  function saveRecord(v) {
    try { localStorage.setItem(RECORD_KEY, String(v)); } catch (e) { /* приватный режим */ }
  }

  function mount(host, opts) {
    if (!host || host.dataset.gameReady) return null;
    host.dataset.gameReady = '1';
    opts = opts || {};

    var cssH = opts.height || 280;
    var wrap = document.createElement('div');
    wrap.className = 'tg';
    wrap.innerHTML =
      '<div class="tg-stage"><canvas class="tg-canvas" width="1200" height="560" role="img" ' +
        'aria-label="Мини-игра: поезд прыгает через препятствия"></canvas>' +
        '<div class="tg-overlay"><div class="tg-card">' +
          '<b class="tg-title">Поезд стоит</b>' +
          '<p class="tg-text">Пробел или тап — прыжок. Пока интернета нет, можно доехать до рекорда.</p>' +
          '<div class="tg-go">' +
            '<button class="btn sm" type="button" data-tg-start>Поехали</button>' +
            '<button class="btn ghost sm" type="button" data-tg-retry hidden>Ещё раз</button>' +
          '</div>' +
          '<p class="tg-score"><span data-tg-dist>0</span> м · рекорд <b data-tg-best>0</b> м</p>' +
        '</div></div>' +
      '</div>' +
      '<p class="tg-hint">Стрелки тоже работают. Рекорд хранится в этом браузере.</p>';
    host.appendChild(wrap);

    var canvas = wrap.querySelector('.tg-canvas');
    var g = canvas.getContext('2d');
    var overlay = wrap.querySelector('.tg-overlay');
    var titleEl = wrap.querySelector('.tg-title');
    var textEl = wrap.querySelector('.tg-text');
    var startBtn = wrap.querySelector('[data-tg-start]');
    var retryBtn = wrap.querySelector('[data-tg-retry]');
    var distEl = wrap.querySelector('[data-tg-dist]');
    var bestEl = wrap.querySelector('[data-tg-best]');

    var W = 0, H = 0, dpr = 1;
    var best = readRecord();
    bestEl.textContent = best;

    var state = 'idle';        // idle | run | dead
    var groundY = 0;
    var distPx = 0;
    var speed = 0;
    var train = { x: 0, y: 0, w: 0, h: 0, vy: 0, onGround: true };
    var obstacles = [];
    var puffs = [];
    var nextSpawn = 0;
    var lastT = 0;
    var wheel = 0;
    var skyline = [];
    var shake = 0;

    function resize() {
      var rect = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = Math.max(320, Math.round(rect.width || host.clientWidth || 640));
      H = Math.round(cssH);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.height = H + 'px';
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      groundY = Math.round(H * 0.76);
      train.h = Math.round(H * 0.20);
      train.w = Math.round(train.h * 1.72);
      train.x = Math.round(W * 0.16);
      if (state !== 'run') train.y = groundY - train.h;
      makeSkyline();
      draw();
    }

    function makeSkyline() {
      skyline = [];
      var x = -200;
      while (x < W + 240) {
        var bw = 26 + Math.random() * 54;
        var bh = 22 + Math.random() * (H * 0.26);
        skyline.push({ x: x, w: bw, h: bh, dome: Math.random() < 0.22 });
        x += bw + 6 + Math.random() * 26;
      }
    }

    function reset() {
      distPx = 0;
      speed = W * 0.42;
      obstacles = [];
      puffs = [];
      nextSpawn = W * 0.75;
      train.y = groundY - train.h;
      train.vy = 0;
      train.onGround = true;
      wheel = 0;
      shake = 0;
      distEl.textContent = '0';
    }

    function start() {
      reset();
      state = 'run';
      overlay.classList.add('hidden');
      retryBtn.hidden = false;
      startBtn.hidden = true;
      lastT = 0;
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(loop);
    }

    function die() {
      state = 'dead';
      shake = 10;
      // Поезд не должен застыть в воздухе: он падает на рельсы.
      train.vy = 0;
      titleEl.textContent = 'Столкновение';
      var m = Math.floor(distPx / 26);
      if (m > best) {
        best = m;
        saveRecord(best);
        bestEl.textContent = best;
        textEl.textContent = 'Новый рекорд — ' + m + ' м. Ещё разок?';
      } else {
        textEl.textContent = 'Доехали ' + m + ' м. Рекорд — ' + best + ' м. Ещё разок?';
      }
      distEl.textContent = String(m);
      startBtn.hidden = true;
      retryBtn.hidden = false;
      overlay.classList.remove('hidden');
    }

    function jump() {
      if (state === 'run' && train.onGround) {
        train.vy = -H * 3.15;
        train.onGround = false;
        for (var i = 0; i < 5; i++) spawnPuff(true);
      }
    }

    function spawnPuff(burst) {
      puffs.push({
        x: train.x + train.w * 0.18,
        y: train.y - train.h * 0.24,
        r: H * (burst ? 0.02 : 0.035),
        vx: -(30 + Math.random() * 40),
        vy: -(14 + Math.random() * 26),
        a: 0.5
      });
    }

    function spawn() {
      var kinds = ['case', 'barrier', 'signal'];
      var kind = kinds[Math.floor(Math.random() * kinds.length)];
      var hgt = kind === 'barrier' ? H * 0.20 : kind === 'signal' ? H * 0.24 : H * 0.13;
      var wid = kind === 'barrier' ? H * 0.16 : kind === 'signal' ? H * 0.10 : H * 0.20;
      obstacles.push({ x: W + 40, y: groundY - hgt, w: wid, h: hgt, kind: kind, passed: false });
      // Чем быстрее поезд, тем шире разрыв: иначе прыжок физически невозможен.
      var gap = speed * (0.85 + Math.random() * 0.75) + W * 0.12;
      nextSpawn = W + gap;
    }

    function update(dt) {
      if (state !== 'run') {
        // После столкновения поезд доезжает вниз, а не висит в воздухе.
        if (!train.onGround) {
          train.vy += H * 7.6 * dt;
          train.y += train.vy * dt;
          if (train.y >= groundY - train.h) {
            train.y = groundY - train.h;
            train.vy = 0;
            train.onGround = true;
          }
        }
        if (shake > 0) shake *= 0.86;
        return;
      }
      speed = Math.min(W * 0.42 + distPx * 0.012, W * 1.05);
      distPx += speed * dt;
      wheel += speed * dt * 0.08;
      distEl.textContent = String(Math.floor(distPx / 26));

      // физика поезда
      train.vy += H * 7.6 * dt;
      train.y += train.vy * dt;
      if (train.y >= groundY - train.h) {
        train.y = groundY - train.h;
        train.vy = 0;
        train.onGround = true;
      }

      // дым: относит назад вместе с поездом и медленно поднимает
      if (Math.random() < 0.35) spawnPuff(false);
      for (var i = puffs.length - 1; i >= 0; i--) {
        var p = puffs[i];
        p.x += (p.vx - speed * 0.9) * dt;
        p.y += p.vy * dt;
        p.r += H * 0.02 * dt;
        p.a -= dt * 0.7;
        if (p.a <= 0) puffs.splice(i, 1);
      }

      // препятствия
      for (var j = obstacles.length - 1; j >= 0; j--) {
        var o = obstacles[j];
        o.x -= speed * dt;
        if (o.x + o.w < -60) obstacles.splice(j, 1);
      }
      nextSpawn -= speed * dt;
      if (nextSpawn <= 0) spawn();

      // столкновение: рамки с запасом, чтобы не наказывать за волосок
      var tx = train.x + train.w * 0.18, tw = train.w * 0.64;
      var ty = train.y + train.h * 0.12, th = train.h * 0.86;
      for (var k = 0; k < obstacles.length; k++) {
        var b = obstacles[k];
        if (tx < b.x + b.w - 4 && tx + tw > b.x + 4 && ty < b.y + b.h - 3 && ty + th > b.y + 3) {
          die();
          return;
        }
      }
    }

    function drawSkyline(offset) {
      var base = groundY - 2;
      for (var i = 0; i < skyline.length; i++) {
        var b = skyline[i];
        var x = b.x - (offset % (W + 260));
        if (x < -120) x += W + 260;
        // Дальний план светлее и чуть размыт по цвету: даёт глубину.
        g.fillStyle = b.dome ? '#D3D8CF' : '#D9DDD3';
        g.globalAlpha = 0.72;
        if (b.dome) {
          g.beginPath();
          g.arc(x + b.w / 2, base - b.h, b.w * 0.42, Math.PI, 0);
          g.fill();
          g.fillRect(x + b.w * 0.08, base - b.h, b.w * 0.84, b.h);
        } else {
          g.fillRect(x, base - b.h, b.w, b.h);
        }
        g.globalAlpha = 1;
      }
    }

    function drawRails() {
      // полотно
      var ground = g.createLinearGradient(0, groundY - 4, 0, H);
      ground.addColorStop(0, '#EFEBE1');
      ground.addColorStop(1, '#E3DED2');
      g.fillStyle = ground;
      g.fillRect(0, groundY - 4, W, H - groundY + 4);
      // шпалы
      var step = 46;
      var off = (distPx % step);
      g.fillStyle = '#CFC8B8';
      for (var x = -off; x < W + step; x += step) {
        g.fillRect(x, groundY + 2, 26, 7);
      }
      // рельс
      g.fillStyle = '#8B8577';
      g.fillRect(0, groundY - 2, W, 2.5);
      g.fillStyle = 'rgba(139,133,119,.45)';
      g.fillRect(0, groundY + 9, W, 1);
    }

    function drawTrain() {
      var x = train.x, y = train.y, w = train.w, h = train.h;
      var bob = state === 'run' ? Math.sin(wheel * 1.6) * 1.2 : 0;
      y += bob;

      g.save();
      // тень
      g.globalAlpha = 0.12;
      g.fillStyle = '#141A1F';
      g.beginPath();
      g.ellipse(x + w * 0.5, groundY + 1, w * 0.46, 5, 0, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;

      // кузов
      g.fillStyle = '#0E6E5C';
      roundRect(g, x, y + h * 0.24, w, h * 0.62, h * 0.14);
      g.fill();
      // кабина
      g.fillStyle = '#0A5546';
      roundRect(g, x + w * 0.06, y, w * 0.42, h * 0.5, h * 0.12);
      g.fill();
      // окно
      g.fillStyle = '#F3C77A';
      roundRect(g, x + w * 0.13, y + h * 0.09, w * 0.26, h * 0.24, h * 0.06);
      g.fill();
      // труба
      g.fillStyle = '#0A5546';
      g.fillRect(x + w * 0.53, y - h * 0.02, w * 0.10, h * 0.2);
      g.fillRect(x + w * 0.50, y - h * 0.10, w * 0.16, h * 0.10);
      // полоса-акцент
      g.fillStyle = '#C4763A';
      g.fillRect(x + w * 0.02, y + h * 0.60, w * 0.96, h * 0.06);
      // фара
      g.fillStyle = '#FBE3A9';
      g.beginPath();
      g.arc(x + w - 1, y + h * 0.44, h * 0.09, 0, Math.PI * 2);
      g.fill();
      // колёса
      g.fillStyle = '#2A333B';
      var wy = y + h * 0.86, wr = h * 0.10;
      [[0.26, 0], [0.44, 0], [0.74, 0]].forEach(function (p) {
        g.beginPath();
        g.arc(x + w * p[0], wy, wr, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = '#8C857A';
        g.lineWidth = 1.4;
        g.beginPath();
        var a = wheel;
        g.moveTo(x + w * p[0] - Math.cos(a) * wr * 0.7, wy - Math.sin(a) * wr * 0.7);
        g.lineTo(x + w * p[0] + Math.cos(a) * wr * 0.7, wy + Math.sin(a) * wr * 0.7);
        g.stroke();
      });
      g.restore();
    }

    function drawObstacle(o) {
      g.save();
      if (o.kind === 'case') {
        g.fillStyle = '#B4763F';
        roundRect(g, o.x, o.y, o.w, o.h, 4);
        g.fill();
        g.fillStyle = '#8A5628';
        g.fillRect(o.x, o.y + o.h * 0.42, o.w, o.h * 0.16);
        g.fillRect(o.x + o.w * 0.42, o.y - o.h * 0.12, o.w * 0.16, o.h * 0.14);
      } else if (o.kind === 'barrier') {
        g.fillStyle = '#9A9488';
        g.fillRect(o.x + o.w * 0.42, o.y + o.h * 0.3, o.w * 0.16, o.h * 0.7);
        for (var i = 0; i < 4; i++) {
          g.fillStyle = i % 2 ? '#F3F1EA' : '#C0452E';
          g.fillRect(o.x, o.y + o.h * 0.30 + i * (o.h * 0.16), o.w, o.h * 0.16);
        }
      } else {
        g.fillStyle = '#9A9488';
        g.fillRect(o.x + o.w * 0.44, o.y + o.h * 0.28, o.w * 0.12, o.h * 0.72);
        g.fillStyle = '#2A333B';
        roundRect(g, o.x + o.w * 0.18, o.y, o.w * 0.64, o.h * 0.32, 3);
        g.fill();
        g.fillStyle = '#C0452E';
        g.beginPath();
        g.arc(o.x + o.w * 0.5, o.y + o.h * 0.15, o.w * 0.13, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    }

    function draw() {
      g.save();
      if (shake > 0.4) {
        g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      }
      // Слой без HUD: он уходит под полупрозрачный оверлей, а цифры
      // остаются в DOM-карточке, чтобы читались и без канваса.
      drawScene();
      g.restore();
    }

    function drawScene() {
      // небо
      var sky = g.createLinearGradient(0, 0, 0, groundY);
      sky.addColorStop(0, '#FBFAF7');
      sky.addColorStop(0.62, '#EFF4F0');
      sky.addColorStop(1, '#E6EDE7');
      g.fillStyle = sky;
      g.fillRect(-20, -20, W + 40, groundY + 22);

      // солнце: мягкое пятно света, а не диск
      var sunX = W * 0.84, sunY = H * 0.19, sunR = H * 0.16;
      var sun = g.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunR);      sun.addColorStop(0, 'rgba(243,199,122,.55)');
      sun.addColorStop(0.55, 'rgba(243,199,122,.18)');
      sun.addColorStop(1, 'rgba(243,199,122,0)');
      g.fillStyle = sun;
      g.beginPath();
      g.arc(sunX, sunY, sunR, 0, Math.PI * 2);
      g.fill();

      drawSkyline(distPx * 0.18);

      // дым
      for (var i = 0; i < puffs.length; i++) {
        var p = puffs[i];
        g.globalAlpha = Math.max(p.a, 0);
        g.fillStyle = '#B9C3BE';
        g.beginPath();
        g.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;

      drawRails();
      for (var j = 0; j < obstacles.length; j++) drawObstacle(obstacles[j]);
      drawTrain();
    }

    var raf = 0;
    function loop(t) {
      if (!lastT) lastT = t;
      var dt = Math.min((t - lastT) / 1000, 0.05);
      lastT = t;

      if (state === 'dead') {
        update(dt);
        draw();
        if (shake > 0.6 || !train.onGround) raf = requestAnimationFrame(loop);
        return;
      }
      update(dt);
      draw();
      if (state === 'run') raf = requestAnimationFrame(loop);
    }

    function onKey(e) {
      if (e.key === ' ' || e.key === 'Spacebar' || e.key === 'ArrowUp' || e.key === 'Enter') {
        // Не перехватываем, если человек набирает текст в поле.
        var tag = (e.target && e.target.tagName) || '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        e.preventDefault();
        if (state === 'idle' || state === 'dead') start();
        else jump();
      }
    }

    document.addEventListener('keydown', onKey);    canvas.addEventListener('pointerdown', function (e) { e.preventDefault(); if (state === 'run') jump(); else start(); });
    startBtn.addEventListener('click', function (e) { e.stopPropagation(); start(); });
    retryBtn.addEventListener('click', function (e) { e.stopPropagation(); start(); });

    var ro = null;
    if (window.ResizeObserver) {
      ro = new ResizeObserver(function () { resize(); });
      ro.observe(canvas);
    } else {
      window.addEventListener('resize', resize);
    }

    resize();
    draw();

    return {
      start: start,
      destroy: function () {
        if (raf) cancelAnimationFrame(raf);
        document.removeEventListener('keydown', onKey);
        if (ro) ro.disconnect();
        host.dataset.gameReady = '';
        wrap.remove();
      }
    };
  }

  window.TrainGame = { mount: mount };
})();
