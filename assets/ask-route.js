/* Блок «Спросить про эту поездку» на странице маршрута.
   Работает через гибридный бэкенд: свой посетитель получает локальную модель,
   чужой — облачную. Ключей в браузере нет. */
(function (global) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function html(r, city) {
    var facts = [
      'маршрут: ' + r.title + ' (из ' + r.from + ' в ' + r.to + ', ' + r.days + ' дн.)',
      'бюджет от ' + r.totalFrom + ' ₽ на человека',
      'проверено ' + r.verified
    ].join('; ');
    return '<section class="block no-print" id="askLlm">' +
      '<h2>Спросить про эту поездку</h2>' +
      '<p class="sources" style="margin-bottom:10px">Можно задать вопрос словами: «что вычеркнуть, если дождь», «успеем ли на обратный поезд», «где поесть дешевле». Отвечает модель, а не шаблон.</p>' +
      '<form id="askForm" class="ask-form" autocomplete="off">' +
      '<label class="sr-only" for="askInput">Вопрос про поездку</label>' +
      '<input id="askInput" type="text" maxlength="500" placeholder="Например: что успеть, если приехали в 11:00?" required>' +
      '<button class="btn" type="submit">Спросить</button></form>' +
      '<div id="askOut" class="ask-out" hidden aria-live="polite"></div>' +
      '<p class="ask-hint" id="askHint">Отвечает модель по расписанию выше. Если чего-то нет в данных — скажет прямо, выдумывать не будет.</p>' +
      '<div data-facts="' + esc(facts) + '"></div>' +
      '</section>';
  }

  function bind(container, r, city) {
    var form = container.querySelector('#askForm');
    var input = container.querySelector('#askInput');
    var out = container.querySelector('#askOut');
    if (!form) return;

    // Честная подпись: кто именно отвечает и насколько можно верить ответу.
    if (global.TripsLlm) {
      global.TripsLlm.health().then(function (h) {
        var hint = container.querySelector('#askHint');
        if (!hint) return;
        if (h && h.ok && h.engine === 'Локальная модель') {
          hint.textContent = 'Отвечает локальная модель на этом компьютере. Ключей в браузере нет.';
        } else if (h && h.ok) {
          hint.textContent = 'Отвечает облачная модель ' + (h.model ? '«' + h.model + '» ' : '') +
            'через бэкенд сайта. Это черновик: расписание выше точное, ответ модели — нет.';
        } else {
          hint.textContent = 'Отвечает резервный публичный канал. Это черновик: расписание выше точное, ответ модели — нет.';
        }
      }).catch(function () { /* подпись уже нейтральная */ });
    }

    var facts = 'маршрут: ' + r.title + ' (из ' + r.from + ' в ' + r.to + ', ' + r.days + ' дн.); бюджет от ' + r.totalFrom + ' ₽; проверено ' + r.verified;
    var steps = (r.steps || []).slice(0, 30).map(function (s) {
      return s.time + ' — ' + s.title + (s.note ? ' (' + s.note + ')' : '');
    }).join('\n');

    function show(text, kind) {
      out.hidden = false;
      out.className = 'ask-out' + (kind ? ' ' + kind : '');
      out.textContent = text;
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var q = input.value.trim();
      if (!q) return;
      if (!global.TripsLlm) { show('Клиент модели не загрузился. Обновите страницу.', 'err'); return; }

      show('Думаю…', 'wait');
      input.disabled = true;
      form.querySelector('button').disabled = true;

      var messages = [
        { role: 'system', content: 'Ты помогаешь спланировать поездку по готовому маршруту. Отвечай по-русски, коротко и по делу, 2-4 предложения. Только кириллица, без иероглифов и английских вставок. Опирайся только на расписание ниже. Если ответа в данных нет — скажи прямо, что этого в маршруте нет, и предложи проверить.' },
        { role: 'user', content: 'Маршрут: ' + facts + '\n\nРасписание:\n' + steps + '\n\nВопрос: ' + q }
      ];

      global.TripsLlm.ask(messages, { maxTokens: 350 })
        .then(function (res) {
          show(res.text, 'ok');
        })
        .catch(function (err) {
          var msg = err.message || 'Модель недоступна.';
          if (err.status === 429) {
            msg = 'Слишком много запросов. ' + (err.retryAfterSec ? 'Попробуйте через ' + err.retryAfterSec + ' с.' : 'Попробуйте позже.');
          } else if (err.status === 503) {
            msg = 'Модель сейчас недоступна. Попробуйте через минуту.';
          }
          show(msg, 'err');
        })
        .finally(function () {
          input.disabled = false;
          form.querySelector('button').disabled = false;
        });
    });
  }

  global.TripsAsk = { html: html, bind: bind };
})(window);
