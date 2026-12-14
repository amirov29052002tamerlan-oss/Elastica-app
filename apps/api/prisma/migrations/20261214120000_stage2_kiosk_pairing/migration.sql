-- Stage 2: one-time pairing code for kiosk tablets
ALTER TABLE "kiosk_devices"
  ADD COLUMN "pairing_code_hash" TEXT,
  ADD COLUMN "pairing_expires_at" TIMESTAMPTZ,
  ADD COLUMN "paired_at" TIMESTAMPTZ;

CREATE UNIQUE INDEX "kiosk_devices_pairing_code_hash_key" ON "kiosk_devices"("pairing_code_hash");
