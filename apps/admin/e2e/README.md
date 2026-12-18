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
