-- CreateTable
CREATE TABLE "manual_enrollment_charges" (
    "charge_id" SERIAL NOT NULL,
    "student_id" INTEGER NOT NULL,
    "course_id" INTEGER NOT NULL,
    "student_code" TEXT NOT NULL,
    "student_name" TEXT NOT NULL,
    "student_email" TEXT NOT NULL,
    "course_name" TEXT NOT NULL,
    "duration_weeks" INTEGER NOT NULL,
    "fee" DECIMAL(10,2) NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "lms_charge_usd" DECIMAL(10,2) NOT NULL,
    "lms_charge_rate" DECIMAL(12,4) NOT NULL,
    "lms_charge_amount" DECIMAL(10,2) NOT NULL,
    "added_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelled_at" TIMESTAMP(3),

    CONSTRAINT "manual_enrollment_charges_pkey" PRIMARY KEY ("charge_id")
);

-- CreateIndex
CREATE INDEX "manual_enrollment_charges_created_at_idx" ON "manual_enrollment_charges"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "manual_enrollment_charges_student_id_course_id_key" ON "manual_enrollment_charges"("student_id", "course_id");
