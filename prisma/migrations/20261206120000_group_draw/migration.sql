-- Group draw: teams register into one pool, then the organizer splits them into groups, checks the
-- result, and ANNOUNCES it. Until groupsPublishedAt is set, a drawn event keeps every team's group
-- hidden from players. groupsAnnounceAt is just the date shown publicly ("groups announced on ...").
ALTER TABLE "Tournament"
  ADD COLUMN "groupsAnnounceAt" TIMESTAMP(3),
  ADD COLUMN "groupDrawnAt" TIMESTAMP(3),
  ADD COLUMN "groupDrawSeed" TEXT,
  ADD COLUMN "groupsPublishedAt" TIMESTAMP(3);
