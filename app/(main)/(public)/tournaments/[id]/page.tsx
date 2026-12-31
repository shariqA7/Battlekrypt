import type { Metadata } from "next";
import Link from "next/link";
import { previewMetadata, blurb } from "@/lib/link-preview";
import ShareLinks from "@/components/ui/ShareLinks";
import { getSeriesBrief } from "@/lib/services/scrim-series";
import { getFeatureFlags } from "@/lib/services/feature-flags";
import { parentalConsentOn } from "@/lib/services/feature-flags";
import { getTournamentById, getStandings } from "@/lib/services/tournaments";
import { countryName } from "@/lib/geo-data";
import { toPublicTournament } from "@/lib/services/venue";
import { prisma } from "@/lib/prisma";
import { formatMoney } from "@/lib/money";
import { buildRail, ctaFor, eventDateRange } from "@/lib/tournament-view";
import CheckInPanel from "./CheckInPanel";
import RoomReveal from "./RoomReveal";
import MatchRoomsPanel from "./MatchRoomsPanel";
import FlagButton from "./FlagButton";
import Standings from "./Standings";
import ResultsTable from "@/components/tournaments/ResultsTable";
import TopFraggers from "@/components/tournaments/TopFraggers";
import { getResultsView } from "@/lib/services/match-results";
import TrackView from "./TrackView";
import VoteWidget from "./VoteWidget";
import StageRail from "@/components/tournaments/StageRail";
import PrizeDistribution from "@/components/tournaments/PrizeDistribution";
import PrizeAwardsList from "@/components/tournaments/PrizeAwardsList";
import MyEntryPanel from "@/components/tournaments/MyEntryPanel";
import StageSlotBuy from "@/components/tournaments/StageSlotBuy";
import { tierCanSellSlots } from "@/lib/stage-slots";
import { requiresClubTeam } from "@/lib/team-entry";
import { createClient } from "@/lib/supabase/server";
import RoomsOverview from "@/components/tournaments/RoomsOverview";
import PublishedGroups from "@/components/tournaments/PublishedGroups";
import PostponedBanner from "@/components/tournaments/PostponedBanner";
import RefundPolicyNote from "@/components/tournaments/RefundPolicyNote";
import { getSeatSummary, refreshSeats } from "@/lib/services/rooms";
import { seatsLine, toPublicSeats } from "@/lib/seat-view";
import type { RefundPolicyKey } from "@/lib/seat-settings";
import OrganizerCard from "@/components/tournaments/OrganizerCard";
import RuleCard from "@/components/tournaments/RuleCard";
import LocalDate from "@/components/ui/LocalDate";
import AdSlot from "@/components/ui/AdSlot";
import { TierBadge, Badge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/Button";
import { Eyebrow, SectionHeading } from "@/components/ui/Panel";
import { CalendarIcon } from "@/components/ui/icons";
import { notFound } from "next/navigation";
import { getBranding } from "@/lib/services/branding";

const label = (v: string) => v.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

// Link preview: the event's own banner when it has one, otherwise the platform picture.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  try {
    const t = await getTournamentById(id);
    if (!t) return {};
    return await previewMetadata({ title: t.name, description: blurb(t.description, "Join this event on BattleKrypt."), image: t.bannerUrl });
  } catch {
    return {};
  }
}

