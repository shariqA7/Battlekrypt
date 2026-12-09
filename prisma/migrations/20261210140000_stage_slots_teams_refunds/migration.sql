-- Stage slots, part 2: club teams (duo/squad games) and refund confirmation.
-- Adds to the table created in 20261210120000_stage_slots.

-- Team games: the club team a slot is bought for.
ALTER TABLE "StageSlotPurchase" ADD COLUMN "clubTeamId" TEXT;

-- Refunds for rejected slots: when the organizer last acted, and what the buyer said about it arriving.
ALTER TABLE "StageSlotPurchase" ADD COLUMN "refundDecidedAt" TIMESTAMP(3);
ALTER TABLE "StageSlotPurchase" ADD COLUMN "refundReceivedAt" TIMESTAMP(3);
ALTER TABLE "StageSlotPurchase" ADD COLUMN "refundNotReceivedAt" TIMESTAMP(3);
