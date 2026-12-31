# Elastica

Booking app for the Elastica studio: mobile app for clients (Expo), web admin (Next.js) and API (NestJS + PostgreSQL).
The full spec is in [CLAUDE.md](CLAUDE.md); the stage 0 review and decisions are in [docs/stage0-plan.md](docs/stage0-plan.md),
stage 1 (domain and API) in [docs/stage1-plan.md](docs/stage1-plan.md). The mobile app is described in [apps/mobile/README.md](apps/mobile/README.md).

## Layout

```
apps/api        NestJS 12, Prisma 7, PostgreSQL 16  (REST + Swagger at /docs)
apps/admin      Next.js 16 App Router, Tailwind 4, shadcn/ui
apps/mobile     Expo SDK 58, Expo Router
packages/shared zod schemas (API requests and responses), enums, error codes, settings defaults, i18n (ru, kk), design tokens
packages/api-client  generated from the API's OpenAPI document (orval): typed fetch functions + TanStack Query hooks
packages/config shared ESLint presets
infra/          local Caddy, Postgres init, S3 (SeaweedFS); production/ server config; backup/ copies of the database
```

## Requirements

Node 22.13+, pnpm 10 (`corepack enable`), Docker with Compose.

## Run locally

```bash
cp .env.example .env
pnpm install
docker compose up -d            # postgres, redis, s3, caddy
pnpm db:deploy                  # apply migrations
pnpm db:seed                    # demo data: wipes the database
pnpm dev                        # api :3000, admin :3001, Expo dev server
```

- API: http://localhost:3000/health, Swagger: http://localhost:3000/docs
- Admin: http://localhost:3001 (through Caddy: https://admin.localhost)
- Mobile: scan the Expo QR with Expo Go or a dev build.
- Sign in: `POST /auth/otp/request` with a phone, then `POST /auth/otp/verify`. Until an SMS/WhatsApp gateway
  is chosen, `OTP_PROVIDER=mock` prints the code to the API log (refused with `NODE_ENV=production`
  unless `OTP_ALLOW_MOCK_IN_PRODUCTION=true`, which only the local docker stack sets).

To run api and admin in containers as well: `docker compose --profile app up -d --build`,
and set `API_UPSTREAM=api:3000`, `ADMIN_UPSTREAM=admin:3001` in `.env` so Caddy proxies to them.

### Seed data

The seed loads the studio's real branches, trainers, class types and weekly schedule (sent by the
studio on 2026-12-18, `apps/api/prisma/seed/data.ts`): 2 branches (Nazhimedenova, Baitursynova 49/1)
with one hall each, 11 trainers, 10 class types, a schedule from 7 days ago to 14 days ahead.
Membership types, prices, staff and clients are still demo data: 6 membership types and 20 clients
(14 with passes in different states, bookings, check-ins and a full class with a waitlist).
Staff phones: owner `+77000000001`, admin `+77000000002`; trainers `+77000000011`…`+77000000021`
(placeholders); clients `+77010000001`…`+77010000020`.
Kiosk: a paired device in each branch with tokens `demo-kiosk-token-change-me` (Nazhimedenova) and
`demo-kiosk-token-2-change-me` (Baitursynova), and a third one waiting for pairing code `000000`
(valid for 7 days after the seed). The seed refuses to run with `NODE_ENV=production`.

### Kiosk and QR check-in (stage 2)

1. An admin adds a tablet: `POST /kiosk-devices` returns a one-time 6-digit code (10 minutes).
2. Open `/kiosk` in the admin app on the tablet and type the code. The tablet stores its device
   token and gets a new QR every `qr_rotate_sec` over WebSocket (`/ws`, namespace `/kiosk`).
3. The client app sends the scanned text to `POST /checkins/scan`. Error codes: `QR_INVALID`,
   `QR_EXPIRED`, `NO_BOOKING` (with classes to book in `details.bookable`), `CHECKIN_TOO_EARLY`,
   `CHECKIN_CLOSED`, `ALREADY_CHECKED_IN`, `MEMBERSHIP_FROZEN`, `MEMBERSHIP_EXPIRED`,
   `OUT_OF_GEOFENCE`, `RATE_LIMITED`.
