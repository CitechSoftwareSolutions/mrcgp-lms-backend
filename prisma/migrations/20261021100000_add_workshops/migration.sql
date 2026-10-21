-- CreateEnum
CREATE TYPE "WorkshopStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'CLOSED');

-- CreateEnum
CREATE TYPE "WorkshopBookingStatus" AS ENUM ('PENDING', 'PAID', 'FAILED');

-- CreateEnum
CREATE TYPE "WorkshopBookingSource" AS ENUM ('WEBSITE', 'LMS');

-- CreateTable
CREATE TABLE "workshops" (
    "workshop_id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "venue" TEXT NOT NULL,
    "join_url" TEXT,
    "price" DECIMAL(10,2) NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL DEFAULT 'LKR',
    "total_slots" INTEGER NOT NULL,
    "status" "WorkshopStatus" NOT NULL DEFAULT 'DRAFT',
    "keep_public_after_date" BOOLEAN NOT NULL DEFAULT false,
    "poster_image_key" TEXT,
    "created_by" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workshops_pkey" PRIMARY KEY ("workshop_id")
);

-- CreateTable
CREATE TABLE "workshop_bookings" (
    "booking_id" SERIAL NOT NULL,
    "reference" TEXT NOT NULL,
    "workshop_id" INTEGER NOT NULL,
    "student_id" INTEGER,
    "source" "WorkshopBookingSource" NOT NULL,
    "first_name" TEXT NOT NULL,
    "last_name" TEXT,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "amount" DECIMAL(10,2) NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "status" "WorkshopBookingStatus" NOT NULL DEFAULT 'PENDING',
    "order_id" TEXT,
    "slot_number" INTEGER,
    "paid_at" TIMESTAMP(3),
    "email_sent_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workshop_bookings_pkey" PRIMARY KEY ("booking_id")
);

-- CreateIndex
CREATE INDEX "workshops_status_starts_at_idx" ON "workshops"("status", "starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "workshop_bookings_reference_key" ON "workshop_bookings"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "workshop_bookings_order_id_key" ON "workshop_bookings"("order_id");

-- CreateIndex
CREATE INDEX "workshop_bookings_workshop_id_status_idx" ON "workshop_bookings"("workshop_id", "status");

-- CreateIndex
CREATE INDEX "workshop_bookings_student_id_idx" ON "workshop_bookings"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "workshop_bookings_workshop_id_slot_number_key" ON "workshop_bookings"("workshop_id", "slot_number");

-- AddForeignKey
ALTER TABLE "workshops" ADD CONSTRAINT "workshops_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workshop_bookings" ADD CONSTRAINT "workshop_bookings_workshop_id_fkey" FOREIGN KEY ("workshop_id") REFERENCES "workshops"("workshop_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workshop_bookings" ADD CONSTRAINT "workshop_bookings_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("student_id") ON DELETE SET NULL ON UPDATE CASCADE;

