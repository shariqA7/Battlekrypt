-- Game ID marketplace (pilot): verified organizers list game accounts at a fixed price or as an auction. The platform
-- never holds money: buyer and seller deal directly; the platform records the sale and bills the seller a fee.

ALTER TYPE "InvoiceSource" ADD VALUE IF NOT EXISTS 'marketplace_fee';

-- Switches and the fee, in Admin settings. Everything is OFF until an admin turns it on.
ALTER TABLE "SiteSettings" ADD COLUMN "idMarketEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SiteSettings" ADD COLUMN "idMarketNeedsReview" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "SiteSettings" ADD COLUMN "idMarketFeePercent" DECIMAL(5,2) NOT NULL DEFAULT 5;
ALTER TABLE "SiteSettings" ADD COLUMN "idMarketFeeMin" DECIMAL(14,2) NOT NULL DEFAULT 1;

-- Only games an admin has allowed can have accounts listed (publisher rules differ game by game).
ALTER TABLE "Game" ADD COLUMN "allowIdSales" BOOLEAN NOT NULL DEFAULT false;

CREATE TYPE "IdSaleType" AS ENUM ('fixed', 'auction');
CREATE TYPE "IdListingStatus" AS ENUM ('pending_review', 'active', 'reserved', 'awarded', 'sold', 'ended_unsold', 'cancelled', 'rejected', 'disputed');
CREATE TYPE "IdOfferState" AS ENUM ('none', 'offered', 'accepted', 'expired', 'skipped');
CREATE TYPE "IdMediaKind" AS ENUM ('image', 'video');

CREATE TABLE "IdListing" (
    "id" TEXT NOT NULL,
    "sellerUserId" TEXT NOT NULL,
    "organizerId" TEXT NOT NULL,
    "gameId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "saleType" "IdSaleType" NOT NULL,
    "status" "IdListingStatus" NOT NULL DEFAULT 'pending_review',
    "currency" TEXT NOT NULL,
    "fixedPrice" DECIMAL(14,2),
    "startPrice" DECIMAL(14,2),
    "minIncrement" DECIMAL(14,2),
    "durationHours" INTEGER,
    "endsAt" TIMESTAMP(3),
    "extensions" INTEGER NOT NULL DEFAULT 0,
    "sellerContact" TEXT NOT NULL,
    "feePercent" DECIMAL(5,2) NOT NULL,
    "feeMin" DECIMAL(14,2) NOT NULL,
    "currentBid" DECIMAL(14,2),
    "bidCount" INTEGER NOT NULL DEFAULT 0,
    "reviewNote" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "dealBuyerId" TEXT,
    "dealAmount" DECIMAL(14,2),
    "dealBuyerContact" TEXT,
    "dealOfferedAt" TIMESTAMP(3),
    "dealAcceptedAt" TIMESTAMP(3),
    "dealExpiresAt" TIMESTAMP(3),
    "dealExtended" BOOLEAN NOT NULL DEFAULT false,
    "handedOverAt" TIMESTAMP(3),
    "confirmDueAt" TIMESTAMP(3),
    "soldAt" TIMESTAMP(3),
    "disputeReason" TEXT,
    "disputeOpenedAt" TIMESTAMP(3),
    "disputeOutcome" TEXT,
    "disputeNote" TEXT,
    "disputeResolvedById" TEXT,
    "disputeResolvedAt" TIMESTAMP(3),
    "feeAmount" DECIMAL(14,2),
    "feeInvoiceId" TEXT,
    "feeVoidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IdListing_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "IdListing_status_endsAt_idx" ON "IdListing"("status", "endsAt");
CREATE INDEX "IdListing_gameId_status_idx" ON "IdListing"("gameId", "status");
CREATE INDEX "IdListing_sellerUserId_idx" ON "IdListing"("sellerUserId");
CREATE INDEX "IdListing_dealBuyerId_idx" ON "IdListing"("dealBuyerId");

CREATE TABLE "IdListingMedia" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "kind" "IdMediaKind" NOT NULL,
    "url" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "IdListingMedia_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "IdListingMedia_listingId_idx" ON "IdListingMedia"("listingId");
ALTER TABLE "IdListingMedia" ADD CONSTRAINT "IdListingMedia_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "IdListing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "IdBid" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "bidderId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "contact" TEXT NOT NULL,
    "offerState" "IdOfferState" NOT NULL DEFAULT 'none',
    "offeredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IdBid_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "IdBid_listingId_amount_idx" ON "IdBid"("listingId", "amount");
CREATE INDEX "IdBid_bidderId_idx" ON "IdBid"("bidderId");
ALTER TABLE "IdBid" ADD CONSTRAINT "IdBid_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "IdListing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A winner who never responds, or a buyer who vanishes, earns a strike. Three in 90 days stops them bidding or buying.
CREATE TABLE "IdBuyerStrike" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IdBuyerStrike_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "IdBuyerStrike_userId_createdAt_idx" ON "IdBuyerStrike"("userId", "createdAt");
