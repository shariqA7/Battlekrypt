// Club owner: edit the public club page. The extras need a paid club plan; the page itself is free for every club.
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getClubByUserId } from "@/lib/services/clubs";
import { getClubExtras } from "@/lib/services/club-public";
import { ButtonLink } from "@/components/ui/Button";
import { Panel, SectionHeading } from "@/components/ui/Panel";
import ClubProfileEditor from "./ClubProfileEditor";

export const metadata = { title: "Edit club page" };

export default async function ClubProfilePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?redirectTo=/club/dashboard/profile");
  const club = await getClubByUserId(user.id);
  if (!club) redirect("/club/register");
  const extras = await getClubExtras(club.id);
  if (!extras) redirect("/club/dashboard");

  return (
    <main className="flex-1 px-4 sm:px-6 py-8 sm:py-10 max-w-2xl mx-auto w-full">
      <ButtonLink href="/club/dashboard" variant="ghost" size="sm" className="mb-3 -ml-3">← Club dashboard</ButtonLink>
      <SectionHeading className="!text-[22px] sm:!text-[26px] mb-2">Your public club page</SectionHeading>
      <p className="font-sans text-bk-body text-sm mb-6 pl-[19px]">
        <a href={`/clubs/${club.id}`} className="underline">View your page</a>. Your roster, teams, ranking and trophies show on it for every club.
      </p>
      {extras.canEdit ? (
        <Panel className="p-5">
          <ClubProfileEditor clubId={club.id} initial={{ bannerUrl: extras.bannerUrl, bio: extras.bio, socialLinks: extras.socialLinks, accentColor: extras.accentColor, pinnedTournamentIds: extras.pinnedTournamentIds, trophies: extras.trophies.map((t) => ({ tournamentId: t.tournamentId, name: t.name, gameName: t.gameName })) }} />
        </Panel>
      ) : (
        <Panel className="p-5">
          <p className="font-sans font-bold text-bk-heading text-base mb-1">Make your page stand out</p>
          <p className="font-sans text-[13px] text-bk-body mb-4">
            A paid club plan adds a banner, an About text, social links, an accent color and pinned trophies, and lets you field more than one team. Anything you save here comes back if your plan lapses and you renew.
          </p>
          <ButtonLink href="/club/dashboard" variant="primary" size="sm">Upgrade your club</ButtonLink>
        </Panel>
      )}
    </main>
  );
}
