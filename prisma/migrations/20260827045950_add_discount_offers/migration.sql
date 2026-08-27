-- CreateEnum
CREATE TYPE "DiscountValueType" AS ENUM ('FIXED', 'PERCENTAGE');

-- CreateEnum
CREATE TYPE "DiscountTriggerType" AS ENUM ('FULL_PAYMENT', 'SEASONAL');

-- CreateEnum
CREATE TYPE "DiscountStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "discount_amount" DECIMAL(10,2),
ADD COLUMN     "discount_offer_id" TEXT;

-- CreateTable
CREATE TABLE "discount_offers" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "course_id" INTEGER,
    "trigger_type" "DiscountTriggerType" NOT NULL,
    "value_type" "DiscountValueType" NOT NULL,
    "value" DECIMAL(10,2) NOT NULL,
    "max_discount" DECIMAL(10,2),
    "valid_from" TIMESTAMP(3),
    "valid_to" TIMESTAMP(3),
    "status" "DiscountStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "discount_offers_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_discount_offer_id_fkey" FOREIGN KEY ("discount_offer_id") REFERENCES "discount_offers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_offers" ADD CONSTRAINT "discount_offers_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("course_id") ON DELETE CASCADE ON UPDATE CASCADE;
