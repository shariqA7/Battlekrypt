-- The organizer's corrections on the import review screen (team picked by hand, player picked, kills or rank
-- changed, row removed). Kept apart from what the model read, so another screenshot never loses them.
ALTER TABLE "ResultImport" ADD COLUMN "overrides" JSONB;
