-- AlterTable
ALTER TABLE "lecture_materials" ALTER COLUMN "batch_id" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "lecture_materials_module_id_material_type_idx" ON "lecture_materials"("module_id", "material_type");
