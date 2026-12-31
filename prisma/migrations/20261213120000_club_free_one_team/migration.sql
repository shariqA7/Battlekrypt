-- A free club can only have ONE game team: one game, one team in it. More teams need a paid club plan.
-- Only the free plan's limits change. Clubs that already have more than this keep what they have (the limit
-- only stops them adding more), and an admin can still edit the plan in Admin > Plans.
UPDATE "Plan"
SET "limits" = jsonb_set(jsonb_set("limits"::jsonb, '{maxGames}', '1'::jsonb, true), '{maxEntriesPerGame}', '1'::jsonb, true)
WHERE "code" = 'club_free';