4. Staff: `POST /bookings/:id/checkin` (trainer for own classes, admin), `POST /bookings/:id/checkin/undo`
   (admin), `GET /sessions/:id/roster`.

Realtime (socket.io, path `/ws`): `/live` seat counters (public), `/kiosk` (device token),
`/staff` roster updates (access token). See `packages/shared/src/schemas/checkins.ts`.

### Payments through Kaspi.kz (stage 5)

`PAYMENT_PROVIDER` in `.env` picks how the app takes money (`apps/api/src/modules/payments`):

- `mock` (development): «Оплатить в Kaspi» opens `/payments/mock/:orderId` on the API with
  «Оплатить / Отклонить»; the button sends a webhook signed with `MOCK_PAYMENT_SECRET`. Refused with
  `NODE_ENV=production` unless `PAYMENT_ALLOW_MOCK_IN_PRODUCTION=true` (local docker stack only).
  `PUBLIC_API_URL` must be reachable from the phone.
- `kaspi_manual` (start without an integration): the client pays by a Kaspi Pay link (per membership
  type in the catalog, else `kaspi_manual_url` in the settings) with the order number in the comment;
  an administrator finds the payment and presses «Оплачено» in «Оплаты».
- `kaspi_direct`, `kaspi_integrator`: stubs with TODO until Kaspi or the integrator hands over their
  API docs; the API refuses to start with them. Do not guess the link or webhook format.

Flow: `POST /orders` (price from the catalog only, 15 minutes, one open order per type) → the app
opens `paymentUrl` and polls `GET /orders/:id` → `POST /payments/webhook/:provider` stores every event
in `payment_events`, then marks the order paid and issues the membership in one transaction (a
repeated webhook changes nothing; a late or wrong-amount payment is flagged «Проверить»). Refunds:
`POST /admin/orders/:id/refund`, owner only; the membership is closed with `refund` in the ledger.

E2E on the web build of the app: `node apps/mobile/e2e/buy-membership.mjs --api-log /tmp/api.log`.

### Object storage

Production stores trainer photos and banners in the hosting provider's S3 in Kazakhstan.
Locally, docker-compose runs SeaweedFS (S3 API on :9000) and creates the `S3_BUCKET` bucket;
objects under `public/` are readable anonymously. The API talks plain S3, so switching between
the two changes only the `S3_*` variables. (MinIO was the original choice, but MinIO CE is archived
and its images are no longer published.)

## API (stage 1)

Modules in `apps/api/src/modules`: `auth` (phone OTP, JWT access 15 min + rotating refresh 30 days,
roles checked by global guards), `settings` (business rules from the `settings` table, branch overrides),
`schedule` (sessions with free seats, templates, staff changes), `bookings` (row lock on the session,
membership picked by earliest expiry, free / late cancellation), `memberships` (the ledger is the only
way to change a balance; freeze, expiry, activation, manual adjust), `waitlist` (offers with a timer,
auto-booking close to the start), `notifications` (stored in the user's language, sent as push, see
stage 7), `jobs` (BullMQ: reminders, no-shows, expiry, unfreeze, auto-activation, waitlist offers,
sessions from templates).

Every mutating request may send `Idempotency-Key`: a repeat replays the first response (Redis, 24 h).
Errors are `{ code, message, details }`, codes in `packages/shared/src/errors.ts` with ru/kk texts.

After changing a controller or a schema, refresh the client:

```bash
pnpm --filter @elastica/api openapi           # writes packages/api-client/openapi.json
pnpm --filter @elastica/api-client generate   # regenerates src/generated (also part of build/typecheck)
```

A unit test fails when `openapi.json` is out of date.

## Altegio (stage 6)

`apps/api/src/modules/integrations/altegio`, the admin page «Altegio». The mode is the setting
`altegio_mode`: `off`, `import` (one-off transfer) or `mirror` (our changes are repeated in Altegio).

- Access goes in `.env` only: `ALTEGIO_PARTNER_TOKEN` and `ALTEGIO_USER_TOKEN` (API v1: classes,
  memberships), `ALTEGIO_API_KEY` (API v3: clients, staff), `ALTEGIO_CHAIN_ID`. The location id of each
  branch is set in the admin, «Справочники → Филиалы».
