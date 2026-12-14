# Elastica: план этапа 1 (домен и API)

Дата: 14.12.2026. Основа: `CLAUDE.md` (разделы «Бизнес-правила», «Модель данных», «Технический стек», промт «Этап 1»), каркас этапа 0 в `main`.

Критерии готовности из ТЗ: тест гонки (20 параллельных записей на 1 место → ровно 1 успех); остаток абонемента всегда равен сумме журнала; покрытие доменных сервисов ≥ 80%.

## 1. Что входит

| Модуль | Что делаю | Эндпоинты |
| --- | --- | --- |
| `auth` | OTP по телефону: интерфейс `OtpSender` + `MockOtpSender` (код в лог api). JWT access 15 мин + refresh 30 дней с ротацией и отзывом всей цепочки при повторном использовании. Глобальные `JwtAuthGuard` и `RolesGuard` (роли проверяются на сервере). Согласие на ПД с версией текста. | `POST /auth/otp/request`, `POST /auth/otp/verify`, `POST /auth/refresh`, `POST /auth/logout`, `GET/PATCH /me` |
| `settings` | `SettingsService`: таблица `settings` поверх значений по умолчанию из `packages/shared`, переопределение на филиал, кэш с сбросом при изменении, аудит изменений. | `GET /settings` (owner/admin), `PATCH /settings` (owner) |
| `schedule` | Список занятий на окно записи с фильтрами (направление, тренер, время суток, только со свободными местами) и счётчиком «свободно X из Y» в одном запросе. Карточка занятия. Для персонала: создать, изменить, отменить занятие; шаблоны и генерация занятий из шаблонов. Отмена студией возвращает резервы (а уже списанное — через `refund`) и шлёт уведомление. | `GET /sessions`, `GET /sessions/:id`, `POST/PATCH /sessions`, `POST /sessions/:id/cancel`, `GET/POST/PATCH /schedule-templates` |
| `bookings` | `POST /bookings` в одной транзакции с `SELECT … FOR UPDATE` на строке занятия, все проверки из ТЗ, выбор абонемента «истекает раньше всех». Отмена с бесплатным окном и поздней отменой. Мои записи (предстоящие, прошедшие). | `POST /bookings`, `POST /bookings/:id/cancel`, `GET /me/bookings` |
| `memberships` | Журнал `membership_ledger` как единственный способ менять остаток: одна функция `applyLedger()` пишет операцию и пересчитывает кэш в той же транзакции. Покупка (для оплаты и продажи в студии на этапах 4–5), активация, заморозка и разморозка, истечение, ручная корректировка с обязательным комментарием и аудитом. | `GET /me/memberships`, `GET /me/memberships/:id/history`, `POST /me/memberships/:id/freeze`, `POST /me/memberships/:id/unfreeze`, `GET /membership-types` (каталог) |
| `waitlist` | Очередь по времени постановки, предложение места с таймером `waitlist_confirm_minutes`, переход к следующей, авто-запись, если до начала меньше `waitlist_auto_book_hours`. | `POST /sessions/:id/waitlist`, `DELETE /waitlist/:id`, `POST /waitlist/:id/accept`, `GET /me/waitlist` |
| `notifications` | Запись в таблицу `notifications` + интерфейс `PushSender` с mock. Реальная отправка через Expo — на этапе 3. Тихие часы для маркетинга. | `GET /me/notifications`, `POST /me/push-tokens` |
| Фоновые задачи | BullMQ (Redis): напоминания, `no_show`, истечение абонементов в полночь студии, авто-активация, истечение предложений листа ожидания, генерация занятий из шаблонов. Логика каждой задачи — метод сервиса `run(now)`, его и тестирую; BullMQ только вызывает по расписанию. | — |
| Общее | Интерсептор `Idempotency-Key` (Redis, 24 ч) для мутирующих запросов. Новые коды ошибок в `packages/shared` + переводы ru/kk. Swagger с DTO из zod. Генерация клиента `packages/api-client` (orval → fetch + TanStack Query hooks). | — |

Тесты: Testcontainers (реальный Postgres 16 и Redis). Для окружений без Docker добавляю запасной путь `TEST_DATABASE_URL` / `TEST_REDIS_URL`. Покрытие считается `@vitest/coverage-v8` с порогом 80% на `src/modules/**/*.service.ts`, CI падает ниже порога.

## 2. Решения, которые принимаю сам (помечены как «по умолчанию»)

Ответов студии пока нет, поэтому беру разумный вариант и выношу числа в `settings`.

