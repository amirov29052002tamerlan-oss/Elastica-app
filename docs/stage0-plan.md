# Elastica: разбор ТЗ и план этапа 0

Дата: 14.12.2026. Основа: `CLAUDE.md` (ТЗ). Prisma-схема: [schema.prisma](schema.prisma) (в репозитории: `apps/api/prisma/schema.prisma`), проходит `prisma validate` (Prisma 7).

---

## 1. Неясности и противоречия

Отмечено: **[блокирует 0]** — нужен ответ до каркаса; остальное можно решить по умолчанию и вынести в `settings`.

### 1.1. Инфраструктура и этап 0

1. **[блокирует 0] Что поднимает `docker compose up`.** Раздел «Стек» перечисляет `api, admin, postgres, redis, minio, caddy`, а промт этапа 0 только `postgres, redis, minio, caddy`. Критерий готовности «поднимает всё». *Предлагаю:* инфраструктура запускается по умолчанию, а `api` и `admin` в профиле `app` (`docker compose --profile app up`). Mobile в Docker не входит.
2. **[блокирует 0] Куда пушить.** К проекту не подключён репозиторий, а без него не проверить CI. Нужен `owner/repo` (можно пустой приватный).
3. **Сгенерированный SDK.** По ТЗ он лежит в `packages/shared`, там же zod-схемы и i18n. Если генерировать клиент из OpenAPI, который сам строится из zod в shared, получится цикл сборки. *Предлагаю* отдельный пакет `packages/api-client`, а в `shared` оставить zod, типы, i18n и theme.
4. **Генератор OpenAPI-клиента не выбран.** *Предлагаю* `orval` (TanStack Query hooks + fetch).
5. **Vitest или Jest.** *Предлагаю* Vitest везде (для NestJS через `unplugin-swc`).
6. **Деньги: «тиын/тенге».** Это две разные единицы. Поле называется `price_kzt`. *Предлагаю* целые тенге, тиын не используем.
7. **Seed.** Не указано число залов и филиалов, нужны ли учётки персонала, какие абонементы у 20 учениц. *Предлагаю:* 1 филиал, 2 зала; owner, admin и 2 тренера с телефонами; у 14 из 20 учениц есть активный абонемент в разных статусах (активен, заморожен, не активирован, почти истёк); на ближайшие дни есть записи и лист ожидания.

8a. **MinIO.** MinIO Community Edition заархивирован, официальные образы `minio/minio` больше не публикуются. **Решено (14.12):** в проде S3 хостера в РК, локально SeaweedFS (официальный образ `chrislusf/seaweedfs`, S3 API). Код API работает с обычным S3, меняются только переменные `S3_*`.

### 1.2. Модель данных

8. **Частичный уникальный индекс** для `bookings (session_id, user_id)` по активным статусам и `UNIQUE NULLS NOT DISTINCT` для `settings (key, branch_id)` средствами Prisma не описать. Будет raw SQL в миграции. Защиту от двойного бронирования зала и тренера тоже лучше сделать через `EXCLUDE USING gist` по `tstzrange`.
9. **Массивы uuid** (`class_type_ids[]` у тренеров и типов абонементов) не дают внешних ключей. *Предлагаю* join-таблицы.
10. **`push_tokens[]` в `users`.** Токену нужны платформа и дата последнего использования. *Предлагаю* отдельную таблицу `push_tokens`.
11. **Нет таблиц**, которые нужны по тексту ТЗ: `refresh_tokens` (ротация refresh), заметки администратора об ученице, юридические тексты с версиями (согласие «с датой и версией»), хранилище Idempotency-Key. *Предлагаю:* `refresh_tokens`, `client_notes`, `legal_documents`, в `users` добавить `consent_pd_version`, `rules_accepted_at`, `rules_version`. Idempotency-ключи хранить в Redis с TTL 24 ч, а для заказов и операций журнала дублировать в уникальную колонку.
12. **`branch_id` «везде, где важно место»,** но у `class_sessions`, `banners` и `settings` его нет либо он только через зал. *Предлагаю* денормализовать `branch_id` в `class_sessions` и добавить nullable `branch_id` в `banners`. Открытый вопрос: действуют ли абонементы во всех филиалах. Пока считаю, что во всех.
13. **Уровень занятия.** В модели `level` есть только у направления, а в админке его задают при создании занятия. *Предлагаю* `level` у направления (по умолчанию), который можно переопределить в шаблоне и занятии.
14. **Двуязычность контента непоследовательна.** `name_ru/name_kk` есть, а описание, био тренера, баннер и «что взять с собой» на одном языке. *Предлагаю* `_ru/_kk` для всего, что видит ученица.
15. **«Что взять с собой»** есть на карточке занятия, но поля в модели нет. Добавил в `class_types`.
16. **Altegio-идентификаторы** названы по-разному (`altegio_client_id`, `altegio_activity_id`, `altegio_type_id`…), а у тренеров, залов и направлений их нет, хотя импорт их переносит. *Предлагаю* единое `altegio_id` (unique) во всех синхронизируемых таблицах.
17. **Тренер обязан быть `user`** (`trainers.user_id`), то есть иметь телефон. Тренеры из Altegio могут прийти без телефона. *Предлагаю:* оставить связь обязательной, а при импорте без телефона создавать пользователя с `phone = null` без возможности входа.
18. **`waitlist_entries.position`** дублирует «очередь по времени постановки». Убрал, порядок по `created_at`.

