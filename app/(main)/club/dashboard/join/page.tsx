// Club owner: share a join link with the team, and join your own team as a player.
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { getClubByUserId } from "@/lib/services/clubs";
import { ButtonLink } from "@/components/ui/Button";
import { Panel, SectionHeading } from "@/components/ui/Panel";
import JoinPanel from "./JoinPanel";

export const metadata = { title: "Invite players" };

export default async function ClubJoinPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?redirectTo=/club/dashboard/join");
  const club = await getClubByUserId(user.id);
  if (!club) redirect("/club/register");
  if (club.status !== "approved") redirect("/club/dashboard");

  const [teams, games] = await Promise.all([
    prisma.clubTeam.findMany({ where: { clubId: club.id }, select: { id: true, name: true, game: { select: { name: true } } }, orderBy: { name: "asc" } }),
    prisma.game.findMany({ where: { isApproved: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  return (
    <main className="bk-glass-page flex-1 px-4 sm:px-6 py-8 sm:py-10 max-w-2xl mx-auto w-full">
      <ButtonLink href="/club/dashboard" variant="ghost" size="sm" className="mb-3 -ml-3">← Club dashboard</ButtonLink>
      <SectionHeading className="!text-[22px] sm:!text-[26px] mb-2">Invite players</SectionHeading>
      <p className="font-sans text-bk-body text-sm mb-6 pl-[19px]">
        Share a link with your team. They sign in (or create an account) and join the roster. Your plan&apos;s limits and each game&apos;s roster rules still apply. You can also put yourself on a team here if you play too.
      </p>
      <Panel className="p-5">
        <JoinPanel teams={teams.map((t) => ({ id: t.id, name: t.name, gameName: t.game.name }))} games={games} />
      </Panel>
    </main>
  );
}
