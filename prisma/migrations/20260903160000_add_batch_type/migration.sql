-- CreateEnum
CREATE TYPE "BatchType" AS ENUM ('CORE_THEORY', 'RAPID_REVISION');

-- AlterTable
ALTER TABLE "batches" ADD COLUMN "batch_type" "BatchType";
