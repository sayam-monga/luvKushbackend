-- CreateEnum
CREATE TYPE "InvoiceKind" AS ENUM ('TAX_INVOICE', 'OPENING_BALANCE');

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "kind" "InvoiceKind" NOT NULL DEFAULT 'TAX_INVOICE';

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "is_opening_advance" BOOLEAN NOT NULL DEFAULT false;
