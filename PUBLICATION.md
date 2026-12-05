# Публикация сайта и выход в поиск

Сайт: **https://dimastar07.github.io/poehali/**
Бесплатно, открывается из России, индексируется. Ссылку можно отправлять кому угодно.

## Почему не Surge

Surge на бесплатном поддомене подменяет `robots.txt` своим:

```
# surge.sh subdomains are not indexed by search engines.
User-agent: *
Disallow: /
```

Сайт на `*.surge.sh` в поиск попасть **не может** — это политика хостинга.

## Хостинг: GitHub Pages

| | из РФ (check-host) | свой robots.txt | бесплатно |
|---|---|---|---|
| `*.surge.sh` | 200 | нет | да |
| `*.pages.dev` | таймаут | да | да |
| `*.vercel.app` | 200 | да | проект создать нельзя (403) |
| `github.io` | 200 | да | да |

Токен: `secrets/github.json`, аккаунт `DimaStar07`, план Pro.

## Как устроено

```
data/cities.json          источник правды: 10 городов и маршруты
assets/app.js             рендер; понимает /gorod/<slug>/ и /marshrut/<slug>/
index.html, route.html    шаблоны (в них текста нет — он приходит из JSON)
build/                    готовый сайт: копия + статические страницы
scripts/prerender.mjs     Chrome собирает HTML с текстом внутри
scripts/build-sitemap.mjs sitemap.xml и robots.txt
scripts/build-llms.mjs    llms.txt и data/site.json для ИИ-поисковиков
scripts/indexnow.mjs      сообщает Яндексу и Bing о страницах
scripts/deploy-github.mjs публикует build/ через GitHub API
build.ps1                 всё сразу
```

### Зачем предрендер

Сайт рисуется скриптами из `data/*.json`. В исходном HTML текста нет, и поисковик
видит пустую страницу. `prerender.mjs` запускает Chrome, дожидается отрисовки и
сохраняет результат в `build/`: в HTML появляются заголовки, шаги маршрута, смета.
Шаблоны при этом не меняются — предрендер только читает их через локальный сервер.

### Красивые адреса

`/gorod/tula/` и `/marshrut/tula-1d/` вместо `?slug=`. Старые адреса
(`route.html?slug=...`) тоже работают. Во вложенных папках стоит `<base href>`,
чтобы относительные пути к `assets/` не ломались.

## Сборка и публикация

```powershell
# 1. локальный сервер с красивыми адресами (один раз, в отдельном окне)
powershell -ExecutionPolicy Bypass -File $env:LOCALAPPDATA\Temp\opencode\serve-pretty.ps1

# 2. сборка
powershell -ExecutionPolicy Bypass -File build.ps1

# 3. публикация
$env:GH_TOKEN = (Get-Content ..\..\secrets\github.json | ConvertFrom-Json).token
node scripts/deploy-github.mjs DimaStar07/poehali build

# 4. сообщить поисковикам
node scripts/indexnow.mjs
```

## Поиск: что сделано

- `robots.txt`: `Allow: /`, ссылка на карту сайта.
- `sitemap.xml`: 22 адреса (главная, «как считали», 10 городов, 10 маршрутов).
- IndexNow: отправлено в `api.indexnow.org` и `yandex.com/indexnow`, оба ответили `202`.
- `llms.txt` и `data/site.json`: каталог для нейросетевых поисковиков
  (Яндекс Нейро, ChatGPT, Perplexity) — чтобы они могли ссылаться на сайт.
- `schema.org/TouristTrip` на каждом маршруте: цена, пункты, провайдер.

## Что осталось за вами

1. **Яндекс.Вебмастер.** Сайт уже добавлен, права не подтверждены: Яндекс
   включил капчу на частые проверки. Файл `yandex_ff7c42faaa78e962.html` лежит
   в корне, метатег `yandex-verification` стоит в `https://dimastar07.github.io/`.
   Нужно один раз нажать «Подтвердить»:
   https://webmaster.yandex.ru/site/https:dimastar07.github.io:443/settings/access/
   После подтверждения: «Индексирование» → «Переобход страниц» → отправить
   `https://dimastar07.github.io/poehali/`.

   Важно: Яндекс считает корнем домена `dimastar07.github.io`, а сайт живёт в
   `/poehali/`. Запросы и статистика будут по всему домену, не только по сайту.
   Свой домен это решает — но индексация подпапки работает и так.

2. **Google Search Console.** Нужен вход в ваш Google-аккаунт (сохранённых
   данных нет, пароль наугад не вводил). После входа: добавить ресурс
   `https://dimastar07.github.io/poehali/`, подтвердить метатегом (я вставлю),
   отправить `sitemap.xml`.

3. **Свой домен** (по желанию, ~200–300 ₽/год). Свободны: `tuda-i-obratno.ru`,
   `na-vyhodnye.ru`, `poehali.guide`, `poehali.today`. Тогда Яндекс и Google
   видят сайт как отдельный ресурс, и ссылка выглядит как бренд. Переезд:
   `scripts/set-base.mjs https://новый-домен`, пересборка, DNS на GitHub Pages.

## Ограничение LLM-прокси

Блок «Спросить» ходит на `https://trips-llm.pages.dev`. Из этой сети `pages.dev`
рвётся по HTTP/2, но с российских узлов check-host отвечает 200. В клиенте
таймаут 8 с и «предохранитель» на 30 минут: если прокси не ответил, работает
резервный канал. CORS воркера разрешает `https://dimastar07.github.io`.
