# Elastica: запуск и публикация

Инструкция по порядку: сервер, первый запуск, бэкапы, ключи, сборки, магазины. Команды выполняются на сервере, если не
сказано иное. **Пароли и ключи не присылайте в чат и не кладите в репозиторий**: ниже для каждого указано место.

Проверено в CI: файл compose и Caddyfile читаются, копия базы уходит в S3 и восстанавливается, образы api и admin
собираются. **Не проверено до настоящего сервера и аккаунтов:** выпуск сертификатов, отправка SMS, сборки EAS, push на телефонах.

## 1. Сервер

Нужны: Ubuntu на сервере в Казахстане (ориентир 4 ГБ памяти, 2 ядра), Docker с Compose, S3-хранилище у хостера, домен.

1. DNS: три записи A на адрес сервера, например `elastica.kz` (публичные страницы), `api.elastica.kz`, `admin.elastica.kz`.
2. Откройте порты 80 и 443, остальные закройте (SSH оставьте только по ключу).
3. В S3 создайте два бакета: для фото и баннеров (файлы в `public/` читают все) и **закрытый** для бэкапов.
4. Репозиторий на сервере и настройки:

```bash
git clone <адрес репозитория> elastica && cd elastica/infra/production
cp .env.example .env && chmod 600 .env && nano .env    # пояснения к каждой строке внутри
docker compose up -d --build                           # миграции применяются сами
docker compose ps                                      # все сервисы healthy
```

5. Сохраните копию заполненного `.env` вне сервера, например в менеджере паролей. **Без `BACKUP_PASSPHRASE` бэкап не
   расшифровать, без `QR_SECRET_ENC_KEY` не заработают QR-коды.**

Проверка: `https://api.elastica.kz/health` отвечает, `https://elastica.kz` показывает страницу студии.

## 2. Первый запуск

```bash
docker compose exec api node dist/cli/bootstrap-production.js \
  --owner-phone +77XXXXXXXXX --owner-name "Имя Фамилия"
```

Создаются владелец, филиалы, залы, направления, тренеры и расписание студии. Демо-учениц, цен и юридических текстов нет.
Повтор ничего не дублирует. Если данные придут импортом из Altegio, добавьте `--no-studio`.

Затем владелец входит в `https://admin.elastica.kz` по SMS и заполняет: абонементы с ценами, контакты студии, телефоны
тренеров, юридические тексты (Баннеры и тексты → Юридические тексты), планшеты (Киоски QR). Что осталось, покажет команда:

```bash
docker compose exec api node dist/cli/bootstrap-production.js --check
```

Если Kaspi ещё не готов, выключите «Покупка абонементов в приложении» в настройках: каталог предложит связаться со студией.

## 3. Обновление версии сервера

```bash
cd elastica && git pull && cd infra/production
docker compose exec backup backup.sh      # свежая копия перед миграциями
docker compose up -d --build
```

## 4. Бэкапы и восстановление

Каждую ночь в 04:00 зашифрованная копия базы уходит в закрытый бакет, копии старше 30 дней удаляются. Сделать сейчас:
`docker compose exec backup backup.sh`. Чтобы узнать о пропущенной копии, задайте `BACKUP_PING_URL` (сервис вроде healthchecks.io).

**В копию не входят** файл `.env` и фото из S3: для бакета с фото включите версии файлов у хостера.

Восстановление идёт только в пустую базу, рабочая не затрагивается:

```bash
docker compose exec backup restore.sh list
docker compose exec postgres createdb -U elastica restored
docker compose exec backup sh -c \
  'RESTORE_DATABASE_URL="${DATABASE_URL%/*}/restored" restore.sh latest'   # или имя копии вместо latest
```

Проверьте данные, например `docker compose exec postgres psql -U elastica -d restored -c 'SELECT count(*) FROM users'`.
Чтобы переключить студию на восстановленную базу (старая остаётся под именем `elastica_old`):

```bash
docker compose stop api admin backup
docker compose exec postgres psql -U elastica -d postgres \
  -c 'ALTER DATABASE elastica RENAME TO elastica_old' -c 'ALTER DATABASE restored RENAME TO elastica'
docker compose up -d
```

