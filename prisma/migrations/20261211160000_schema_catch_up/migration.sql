-- Brings the database in line with schema.prisma for: the paid club page extras and player rating history.
-- Every statement checks first, so it is safe whether or not the earlier migrations for these
-- (20261211120000_player_rating_history, 20261211140000_club_enhanced_profile) were applied.

ALTER TABLE "ClubProfile" ADD COLUMN IF NOT EXISTS "bannerUrl" TEXT;
ALTER TABLE "ClubProfile" ADD COLUMN IF NOT EXISTS "bio" TEXT;
ALTER TABLE "ClubProfile" ADD COLUMN IF NOT EXISTS "socialLinks" JSONB;
ALTER TABLE "ClubProfile" ADD COLUMN IF NOT EXISTS "accentColor" TEXT;
ALTER TABLE "ClubProfile" ADD COLUMN IF NOT EXISTS "pinnedTournamentIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

CREATE TABLE IF NOT EXISTS "PlayerRatingChange" (
    "id" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "gameId" TEXT NOT NULL,
    "mode" "TournamentMode" NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "ratingBefore" INTEGER NOT NULL,
    "ratingAfter" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlayerRatingChange_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "PlayerRatingChange_playerId_tournamentId_key" ON "PlayerRatingChange"("playerId", "tournamentId");
CREATE INDEX IF NOT EXISTS "PlayerRatingChange_playerId_gameId_mode_createdAt_idx" ON "PlayerRatingChange"("playerId", "gameId", "mode", "createdAt");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PlayerRatingChange_playerId_fkey') THEN
    ALTER TABLE "PlayerRatingChange" ADD CONSTRAINT "PlayerRatingChange_playerId_fkey"
      FOREIGN KEY ("playerId") REFERENCES "PlayerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
