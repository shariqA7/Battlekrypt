// Result-screenshot import, server side: one import per match. The organizer adds screenshots one at a time;
// each is read by the vision model (one scan), the rows are merged and matched to the match's teams, the
// organizer corrects what is wrong, and applying writes the results through saveMatchResults (the same path
// as typing them in). Pure parts: lib/result-import-match.ts, lib/result-import-model.ts, lib/import-quota.ts.
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { saveMatchResults, type ResultsError } from "@/lib/services/match-results";
import { getImportBalance, planScanLimit, releaseScan, reserveScan } from "@/lib/services/import-quota";
import {
  ANTHROPIC_MESSAGES_URL, ANTHROPIC_VERSION, CALL_TIMEOUT_MS, MAX_IMAGE_BYTES, MIN_IMAGE_BYTES, RESULT_READ_MODEL,
  buildRequestBody, estimateCostUsd, parseModelResponse, sniffImageType,
  type ImageType, type ModelUsage,
} from "@/lib/result-import-model";
import {
  applyOverridesPatch, matchWithOverrides, mergeScreens, parseModelText, parseOverrides, toResultRows,
  type MatchedBlock, type ReadRow, type RosterTeam,
} from "@/lib/result-import-match";

export type ImportError =
  | "not_found" | "forbidden" | "closed" | "results_closed" | "room_cancelled" | "not_draft" | "invalid"
  | "disabled" | "not_configured" | "no_scans" | "duplicate" | "bad_image" | "too_large" | "model_failed"
  | "no_rows" | "problems";

// A failure is one of ours, or one of saveMatchResults' (applying goes through it).
export type Fail = { error: ImportError | ResultsError; message?: string; problems?: string[] };

// ---- loading ---------------------------------------------------------------------------------------

async function loadImport(importId: string, organizerId: string) {
  const imp = await prisma.resultImport.findUnique({
    where: { id: importId },
    include: {
      images: { orderBy: { createdAt: "asc" }, select: { id: true, status: true, rows: true, error: true, createdAt: true } },
      matchRoom: {
        select: {
          id: true, number: true, name: true, groupId: true, state: true, tournamentId: true,
          group: { select: { resultsFinalizedAt: true } },
          tournament: { select: { organizerId: true, status: true, game: { select: { name: true } } } },
        },
      },
    },
  });
  if (!imp) return { error: "not_found" as const, imp: undefined };
  if (imp.organizerId !== organizerId || imp.matchRoom.tournament.organizerId !== organizerId) return { error: "forbidden" as const, imp: undefined };
  return { error: undefined, imp };
}

/** The teams of this match (approved entries of its group, or of the whole tournament), with their players' saved names. */
async function loadRoster(tournamentId: string, groupId: string | null): Promise<RosterTeam[]> {
  const regs = await prisma.registration.findMany({
    where: { tournamentId, status: "approved", ...(groupId ? { roomId: groupId } : {}) },
    select: {
      id: true, inGameName: true,
      player: { select: { id: true, username: true } },
      teamEntry: { select: { name: true, members: { select: { inGameName: true, player: { select: { id: true, username: true } } } } } },
    },
  });
  return regs.map((r) => {
    if (r.teamEntry) {
      return {
        registrationId: r.id,
        name: r.teamEntry.name,
        players: r.teamEntry.members.map((m) => ({ playerId: m.player.id, ign: m.inGameName ?? m.player.username ?? null })),
      };
    }
    const me = r.player;
    return {
      registrationId: r.id,
      name: r.inGameName ?? me?.username ?? "Player",
      players: me ? [{ playerId: me.id, ign: r.inGameName ?? me.username ?? null }] : [],
    };
  });
}

async function loadAliases(organizerId: string): Promise<Map<string, string>> {
  const rows = await prisma.importAlias.findMany({ where: { organizerId }, select: { key: true, playerId: true } });
  return new Map(rows.map((a) => [a.key, a.playerId]));
}

type ReadImages = { rows?: ReadRow[]; skipped?: string[] };
const asRead = (v: unknown): ReadImages => (v && typeof v === "object" ? (v as ReadImages) : {});

// ---- starting an import ------------------------------------------------------------------------------

