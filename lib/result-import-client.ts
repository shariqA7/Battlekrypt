// Result-screenshot import: the browser's side of the logic, kept pure so it can be tested (no fetch, no DOM).
// The screen sends one screenshot per request; this decides what each answer means for the rest of the batch,
// and builds the correction bodies the PATCH route understands (see applyOverridesPatch).

export type SendResult = { ok: true; rowsRead: number } | { ok: false; code: string; message: string };

export interface UploadSummary {
  read: number; // screenshots that were read
  empty: number; // read, but held no results
  skipped: { index: number; message: string }[]; // not read and not counted (a copy, a bad file, a failed read)
  held: number; // screenshots left unsent because the scans ran out
  stoppedBy: "no_scans" | "fatal" | null;
  fatalMessage: string | null;
}

// Per code: "skip" = leave this one and carry on, "stop_scans" = the allowance is used up, "stop" = nothing more will work.
const SKIP = new Set(["duplicate", "bad_image", "too_large", "model_failed"]);

/**
 * Sends the files in order. A copy, an unusable image or a failed read only skips that file (none of them used a
 * scan). When the scans run out the rest are held back for the "no more scans" choice. Anything else (switched off,
 * not allowed, rate limited, ...) stops the batch, since the next file would fail the same way.
 */
export async function uploadAll<T>(
  items: readonly T[],
  send: (item: T, index: number) => Promise<SendResult>,
  onStep?: (index: number, result: SendResult) => void,
): Promise<UploadSummary> {
  const out: UploadSummary = { read: 0, empty: 0, skipped: [], held: 0, stoppedBy: null, fatalMessage: null };
  for (let i = 0; i < items.length; i++) {
    const r = await send(items[i], i);
    onStep?.(i, r);
    if (r.ok) {
      if (r.rowsRead === 0) out.empty++; else out.read++;
      continue;
    }
    if (r.code === "no_scans") { out.stoppedBy = "no_scans"; out.held = items.length - i; return out; }
    if (SKIP.has(r.code)) { out.skipped.push({ index: i, message: r.message }); continue; }
    out.stoppedBy = "fatal"; out.fatalMessage = r.message; out.held = items.length - i;
    return out;
  }
  return out;
}

/** The body of a PATCH for each kind of correction the review screen offers. */
export const edit = {
  team: (rank: number | null, registrationId: string | null | "auto") => ({ teams: { [String(rank ?? "?")]: registrationId } }),
  player: (rowKey: string, playerId: string | null | "auto") => ({ players: { [rowKey]: playerId } }),
  kills: (rowKey: string, kills: number) => ({ rows: { [rowKey]: { kills } } }),
  rank: (rowKey: string, rank: number) => ({ rows: { [rowKey]: { rank } } }),
  remove: (rowKey: string, remove: boolean) => ({ rows: { [rowKey]: remove ? { remove: true } : null } }),
};

/** A typed number from an input box: a whole number in range, or null while it isn't one. */
export function wholeInRange(text: string, min: number, max: number): number | null {
  if (!/^\d{1,4}$/.test(text.trim())) return null;
  const n = Number(text.trim());
  return n >= min && n <= max ? n : null;
}

/** "420 scans left · about 52 matches" for the import screen and the plan page. */
export function balanceLine(b: { totalLeft: number; matchesLeft: number }): string {
  const scans = `${b.totalLeft.toLocaleString("en-US")} scan${b.totalLeft === 1 ? "" : "s"} left`;
  return b.totalLeft > 0 ? `${scans} · about ${b.matchesLeft.toLocaleString("en-US")} match${b.matchesLeft === 1 ? "" : "es"}` : scans;
}
