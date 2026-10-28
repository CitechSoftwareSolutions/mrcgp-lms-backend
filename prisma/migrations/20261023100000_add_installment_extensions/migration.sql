-- AlterTable
ALTER TABLE "payment_installments" ADD COLUMN     "extended_at" TIMESTAMP(3),
ADD COLUMN     "extended_by" INTEGER,
ADD COLUMN     "extension_note" TEXT,
ADD COLUMN     "original_due_date" TIMESTAMP(3);

