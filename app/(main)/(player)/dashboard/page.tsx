import EmptyState, { EmptyIcons } from "@/components/ui/EmptyState";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { getMyRegistrations } from "@/lib/services/tournaments";
import { getFeatureFlags } from "@/lib/services/feature-flags";
import { listMyRatings } from "@/lib/services/organizer-ratings";
import { listPlayerInvites, getPlayerMembership } from "@/lib/services/club-roster";
import ClubInvites from "./ClubInvites";
import Link from "next/link";
import { Badge, TierBadge } from "@/components/ui/Badge";
import InitialTile from "@/components/ui/InitialTile";
import LocalDate from "@/components/ui/LocalDate";
import Stat from "@/components/ui/Stat";
import { Panel, SectionHeading } from "@/components/ui/Panel";
import { ButtonLink } from "@/components/ui/Button";
import ConsentPanel from "@/components/consent/ConsentPanel";
import { parentalConsentOn } from "@/lib/services/feature-flags";
import { consentNeeded } from "@/lib/consent";
import { getConsentStateForPlayer } from "@/lib/services/parental-consent";
import { redirect } from "next/navigation";
import { outcomeOf, OUTCOME_LABEL, TAB_OF, TAB_LABEL, TAB_ORDER, type SessionTab } from "@/lib/session-outcome";
import { roomLabel } from "@/lib/rooms";
import { REFUND_STATUS_LABEL, type RefundStatusKey } from "@/lib/refunds";

