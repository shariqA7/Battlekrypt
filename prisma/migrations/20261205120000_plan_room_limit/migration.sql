-- Match rooms per group (or per session without groups). The key is only ADDED to organizer plans that
-- don't have it yet, so nothing an admin already tuned is overwritten; the admin panel edits it after.
-- Free 3, Basic 4, Pro 6, Business unlimited; any other organizer plan gets Basic's 4 (free ones 3).
UPDATE "Plan"
SET "limits" = "limits" || jsonb_build_object(
  'maxRoomsPerGroup',
  CASE "code"
    WHEN 'organizer_free' THEN 3
    WHEN 'organizer_basic' THEN 4
    WHEN 'organizer_pro' THEN 6
    WHEN 'organizer_business' THEN NULL
    ELSE CASE WHEN "isPaid" THEN 4 ELSE 3 END
  END
)
WHERE "audience" = 'organizer'
  AND NOT ("limits" ? 'maxRoomsPerGroup');