Если это была только проверка: `docker compose exec postgres dropdb -U elastica restored`.
Сделайте такую проверку один раз до запуска: этого требует критерий этапа 8.

## 5. Аккаунты магазинов на физлицо

Решено 31.12.2026: аккаунты Apple и Google оформляются на физическое лицо.

**Что увидят все:** в App Store продавцом указано ваше имя и фамилия, в Google Play имя, страна и почта. Заведите для этого
отдельную почту.

**Apple.** Физлицу такое приложение подавать можно. Два правила, о которых могут спросить:

- [Пункт 5.2.1](https://developer.apple.com/app-store/review/guidelines/): приложение подаёт тот, кому принадлежат права или кто получил
  на них разрешение. Если студия оформлена не на вас, держите готовым письмо от студии: она разрешает вам публиковать приложение с
  её названием, логотипом и фотографиями.
- Пункт 5.1.1(ix): от юрлица должны идти приложения строго регулируемых сфер, например банков и медицины, и те, которым нужны
  чувствительные данные. Запись в фитнес-студию прямо не названа, но не обещайте в описании лечебный эффект.

**Google: сначала проверьте анкету Health apps.** Google
[требует аккаунт организации](https://support.google.com/googleplay/android-developer/answer/13634885?hl=en) для «health apps, such as medical apps
and human subjects research apps». Относится ли это к категории Activity and Fitness, правила прямо не говорят. Поэтому:

1. Создайте аккаунт и приложение в Play Console и сразу заполните App content → Health apps
   по [нашим ответам](../apps/mobile/store/questionnaires.md#3-google-play-health-apps). **До сбора участниц теста.**
2. Если консоль не требует организацию, продолжайте. Полной гарантии это не даёт: вопрос может возникнуть и при проверке.
3. Если требует, спросите поддержку Play Console, подходит ли личный аккаунт приложению для записи в студию. Запасной путь:
   аккаунт организации с D-U-N-S. Тест с 12 участницами правило требует только от личных аккаунтов.

Ответ в анкете не подгоняйте под тип аккаунта: за неверную декларацию приложение могут снять.

**Закрытый тест обязателен:** [12 участниц, подключённых 14 дней подряд](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en).
Позовите 15–20, чтобы уход одной не сбросил счёт. Записывайте отзывы: Google спросит, что вы по ним изменили.

**Переехать потом можно.** Обе площадки передают приложение в другой аккаунт с отзывами и тем же идентификатором:
[Apple](https://developer.apple.com/help/app-store-connect/transfer-an-app/overview-of-app-transfer/),
[Google](https://support.google.com/googleplay/android-developer/answer/6230247?hl=en). После передачи нужно обновить ключи push.

**Данные учениц.** Владелец аккаунта и оператор персональных данных могут быть разными лицами. Кого указать в политике и какой договор
нужен между вами и студией, решает юрист ([вопрос 1](legal-drafts/README.md)).

## 6. Куда какой ключ

| Ключ | Где взять | Куда вставить |
| --- | --- | --- |
| Ключ API Mobizon | кабинет mobizon.kz | сервер, `.env`: `MOBIZON_API_KEY` |
| Токен Expo | expo.dev → Account settings → Access tokens | GitHub → Settings → Secrets and variables → Actions → **Secrets**: `EXPO_TOKEN` |
| ID проекта Expo | expo.dev, страница проекта | там же, вкладка **Variables**: `EAS_PROJECT_ID`; и в переменные проекта на expo.dev |
| `EXPO_PUBLIC_API_URL` = `https://api.elastica.kz` | ваш домен | expo.dev → проект → Environment variables, окружения `preview` и `production` |
| `google-services.json` | Firebase → приложение Android `kz.elastica.app` | там же, переменная-файл `GOOGLE_SERVICES_JSON` |
| Ключ push Android (FCM V1, JSON) | Firebase → Project settings → Service accounts | expo.dev → проект → Credentials → Android → FCM V1 service account key |
| Ключ загрузки в Google Play (JSON) | сервисный аккаунт Google Cloud с доступом в Play Console | expo.dev → Credentials → Android → Google service account key for Expo Submit |
| Сертификаты и push-ключ Apple, ключ App Store Connect | создаёт команда ниже | хранятся на expo.dev |

**Ключи Apple создаются один раз на вашем компьютере**, потому что нужен вход в аккаунт Apple с подтверждением
(нужен Node.js, папка `apps/mobile` репозитория после `pnpm install`):

```bash
EAS_PROJECT_ID=<id проекта> npx eas-cli@28.5.0 credentials --platform ios
```

Выберите профиль `production`, создайте Distribution Certificate, Provisioning Profile и Push Key, затем App Store Connect: API Key для
отправки. Подробности: [документация Expo](https://docs.expo.dev/submit/ios/).

## 7. Сборки

GitHub → Actions → **Mobile build** → Run workflow. Сборка идёт на серверах Expo, готовый файл появляется на expo.dev.

- **preview + android**: APK по ссылке, аккаунт Google Play не нужен. Первая проверка push.
- **production**: файлы для магазинов. Галочка submit отправляет их в TestFlight и в черновик внутреннего теста Google Play.
- Для отправки iOS создайте приложение в App Store Connect (bundle ID `kz.elastica.app`) и впишите его Apple ID в
  `apps/mobile/eas.json`: `submit.production.ios.ascAppId`. Для Android создайте приложение в Play Console.
- **`kz.elastica.app` после первой загрузки в магазин изменить нельзя.**

Номер сборки растёт сам. Версию для людей (`1.0.0`) меняйте в `apps/mobile/package.json`.

## 8. Проверка на телефонах

Один iPhone и один Android, на каждом:

- [ ] вход по настоящей SMS, имя, согласия
- [ ] запись на занятие, вопрос об уведомлениях, push о подтверждении
- [ ] push-напоминание перед занятием, открытие занятия по нажатию
- [ ] «Добавить в календарь» открывает системную форму
- [ ] QR с планшета студии: занятие засчитано, остаток уменьшился
- [ ] отмена бесплатная и поздняя (с предупреждением)
- [ ] покупка или, если она выключена, предложение связаться со студией
- [ ] казахский язык, тёмная тема, крупный шрифт, режим «в самолёте»
- [ ] удаление аккаунта в приложении и на `https://elastica.kz/delete-account`

## 9. Вход для проверяющих

Apple и Google должны войти без SMS:

1. Возьмите номер, который **принадлежит студии** и не занят ученицей или сотрудником. Придумайте случайный 6-значный код.
2. Впишите их в `.env` (`REVIEW_LOGIN_PHONE`, `REVIEW_LOGIN_CODE`) и выполните `docker compose up -d`.
3. Войдите в приложении с этим номером один раз и выдайте ему абонемент в админке.
4. Впишите номер и код в формы магазинов вместе с [письмом](../apps/mobile/store/review-notes.md). Снимите короткое видео
   отметки по QR и дайте ссылку на него: проверяющий не может подойти к планшету.
5. **После одобрения очистите обе строки** и снова выполните `docker compose up -d`. Перед каждой новой проверкой включайте заново.

Этот вход даёт только права ученицы: с ролью сотрудника он не работает.

## 10. Магазины

Тексты, графика и ответы на анкеты: [apps/mobile/store](../apps/mobile/store/README.md).

1. Юрист утвердил тексты ([черновики](legal-drafts/README.md)), они опубликованы в админке, `/privacy` открывается.
2. Направление «Камасутра фитнес» пока остаётся под своим именем (решение от 31.12.2026): ответьте на вопросы о возрасте
   [с его учётом](../apps/mobile/store/questionnaires.md#4-возрастной-рейтинг). Если магазин возразит, имя меняется в админке без новой сборки.
3. Заполнены страницы, анкеты и доступ для проверяющих.
4. Google Play: закрытый тест (раздел 5), затем заявка на публикацию.
5. Отправка. В App Store выберите ручной выпуск, в Google Play включите Managed publishing: публикуете вы сами.
6. После выхода впишите ссылки на магазины в настройках админки (App Store, Google Play): они нужны экрану «Обновите приложение».

**Минимальная версия.** Если старая версия перестала работать с сервером, укажите в настройках «Минимальная версия приложения».
Делайте это только после того, как новая версия доступна в обоих магазинах.
