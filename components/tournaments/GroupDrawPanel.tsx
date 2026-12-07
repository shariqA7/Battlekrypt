"use client";

// The organizer's group draw. Teams register into one pool; once the approved teams are known, split
// them into groups here (a random, reproducible draw), move a team by hand if needed, then announce.
// Until it is announced, players can't see which group they are in or open that group's rooms.
import { useCallback, useEffect, useState } from "react";
import { toLocalInput } from "@/components/tournaments/VenuePicker";
import type { DrawGroupView, DrawMember } from "@/lib/services/group-draw";

interface State {
  status: string;
  groupsAnnounceAt: string | null;
  groupDrawnAt: string | null;
  groupDrawSeed: string | null;
  groupsPublishedAt: string | null;
  approved: number;
  pending: number;
  waitlisted: number;
  unassigned: DrawMember[];
  groups: DrawGroupView[];
}

const labelClass = "block font-sans text-[11px] tracking-[0.8px] uppercase text-bk-muted mb-1";
const inputClass = "bg-bk-bg border border-bk-border text-bk-heading text-[13px] font-sans px-3 h-[38px] w-full disabled:opacity-50";
const btn = "font-sans font-bold text-[12px] tracking-[0.8px] uppercase px-3 min-h-[44px] sm:min-h-[38px] border disabled:opacity-45 disabled:cursor-not-allowed";
const primary = `${btn} bg-bk-primary text-bk-on-primary border-transparent`;
const ghost = `${btn} border-bk-border text-bk-heading hover:border-bk-gold-light`;

