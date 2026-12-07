import LocalDate from "@/components/ui/LocalDate";
import { SectionHeading } from "@/components/ui/Panel";
import { getPublicGroups } from "@/lib/services/group-draw";

// Public: the groups and their teams once the organizer has announced them. Before that, only the
// date the organizer promised (if any). Never shows who is in which group early.
export default async function PublishedGroups({ tournamentId }: { tournamentId: string }) {
  const data = await getPublicGroups(tournamentId);
  if (!data) return null;

  if (!data.published) {
    if (!data.announceAt) return null;
    return (
      <p className="font-sans text-[13px] text-bk-muted">
        Groups will be announced on <LocalDate iso={data.announceAt} format="long" />.
      </p>
    );
  }
  if (data.groups.length === 0) return null;

  return (
    <section aria-labelledby="groups-h">
      <SectionHeading>
        <span id="groups-h">Groups</span>
      </SectionHeading>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {data.groups.map((g) => (
          <li key={g.id} className="border border-bk-border bg-bk-surface px-4 py-3">
            <div className="flex items-baseline justify-between gap-3 mb-1">
              <span className="font-sans font-bold text-[14px] text-bk-heading">{g.label}</span>
              <span className="font-mono text-[11px] text-bk-muted">{g.teams.length} teams</span>
            </div>
            <ul className="font-sans text-[13px] text-bk-muted">
              {g.teams.map((name, i) => (
                <li key={`${name}-${i}`} className="break-words">{name}</li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}
