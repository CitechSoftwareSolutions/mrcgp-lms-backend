-- Venue of a course's physical classes. Nullable and additive: existing
-- courses have no physical format yet, so they simply have no venue.

-- AlterTable
ALTER TABLE "courses" ADD COLUMN     "physical_venue" TEXT;
