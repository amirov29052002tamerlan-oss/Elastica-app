-- AlterTable
ALTER TABLE "membership_types" ADD COLUMN     "kaspi_pay_url" TEXT;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "cancel_reason" TEXT,
ADD COLUMN     "confirmed_by_id" UUID,
ADD COLUMN     "needs_review" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "refunded_amount_kzt" INTEGER,
ADD COLUMN     "refunded_at" TIMESTAMPTZ,
ADD COLUMN     "refunded_by_id" UUID,
ADD COLUMN     "review_reason" TEXT;

-- AlterTable
ALTER TABLE "payment_events" ADD COLUMN     "result" TEXT;

-- CreateIndex
CREATE INDEX "orders_needs_review_idx" ON "orders"("needs_review");
