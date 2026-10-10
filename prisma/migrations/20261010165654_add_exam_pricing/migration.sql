-- AlterTable
ALTER TABLE "exams" ADD COLUMN     "currency_code" TEXT DEFAULT 'LKR',
ADD COLUMN     "price" DECIMAL(10,2);
