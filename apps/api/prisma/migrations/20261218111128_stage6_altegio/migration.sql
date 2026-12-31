-- CreateEnum
CREATE TYPE "AltegioTaskStatus" AS ENUM ('pending', 'processing', 'sent', 'skipped', 'failed');

-- CreateEnum
CREATE TYPE "AltegioRunKind" AS ENUM ('import', 'reconcile');

-- CreateEnum
CREATE TYPE "AltegioRunStatus" AS ENUM ('running', 'done', 'failed');

-- CreateTable
CREATE TABLE "altegio_sync_tasks" (
    "id" UUID NOT NULL,
    "entity" TEXT NOT NULL,
    "entity_id" UUID NOT NULL,
    "status" "AltegioTaskStatus" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ,
    "locked_at" TIMESTAMPTZ,
    "last_error" TEXT,
    "result" TEXT,
    "sent_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "altegio_sync_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "altegio_runs" (
    "id" UUID NOT NULL,
    "kind" "AltegioRunKind" NOT NULL,
    "dry_run" BOOLEAN NOT NULL DEFAULT false,
    "status" "AltegioRunStatus" NOT NULL DEFAULT 'running',
    "started_by_id" UUID,
    "based_on_id" UUID,
    "error" TEXT,
    "summary" JSONB,
    "report" JSONB,
    "started_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "altegio_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "altegio_api_log" (
    "id" UUID NOT NULL,
    "method" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "status" INTEGER NOT NULL,
    "duration_ms" INTEGER NOT NULL,
    "error_code" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "altegio_api_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "altegio_sync_tasks_status_next_attempt_at_idx" ON "altegio_sync_tasks"("status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "altegio_sync_tasks_entity_entity_id_idx" ON "altegio_sync_tasks"("entity", "entity_id");

-- CreateIndex
CREATE INDEX "altegio_runs_kind_started_at_idx" ON "altegio_runs"("kind", "started_at");

-- CreateIndex
CREATE INDEX "altegio_api_log_created_at_idx" ON "altegio_api_log"("created_at");

-- One pending task per entity: a new change while a task waits just touches it.
CREATE UNIQUE INDEX "altegio_sync_tasks_pending_key"
  ON "altegio_sync_tasks" ("entity", "entity_id") WHERE "status" = 'pending';

-- Transactional outbox of the mirror mode (CLAUDE.md, «Интеграция с Altegio»).
-- Triggers add a task in the same transaction as the change, only while
-- settings.altegio_mode = 'mirror'. The worker then reads the current state of the
-- entity and makes Altegio match it, so the order and the number of tasks do not matter.
CREATE FUNCTION altegio_enqueue() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF COALESCE(
       (SELECT value #>> '{}' FROM settings WHERE key = 'altegio_mode' AND branch_id IS NULL),
       'off') <> 'mirror' THEN
    RETURN NEW;
  END IF;
  INSERT INTO altegio_sync_tasks (id, entity, entity_id, status, next_attempt_at, created_at, updated_at)
  VALUES (gen_random_uuid(), TG_ARGV[0], NEW.id, 'pending', NULL, now(), now())
  ON CONFLICT (entity, entity_id) WHERE status = 'pending'
  DO UPDATE SET updated_at = now();
  RETURN NEW;
END;
$$;

-- a booking appears, is cancelled, attended or marked no-show
CREATE TRIGGER bookings_altegio_sync
  AFTER INSERT OR UPDATE OF status ON bookings
  FOR EACH ROW EXECUTE FUNCTION altegio_enqueue('booking');

-- balance, freeze, dates or status of a membership linked to Altegio
CREATE TRIGGER memberships_altegio_sync
  AFTER UPDATE OF visits_left, status, expires_at, frozen_until ON memberships
  FOR EACH ROW WHEN (NEW.altegio_id IS NOT NULL
    AND (OLD.visits_left IS DISTINCT FROM NEW.visits_left
      OR OLD.status IS DISTINCT FROM NEW.status
      OR OLD.expires_at IS DISTINCT FROM NEW.expires_at
      OR OLD.frozen_until IS DISTINCT FROM NEW.frozen_until))
  EXECUTE FUNCTION altegio_enqueue('membership');

-- a class is created, moved, gets another trainer or capacity, or is cancelled
CREATE TRIGGER class_sessions_altegio_sync_insert
  AFTER INSERT ON class_sessions
  FOR EACH ROW EXECUTE FUNCTION altegio_enqueue('session');
CREATE TRIGGER class_sessions_altegio_sync_update
  AFTER UPDATE OF starts_at, ends_at, trainer_id, class_type_id, capacity, status ON class_sessions
  FOR EACH ROW WHEN (OLD.starts_at IS DISTINCT FROM NEW.starts_at
    OR OLD.ends_at IS DISTINCT FROM NEW.ends_at
    OR OLD.trainer_id IS DISTINCT FROM NEW.trainer_id
    OR OLD.class_type_id IS DISTINCT FROM NEW.class_type_id
    OR OLD.capacity IS DISTINCT FROM NEW.capacity
    OR OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION altegio_enqueue('session');
