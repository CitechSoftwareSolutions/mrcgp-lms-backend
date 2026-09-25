-- Record the audience rules an announcement was sent with.
--
-- A single announcement may carry several rules (two batches plus a course plus
-- a payment filter). The delivered recipient set is their union and lives in
-- notification_recipients; these rows record intent, so a send can be explained
-- and audited after the fact.
--
-- Purely additive: the notifications table is not altered, so every existing
-- read of notifications and notification_recipients is unaffected.

-- CreateEnum
CREATE TYPE "AudienceType" AS ENUM ('ALL', 'COURSE', 'BATCH', 'STUDENT', 'PAYMENT_STATUS');

-- CreateTable
CREATE TABLE "announcement_audiences" (
    "id" SERIAL NOT NULL,
    "notification_id" INTEGER NOT NULL,
    "audience_type" "AudienceType" NOT NULL,
    -- courseId, batchId or studentId depending on audience_type; NULL for ALL
    -- and PAYMENT_STATUS, which target no single row.
    "target_id" INTEGER,
    -- Only populated when audience_type is PAYMENT_STATUS, e.g. 'OVERDUE'.
    "payment_filter" TEXT,

    CONSTRAINT "announcement_audiences_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "announcement_audiences_notification_id_idx" ON "announcement_audiences"("notification_id");

-- AddForeignKey
ALTER TABLE "announcement_audiences"
  ADD CONSTRAINT "announcement_audiences_notification_id_fkey"
  FOREIGN KEY ("notification_id") REFERENCES "notifications"("notification_id")
  ON DELETE CASCADE ON UPDATE CASCADE;
