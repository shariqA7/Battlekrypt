-- Monetag (an ad network) as a second ad source, set from Admin > Ads. Off while either field is empty.
ALTER TABLE "SiteSettings" ADD COLUMN "monetagZoneId" TEXT;
ALTER TABLE "SiteSettings" ADD COLUMN "monetagTagUrl" TEXT;
