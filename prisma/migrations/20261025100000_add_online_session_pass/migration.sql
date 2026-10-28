-- AlterTable
ALTER TABLE "mock_exams" ADD COLUMN     "ends_at" TIMESTAMP(3),
ADD COLUMN     "join_url" TEXT;

-- AlterTable
ALTER TABLE "mock_exam_bookings" ADD COLUMN     "pass_issued_at" TIMESTAMP(3),
ADD COLUMN     "pass_last_opened_at" TIMESTAMP(3),
ADD COLUMN     "pass_revoked_at" TIMESTAMP(3),
ADD COLUMN     "pass_token_hash" TEXT;

-- AlterTable
ALTER TABLE "workshops" ADD COLUMN     "ends_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "workshop_bookings" ADD COLUMN     "pass_issued_at" TIMESTAMP(3),
ADD COLUMN     "pass_last_opened_at" TIMESTAMP(3),
ADD COLUMN     "pass_revoked_at" TIMESTAMP(3),
ADD COLUMN     "pass_token_hash" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "mock_exam_bookings_pass_token_hash_key" ON "mock_exam_bookings"("pass_token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "workshop_bookings_pass_token_hash_key" ON "workshop_bookings"("pass_token_hash");