/** The match's draft import (one is reused, so a reload doesn't lose the screenshots already read). */
export async function startImport(matchRoomId: string, organizerId: string, userId: string): Promise<Fail | { error?: undefined; importId: string }> {
  const m = await prisma.matchRoom.findUnique({
    where: { id: matchRoomId },
    select: { id: true, tournamentId: true, state: true, group: { select: { resultsFinalizedAt: true } }, tournament: { select: { organizerId: true, status: true } } },
  });
  if (!m) return { error: "not_found" };
  if (m.tournament.organizerId !== organizerId) return { error: "forbidden" };
  if (["draft", "cancelled"].includes(m.tournament.status)) return { error: "closed" };
  if (m.state === "forfeited") return { error: "room_cancelled" };
  if (m.group?.resultsFinalizedAt) return { error: "results_closed" };
  const existing = await prisma.resultImport.findFirst({ where: { matchRoomId, organizerId, status: "draft" }, select: { id: true } });
  if (existing) return { importId: existing.id };
  const created = await prisma.resultImport.create({ data: { organizerId, tournamentId: m.tournamentId, matchRoomId, createdById: userId }, select: { id: true } });
  return { importId: created.id };
}

// ---- reading one screenshot --------------------------------------------------------------------------

type ModelResult =
  | { ok: true; text: string; usage: ModelUsage }
  | { ok: false; reason: "bad_image" | "model_failed"; detail: string };

async function callModel(bytes: Uint8Array, mediaType: ImageType, gameName: string): Promise<ModelResult> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { ok: false, reason: "model_failed", detail: "No API key." };
  let res: Response;
  try {
    res = await fetch(ANTHROPIC_MESSAGES_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": ANTHROPIC_VERSION },
      body: JSON.stringify(buildRequestBody(Buffer.from(bytes).toString("base64"), mediaType, gameName)),
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    });
  } catch (e) {
    return { ok: false, reason: "model_failed", detail: e instanceof Error ? e.message.slice(0, 200) : "Request failed." };
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    // 400 = the image itself was refused; anything else (rate limit, overload, outage) is on our side.
    return { ok: false, reason: res.status === 400 ? "bad_image" : "model_failed", detail: `HTTP ${res.status}` };
  }
  const parsed = parseModelResponse(json);
  if (!parsed) return { ok: false, reason: "model_failed", detail: "Unreadable answer." };
  if (parsed.truncated) return { ok: false, reason: "model_failed", detail: "The answer was cut off." };
  return { ok: true, text: parsed.text, usage: parsed.usage };
}

/**
 * Reads one screenshot. A scan is reserved first and given back if our side fails (the model is down, the
 * answer was cut off, the image was refused), so only a screenshot that was really read is counted. Checks
 * that cost nothing (size, type, a copy already added) come before the scan is touched.
 */
export async function readScreenshot(importId: string, organizerId: string, bytes: Uint8Array): Promise<Fail | { error?: undefined; rowsRead: number; view: ImportView }> {
  const loaded = await loadImport(importId, organizerId);
  if (loaded.error) return { error: loaded.error };
  const { imp } = loaded;
  if (imp.status !== "draft") return { error: "not_draft" };

  if (bytes.length > MAX_IMAGE_BYTES) return { error: "too_large" };
  if (bytes.length < MIN_IMAGE_BYTES) return { error: "bad_image", message: "That image is too small to read." };
  const mediaType = sniffImageType(bytes);
  if (!mediaType) return { error: "bad_image", message: "Use a JPEG, PNG or WebP screenshot." };

  const settings = await prisma.siteSettings.findUnique({ where: { id: "singleton" }, select: { importEnabled: true } });
  if (settings && !settings.importEnabled) return { error: "disabled" };
  if (!process.env.ANTHROPIC_API_KEY) return { error: "not_configured" };

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (await prisma.resultImportImage.findUnique({ where: { importId_sha256: { importId, sha256 } }, select: { id: true } })) {
    return { error: "duplicate" };
  }

  await releaseStaleReservations({ organizerId });
  const limit = await planScanLimit(organizerId);
  const taken = await reserveScan(organizerId, limit);
  if (!taken.ok) return { error: "no_scans" };

  let imageId: string;
  try {
    imageId = (await prisma.resultImportImage.create({
      data: { importId, sha256, source: taken.source, usageMonth: taken.month, status: "reserved" },
      select: { id: true },
    })).id;
  } catch (e) {
    await releaseScan(organizerId, taken.source, taken.month);
    // Two copies of the same file arriving at once: the second hits the unique index.
    if ((e as { code?: string }).code === "P2002") return { error: "duplicate" };
    throw e;
  }

  const fail = async (reason: "bad_image" | "model_failed", detail: string): Promise<Fail> => {
    // Only the call that flips reserved -> failed gives the scan back, so it can never be given back twice.
    const flipped = await prisma.resultImportImage.updateMany({ where: { id: imageId, status: "reserved" }, data: { status: "failed", error: detail } });
    if (flipped.count === 1) await releaseScan(organizerId, taken.source, taken.month);
    return { error: reason };
  };

  const answer = await callModel(bytes, mediaType, imp.matchRoom.tournament.game.name);
  if (!answer.ok) return fail(answer.reason, answer.detail);

  const { rows, skipped } = parseModelText(answer.text);
  await prisma.resultImportImage.update({
    where: { id: imageId },
    data: {
      status: "done", rows: { rows, skipped } as never, model: RESULT_READ_MODEL,
      inputTokens: answer.usage.inputTokens, outputTokens: answer.usage.outputTokens, cacheReadTokens: answer.usage.cacheReadTokens,
      costUsd: estimateCostUsd(answer.usage),
    },
  });
  // A screenshot that isn't a results screen was still read (and cost money), so it stays counted.
  const view = await getImportView(importId, organizerId);
  if ("error" in view && view.error) return view;
  return { rowsRead: rows.length, view: view as ImportView };
}

