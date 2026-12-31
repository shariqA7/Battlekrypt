import EmptyState, { EmptyIcons } from "@/components/ui/EmptyState";
import { getViewerRegion } from "@/lib/services/viewer-region";
import Link from "next/link";
import { Suspense } from "react";
import { listTournaments } from "@/lib/services/tournaments";
import { prisma } from "@/lib/prisma";
import LiveFilterBar from "./LiveFilterBar";
import { parseListFilters } from "@/lib/tournament-filters";

import AdSlot from "@/components/ui/AdSlot";
// Prefer a livestream-first platform when deep-linking to an organizer's
// stream (spec §10) — Discord/Instagram/etc. aren't "watch this live" links.
const STREAM_PLATFORMS = ["twitch", "youtube"] as const;

export default async function LivePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | undefined }>;
}) {
  const params = await searchParams;
  const organizerId = params.organizerId || undefined;
  const region = await getViewerRegion();
  const filters = parseListFilters((key) => params[key]);
  const filtered = Object.values(filters).some(Boolean);

  const [{ data: tournaments }, organizer] = await Promise.all([
    listTournaments({ ...filters, status: "in_progress", organizerId, limit: 50, viewerCountry: region.showAll ? undefined : region.country }),
    organizerId
      ? prisma.organizerProfile.findUnique({ where: { id: organizerId }, select: { orgName: true } })
      : Promise.resolve(null),
  ]);

  return (
    <main className="bk-glass-page flex-1 px-4 sm:px-6 py-8 sm:py-10 max-w-3xl mx-auto w-full">
      <div className="flex items-center gap-2 mb-6">
        <span className="w-2 h-2 rounded-full bg-bk-live" />
        <h1 className="font-sans font-extrabold text-2xl text-bk-heading">Live now</h1>
      </div>

      <Suspense fallback={null}>
        <LiveFilterBar organizerName={organizer?.orgName} />
      </Suspense>

      {tournaments.length === 0 && filtered ? (
        <EmptyState icon={EmptyIcons.search} title="No live matches found" hint="Try clearing a filter or changing your search." action={{ label: "Clear filters", href: organizerId ? `/live?organizerId=${encodeURIComponent(organizerId)}` : "/live" }} />
      ) : tournaments.length === 0 ? (
        <EmptyState icon={EmptyIcons.bolt} title="Nothing is live right now" hint="Matches show up here while they are being played." action={{ label: "Browse tournaments", href: "/tournaments" }} />
      ) : (
        <div className="flex flex-col gap-2">
          {tournaments.map((t) => {
            const socialLinks = (t.organizer.socialLinks ?? {}) as Record<string, string>;
            const streamUrl = STREAM_PLATFORMS.map((p) => socialLinks[p]).find(Boolean);

            return (
              <div
                key={t.id}
                className="border border-bk-border bg-bk-surface p-4 flex flex-wrap items-center justify-between gap-3 transition hover:border-bk-gold-light motion-safe:hover:-translate-y-0.5"
              >
                <Link href={`/tournaments/${t.slug}`} className="flex-1">
                  <p className="font-sans font-medium text-bk-heading text-sm">{t.name}</p>
                  <span className="mt-2 flex flex-wrap gap-1.5">
                    {[t.game.name, t.organizer.orgName].map((v, i) => (
                      <span key={i} className="rounded-full border border-bk-border px-3 py-1 font-sans text-[12px] text-bk-body">{v}</span>
                    ))}
                  </span>
                </Link>
                <div className="flex items-center gap-3">
                  {streamUrl && (
                    <a
                      href={streamUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-bk-gold-light text-[11px] font-sans uppercase tracking-[0.5px] underline whitespace-nowrap"
                    >
                      Watch stream ↗
                    </a>
                  )}
                  <span className="rounded-full bg-bk-live/15 text-bk-live text-[10px] font-sans uppercase tracking-[0.5px] px-2 py-1 whitespace-nowrap">
                    Live
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <AdSlot placement="browse" />
    </main>
  );
}
