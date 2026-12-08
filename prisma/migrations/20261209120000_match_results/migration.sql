-- Per-match results for battle-royale style games. A match is a MatchRoom (its map, time and room details
-- already live there); each team's placement and kills in it is a MatchResult row. Points are never stored:
-- they are worked out from placement, kills and the points table (the game's official one, or the
-- organizer's own), so changing the table re-scores everything. Nothing is dropped.

ALTER TABLE "Game" ADD COLUMN "scoringPreset" JSONB;
ALTER TABLE "Game" ADD COLUMN "scoringNote" TEXT;
ALTER TABLE "Tournament" ADD COLUMN "scoring" JSONB;
ALTER TABLE "Tournament" ADD COLUMN "resultsPublishedAt" TIMESTAMP(3);

CREATE TABLE "MatchResult" (
    "id" TEXT NOT NULL,
    "matchRoomId" TEXT NOT NULL,
    "registrationId" TEXT NOT NULL,
    "placement" INTEGER NOT NULL,
    "kills" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "MatchResult_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MatchResult_matchRoomId_registrationId_key" ON "MatchResult"("matchRoomId", "registrationId");
CREATE INDEX "MatchResult_registrationId_idx" ON "MatchResult"("registrationId");
ALTER TABLE "MatchResult" ADD CONSTRAINT "MatchResult_matchRoomId_fkey"
  FOREIGN KEY ("matchRoomId") REFERENCES "MatchRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MatchResult" ADD CONSTRAINT "MatchResult_registrationId_fkey"
  FOREIGN KEY ("registrationId") REFERENCES "Registration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The official scoring, only for games that don't have one yet (an admin's own table is never overwritten).
UPDATE "Game" SET "scoringPreset" = '{"placement":[10,6,5,4,3,2,1,1],"killPoints":1}'::jsonb, "scoringNote" = 'PUBG Mobile esports rules: 10, 6, 5, 4, 3, 2, 1, 1 for 1st to 8th, then 0. 1 point per elimination.' WHERE "name" = 'PUBG Mobile' AND "scoringPreset" IS NULL;
UPDATE "Game" SET "scoringPreset" = '{"placement":[10,6,5,4,3,2,1,1],"killPoints":1}'::jsonb, "scoringNote" = 'PUBG Global Series rules: 10, 6, 5, 4, 3, 2, 1, 1 for 1st to 8th, then 0. 1 point per elimination.' WHERE "name" = 'PUBG: Battlegrounds' AND "scoringPreset" IS NULL;
UPDATE "Game" SET "scoringPreset" = '{"placement":[12,9,8,7,6,5,4,3,2,1],"killPoints":1}'::jsonb, "scoringNote" = 'Garena Free Fire tournament rulebooks: 12, 9, 8, 7, 6, 5, 4, 3, 2, 1 for 1st to 10th, then 0. 1 point per kill.' WHERE "name" = 'Free Fire' AND "scoringPreset" IS NULL;
UPDATE "Game" SET "scoringPreset" = '{"placement":[12,9,7,5,4,3,3,2,2,2,1,1,1,1,1],"killPoints":1}'::jsonb, "scoringNote" = 'EA Apex Legends Global Series rules: 12, 9, 7, 5, 4, 3, 3, 2, 2, 2 for 1st to 10th, 1 for 11th to 15th, then 0. 1 point per kill.' WHERE "name" = 'Apex Legends' AND "scoringPreset" IS NULL;
