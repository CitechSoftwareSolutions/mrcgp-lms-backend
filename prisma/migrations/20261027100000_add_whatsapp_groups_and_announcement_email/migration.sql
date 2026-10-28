-- AlterTable
ALTER TABLE "batches" ADD COLUMN     "whatsapp_group_url" TEXT;

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "email_failed_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "email_finished_at" TIMESTAMP(3),
ADD COLUMN     "email_requested" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "email_sent_count" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "mock_exams" ADD COLUMN     "whatsapp_group_url" TEXT;

-- AlterTable
ALTER TABLE "workshops" ADD COLUMN     "whatsapp_group_url" TEXT;

