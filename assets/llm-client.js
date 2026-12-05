/* Клиент модели для сайта «Поехали».

   Порядок:
   1. Свой бэкенд: локально — llm-backend на 127.0.0.1:8787 (Ollama),
      на публике — персональный прокси trips-llm.pages.dev со своим ключом
      на сервере Cloudflare.
   2. Если бэкенд не ответил за 8 секунд — публичный бесплатный канал
      без ключа, и полчаса не возвращаемся к прокси.

   Браузер не знает ключей: их здесь и нет. Страница честно говорит,
   кто ответил. */
(function (global) {
  'use strict';

  var LOCAL = (location.hostname === '127.0.0.1' || location.hostname === 'localhost');
  // Публичный прокси: свой ключ живёт на Cloudflare, браузер его не видит.
  // Если сеть рвёт соединение (бывает у отдельных провайдеров), клиент быстро
  // уходит в резерв и полчаса не долбит прокси повторно.
  var OWN_BACKEND = 'https://trips-llm.pages.dev';
  var BACKEND = global.TRIPS_LLM_BASE || (LOCAL ? 'http://127.0.0.1:8787' : OWN_BACKEND);
  var DIRECT = 'https://text.pollinations.ai/openai';

  // Публичный прокси на Cloudflare может рваться в отдельной сети (SNI/DPI).
  // Держим человека перед «Думаю…» недолго: 8 секунд — с запасом на первый
  // ответ reasoning-модели, но не минута ожидания впустую.
  var BACKEND_TIMEOUT = LOCAL ? 120000 : 8000;
  var HEALTH_TIMEOUT = 5000;

  function parseJSON(txt) {
    try { return JSON.parse(txt); } catch (e) { return null; }
  }

  // «Предохранитель»: если бэкенд один раз не ответил, полчаса не долбим его
  // на каждом вопросе — сразу резерв. Метка живёт в sessionStorage вкладки.
  var DOWN_KEY = 'trips:llmDown';
  var DOWN_MS = 30 * 60 * 1000;

  function backendDown() {
    try {
      var at = Number(sessionStorage.getItem(DOWN_KEY) || 0);
      return at > 0 && Date.now() - at < DOWN_MS;
    } catch (e) { return false; }
  }

  function markDown() {
    try { sessionStorage.setItem(DOWN_KEY, String(Date.now())); } catch (e) { /* приватный режим */ }
  }

  function markUp() {
    try { sessionStorage.removeItem(DOWN_KEY); } catch (e) { /* приватный режим */ }
  }

  function backendAsk(messages, opts) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, Math.min(opts.timeoutMs || BACKEND_TIMEOUT, BACKEND_TIMEOUT));
    return fetch(BACKEND + '/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify({
        messages: messages,
        stream: false,
        maxTokens: opts.maxTokens || 700,
        temperature: opts.temperature == null ? 0.6 : opts.temperature
      })
    }).then(function (r) {
      return r.text().then(function (txt) {
        var j = parseJSON(txt);
        if (!r.ok) {
          var e = new Error((j && j.message) || 'Модель не ответила.');
          e.status = r.status;
          e.retryAfterSec = Number(r.headers.get('Retry-After') || (j && j.retryAfterSec) || 0);
          e.from = 'backend';
          throw e;
        }
        if (!j || !j.text) throw new Error('Пустой ответ сервера.');
        return {
          text: j.text,
          engine: j.provider === 'local' ? 'Локальная модель' : 'Облачная модель',
          model: j.engine || '',
          via: 'backend',
          cached: !!j.cached
        };
      });
    }).finally(function () { clearTimeout(timer); });
  }

  function directAsk(messages, opts) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, opts.timeoutMs || 90000);
    var body = {
      model: 'openai',
      messages: messages,
      stream: false,
      temperature: opts.temperature == null ? 0.6 : opts.temperature,
      max_tokens: opts.maxTokens || 700
    };
    if (opts.json) body.response_format = { type: 'json_object' };
    if (location.hostname) body.referrer = location.hostname;

    return fetch(DIRECT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.text().then(function (txt) {
        if (!r.ok) {
          var e = new Error(r.status === 402 || r.status === 429
            ? 'Бесплатная модель занята — попробуйте через минуту.'
            : 'Публичная модель сейчас недоступна.');
          e.status = r.status;
          e.from = 'direct';
          throw e;
        }
        var j = parseJSON(txt);
        var text = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
        if (!text) text = txt;
        if (!text) throw new Error('Модель вернула пустой ответ.');
        return { text: text, engine: 'Облачная модель (резервный канал)', via: 'direct', cached: false };
      });
    }).finally(function () { clearTimeout(timer); });
  }

  function ask(messages, opts) {
    opts = opts || {};
    if (!BACKEND || backendDown()) return directAsk(messages, opts);
    return backendAsk(messages, opts).then(function (res) {
      markUp();
      return res;
    }).catch(function (err) {
      // Бэкенд не поднят, не задеплоен, не знает путь или оборван по сети —
      // уходим в резерв. Осмысленные отказы модели (429/503) не прячем.
      var noBackend = !err.status || err.status === 404 || err.status === 405 || err.status === 501;
      if (!noBackend) throw err;
      markDown();
      return directAsk(messages, opts);
    });
  }

  function health() {
    if (!BACKEND) {
      return Promise.resolve({ ok: false, engine: 'direct', reason: 'свой бэкенд не настроен' });
    }
    if (backendDown()) {
      return Promise.resolve({ ok: false, engine: 'direct', reason: 'бэкенд не ответил раньше, работаем через резерв' });
    }
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, HEALTH_TIMEOUT);
    return fetch(BACKEND + '/api/health', { cache: 'no-store', signal: ctrl.signal })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('bad')); })
      .then(function (j) {
        markUp();
        var local = j.providers && j.providers.local && j.providers.local.ok;
        var cloud = j.providers && j.providers.cloud && j.providers.cloud.ok;
        if (local) return { ok: true, engine: 'Локальная модель', mode: j.mode, json: j };
        if (cloud) return { ok: true, engine: 'Облачная модель', model: j.providers.cloud.model || '', mode: j.mode, json: j };
        return { ok: false, engine: 'direct', reason: 'модель не настроена', json: j };
      })
      .catch(function () {
        markDown();
        return { ok: false, engine: 'direct', reason: 'сервер не отвечает' };
      })
      .finally(function () { clearTimeout(timer); });
  }

  global.TripsLlm = { ask: ask, health: health, base: BACKEND, local: LOCAL };
})(window);
