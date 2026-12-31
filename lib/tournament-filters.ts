// Reads the public browse filters from the URL (comma-separated = several choices).
// Shared by the page and GET /api/tournaments. Only listed values get through,
// so a hand-edited URL can never ask for drafts.
import { isCountryCode, isRegionKey, type RegionKey } from "@/lib/geo-data";

export const PAGE_SIZE = 12;

export const STATUS_GROUPS = {
  open: ["published", "registration_open"],
  closed: ["registration_closed"],
  in_progress: ["in_progress"],
  completed: ["completed"],
  cancelled: ["cancelled"],
} as const;

export function parseListFilters(get: (key: string) => string | null | undefined) {
  const list = (key: string) => (get(key) ?? "").split(",").filter(Boolean);
  const only = <T extends string>(key: string, allowed: readonly T[]) => {
    const picked = list(key).filter((v): v is T => (allowed as readonly string[]).includes(v));
    return picked.length ? picked : undefined;
  };
  const some = <T,>(a: T[]) => (a.length ? a : undefined);
  const status = list("status").flatMap((s) => (Object.hasOwn(STATUS_GROUPS, s) ? [...STATUS_GROUPS[s as keyof typeof STATUS_GROUPS]] : []));

  return {
    search: get("search") || undefined,
    status: some(status),
    game: some(list("game")),
    type: only("type", ["tournament", "league", "scrim"]),
    mode: only("mode", ["solo", "duo", "squad"]),
    entryType: only("entryType", ["free", "paid"]),
    venueType: only("venueType", ["online", "lan", "hybrid"]),
    audienceScope: only("audienceScope", ["open", "institution"]),
    country: some(list("country").filter((c) => isCountryCode(c))),
    region: some(list("region").filter((r): r is RegionKey => isRegionKey(r))),
  };
}
