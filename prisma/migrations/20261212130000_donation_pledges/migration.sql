-- Monthly donation pledges. There is no payment gateway for gifts (donors pay outside the app and upload proof),
-- so a pledge is a promise plus reminders: each month the donor is reminded, pays, uploads proof, and an admin
-- approves it like any other donation. Nothing is ever charged automatically.
CREATE TYPE "PledgeStatus" AS ENUM ('active', 'paused', 'cancelled');

CREATE TABLE "DonationPledge" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "campaignId" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "anonymous" BOOLEAN NOT NULL DEFAULT false,
    "status" "PledgeStatus" NOT NULL DEFAULT 'active',
    "nextDueAt" TIMESTAMP(3) NOT NULL,
    "remindersSent" INTEGER NOT NULL DEFAULT 0,
    "lastRemindedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DonationPledge_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DonationPledge_userId_status_idx" ON "DonationPledge"("userId", "status");
CREATE INDEX "DonationPledge_status_nextDueAt_idx" ON "DonationPledge"("status", "nextDueAt");

ALTER TABLE "Donation" ADD COLUMN "pledgeId" TEXT;
CREATE INDEX "Donation_pledgeId_idx" ON "Donation"("pledgeId");
