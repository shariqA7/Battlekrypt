import { SectionHeading } from "@/components/ui/Panel";
import TeamBadge from "@/components/tournaments/TeamBadge";
import { getFraggers } from "@/lib/services/fraggers";
import { ordinal } from "@/lib/scoring";

// Public: the players with the most kills, once the organizer has chosen to show them (after a group's results
// are closed, or after the tournament or session ends). Nothing is shown before then.
export default async function TopFraggers({ tournamentId }: { tournamentId: string }) {
  const data = await getFraggers(tournamentId, { forPublic: true });
  if (data.lists.length === 0) return null;
  return (
    <section aria-labelledby="fraggers-h">
      <SectionHeading>
        <span id="fraggers-h">Top fraggers</span>
      </SectionHeading>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {data.lists.map((l) => (
          <div key={l.groupId ?? "all"} className="border border-bk-border bg-bk-surface px-4 py-3">
            {data.lists.length > 1 && <p className="font-sans font-bold text-[13px] text-bk-heading mb-2">{l.label.replace("Top fraggers · ", "")}</p>}
            <div className="overflow-x-auto">
              <table className="w-full border-collapse font-sans text-[13px]">
                <thead>
                  <tr className="text-bk-muted text-[11px] uppercase tracking-[0.8px]">
                    <th className="text-left py-1 pr-2 w-[44px]">Rank</th>
                    <th className="text-left py-1 pr-2">Player</th>
                    <th className="text-right py-1 pl-2 w-[56px]">Kills</th>
                    <th className="text-right py-1 pl-2 w-[64px]">Matches</th>
                  </tr>
                </thead>
                <tbody>
                  {l.fraggers.map((f, i) => (
                    <tr key={`${f.name}-${i}`} className="border-t border-bk-border">
                      <td className="py-1.5 pr-2 font-mono text-bk-muted">{ordinal(f.rank)}</td>
                      <td className="py-1.5 pr-2 min-w-0">
                        <span className="block font-bold text-bk-heading break-words">{f.name}</span>
                        <TeamBadge name={f.teamName} logoUrl={f.logoUrl} kind={f.kind} size={20} />
                      </td>
                      <td className="py-1.5 pl-2 text-right font-mono text-bk-gold-light">{f.kills}</td>
                      <td className="py-1.5 pl-2 text-right font-mono text-bk-muted">{f.matches}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
