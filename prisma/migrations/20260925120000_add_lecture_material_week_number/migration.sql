-- Let a material be filed against a week of the course, so students can work
-- through "Week 1, Week 2, ..." rather than one flat list.
--
-- Nullable on purpose: existing rows, and anything not tied to a particular
-- week (a standing guideline, say), carry no week and are grouped separately.

-- AlterTable
ALTER TABLE "lecture_materials"
  ADD COLUMN "week_number" INTEGER;

-- CreateIndex
CREATE INDEX "lecture_materials_batch_id_week_number_idx"
  ON "lecture_materials"("batch_id", "week_number");
