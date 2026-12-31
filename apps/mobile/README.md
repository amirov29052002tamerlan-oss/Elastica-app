# Elastica mobile app (Expo)

Client app from CLAUDE.md, «Приложение ученицы»: OTP sign-in, Home, Schedule with live seats,
class card, My bookings, Memberships (mine + catalog), QR scanner, Profile with visit stats.
The stage 3 plan and decisions are in [docs/stage3-plan.md](../../docs/stage3-plan.md).

## Structure

```
app/                Expo Router screens
  (auth)/           phone, code, onboarding (name + consents), goals
  (tabs)/           Home, Schedule, Scanner (center), Memberships, Profile
  session/[id]      class card: book, cancel (late-cancel warning), waitlist, calendar
  bookings          upcoming / past / waitlist
  membership/[id]   ledger history
  legal/[kind]      texts from the admin; profile/*, delete-account
src/data/           auth (tokens in SecureStore), generated API client setup, query hooks,
                    live seats (socket.io /live), push
src/lib/            pure logic with tests: studio time, filters, check-in window, phone input
src/features/       session and membership cards, cancel flow, buy sheet
src/ui/             design-token components (Inter, light and dark theme)
e2e/happy-path.mjs  sign-in -> booking -> QR check-in -> balance down, on the web build
```

All text goes through i18n keys in `packages/shared/src/i18n` (ru, kk); a test checks that every
key used in the app exists in both languages. The API is called only through
`@elastica/api-client` (generated from OpenAPI).

## Run on a phone

1. Start the stack from the repo root (`docker compose up -d`, `pnpm db:deploy`, `pnpm db:seed`,
   `pnpm dev`). OTP codes are printed in the API log while `OTP_PROVIDER=mock`.
2. Set `EXPO_PUBLIC_API_URL` to an address the phone can reach (your computer's LAN IP, e.g.
   `http://192.168.1.10:3000`), then `pnpm --filter @elastica/mobile dev`.
3. Open it in **Expo Go** (iPhone and Android): everything works except push notifications.
   Push needs a real build: see [docs/release.md](../../docs/release.md).
4. Demo client with a membership: `+7 701 000 00 01`. The kiosk QR is on the admin's `/kiosk`
   page (pairing code `000000` in the seed).

## Store builds

`eas.json` has two profiles: `preview` (installed by a link) and `production` (for the stores). Both
are started by the GitHub action «Mobile build»; keys and addresses are described in
[docs/release.md](../../docs/release.md). Icons and splash come from `scripts/make-icons.mjs`
(`pnpm icons`), store texts, graphics and questionnaire answers are in [store](store/README.md).
An app older than `min_app_version` (admin settings) shows only the «Обновите приложение» screen.

## Checks

```bash
pnpm --filter @elastica/mobile test        # logic + i18n keys
pnpm --filter @elastica/mobile typecheck
# end-to-end on the web build (API with the seed on :3000, API log in a file):
EXPO_PUBLIC_API_URL=http://localhost:3000 pnpm --filter @elastica/mobile export:web
npx serve -s apps/mobile/dist -l 8081      # any static server with SPA fallback
pnpm --filter @elastica/mobile e2e -- --api-log /path/to/api.log [--shots ./shots]
```

The web build exists for these checks only: the scanner there takes a pasted QR text instead of
the camera. The API must allow the origin (`CORS_ORIGINS` includes `http://localhost:8081`).
