-- Result-screenshot import (patch 10): an organizer uploads a match's results screenshots, a vision model
-- reads rank / player name / kills, the names are matched to the match's teams and the organizer reviews.
-- Plans carry a monthly allowance of scans (Plan.limits.maxImportScansPerMonth); scans bought in packs are
-- kept on the organizer (packScans). Nothing existing is dropped or rewritten.

ALTER TYPE "PaymentKind" ADD VALUE 'scan_pack';
ALTER TYPE "ProofKind" ADD VALUE 'scan_pack';

CREATE TYPE "ImportStatus" AS ENUM ('draft', 'applied', 'discarded');
CREATE TYPE "ScanSource" AS ENUM ('plan', 'pack');
CREATE TYPE "ScanStatus" AS ENUM ('reserved', 'done', 'failed');
CREATE TYPE "ScanPackStatus" AS ENUM ('pending', 'approved', 'rejected');

ALTER TABLE "OrganizerProfile" ADD COLUMN "packScans" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "OrganizerProfile" ADD CONSTRAINT "OrganizerProfile_packScans_check" CHECK ("packScans" >= 0);

ALTER TABLE "SiteSettings" ADD COLUMN "importEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "SiteSettings" ADD COLUMN "scanPackSize" INTEGER NOT NULL DEFAULT 1000;
ALTER TABLE "SiteSettings" ADD COLUMN "scanPackPriceAmount" DECIMAL(14,2);
ALTER TABLE "SiteSettings" ADD COLUMN "scanPackPriceCurrency" TEXT;

-- Plan scans used per organizer per calendar month (UTC).
CREATE TABLE "ImportUsage" (
    "organizerId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "used" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ImportUsage_pkey" PRIMARY KEY ("organizerId", "month"),
    CONSTRAINT "ImportUsage_used_check" CHECK ("used" >= 0)
);
ALTER TABLE "ImportUsage" ADD CONSTRAINT "ImportUsage_organizerId_fkey"
  FOREIGN KEY ("organizerId") REFERENCES "OrganizerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ResultImport" (
    "id" TEXT NOT NULL,
    "organizerId" TEXT NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "matchRoomId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'draft',
    "merged" JSONB,
    "appliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResultImport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ResultImport_organizerId_createdAt_idx" ON "ResultImport"("organizerId", "createdAt");
CREATE INDEX "ResultImport_matchRoomId_status_idx" ON "ResultImport"("matchRoomId", "status");
ALTER TABLE "ResultImport" ADD CONSTRAINT "ResultImport_organizerId_fkey"
  FOREIGN KEY ("organizerId") REFERENCES "OrganizerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ResultImport" ADD CONSTRAINT "ResultImport_tournamentId_fkey"
  FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ResultImport" ADD CONSTRAINT "ResultImport_matchRoomId_fkey"
  FOREIGN KEY ("matchRoomId") REFERENCES "MatchRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ResultImportImage" (
    "id" TEXT NOT NULL,
    "importId" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "status" "ScanStatus" NOT NULL DEFAULT 'reserved',
    "source" "ScanSource" NOT NULL,
    "usageMonth" TEXT NOT NULL,
    "rows" JSONB,
    "error" TEXT,
    "model" TEXT,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "cacheReadTokens" INTEGER,
    "costUsd" DECIMAL(10,6),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResultImportImage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ResultImportImage_importId_sha256_key" ON "ResultImportImage"("importId", "sha256");
CREATE INDEX "ResultImportImage_importId_idx" ON "ResultImportImage"("importId");
CREATE INDEX "ResultImportImage_createdAt_idx" ON "ResultImportImage"("createdAt");
ALTER TABLE "ResultImportImage" ADD CONSTRAINT "ResultImportImage_importId_fkey"
  FOREIGN KEY ("importId") REFERENCES "ResultImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ImportAlias" (
    "id" TEXT NOT NULL,
    "organizerId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportAlias_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ImportAlias_organizerId_key_key" ON "ImportAlias"("organizerId", "key");
CREATE INDEX "ImportAlias_playerId_idx" ON "ImportAlias"("playerId");
ALTER TABLE "ImportAlias" ADD CONSTRAINT "ImportAlias_organizerId_fkey"
  FOREIGN KEY ("organizerId") REFERENCES "OrganizerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ImportAlias" ADD CONSTRAINT "ImportAlias_playerId_fkey"
  FOREIGN KEY ("playerId") REFERENCES "PlayerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ScanPackRequest" (
    "id" TEXT NOT NULL,
    "organizerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "packs" INTEGER NOT NULL,
    "scans" INTEGER NOT NULL,
    "priceAmount" DECIMAL(14,2) NOT NULL,
    "priceCurrency" TEXT NOT NULL,
    "proofUrl" TEXT NOT NULL,
    "paymentReference" TEXT,
    "status" "ScanPackStatus" NOT NULL DEFAULT 'pending',
    "adminNote" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScanPackRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ScanPackRequest_status_createdAt_idx" ON "ScanPackRequest"("status", "createdAt");
CREATE INDEX "ScanPackRequest_organizerId_status_idx" ON "ScanPackRequest"("organizerId", "status");
ALTER TABLE "ScanPackRequest" ADD CONSTRAINT "ScanPackRequest_organizerId_fkey"
  FOREIGN KEY ("organizerId") REFERENCES "OrganizerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The monthly scans per plan, ADDED only to organizer plans that don't have the key yet (nothing an admin
-- already tuned is overwritten; the admin panel edits it after). Free 0, Basic 1,000, Pro 3,000,
-- Business 10,000; any other paid organizer plan gets Basic's 1,000, any other free one 0.
UPDATE "Plan"
SET "limits" = "limits" || jsonb_build_object(
  'maxImportScansPerMonth',
  CASE "code"
    WHEN 'organizer_free' THEN 0
    WHEN 'organizer_basic' THEN 1000
    WHEN 'organizer_pro' THEN 3000
    WHEN 'organizer_business' THEN 10000
    ELSE CASE WHEN "isPaid" THEN 1000 ELSE 0 END
  END
)
WHERE "audience" = 'organizer'
  AND NOT ("limits" ? 'maxImportScansPerMonth');
