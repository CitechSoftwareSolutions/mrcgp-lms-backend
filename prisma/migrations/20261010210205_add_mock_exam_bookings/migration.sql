-- CreateEnum
CREATE TYPE "MockExamStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'CLOSED');

-- CreateEnum
CREATE TYPE "MockExamBookingStatus" AS ENUM ('PENDING', 'PAID', 'FAILED');

-- CreateEnum
CREATE TYPE "MockExamBookingSource" AS ENUM ('WEBSITE', 'LMS');

-- CreateTable
CREATE TABLE "mock_exams" (
    "mock_exam_id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "exam_date" TIMESTAMP(3) NOT NULL,
    "venue" TEXT NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL DEFAULT 'LKR',
    "total_slots" INTEGER NOT NULL,
    "status" "MockExamStatus" NOT NULL DEFAULT 'DRAFT',
    "poster_image_key" TEXT,
    "created_by" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mock_exams_pkey" PRIMARY KEY ("mock_exam_id")
);

-- CreateTable
CREATE TABLE "mock_exam_bookings" (
    "booking_id" SERIAL NOT NULL,
    "reference" TEXT NOT NULL,
    "mock_exam_id" INTEGER NOT NULL,
    "student_id" INTEGER,
    "source" "MockExamBookingSource" NOT NULL,
    "first_name" TEXT NOT NULL,
    "last_name" TEXT,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "amount" DECIMAL(10,2) NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "status" "MockExamBookingStatus" NOT NULL DEFAULT 'PENDING',
    "order_id" TEXT,
    "slot_number" INTEGER,
    "paid_at" TIMESTAMP(3),
    "email_sent_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mock_exam_bookings_pkey" PRIMARY KEY ("booking_id")
);

-- CreateIndex
CREATE INDEX "mock_exams_status_exam_date_idx" ON "mock_exams"("status", "exam_date");

-- CreateIndex
CREATE UNIQUE INDEX "mock_exam_bookings_reference_key" ON "mock_exam_bookings"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "mock_exam_bookings_order_id_key" ON "mock_exam_bookings"("order_id");

-- CreateIndex
CREATE INDEX "mock_exam_bookings_mock_exam_id_status_idx" ON "mock_exam_bookings"("mock_exam_id", "status");

-- CreateIndex
CREATE INDEX "mock_exam_bookings_student_id_idx" ON "mock_exam_bookings"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "mock_exam_bookings_mock_exam_id_slot_number_key" ON "mock_exam_bookings"("mock_exam_id", "slot_number");

-- AddForeignKey
ALTER TABLE "mock_exams" ADD CONSTRAINT "mock_exams_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mock_exam_bookings" ADD CONSTRAINT "mock_exam_bookings_mock_exam_id_fkey" FOREIGN KEY ("mock_exam_id") REFERENCES "mock_exams"("mock_exam_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mock_exam_bookings" ADD CONSTRAINT "mock_exam_bookings_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("student_id") ON DELETE SET NULL ON UPDATE CASCADE;
