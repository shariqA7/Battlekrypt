// Landing page of a club join link. Signed-out visitors are sent to sign in or create an account and come straight
// back here (new accounts go through onboarding first, then land here too).
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { createClient } from "@/lib/supabase/server";
import { getJoinPreview } from "@/lib/services/club-join";
import InitialTile from "@/components/ui/InitialTile";
import { ButtonLink } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import JoinButton from "./JoinButton";

export const metadata: Metadata = { title: "Join a club", robots: { index: false } };

export default async function JoinClubPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const player = user ? await prisma.playerProfile.findUnique({ where: { userId: user.id }, select: { id: true } }) : null;
  const preview = await getJoinPreview(code, player?.id);
  if (!preview) notFound();

  const here = `/join/club/${code}`;
  const spot = [preview.gameName, preview.teamName, preview.role === "substitute" ? "substitute" : null].filter(Boolean).join(" · ");

  return (
    <main className="flex-1 px-4 sm:px-6 py-10 max-w-lg mx-auto w-full">
      <Panel className="p-6">
        <div className="flex items-center gap-4 mb-5">
          <InitialTile kind="club" name={preview.club.name} size={56} src={preview.club.logoUrl} />
          <div className="min-w-0">
            <p className="font-sans text-[11px] uppercase tracking-[1.6px] text-bk-muted mb-1">You&apos;re invited to join</p>
            <h1 className="font-sans font-extrabold text-xl text-bk-heading break-words">{preview.club.name}</h1>
            <p className="font-sans text-[13px] text-bk-body mt-0.5">{spot}</p>
          </div>
        </div>

        {preview.state !== "ok" ? (
          <p className="font-sans text-[13px] text-bk-body">{preview.message}</p>
        ) : preview.alreadyHere ? (
          <>
            <p className="font-sans text-[13px] text-bk-body mb-4">You&apos;re already on this club&apos;s roster.</p>
            <ButtonLink href={`/clubs/${preview.club.id}`} variant="outline" size="sm">View the club</ButtonLink>
          </>
        ) : !user ? (
          <>
            <p className="font-sans text-[13px] text-bk-body mb-4">Sign in, or create a free account, to join. You&apos;ll come straight back here.</p>
            <div className="flex flex-wrap gap-2">
              <ButtonLink href={`/login?redirectTo=${encodeURIComponent(here)}`} variant="primary" size="md">Sign in</ButtonLink>
              <ButtonLink href={`/signup?redirectTo=${encodeURIComponent(here)}`} variant="outline" size="md">Create an account</ButtonLink>
            </div>
          </>
        ) : (
          <JoinButton code={code} clubId={preview.club.id} currentClubName={preview.currentClubName} />
        )}
      </Panel>
      <p className="font-sans text-[11px] text-bk-muted mt-4 text-center">Only join clubs you know. You can leave from your player dashboard at any time.</p>
    </main>
  );
}