/** Gives back scans whose call never finished (the function was cut off mid-call). Safe to run any time. */
export async function releaseStaleReservations(opts: { organizerId?: string; olderThanMinutes?: number } = {}): Promise<number> {
  const cutoff = new Date(Date.now() - (opts.olderThanMinutes ?? 10) * 60_000);
  const stuck = await prisma.resultImportImage.findMany({
    where: { status: "reserved", createdAt: { lt: cutoff }, ...(opts.organizerId ? { import: { organizerId: opts.organizerId } } : {}) },
    select: { id: true, source: true, usageMonth: true, import: { select: { organizerId: true } } },
    take: 200,
  });
  let released = 0;
  for (const s of stuck) {
    const flipped = await prisma.resultImportImage.updateMany({ where: { id: s.id, status: "reserved" }, data: { status: "failed", error: "The read didn't finish." } });
    if (flipped.count === 1) { await releaseScan(s.import.organizerId, s.source, s.usageMonth); released++; }
  }
  return released;
}

// ---- the review table --------------------------------------------------------------------------------

export interface ImportView {
  error?: undefined;
  import: { id: string; status: string };
  match: { id: string; number: number; name: string | null; teams: number };
  images: { id: string; status: string; rowsRead: number; error: string | null }[];
  blocks: MatchedBlock[];
  skipped: string[];
  conflicts: ReturnType<typeof mergeScreens>["conflicts"];
  problems: string[];
  // Teams of this match that no block was matched to: applying leaves them out (they count as not having played).
  missingTeams: { registrationId: string; name: string }[];
  roster: { registrationId: string; name: string; players: { playerId: string; name: string }[] }[];
  canApply: boolean;
  balance: Awaited<ReturnType<typeof getImportBalance>>;
}

export async function getImportView(importId: string, organizerId: string): Promise<Fail | ImportView> {
  const loaded = await loadImport(importId, organizerId);
  if (loaded.error) return { error: loaded.error };
  const { imp } = loaded;
  const [roster, aliases, balance] = await Promise.all([
    loadRoster(imp.matchRoom.tournamentId, imp.matchRoom.groupId),
    loadAliases(organizerId),
    getImportBalance(organizerId),
  ]);
  const done = imp.images.filter((i) => i.status === "done");
  const merged = mergeScreens(done.map((i) => asRead(i.rows).rows ?? []));
  const blocks = matchWithOverrides(merged.rows, roster, aliases, parseOverrides(imp.overrides));
  const proposed = toResultRows(blocks, roster.length);
  const used = new Set(blocks.map((b) => b.registrationId));
  return {
    import: { id: imp.id, status: imp.status },
    match: { id: imp.matchRoom.id, number: imp.matchRoom.number, name: imp.matchRoom.name, teams: roster.length },
    images: imp.images.map((i) => ({ id: i.id, status: i.status, rowsRead: asRead(i.rows).rows?.length ?? 0, error: i.error })),
    blocks,
    skipped: done.flatMap((i) => asRead(i.rows).skipped ?? []),
    conflicts: merged.conflicts,
    problems: proposed.problems,
    missingTeams: roster.filter((t) => !used.has(t.registrationId)).map((t) => ({ registrationId: t.registrationId, name: t.name })),
    roster: roster.map((t) => ({ registrationId: t.registrationId, name: t.name, players: t.players.map((p) => ({ playerId: p.playerId, name: p.ign ?? "Player" })) })),
    canApply: imp.status === "draft" && blocks.length > 0 && proposed.problems.length === 0,
    balance,
  };
}

