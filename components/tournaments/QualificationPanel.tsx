"use client";

// Organizer: how many teams of each group go through to the next stage, the order that separates teams
// level on points, and closing each group's results. Closing a group takes its top N from the standings and
// advances them to the next stage (if teams level on every tie-break straddle the cut, you choose among them).
// Players see "qualification pending" for a group until you close its results.
import { useCallback, useEffect, useState } from "react";
import { labelForTieBreaker, PUBG_MOBILE_TIE_BREAK_ORDER, TIE_BREAKERS } from "@/lib/qualification";
import type { QualificationSettings } from "@/lib/services/group-qualification";

const labelClass = "block font-sans text-[11px] tracking-[0.8px] uppercase text-bk-muted mb-1";
const inputClass = "bg-bk-bg border border-bk-border text-bk-heading text-[13px] font-sans px-3 h-[38px] w-full";
const btn = "font-sans font-bold text-[12px] tracking-[0.8px] uppercase px-3 min-h-[44px] sm:min-h-[38px] border disabled:opacity-45 disabled:cursor-not-allowed";
const primary = `${btn} bg-bk-primary text-bk-on-primary border-transparent`;
const ghost = `${btn} border-bk-border text-bk-heading hover:border-bk-gold-light`;
const tiny = "font-sans text-[11px] uppercase tracking-[0.8px] border border-bk-border px-2 h-[28px] disabled:opacity-40 hover:border-bk-gold-light";

