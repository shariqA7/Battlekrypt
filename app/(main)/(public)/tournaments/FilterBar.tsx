"use client";

import { useEffect, useState } from "react";
import FilterBar, { type FilterDef } from "@/components/ui/FilterBar";
import { COUNTRIES, REGIONS } from "@/lib/geo-data";

const opts = (pairs: [string, string][]) => pairs.map(([value, label]) => ({ value, label }));

export default function TournamentFilters() {
  const [games, setGames] = useState<{ name: string }[]>([]);

  useEffect(() => {
    fetch("/api/games")
      .then((r) => r.json())
      .then((data) => setGames(data.data ?? []))
      .catch(() => setGames([]));
  }, []);

  const filters: FilterDef[] = [
    { key: "status", label: "Status", options: opts([["open", "Open"], ["closed", "Closed"], ["in_progress", "Live"], ["completed", "Completed"], ["cancelled", "Cancelled"]]) },
    { key: "game", label: "Game", options: games.map((g) => ({ value: g.name, label: g.name })) },
    { key: "region", label: "Region", options: REGIONS.map((r) => ({ value: r.key, label: r.label })) },
    { key: "country", label: "Country", options: Object.entries(COUNTRIES).map(([value, c]) => ({ value, label: c.name })).sort((a, b) => a.label.localeCompare(b.label)) },
    { key: "entryType", label: "Entry", options: opts([["free", "Free"], ["paid", "Paid"]]) },
    { key: "type", label: "Type", options: opts([["tournament", "Tournament"], ["league", "League"], ["scrim", "Scrim"]]) },
    { key: "venueType", label: "Venue", options: opts([["online", "Online"], ["lan", "LAN"], ["hybrid", "Hybrid"]]) },
    { key: "audienceScope", label: "Audience", options: opts([["open", "Everyone"], ["institution", "Students only"]]) },
    { key: "mode", label: "Mode", options: opts([["solo", "Solo"], ["duo", "Duo"], ["squad", "Squad"]]) },
  ];

  return <FilterBar filters={filters} searchPlaceholder="Search tournaments..." />;
}