### 1.3. Абонементы и журнал

19. **Семантика резерва не описана числами.** *Предлагаю:* `reserve` (reserved +1), `release` (reserved −1), `debit` (visits_left −1, reserved −1), `refund` после debit (visits_left +1). Инвариант `visits_left = Σ delta_visits`, `reserved = Σ delta_reserved`.
20. **Заморозка в журнале** (`freeze/unfreeze`) не меняет занятия, а меняет даты, но поля под дни в журнале нет. Добавил `delta_days`. Не ясно: можно ли разморозить досрочно (и вернуть дни); сколько раз можно замораживать; есть ли минимальный срок заморозки.
21. **Не хватает операций журнала:** «продлить» в админке (сдвиг срока), активация, отмена абонемента при возврате денег. Добавил `extend`, `activate`, `cancel`. Сейчас `refund` означает и возврат занятия, и возврат денег. *Предлагаю:* `refund` только для занятия, а возврат денег = заказ `refunded` + операция `cancel`.
22. **`max_per_day / max_per_week`** есть в типе абонемента, но в алгоритме записи (`POST /bookings`) не проверяются. Считаю, что проверять нужно. Неделя пн–вс по времени студии?
23. **Активация «с первого посещения».** Что считать посещением: запись или отметку? Если отметку, то до неё нет `expires_at`, и непонятно, до какой даты можно записываться. *Предлагаю:* можно записываться в пределах `booking_window_days`, а активация происходит при первой отметке (или авто через N дней).
24. **Выбор абонемента «истекает раньше всех»:** безлимит без даты (не активирован) и пакетный, у кого приоритет? *Предлагаю:* сначала активные по `expires_at`, потом не активированные.
25. **Записи после истечения или в даты заморозки.** При заморозке ТЗ говорит «предложить отменить». А если ученица откажется, записи остаются с резервом на замороженный абонемент? *Предлагаю* не давать заморозить, пока на эти даты есть записи (или отменять их автоматически без списания).

### 1.4. Правила, которые не вынесены в настройки

ТЗ требует все бизнес-числа держать в `settings`, но в тексте ещё есть жёсткие значения. Все вынесу в настройки с этими значениями по умолчанию:

| Значение в ТЗ | Ключ |
| --- | --- |
| 30 мин после конца занятия → `no_show` | `no_show_after_end_min` |
| Авто-запись из листа ожидания, если до начала < 2 ч | `waitlist_auto_book_hours` |
| Авто-активация через 30 дней | `auto_activate_days` |
| Срок жизни QR-токена 60 с, ротация 30 с | `qr_token_ttl_sec`, `qr_rotate_sec` |
| 10 сканов в минуту | `checkin_rate_limit_per_min` |
| Геозона 200 м, флаг выкл. | `geo_check_enabled`, `geo_radius_m` |
| Режим «админ сканирует QR ученицы» | `checkin_mode` |
| Срок жизни заказа 15 мин | `order_ttl_minutes` |
| «Осталось 2 занятия», «истекает через 3 дня» | `notify_visits_left`, `notify_expiry_days` |
| Тихие часы 22:00–09:00 | `quiet_hours_start`, `quiet_hours_end` |

Ещё: текст «Отмена менее чем за 12 часов» должен подставлять `free_cancel_hours`, а не содержать число.

### 1.5. QR и запись

26. **В шаге 4 проверки QR** нет кода ошибки для «абонемент недействителен». *Предлагаю* `MEMBERSHIP_INVALID` (истёк, заморожен, отменён). Нужен ещё `SESSION_CANCELLED`.
27. **Окно отметки кончается через +15 мин,** а `no_show` наступает через 30 мин после конца занятия. Если ученица опоздала на 20 минут, её отмечает только админ вручную. Так задумано?
28. **Запись через лист ожидания.** Если подходящего абонемента нет, авто-запись невозможна. *Предлагаю:* пропускать её и предлагать место следующей, а ей отправить push «освободилось место, купите абонемент». Действует ли бесплатная отмена для того, кто попал в группу из листа ожидания менее чем за 12 ч?
29. **Запись при `booking_close_minutes = 0`** закрывается в момент старта, а отметиться можно до +15 мин. Опоздавшая без записи получит `NO_BOOKING` с предложением записаться, но запись уже закрыта. Скрывать предложение после старта?
30. **Пробное и разовое занятие** в модели только как тип абонемента (`is_trial`, 1 визит). Ограничение «пробное один раз на человека»: принять по умолчанию?

