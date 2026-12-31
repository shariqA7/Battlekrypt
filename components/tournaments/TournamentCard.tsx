import Link from "next/link";
import { formatMoney } from "@/lib/money";
import { countryName } from "@/lib/geo-data";
import { TierBadge } from "@/components/ui/Badge";
import LocalDate from "@/components/ui/LocalDate";
import BannerImage from "@/components/ui/BannerImage";

// One tournament card, shared by the home page and browse. Colour roles follow
// the spec: teal = live/open, amber = waiting, gold/mono = prize money.

type CardTournament = {
  slug: string;
  name: string;
  bannerUrl?: string | null;
  type: string;
  mode: string;
  status: string;
  startAt: Date | string | null;
  registrationCount?: number;
  maxTeams?: number;
  competitiveTier?: string | null;
  entryType: string;
  entryFeeAmount?: unknown;
  entryFeeCurrency?: string | null;
  prizePoolAmount?: unknown;
  prizePoolCurrency?: string | null;
  venueType?: string | null;
  venueCity?: string | null;
  audienceScope?: string | null;
  minAge?: number | null;
  country?: string | null;
  game: { name: string };
};

const STATUS: Record<string, { label: string; color: string } | undefined> = {
  published: { label: "Open", color: "bg-[#0b7a58]" },
  registration_open: { label: "Open", color: "bg-[#0b7a58]" },
  in_progress: { label: "Live", color: "bg-[#0b7a58]" },
  registration_closed: { label: "Closed", color: "bg-[#9a5a00]" },
  completed: { label: "Completed", color: "bg-black/70" },
  cancelled: { label: "Cancelled", color: "bg-[#c62828]" },
};

const PILL = "inline-flex items-center rounded-full border border-bk-border bg-bk-surface px-2.5 py-1 font-sans text-[12px] font-semibold text-bk-body capitalize";

export default function TournamentCard({ t }: { t: CardTournament }) {
  const status = STATUS[t.status];
  const prize = t.prizePoolAmount ? formatMoney(t.prizePoolAmount as never, t.prizePoolCurrency ?? "PKR") : null;
  const fee =
    t.entryType === "paid" && t.entryFeeAmount
      ? formatMoney(t.entryFeeAmount as never, t.entryFeeCurrency ?? "PKR")
      : "Free entry";
  const tags = [
    t.venueType === "lan" ? `LAN${t.venueCity ? ` · ${t.venueCity}` : ""}` : t.venueType === "hybrid" ? "Hybrid" : null,
    t.audienceScope === "institution" ? "Students only" : null,
    t.minAge && t.minAge > 13 ? `${t.minAge}+` : null,
    t.country ? countryName(t.country) : null,
  ].filter(Boolean);

  const pills = [t.game.name, t.type, t.mode, ...tags, t.maxTeams ? `${t.registrationCount ?? 0}/${t.maxTeams} teams` : null].filter(Boolean) as string[];

  // Poster on top, details on a theme surface so both themes stay readable.
  return (
    <Link
      href={`/tournaments/${t.slug}`}
      className="group flex h-full min-w-0 flex-col overflow-hidden rounded-[18px] border border-bk-border bg-bk-surface transition duration-300 hover:border-bk-gold-from hover:shadow-xl motion-safe:hover:-translate-y-1"
    >
      <div className="relative h-48 sm:h-52 overflow-hidden border-b border-bk-border">
        <div aria-hidden className="absolute inset-0 scale-125 blur-xl opacity-40">
          <BannerImage src={t.bannerUrl} className="w-full h-full" />
        </div>
        <BannerImage src={t.bannerUrl} className="relative w-full h-full !object-contain" />
        {status && <span className={`absolute right-3 top-3 rounded-full px-3 py-1 font-sans text-[12px] font-bold text-white ${status.color}`}>{status.label}</span>}
      </div>

      <div className="flex flex-1 flex-col p-4">
        {t.competitiveTier && <TierBadge tier={t.competitiveTier} />}
        <h3 className="font-sans font-bold text-[18px] leading-snug text-bk-heading break-words group-hover:text-bk-gold-light">{t.name}</h3>
        <p className="font-mono text-[12px] text-bk-muted mt-1">{t.startAt ? <LocalDate iso={new Date(t.startAt).toISOString()} /> : "TBA"}</p>
        {prize && (
          <p className="mt-3">
            <span className="block font-sans text-[11px] text-bk-muted">Prize pool</span>
            <span className="font-mono font-bold text-[22px] leading-tight text-bk-gold-light">{prize}</span>
          </p>
        )}
        <div className="my-3 flex flex-wrap gap-1.5">
          {pills.map((p) => (
            <span key={p} className={PILL}>{p}</span>
          ))}
        </div>
        <div className="mt-auto flex items-center justify-between border-t border-bk-border-soft pt-3 font-sans text-[13px]">
          <span className="text-bk-muted">Entry fee</span>
          <span className="font-bold text-[15px] text-bk-heading">{t.entryType === "paid" && t.entryFeeAmount ? fee : "Free"}</span>
        </div>
      </div>
    </Link>
  );
}
