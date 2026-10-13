-- CreateEnum
CREATE TYPE "CourseRegistrationStatus" AS ENUM ('PENDING', 'PAID', 'FAILED');

-- CreateTable
CREATE TABLE "course_registrations" (
    "registration_id" SERIAL NOT NULL,
    "reference" TEXT NOT NULL,
    "course_id" INTEGER NOT NULL,
    "format" "CourseFormat" NOT NULL,
    "mode" "DeliveryMode" NOT NULL,
    "first_name" TEXT NOT NULL,
    "last_name" TEXT,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "dob" TIMESTAMP(3),
    "country" TEXT,
    "address" TEXT,
    "amount" DECIMAL(10,2) NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "list_price" DECIMAL(10,2),
    "offer_price" DECIMAL(10,2),
    "course_offer_id" INTEGER,
    "status" "CourseRegistrationStatus" NOT NULL DEFAULT 'PENDING',
    "order_id" TEXT,
    "checkout_at" TIMESTAMP(3),
    "paid_at" TIMESTAMP(3),
    "website_user_id" TEXT,
    "student_id" INTEGER,
    "enrollment_id" INTEGER,
    "payment_id" INTEGER,
    "new_account" BOOLEAN NOT NULL DEFAULT false,
    "needs_attention" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "course_registrations_pkey" PRIMARY KEY ("registration_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "course_registrations_reference_key" ON "course_registrations"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "course_registrations_order_id_key" ON "course_registrations"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "course_registrations_payment_id_key" ON "course_registrations"("payment_id");

-- CreateIndex
CREATE INDEX "course_registrations_course_id_status_idx" ON "course_registrations"("course_id", "status");

-- CreateIndex
CREATE INDEX "course_registrations_email_idx" ON "course_registrations"("email");

-- CreateIndex
CREATE INDEX "course_registrations_website_user_id_status_idx" ON "course_registrations"("website_user_id", "status");

-- AddForeignKey
ALTER TABLE "course_registrations" ADD CONSTRAINT "course_registrations_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("course_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_registrations" ADD CONSTRAINT "course_registrations_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("student_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_registrations" ADD CONSTRAINT "course_registrations_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments"("enrollment_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_registrations" ADD CONSTRAINT "course_registrations_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("payment_id") ON DELETE SET NULL ON UPDATE CASCADE;