### 1.6. Оплата, юридическое, прочее

31. **«Чеки» в истории оплат.** В Казахстане продажа услуг требует фискального чека (онлайн-ККМ / ОФД). ТЗ это не упоминает. Кто выдаёт чек при оплате через Kaspi и при продаже в студии? На этапе 0 не влияет, но влияет на этап 5.
32. **Kaspi QR на стойке** не попадает в перечень `provider (kaspi / cash / card_pos)`. Добавил `kaspi_qr_pos`, а также `mock`, `kaspi_manual`, `kaspi_direct`, `kaspi_integrator`.
33. **Удаление аккаунта** анонимизирует данные, а `phone` уникален и обязателен. Сделал `phone` nullable, добавил `deleted_at`. Может ли человек снова зарегистрироваться на тот же номер? Предполагаю, что да, как новый пользователь.
34. **«Объединить дубли»** в админке есть, а в модели нет. Добавил `users.merged_into_id`. Записи, абонементы и журнал переносятся на основного пользователя с записью в аудит.
35. **«Владелец: сотрудники».** Пароль для персонала не нужен (вход по OTP), но тогда админке нужен вход по телефону, и тот же SMS-шлюз. На этапе 0 будет mock-провайдер, коды в логах api.
36. **Expo + pnpm.** Expo SDK 54+ поддерживает изолированные зависимости pnpm, но часть нативных библиотек ещё нет. Если что-то сломается, включу `node-linker=hoisted` только для mobile.
37. **Вопросы к студии** (последний раздел ТЗ) не заполнены. Seed строится на выдуманных демо-данных, правила берутся из умолчаний. Это ожидаемо и на каркас не влияет.

---

## 2. Структура монорепозитория

```
elastica/
├─ CLAUDE.md
├─ README.md
├─ package.json                 # корневые скрипты, packageManager: pnpm@10
├─ pnpm-workspace.yaml
├─ turbo.json
├─ tsconfig.base.json
├─ eslint.config.mjs            # flat config, общий
├─ .prettierrc
├─ .editorconfig
├─ .nvmrc                       # 22
├─ .env.example
├─ .gitignore
├─ docker-compose.yml           # postgres, redis, s3 (SeaweedFS), caddy (+ profile app: api, admin)
├─ infra/
│  ├─ caddy/Caddyfile
│  ├─ postgres/init.sql         # расширения: pgcrypto, btree_gist, citext
│  └─ s3/ (entrypoint.sh, create-bucket.sh)
├─ .github/workflows/ci.yml     # lint, typecheck, test (+ postgres service)
├─ apps/
│  ├─ api/                      # NestJS
│  │  ├─ Dockerfile
│  │  ├─ prisma.config.ts
│  │  ├─ prisma/
│  │  │  ├─ schema.prisma
│  │  │  ├─ migrations/
│  │  │  └─ seed/ (index.ts, data/*.ts)
│  │  ├─ src/
│  │  │  ├─ main.ts, app.module.ts
│  │  │  ├─ config/             # zod-валидация env
│  │  │  ├─ common/             # фильтр ошибок {code,message,details}, idempotency, guards ролей
│  │  │  ├─ prisma/             # PrismaService
│  │  │  ├─ health/
│  │  │  └─ modules/            # auth, clients, staff, schedule, bookings, memberships,
│  │  │                         # checkins, payments, notifications, reports, settings,
│  │  │                         # integrations/altegio — на этапе 0 пустые модули
│  │  └─ test/                  # vitest, testcontainers-хелпер
│  ├─ admin/                    # Next.js App Router + Tailwind + shadcn/ui
│  │  ├─ Dockerfile
│  │  ├─ app/ (layout, page, (auth)/login, kiosk/)
│  │  ├─ components/ui/
│  │  └─ lib/
│  └─ mobile/                   # Expo + Expo Router
│     ├─ app.config.ts, eas.json
│     ├─ app/ (_layout, (tabs)/index|schedule|scanner|memberships|profile)
│     └─ src/ (i18n, theme, api)
└─ packages/
   ├─ shared/                   # zod-схемы, enum-ы, коды ошибок, i18n (ru, kk), theme tokens
   │  └─ src/ (schemas/, errors.ts, i18n/{ru,kk}.json, theme/)
   ├─ api-client/               # генерируется orval из OpenAPI (этап 1)
   └─ config/                   # общий tsconfig и eslint-пресеты
```

---

## 3. Prisma-схема

