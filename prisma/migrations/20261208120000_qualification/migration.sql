-- Qualification between stages. advanceTopPerGroup: how many teams of each group go through to this
-- stage (null = the organizer advances teams by hand). resultsFinalizedAt: when the organizer closed a
-- group's results. tieBreakOrder: the order that separates teams level on points (keys in lib/qualification.ts).
ALTER TABLE "Stage" ADD COLUMN "advanceTopPerGroup" INTEGER;
ALTER TABLE "TournamentRoom" ADD COLUMN "resultsFinalizedAt" TIMESTAMP(3);
ALTER TABLE "Tournament" ADD COLUMN "tieBreakOrder" TEXT[] DEFAULT ARRAY[]::TEXT[];
