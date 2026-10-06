-- CreateEnum
CREATE TYPE "FeedbackType" AS ENUM ('COURSE', 'LECTURE', 'QUIZ', 'GENERAL');

-- CreateEnum
CREATE TYPE "FeedbackStatus" AS ENUM ('PENDING', 'REVIEWED', 'RESOLVED', 'ARCHIVED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "QuestionType" ADD VALUE 'SBA';
ALTER TYPE "QuestionType" ADD VALUE 'EMQ';
ALTER TYPE "QuestionType" ADD VALUE 'ESSAY';

-- AlterTable
ALTER TABLE "exams" ADD COLUMN     "category" TEXT NOT NULL DEFAULT 'modular',
ADD COLUMN     "delivery_mode" TEXT NOT NULL DEFAULT 'free_navigation',
ADD COLUMN     "easy_count" INTEGER,
ADD COLUMN     "hard_count" INTEGER,
ADD COLUMN     "medium_count" INTEGER,
ADD COLUMN     "notify_students" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "question_pool" TEXT,
ADD COLUMN     "random_per_student" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reschedule_reason" TEXT,
ADD COLUMN     "selection_mode" TEXT NOT NULL DEFAULT 'manual';

-- AlterTable
ALTER TABLE "lecture_materials" ADD COLUMN     "description" TEXT,
ADD COLUMN     "thumbnail_url" TEXT,
ALTER COLUMN "version" SET DEFAULT 1,
ALTER COLUMN "visibility" SET DEFAULT 'VISIBLE',
ALTER COLUMN "status" SET DEFAULT 'ACTIVE';

-- AlterTable
ALTER TABLE "modules" ADD COLUMN     "banner_image_url" TEXT,
ADD COLUMN     "curriculum_pdf_url" TEXT,
ADD COLUMN     "curriculum_text" TEXT;

-- AlterTable
ALTER TABLE "question_bank" ADD COLUMN     "category" TEXT NOT NULL DEFAULT 'modular',
ADD COLUMN     "explanation" TEXT,
ADD COLUMN     "module_id" INTEGER;

-- AlterTable
ALTER TABLE "question_options" ADD COLUMN     "explanation" TEXT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "current_session_id" TEXT;

-- CreateTable
CREATE TABLE "question_bulk_upload_batches" (
    "batch_id" SERIAL NOT NULL,
    "course_id" INTEGER NOT NULL,
    "uploaded_by" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "total_rows" INTEGER NOT NULL,
    "valid_rows" INTEGER NOT NULL,
    "invalid_rows" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_at" TIMESTAMP(3),

    CONSTRAINT "question_bulk_upload_batches_pkey" PRIMARY KEY ("batch_id")
);

-- CreateTable
CREATE TABLE "question_bulk_upload_items" (
    "item_id" SERIAL NOT NULL,
    "batch_id" INTEGER NOT NULL,
    "row_number" INTEGER NOT NULL,
    "question_type" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "module_id" INTEGER,
    "module_name" TEXT,
    "question_text" TEXT NOT NULL DEFAULT '',
    "marks" DOUBLE PRECISION,
    "difficulty" TEXT,
    "options_json" JSONB NOT NULL,
    "model_answer" TEXT,
    "explanation" TEXT,
    "validation_errors" JSONB NOT NULL DEFAULT '[]',
    "validation_warnings" JSONB NOT NULL DEFAULT '[]',
    "is_included" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "question_bulk_upload_items_pkey" PRIMARY KEY ("item_id")
);

-- CreateTable
CREATE TABLE "student_practice_progress" (
    "id" SERIAL NOT NULL,
    "student_id" INTEGER NOT NULL,
    "question_id" INTEGER NOT NULL,
    "selected_option_id" INTEGER,
    "answer_text" TEXT,
    "is_correct" BOOLEAN,
    "is_reviewed" BOOLEAN NOT NULL DEFAULT false,
    "reviewed_at" TIMESTAMP(3),

    CONSTRAINT "student_practice_progress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "final_exam_cutoffs" (
    "id" SERIAL NOT NULL,
    "course_id" INTEGER NOT NULL,
    "cutoff_marks" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "final_exam_cutoffs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "final_mock_access" (
    "id" SERIAL NOT NULL,
    "student_id" INTEGER NOT NULL,
    "course_id" INTEGER NOT NULL,
    "attempts_used" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "is_eligible" BOOLEAN NOT NULL DEFAULT false,
    "last_reset_at" TIMESTAMP(3),
    "last_reset_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "final_mock_access_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_mock_exams" (
    "id" SERIAL NOT NULL,
    "student_id" INTEGER NOT NULL,
    "course_id" INTEGER NOT NULL,
    "module_id" INTEGER,
    "exam_source" TEXT NOT NULL,
    "total_questions" INTEGER NOT NULL,
    "duration_mins" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_mock_exams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_mock_exam_attempts" (
    "id" SERIAL NOT NULL,
    "mock_exam_id" INTEGER NOT NULL,
    "attempt_number" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'in_progress',
    "score" DOUBLE PRECISION,
    "total_marks" DOUBLE PRECISION,
    "percentage" DOUBLE PRECISION,
    "is_above_cutoff" BOOLEAN,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submitted_at" TIMESTAMP(3),

    CONSTRAINT "student_mock_exam_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_mock_exam_answers" (
    "id" SERIAL NOT NULL,
    "attempt_id" INTEGER NOT NULL,
    "question_id" INTEGER NOT NULL,
    "selected_option_id" INTEGER,
    "answer_text" TEXT,
    "is_correct" BOOLEAN,

    CONSTRAINT "student_mock_exam_answers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_settings" (
    "setting_key" TEXT NOT NULL,
    "setting_value" JSONB NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'GENERAL',
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by" INTEGER,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("setting_key")
);

-- CreateTable
CREATE TABLE "user_preferences" (
    "user_id" INTEGER NOT NULL,
    "preferences" JSONB NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_preferences_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "student_feedback" (
    "feedback_id" SERIAL NOT NULL,
    "student_id" INTEGER NOT NULL,
    "feedback_type" "FeedbackType" NOT NULL,
    "course_id" INTEGER,
    "batch_id" INTEGER,
    "recording_id" INTEGER,
    "exam_id" INTEGER,
    "rating" INTEGER NOT NULL,
    "category" TEXT,
    "subject" TEXT,
    "comment" TEXT NOT NULL,
    "is_anonymous" BOOLEAN NOT NULL DEFAULT false,
    "status" "FeedbackStatus" NOT NULL DEFAULT 'PENDING',
    "admin_response" TEXT,
    "reviewed_by" INTEGER,
    "reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_feedback_pkey" PRIMARY KEY ("feedback_id")
);

-- CreateIndex
CREATE INDEX "question_bulk_upload_items_batch_id_row_number_idx" ON "question_bulk_upload_items"("batch_id", "row_number");

-- CreateIndex
CREATE UNIQUE INDEX "question_bulk_upload_items_batch_id_row_number_key" ON "question_bulk_upload_items"("batch_id", "row_number");

-- CreateIndex
CREATE UNIQUE INDEX "student_practice_progress_student_id_question_id_key" ON "student_practice_progress"("student_id", "question_id");

-- CreateIndex
CREATE UNIQUE INDEX "final_exam_cutoffs_course_id_key" ON "final_exam_cutoffs"("course_id");

-- CreateIndex
CREATE UNIQUE INDEX "final_mock_access_student_id_course_id_key" ON "final_mock_access"("student_id", "course_id");

-- CreateIndex
CREATE INDEX "student_feedback_student_id_idx" ON "student_feedback"("student_id");

-- CreateIndex
CREATE INDEX "student_feedback_feedback_type_idx" ON "student_feedback"("feedback_type");

-- CreateIndex
CREATE INDEX "student_feedback_status_idx" ON "student_feedback"("status");

-- AddForeignKey
ALTER TABLE "question_bank" ADD CONSTRAINT "question_bank_module_id_fkey" FOREIGN KEY ("module_id") REFERENCES "modules"("module_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_bulk_upload_batches" ADD CONSTRAINT "question_bulk_upload_batches_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("course_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_bulk_upload_batches" ADD CONSTRAINT "question_bulk_upload_batches_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_bulk_upload_items" ADD CONSTRAINT "question_bulk_upload_items_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "question_bulk_upload_batches"("batch_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_bulk_upload_items" ADD CONSTRAINT "question_bulk_upload_items_module_id_fkey" FOREIGN KEY ("module_id") REFERENCES "modules"("module_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_practice_progress" ADD CONSTRAINT "student_practice_progress_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("student_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_practice_progress" ADD CONSTRAINT "student_practice_progress_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "question_bank"("question_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "final_exam_cutoffs" ADD CONSTRAINT "final_exam_cutoffs_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("course_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "final_mock_access" ADD CONSTRAINT "final_mock_access_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("student_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "final_mock_access" ADD CONSTRAINT "final_mock_access_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("course_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "final_mock_access" ADD CONSTRAINT "final_mock_access_last_reset_by_fkey" FOREIGN KEY ("last_reset_by") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_mock_exams" ADD CONSTRAINT "student_mock_exams_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("student_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_mock_exams" ADD CONSTRAINT "student_mock_exams_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("course_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_mock_exams" ADD CONSTRAINT "student_mock_exams_module_id_fkey" FOREIGN KEY ("module_id") REFERENCES "modules"("module_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_mock_exam_attempts" ADD CONSTRAINT "student_mock_exam_attempts_mock_exam_id_fkey" FOREIGN KEY ("mock_exam_id") REFERENCES "student_mock_exams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_mock_exam_answers" ADD CONSTRAINT "student_mock_exam_answers_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "student_mock_exam_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_mock_exam_answers" ADD CONSTRAINT "student_mock_exam_answers_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "question_bank"("question_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_mock_exam_answers" ADD CONSTRAINT "student_mock_exam_answers_selected_option_id_fkey" FOREIGN KEY ("selected_option_id") REFERENCES "question_options"("option_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_feedback" ADD CONSTRAINT "student_feedback_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("student_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_feedback" ADD CONSTRAINT "student_feedback_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("course_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_feedback" ADD CONSTRAINT "student_feedback_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("batch_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_feedback" ADD CONSTRAINT "student_feedback_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;
