-- The LMS charge, stored apart from the institute's fee ("amount") on everything paid online.
-- Existing rows get 0: their totals do not change.
ALTER TABLE "course_registrations"
  ADD COLUMN "lms_charge_usd" DECIMAL(10,2),
  ADD COLUMN "lms_charge_rate" DECIMAL(12,4),
  ADD COLUMN "lms_charge_amount" DECIMAL(10,2) NOT NULL DEFAULT 0;

ALTER TABLE "workshop_bookings"
  ADD COLUMN "lms_charge_usd" DECIMAL(10,2),
  ADD COLUMN "lms_charge_rate" DECIMAL(12,4),
  ADD COLUMN "lms_charge_amount" DECIMAL(10,2) NOT NULL DEFAULT 0;

ALTER TABLE "mock_exam_bookings"
  ADD COLUMN "lms_charge_usd" DECIMAL(10,2),
  ADD COLUMN "lms_charge_rate" DECIMAL(12,4),
  ADD COLUMN "lms_charge_amount" DECIMAL(10,2) NOT NULL DEFAULT 0;

CREATE TABLE "lms_charge_settings" (
  "setting_id" SERIAL NOT NULL,
  "is_enabled" BOOLEAN NOT NULL DEFAULT true,
  "usd_to_lkr_rate" DECIMAL(12,4),
  "event_charge_usd" DECIMAL(10,2) NOT NULL,
  "course_tiers" JSONB NOT NULL,
  "updated_by" INTEGER,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "lms_charge_settings_pkey" PRIMARY KEY ("setting_id")
);

-- Starting charges. No exchange rate yet, so nothing is charged until the super admin sets one.
INSERT INTO "lms_charge_settings" ("event_charge_usd", "course_tiers")
VALUES (2.00, '[{"maxWeeks":1,"chargeUsd":2},{"maxWeeks":13,"chargeUsd":10},{"maxWeeks":26,"chargeUsd":15},{"maxWeeks":null,"chargeUsd":23}]');
