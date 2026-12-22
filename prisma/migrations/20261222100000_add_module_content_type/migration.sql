-- CreateEnum
CREATE TYPE "ModuleContentType" AS ENUM ('MATERIALS', 'RECORDINGS', 'BOTH');

-- AlterTable
ALTER TABLE "modules" ADD COLUMN "content_type" "ModuleContentType" NOT NULL DEFAULT 'BOTH';
