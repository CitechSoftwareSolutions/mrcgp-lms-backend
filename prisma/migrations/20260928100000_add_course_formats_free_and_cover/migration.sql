-- Online / Physical course formats, free courses and course cover images.
--
-- Additive only: existing delivery options were all online, so they take the
-- ONLINE default, and the new (course_id, format, mode) unique index is looser
-- than the (course_id, mode) index it replaces, so existing rows always satisfy it.

-- CreateEnum
CREATE TYPE "CourseFormat" AS ENUM ('ONLINE', 'PHYSICAL');

-- DropIndex
DROP INDEX "course_delivery_options_course_id_mode_key";

-- AlterTable
ALTER TABLE "courses" ADD COLUMN     "cover_image_key" TEXT,
ADD COLUMN     "is_free" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "course_delivery_options" ADD COLUMN     "format" "CourseFormat" NOT NULL DEFAULT 'ONLINE';

-- CreateIndex
CREATE UNIQUE INDEX "course_delivery_options_course_id_format_mode_key" ON "course_delivery_options"("course_id", "format", "mode");