export default async function TournamentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [full, standings] = await Promise.all([getTournamentById(id), getStandings(id)]);

  if (!full) notFound();
  // Room credentials and the check-in code never reach the page: they are
  // served only through their own access-checked endpoints.
  const tournament = toPublicTournament(full);
  // The page is opened by slug or id; the results lookup needs the real id. Nothing shows for a drawn event until its groups are announced.
  const matchResults = await getResultsView(full.id, { forPublic: true });
  const series = await getSeriesBrief(full.seriesId);
  // Stages that sell slots (names only: who bought one is never shown here).
  const sellingStages = full.stages
    .filter((s) => (s.slotCount ?? 0) > 0 && (s.directPriceAmount != null || s.comebackPriceAmount != null) && tierCanSellSlots(full.competitiveTier))
    .map((s) => ({ id: s.id, name: s.name }));
  const viewer = sellingStages.length > 0 ? (await (await createClient()).auth.getUser()).data.user : null;
  const eventsHosted = await prisma.tournament.count({
    where: { organizerId: tournament.organizerId, status: "completed" },
  });

  // Tournaments that use match rooms (own map, ID, password, reveal time) show the countdown panel;
  // older ones keep the per-stage reveal.
  const hasMatchRooms = (await prisma.matchRoom.count({ where: { tournamentId: tournament.id } })) > 0;
  const range = eventDateRange(tournament, tournament.stages);
  const rail = buildRail(tournament, tournament.stages);
  // Release unpaid seats whose time is up and move the queue, then read the rooms.
  await refreshSeats(tournament.id);
  const seatSummary = await getSeatSummary(tournament.id);
  const seats = seatSummary ? toPublicSeats(seatSummary) : null;
  const cta = ctaFor(tournament, tournament._count.registrations);
  const hasPrize = !!tournament.prizePoolAmount;
  const prizeCurrency = tournament.prizePoolCurrency ?? "PKR";
  const featureFlags = await getFeatureFlags();

  // Display names of special-award winners (set by the organizer after the event).
  const winnerIds = tournament.prizeAwards.flatMap((a) => (a.winnerUserId ? [a.winnerUserId] : []));
  const winnerNames: Record<string, string> = {};
  if (winnerIds.length > 0) {
    const users = await prisma.user.findMany({ where: { id: { in: winnerIds } }, select: { id: true, displayName: true } });
    for (const u of users) winnerNames[u.id] = u.displayName;
  }

  const bannerUrl = tournament.bannerUrl || (await getBranding()).defaultBannerUrl;

  return (
    <>
      <TrackView tournamentId={tournament.id} />
      <main className="bk-glass-page flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6">
        {/* ---------------- hero ---------------- */}
        {/* The banner is the background, shown whole at its own shape, with the details over its lower part. */}
        <header className={`relative isolate mt-4 sm:mt-6 grid grid-cols-1 overflow-hidden rounded-3xl border border-bk-border ${bannerUrl ? "bg-black" : ""}`}>
          {bannerUrl && (
            <>
              {/* Blurred copy fills the sides when the banner is narrower than the page. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={bannerUrl} alt="" className="absolute inset-0 -z-10 h-full w-full scale-110 object-cover blur-2xl opacity-60" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={bannerUrl} alt={`${tournament.name} banner`} className="[grid-area:1/1] block h-auto w-full max-h-[760px] self-start object-contain" />
            </>
          )}
          <div
            className={`[grid-area:1/1] min-w-0 self-end p-4 sm:p-8 ${
              bannerUrl ? "bk-on-image mt-[45vw] sm:mt-[320px] bg-gradient-to-t from-black/95 via-black/80 to-transparent pt-16 sm:pt-20 text-bk-body" : "bk-glass"
            }`}
          >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-5">
            <TierBadge tier={tournament.competitiveTier} />
            {range && (
              <span className="inline-flex items-center gap-2 font-mono text-[14px] text-bk-body">
                <CalendarIcon size={16} />
                <LocalDate iso={range.from.toISOString()} />
                {range.to && (
                  <>
                    {" – "}
                    <LocalDate iso={range.to.toISOString()} />
                  </>
                )}
              </span>
            )}
            {tournament.status === "in_progress" && <Badge tone="live">Live now</Badge>}
            {tournament.venueType === "lan" && <Badge tone="neutral">LAN · {tournament.venueCity}</Badge>}
            {tournament.venueType === "hybrid" && <Badge tone="neutral">Hybrid · online + LAN</Badge>}
            {tournament.audienceScope === "institution" && <Badge tone="amber">Students only</Badge>}
            {tournament.minAge > 13 && <Badge tone="amber">{tournament.minAge}+ only</Badge>}
            {(await parentalConsentOn()) && tournament.requireParentalConsent && <Badge tone="neutral">Under 18: parental consent</Badge>}
            {tournament.country && <Badge tone="neutral">{countryName(tournament.country)}</Badge>}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <h1 className="min-w-0 font-sans font-extrabold text-[28px] leading-tight sm:text-4xl xl:text-5xl tracking-tight text-bk-heading break-words">
              {tournament.name}
            </h1>
            {hasPrize && (
              <div className="ml-auto text-right">
                <p className="font-sans text-[12px] text-bk-muted">Prize pool</p>
                <p className="font-mono font-bold text-[34px] sm:text-[42px] leading-none text-bk-gold">
                  {formatMoney(tournament.prizePoolAmount!, prizeCurrency)}
                </p>
              </div>
            )}
          </div>
          {tournament.description && (
            <p className="mt-4 max-w-3xl font-sans text-[16px] sm:text-[18px] leading-relaxed text-bk-body">{tournament.description}</p>
          )}

          <ul className="mt-5 flex flex-wrap gap-2">
            {[
              ["Game", tournament.game.name],
              ["Mode", label(tournament.mode)],
              ["Format", label(tournament.format)],
              ["Teams", seatsLine({ taken: tournament._count.registrations, totalSeats: tournament.maxTeams, waiting: seats?.waiting ?? 0 })],
            ].map(([k, v]) => (
              <li key={k} className="bk-glass inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 font-sans text-[14px] text-bk-heading">
                <span className="text-[12px] text-bk-muted">{k}</span>
                {v}
              </li>
            ))}
          </ul>

          <div className="mt-5 flex flex-wrap items-center gap-4">
            {cta.kind === "join" ? (
              <ButtonLink href={`/tournaments/${tournament.slug}/join`} className="rounded-xl px-7">
                {cta.label}
              </ButtonLink>
            ) : (
              <p className="rounded-xl border border-bk-border px-6 py-2.5 font-sans font-bold text-[13px] text-bk-muted">{cta.label}</p>
            )}
            <p className="font-sans text-[14px] text-bk-muted">
              Entry fee{" "}
              <span className="font-bold text-[16px] text-bk-heading">
                {tournament.entryType === "free" ? "Free" : tournament.entryFeeAmount ? formatMoney(tournament.entryFeeAmount, tournament.entryFeeCurrency ?? "PKR") : "—"}
              </span>
            </p>
          </div>
          <ShareLinks path={`/tournaments/${tournament.slug}`} title={tournament.name} className="mt-5" />
          {series && (
            <p className="font-sans text-[12px] text-bk-body mt-3">
              Part of <Link href={`/scrims/${series.slug}`} className="text-bk-gold-light underline">{series.name}</Link>. See all sessions.
            </p>
          )}
          </div>
        </header>
        <MyEntryPanel tournamentId={tournament.id} paymentInstructions={tournament.paymentInstructions} />

        {/* ---------------- body ---------------- */}
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_380px] py-10 sm:py-12">
          <div className="min-w-0 flex flex-col gap-10">
            {!["completed", "cancelled"].includes(tournament.status) && <PostponedBanner tournamentId={tournament.id} startAt={tournament.startAt} />}

            {/* A drawn event splits teams after registration, so the "pick your room" list gives way to the announced groups. */}
            {seats && seats.hasRooms && seats.rooms.length >= 2 && !tournament.groupDrawnAt && (
              <section aria-labelledby="rooms-h">
                <SectionHeading>
                  <span id="rooms-h">Rooms</span>
                </SectionHeading>
                <p className="mt-3 mb-4 font-sans text-[13px] text-bk-muted">
                  {seats.full
                    ? seats.waitlistEnabled ? "Every room is full. You can join the waiting list and take the next free seat." : "Every room is full."
                    : "Pick the room you want when you join. If it fills first, you're placed in the closest one."}
                </p>
                <RoomsOverview seats={seats} fallbackStart={tournament.startAt ? tournament.startAt.toISOString() : null} />
              </section>
            )}

            <PublishedGroups tournamentId={tournament.id} />

            <section aria-labelledby="stages-h">
              <SectionHeading>
                <span id="stages-h">Event stages</span>
              </SectionHeading>
              <div className="mt-5">
                <StageRail nodes={rail} />
              </div>
            </section>

            {sellingStages.length > 0 && (
              <section aria-labelledby="slots-h">
                <SectionHeading>
                  <span id="slots-h">Buy a stage slot</span>
                </SectionHeading>
                <StageSlotBuy
                  tournamentId={tournament.id}
                  stages={sellingStages}
                  teamGame={requiresClubTeam(full.mode)}
                  maxMembers={full.mode === "duo" ? 2 : full.maxTeamSize ?? 99}
                  paymentInstructions={full.paymentInstructions}
                  signedIn={!!viewer}
                />
              </section>
            )}

            {tournament.venueType === "lan" ? (
              <section>
                <div className="border border-bk-border bg-bk-surface p-5">
                  <Eyebrow>Venue (LAN)</Eyebrow>
                  <p className="mt-2 font-sans font-bold text-[18px] text-bk-heading break-words">{tournament.venueName}</p>
                  <p className="font-sans text-[14px] text-bk-body break-words">
                    {[tournament.venueAddress, tournament.venueCity].filter(Boolean).join(", ")}
                  </p>
                  <p className="mt-3 font-sans text-[13px] text-bk-muted">
                    No room code for this event: show up and check in at the venue.
                  </p>
                </div>
                <div className="mt-4">
                  <CheckInPanel tournamentId={tournament.id} />
                </div>
              </section>
            ) : tournament.venueType === "hybrid" ? (
              <section className="flex flex-col gap-4">
                {tournament.stages
                  .filter((s) => s.venueType === "lan")
                  .map((s) => (
                    <div key={s.id}>
                      <div className="border border-bk-border bg-bk-surface p-5">
                        <Eyebrow>{s.name} · LAN</Eyebrow>
                        <p className="mt-2 font-sans font-bold text-[18px] text-bk-heading break-words">{s.venueName}</p>
                        <p className="font-sans text-[14px] text-bk-body break-words">
                          {[s.venueAddress, s.venueCity].filter(Boolean).join(", ")}
                        </p>
                        <p className="mt-3 font-sans text-[13px] text-bk-muted">Only entries that advance to this stage play it, in person.</p>
                      </div>
                      <div className="mt-3">
                        <CheckInPanel tournamentId={tournament.id} stageId={s.id} title={`${s.name} check-in`} />
                      </div>
                    </div>
                  ))}
                {hasMatchRooms ? (
                  <MatchRoomsPanel tournamentId={tournament.id} />
                ) : (
                  <RoomReveal stages={tournament.stages.filter((s) => s.venueType !== "lan")} />
                )}
              </section>
            ) : (
              hasMatchRooms ? (
                <MatchRoomsPanel tournamentId={tournament.id} />
              ) : (
                <RoomReveal stages={tournament.stages} />
              )
            )}

            {tournament.rules.length > 0 && (
              <section aria-labelledby="rules-h">
                <SectionHeading>
                  <span id="rules-h">Rules &amp; conduct</span>
                </SectionHeading>
                <ul className="mt-5 flex flex-col gap-4">
                  {tournament.rules.map((rule) => (
                    <RuleCard
                      key={rule.id}
                      title={rule.title}
                      description={rule.description}
                      action={rule.action}
                      penaltyPoints={rule.penaltyPoints}
                      stageName={rule.appliesToStage?.name ?? null}
                    />
                  ))}
                </ul>
              </section>
            )}

            {matchResults.scoring && matchResults.hasResults && (matchResults.scopes.length > 0 || matchResults.overall) ? (
              <section aria-labelledby="results-h">
                <SectionHeading>
                  <span id="results-h">Results</span>
                </SectionHeading>
                <div className="mt-4">
                  <ResultsTable view={matchResults} />
                </div>
              </section>
            ) : (
              <Standings standings={standings} />
            )}

            <TopFraggers tournamentId={full.id} />

            <div className="flex flex-wrap items-center justify-between gap-4">
              <VoteWidget tournamentId={tournament.id} />
              <FlagButton tournamentId={tournament.id} />
            </div>
          </div>

          <aside className="min-w-0 flex flex-col gap-6 lg:self-start">
            {tournament.entryType === "paid" && (
              <RefundPolicyNote
                policy={tournament.refundPolicy as RefundPolicyKey}
                cutoffHours={tournament.refundCutoffHours}
                payWindowMinutes={tournament.waitlistEnabled ? tournament.payWindowMinutes : undefined}
              />
            )}
            <PrizeDistribution tiers={tournament.prizeTiers} currency={prizeCurrency} />
            <PrizeAwardsList awards={tournament.prizeAwards} currency={prizeCurrency} winnerNames={winnerNames} />
            {tournament.prizePoolAmount != null && Number(tournament.prizePoolAmount) > 0 && (featureFlags.tournamentLock || tournament.lockEnforced) && (
              <p className="font-sans text-[11px] text-bk-muted -mt-3">
                The prize pool and its split are locked once players register — the organizer can only change them with admin approval.
              </p>
            )}
            <OrganizerCard
              id={tournament.organizer.id}
              name={tournament.organizer.orgName}
              avatarUrl={tournament.organizer.user.avatarUrl ?? null}
              verified={tournament.organizerVerified}
              eventsHosted={eventsHosted}
            />
            <AdSlot placement="tournament_detail" />
          </aside>
        </div>
      </main>
    </>
  );
}
