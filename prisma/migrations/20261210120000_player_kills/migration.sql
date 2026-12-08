-- Players' in-game names, kills per player per match, and when the top-fraggers list goes public.
-- A player's in-game name belongs to the entry (the team member, or the solo registrant): the handle they
-- play under in that tournament, which later lets a result screenshot be matched to people.
ALTER TABLE "TeamMember" ADD COLUMN "inGameName" TEXT;
ALTER TABLE "Registration" ADD COLUMN "inGameName" TEXT;
ALTER TABLE "Tournament" ADD COLUMN "fraggersVisibility" TEXT NOT NULL DEFAULT 'hidden';

-- Kills of one player in one match. Only players who joined the match have a row; a player without one was absent.
CREATE TABLE "PlayerMatchKills" (
    "id" TEXT NOT NULL,
    "matchRoomId" TEXT NOT NULL,
    "registrationId" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "kills" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PlayerMatchKills_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PlayerMatchKills_matchRoomId_playerId_key" ON "PlayerMatchKills"("matchRoomId", "playerId");
CREATE INDEX "PlayerMatchKills_registrationId_idx" ON "PlayerMatchKills"("registrationId");
CREATE INDEX "PlayerMatchKills_playerId_idx" ON "PlayerMatchKills"("playerId");
ALTER TABLE "PlayerMatchKills" ADD CONSTRAINT "PlayerMatchKills_matchRoomId_fkey"
  FOREIGN KEY ("matchRoomId") REFERENCES "MatchRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PlayerMatchKills" ADD CONSTRAINT "PlayerMatchKills_registrationId_fkey"
  FOREIGN KEY ("registrationId") REFERENCES "Registration"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PlayerMatchKills" ADD CONSTRAINT "PlayerMatchKills_playerId_fkey"
  FOREIGN KEY ("playerId") REFERENCES "PlayerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
