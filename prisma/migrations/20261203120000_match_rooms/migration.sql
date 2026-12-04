-- Match rooms: a room is now one MATCH played by the teams of a group (or of the whole session).
-- Each match has its own map, ID/password, reveal time and expiry. TournamentRoom is unchanged and
-- stays the GROUP (seat bucket) a team belongs to. Purely additive: Stage.roomId / roomPassword /
-- roomRevealAt keep working until the player reveal moves over to MatchRoom.

-- 1. Enum
CREATE TYPE "MatchRoomState" AS ENUM ('active', 'forfeited', 'completed');

-- 2. Organizer map library (per game)
CREATE TABLE "TournamentMap" (
    "id" TEXT NOT NULL,
    "organizerId" TEXT NOT NULL,
    "gameId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "imageUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TournamentMap_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TournamentMap_organizerId_gameId_name_key" ON "TournamentMap"("organizerId", "gameId", "name");
CREATE INDEX "TournamentMap_organizerId_gameId_idx" ON "TournamentMap"("organizerId", "gameId");
ALTER TABLE "TournamentMap" ADD CONSTRAINT "TournamentMap_organizerId_fkey"
  FOREIGN KEY ("organizerId") REFERENCES "OrganizerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TournamentMap" ADD CONSTRAINT "TournamentMap_gameId_fkey"
  FOREIGN KEY ("gameId") REFERENCES "Game"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 3. Match rooms
CREATE TABLE "MatchRoom" (
    "id" TEXT NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "groupId" TEXT,
    "stageId" TEXT,
    "number" INTEGER NOT NULL,
    "name" TEXT,
    "mapId" TEXT,
    "mapName" TEXT,
    "mapImageUrl" TEXT,
    "startAt" TIMESTAMP(3) NOT NULL,
    "roomId" TEXT,
    "roomPassword" TEXT,
    "revealAt" TIMESTAMP(3),
    "expiryMinutes" INTEGER NOT NULL DEFAULT 15,
    "credentialsSetAt" TIMESTAMP(3),
    "state" "MatchRoomState" NOT NULL DEFAULT 'active',
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "forfeitReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MatchRoom_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MatchRoom_tournamentId_groupId_number_idx" ON "MatchRoom"("tournamentId", "groupId", "number");
CREATE INDEX "MatchRoom_tournamentId_startAt_idx" ON "MatchRoom"("tournamentId", "startAt");
CREATE INDEX "MatchRoom_revealAt_idx" ON "MatchRoom"("revealAt");
ALTER TABLE "MatchRoom" ADD CONSTRAINT "MatchRoom_tournamentId_fkey"
  FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MatchRoom" ADD CONSTRAINT "MatchRoom_groupId_fkey"
  FOREIGN KEY ("groupId") REFERENCES "TournamentRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MatchRoom" ADD CONSTRAINT "MatchRoom_stageId_fkey"
  FOREIGN KEY ("stageId") REFERENCES "Stage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MatchRoom" ADD CONSTRAINT "MatchRoom_mapId_fkey"
  FOREIGN KEY ("mapId") REFERENCES "TournamentMap"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 4. Reissue history
CREATE TABLE "MatchRoomAttempt" (
    "id" TEXT NOT NULL,
    "matchRoomId" TEXT NOT NULL,
    "attemptNo" INTEGER NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "roomId" TEXT,
    "roomPassword" TEXT,
    "revealAt" TIMESTAMP(3),
    "expiryMinutes" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MatchRoomAttempt_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MatchRoomAttempt_matchRoomId_attemptNo_key" ON "MatchRoomAttempt"("matchRoomId", "attemptNo");
ALTER TABLE "MatchRoomAttempt" ADD CONSTRAINT "MatchRoomAttempt_matchRoomId_fkey"
  FOREIGN KEY ("matchRoomId") REFERENCES "MatchRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