- Import: a dry run first (nothing changes, a report of what would be created, linked and skipped),
  then «Применить». It matches by `altegio_id`, phone and name, so a repeat creates nothing.
  CLI: `pnpm --filter @elastica/api altegio:import` (dry run) and `-- --apply <dryRunId>`.
- Mirror: Postgres triggers put changed bookings, memberships and classes in `altegio_sync_tasks`
  (only in `mirror` mode); a BullMQ worker sends them every 10 s, respecting 200 requests/min and
  5/s, with backoff. A failed sync never blocks a booking. Memberships sold in the app must be
  added in Altegio by hand (its API cannot create them); reconciliation lists them.
- Reconciliation: every night after `altegio_reconcile_time` balances, expiry and freezes are compared;
  nothing is fixed automatically, the admin can push our value.
- Local mock: `pnpm --filter @elastica/api altegio:mock` (see `apps/admin/e2e/README.md`).

## Reports and mailings (stage 7)

- `reports`: `GET /admin/reports/{summary,occupancy,visits,sales,no-shows,clients}` and `/export`
  (xlsx or csv), owner only. Days are studio days, both dates included, at most 366. An occupied seat
  is `booked`, `attended` or `no_show`; a late cancellation frees it. Sales are net of refunds, a
  refund counts on its own day. Every download is written to the audit log.
- `campaigns`: a push plus a message in the app to one of five segments. It goes only to clients who
  agreed to news themselves (`users.marketing_consent_at`; asked at sign-up and once on Home, switched
  in the profile), at most `marketing_max_per_week` times in 7 days and never in quiet hours. The
  `campaigns-send` job sends in batches; one row per mailing and client makes a restart safe.
- Push: `PUSH_PROVIDER=mock` writes to the log, `expo` sends through the Expo push service
  (`EXPO_ACCESS_TOKEN` is optional). A phone gets a token only in a build with an EAS project id (`extra.eas.projectId`)
  and Apple / Google push keys (docs/release.md). The `push-receipts` job collects delivery
  results and drops dead devices.
- E2E: `apps/admin/e2e/stage7-reports-campaigns.spec.ts` (`JOBS_RUN=1` when the API runs with jobs) and
  `node apps/mobile/e2e/inbox.mjs --api-log /tmp/api.log`.

## Production and the stores (stage 8)

[docs/release.md](docs/release.md) is the step-by-step guide: server, first start, backups and restore, keys,
builds, store submission. In short:

- `infra/production`: compose file, Caddyfile and `.env.example` of the server. First start:
  `node dist/cli/bootstrap-production.js` creates the owner and the studio's real data, `--check` lists
  what is missing before the launch.
- `infra/backup`: nightly encrypted dump to a private S3 bucket, `restore.sh` into an empty database;
  `test.sh` (also in CI) restores a copy and compares every table.
- `OTP_PROVIDER=sms` sends codes through Mobizon, with limits per phone, per IP and per day.
- Public pages without sign-in, served by the admin app on the studio's domain: `/about`, `/privacy`, `/offer`,
  `/rules`, `/consent`, `/delete-account` (`?lang=kk`).
- Drafts of the legal texts for the studio's lawyer: [docs/legal-drafts](docs/legal-drafts).

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test          # api integration tests start Postgres and Redis with Testcontainers (needs Docker)
pnpm format:check
```

Without Docker, point the integration tests at a local server instead (a database is created and dropped per run):

```bash
TEST_DATABASE_URL=postgresql://postgres@localhost:5432/postgres TEST_REDIS_URL=redis://localhost:6379 pnpm --filter @elastica/api test
```

`pnpm --filter @elastica/api test` also reports coverage and fails below 80% on the domain services.

CI (`.github/workflows/ci.yml`) runs the same, checks that migrations match `schema.prisma`,
and builds the api and admin Docker images.

## Database rules

- Change `apps/api/prisma/schema.prisma`, then `pnpm --filter @elastica/api exec prisma migrate dev --name <change>`.
- Constraints Prisma cannot express (partial unique indexes, `EXCLUDE` against room and trainer
  overlaps, `CHECK`s, `NULLS NOT DISTINCT`) live in `prisma/migrations/*_constraints/migration.sql`.
- Membership balances (`visits_left`, `reserved`) are a cache of `membership_ledger`; never update them directly.
- Money is integer tenge; time is `timestamptz` in UTC, shown in studio time.
