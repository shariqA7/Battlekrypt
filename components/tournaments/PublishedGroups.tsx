import LocalDate from "@/components/ui/LocalDate";
import InitialTile from "@/components/ui/InitialTile";
import { SectionHeading } from "@/components/ui/Panel";
import { getPublicGroups } from "@/lib/services/group-draw";

// Public: the groups and their teams once the organizer has announced them, and who went through to the
// next stage. Before the announcement, only the date the organizer promised (if any): never who is in
// which group early.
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
    <>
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
              <ul className="font-sans text-[13px]">
                {g.teams.map((team, i) => (
                  <li key={`${team.name}-${i}`} className="flex items-baseline justify-between gap-2">
                    <span className={`break-words ${team.eliminated ? "text-bk-faint" : "text-bk-muted"}`}>{team.name}</span>
                    {team.qualified && <span className="font-sans text-[10px] uppercase tracking-[0.8px] text-bk-teal shrink-0">Qualified</span>}
                    {team.eliminated && <span className="font-sans text-[10px] uppercase tracking-[0.8px] text-bk-faint shrink-0">Eliminated</span>}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </section>

      {data.qualification && (
        <section aria-labelledby="qualified-h">
          <SectionHeading>
            <span id="qualified-h">Qualified for {data.qualification.stageName}</span>
          </SectionHeading>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {data.qualification.groups.map((g) => (
              <li key={g.id} className="border border-bk-border bg-bk-surface px-4 py-3">
                <div className="flex items-baseline justify-between gap-3 mb-2">
                  <span className="font-sans font-bold text-[14px] text-bk-heading">{g.label}</span>
                  <span className={`font-sans text-[10px] uppercase tracking-[0.8px] ${g.status === "qualified" ? "text-bk-teal" : "text-bk-amber"}`}>
                    {g.status === "qualified" ? "Qualified" : "Qualification pending"}
                  </span>
                </div>
                <ul className="flex flex-wrap gap-3">
                  {g.qualified.map((team, i) => (
                    <li key={`${team.name}-${i}`} className="flex items-center gap-2 min-w-0">
                      <InitialTile name={team.name} kind="club" size={32} src={team.logoUrl} />
                      <span className="font-sans text-[13px] text-bk-heading break-words">{team.name}</span>
                    </li>
                  ))}
                  {Array.from({ length: g.placeholders }, (_, i) => (
                    <li key={`open-${i}`} className="flex items-center gap-2" aria-label="Place not decided yet">
                      <InitialTile name="?" kind="club" size={32} />
                      <span className="font-sans text-[13px] text-bk-faint">TBD</span>
                    </li>
                  ))}
                </ul>
                {g.status === "pending" && g.qualified.length === 0 && g.placeholders === 0 && (
                  <p className="font-sans text-[12px] text-bk-muted">Results are not final yet.</p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
