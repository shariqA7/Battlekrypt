"use client";

// The organizer's results screen: the points system, then for each group a grid to enter every team's placement
// and kills for each match, with the points worked out as they type. A match is a room from the Rooms section
// above (its map and time are set there); a team left blank didn't play it. The public table updates as soon as
// a match is saved. "Publish" copies the final rank and points onto the entries.
import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import { Panel } from "@/components/ui/Panel";
import ResultsTable from "@/components/tournaments/ResultsTable";
import ResultImportPanel from "@/components/import/ResultImportPanel";
import { toast } from "@/lib/toast";
import { SCORING_LIMITS, ordinal, parseScoring, scoreRow, validateMatchRows, type Scoring } from "@/lib/scoring";
import type { ResultsView } from "@/lib/services/match-results";

const inputClass = "bg-bk-bg border border-bk-border text-bk-heading text-[13px] font-sans px-2 h-[44px] sm:h-[36px] w-full min-w-0";
const btn = "font-sans font-bold text-[12px] tracking-[0.8px] uppercase px-3 min-h-[44px] sm:min-h-[38px] border disabled:opacity-45 disabled:cursor-not-allowed";
const primary = `${btn} bg-bk-primary text-bk-on-primary border-transparent`;
const ghost = `${btn} border-bk-border text-bk-heading hover:border-bk-gold-light`;
const labelClass = "block font-sans text-[11px] tracking-[0.8px] uppercase text-bk-muted mb-1";

type Draft = Record<string, { p: string; k: string }>;
// Per-player kills being typed: registration -> player -> kills ("" = didn't join).
type PlayerDraft = Record<string, Record<string, string>>;

