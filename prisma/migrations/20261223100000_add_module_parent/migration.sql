-- Sub-modules: a module may belong to a main module of the same course (one level only).
ALTER TABLE "modules" ADD COLUMN "parent_module_id" INTEGER;

CREATE INDEX "modules_parent_module_id_idx" ON "modules"("parent_module_id");

ALTER TABLE "modules" ADD CONSTRAINT "modules_parent_module_id_fkey" FOREIGN KEY ("parent_module_id") REFERENCES "modules"("module_id") ON DELETE RESTRICT ON UPDATE CASCADE;
