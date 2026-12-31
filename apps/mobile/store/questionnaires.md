# Ответы на анкеты магазинов

Составлено по тому, что собирает код версии 1.0.0. Если в приложении появятся новые данные или сервисы,
сначала обновите этот файл, затем анкеты. Отвечает за анкеты владелец аккаунта, поэтому перечитайте их перед отправкой.

Обозначения: «с пользователем связано» — данные лежат в её профиле. Рекламы, рекламных идентификаторов и
передачи данных рекламным сетям в приложении нет.

## 1. Apple: App Privacy

Собираем данные: **Yes**. Используются для отслеживания (Tracking): **No** для всех пунктов.

| Тип у Apple                  | Что это у нас                                  | Цели                                                    | Linked to user                                         |
| ---------------------------- | ---------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------ |
| Name                         | имя и фамилия                                  | App Functionality                                       | Yes                                                    |
| Phone Number                 | вход по номеру                                 | App Functionality                                       | Yes                                                    |
| Other User Contact Info      | не собираем                                    | —                                                       | —                                                      |
| Fitness                      | посещённые занятия, статистика, выбранные цели | App Functionality, Product Personalization              | Yes                                                    |
| Purchase History             | купленные абонементы и заказы                  | App Functionality, Developer's Advertising or Marketing | Yes                                                    |
| User ID                      | номер профиля в нашей базе                     | App Functionality                                       | Yes                                                    |
| Device ID                    | push-токен телефона                            | App Functionality, Developer's Advertising or Marketing | Yes                                                    |
| Other Data Types             | дата рождения (необязательно)                  | App Functionality                                       | Yes                                                    |
| Crash Data, Performance Data | только если включён Sentry                     | App Functionality                                       | No (отчёт о сбое без имени, телефона и номера профиля) |

Marketing указан потому, что студия рассылает новости тем, кто сам согласился, и выбирает получательниц по абонементам и посещениям.

**Не отмечать:** Payment Info (оплата идёт в Kaspi, данные карт мы не видим), Location, Photos or Videos
(камера только читает QR, снимок не отправляется), Contacts, Health, Browsing и Search History.
Календарь: приложение открывает системную форму, события из календаря на сервер не попадают.

Privacy Policy URL: `https://<SITE_DOMAIN>/privacy`

Определения: [App Privacy Details](https://developer.apple.com/app-store/app-privacy-details/).

## 2. Google Play: Data safety

- Собирает или передаёт данные: **Yes**. Шифрование при передаче: **Yes**. Можно запросить удаление: **Yes**.
- Способ создания аккаунта: номер телефона и код из SMS (Other / phone number and OTP).
- Ссылка на удаление аккаунта: `https://<SITE_DOMAIN>/delete-account`
- Все данные ниже: **Collected**, не **Shared**. Expo, Google, Apple, Mobizon и Sentry обрабатывают их по нашему
  поручению, это «service provider» в терминах Google. Эфемерная обработка: No.

| Тип у Google                                        | Обязательно                          | Цели                                                         |
| --------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------ |
| Personal info → Name                                | Required                             | App functionality, Account management                        |
| Personal info → Phone number                        | Required                             | App functionality, Account management                        |
| Personal info → User IDs                            | Required                             | App functionality, Account management                        |
| Personal info → Other info (дата рождения)          | Optional                             | App functionality                                            |
| Financial info → Purchase history                   | Optional                             | App functionality, Advertising or marketing                  |
| Health and fitness → Fitness info (посещения, цели) | Required                             | App functionality, Personalization, Advertising or marketing |
| Device or other IDs (push-токен)                    | Optional                             | App functionality, Advertising or marketing                  |
| App info and performance → Crash logs, Diagnostics  | Optional, только если включён Sentry | Analytics                                                    |

Определения: [Data safety](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en).

## 3. Google Play: Health apps

Отметить **Health and fitness → Activity and Fitness**: приложение хранит посещённые занятия и показывает
статистику. Медицинские пункты, Period Tracking, Nutrition и Medical Device **не отмечать**. Health Connect и
датчики приложение не использует.
Заполните эту форму первой: для части health-приложений Google требует аккаунт организации, а у нас личный
([что делать](../../../docs/release.md#5-аккаунты-магазинов-на-физлицо)). [Описание формы](https://support.google.com/googleplay/android-developer/answer/14738291).

## 4. Возрастной рейтинг

**Apple** ([вопросы](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions/)):

| Вопрос                                                                                             | Ответ                                                      |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Parental Controls, Age Assurance                                                                   | No                                                         |
| Unrestricted Web Access, User-Generated Content, Social Media, Messaging and Chat, Shared Location | No                                                         |
| Advertising                                                                                        | No (баннеры студии о своих же занятиях, чужой рекламы нет) |
| Health or Wellness Topics                                                                          | Yes (описания занятий: осанка, гибкость)                   |
| Medical or Treatment Information                                                                   | None                                                       |
| Mature or Suggestive Themes                                                                        | Infrequent, см. ниже                                       |
| Всё остальное (насилие, азартные игры, алкоголь, Contests, Loot Boxes)                             | None / No                                                  |

**Google (IARC):** категория «All other app types»; насилие, азартные игры, вещества, общение
пользователей, передача геолокации — везде No; о сексуальных темах см. ниже; покупка цифровых товаров — No (абонемент даёт очные занятия).

**Название «Камасутра фитнес»** пока остаётся (решение от 31.12.2026). Само занятие обычное, но название отсылает к
сексуальной теме, поэтому отвечаем с его учётом: в Apple «Infrequent», в IARC «Yes» на вопрос об упоминаниях или намёках, если он
будет, и «No» на вопросы об изображениях и откровенном контенте. Рейтинг может вырасти, для студии взрослых это не мешает. Проверяющему
название объяснено в [письме](review-notes.md). Если магазин возразит, поменяйте имя в админке (Справочники → Направления), например на
«Пластика и гибкость», и тогда ответьте None / No.

## 5. Прочее в Play Console

- Target audience: 18 and over. Для детей: No. News app: No. Government app: No. Ads: **No**.
- Financial features: **My app doesn't provide any financial features**.
- Страны: Казахстан. Категория: Health & Fitness.
- App access: доступ ограничен, данные для входа — в [review-notes.md](review-notes.md).

## 6. Прочее в App Store Connect

- Category: Health & Fitness, вторая — Lifestyle. Цена: бесплатно, встроенных покупок нет. Страны: Казахстан.
- Content Rights: сторонний контент не используется (если фото тренеров принадлежат студии).
- Export compliance: только HTTPS, в сборке уже указано `ITSAppUsesNonExemptEncryption = false`.
- Выпуск версии: Manually release this version.