1. **Поздняя отмена.** Без флага `confirm_late: true` сервер отвечает `LATE_CANCEL_CONFIRM_REQUIRED` с числом часов в `details`, приложение показывает предупреждение и повторяет запрос с флагом.
2. **Лимиты `max_per_day / max_per_week`** проверяю при записи. Неделя — пн–вс по времени студии. Считаются записи `booked` и `attended`.
3. **Активация «с первого посещения».** Не активированный абонемент годится для записи на любую дату в окне записи. Активируется при первой отметке (этап 2) или автоматически через `auto_activate_days`.
4. **Выбор абонемента:** сначала активные по возрастанию `expires_at`, затем не активированные.
5. **Безлимит.** Остаток не проверяется, но резерв всё равно ведётся, чтобы журнал был единым.
6. **Заморозка.** Минимум 1 день, можно несколько раз в пределах лимита типа. Если на эти даты есть записи, сервер отвечает `FREEZE_HAS_BOOKINGS` со списком, приложение предлагает их отменить (бесплатно). Досрочная разморозка возвращает неиспользованные дни.
7. **Неявка** (`no_show`) списывает занятие, если `no_show_burns = true`, иначе снимает резерв. Поздняя отмена так же зависит от `late_cancel_burns`.
8. **Лист ожидания без подходящего абонемента.** Место предлагается следующей, а этой ученице уходит push «освободилось место, купите абонемент».
9. **Запись из листа ожидания** подчиняется обычным правилам отмены, в том числе авто-запись менее чем за 2 часа.
10. **Встать в лист ожидания** можно только при 0 свободных мест (`SEATS_AVAILABLE` иначе).
11. **OTP.** 6 цифр, живёт 5 минут, 5 попыток, повторная отправка не чаще раза в 60 секунд и не больше 5 раз в час на номер. Числа в `settings` (`otp_*`).
12. **Персонал** входит тем же OTP; роли приходят в access-токене и перепроверяются из БД на чувствительных действиях.
13. **Счётчик мест в реальном времени.** На этапе 1 сервис публикует внутреннее событие «места изменились». WebSocket-шлюз подключаю на этапе 2 вместе с киоском, приложение подпишется на этапе 3.

## 3. Открытые вопросы к студии (на работу этапа 1 не влияют)

- Подходят ли решения 1–13 выше, особенно 6 (заморозка при наличии записей) и 9 (отмена после авто-записи из листа ожидания).
- Пробное занятие — один раз на человека? Нужно на этапе 5.
- Опоздавшая больше чем на 15 минут: только ручная отметка админом? Нужно на этапе 2.

## 4. Файлы

```
apps/api/src/
├─ common/
│  ├─ auth/            jwt.guard.ts, roles.guard.ts, current-user.decorator.ts, public.decorator.ts
│  ├─ idempotency/     idempotency.interceptor.ts (Redis)
│  ├─ redis/           redis.module.ts
│  ├─ zod/             zod-body.pipe.ts, zod-openapi.ts
│  └─ clock.ts         Clock (подменяется в тестах)
├─ modules/
│  ├─ auth/            auth.controller.ts, auth.service.ts, otp.service.ts, otp-sender.ts, tokens.service.ts, me.controller.ts
│  ├─ settings/        settings.service.ts, settings.controller.ts
│  ├─ schedule/        schedule.service.ts, templates.service.ts, schedule.controller.ts
│  ├─ bookings/        bookings.service.ts, bookings.controller.ts, membership-picker.ts
│  ├─ memberships/     ledger.service.ts, memberships.service.ts, memberships.controller.ts
│  ├─ waitlist/        waitlist.service.ts, waitlist.controller.ts
│  ├─ notifications/   notifications.service.ts, push-sender.ts, notifications.controller.ts
│  └─ jobs/            jobs.module.ts (BullMQ), jobs.service.ts (run* методы)
apps/api/test/         auth, bookings (гонка), ledger-invariant, late-cancel, waitlist, freeze, jobs, idempotency
packages/shared/src/   errors.ts (+коды), settings.ts (+otp_*), schemas/*.ts (запросы и ответы), i18n ru/kk
packages/api-client/   orval.config.ts, src/generated (из docs/openapi.json)
apps/api/scripts/      export-openapi.ts
```

Работа идёт в ветке, результат — PR в `main`.

## 5. Добавлено после утверждения

- **Цели ученицы** (для подбора занятий на этапе 3): справочник `goals` (code, name_ru, name_kk, sort, is_active) и join-таблицы `user_goals`, `class_type_goals`. Стартовые коды: flexibility, posture, weight_loss, tone, relax. Ученица выбирает цели в `PATCH /me`, список — `GET /goals`.
- Флаги для фоновых задач: `bookings.reminder_sent_at`, `memberships.expiry_notified_at` (чтобы напоминания не уходили дважды).
