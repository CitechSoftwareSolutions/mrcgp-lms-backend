-- AlterTable
-- IF NOT EXISTS: this column was first added to existing databases by
-- scripts/add_registration_source_column.js, so it may already be present.
ALTER TABLE "students" ADD COLUMN IF NOT EXISTS "registration_source" TEXT DEFAULT 'SELF_REGISTERED';
