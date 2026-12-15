-- Joining again after a cancellation that cost nothing (a full refund or a free entry): how many hours
-- someone waits. The default applies to every existing tournament; organizers can change it.
ALTER TABLE "Tournament" ADD COLUMN "rejoinCooldownHours" INTEGER NOT NULL DEFAULT 2;
-- What share of the entry fee a withdrawal gets back (100, 50 or 0). Empty while the organizer still decides.
ALTER TABLE "Registration" ADD COLUMN "refundPercent" INTEGER;
