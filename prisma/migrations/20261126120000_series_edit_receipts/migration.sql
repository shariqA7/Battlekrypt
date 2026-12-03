-- Series editing: a session is identified by its start time (numbers are just an order).
-- Refund receipts: the payer confirms (or denies) that a refund marked as sent arrived.
DROP INDEX IF EXISTS "Tournament_seriesId_startAt_idx";
CREATE UNIQUE INDEX "Tournament_seriesId_startAt_key" ON "Tournament"("seriesId", "startAt");

ALTER TABLE "Registration" ADD COLUMN "refundReceivedAt" TIMESTAMP(3), ADD COLUMN "refundNotReceivedAt" TIMESTAMP(3);
