# Admin e2e (Playwright)

Three stage-4 scenarios (week of schedule from a template; sale for cash; balance correction
with a mandatory comment seen in the audit log) plus the trainer cabinet. CI runs them in the
`e2e-admin` job.

Locally, with Postgres and Redis up and the database migrated and seeded:

```sh
set -a; . ./.env; set +a
JOBS_ENABLED=false node apps/api/dist/main.js > /tmp/api.log 2>&1 &
(cd apps/admin && API_INTERNAL_URL=http://localhost:3000 pnpm start &)
cd apps/admin
API_LOG=/tmp/api.log pnpm exec playwright test --trace off
# screenshots of the main screens, light and dark:
API_LOG=/tmp/api.log SHOTS_DIR=/tmp/shots pnpm exec playwright test --trace off
```

`API_LOG` is the API's log: with `OTP_PROVIDER=mock` sign-in codes are printed there. The
setup signs in once per role (owner, admin, trainer); OTP limits allow 5 codes an hour per
number, so on a long-lived database raise `otp_max_per_hour` in the settings for repeated runs.
The template scenario expects a fresh seed (it creates 21:40 classes next Monday and Wednesday).

Stage 6 (`stage6-altegio.spec.ts`: branch location → dry run → apply → reconciliation 100%)
needs the mock Altegio and runs only when `ALTEGIO_MOCK_URL` is set:

```sh
(cd apps/api && pnpm altegio:mock &)   # prints the ALTEGIO_* values for the API
ALTEGIO_BASE_URL=http://127.0.0.1:4010 ALTEGIO_PARTNER_TOKEN=partner-test \
  ALTEGIO_USER_TOKEN=user-test ALTEGIO_API_KEY=ag_key_test ALTEGIO_CHAIN_ID=700 \
  JOBS_ENABLED=false node apps/api/dist/main.js > /tmp/api.log 2>&1 &
cd apps/admin && ALTEGIO_MOCK_URL=http://127.0.0.1:4010 API_LOG=/tmp/api.log \
  pnpm exec playwright test stage6 --trace off
```
