import Link from "next/link";
import LocalDate from "@/components/ui/LocalDate";
import { Panel } from "@/components/ui/Panel";
import { roomsNeedingDetails } from "@/lib/services/match-room-organizer";

// A short list on the organizer dashboard: rooms that still need an ID and password, the ones whose
// reveal time has already passed first, so nothing is forgotten until players are waiting.
export default async function RoomsNeedDetails({ organizerId }: { organizerId: string }) {
  const rows = await roomsNeedingDetails(organizerId);
  if (rows.length === 0) return null;
  const overdue = rows.filter((r) => r.phase === "awaiting").length;

  return (
    <Panel className="p-4 mb-6">
      <p className="font-sans font-bold text-[14px] text-bk-heading">
        Rooms that still need an ID and password{overdue > 0 && <span className="text-bk-live"> · {overdue} overdue</span>}
      </p>
      <ul className="mt-2 flex flex-col gap-1">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-3 font-sans text-[13px]">
            <Link href={`/organizer/dashboard/tournaments/${r.tournamentId}`} className="text-bk-gold-light underline break-words min-w-0">
              {r.tournamentName} · {r.name?.trim() || `Room ${r.number}`}
            </Link>
            <span className={r.phase === "awaiting" ? "text-bk-live" : "text-bk-muted"}>
              {r.phase === "awaiting"
                ? "reveal time passed"
                : r.revealAt
                  ? <>reveals <LocalDate iso={r.revealAt} format="long" /></>
                  : <>starts <LocalDate iso={r.startAt} format="long" /> · no reveal time</>}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