export default function GroupDrawPanel({ tournamentId }: { tournamentId: string }) {
  const [state, setState] = useState<State | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [groupCount, setGroupCount] = useState("4");
  const [capacity, setCapacity] = useState("12");
  const [announce, setAnnounce] = useState("");
  const [defaulted, setDefaulted] = useState(false);

  const base = `/api/organizer/tournaments/${tournamentId}/group-draw`;

  const load = useCallback(async () => {
    try {
      const res = await fetch(base, { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) {
        setLoadError(body.error?.message ?? "Couldn't load the groups.");
        return;
      }
      setLoadError(null);
      setState(body);
      setAnnounce(toLocalInput(body.groupsAnnounceAt));
    } catch {
      setLoadError("Couldn't load the groups. Check your connection.");
    }
  }, [base]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  // Suggest a group size once: the approved teams split over the 4 groups.
  useEffect(() => {
    if (state && !defaulted && state.groups.length === 0 && state.approved > 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCapacity(String(Math.ceil(state.approved / 4)));
      setDefaulted(true);
    }
  }, [state, defaulted]);

  async function call(key: string, url: string, method: string, body?: unknown) {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error?.message ?? "Something went wrong.");
        return null;
      }
      return json;
    } finally {
      setBusy(null);
    }
  }

  async function draw() {
    if (!state) return;
    if (state.groups.length > 0 && !window.confirm("This reshuffles every approved team into the groups again. Continue?")) return;
    const res = await call("draw", base, "POST", state.groups.length === 0 ? { groupCount: Number(groupCount), capacity: Number(capacity) } : {});
    if (res) {
      setNotice(`Drew ${res.teams} teams into ${res.groups} groups (${res.sizes.join(", ")}). Players can't see it until you announce it.`);
      await load();
    }
  }

  async function move(registrationId: string, roomId: string) {
    if (!roomId) return;
    const res = await call(registrationId, `/api/registrations/${registrationId}/room`, "PATCH", { roomId });
    if (res) {
      setNotice("Team moved.");
      await load();
    }
  }

  async function saveAnnounce(clear: boolean) {
    const res = await call("announce-date", base, "PATCH", { groupsAnnounceAt: clear || !announce ? null : new Date(announce).toISOString() });
    if (res) {
      setNotice(clear || !announce ? "Announcement date removed." : "Announcement date saved.");
      await load();
    }
  }

  async function publish() {
    if (!window.confirm("Announce the groups? Every team is told which group it is in.")) return;
    const res = await call("publish", `${base}/publish`, "POST");
    if (res) {
      setNotice(`Groups announced. ${res.notified} player${res.notified === 1 ? "" : "s"} notified.`);
      await load();
    }
  }

  async function unpublish() {
    if (!window.confirm("Hide the groups from players again?")) return;
    const res = await call("unpublish", `${base}/publish`, "DELETE");
    if (res) {
      setNotice("Groups hidden again.");
      await load();
    }
  }

  if (loadError) return <p className="font-sans text-[12px] text-bk-live mb-6">{loadError}</p>;
  if (!state) return null;
  if (["completed", "cancelled"].includes(state.status) && state.groups.length === 0) return null;

  const closed = ["completed", "cancelled"].includes(state.status);
  const published = !!state.groupsPublishedAt;
  const hasGroups = state.groups.length > 0;
  const moveOptions = (fromId: string | null) => state.groups.filter((g) => g.id !== fromId);

  const memberRow = (m: DrawMember, fromId: string | null) => (
    <li key={m.registrationId} className="flex items-center justify-between gap-2 font-sans text-[13px]">
      <span className="min-w-0 break-words text-bk-heading">
        {m.name}
        {m.status === "pending" && <span className="text-bk-amber"> (pending)</span>}
      </span>
      {!closed && (
        <select
          className="bg-bk-bg border border-bk-border text-bk-muted text-[12px] h-[30px] px-1 shrink-0 max-w-[120px]"
          aria-label={`Move ${m.name}`}
          value=""
          disabled={busy === m.registrationId}
          onChange={(e) => move(m.registrationId, e.target.value)}
        >
          <option value="">Move to…</option>
          {moveOptions(fromId).map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
        </select>
      )}
    </li>
  );

  return (
    <section aria-labelledby="groupdraw-h" className="mb-8">
      <p id="groupdraw-h" className="font-sans font-bold text-bk-heading text-base mb-1">Groups</p>
      <p className="font-sans text-[12px] text-bk-muted mb-3">
        Split the approved teams into groups once registration is settled. Each group then plays its own rooms.
        {" "}Players can&apos;t see their group until you announce it.
      </p>

      {error && <p role="alert" className="font-sans text-[12px] text-bk-live mb-2">{error}</p>}
      {notice && <p role="status" className="font-sans text-[12px] text-bk-teal mb-2">{notice}</p>}

      <div className="border border-bk-border bg-bk-surface p-3 mb-3 grid gap-3 sm:grid-cols-2">
        <p className="sm:col-span-2 font-sans text-[13px] text-bk-heading">
          {state.approved} approved
          {state.pending > 0 && <span className="text-bk-amber"> · {state.pending} pending (not in the draw)</span>}
          {state.waitlisted > 0 && <span className="text-bk-muted"> · {state.waitlisted} waiting</span>}
          {hasGroups && <span className="text-bk-muted"> · {state.groups.length} groups</span>}
        </p>
        {state.pending > 0 && !published && (
          <p className="sm:col-span-2 font-sans text-[12px] text-bk-amber">Approve or reject the pending entries first, or they will miss the draw.</p>
        )}

        <div>
          <label className={labelClass} htmlFor="groups-announce">Show players this announcement date (optional)</label>
          <div className="flex gap-2">
            <input id="groups-announce" className={inputClass} type="datetime-local" disabled={closed} value={announce} onChange={(e) => setAnnounce(e.target.value)} />
            <button type="button" className={ghost} disabled={busy === "announce-date" || closed} onClick={() => saveAnnounce(false)}>Save</button>
          </div>
        </div>

        {!hasGroups && !closed && (
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label className={labelClass} htmlFor="groups-count">Groups</label>
              <input id="groups-count" className={`${inputClass} !w-20`} type="number" min={1} max={64} value={groupCount} onChange={(e) => setGroupCount(e.target.value)} />
            </div>
            <div>
              <label className={labelClass} htmlFor="groups-cap">Teams per group</label>
              <input id="groups-cap" className={`${inputClass} !w-24`} type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} />
            </div>
          </div>
        )}

        <div className="sm:col-span-2 flex flex-wrap gap-2">
          {!published && !closed && (
            <button type="button" className={primary} disabled={busy === "draw" || state.approved === 0} onClick={draw}>
              {hasGroups ? "Draw again" : "Draw groups"}
            </button>
          )}
          {!published && !closed && hasGroups && (
            <button type="button" className={primary} disabled={busy === "publish" || state.unassigned.length > 0} onClick={publish}>Announce groups</button>
          )}
          {published && !closed && state.status !== "in_progress" && (
            <button type="button" className={ghost} disabled={busy === "unpublish"} onClick={unpublish}>Hide groups again</button>
          )}
        </div>
        {published && (
          <p className="sm:col-span-2 font-sans text-[12px] text-bk-teal">
            Announced {new Date(state.groupsPublishedAt!).toLocaleString()}. Players see their group and its rooms.
          </p>
        )}
        {!published && state.groupDrawnAt && (
          <p className="sm:col-span-2 font-sans text-[12px] text-bk-muted">
            Drawn {new Date(state.groupDrawnAt).toLocaleString()}. Not announced yet: players still can&apos;t see their group.
            {state.groupDrawSeed && <> Draw code <span className="font-mono">{state.groupDrawSeed.slice(0, 8)}</span>.</>}
          </p>
        )}
        {state.unassigned.length > 0 && hasGroups && (
          <p className="sm:col-span-2 font-sans text-[12px] text-bk-amber">
            {state.unassigned.length} approved team{state.unassigned.length === 1 ? " is" : "s are"} not in a group yet. Move them below, or draw again.
          </p>
        )}
      </div>

      {state.unassigned.length > 0 && hasGroups && (
        <div className="border border-bk-border bg-bk-surface p-3 mb-3">
          <p className={labelClass}>Not in a group</p>
          <ul className="flex flex-col gap-1">{state.unassigned.map((m) => memberRow(m, null))}</ul>
        </div>
      )}

      {hasGroups && (
        <ul className="grid gap-3 sm:grid-cols-2">
          {state.groups.map((g) => (
            <li key={g.id} className="border border-bk-border bg-bk-surface p-3">
              <div className="flex items-baseline justify-between gap-2 mb-2">
                <p className="font-sans font-bold text-[14px] text-bk-heading">{g.label}</p>
                <p className="font-mono text-[11px] text-bk-muted">{g.members.length}/{g.capacity}</p>
              </div>
              {g.members.length === 0 ? (
                <p className="font-sans text-[12px] text-bk-muted">No teams.</p>
              ) : (
                <ul className="flex flex-col gap-1">{g.members.map((m) => memberRow(m, g.id))}</ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
