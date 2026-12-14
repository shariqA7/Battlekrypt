-- Club join links: the owner shares a link; whoever opens it signs in (or creates an account) and joins the
-- club's roster, through the same limits and roster rules as an invitation.
CREATE TABLE "ClubJoinLink" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "gameId" TEXT NOT NULL,
    "teamId" TEXT,
    "role" "ClubRosterRole" NOT NULL DEFAULT 'player',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "maxUses" INTEGER NOT NULL,
    "uses" INTEGER NOT NULL DEFAULT 0,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClubJoinLink_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ClubJoinLink_code_key" ON "ClubJoinLink"("code");
CREATE INDEX "ClubJoinLink_clubId_idx" ON "ClubJoinLink"("clubId");
