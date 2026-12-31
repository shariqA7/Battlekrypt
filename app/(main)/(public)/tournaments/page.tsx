import EmptyState, { EmptyIcons } from "@/components/ui/EmptyState";
import { getViewerRegion } from "@/lib/services/viewer-region";
import { listTournaments } from "@/lib/services/tournaments";
import { Suspense } from "react";
import { PAGE_SIZE, parseListFilters } from "@/lib/tournament-filters";
import { toCard } from "@/lib/tournament-card";
import TournamentList from "./TournamentList";
import FilterBar from "./FilterBar";

import AdSlot from "@/components/ui/AdSlot";
import { SectionHeading } from "@/components/ui/Panel";
export default async function TournamentsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | undefined }>;
}) {
  const params = await searchParams;
  const region = await getViewerRegion();
  const filters = parseListFilters((key) => params[key]);
  const { data, total } = await listTournaments({
    ...filters,
    viewerCountry: region.showAll ? undefined : region.country,
    limit: PAGE_SIZE,
  });
  const query = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1] && e[0] !== "page" && e[0] !== "limit")).toString();

  return (
    <>
      <main className="flex-1 px-4 sm:px-6 py-8 sm:py-10 max-w-[1280px] mx-auto w-full">
        <SectionHeading className="mb-6">Tournaments</SectionHeading>

        <Suspense fallback={null}>
          <FilterBar />
        </Suspense>

        {data.length === 0 ? (
          <EmptyState icon={EmptyIcons.search} title="No tournaments match" hint="Try clearing a filter, or check back once organizers publish more." action={{ label: "Clear filters", href: "/tournaments" }} />
        ) : (
          <TournamentList key={query} initial={data.map(toCard)} total={total} query={query} />
        )}
        <AdSlot placement="browse" />
      </main>
    </>
  );
}
