-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "reminder_sent_at" TIMESTAMPTZ;

-- AlterTable
ALTER TABLE "memberships" ADD COLUMN     "expiry_notified_at" TIMESTAMPTZ;

-- CreateTable
CREATE TABLE "goals" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name_ru" TEXT NOT NULL,
    "name_kk" TEXT NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "goals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_goals" (
    "user_id" UUID NOT NULL,
    "goal_id" UUID NOT NULL,

    CONSTRAINT "user_goals_pkey" PRIMARY KEY ("user_id","goal_id")
);

-- CreateTable
CREATE TABLE "class_type_goals" (
    "class_type_id" UUID NOT NULL,
    "goal_id" UUID NOT NULL,

    CONSTRAINT "class_type_goals_pkey" PRIMARY KEY ("class_type_id","goal_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "goals_code_key" ON "goals"("code");

-- AddForeignKey
ALTER TABLE "user_goals" ADD CONSTRAINT "user_goals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_goals" ADD CONSTRAINT "user_goals_goal_id_fkey" FOREIGN KEY ("goal_id") REFERENCES "goals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_type_goals" ADD CONSTRAINT "class_type_goals_class_type_id_fkey" FOREIGN KEY ("class_type_id") REFERENCES "class_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_type_goals" ADD CONSTRAINT "class_type_goals_goal_id_fkey" FOREIGN KEY ("goal_id") REFERENCES "goals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

