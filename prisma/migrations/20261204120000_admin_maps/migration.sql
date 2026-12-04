-- Maps are now kept by the admins once per game, instead of by each organizer. The table was only
-- just added, so this simply drops the organizer link and makes a game's map names unique.

-- If two organizers saved the same map name for a game while testing, keep the oldest one.
DELETE FROM "TournamentMap" a
USING "TournamentMap" b
WHERE a."gameId" = b."gameId"
  AND lower(a."name") = lower(b."name")
  AND (a."createdAt", a."id") > (b."createdAt", b."id");

ALTER TABLE "TournamentMap" DROP CONSTRAINT "TournamentMap_organizerId_fkey";
DROP INDEX "TournamentMap_organizerId_gameId_name_key";
DROP INDEX "TournamentMap_organizerId_gameId_idx";
ALTER TABLE "TournamentMap" DROP COLUMN "organizerId";

CREATE UNIQUE INDEX "TournamentMap_gameId_name_key" ON "TournamentMap"("gameId", "name");
CREATE INDEX "TournamentMap_gameId_idx" ON "TournamentMap"("gameId");
