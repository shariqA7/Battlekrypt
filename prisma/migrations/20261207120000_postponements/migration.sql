-- A record of every postponement: when it was due, when it moved to, and why. It backs the "Postponed"
-- banner on the tournament page, and tells the series generator not to recreate the vacated time slot.
CREATE TABLE "TournamentPostponement" (
    "id" TEXT NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "fromStartAt" TIMESTAMP(3) NOT NULL,
    "toStartAt" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "shiftedWithId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TournamentPostponement_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TournamentPostponement_tournamentId_createdAt_idx" ON "TournamentPostponement"("tournamentId", "createdAt");
ALTER TABLE "TournamentPostponement" ADD CONSTRAINT "TournamentPostponement_tournamentId_fkey"
  FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;
