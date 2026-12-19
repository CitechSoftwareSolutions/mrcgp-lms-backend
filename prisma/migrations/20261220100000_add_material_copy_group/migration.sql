-- AlterTable
ALTER TABLE "lecture_materials" ADD COLUMN     "copy_group_id" TEXT;

-- CreateIndex
CREATE INDEX "lecture_materials_copy_group_id_idx" ON "lecture_materials"("copy_group_id");
