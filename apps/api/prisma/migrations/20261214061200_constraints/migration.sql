-- Constraints Prisma cannot express in schema.prisma.
-- Keep in sync with comments in schema.prisma.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- One active booking per client per session (cancelled / late_cancel / no_show do not block re-booking).
CREATE UNIQUE INDEX "bookings_session_user_active_key"
  ON "bookings" ("session_id", "user_id")
  WHERE "status" IN ('booked', 'attended');

-- One live waitlist entry per client per session.
CREATE UNIQUE INDEX "waitlist_entries_session_user_live_key"
  ON "waitlist_entries" ("session_id", "user_id")
  WHERE "status" IN ('waiting', 'offered');

-- One value per key globally and per branch (NULL branch = global default).
-- Prisma creates this index as a plain UNIQUE (NULLs distinct); recreate it with NULLS NOT DISTINCT.
DROP INDEX "settings_key_branch_key";
CREATE UNIQUE INDEX "settings_key_branch_key"
  ON "settings" ("key", "branch_id") NULLS NOT DISTINCT;

-- A room and a trainer cannot hold two non-cancelled sessions at the same time.
ALTER TABLE "class_sessions"
  ADD CONSTRAINT "class_sessions_room_no_overlap"
  EXCLUDE USING gist ("room_id" WITH =, tstzrange("starts_at", "ends_at") WITH &&)
  WHERE ("status" <> 'cancelled');

ALTER TABLE "class_sessions"
  ADD CONSTRAINT "class_sessions_trainer_no_overlap"
  EXCLUDE USING gist ("trainer_id" WITH =, tstzrange("starts_at", "ends_at") WITH &&)
  WHERE ("status" <> 'cancelled');

-- Sanity checks.
ALTER TABLE "class_sessions" ADD CONSTRAINT "class_sessions_capacity_positive" CHECK ("capacity" > 0);
ALTER TABLE "class_sessions" ADD CONSTRAINT "class_sessions_time_order" CHECK ("ends_at" > "starts_at");
ALTER TABLE "schedule_templates" ADD CONSTRAINT "schedule_templates_capacity_positive" CHECK ("capacity" > 0);
ALTER TABLE "schedule_templates" ADD CONSTRAINT "schedule_templates_weekday_iso" CHECK ("weekday" BETWEEN 1 AND 7);
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_capacity_positive" CHECK ("default_capacity" > 0);
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_reserved_nonnegative" CHECK ("reserved" >= 0);
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_visits_left_nonnegative" CHECK ("visits_left" IS NULL OR "visits_left" >= 0);
ALTER TABLE "membership_types" ADD CONSTRAINT "membership_types_price_nonnegative" CHECK ("price_kzt" >= 0);
ALTER TABLE "orders" ADD CONSTRAINT "orders_amount_nonnegative" CHECK ("amount_kzt" >= 0);
