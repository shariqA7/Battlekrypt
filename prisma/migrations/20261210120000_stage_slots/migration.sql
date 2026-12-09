-- Stage slots: an organizer can sell places in a LATER stage (semis, finals...) in advance.
--   direct   = a team not in the tournament buys straight into the stage (skips the earlier stages)
--   comeback = a team already eliminated buys back in
-- Each stage has its own optional prices, number of slots and sales cutoff. A bought slot is private:
-- nothing public shows how a team got into a stage. S and National tier events can't sell slots.

CREATE TYPE "StageSlotKind" AS ENUM ('direct', 'comeback');
CREATE TYPE "StageSlotStatus" AS ENUM ('pending', 'approved', 'rejected');

ALTER TABLE "Stage" ADD COLUMN "slotCount" INTEGER;
ALTER TABLE "Stage" ADD COLUMN "slotCurrency" TEXT;
ALTER TABLE "Stage" ADD COLUMN "directPriceAmount" DECIMAL(14,2);
ALTER TABLE "Stage" ADD COLUMN "comebackPriceAmount" DECIMAL(14,2);
ALTER TABLE "Stage" ADD COLUMN "slotSalesCloseAt" TIMESTAMP(3);

-- A direct-entry registration never takes a seat in the tournament's own pool or rooms.
ALTER TABLE "Registration" ADD COLUMN "fromStageSlot" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "StageSlotPurchase" (
    "id" TEXT NOT NULL,
    "stageId" TEXT NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "kind" "StageSlotKind" NOT NULL,
    "status" "StageSlotStatus" NOT NULL DEFAULT 'pending',
    "playerId" TEXT NOT NULL,
    "payerUserId" TEXT,
    "registrationId" TEXT,
    "teamName" TEXT,
    "memberPlayerIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "customFieldResponses" JSONB,
    "priceAmount" DECIMAL(14,2) NOT NULL,
    "priceCurrency" TEXT NOT NULL,
    "paymentProofUrl" TEXT,
    "paymentReference" TEXT,
    "decidedAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "refundStatus" "RefundStatus" NOT NULL DEFAULT 'not_applicable',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StageSlotPurchase_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "StageSlotPurchase_stageId_status_idx" ON "StageSlotPurchase"("stageId", "status");
CREATE INDEX "StageSlotPurchase_playerId_idx" ON "StageSlotPurchase"("playerId");
CREATE INDEX "StageSlotPurchase_tournamentId_idx" ON "StageSlotPurchase"("tournamentId");
CREATE INDEX "StageSlotPurchase_registrationId_idx" ON "StageSlotPurchase"("registrationId");
ALTER TABLE "StageSlotPurchase" ADD CONSTRAINT "StageSlotPurchase_stageId_fkey"
  FOREIGN KEY ("stageId") REFERENCES "Stage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StageSlotPurchase" ADD CONSTRAINT "StageSlotPurchase_tournamentId_fkey"
  FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StageSlotPurchase" ADD CONSTRAINT "StageSlotPurchase_playerId_fkey"
  FOREIGN KEY ("playerId") REFERENCES "PlayerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StageSlotPurchase" ADD CONSTRAINT "StageSlotPurchase_registrationId_fkey"
  FOREIGN KEY ("registrationId") REFERENCES "Registration"("id") ON DELETE SET NULL ON UPDATE CASCADE;
