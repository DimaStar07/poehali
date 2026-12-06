/* Планировщик поездки: реальное расписание + достопримечательности → план по часам.

   Принципы (чтобы не врать):
   1. Время поездов берётся из data/schedule — это настоящие рейсы с датами.
      Туда и обратно — РАЗНЫЕ файлы: `msk-tula.json` (Москва → Тула) и
      `tula-msk.json` (Тула → Москва). Обратные рейсы нельзя брать из файла
      «туда»: поезд поедет обратно в город, куда человек только что приехал.
   2. Поездка возможна только если обратный поезд уходит ПОСЛЕ прибытия туда
      и есть хотя бы MIN_HOURS_IN_CITY часов между ними.
   3. Время работы музеев берётся только там, где оно известно точно
      (в данных места указано "hours"); иначе пишем «уточните часы».
   4. Цены — минимумы из расписания и ориентиры по билетам; помечаем «от».
   5. Если рейсов на дату нет — так и говорим, не подставляем чужие.
   6. Если между приездом и обратным поездом образовалось окно больше
      MAX_WAIT_MIN, честно говорим «программа кончилась, ждать N часов»
      и предлагаем уехать раньше.

   Отсюда получается тот же формат шагов, что у готовой Тулы:
   { time, type, title, note, duration, price } — страница рисует их тем же кодом.
*/
(function (global) {
  'use strict';

  var PLACES = null; // ленивая загрузка data/places.json

  // Минимум времени в городе, иначе поездка бессмысленна.
  var MIN_HOURS_IN_CITY = 3;
  // Если после программы до поезда больше этого — считаем ожидание и
  // предлагаем ранний рейс, а не «запас на кофе» на 7 часов.
  var MAX_WAIT_MIN = 120;

  function loadPlaces() {
    if (PLACES) return Promise.resolve(PLACES);
    return fetch('data/places.json', { cache: 'no-cache' })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (j) { PLACES = j; return j; })
      .catch(function () { PLACES = {}; return {}; });
  }

  function addMinutes(hhmm, mins) {
    var p = String(hhmm || '00:00').split(':');
    var total = parseInt(p[0], 10) * 60 + parseInt(p[1], 10) + mins;
    total = ((total % 1440) + 1440) % 1440;
    return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  }

  function toMinutes(hhmm) {
    var p = String(hhmm).split(':');
    return parseInt(p[0], 10) * 60 + parseInt(p[1], 10);
  }

  function diff(a, b) {
    var d = toMinutes(b) - toMinutes(a);
    if (d < 0) d += 1440;
    return d;
  }

  function rub(n) {
    var v = Number(n);
    if (!isFinite(v) || v <= 0) return null;
    return Math.round(v);
  }

  // Русские предлоги: «во Владимир», но «в Суздаль». Без этого в плане
  // появляется «Прибытие в Владимир» — мелочь, но её видно сразу.
  function vIn(name) {
    var s = String(name || '');
    return /^В[лЛ]/.test(s) ? 'во ' + s : 'в ' + s;
  }
  // Винительный падеж для «до …»: Суздаль → Суздаля, Владимир → Владимира.
  var ACC = {
    'Москва': 'Москвы', 'Санкт-Петербург': 'Санкт-Петербурга', 'Суздаль': 'Суздаля',
    'Владимир': 'Владимира', 'Тула': 'Тулы', 'Тверь': 'Твери', 'Калуга': 'Калуги',
    'Рязань': 'Рязани', 'Ярославль': 'Ярославля', 'Кострома': 'Костромы',
    'Нижний Новгород': 'Нижнего Новгорода', 'Казань': 'Казани', 'Псков': 'Пскова',
    'Выборг': 'Выборга', 'Петрозаводск': 'Петрозаводска', 'Великий Новгород': 'Великого Новгорода'
  };
  function vDo(name) {
    var s = String(name || '');
    return 'до ' + (ACC[s] || s);
  }

  // Подобрать поезд туда: выезд утром, приезд не позже 13:00, если возможно.
  function pickOutbound(trains, date, viaMinutes) {
    var ok = trains.filter(function (t) { return t.dates.indexOf(date) >= 0; });
    if (!ok.length) return null;
    // Если поезд идёт не в сам город, а до узловой станции, время в пути
    // для человека больше на автобус — учитываем это при выборе.
    var extra = viaMinutes || 0;
    var morning = ok.filter(function (t) {
      var dep = toMinutes(t.dep);
      return dep >= toMinutes('05:00') && dep <= toMinutes('10:30');
    });
    var pool = morning.length ? morning : ok;
    // Предпочитаем приезд к 12:00, но не позже 14:00.
    var scored = pool.map(function (t) {
      var arrival = toMinutes(t.arr) + (t.arrNextDay ? 1440 : 0) + extra;
      var score = 0;
      if (arrival <= toMinutes('12:00')) score -= 100;
      else if (arrival <= toMinutes('14:00')) score -= 50;
      else score += (arrival - toMinutes('14:00'));
      // И не в 3 часа ночи.
      if (toMinutes(t.dep) < toMinutes('05:00')) score += 200;
      score += Math.abs(arrival - toMinutes('11:00')) / 3;
      return { t: t, score: score };
    }).sort(function (a, b) { return a.score - b.score; });
    return scored[0] ? scored[0].t : null;
  }

  // Пара «туда + обратно». Обратный берём из отдельного файла (город → дом).
  // Обратный выбираем по программе: сколько реально займут точки, столько и
  // оставляем времени, а поезд берём ближайший ПОСЛЕ этого. Иначе человек
  // приезжает в 11:00, обходит всё к 15:00 и ждёт поезд до 22:00.
  function pickPair(outTrains, backTrains, date, place, via) {
    var outOk = (outTrains || []).filter(function (t) { return t.dates.indexOf(date) >= 0; });
    var backOk = (backTrains || []).filter(function (t) { return t.dates.indexOf(date) >= 0; });
    if (!outOk.length || !backOk.length) return null;

    var viaOut = via ? (via.minutes || 0) : 0;   // автобус от станции до города
    var viaBack = via ? (via.minutes || 0) : 0;  // автобус обратно на станцию

    // Сколько времени нужно на город: точки + обед + дорога с вокзала.
    var program = estimateProgramMinutes(place);

    // Перебираем поезда «туда» от лучшего к худшему. Иначе бывает так:
    // самый удобный утренний приходит в 11:00, а последний обратный — в 12:00,
    // и планировщик объявляет поездку невозможной, хотя есть более ранний рейс.
    var preferred = pickOutbound(outOk, date, viaOut);
    var ordered = [preferred].concat(outOk).filter(Boolean);
    var seen = {};
    ordered = ordered.filter(function (t) {
      if (seen[t.number + t.dep]) return false;
      seen[t.number + t.dep] = true;
      return true;
    });

    var fallback = null;
    var tried = 0;

    for (var k = 0; k < ordered.length; k++) {
      var outbound = ordered[k];
      var arrive = toMinutes(outbound.arr) + (outbound.arrNextDay ? 1440 : 0) + viaOut;
      var mustLeave = arrive + 25 + program + 45 + viaBack;

      var candidates = backOk.map(function (t) {
        var dep = toMinutes(t.dep);
        // Обратный поезд после полуночи — это уже ночёвка в поезде.
        // Для однодневной поездки такие не берём: лучше уехать в 16:00,
        // чем «погулять» до 00:43 и приехать домой в 4 утра.
        var depAbs = dep < toMinutes('04:00') ? dep + 1440 : dep;
        return { t: t, depAbs: depAbs, stay: depAbs - arrive };
      }).filter(function (c) {
        return c.stay >= MIN_HOURS_IN_CITY * 60 && c.depAbs < 1440;
      });

      if (!candidates.length) continue;
      tried++;

      // Ближайший поезд после окончания программы — минимум ожидания.
      var afterProgram = candidates.filter(function (c) { return c.depAbs >= mustLeave; });
      if (afterProgram.length) {
        afterProgram.sort(function (a, b) { return a.depAbs - b.depAbs; });
        var chosen = afterProgram[0];
        var waitAfter = chosen.depAbs - (arrive + 25 + program);

        // Если после программы всё равно торчать больше MAX_WAIT_MIN — лучше
        // уехать раньше и посмотреть меньше. Последние точки planner честно
        // перенесёт в «остальное — в следующий раз».
        if (waitAfter > MAX_WAIT_MIN) {
          var earliestOk = arrive + 25 + MIN_HOURS_IN_CITY * 60 + 45;
          var shorter = candidates.filter(function (c) { return c.depAbs >= earliestOk; })
            .sort(function (a, b) { return a.depAbs - b.depAbs; });
          if (shorter.length) chosen = shorter[0];
        }
        return { outbound: outbound, inbound: chosen.t, impossible: false, stayMin: chosen.stay };
      }

      // После программы рейсов нет. Запоминаем самый поздний как запасной
      // вариант: программа просто укоротится, и buildPlan честно об этом скажет.
      candidates.sort(function (a, b) { return b.depAbs - a.depAbs; });
      if (!fallback || candidates[0].stay > fallback.stayMin) {
        fallback = { outbound: outbound, inbound: candidates[0].t, impossible: false, stayMin: candidates[0].stay };
      }
    }

    if (fallback) return fallback;
    // Ни одна связка не подошла. Различаем два случая, чтобы не говорить
    // «нет обратного поезда», когда поезда есть, но только ночные.
    var allNight = ordered.every(function (t) { return t.arrNextDay || toMinutes(t.dep) >= toMinutes('20:00'); });
    return { outbound: preferred, inbound: null, impossible: true, overnightOnly: allNight };
  }

  // Оценка программы: сумма длительностей точек, обед, дорога от вокзала.
  function estimateProgramMinutes(place) {
    var spots = (place && place.spots) || [];
    var sum = 0;
    for (var i = 0; i < Math.min(spots.length, 6); i++) sum += (spots[i].duration || 60);
    if (!sum) sum = 5 * 60;
    return sum + 60; // + обед
  }

  // Свободное окно в городе: от приезда+дорога до кремля, до отхода на вокзал.
  function buildPlan(opts) {
    var city = opts.city;
    var place = opts.place || {};
    var outbound = opts.outbound;
    var inbound = opts.inbound;
    var date = opts.date;
    var via = opts.via || null;

    var steps = [];
    var totalPrice = 0;

    // Честная проверка до всяких планов: если дорога в одну сторону дольше
    // шести часов, «одним днём» — это не поездка, а два дня в поезде.
    if (outbound && outbound.durationMin > 360) {
      var hours = Math.round(outbound.durationMin / 60);
      return {
        steps: [], total: 0, viable: false,
        reason: 'Дорога в одну сторону — около ' + hours + ' ч. Одним днём так не съездить: ' +
          'вы проведёте в поезде больше времени, чем в городе. Нужна поездка с ночёвкой на 2 дня.',
        tooLong: true
      };
    }

    // Обратного поезда нет или он уходит до прибытия — поездки нет.
    if (inbound === null) {
      return {
        steps: [], total: 0, viable: false,
        reason: 'На эту дату нет обратного поезда, на который реально успеваешь. ' +
          'Расписание «туда» есть, а «обратно» — нет: я не буду придумывать рейс. ' +
          'Выберите другую дату.',
        noReturn: true
      };
    }

    if (outbound) {
      steps.push({
        time: outbound.dep, type: 'transport',
        title: 'Поезд ' + outbound.number + (outbound.train ? ' (' + outbound.train + ')' : '') +
          ' → ' + (via ? via.name : (place.cityName || city)),
        note: 'Отправление ' + outbound.dep + ', прибытие ' + outbound.arr +
          (outbound.arrNextDay ? ' следующего дня' : '') + '. В пути ' + Math.floor(outbound.durationMin / 60) + ' ч ' +
          (outbound.durationMin % 60) + ' мин.' + (outbound.price ? ' Билет от ' + outbound.price + ' ₽.' : '') +
          (via ? ' Это поезд до ' + via.name + ': дальше до ' + (place.cityName || city) + ' — автобусом.' : '') +
          ' Место и цену выберите на tutu — ссылка ниже.',
        duration: outbound.durationMin, price: outbound.price || 0,
        link: outbound.seatsUrl || null
      });
      totalPrice += outbound.price || 0;
    }

    var arrive = outbound ? outbound.arr : '11:00';
    if (outbound && outbound.arrNextDay) {
      steps.push({
        time: arrive, type: 'note',
        title: 'Поезд приходит на следующий день',
        note: 'Это ночной рейс: вы приезжаете утром ' + date + '. Для однодневной поездки такой вариант не подходит — выберите дневной.',
        duration: 0, price: 0
      });
      return { steps: steps, total: totalPrice, viable: false, reason: 'ночной рейс' };
    }

    if (via) {
      // У города нет своей станции: приехали в узел, дальше автобус.
      steps.push({
        time: arrive, type: 'transport',
        title: 'Прибытие ' + vIn(via.name),
        note: 'Вокзал и автовокзал рядом. Дальше ' + vDo(place.cityName || city) + ' — автобус, около ' +
          Math.round((via.minutes || 50) / 5) * 5 + ' минут.',
        duration: 5, price: 0
      });
      steps.push({
        time: addMinutes(arrive, 5), type: 'transport',
        title: 'Автобус ' + vDo(place.cityName || city),
        note: 'Автобус от автовокзала ' + via.name + '. Билет — ориентир ' + (via.price || 221) +
          ' ₽; расписание автобусов уточните на месте, я его не собирал.',
        duration: via.minutes || 50, price: via.price || 221
      });
      totalPrice += via.price || 221;
      arrive = addMinutes(arrive, 5 + (via.minutes || 50));
    }

    // Дорога от вокзала до центра.
    steps.push({
      time: addMinutes(arrive, via ? 5 : 5), type: 'transport',
      title: (via ? 'Автостанция' : 'Вокзал') + ' → центр',
      note: (place.stationToCenter || (via
        ? 'От автостанции до центра — минут 15 пешком; уточните на месте по указателям.'
        : 'От вокзала до центра — 15–25 минут пешком или на транспорте. Уточните на месте по указателям.')),
      duration: 20, price: 0
    });

    var cursor = addMinutes(arrive, 25);
    var spots = (place.spots || []).slice(0, 6);
    var i;

    // Всё время считаем в абсолютных минутах от начала дня поездки. Иначе
    // diff() заворачивается через полночь и получается «свободное время 22 ч»
    // и «К вокзалу» раньше, чем закончилась программа.
    var arriveAbs = toMinutes(arrive);
    var depAbs = toMinutes(inbound.dep);
    if (depAbs < arriveAbs) depAbs += 1440; // обратный поезд после полуночи

    // Если до станции ещё ехать автобусом, из окна вычитаем и дорогу обратно,
    // и запас на автовокзал. Иначе планер отправит человека на автобус,
    // когда поезд уже ушёл.
    var viaBackMin = via ? (via.minutes || 50) : 0;
    var leaveAbs = depAbs - 45 - viaBackMin;

    // Сколько времени всего в городе: от приезда до отхода на вокзал.
    var totalInCity = depAbs - arriveAbs;
    if (totalInCity < MIN_HOURS_IN_CITY * 60) {
      return {
        steps: [], total: 0, viable: false,
        reason: 'В городе всего ' + Math.floor(totalInCity / 60) + ' ч ' + (totalInCity % 60) + ' мин между поездами. ' +
          'Этого не хватит даже на одну большую точку — не то что на маршрут. Выберите другой день или поездку с ночёвкой.',
        tooShort: true
      };
    }

    var cursorAbs = arriveAbs + 25;

    // Обед ставим не «после второй точки по счёту», а по часам: как только
    // наступило 12:30–15:00 — значит, пора есть. Иначе при позднем приезде
    // обед либо выпадает, либо оказывается в 16:40.
    var lunchDone = false;
    var skipped = 0;

    for (i = 0; i < spots.length; i++) {
      var s = spots[i];
      var dur = s.duration || 60;

      // Точка должна целиком влезть до «пора на вокзал». Иначе план врал бы:
      // человек «посещает» музей, уже сидя в поезде.
      if (leaveAbs - cursorAbs < dur + 15) { skipped = spots.length - i; break; }

      var clock = cursorAbs % 1440;
      if (!lunchDone && clock >= toMinutes('11:45') && clock <= toMinutes('15:30')) {
        if (leaveAbs - cursorAbs >= 60 + 15) {
          steps.push({
            time: addMinutes('00:00', cursorAbs), type: 'food',
            title: place.lunch || 'Обед',
            note: (place.lunchNote || 'Ищите столовую или кафе в стороне от главных туристических улиц: там дешевле на треть за те же блюда.'),
            duration: 60, price: place.lunchPrice || 550
          });
          totalPrice += place.lunchPrice || 550;
          cursorAbs += 60;
        }
        lunchDone = true;
      }

      // После обеда окно уменьшилось — проверяем ещё раз, иначе точка
      // окажется позже, чем нужно уходить на вокзал.
      if (leaveAbs - cursorAbs < dur + 15) { skipped = spots.length - i; break; }

      steps.push({
        time: addMinutes('00:00', cursorAbs), type: 'place',
        title: s.name,
        note: (s.note || '') +
          (s.openAir
            ? ' Гулять можно в любое время: это открытая территория, режима работы нет.'
            : s.hours
              ? ' Часы: ' + s.hours + '.'
              : ' Часы работы уточните перед поездкой — по датам они меняются.') +
          (s.ticket ? ' Билет: ' + s.ticket + '.' : ''),
        duration: dur, price: s.price || 0,
        hours: s.hours || null
      });
      totalPrice += s.price || 0;
      cursorAbs += dur;
    }

    // Успеваем ли на вокзал и что делать с остатком времени.
    var spareMin = leaveAbs - cursorAbs;

    if (skipped > 0) {
      steps.push({
        time: addMinutes('00:00', cursorAbs), type: 'note',
        title: 'Остальное — в следующий раз',
        note: 'На ' + skipped + ' ' + (skipped === 1 ? 'точку' : 'точек') + ' времени уже не остаётся: к ' +
          inbound.dep + ' нужно быть на вокзале. Не вписываю их в план, чтобы вы не бежали по городу галопом.',
        duration: 0, price: 0
      });
      spareMin = 0;
    }

    if (spareMin > MAX_WAIT_MIN) {
      // Долгое ожидание — это не «запас на кофе», а полдня на вокзале.
      steps.push({
        time: addMinutes('00:00', cursorAbs), type: 'note',
        title: 'Свободное время: ' + Math.floor(spareMin / 60) + ' ч ' + (spareMin % 60) + ' мин до поезда',
        note: 'Основные точки пройдены, а поезд только в ' + inbound.dep + '. Это много: ' +
          'можно вернуться в понравившееся место, поесть не спеша или уехать более ранним рейсом — ' +
          'он будет в расписании на дату, но займёт часть дня.',
        duration: spareMin, price: 0
      });
    } else if (spareMin >= 15) {
      steps.push({
        time: addMinutes('00:00', cursorAbs), type: 'walk',
        title: 'Запас: кофе и сувениры',
        note: 'До поезда есть ' + spareMin + ' минут. Хватит на кофе и неспешный путь к вокзалу.',
        duration: spareMin, price: 250
      });
      totalPrice += 250;
    }

    if (via) {
      steps.push({
        time: addMinutes(inbound.dep, -40 - (via.minutes || 50)), type: 'transport',
        title: 'Автобус ' + vDo(via.name),
        note: 'Обратно на автовокзал ' + via.name + ' — около ' + Math.round((via.minutes || 50) / 5) * 5 +
          ' минут. Билет — ориентир ' + (via.price || 221) + ' ₽. Выезжайте с запасом: вечерние рейсы бывают полными.',
        duration: via.minutes || 50, price: via.price || 221
      });
      totalPrice += via.price || 221;
    }

    steps.push({
      time: addMinutes(inbound.dep, -40), type: 'walk',
      title: 'К вокзалу',
      note: 'Пешком или на транспорте, с запасом 40 минут: на вокзале нужно найти платформу и пройти посадку.',
      duration: 40, price: 0
    });

    steps.push({
      time: inbound.dep, type: 'transport',
      title: 'Поезд ' + inbound.number + ' домой',
      note: 'Отправление ' + inbound.dep + ', прибытие ' + inbound.arr +
        (inbound.arrNextDay ? ' следующего дня' : '') + '. В пути ' + Math.floor(inbound.durationMin / 60) + ' ч ' +
        (inbound.durationMin % 60) + ' мин.' + (inbound.price ? ' Билет от ' + inbound.price + ' ₽.' : ''),
      duration: inbound.durationMin, price: inbound.price || 0,
      link: inbound.seatsUrl || null
    });
    totalPrice += inbound.price || 0;

    return { steps: steps, total: totalPrice, viable: true };
  }

  global.TripsPlan = {
    loadPlaces: loadPlaces,
    pickOutbound: pickOutbound,
    pickPair: pickPair,
    buildPlan: buildPlan,
    addMinutes: addMinutes,
    toMinutes: toMinutes,
    MIN_HOURS_IN_CITY: MIN_HOURS_IN_CITY,
    MAX_WAIT_MIN: MAX_WAIT_MIN
  };
})(window);
