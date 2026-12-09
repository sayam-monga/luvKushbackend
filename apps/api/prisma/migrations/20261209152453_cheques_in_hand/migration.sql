-- CreateEnum
CREATE TYPE "ChequeStatus" AS ENUM ('IN_HAND', 'DEPOSITED', 'CLEARED', 'BOUNCED');

-- AlterTable
ALTER TABLE "customers" DROP COLUMN "credit_limit";

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "cheque_status" "ChequeStatus",
ADD COLUMN     "cleared_on" DATE,
ADD COLUMN     "deposited_on" DATE;


-- Cheques already recorded went straight to Bank; treat them as cleared on receipt
UPDATE payments SET cheque_status = 'CLEARED', cleared_on = payment_date WHERE method = 'CHEQUE' AND status = 'RECORDED';
UPDATE payments SET cheque_status = 'BOUNCED' WHERE method = 'CHEQUE' AND status = 'BOUNCED';
UPDATE payments SET cheque_status = 'CLEARED' WHERE method = 'CHEQUE' AND status = 'REVERSED';
ALTER TABLE payments ADD CONSTRAINT cheque_status_only_for_cheques CHECK ((method = 'CHEQUE') = (cheque_status IS NOT NULL));
