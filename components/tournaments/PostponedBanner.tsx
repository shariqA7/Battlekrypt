import LocalDate from "@/components/ui/LocalDate";
import { getPostponementNotice } from "@/lib/services/postpone";

// Shown on the public tournament page after a postponement: the old time, the new one, and the reason.
export default async function PostponedBanner({ tournamentId, startAt }: { tournamentId: string; startAt: Date | null }) {
  const n = await getPostponementNotice(tournamentId, startAt);
  if (!n) return null;
  return (
    <div role="status" className="border border-bk-amber/60 bg-bk-amber/[0.08] px-4 py-3">
      <p className="font-sans font-bold text-[13px] uppercase tracking-[0.8px] text-bk-amber">Postponed</p>
      <p className="font-sans text-[14px] text-bk-heading mt-1">
        Was <LocalDate iso={n.fromStartAt} format="long" />, now <LocalDate iso={n.toStartAt} format="long" />.
      </p>
      <p className="font-sans text-[13px] text-bk-muted mt-0.5 break-words">{n.reason}</p>
    </div>
  );
}
