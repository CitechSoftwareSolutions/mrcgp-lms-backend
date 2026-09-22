-- Split "what a material is" (category) from "how it is delivered" (material_type),
-- and give administrators per-material control over student downloads.

-- CreateEnum
CREATE TYPE "MaterialCategory" AS ENUM ('SHORT_NOTE', 'NICE_SUMMARY', 'LECTURE_MATERIAL', 'GUIDELINE', 'OTHER');

-- AlterTable
ALTER TABLE "lecture_materials"
  ADD COLUMN "category" "MaterialCategory" NOT NULL DEFAULT 'OTHER',
  ADD COLUMN "file_name" TEXT,
  ADD COLUMN "file_size_bytes" INTEGER,
  ADD COLUMN "mime_type" TEXT,
  ADD COLUMN "text_content" TEXT,
  ADD COLUMN "allow_download" BOOLEAN NOT NULL DEFAULT true;

-- Backfill: everything the Materials module already owns (i.e. not a Recording)
-- was uploaded as generic course material. Recording rows keep 'OTHER' because
-- the Recordings module does not read this column.
UPDATE "lecture_materials"
SET "category" = 'LECTURE_MATERIAL'
WHERE "material_type" <> 'VIDEO';

-- CreateIndex
CREATE INDEX "lecture_materials_batch_id_material_type_idx" ON "lecture_materials"("batch_id", "material_type");

-- CreateIndex
CREATE INDEX "lecture_materials_category_idx" ON "lecture_materials"("category");
