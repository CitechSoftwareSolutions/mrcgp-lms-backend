-- The USD to LKR rate can now update itself each day. Charging still starts only when the
-- super admin saves the LMS Charge page: a row without a rate is never filled in by itself.
ALTER TABLE "lms_charge_settings"
  ADD COLUMN "auto_rate" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "rate_checked_at" TIMESTAMP(3),
  ADD COLUMN "rate_updated_at" TIMESTAMP(3);