Полный текст: [schema.prisma](schema.prisma). Что изменено относительно таблицы ТЗ:

- 25 моделей: 20 из ТЗ плюс `push_tokens`, `refresh_tokens`, `client_notes`, `legal_documents` и две join-таблицы (`trainer_class_types`, `membership_type_class_types`).
- Единое `altegio_id` (unique, nullable) в синхронизируемых таблицах.
- `class_sessions.branch_id` денормализован, `level` переопределяется в шаблоне и занятии.
- `membership_ledger`: добавлены `delta_days`, `idempotency_key`, операции `activate`, `extend`, `cancel`.
- `memberships`: `starts_at` / `expires_at` nullable до активации, добавлены `activate_by`, `frozen_from`.
- `orders`: провайдеры `mock / kaspi_direct / kaspi_integrator / kaspi_manual / kaspi_qr_pos / cash / card_pos`, `paid_late`, `sold_by_id`, `idempotency_key`, unique (`provider`, `provider_payment_id`).
- `checkins.booking_id` unique: двойная отметка невозможна на уровне БД.
- В raw SQL миграции: частичные уникальные индексы `bookings` и `waitlist_entries`, `UNIQUE NULLS NOT DISTINCT` для `settings`, `EXCLUDE USING gist` против пересечения занятий одного зала и одного тренера, `CHECK (capacity > 0)`, `CHECK (reserved >= 0)`.

---

## 4. План этапа 0: файлы

**Корень:** `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `eslint.config.mjs`, `.prettierrc`, `.editorconfig`, `.nvmrc`, `.gitignore`, `.env.example`, `README.md` (запуск за 3 команды), `CLAUDE.md`.

**Инфраструктура:** `docker-compose.yml`, `infra/caddy/Caddyfile` (`api.localhost`, `admin.localhost`, `s3.localhost`), `infra/postgres/init.sql`, `infra/s3/entrypoint.sh`, `infra/s3/create-bucket.sh`, `apps/api/Dockerfile`, `apps/admin/Dockerfile`.

**packages/config:** `tsconfig/{base,node,nextjs,expo}.json`, `eslint/{base,nest,next,expo}.mjs`.

**packages/shared:** `package.json`, `tsconfig.json`, `src/index.ts`, `src/enums.ts` (те же значения, что в Prisma), `src/errors.ts` (коды `NO_SEATS`, `NO_MEMBERSHIP`, `QR_EXPIRED`…), `src/settings.ts` (ключи настроек + zod + умолчания из ТЗ), `src/schemas/*.ts` (заготовки), `src/i18n/{ru,kk}.json`, `src/theme/tokens.ts` (светлая и тёмная палитры-заглушки), `src/time.ts` (UTC ↔ время студии), тест `settings.test.ts`.

**apps/api:** `package.json`, `tsconfig.json`, `nest-cli.json`, `vitest.config.ts`, `prisma.config.ts`, `prisma/schema.prisma`, `prisma/migrations/0001_init/migration.sql`, `prisma/migrations/0002_constraints/migration.sql` (raw SQL), `prisma/seed/index.ts` + `data/` (branch, rooms, staff, class-types, membership-types, schedule, clients), `src/main.ts` (Swagger на `/docs`), `src/app.module.ts`, `src/config/env.ts`, `src/prisma/prisma.service.ts`, `src/common/errors/*` (формат `{code,message,details}`), `src/common/idempotency/*` (заготовка), `src/health/health.controller.ts`, пустые модули из раздела «Архитектура», `test/setup.ts`, `test/health.e2e.test.ts`, `test/seed.int.test.ts` (Testcontainers: миграции + seed → 14 дней расписания, 20 учениц, ограничения БД работают).

**apps/admin:** `package.json`, `next.config.ts`, `tsconfig.json`, `postcss.config.mjs`, `app/globals.css`, `app/layout.tsx`, `app/page.tsx` (заглушка дашборда, проверка `/health` API), `app/kiosk/page.tsx` (заглушка), `components.json` + `components/ui/button.tsx` (shadcn), `lib/utils.ts`, smoke-тест.

**apps/mobile:** `package.json`, `app.config.ts`, `eas.json`, `tsconfig.json`, `babel.config.js`, `metro.config.js` (monorepo), `app/_layout.tsx`, `app/(tabs)/_layout.tsx` + 5 экранов-заглушек с i18n-ключами и тёмной темой, `src/i18n.ts`, smoke-тест.

**CI:** `.github/workflows/ci.yml`: pnpm install с кешем, `turbo run lint typecheck test`, Docker для Testcontainers.

**Готово, когда:** `docker compose up` поднимает инфраструктуру, а `docker compose --profile app up` ещё и api с admin; `pnpm db:migrate && pnpm db:seed` дают демо-расписание на 14 дней; `pnpm lint typecheck test` зелёные локально и в CI.
