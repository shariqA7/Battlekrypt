"use client";

// The shared filter and search, plus the "one organizer only" note that comes from a direct link.
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import FilterBar, { type FilterDef } from "@/components/ui/FilterBar";

const opts = (pairs: [string, string][]) => pairs.map(([value, label]) => ({ value, label }));

export default function LiveFilterBar({ organizerName }: { organizerName?: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const [games, setGames] = useState<{ name: string }[]>([]);

  useEffect(() => {
    fetch("/api/games")
      .then((r) => r.json())
      .then((data) => setGames(data.data ?? []))
      .catch(() => setGames([]));
  }, []);

  const filters: FilterDef[] = [
    { key: "game", label: "Game", options: games.map((g) => ({ value: g.name, label: g.name })) },
    { key: "type", label: "Type", options: opts([["tournament", "Tournament"], ["league", "League"], ["scrim", "Scrim"]]) },
    { key: "mode", label: "Mode", options: opts([["solo", "Solo"], ["duo", "Duo"], ["squad", "Squad"]]) },
    { key: "entryType", label: "Entry", options: opts([["free", "Free"], ["paid", "Paid"]]) },
    { key: "venueType", label: "Venue", options: opts([["online", "Online"], ["lan", "LAN"], ["hybrid", "Hybrid"]]) },
  ];

  function showEveryone() {
    const next = new URLSearchParams(params.toString());
    next.delete("organizerId");
    router.push(next.size ? `/live?${next}` : "/live");
  }

  return (
    <>
      {params.get("organizerId") && (
        <p className="bk-glass mb-3 inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 font-sans text-[12px] text-bk-body">
          {organizerName ?? "This organizer"} only
          <button type="button" onClick={showEveryone} className="text-bk-muted underline">Clear</button>
        </p>
      )}
      <FilterBar filters={filters} searchPlaceholder="Search live matches..." />
    </>
  );
}
