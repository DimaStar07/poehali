/* Планировщик поездки: реальное расписание + достопримечательности → план по часам.

   Принципы (чтобы не врать):
   1. Время поездов берётся из data/schedule — это настоящие рейсы с датами.
   2. Время работы музеев берётся только там, где оно известно точно (в данных
      места указано "hours"); иначе пишем «уточните часы» и не выдумываем.
   3. Цены — минимумы из расписания и ориентиры по билетам; помечаем «от».
   4. Если рейсов на дату нет — так и говорим, не подставляем чужие.

   Отсюда получается тот же формат шагов, что у готовой Тулы:
   { time, type, title, note, duration, price } — страница рисует их тем же кодом.
*/
(function (global) {
  'use strict';

  var PLACES = null; // ленивая загрузка data/places.json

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

  // Подобрать поезд туда: выезд утром, приезд не позже 13:00, если возможно.
  function pickOutbound(trains, date) {
    var ok = trains.filter(function (t) { return t.dates.indexOf(date) >= 0; });
    if (!ok.length) return null;
    var morning = ok.filter(function (t) {
      var dep = toMinutes(t.dep);
      return dep >= toMinutes('05:00') && dep <= toMinutes('10:30');
    });
    var pool = morning.length ? morning : ok;
    // Предпочитаем приезд к 12:00, но не позже 14:00.
    var scored = pool.map(function (t) {
      var arrival = toMinutes(t.arr) + (t.arrNextDay ? 1440 : 0);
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

  // Обратный: последний, что уходит после 19:00 и приезжает не позже 02:00.
  function pickInbound(trains, date) {
    var ok = trains.filter(function (t) { return t.dates.indexOf(date) >= 0; });
    if (!ok.length) return null;
    var evening = ok.filter(function (t) {
      var dep = toMinutes(t.dep);
      return dep >= toMinutes('18:00');
    });
    var pool = evening.length ? evening : ok;
    return pool.slice().sort(function (a, b) {
      return toMinutes(b.dep) - toMinutes(a.dep);
    })[0];
  }

  // Свободное окно в городе: от приезда+дорога до кремля, до отхода на вокзал.
  function buildPlan(opts) {
    var city = opts.city;
    var place = opts.place || {};
    var outbound = opts.outbound;
    var inbound = opts.inbound;
    var date = opts.date;

    var steps = [];
    var totalPrice = 0;

    // Честная проверка до всяких планов: если дорога в одну сторону дольше
    // шести часов, «одним днём» — это не поездка, а два дня в поезде.
    // Лучше сказать это сразу, чем рисовать красивый таймлайн на 40 минут.
    if (outbound && outbound.durationMin > 360) {
      var hours = Math.round(outbound.durationMin / 60);
      return {
        steps: [], total: 0, viable: false,
        reason: 'Дорога в одну сторону — около ' + hours + ' ч. Одним днём так не съездить: ' +
          'вы проведёте в поезде больше времени, чем в городе. Нужна поездка с ночёвкой на 2 дня.',
        tooLong: true
      };
    }

    if (outbound) {
      steps.push({
        time: outbound.dep, type: 'transport',
        title: 'Поезд ' + outbound.number + (outbound.train ? ' (' + outbound.train + ')' : '') + ' → ' + (place.cityName || city),
        note: 'Отправление ' + outbound.dep + ', прибытие ' + outbound.arr +
          (outbound.arrNextDay ? ' следующего дня' : '') + '. В пути ' + Math.floor(outbound.durationMin / 60) + ' ч ' +
          (outbound.durationMin % 60) + ' мин.' + (outbound.price ? ' Билет от ' + outbound.price + ' ₽.' : '') +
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

    // Дорога от вокзала до центра.
    steps.push({
      time: addMinutes(arrive, 5), type: 'transport',
      title: 'Вокзал → центр',
      note: (place.stationToCenter || 'От вокзала до центра — 15–25 минут пешком или на транспорте. Уточните на месте по указателям.'),
      duration: 20, price: 0
    });

    var cursor = addMinutes(arrive, 25);
    var spots = (place.spots || []).slice(0, 6);
    var i;

    // Сколько времени всего в городе: от приезда до отхода на вокзал.
    if (inbound) {
      var totalInCity = diff(arrive, inbound.dep);
      if (totalInCity < 180) {
        return {
          steps: [], total: 0, viable: false,
          reason: 'В городе всего ' + Math.round(totalInCity / 60) + ' ч ' + (totalInCity % 60) + ' мин между поездами. ' +
            'Этого не хватит даже на одну большую точку — не то что на маршрут. Выберите другой день или поездку с ночёвкой.',
          tooShort: true
        };
      }
    }

    // Обед ставим между второй и третьей точкой, около 13:00–14:00.
    for (i = 0; i < spots.length; i++) {
      var s = spots[i];
      var dur = s.duration || 60;

      if (i === 2 && toMinutes(cursor) >= toMinutes('12:30') && toMinutes(cursor) <= toMinutes('15:00')) {
        steps.push({
          time: cursor, type: 'food',
          title: place.lunch || 'Обед',
          note: (place.lunchNote || 'Ищите столовую или кафе в стороне от главных туристических улиц: там дешевле на треть за те же блюда.'),
          duration: 60, price: place.lunchPrice || 550
        });
        totalPrice += place.lunchPrice || 550;
        cursor = addMinutes(cursor, 60);
      }

      steps.push({
        time: cursor, type: 'place',
        title: s.name,
        note: (s.note || '') +
          (s.hours ? ' Часы: ' + s.hours + '.' : ' Часы работы уточните перед поездкой — по датам они меняются.') +
          (s.ticket ? ' Билет: ' + s.ticket + '.' : ''),
        duration: dur, price: s.price || 0,
        hours: s.hours || null
      });
      totalPrice += s.price || 0;
      cursor = addMinutes(cursor, dur);
    }

    // Успеваем ли на вокзал.
    if (inbound) {
      var leaveCity = addMinutes(inbound.dep, -45);
      if (toMinutes(cursor) > toMinutes(leaveCity)) {
        steps.push({
          time: leaveCity, type: 'note',
          title: 'Пора на вокзал',
          note: 'Программа плотнее, чем окно до поезда. К ' + inbound.dep + ' нужно быть на вокзале: последние точки можно сократить.',
          duration: 0, price: 0
        });
      } else {
        steps.push({
          time: cursor, type: 'walk',
          title: 'Запас: кофе и сувениры',
          note: 'До поезда есть ' + diff(cursor, leaveCity) + ' минут. Хватит на кофе и неспешный путь к вокзалу.',
          duration: diff(cursor, leaveCity), price: 250
        });
        totalPrice += 250;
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
    }

    return { steps: steps, total: totalPrice, viable: true };
  }

  global.TripsPlan = {
    loadPlaces: loadPlaces,
    pickOutbound: pickOutbound,
    pickInbound: pickInbound,
    buildPlan: buildPlan,
    addMinutes: addMinutes,
    toMinutes: toMinutes
  };
})(window);
