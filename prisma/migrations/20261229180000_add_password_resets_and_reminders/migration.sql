-- Staff can set a one-time password that must be changed at the next sign-in
ALTER TABLE "users" ADD COLUMN "must_change_password" BOOLEAN NOT NULL DEFAULT false;

-- When staff last emailed a payment reminder, and how many they have sent
ALTER TABLE "course_registrations" ADD COLUMN "last_reminder_at" TIMESTAMP(3), ADD COLUMN "reminder_count" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "mock_exam_bookings" ADD COLUMN "last_reminder_at" TIMESTAMP(3), ADD COLUMN "reminder_count" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "workshop_bookings" ADD COLUMN "last_reminder_at" TIMESTAMP(3), ADD COLUMN "reminder_count" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "payment_installments" ADD COLUMN "last_reminder_at" TIMESTAMP(3), ADD COLUMN "reminder_count" INTEGER NOT NULL DEFAULT 0;
