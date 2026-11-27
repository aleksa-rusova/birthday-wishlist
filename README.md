# Сашин вишлист · 16 декабря

Личный каталог подарков. Ориентиры цен и цели сборов видны сразу. Гости могут занять подарок или выбрать банк и скинуться.

## Как работает

- **Купить самому.** На карточке есть ориентир цены и ссылки на товар, афишу или подходящие варианты. Гость нажимает «Купить самому», затем «Подтвердить бронь». Остальные видят «Уже заняли». Покупку гость оформляет на сайте магазина или театра. Отменить бронь можно через «Моя бронь» в том же браузере. Хозяйка может снять её в панели.
- **Скинуться.** Можно выбрать любой свободный подарок или открыть карточку «Просто скинуться» и перевести любую сумму. При переходе по общей ссылке в карточке показано название подарка для сообщения к переводу. Если пометки нет и назначение неизвестно, хозяйка учитывает перевод в общем сборе. Цель на выходные 30 000 ₽. На ипотеку можно перевести любую сумму. Для покупок ориентиром служит цена на карточке. У забронированных и собранных подарков кнопка перевода скрыта.
- **Данные.** Для брони гостю достаточно подтверждения в карточке. Браузер хранит случайный ключ брони. Supabase хранит его хеш, подарок и время брони или отмены. Сумму и сообщение о переводе гость указывает в банке. Связь перевода с подарком и суммы хозяйка сверяет вручную. В Лили отправляется название подарка и событие брони.

## Открыть предпросмотр

Из этой папки, с Node.js 24:

```powershell
npm ci
npm run dev
```

Открой адрес, который напечатает Vite. Каталог подхватит [список подарков](src/wishlist.json). Действия в предпросмотре видны в текущем браузере. Панель открывается по ссылке внизу каталога. Если есть локальный файл `.env.bank-links.local.json`, реальные банковские ссылки можно посмотреть в `npm run dev:banks`. Этот режим работает на компьютере, где запущен Vite.

## Подключить живой каталог

1. Создай отдельный проект Supabase. В **SQL Editor** последовательно выполни все файлы из [migrations](supabase/migrations) по префиксу даты.
2. В **Authentication → Users** создай свою учётную запись с паролем и подтверждённой почтой. Отключи **Allow new users to sign up**. Скопируй UUID своей учётной записи и добавь его в закрытый список администраторов.

   ```sql
   insert into wishlist_private.admins (user_id)
   values ('UUID_ИЗ_AUTHENTICATION_USERS');
   ```

3. Укажи URL проекта и ключ **Publishable key** (`sb_publishable_…`) в локальном файле `.env.live.local` по примеру [.env.example](.env.example). Для GitHub Pages создай переменные с теми же именами в **Settings → Secrets and variables → Actions → Variables**. Ключи `service_role` и `sb_secret_…` держи в Supabase.
4. Запусти `npm run --silent catalog:sql` и выполни результат в **SQL Editor**. Чтобы заодно перенести банковские ссылки из локальных настроек, запусти `npm run --silent catalog:sql -- --with-banks`. Импорт сохраняет уже настроенные банки и брони. Поле `amount` хранит сумму в копейках. Для покупки это ориентир цены, для сбора это цель.
5. Запусти `npm run dev:live` и открой `admin.html`. Общие ссылки на Сбер, Т‑Банк, ВТБ и Альфа-Банк добавляй у карточки «Просто скинуться». Если у подарка есть своя ссылка на тот же банк, гость увидит её вместо общей.
6. После сверки укажи итог по каждому банку. Поступления с указанным подарком учитывай на его карточке, остальные в общем сборе. Например, если на один подарок в Сбере было 1 000 ₽ и пришло ещё 500 ₽, в панели у этого подарка поставь 1 500 ₽.

Гости открывают каталог напрямую. Общие статусы обновляются при возвращении во вкладку и примерно раз в 25 секунд. Учётная запись хозяйки проходит вход через Supabase Auth. В панели отдельно доступны активные брони и прежние отметки о переводах, если они были в старой версии.

