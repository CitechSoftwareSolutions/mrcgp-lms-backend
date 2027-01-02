-- AlterTable
ALTER TABLE "manual_enrollment_charges" ADD COLUMN     "received_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "recorded_by" INTEGER;
