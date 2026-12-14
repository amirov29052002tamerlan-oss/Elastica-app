# Elastica

Booking app for the Elastica studio: mobile app for clients (Expo), web admin (Next.js) and API (NestJS + PostgreSQL).
The full spec is in [CLAUDE.md](CLAUDE.md); the stage 0 review and decisions are in [docs/stage0-plan.md](docs/stage0-plan.md).

## Layout

```
apps/api        NestJS 12, Prisma 7, PostgreSQL 16  (REST + Swagger at /docs)
apps/admin      Next.js 16 App Router, Tailwind 4, shadcn/ui
apps/mobile     Expo SDK 58, Expo Router
packages/shared zod schemas, enums, error codes, settings defaults, i18n (ru, kk), design tokens
packages/config shared ESLint presets
infra/          Caddy, Postgres init, local S3 (SeaweedFS) scripts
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

To run api and admin in containers as well: `docker compose --profile app up -d --build`,
and set `API_UPSTREAM=api:3000`, `ADMIN_UPSTREAM=admin:3001` in `.env` so Caddy proxies to them.

### Demo data

The seed creates 1 branch, 2 rooms, 2 trainers, 4 class types, 6 membership types, a schedule
from 7 days ago to 14 days ahead, and 20 clients (14 with passes in different states, bookings,
check-ins and a full class with a waitlist). Staff phones: owner `+77000000001`, admin `+77000000002`,
trainers `+77000000011`, `+77000000012`; clients `+77010000001`…`+77010000020`.
Kiosk device token: `demo-kiosk-token-change-me`. The seed refuses to run with `NODE_ENV=production`.

### Object storage

Production stores trainer photos and banners in the hosting provider's S3 in Kazakhstan.
Locally, docker-compose runs SeaweedFS (S3 API on :9000) and creates the `S3_BUCKET` bucket;
objects under `public/` are readable anonymously. The API talks plain S3, so switching between
the two changes only the `S3_*` variables. (MinIO was the original choice, but MinIO CE is archived
and its images are no longer published.)

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test          # api integration tests start Postgres with Testcontainers (needs Docker)
pnpm format:check
```

CI (`.github/workflows/ci.yml`) runs the same, checks that migrations match `schema.prisma`,
and builds the api and admin Docker images.

## Database rules

- Change `apps/api/prisma/schema.prisma`, then `pnpm --filter @elastica/api exec prisma migrate dev --name <change>`.
- Constraints Prisma cannot express (partial unique indexes, `EXCLUDE` against room and trainer
  overlaps, `CHECK`s, `NULLS NOT DISTINCT`) live in `prisma/migrations/*_constraints/migration.sql`.
- Membership balances (`visits_left`, `reserved`) are a cache of `membership_ledger`; never update them directly.
- Money is integer tenge; time is `timestamptz` in UTC, shown in studio time.
