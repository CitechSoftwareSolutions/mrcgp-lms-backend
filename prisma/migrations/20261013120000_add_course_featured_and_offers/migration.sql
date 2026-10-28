-- Featured courses and limited-time course offers.
-- Purely additive: existing courses default to not featured, and existing
-- enrollments keep a NULL price snapshot, so they keep billing from courses.price.

-- AlterTable
ALTER TABLE "courses" ADD COLUMN     "featured_at" TIMESTAMP(3),
ADD COLUMN     "is_featured" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "enrollments" ADD COLUMN     "course_offer_id" INTEGER,
ADD COLUMN     "list_price" DECIMAL(10,2),
ADD COLUMN     "offer_price" DECIMAL(10,2),
ADD COLUMN     "price_locked_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "course_offers" (
    "offer_id" SERIAL NOT NULL,
    "course_id" INTEGER NOT NULL,
    "label" VARCHAR(60),
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "cancelled_at" TIMESTAMP(3),
    "created_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "course_offers_pkey" PRIMARY KEY ("offer_id"),
    -- Safety net behind the service validation
    CONSTRAINT "course_offers_window_check" CHECK ("ends_at" > "starts_at")
);

-- CreateTable
CREATE TABLE "course_offer_prices" (
    "offer_price_id" SERIAL NOT NULL,
    "offer_id" INTEGER NOT NULL,
    "format" "CourseFormat" NOT NULL,
    "mode" "DeliveryMode" NOT NULL,
    "offer_price" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "course_offer_prices_pkey" PRIMARY KEY ("offer_price_id"),
    CONSTRAINT "course_offer_prices_positive_check" CHECK ("offer_price" > 0)
);

-- CreateIndex
CREATE INDEX "course_offers_course_id_starts_at_ends_at_idx" ON "course_offers"("course_id", "starts_at", "ends_at");

-- CreateIndex
CREATE UNIQUE INDEX "course_offer_prices_offer_id_format_mode_key" ON "course_offer_prices"("offer_id", "format", "mode");

-- CreateIndex
CREATE INDEX "courses_is_featured_featured_at_idx" ON "courses"("is_featured", "featured_at");

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_course_offer_id_fkey" FOREIGN KEY ("course_offer_id") REFERENCES "course_offers"("offer_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_offers" ADD CONSTRAINT "course_offers_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("course_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_offers" ADD CONSTRAINT "course_offers_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_offer_prices" ADD CONSTRAINT "course_offer_prices_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "course_offers"("offer_id") ON DELETE CASCADE ON UPDATE CASCADE;
