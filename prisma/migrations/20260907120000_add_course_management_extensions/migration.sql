-- AlterEnum
ALTER TYPE "ExamType" ADD VALUE 'MOCK';

-- CreateEnum
CREATE TYPE "DeliveryMode" AS ENUM ('INDIVIDUAL', 'GROUP');

-- CreateEnum
CREATE TYPE "CoursePaymentType" AS ENUM ('FULL_PAYMENT', 'TWO_INSTALLMENTS', 'MONTHLY');

-- CreateEnum
CREATE TYPE "CourseSessionStatus" AS ENUM ('SCHEDULED', 'RESCHEDULED', 'CANCELLED', 'COMPLETED');

-- AlterTable
ALTER TABLE "courses" ADD COLUMN "currency_code" VARCHAR(3);

-- AlterTable
ALTER TABLE "exams" ALTER COLUMN "module_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "course_delivery_options" (
    "delivery_option_id" SERIAL NOT NULL,
    "course_id" INTEGER NOT NULL,
    "mode" "DeliveryMode" NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "course_delivery_options_pkey" PRIMARY KEY ("delivery_option_id")
);

-- CreateTable
CREATE TABLE "course_payment_options" (
    "payment_option_id" SERIAL NOT NULL,
    "course_id" INTEGER NOT NULL,
    "payment_type" "CoursePaymentType" NOT NULL,
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "course_payment_options_pkey" PRIMARY KEY ("payment_option_id")
);

-- CreateTable
CREATE TABLE "course_sessions" (
    "session_id" SERIAL NOT NULL,
    "batch_id" INTEGER NOT NULL,
    "session_number" INTEGER NOT NULL,
    "title" TEXT,
    "scheduled_start_at" TIMESTAMP(3) NOT NULL,
    "scheduled_end_at" TIMESTAMP(3) NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "live_url" TEXT,
    "status" "CourseSessionStatus" NOT NULL DEFAULT 'SCHEDULED',
    "original_start_at" TIMESTAMP(3),
    "original_end_at" TIMESTAMP(3),
    "reschedule_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "course_sessions_pkey" PRIMARY KEY ("session_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "course_delivery_options_course_id_mode_key" ON "course_delivery_options"("course_id", "mode");

-- CreateIndex
CREATE UNIQUE INDEX "course_payment_options_course_id_payment_type_key" ON "course_payment_options"("course_id", "payment_type");

-- CreateIndex
CREATE UNIQUE INDEX "course_sessions_batch_id_session_number_key" ON "course_sessions"("batch_id", "session_number");

-- AddForeignKey
ALTER TABLE "course_delivery_options" ADD CONSTRAINT "course_delivery_options_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("course_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_payment_options" ADD CONSTRAINT "course_payment_options_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("course_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_sessions" ADD CONSTRAINT "course_sessions_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("batch_id") ON DELETE CASCADE ON UPDATE CASCADE;