export default function QualificationPanel({ tournamentId }: { tournamentId: string }) {
  const [data, setData] = useState<QualificationSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [top, setTop] = useState("");
  const [order, setOrder] = useState<string[]>([]);
  // A tie across the cut line: the teams level on every tie-break, and how many of them can go through.
  const [tie, setTie] = useState<{ groupId: string; teams: { registrationId: string; name: string }[]; slots: number } | null>(null);
  const [picked, setPicked] = useState<string[]>([]);

  const base = `/api/organizer/tournaments/${tournamentId}/qualification`;

  const load = useCallback(async () => {
    try {
      const res = await fetch(base, { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) {
        setLoadError(body.error?.message ?? "Couldn't load qualification.");
        return;
      }
      setLoadError(null);
      setData(body);
      setTop(body.target?.advanceTopPerGroup ? String(body.target.advanceTopPerGroup) : "");
      setOrder(body.tieBreakOrder);
    } catch {
      setLoadError("Couldn't load qualification. Check your connection.");
    }
  }, [base]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function call(key: string, url: string, body: unknown, method = "PATCH"): Promise<{ ok: boolean; json: Record<string, unknown> }> {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error?.message ?? "Something went wrong.");
        return { ok: false, json };
      }
      return { ok: true, json };
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    const body: Record<string, unknown> = { tieBreakOrder: order };
    if (data?.target) body.advanceTopPerGroup = top.trim() === "" ? null : Number(top);
    if ((await call("save", base, body)).ok) {
      setNotice("Saved.");
      await load();
    }
  }

  async function finalize(groupId: string, finalized: boolean, resolveTie?: string[]) {
    if (finalized && !resolveTie) {
      const msg = data?.target?.advanceTopPerGroup
        ? `Close this group's results? Its top ${data.target.advanceTopPerGroup} teams go through to ${data.target.name} and players see who qualified.`
        : "Close this group's results? Players will see who qualified from it.";
      if (!window.confirm(msg)) return;
    }
    const r = await call(groupId, `${base}/groups/${groupId}`, { finalized, ...(resolveTie ? { resolveTie } : {}) });
    const err = (r.json as { error?: { code?: string; tie?: { teams: { registrationId: string; name: string }[]; slots: number } } }).error;
    if (!r.ok && err?.code === "tie_at_cut" && err.tie) {
      setTie({ groupId, teams: err.tie.teams, slots: err.tie.slots });
      setPicked([]);
      return;
    }
    if (r.ok) {
      setTie(null);
      const advanced = (r.json as { advanced?: number }).advanced ?? 0;
      setNotice(finalized ? (advanced > 0 ? `Group results closed. ${advanced} team${advanced === 1 ? "" : "s"} advanced.` : "Group results closed.") : "Group results reopened.");
      await load();
    }
  }

  async function promote(groupId: string, registrationId?: string) {
    const r = await call(`promote-${groupId}`, `${base}/groups/${groupId}/promote`, registrationId ? { registrationId } : {}, "POST");
    if (r.ok) {
      setNotice(`${(r.json as { promoted?: { name: string } }).promoted?.name ?? "The next team"} advanced.`);
      await load();
    }
  }

  const move = (i: number, d: -1 | 1) =>
    setOrder((prev) => {
      const next = [...prev];
      const j = i + d;
      if (j < 0 || j >= next.length) return prev;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  if (loadError) return <p className="font-sans text-[12px] text-bk-live mb-6">{loadError}</p>;
  if (!data || data.groups.length === 0 || data.closed) return null;

  const unused = TIE_BREAKERS.filter((t) => !order.includes(t.key));

  return (
    <section aria-labelledby="qual-h" className="mb-8">
      <p id="qual-h" className="font-sans font-bold text-bk-heading text-base mb-1">Qualification</p>
      <p className="font-sans text-[12px] text-bk-muted mb-3">
        Choose how many teams of each group go through, and how ties on points are split. Players see
        &ldquo;qualification pending&rdquo; for a group until you close its results.
      </p>

      {error && <p role="alert" className="font-sans text-[12px] text-bk-live mb-2">{error}</p>}
      {notice && <p role="status" className="font-sans text-[12px] text-bk-teal mb-2">{notice}</p>}

      <div className="border border-bk-border bg-bk-surface p-3 mb-3 grid gap-4 sm:grid-cols-2">
        <div>
          <label className={labelClass} htmlFor="qual-top">
            {data.target ? `Teams from each group that go through to ${data.target.name}` : "Teams from each group that go through"}
          </label>
          <input
            id="qual-top"
            className={inputClass}
            type="number"
            min={1}
            max={50}
            placeholder="e.g. 3"
            disabled={!data.target}
            value={top}
            onChange={(e) => setTop(e.target.value)}
          />
          <p className="font-sans text-[11px] text-bk-muted mt-1">
            {data.target
              ? "Leave empty to advance teams by hand."
              : "Add a restricted stage after the group stage first. Only restricted stages take advanced teams."}
          </p>
        </div>

        <div>
          <p className={labelClass}>If teams are level on points, split them by</p>
          {order.length === 0 ? (
            <p className="font-sans text-[12px] text-bk-muted mb-1">No order set.</p>
          ) : (
            <ol className="flex flex-col gap-1 mb-2">
              {order.map((k, i) => (
                <li key={k} className="flex items-center justify-between gap-2 font-sans text-[13px] text-bk-heading">
                  <span className="min-w-0 break-words">{i + 1}. {labelForTieBreaker(k)}</span>
                  <span className="flex gap-1 shrink-0">
                    <button type="button" className={tiny} disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${labelForTieBreaker(k)} up`}>Up</button>
                    <button type="button" className={tiny} disabled={i === order.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${labelForTieBreaker(k)} down`}>Down</button>
                    <button type="button" className={tiny} onClick={() => setOrder(order.filter((x) => x !== k))} aria-label={`Remove ${labelForTieBreaker(k)}`}>Remove</button>
                  </span>
                </li>
              ))}
            </ol>
          )}
          <div className="flex flex-wrap gap-2">
            {unused.length > 0 && (
              <select
                className="bg-bk-bg border border-bk-border text-bk-muted text-[12px] h-[30px] px-1"
                aria-label="Add a tie-break"
                value=""
                onChange={(e) => e.target.value && setOrder([...order, e.target.value])}
              >
                <option value="">Add a tie-break…</option>
                {unused.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </select>
            )}
            <button type="button" className={tiny} onClick={() => setOrder([...PUBG_MOBILE_TIE_BREAK_ORDER])}>Use PUBG Mobile order</button>
          </div>
          <p className="font-sans text-[11px] text-bk-muted mt-1">
            Teams still level after all of these need a tie-break match you arrange. The platform flags the tie instead of choosing.
          </p>
        </div>

        <div className="sm:col-span-2">
          <button type="button" className={primary} disabled={busy === "save"} onClick={save}>Save</button>
        </div>
      </div>

      <ul className="grid gap-3 sm:grid-cols-2">
        {data.groups.map((g) => (
          <li key={g.id} className="border border-bk-border bg-bk-surface p-3">
            <div className="flex items-baseline justify-between gap-2">
              <p className="font-sans font-bold text-[14px] text-bk-heading">{g.label}</p>
              <p className={`font-sans text-[11px] uppercase tracking-[0.8px] ${g.finalized ? "text-bk-teal" : "text-bk-amber"}`}>
                {g.finalized ? "Results closed" : "Qualification pending"}
              </p>
            </div>
            <p className="font-sans text-[12px] text-bk-muted mt-1">
              {g.teams} teams{data.target ? ` · ${g.qualified} advanced to ${data.target.name}` : ""}
            </p>
            {data.groupsAnnounced ? (
              <div className="flex flex-wrap gap-2 mt-2">
                <button type="button" className={ghost} disabled={busy === g.id} onClick={() => finalize(g.id, !g.finalized)}>
                  {g.finalized ? "Reopen results" : "Close results"}
                </button>
                {g.finalized && g.next.length === 1 && (
                  <button type="button" className={ghost} disabled={busy === `promote-${g.id}`} onClick={() => promote(g.id)}>
                    Promote next: {g.next[0].name}
                  </button>
                )}
                {g.finalized && g.next.length > 1 && (
                  <select
                    className="bg-bk-bg border border-bk-border text-bk-muted text-[12px] h-[38px] px-2"
                    aria-label="Promote one of the teams level for the next place"
                    value=""
                    onChange={(e) => e.target.value && promote(g.id, e.target.value)}
                  >
                    <option value="">Promote next (level): choose…</option>
                    {g.next.map((n) => <option key={n.registrationId} value={n.registrationId}>{n.name}</option>)}
                  </select>
                )}
              </div>
            ) : (
              <p className="font-sans text-[11px] text-bk-muted mt-2">Announce the groups to close their results.</p>
            )}
            {tie?.groupId === g.id && (
              <div className="mt-3 border border-bk-amber/60 p-3">
                <p className="font-sans text-[12px] text-bk-heading">
                  These teams are level on every tie-break, and {tie.slots} of them can go through. Play a tie-break match (add it as a room and enter its result), or choose {tie.slots}.
                </p>
                <ul className="mt-2 flex flex-col gap-1">
                  {tie.teams.map((t) => (
                    <li key={t.registrationId}>
                      <label className="flex items-center gap-2 font-sans text-[13px] text-bk-heading">
                        <input
                          type="checkbox"
                          checked={picked.includes(t.registrationId)}
                          onChange={(e) => setPicked(e.target.checked ? [...picked, t.registrationId] : picked.filter((x) => x !== t.registrationId))}
                        />
                        {t.name}
                      </label>
                    </li>
                  ))}
                </ul>
                <div className="flex gap-2 mt-2">
                  <button type="button" className={primary} disabled={picked.length !== tie.slots || busy === g.id} onClick={() => finalize(g.id, true, picked)}>
                    Advance the {tie.slots} chosen
                  </button>
                  <button type="button" className={ghost} onClick={() => setTie(null)}>Cancel</button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