На бесплатном Supabase проект может быть поставлен на паузу при низкой активности. Перед отправкой ссылки проверь, что проект активен и каталог открывается на телефоне через мобильную сеть. [Справка о паузах в Supabase](https://supabase.com/docs/guides/platform/free-project-pausing)

## Включить уведомления от Лили

Подключение опционально. При подтверждении или снятии брони появляется одно событие. Планировщик передаёт его Лили через серверную функцию. Сбор денег принимает банк, уведомления о поступлениях приходят из банка.

1. Разверни Edge Function `notify-lili` из этого проекта в том же Supabase. Для вызова используется отдельный секрет в заголовке `x-wishlist-cron-secret`.
2. В секретах Edge Function задай `LILI_BOT_TOKEN` и `LILI_CHAT_ID` для личного чата с Лили. Добавь случайный `LILI_CRON_SECRET`. Ключи остаются в Supabase, а доступ к обычному меню Лили работает через её текущий webhook.
3. В Supabase Vault добавь `wishlist_project_url` с URL проекта и `wishlist_lili_cron_secret` с тем же значением, что у `LILI_CRON_SECRET`. Включи расширения `pg_cron` и `pg_net` и выполни [SQL для расписания](supabase/notify-lili-cron.sql). Проверка очереди запускается раз в минуту.

[Документация Supabase об Edge Functions и расписании](https://supabase.com/docs/guides/functions/schedule-functions)

## Опубликовать на GitHub Pages

1. Загрузи содержимое этой папки в корень отдельного репозитория, включая `.github`. Оставь локальные `.env*.local`, `node_modules` и результаты проверок на компьютере. Для них есть `.gitignore`.
2. Выбери **Settings → Pages → Build and deployment → Source → GitHub Actions**.
3. В **Actions → Publish wishlist to GitHub Pages → Run workflow** выбери `live`, чтобы включить общие брони и переводы. Сборка проверит наличие URL проекта и публичного ключа. Режим `demo` служит для предпросмотра, данные в нём сохраняются в браузере. После публикации GitHub покажет адрес сайта, а панель хозяйки будет по тому же адресу с `admin.html` в конце.
4. Перед отправкой гостям открой ссылку со смартфона. Проверь общую бронь в двух браузерах и переходы по активным банковским ссылкам. Суммы сборов проверяй в предпросмотре или отдельной тестовой базе.

Любой получивший ссылку сможет открыть каталог. Метка `noindex` просит поисковики пропустить сайт. [Инструкция GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

## Проверки проекта

- `npm test` применяет SQL-миграции к локальному PostgreSQL в PGlite. Проверяет импорт, брони, суммы банков и очередь уведомлений. Отправка в Telegram проверяется на имитации ответа Bot API.
- `npm run test:browser` запускает Playwright. Если Chrome отсутствует, установи Chromium командой `npx playwright install chromium`. Проверки используют демо и локальные ответы базы. Банк имитируется.
- `npm run build` собирает демо в `dist`. `npm run build:live` собирает рабочую версию с настроенным Supabase.

## Акварельные рисунки

Обложка и рисунки для карточек сохранены в [public/images](public/images) как `sketch-*.webp`. Они созданы встроенным ImageGen с опорой на акварельный указатель канала. [Запросы к генератору](ARTWORK.md)

### Фотографии первой версии

Семь WebP в [public/images](public/images) созданы встроенным ImageGen и сжаты для сайта.

<details>
<summary>Запросы для фотографий</summary>

**hero.webp**

> Create one production-ready 3:2 landscape editorial photograph for the hero of a chic personal Moscow December birthday gift wishlist microsite. On a pale warm ivory seamless studio tabletop, three paper presents in muted ballet pink, burgundy and cream, largest pink box in the right-middle foreground, with a deep raspberry red satin ribbon tied in an expressive real bow, long looping tails curling elegantly across the frame. One tiny deep red glossy cherry-like ornament and understated whorls in the ribbon optional; absolutely no Christmas ornaments or snow. Slight overhead angle like a high-end magazine print campaign, bright raking late morning winter window light, crisp beautiful angled soft-edged shadows pointing left, analog fine grain, tactile matte wrappings, genuinely photorealistic. Composition fills the panel, motion from lower left toward upper right, no props clipped at the whole right edge, warm pale pink-red tonal harmony, curated and a little playful. No lettering anywhere, no brands, no watermark, no typography, no border. This is a single editorial natural photograph.

**Шаблон для карточек**

> One 3:2 landscape photorealistic high-end editorial photograph for a modern independent December birthday gift catalogue. Medium-wide crop with the subject immediately recognizable at thumbnail size and centered horizontally, image is full-bleed edge to edge. Subject: {subject}. Understated art direction, real materials, subtle fine film grain, naturalistic photographic light, modern boutique editorial. No watermark, brand, labels, letters, borders, or text.

| Файл | Subject |
| --- | --- |
| book.webp | a single hardcover photography art book with plain dusky burgundy cloth cover and clean cream pages, resting a little diagonally on pale cream studio paper with a sheet of paper underneath, cover entirely blank |
| headphones.webp | one pair of over-ear headphones in warm ivory matte plastic, thick plush cream cushions, angled resting still life on a soft pale mauve seamless paper sweep |
| cup.webp | a single handmade ivory glazed ceramic mug with big rounded handle and a few dark raspberry-red hand-painted polka dots, on a desaturated pale blush slab, no drink |
| workshop.webp | a close-cropped view of a clay-smeared artisan's hands shaping an earthy stoneware bowl on a pottery wheel in a real ceramics studio, close framing, ivory linen apron, clay and warm cream tones, no faces |
| theater.webp | plush burgundy velvet theatre seats and a glimpse of a proscenium in an elegant empty small theatre with red velvet curtain and faint amber sidelights, architectural photograph, velvety raspberry reds |
| weekend.webp | a tiny contemporary dark timber A-frame cabin with warmly lit windows surrounded by silver birch and thin snow in a pale December twilight, photographer is across a clearing with a clear trail, soft dusty pale gray-lavender and winter ivory balanced with dark oak |

</details>
