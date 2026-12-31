"use client";

// Reads one match's results from screenshots. The organizer picks the raw screenshots; each is shrunk here and
// sent on its own request (one scan each); the rows come back matched to the match's teams; the organizer fixes
// what is wrong and applies. Nothing is saved until "Save results". The logic that decides what each answer
// means is in lib/result-import-client.ts (tested); the server side is lib/services/result-import.ts.
import { useRef, useState } from "react";
import OutOfScansDialog from "@/components/import/OutOfScansDialog";
import { PRESETS, compressImage } from "@/lib/image-compress";
import { balanceLine, edit, uploadAll, wholeInRange, type SendResult } from "@/lib/result-import-client";
import { toast } from "@/lib/toast";
import type { ImportView } from "@/lib/services/result-import";

// What the server sends, after JSON (the reset date is a string).
type View = Omit<ImportView, "balance"> & { balance: Omit<ImportView["balance"], "resetsAt"> & { resetsAt: string } };

const inputClass = "bg-bk-bg border border-bk-border text-bk-heading text-[13px] font-sans px-2 h-[44px] sm:h-[36px] min-w-0";
const btn = "font-sans font-bold text-[12px] tracking-[0.8px] uppercase px-3 min-h-[44px] sm:min-h-[38px] border disabled:opacity-45 disabled:cursor-not-allowed";
const primary = `${btn} bg-bk-primary text-bk-on-primary border-transparent`;
const ghost = `${btn} border-bk-border text-bk-heading hover:border-bk-gold-light`;
const STATUS: Record<string, { label: string; cls: string }> = {
  matched: { label: "Matched", cls: "text-bk-teal border-bk-teal/50" },
  review: { label: "Check this team", cls: "text-bk-amber border-bk-amber/50" },
  unmatched: { label: "No team found", cls: "text-bk-live border-bk-live/50" },
};