// ---- corrections ------------------------------------------------------------------------------------

/**
 * Applies the organizer's corrections. Teams and players they pick must belong to this match. A player picked
 * for a row is remembered as that name's alias, so the next import recognises it.
 */
export async function editImport(importId: string, organizerId: string, patch: unknown): Promise<Fail | ImportView> {
  const loaded = await loadImport(importId, organizerId);
  if (loaded.error) return { error: loaded.error };
  const { imp } = loaded;
  if (imp.status !== "draft") return { error: "not_draft" };
  if (!patch || typeof patch !== "object") return { error: "invalid", message: "Nothing to change." };

  const roster = await loadRoster(imp.matchRoom.tournamentId, imp.matchRoom.groupId);
  const teamIds = new Set(roster.map((t) => t.registrationId));
  const playerIds = new Set(roster.flatMap((t) => t.players.map((p) => p.playerId)));
  const p = patch as { rows?: unknown; teams?: Record<string, unknown>; players?: Record<string, unknown> };
  const keep = (src: Record<string, unknown> | undefined, ok: (v: string) => boolean) =>
    Object.fromEntries(Object.entries(src ?? {}).filter(([, v]) => v === null || v === "auto" || (typeof v === "string" && ok(v))));
  const clean = { rows: p.rows, teams: keep(p.teams, (v) => teamIds.has(v)), players: keep(p.players, (v) => playerIds.has(v)) };

  const next = applyOverridesPatch(parseOverrides(imp.overrides), clean);
  await prisma.resultImport.update({ where: { id: importId }, data: { overrides: next as never } });

  for (const [rowKey, playerId] of Object.entries(clean.players)) {
    if (typeof playerId !== "string" || playerId === "auto") continue;
    const alias = rowKey.split("|").slice(1).join("|");
    if (!alias || alias === "?") continue;
    await prisma.importAlias.upsert({
      where: { organizerId_key: { organizerId, key: alias } },
      create: { organizerId, key: alias, playerId },
      update: { playerId },
    });
  }
  return getImportView(importId, organizerId);
}

// ---- applying ---------------------------------------------------------------------------------------

/** Writes the reviewed table as the match's results. Nothing is written while any problem is left. */
export async function applyImport(importId: string, organizerId: string): Promise<Fail | { error?: undefined; saved: number }> {
  const view = await getImportView(importId, organizerId);
  if ("error" in view && view.error) return view;
  const v = view as ImportView;
  if (v.import.status !== "draft") return { error: "not_draft" };
  if (v.blocks.length === 0) return { error: "no_rows", message: "No results have been read yet." };
  const proposed = toResultRows(v.blocks, v.match.teams);
  if (proposed.problems.length > 0) return { error: "problems", problems: proposed.problems };
  if (proposed.results.length === 0) return { error: "no_rows" };

  // Per-player kills are saved only for a team whose every row has its player: saving a partial list would
  // make the team's kills the sum of that partial list and lose the rest.
  const rows = proposed.results.map((r) => {
    const block = v.blocks.find((b) => b.registrationId === r.registrationId)!;
    const ids = block.rows.map((x) => x.playerId);
    const full = ids.every((id) => id !== null) && new Set(ids).size === ids.length;
    return {
      registrationId: r.registrationId, placement: r.placement, kills: r.kills,
      ...(full ? { players: block.rows.map((x) => ({ playerId: x.playerId, kills: x.read.kills })) } : {}),
    };
  });

  const loaded = await loadImport(importId, organizerId);
  if (loaded.error) return { error: loaded.error };
  const saved = await saveMatchResults(loaded.imp.matchRoomId, organizerId, rows);
  if (saved.error) return { error: saved.error, message: saved.message };
  await prisma.resultImport.update({
    where: { id: importId },
    data: { status: "applied", appliedAt: new Date(), merged: { results: proposed.results, blocks: v.blocks } as never },
  });
  return { saved: saved.saved };
}

export async function discardImport(importId: string, organizerId: string): Promise<Fail | { error?: undefined; ok: true }> {
  const loaded = await loadImport(importId, organizerId);
  if (loaded.error) return { error: loaded.error };
  if (loaded.imp.status !== "draft") return { error: "not_draft" };
  await prisma.resultImport.update({ where: { id: importId }, data: { status: "discarded" } });
  return { ok: true };
}