import AdSlot from "@/components/ui/AdSlot";
import DashboardTop from "@/components/dashboard/DashboardTop";
const REG_STATUS: Record<string, { label: string; tone: "teal" | "amber" | "danger" | "neutral" }> = {
  pending: { label: "Pending approval", tone: "amber" },
  approved: { label: "Approved", tone: "teal" },
  rejected: { label: "Rejected", tone: "danger" },
  disqualified: { label: "Disqualified", tone: "danger" },
  waitlisted: { label: "On the waiting list", tone: "amber" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
};

const PAYMENT_NOTE: Record<string, string> = {
  unpaid: "Payment not confirmed yet",
  paid: "Payment confirmed",
  waived: "Entry fee waived",
};

type Reg = Awaited<ReturnType<typeof getMyRegistrations>>[number];

function RegistrationCard({ r, canReport = false, canRate = false, myStars = null }: { r: Reg; canReport?: boolean; canRate?: boolean; myStars?: number | null }) {
  // Never assume a status is in the list: an unknown one shows as plain text instead of crashing the page.
  const status = REG_STATUS[r.status] ?? { label: r.status.replace(/_/g, " "), tone: "neutral" as const };
  const t = r.tournament;
  const staked = t.entryType === "paid" || (t.prizePoolAmount != null && Number(t.prizePoolAmount) > 0);
  const live = t.status === "in_progress";
  return (
    <div>
    <Link
      href={`/tournaments/${t.slug}`}
      className="group block bg-bk-surface border border-bk-border p-4 transition-colors hover:border-bk-gold-from hover:bg-bk-surface-hover"
    >
      <div className="flex flex-wrap items-center gap-2 mb-2">
        {t.competitiveTier && <TierBadge tier={t.competitiveTier} />}
        {live && (
          <Badge tone="live">
            <span className="w-1.5 h-1.5 rounded-full bg-bk-teal" />
            Live
          </Badge>
        )}
        <Badge tone={status.tone} className="ml-auto">
          {status.label}
        </Badge>
      </div>
      <p className="font-sans font-bold text-bk-heading text-base break-words group-hover:text-bk-gold-light">{t.name}</p>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 mt-1">
        <p className="font-sans text-bk-muted text-xs">{t.game.name}</p>
        <p className="font-mono text-bk-body text-xs">
          {t.startAt ? <LocalDate iso={t.startAt.toISOString()} format="long" /> : "TBA"}
        </p>
      </div>
      {r.room && ["pending", "approved"].includes(r.status) && (
        <p className="font-sans text-xs mt-2 text-bk-body">
          {roomLabel(r.room)}
          {r.room.startAt && (
            <>
              {" · "}
              <LocalDate iso={r.room.startAt.toISOString()} format="long" />
            </>
          )}
        </p>
      )}
      {r.status === "waitlisted" && (
        <p className="font-sans text-xs mt-2 text-bk-amber">
          Every seat is taken. You move up when one frees{t.entryType === "paid" ? ", and pay only then" : ""}.
        </p>
      )}
      {r.status === "pending" && r.payDueAt && !r.paymentProofUrl && (
        <p className="font-sans text-xs mt-2 text-bk-amber">
          A seat opened for you. Pay by <LocalDate iso={r.payDueAt.toISOString()} format="long" /> to keep it.
        </p>
      )}
      {r.status === "withdrawn" && r.refundStatus !== "not_applicable" && (
        <p className="font-sans text-xs mt-2 text-bk-body">
          Refund: {REFUND_STATUS_LABEL[r.refundStatus as RefundStatusKey]}
          {r.refundStatus === "refunded" && r.refundReceivedAt ? ". You confirmed it arrived." : ""}
          {r.refundStatus === "refunded" && r.refundNotReceivedAt ? ". You reported that it hasn't arrived." : ""}
        </p>
      )}
      {r.status === "withdrawn" && r.refundStatus === "refunded" && !r.refundReceivedAt && !r.refundNotReceivedAt && (
        <p className="font-sans text-xs mt-1">
          <Link href="/bookings#refunds" className="text-bk-gold-light underline">Did it arrive? Confirm here.</Link>
        </p>
      )}
      {r.status === "withdrawn" && r.releaseReason === "payment_window_expired" && (
        <p className="font-sans text-xs mt-2 text-bk-muted">Your seat was released because payment didn&apos;t arrive in time.</p>
      )}
      {t.entryType === "paid" && !["rejected", "waitlisted", "withdrawn"].includes(r.status) && (
        <p className={`font-sans text-xs mt-2 ${r.paymentStatus === "unpaid" ? "text-bk-amber" : "text-bk-muted"}`}>
          {PAYMENT_NOTE[r.paymentStatus]}
        </p>
      )}
    </Link>
    {t.entryType === "paid" && r.paymentProofUrl && (
      <p className="font-sans text-[11px] mt-1">
        <Link href={`/disputes/new?registrationId=${r.id}`} className="text-bk-muted underline">
          Payment problem with this entry?
        </Link>
      </p>
    )}
    {canReport && staked && (
      <p className="font-sans text-[11px] mt-1">
        <Link href={`/reports/new?tournamentId=${t.id}`} className="text-bk-muted underline">
          Report a problem with this event
        </Link>
      </p>
    )}
    {canRate && t.status === "completed" && r.status === "approved" && (
      <p className="font-sans text-[11px] mt-1">
        <Link href={`/ratings/new?tournamentId=${t.id}`} className="text-bk-gold-light underline">
          {myStars ? `You rated the organizer ${myStars} of 5 · change` : "Rate the organizer"}
        </Link>
      </p>
    )}
    </div>
  );
}

export default async function PlayerDashboard({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab: tabParam } = await searchParams;
  const flags = await getFeatureFlags();
  const reportsOn = flags.playerReports;
  const ratingsOn = flags.organizerRatings;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login?redirectTo=/dashboard");

  const playerProfile = await prisma.playerProfile.findUnique({
    where: { userId: user.id },
    include: { user: { select: { displayName: true, avatarUrl: true } } },
  });

  const [registrations, clubInvites, clubMembership] = playerProfile
    ? await Promise.all([
        getMyRegistrations(playerProfile.id),
        listPlayerInvites(playerProfile.id),
        getPlayerMembership(playerProfile.id),
      ])
    : [[], [], null];

  const myRatings = ratingsOn ? await listMyRatings(user.id) : new Map<string, number>();

  // One consent state for the player; shown under each registration that asks for it.
  const consent =
    (await parentalConsentOn()) && playerProfile?.birthDate && registrations.some((r) => r.tournament.requireParentalConsent)
      ? await getConsentStateForPlayer(playerProfile.id)
      : null;
  const needsConsent = (r: Reg) =>
    !!consent && consentNeeded(r.tournament, playerProfile?.birthDate, true) && !["completed", "cancelled"].includes(r.tournament.status);

  const name = playerProfile?.user.displayName ?? `${playerProfile?.firstName ?? ""} ${playerProfile?.lastName ?? ""}`.trim();

  const isPast = (r: Reg) => r.tournament.status === "completed" || r.tournament.status === "cancelled";
  const classified = registrations.map((r) => ({ r, outcome: outcomeOf(r) }));
  const tabCount = Object.fromEntries(TAB_ORDER.map((t) => [t, classified.filter((c) => TAB_OF[c.outcome] === t).length])) as Record<SessionTab, number>;
  const tab = (TAB_ORDER as string[]).includes(tabParam ?? "") ? (tabParam as SessionTab) : "upcoming";
  const shown = classified.filter((c) => TAB_OF[c.outcome] === tab);
  const approved = registrations.filter((r) => r.status === "approved").length;
  const pending = registrations.filter((r) => r.status === "pending").length;

  return (
    <>
      <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-8">
        <DashboardTop />
      </div>
      <main className="bk-glass-page flex-1 px-4 sm:px-6 py-8 sm:py-10 max-w-3xl mx-auto w-full">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-2">
          <div className="flex items-center gap-3 min-w-0">
            <InitialTile name={name || "?"} size={48} round src={playerProfile?.user.avatarUrl} />
            <SectionHeading className="!text-[22px] sm:!text-[26px]">My matches</SectionHeading>
          </div>
          <ButtonLink href="/dashboard/profile" variant="outline" size="sm">
            Profile settings
          </ButtonLink>
        </div>
        <p className="font-sans text-bk-body text-sm mb-6 pl-[19px]">Everything you&apos;ve registered for, in one place.</p>

        {playerProfile && !playerProfile.birthDate && (
          <div className="bg-bk-amber/[0.12] text-bk-amber font-sans text-[12px] px-3 py-2 mb-6 flex flex-wrap items-center justify-between gap-2">
            <span>Add your date of birth to join tournaments.</span>
            <Link href="/dashboard/profile" className="font-bold underline">
              Open profile settings
            </Link>
          </div>
        )}

        {registrations.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-8">
            <Stat gold value={registrations.filter((r) => r.status !== "withdrawn").length} label="Joined" />
            <Stat value={approved} label="Approved" />
            <Stat value={pending} label="Pending" className="col-span-2 sm:col-span-1" />
          </div>
        )}

        <ClubInvites membership={clubMembership} invites={clubInvites} />

        {registrations.length === 0 ? (
          <Panel>
            <EmptyState compact icon={EmptyIcons.trophy} title="You haven't joined any tournaments yet" hint="Find an event, register, and it will show up here." action={{ label: "Browse tournaments", href: "/tournaments" }} />
          </Panel>
        ) : (
          <>
            <nav aria-label="My sessions" className="flex flex-wrap gap-2 mb-4">
              {TAB_ORDER.map((t) => (
                <Link key={t} href={t === "upcoming" ? "/dashboard" : `/dashboard?tab=${t}`} aria-current={t === tab ? "page" : undefined}
                  className={`font-sans text-[11px] uppercase tracking-[0.8px] px-3 min-h-[36px] inline-flex items-center gap-1.5 border ${t === tab ? "bg-bk-gold-light text-bk-bg border-bk-gold-light font-bold" : "bg-bk-bg text-bk-body border-bk-border hover:border-bk-gold-to"}`}>
                  {TAB_LABEL[t]}<span className={t === "action" && tabCount[t] > 0 && t !== tab ? "text-bk-gold-light font-bold" : "opacity-70"}>{tabCount[t]}</span>
                </Link>
              ))}
            </nav>
            {shown.length === 0 ? (
              <Panel><p className="font-sans text-[13px] text-bk-muted text-center py-6">Nothing here yet.</p></Panel>
            ) : (
              <div className="flex flex-col gap-3">
                {shown.map(({ r, outcome }) => (
                  <div key={r.id} className="flex flex-col gap-2">
                    <p className="font-sans font-bold text-[11px] uppercase tracking-[1.4px] text-bk-muted">{OUTCOME_LABEL[outcome]}</p>
                    <RegistrationCard r={r} canReport={reportsOn} canRate={tab === "completed" && ratingsOn} myStars={myRatings.get(r.tournament.id) ?? null} />
                    {!isPast(r) && needsConsent(r) && consent && (
                      <ConsentPanel state={consent.state} validUntil={consent.validUntil?.toISOString() ?? null}
                        guardianEmailMasked={consent.guardianEmailMasked} requestedFor={r.tournament.name} />
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
        <AdSlot placement="dashboard" />
      </main>
    </>
  );
}
