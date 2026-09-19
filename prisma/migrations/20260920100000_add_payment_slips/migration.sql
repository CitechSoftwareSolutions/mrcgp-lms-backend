-- CreateTable
CREATE TABLE "payment_slips" (
    "slip_id" SERIAL NOT NULL,
    "payment_id" INTEGER NOT NULL,
    "installment_id" INTEGER,
    "file_key" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "student_note" TEXT,
    "uploaded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_by" INTEGER,
    "reviewed_at" TIMESTAMP(3),
    "review_note" TEXT,

    CONSTRAINT "payment_slips_pkey" PRIMARY KEY ("slip_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payment_slips_payment_id_key" ON "payment_slips"("payment_id");

-- AddForeignKey
ALTER TABLE "payment_slips" ADD CONSTRAINT "payment_slips_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("payment_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_slips" ADD CONSTRAINT "payment_slips_installment_id_fkey" FOREIGN KEY ("installment_id") REFERENCES "payment_installments"("installment_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_slips" ADD CONSTRAINT "payment_slips_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;