export default function ResultsPanel({
  tournamentId, gameName, scoring, source, note, hasGamePreset, view, teams, groups, playerKills, editable,
}: {
  tournamentId: string;
  gameName: string;
  scoring: Scoring | null;
  source: "tournament" | "game" | "none";
  note: string | null;
  hasGamePreset: boolean;
  view: ResultsView;
  teams: { registrationId: string; name: string; roomId: string | null; players?: { playerId: string; name: string; inGameName: string | null }[] }[];
  groups: { id: string; label: string; closed: boolean }[];
  /** matchRoomId -> playerId -> kills, for matches whose players' kills were entered */
  playerKills?: Record<string, Record<string, number>>;
  editable: boolean;
}) {
  const router = useRouter();
  const [roomId, setRoomId] = useState<string | null>(groups[0]?.id ?? null);
  const scope = view.scopes.find((s) => s.roomId === roomId) ?? null;
  const matches = scope?.matches ?? [];
  const [matchId, setMatchId] = useState<string | null>(null);
  // Open on the first match that has no results yet, else the last one.
  const current = matches.find((m) => m.id === matchId) ?? matches.find((m) => m.resultCount === 0) ?? matches[matches.length - 1] ?? null;
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [pDrafts, setPDrafts] = useState<Record<string, PlayerDraft>>({});
  const [openPlayers, setOpenPlayers] = useState<Record<string, boolean>>({});
  const groupClosed = groups.find((g) => g.id === roomId)?.closed ?? false;
  const canEdit = editable && !groupClosed;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const roomTeams = teams.filter((t) => (roomId ? t.roomId === roomId : true)).sort((a, b) => a.name.localeCompare(b.name));

  async function call(key: string, url: string, method: string, body?: unknown): Promise<{ ok: boolean; json: Record<string, unknown> }> {
    setBusy(key);
    setError(null);
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError((json as { error?: { message?: string } })?.error?.message ?? "Couldn't save that.");
        return { ok: false, json };
      }
      return { ok: true, json };
    } catch {
      setError("Couldn't reach the server. Try again.");
      return { ok: false, json: {} };
    } finally {
      setBusy(null);
    }
  }

  // ---- points system
  const [editingScoring, setEditingScoring] = useState(false);
  const [places, setPlaces] = useState(scoring?.placement.join(", ") ?? "");
  const [kill, setKill] = useState(String(scoring?.killPoints ?? 1));
  async function saveScoring() {
    const parsed = parseScoring({ placement: places.split(/[\s,;]+/).filter(Boolean), killPoints: kill });
    if (!parsed.ok) return setError(parsed.message);
    const r = await call("scoring", `/api/organizer/tournaments/${tournamentId}/scoring`, "PUT", parsed.value);
    if (r.ok) { toast("Points system saved. Every result was re-scored.", "success", 4500); setEditingScoring(false); router.refresh(); }
  }
  async function resetScoring() {
    const r = await call("scoring", `/api/organizer/tournaments/${tournamentId}/scoring`, "DELETE");
    if (r.ok) { toast("Back to the game's official points system.", "success", 4000); setEditingScoring(false); router.refresh(); }
  }

  // ---- match grid
  const draftFor = (m: { id: string; number: number }): Draft => {
    if (drafts[m.id]) return drafts[m.id];
    const out: Draft = {};
    for (const t of roomTeams) {
      const cell = scope?.rows.find((r) => r.registrationId === t.registrationId)?.matches[m.number];
      out[t.registrationId] = { p: cell ? String(cell.placement) : "", k: cell ? String(cell.kills) : "" };
    }
    return out;
  };
  const setCell = (m: { id: string; number: number }, regId: string, patch: Partial<{ p: string; k: string }>) =>
    setDrafts((d) => ({ ...d, [m.id]: { ...draftFor(m), [regId]: { ...draftFor(m)[regId], ...patch } } }));

  // Players' kills: what was typed, else what is saved. Blank = the player didn't join this match.
  const playersDraft = (m: { id: string }, t: { registrationId: string; players?: { playerId: string }[] }): Record<string, string> => {
    const typed = pDrafts[m.id]?.[t.registrationId];
    if (typed) return typed;
    const saved = playerKills?.[m.id] ?? {};
    const out: Record<string, string> = {};
    for (const p of t.players ?? []) if (saved[p.playerId] !== undefined) out[p.playerId] = String(saved[p.playerId]);
    return out;
  };
  const setPlayerKills = (m: { id: string }, t: { registrationId: string; players?: { playerId: string }[] }, playerId: string, value: string) =>
    setPDrafts((d) => ({ ...d, [m.id]: { ...(d[m.id] ?? {}), [t.registrationId]: { ...playersDraft(m, t), [playerId]: value } } }));
  // With players' kills entered, the team's kills are their sum.
  const playerSum = (m: { id: string }, t: { registrationId: string; players?: { playerId: string }[] }): number | null => {
    const vals = Object.values(playersDraft(m, t)).filter((v) => v.trim() !== "");
    return vals.length > 0 ? vals.reduce((n, v) => n + (Number(v) || 0), 0) : null;
  };

  const rowsFor = (m: { id: string; number: number }) => {
    const d = draftFor(m);
    return roomTeams
      .map((t) => {
        const sum = playerSum(m, t);
        const typedKills = d[t.registrationId]?.k.trim() ?? "";
        const players = Object.entries(playersDraft(m, t))
          .filter(([, v]) => v.trim() !== "")
          .map(([playerId, v]) => ({ playerId, kills: Number(v) }));
        return {
          registrationId: t.registrationId,
          placement: d[t.registrationId]?.p.trim() === "" ? null : Number(d[t.registrationId]?.p),
          kills: sum !== null ? sum : typedKills === "" ? 0 : Number(typedKills),
          hasKills: sum !== null || typedKills !== "",
          players,
        };
      })
      .filter((r) => r.placement !== null || r.hasKills);
  };
  const problemFor = (m: { id: string; number: number }): string | null => {
    const rows = rowsFor(m);
    if (rows.some((r) => r.placement === null)) return "A team with kills needs a placement too.";
    return validateMatchRows(rows.map((r) => ({ registrationId: r.registrationId, placement: r.placement, kills: r.kills })), roomTeams.length);
  };
  const duplicates = (m: { id: string; number: number }) => {
    const seen = new Map<string, number>();
    for (const r of rowsFor(m)) if (r.placement !== null) seen.set(String(r.placement), (seen.get(String(r.placement)) ?? 0) + 1);
    return new Set([...seen].filter(([, n]) => n > 1).map(([p]) => p));
  };

  async function saveMatch(m: { id: string; number: number }) {
    const problem = problemFor(m);
    if (problem) return setError(problem);
    const rows = rowsFor(m).map((r) => ({ registrationId: r.registrationId, placement: r.placement, kills: r.kills, players: r.players }));
    const r = await call(`save-${m.id}`, `/api/organizer/match-rooms/${m.id}/results`, "PUT", { rows });
    if (r.ok) {
      toast(`Match ${m.number} saved. Its room details were deleted.`, "success", 4500);
      setDrafts((d) => { const { [m.id]: _gone, ...rest } = d; void _gone; return rest; });
      setPDrafts((d) => { const { [m.id]: _gone, ...rest } = d; void _gone; return rest; });
      router.refresh();
    }
  }
  async function publish() {
    if (!window.confirm("Publish the final standings? Each team's rank and points are saved on its entry, which prizes and ratings use.")) return;
    const r = await call("publish", `/api/organizer/tournaments/${tournamentId}/results/publish`, "POST");
    if (r.ok) { toast("Final results published.", "success", 4500); router.refresh(); }
  }

  return (
    <Panel as="section" className="mt-10 p-4">
      <p className="font-sans font-medium text-bk-heading text-sm">Results</p>

      {/* points system */}
      <div className="mt-3 border border-bk-border bg-bk-bg p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-sans text-[11px] uppercase tracking-[0.8px] text-bk-muted">Points system</span>
          <span className="font-sans text-[11px] text-bk-muted">{source === "tournament" ? "Your own table" : source === "game" ? `Official ${gameName} table` : "Not set"}</span>
        </div>
        {scoring && !editingScoring ? (
          <p className="font-sans text-[13px] text-bk-heading mt-1">
            {scoring.placement.map((p, i) => `${ordinal(i + 1)} ${p}`).join(" · ")}{" "}
            <span className="text-bk-muted">· then 0 · {scoring.killPoints} per kill</span>
          </p>
        ) : !scoring && !editingScoring ? (
          <p className="font-sans text-[13px] text-bk-body mt-1">{gameName} has no points table yet. Set one to score the matches.</p>
        ) : null}
        {source === "game" && note && !editingScoring && <p className="font-sans text-[11px] text-bk-muted mt-1">{note}</p>}
        {editingScoring && (
          <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_140px]">
            <div>
              <label className={labelClass} htmlFor="res-places">Points for 1st, 2nd, 3rd... (comma separated)</label>
              <input id="res-places" value={places} onChange={(e) => setPlaces(e.target.value)} className={inputClass} placeholder="10, 6, 5, 4, 3, 2, 1, 1" />
            </div>
            <div>
              <label className={labelClass} htmlFor="res-kill">Points per kill</label>
              <input id="res-kill" type="number" inputMode="numeric" min={0} max={SCORING_LIMITS.maxPoints} value={kill} onChange={(e) => setKill(e.target.value)} className={inputClass} />
            </div>
          </div>
        )}
        {editable && (
          <div className="flex flex-wrap gap-2 mt-3">
            {editingScoring ? (
              <>
                <button type="button" className={primary} disabled={busy === "scoring"} onClick={saveScoring}>{busy === "scoring" ? "Saving..." : "Save points system"}</button>
                <button type="button" className={ghost} onClick={() => setEditingScoring(false)}>Cancel</button>
              </>
            ) : (
              <button type="button" className={ghost} onClick={() => { setPlaces(scoring?.placement.join(", ") ?? ""); setKill(String(scoring?.killPoints ?? 1)); setEditingScoring(true); }}>
                {scoring ? "Change points system" : "Set points system"}
              </button>
            )}
            {source === "tournament" && hasGamePreset && !editingScoring && (
              <button type="button" className={ghost} disabled={busy === "scoring"} onClick={resetScoring}>Use the official table</button>
            )}
          </div>
        )}
      </div>

      {error && <p className="text-bk-live text-[12px] font-sans mt-3" role="alert">{error}</p>}

      {scoring && (
        <>
          {/* group chips */}
          {groups.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-4" role="tablist" aria-label="Group">
              {groups.map((r) => (
                <button key={r.id} type="button" role="tab" aria-selected={r.id === roomId} onClick={() => { setRoomId(r.id); setMatchId(null); }}
                  className={`px-3 min-h-[40px] font-sans font-bold text-[12px] tracking-[0.8px] uppercase border ${r.id === roomId ? "border-bk-gold-light bg-bk-gold-from/10 text-bk-heading" : "border-bk-border text-bk-muted hover:border-bk-gold-light/60"}`}>
                  {r.label}
                </button>
              ))}
            </div>
          )}

          {/* match tabs */}
          <div className="flex flex-wrap items-center gap-2 mt-4" role="tablist" aria-label="Match">
            {matches.map((m) => (
              <button key={m.id} type="button" role="tab" aria-selected={m.id === current?.id} onClick={() => setMatchId(m.id)}
                className={`px-3 min-h-[40px] font-sans text-[12px] border ${m.id === current?.id ? "border-bk-gold-light bg-bk-gold-from/10 text-bk-heading font-bold" : "border-bk-border text-bk-muted hover:border-bk-gold-light/60"}`}>
                Match {m.number}{m.mapName ? ` · ${m.mapName}` : ""}{m.resultCount > 0 ? "" : " (empty)"}
              </button>
            ))}
          </div>
          {matches.length === 0 && (
            <p className="font-sans text-[12px] text-bk-muted mt-3">
              No matches yet. Add a room for each match in the Rooms section above, then enter its results here.
            </p>
          )}
          {groupClosed && (
            <p className="font-sans text-[12px] text-bk-amber mt-3">This group&apos;s results are closed. Reopen them under Qualification to change a result.</p>
          )}
          {roomTeams.length === 0 && <p className="font-sans text-[12px] text-bk-muted mt-3">No approved teams in {groups.find((r) => r.id === roomId)?.label ?? "this tournament"} yet.</p>}

          {current && roomTeams.length > 0 && (() => {
            const m = current;
            const d = draftFor(m);
            const dups = duplicates(m);
            const problem = problemFor(m);
            return (
              <div className="mt-3">
                <div className="overflow-x-auto border border-bk-border">
                  <table className="w-full border-collapse font-sans text-[13px]">
                    <thead>
                      <tr className="bg-bk-surface text-bk-muted text-[11px] uppercase tracking-[0.8px]">
                        <th className="text-left px-3 py-2 min-w-[150px]">Team</th>
                        <th className="px-2 py-2 w-[96px]">Placement</th>
                        <th className="px-2 py-2 w-[84px]">Kills</th>
                        <th className="px-2 py-2 w-[80px] text-right">Points</th>
                      </tr>
                    </thead>
                    <tbody>
                      {roomTeams.map((t) => {
                        const cell = d[t.registrationId] ?? { p: "", k: "" };
                        const sum = playerSum(m, t);
                        const killsShown = sum !== null ? String(sum) : cell.k;
                        const pNum = cell.p.trim() === "" ? null : Number(cell.p);
                        const pts = pNum !== null && Number.isInteger(pNum) && pNum >= 1 ? scoreRow(scoring, { placement: pNum, kills: Number(killsShown) || 0 }).total : null;
                        const players = t.players ?? [];
                        const pOpen = !!openPlayers[`${m.id}:${t.registrationId}`];
                        const pd = playersDraft(m, t);
                        const dup = pNum !== null && dups.has(String(pNum));
                        return (
                          <Fragment key={t.registrationId}>
                          <tr className="border-t border-bk-border">
                            <td className="px-3 py-1.5 text-bk-heading">
                              {t.name}
                              {players.length > 0 && (
                                <button
                                  type="button"
                                  className="ml-2 font-sans text-[11px] text-bk-gold-light underline"
                                  aria-expanded={pOpen}
                                  onClick={() => setOpenPlayers((o) => ({ ...o, [`${m.id}:${t.registrationId}`]: !pOpen }))}
                                >
                                  {pOpen ? "Hide players" : sum !== null ? `Players (${Object.values(pd).filter((v) => v.trim() !== "").length} joined)` : "Players"}
                                </button>
                              )}
                            </td>
                            <td className="px-2 py-1.5">
                              <input aria-label={`${t.name} placement`} type="number" inputMode="numeric" min={1} value={cell.p} disabled={!canEdit}
                                onChange={(e) => setCell(m, t.registrationId, { p: e.target.value })}
                                className={`${inputClass} text-center ${dup ? "border-bk-live" : ""}`} />
                            </td>
                            <td className="px-2 py-1.5">
                              <input aria-label={`${t.name} kills`} type="number" inputMode="numeric" min={0} max={SCORING_LIMITS.maxKills} value={killsShown} disabled={!canEdit || sum !== null}
                                title={sum !== null ? "The sum of the players' kills" : undefined}
                                onChange={(e) => setCell(m, t.registrationId, { k: e.target.value })} className={`${inputClass} text-center`} />
                            </td>
                            <td className="px-2 py-1.5 text-right font-mono text-bk-heading">{pts ?? "–"}</td>
                          </tr>
                          {pOpen && (
                            <tr className="bg-bk-surface/40">
                              <td colSpan={4} className="px-3 py-2">
                                <p className="font-sans text-[11px] text-bk-muted mb-1">Kills per player. Leave a player blank if they didn&apos;t join this match. The team&apos;s kills become the total.</p>
                                <ul className="grid gap-2 sm:grid-cols-2">
                                  {players.map((p) => (
                                    <li key={p.playerId} className="flex items-center gap-2">
                                      <span className="min-w-0 flex-1 font-sans text-[13px] text-bk-heading break-words">
                                        {p.inGameName ?? p.name}
                                        {p.inGameName && p.inGameName !== p.name && <span className="text-bk-muted"> ({p.name})</span>}
                                      </span>
                                      <input
                                        aria-label={`${p.inGameName ?? p.name} kills`}
                                        type="number" inputMode="numeric" min={0} max={99}
                                        value={pd[p.playerId] ?? ""}
                                        disabled={!canEdit}
                                        onChange={(e) => setPlayerKills(m, t, p.playerId, e.target.value)}
                                        className={`${inputClass} !w-[84px] text-center`}
                                      />
                                    </li>
                                  ))}
                                </ul>
                              </td>
                            </tr>
                          )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {dups.size > 0 && <p className="font-sans text-[12px] text-bk-live mt-2" role="status">Placement {[...dups].join(", ")} is used twice. Each placement can be used once per match.</p>}
                <p className="font-sans text-[11px] text-bk-muted mt-2">A team left blank didn&apos;t play this match and scores 0. Saving finishes the match and deletes its room ID and password.</p>
                {canEdit && (
                  <div className="flex flex-wrap gap-2 mt-3">
                    <button type="button" className={primary} disabled={!!problem && rowsFor(m).length > 0 || busy === `save-${m.id}`} onClick={() => saveMatch(m)}>
                      {busy === `save-${m.id}` ? "Saving..." : `Save Match ${m.number}`}
                    </button>
                  </div>
                )}
                {problem && rowsFor(m).length > 0 && <p className="font-sans text-[12px] text-bk-muted mt-2">{problem}</p>}
                {canEdit && (
                  <div className="mt-3">
                    <ResultImportPanel key={m.id} matchRoomId={m.id} matchNumber={m.number} onApplied={() => router.refresh()} />
                  </div>
                )}
              </div>
            );
          })()}

          {/* the table as players see it */}
          {view.hasResults && (
            <div className="mt-6">
              <p className="font-sans text-[11px] uppercase tracking-[0.8px] text-bk-muted mb-2">Standings as players see them</p>
              <ResultsTable view={{ ...view, scopes: view.scopes.map((s) => ({ ...s, matches: s.matches.filter((x) => x.resultCount > 0) })).filter((s) => s.matches.length > 0) }} />
            </div>
          )}

          {editable && (
            <div className="mt-6 border-t border-bk-border pt-4">
              <p className="font-sans text-[13px] text-bk-heading font-bold">Final results</p>
              <p className="font-sans text-[12px] text-bk-muted mt-1">
                When every match is in, publish: each team&apos;s final rank and total points are saved on its entry, which prizes and ratings use.
                {groups.length > 1 ? " With several groups, all teams are ranked together on their total points." : ""}
              </p>
              <p className={`font-sans text-[12px] mt-1 ${view.published ? "text-bk-teal" : "text-bk-muted"}`}>{view.published ? "Published. Saving a changed result asks you to publish again." : view.hasResults ? "Not published yet." : "No results yet."}</p>
              <button type="button" className={`${primary} mt-3`} disabled={!view.hasResults || busy === "publish"} onClick={publish}>
                {busy === "publish" ? "Publishing..." : view.published ? "Publish again" : "Publish final results"}
              </button>
            </div>
          )}
        </>
      )}
    </Panel>
  );
}