export default function ResultImportPanel({ matchRoomId, matchNumber, onApplied }: { matchRoomId: string; matchNumber: number; onApplied: () => void }) {
  const [open, setOpen] = useState(false);
  const [importId, setImportId] = useState<string | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [noScans, setNoScans] = useState<{ held: number } | null>(null);
  const [killsDraft, setKillsDraft] = useState<Record<string, string>>({});
  const [rankDraft, setRankDraft] = useState<Record<string, string>>({});
  const fileRef = useRef<HTMLInputElement>(null);

  async function api(url: string, method = "GET", body?: unknown): Promise<{ ok: boolean; status: number; json: Record<string, unknown> }> {
    try {
      const res = await fetch(url, { method, headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { ok: res.ok, status: res.status, json: await res.json().catch(() => ({})) };
    } catch {
      return { ok: false, status: 0, json: { error: { message: "Couldn't reach the server. Try again." } } };
    }
  }
  const messageOf = (json: Record<string, unknown>) => (json as { error?: { message?: string } }).error?.message ?? "Something went wrong.";

  async function start() {
    setOpen(true);
    setError(null);
    setBusy("open");
    const s = await api(`/api/organizer/match-rooms/${matchRoomId}/import`, "POST");
    if (!s.ok) { setError(messageOf(s.json)); setBusy(null); return; }
    const id = (s.json as { importId: string }).importId;
    setImportId(id);
    const v = await api(`/api/organizer/imports/${id}`);
    if (v.ok) setView(v.json as unknown as View); else setError(messageOf(v.json));
    setBusy(null);
  }

  async function sendOne(file: File): Promise<SendResult> {
    if (!importId) return { ok: false, code: "invalid", message: "Open the import first." };
    const small = await compressImage(file, PRESETS.result);
    const form = new FormData();
    form.append("image", small, small.name);
    try {
      const res = await fetch(`/api/organizer/imports/${importId}/screenshots`, { method: "POST", body: form });
      const json = await res.json().catch(() => ({}));
      if (res.ok) { setView(json as View); return { ok: true, rowsRead: (json as { rowsRead: number }).rowsRead }; }
      const e = (json as { error?: { code?: string; message?: string } }).error;
      return { ok: false, code: res.status === 429 ? "rate_limit" : (e?.code ?? "model_failed"), message: e?.message ?? "That screenshot couldn't be read." };
    } catch {
      return { ok: false, code: "model_failed", message: "Couldn't reach the server. That screenshot was not counted." };
    }
  }

  async function onFiles(list: FileList | null) {
    const files = list ? Array.from(list) : [];
    if (fileRef.current) fileRef.current.value = "";
    if (files.length === 0 || !importId) return;
    setError(null);
    setNotes([]);
    if (view && view.balance.totalLeft === 0) { setNoScans({ held: files.length }); return; }
    setBusy("read");
    setProgress({ done: 0, total: files.length });
    const sum = await uploadAll(files, (f) => sendOne(f), (i) => setProgress({ done: i + 1, total: files.length }));
    setBusy(null);
    setProgress(null);
    const out: string[] = [];
    if (sum.empty > 0) out.push(`${sum.empty} screenshot${sum.empty === 1 ? " had" : "s had"} no results on ${sum.empty === 1 ? "it" : "them"}. ${sum.empty === 1 ? "It was" : "They were"} still counted.`);
    for (const s of sum.skipped) out.push(`${files[s.index].name}: ${s.message}`);
    if (sum.stoppedBy === "fatal" && sum.fatalMessage) out.push(sum.fatalMessage);
    setNotes(out);
    if (sum.stoppedBy === "no_scans") setNoScans({ held: sum.held });
  }

  async function patch(body: unknown) {
    if (!importId) return;
    setError(null);
    const r = await api(`/api/organizer/imports/${importId}`, "PATCH", body);
    if (r.ok) setView(r.json as unknown as View); else setError(messageOf(r.json));
  }

  async function apply() {
    if (!importId) return;
    setBusy("apply");
    setError(null);
    const r = await api(`/api/organizer/imports/${importId}/apply`, "POST");
    setBusy(null);
    if (!r.ok) { setError(messageOf(r.json)); return; }
    toast(`Match ${matchNumber} results saved.`, "success");
    setOpen(false); setImportId(null); setView(null);
    onApplied();
  }

  async function discard() {
    if (importId) await api(`/api/organizer/imports/${importId}`, "DELETE");
    setOpen(false); setImportId(null); setView(null); setNotes([]);
  }

  if (!open) {
    return (
      <button type="button" className={ghost} onClick={start} disabled={busy === "open"}>
        Read Match {matchNumber} from screenshots
      </button>
    );
  }

  const teamById = new Map((view?.roster ?? []).map((t) => [t.registrationId, t]));
  const blocks = view?.blocks ?? [];

  return (
    <div className="mt-4 border border-bk-border bg-bk-surface p-4" aria-busy={busy === "read"}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-sans font-bold text-[14px] text-bk-heading">Read Match {matchNumber} from screenshots</p>
          <p className="font-sans text-[12px] text-bk-muted mt-0.5">
            Add the results screenshots as they are, no cropping needed. One screenshot uses one scan.
            {view ? ` ${balanceLine(view.balance)}.` : ""}
          </p>
        </div>
        <button type="button" className={ghost} onClick={discard}>Close</button>
      </div>

      {error && <p className="font-sans text-[12px] text-bk-live mt-3" role="alert">{error}</p>}

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={(e) => onFiles(e.target.files)} />
        <button type="button" className={primary} disabled={!view || busy !== null} onClick={() => fileRef.current?.click()}>
          {busy === "read" && progress ? `Reading ${progress.done} of ${progress.total}...` : "Add screenshots"}
        </button>
        {view && view.images.length > 0 && (
          <span className="font-sans text-[12px] text-bk-muted">
            {view.images.filter((i) => i.status === "done").length} read
            {view.images.some((i) => i.status === "failed") ? ` · ${view.images.filter((i) => i.status === "failed").length} failed (not counted)` : ""}
          </span>
        )}
      </div>
      {notes.length > 0 && (
        <ul className="mt-2 space-y-0.5" role="status">
          {notes.map((n, i) => <li key={i} className="font-sans text-[12px] text-bk-amber">{n}</li>)}
        </ul>
      )}

      {view && blocks.length > 0 && (
        <div className="mt-4 space-y-3">
          {blocks.map((b) => {
            const st = STATUS[b.status];
            const players = b.registrationId ? teamById.get(b.registrationId)?.players ?? [] : [];
            const rankKey = String(b.rank ?? "?");
            const teamValue = b.registrationId ?? "";
            return (
              <div key={rankKey} className="border border-bk-border bg-bk-bg p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="font-sans text-[11px] uppercase tracking-[0.8px] text-bk-muted">Rank
                    <input
                      aria-label={`Rank of the team read as ${b.rank ?? "unknown"}`} inputMode="numeric"
                      className={`${inputClass} ml-2 !w-[64px] text-center`}
                      value={rankDraft[rankKey] ?? (b.rank === null ? "" : String(b.rank))}
                      onChange={(e) => setRankDraft((d) => ({ ...d, [rankKey]: e.target.value }))}
                      onBlur={() => {
                        const n = wholeInRange(rankDraft[rankKey] ?? "", 1, 999);
                        setRankDraft((d) => { const c = { ...d }; delete c[rankKey]; return c; });
                        if (n !== null && n !== b.rank) patch({ rows: Object.fromEntries(b.rows.map((r) => [r.key, { rank: n }])) });
                      }}
                    />
                  </label>
                  <span className={`font-sans font-bold text-[10px] uppercase tracking-[1px] px-2 py-1 border ${st.cls}`}>{st.label}</span>
                  <select
                    aria-label={`Team for rank ${b.rank ?? "unknown"}`} className={`${inputClass} flex-1 min-w-[160px]`} value={teamValue}
                    onChange={(e) => patch(edit.team(b.rank, e.target.value === "" ? "auto" : e.target.value === "__none" ? null : e.target.value))}
                  >
                    <option value="">{b.registrationId ? `${b.teamName} (suggested)` : "Choose a team..."}</option>
                    {view.roster.map((t) => <option key={t.registrationId} value={t.registrationId}>{t.name}</option>)}
                    <option value="__none">No team</option>
                  </select>
                </div>
                <ul className="mt-2 space-y-1">
                  {b.rows.map((r) => (
                    <li key={r.key} className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[13px] text-bk-heading min-w-[120px] flex-1 break-all">{r.read.name}</span>
                      <select
                        aria-label={`Player for ${r.read.name}`} disabled={!b.registrationId} className={`${inputClass} w-[170px]`} value={r.playerId ?? ""}
                        onChange={(e) => patch(edit.player(r.key, e.target.value === "" ? null : e.target.value))}
                      >
                        <option value="">No player</option>
                        {players.map((p) => <option key={p.playerId} value={p.playerId}>{p.name}</option>)}
                      </select>
                      <input
                        aria-label={`Kills for ${r.read.name}`} inputMode="numeric" className={`${inputClass} !w-[64px] text-center`}
                        value={killsDraft[r.key] ?? (r.read.kills === null ? "" : String(r.read.kills))} placeholder="?"
                        onChange={(e) => setKillsDraft((d) => ({ ...d, [r.key]: e.target.value }))}
                        onBlur={() => {
                          const n = wholeInRange(killsDraft[r.key] ?? "", 0, 99);
                          setKillsDraft((d) => { const c = { ...d }; delete c[r.key]; return c; });
                          if (n !== null && n !== r.read.kills) patch(edit.kills(r.key, n));
                        }}
                      />
                      <button type="button" className="font-sans text-[12px] text-bk-muted underline" onClick={() => patch(edit.remove(r.key, true))}>Remove</button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}

      {view && view.conflicts.length > 0 && (
        <p className="font-sans text-[12px] text-bk-amber mt-3" role="status">
          Two screenshots disagree on kills for {view.conflicts.map((c) => `${c.name} (${c.kills[0]} vs ${c.kills[1]})`).join(", ")}. The first was kept: change it above if it&apos;s wrong.
        </p>
      )}
      {view && view.skipped.length > 0 && (
        <p className="font-sans text-[12px] text-bk-muted mt-2">{view.skipped.length} line{view.skipped.length === 1 ? "" : "s"} of the reading couldn&apos;t be understood and {view.skipped.length === 1 ? "was" : "were"} left out.</p>
      )}
      {view && view.problems.length > 0 && (
        <ul className="mt-3 space-y-0.5" role="status">
          {view.problems.map((p, i) => <li key={i} className="font-sans text-[12px] text-bk-live">{p}</li>)}
        </ul>
      )}
      {view && blocks.length > 0 && view.missingTeams.length > 0 && (
        <p className="font-sans text-[12px] text-bk-muted mt-2">
          Not in the screenshots: {view.missingTeams.map((t) => t.name).join(", ")}. Saving leaves {view.missingTeams.length === 1 ? "it" : "them"} out, as a team that didn&apos;t play this match.
        </p>
      )}

      {view && blocks.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mt-4">
          <button type="button" className={primary} disabled={!view.canApply || busy !== null} onClick={apply}>
            {busy === "apply" ? "Saving..." : `Save Match ${matchNumber} results`}
          </button>
          <p className="font-sans text-[11px] text-bk-muted">Saving replaces any results already saved for this match.</p>
        </div>
      )}
      {view && blocks.length === 0 && view.images.length > 0 && busy === null && (
        <p className="font-sans text-[12px] text-bk-muted mt-3">No results were found in the screenshots added so far.</p>
      )}

      <OutOfScansDialog open={noScans !== null} held={noScans?.held ?? 0} resetsAt={view?.balance.resetsAt ?? null} onClose={() => setNoScans(null)} />
    </div>
  );
}
