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

const PILL = "inline-flex items-center rounded-full border border-white/25 bg-white/15 backdrop-blur-md px-3 py-1 font-sans text-[12px] font-semibold capitalize";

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

  // Text sits on the picture, so it stays light in both themes.
  return (
    <Link
      href={`/tournaments/${t.slug}`}
      className="group relative flex h-full min-h-[440px] flex-col justify-end overflow-hidden rounded-[18px] border border-bk-border bg-[#16130b] text-white transition duration-300 hover:border-bk-gold-from hover:shadow-2xl motion-safe:hover:-translate-y-1 motion-safe:hover:scale-[1.02]"
    >
      <div aria-hidden className="absolute inset-0 scale-125 blur-xl opacity-60">
        <BannerImage src={t.bannerUrl} className="w-full h-full" />
      </div>
      <div className="absolute inset-x-0 top-0 h-[210px] flex items-center pt-10 transition-transform duration-500 motion-safe:group-hover:scale-105">
        <BannerImage src={t.bannerUrl} className="w-full aspect-video max-h-full !object-contain" />
      </div>

      <div className="absolute inset-x-3.5 top-3.5 flex justify-end">
        {status && <span className={`rounded-full px-3 py-1 font-sans text-[12px] font-bold ${status.color}`}>{status.label}</span>}
      </div>

      <div className="relative mt-[190px] bg-gradient-to-b from-transparent via-black/85 to-black/95 p-4 pt-10">
        {t.competitiveTier && <TierBadge tier={t.competitiveTier} />}
        <h3 className="font-sans font-bold text-[18px] leading-snug break-words">{t.name}</h3>
        <p className="font-mono text-[12px] text-white/80 mt-1">{t.startAt ? <LocalDate iso={new Date(t.startAt).toISOString()} /> : "TBA"}</p>
        {prize && (
          <p className="mt-3">
            <span className="block font-sans text-[11px] text-white/80">Prize pool</span>
            <span className="font-mono font-bold text-[22px] leading-tight text-[#f4c842]">{prize}</span>
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {pills.map((p) => (
            <span key={p} className={PILL}>{p}</span>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between border-t border-white/20 pt-2.5 font-sans text-[13px]">
          <span className="text-white/80">Entry fee</span>
          <span className="font-bold text-[15px]">{t.entryType === "paid" && t.entryFeeAmount ? fee : "Free"}</span>
        </div>
      </div>
    </Link>
  );
}
