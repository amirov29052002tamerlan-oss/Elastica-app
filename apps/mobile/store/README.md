# Материалы для магазинов

| Что                          | Где                                                                        | Куда                               |
| ---------------------------- | -------------------------------------------------------------------------- | ---------------------------------- |
| Тексты                       | `listing/ru`, `listing/kk`                                                 | App Store Connect и Play Console   |
| Скриншоты                    | `node scripts/store-screenshots.mjs` кладёт их в `screenshots/` (не в git) | те же                              |
| Обложка и иконка Google Play | `graphics/`                                                                | Play Console → Store listing       |
| Анкеты                       | [questionnaires.md](questionnaires.md)                                     | приватность, возраст, здоровье     |
| Письмо проверяющему          | [review-notes.md](review-notes.md)                                         | App Review Information, App access |

Поля: `name` — название (App Store и Google Play, до 30 знаков), `subtitle` — подзаголовок App Store (до 30),
`short` — краткое описание Google Play (до 80), `promo` — промотекст App Store (до 170), `keywords` — ключевые
слова App Store (**до 100 байт**, это около 50 русских букв), `description` — описание (до 4000), `whats-new` —
что нового (Google Play до 500). Длину проверяет `src/store-listing.test.ts`.

**Казахского языка в App Store нет**
([список языков Apple](https://developer.apple.com/help/app-store-connect/reference/app-information/app-store-localizations/)),
поэтому страница там только на русском. Само приложение на iPhone на казахском работает. В Google Play заполняются оба языка.

Скриншоты сняты с демо-данными. Цен на них нет. Если перед отправкой поменялись логотип, цвета или
названия направлений, снимите их заново.
