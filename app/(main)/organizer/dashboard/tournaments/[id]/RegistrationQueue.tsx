"use client";

import EmptyState, { EmptyIcons } from "@/components/ui/EmptyState";
import DuplicateProofBadge from "@/components/ui/DuplicateProofBadge";
import type { ProofMatch } from "@/lib/proof-match";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { roomLabel } from "@/lib/rooms";
import { toast } from "@/lib/toast";
import { createClient } from "@/lib/supabase/client";
import type { ClubTeamCandidate, ClubSoloCandidate } from "@/lib/services/club-entries";
import { buttonClass } from "@/components/ui/Button";
import PenaltyControls, { type NoShowPolicy, type PenaltyRow } from "@/components/penalties/PenaltyControls";

type ClubCandidate = ClubTeamCandidate | ClubSoloCandidate;

interface Registration {
  id: string;
  status: string;
  paymentStatus: string;
  paymentProofUrl: string | null;
  paymentReference?: string | null;
  institutionProofPath: string | null;
  // Set when the entry belongs to a co-host institute's queue.
  routedInstitution?: { id: string; name: string } | null;
  institutionApprovedAt?: Date | string | null;
  checkInStatus: "pending" | "checked_in" | "no_show";
  placement: number | null;
  points: number | null;
  // Rooms, waiting list and payment window (see lib/rooms.ts).
  roomId?: string | null;
  room?: { id: string; number: number; name: string | null; startAt: Date | string | null } | null;
  waitlistedAt?: Date | string | null;
  payDueAt?: Date | string | null;
  // Standing penalties (cheating / no-show) on this entry.
  penalties?: PenaltyRow[];
  player: { user: { displayName: string } } | null;
  teamEntry: { name: string; members: unknown[] } | null;
}

interface TournamentRuleOption {
  id: string;
  title: string | null;
  description: string;
}

// The ID photo lives in a private bucket: only the tournament's organizer can
// create a signed link (storage policy in SETUP.md), valid for 5 minutes.
export function InstitutionProofLink({ path }: { path: string }) {
  const [busy, setBusy] = useState(false);
  async function open() {
    setBusy(true);
    const { data } = await createClient().storage.from("institution-proofs").createSignedUrl(path, 300);
    setBusy(false);
    if (data?.signedUrl) window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    else alert("Couldn't open the ID photo.");
  }
  return (
    <button
      type="button"
      onClick={open}
      disabled={busy}
      className="text-bk-gold-light text-[11px] font-sans underline"
    >
      {busy ? "Opening..." : "View student ID"}
    </button>
  );
}

function ResultInput({
  registrationId,
  initialPlacement,
  initialPoints,
}: {
  registrationId: string;
  initialPlacement: number | null;
  initialPoints: number | null;
}) {
  const [placement, setPlacement] = useState(initialPlacement ?? "");
  const [points, setPoints] = useState(initialPoints ?? "");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  async function handleSave() {
    setSaving(true);
    setSaved(false);
    const res = await fetch(`/api/registrations/${registrationId}/result`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        placement: placement === "" ? undefined : Number(placement),
        points: points === "" ? undefined : Number(points),
      }),
    });
    setSaving(false);
    if (res.ok) setSaved(true);
  }

  return (
    <div className="flex items-center gap-1.5">
      <input
        type="number"
        placeholder="Rank"
        value={placement}
        onChange={(e) => setPlacement(e.target.value === "" ? "" : Number(e.target.value))}
        className="w-14 bg-bk-bg border border-bk-border text-bk-heading text-[11px] font-sans px-1.5 h-[26px]"
      />
      <input
        type="number"
        placeholder="Pts"
        value={points}
        onChange={(e) => setPoints(e.target.value === "" ? "" : Number(e.target.value))}
        className="w-14 bg-bk-bg border border-bk-border text-bk-heading text-[11px] font-sans px-1.5 h-[26px]"
      />
      <button
        onClick={handleSave}
        disabled={saving}
        className="border border-bk-border text-bk-body font-sans text-[10px] uppercase px-2 h-[26px] disabled:opacity-50"
      >
        {saved ? "✓" : "Save"}
      </button>
    </div>
  );
}

const STATUS_BADGE: Record<string, string> = {
  pending: "bg-bk-amber/15 text-bk-amber",
  approved: "bg-bk-teal/15 text-bk-teal",
  rejected: "bg-bk-live/15 text-bk-live",
  disqualified: "bg-bk-live/15 text-bk-live",
  waitlisted: "bg-bk-amber/15 text-bk-amber",
  withdrawn: "bg-bk-surface-hover text-bk-muted",
};

// Organizer's "Parental consent" column. Only the status is shown, never who the guardian is.
const CONSENT_CHIP = {
  approved: { label: "Consent: approved", cls: "bg-bk-teal/[0.15] text-bk-teal" },
  pending: { label: "Consent: pending parent", cls: "bg-bk-amber/[0.15] text-bk-amber" },
  declined: { label: "Consent: declined", cls: "bg-bk-live/[0.15] text-bk-live" },
  not_required: { label: "Consent: not required", cls: "bg-bk-surface-hover text-bk-muted" },
} as const;

export default function RegistrationQueue({
  tournamentId,
  initialRegistrations,
  mode,
  isLan = false,
  rules,
  consent = null,
  duplicates = {},
  noShowPolicy,
  myInstitutionId,
  rooms = [],
}: {
  tournamentId: string;
  initialRegistrations: Registration[];
  mode: string;
  isLan?: boolean;
  rules: TournamentRuleOption[];
  // registrationId -> consent status, or null when this tournament doesn't ask for it.
  consent?: Record<string, "not_required" | "approved" | "pending" | "declined"> | null;
  // registrationId -> a possible duplicate of its payment screenshot (flag only).
  duplicates?: Record<string, ProofMatch>;
  noShowPolicy: NoShowPolicy;
  // The host's own institute, if it has one (a penalty it issued can be revoked by it).
  myInstitutionId: string | null;
  // The tournament's rooms with their free seats, for "Move to room". Empty when it has none.
  rooms?: { id: string; label: string; seatsLeft: number }[];
}) {
  const router = useRouter();
  const [registrations, setRegistrations] = useState(initialRegistrations);
  // Place in the waiting list, first come first served.
  const queuePlace = new Map(
    registrations
      .filter((r) => r.status === "waitlisted")
      .sort((a, b) => new Date(a.waitlistedAt ?? 0).getTime() - new Date(b.waitlistedAt ?? 0).getTime())
      .map((r, i) => [r.id, i + 1] as const),
  );

  async function moveToRoom(id: string, roomId: string) {
    if (!roomId) return;
    const res = await fetch(`/api/registrations/${id}/room`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ roomId }) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return toast(json?.error?.message ?? "Couldn't move that entry.", "error");
    const target = rooms.find((x) => x.id === roomId);
    setRegistrations((prev) => prev.map((r) => (r.id === id ? { ...r, roomId, room: r.room ? { ...r.room, id: roomId } : r.room } : r)));
    toast(`Moved to ${target?.label ?? "the room"}.`, "success", 3500);
    router.refresh();
  }
  // Which registration's disqualify panel is open, if any — replaces a
  // window.prompt so the organizer can cite one of the tournament's own
  // rules instead of just typing free text.
  const [disqualifyingId, setDisqualifyingId] = useState<string | null>(null);
  const [dqRuleId, setDqRuleId] = useState("");
  const [dqReason, setDqReason] = useState("");
  const [dqError, setDqError] = useState<string | null>(null);
  const [manualEmail, setManualEmail] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);
  const [manualSubmitting, setManualSubmitting] = useState(false);

  // Club override — bypasses the roster-lock rule, works at any tournament
  // status (spec §4's "organizer is the override valve").
  const [showClubAdd, setShowClubAdd] = useState(false);
  const [clubQuery, setClubQuery] = useState("");
  const [clubResults, setClubResults] = useState<ClubCandidate[]>([]);
  // For a team result: which of its roster members to actually enter.
  const [teamSelection, setTeamSelection] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (!showClubAdd) return;
    const q = clubQuery.trim();
    if (q.length < 2) return;
    const handle = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/tournaments/${tournamentId}/club-entries/search?q=${encodeURIComponent(q)}`
        );
        const json = await res.json();
        setClubResults(json.data ?? []);
        setTeamSelection((prev) => {
          const next = { ...prev };
          for (const c of json.data ?? []) {
            if (c.kind === "team" && !(c.teamId in next)) {
              next[c.teamId] = c.members.map((m: { id: string }) => m.id);
            }
          }
          return next;
        });
      } catch {
        setClubResults([]);
      }
    }, 300);
    return () => clearTimeout(handle);
  }, [clubQuery, showClubAdd, tournamentId]);

  // Derived rather than cleared in the effect: short queries show nothing.
  const shownClubResults = clubQuery.trim().length >= 2 ? clubResults : [];

  function toggleMember(teamId: string, playerId: string) {
    setTeamSelection((prev) => {
      const current = prev[teamId] ?? [];
      const next = current.includes(playerId)
        ? current.filter((id) => id !== playerId)
        : [...current, playerId];
      return { ...prev, [teamId]: next };
    });
  }

  async function submitManualAdd(body: Record<string, unknown>) {
    setManualSubmitting(true);
    setManualError(null);

    const res = await fetch(`/api/tournaments/${tournamentId}/registrations/manual-add`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paymentStatus: "waived", ...body }),
    });

    if (!res.ok) {
      const { error } = await res.json();
      setManualError(error.message);
      setManualSubmitting(false);
      return;
    }

    setManualSubmitting(false);
    // A full reload, not router.refresh() — this component's `registrations`
    // state is a local useState seeded from initialRegistrations, which only
    // reads that prop on first mount. router.refresh() alone re-renders the
    // parent Server Component with fresh data but wouldn't actually update
    // this already-mounted component's local state.
    window.location.reload();
  }

  function handleManualAdd(e: React.FormEvent) {
    e.preventDefault();
    void submitManualAdd({ playerEmail: manualEmail });
  }

  function addClubTeam(teamId: string) {
    const memberPlayerIds = teamSelection[teamId] ?? [];
    if (memberPlayerIds.length === 0) return;
    void submitManualAdd({ clubTeamId: teamId, memberPlayerIds });
  }

  function addClubSolo(playerId: string) {
    void submitManualAdd({ clubPlayerId: playerId });
  }

  async function handleAction(id: string, action: "approve" | "reject") {
    const res = await fetch(`/api/registrations/${id}/${action}`, { method: "POST" });
    if (res.ok) {
      const updated = await res.json();
      setRegistrations((prev) =>
        prev.map((r) => (r.id === id ? { ...r, status: updated.status } : r))
      );
      // A rejection frees a seat, which moves the waiting list up: reload to show who got it.
      if (action === "reject") router.refresh();
    }
  }

  async function setCheckIn(id: string, status: "checked_in" | "no_show" | "pending") {
    const res = await fetch(`/api/registrations/${id}/check-in`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      setRegistrations((prev) => prev.map((r) => (r.id === id ? { ...r, checkInStatus: status } : r)));
    } else {
      alert((await res.json()).error?.message ?? "Couldn't update check-in.");
    }
  }

  function openDisqualify(id: string) {
    setDisqualifyingId(id);
    setDqRuleId("");
    setDqReason("");
    setDqError(null);
  }

  async function submitDisqualify() {
    if (!disqualifyingId || !dqReason.trim()) return;
    setDqError(null);
    const res = await fetch(`/api/registrations/${disqualifyingId}/disqualify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: dqReason.trim(), ruleId: dqRuleId || undefined }),
    });
    if (!res.ok) {
      setDqError((await res.json()).error.message);
      return;
    }
    const updated = await res.json();
    setRegistrations((prev) =>
      prev.map((r) => (r.id === disqualifyingId ? { ...r, status: updated.status } : r))
    );
    setDisqualifyingId(null);
    if (updated.liveRooms > 0) {
      toast(
        `${updated.liveRooms} room${updated.liveRooms === 1 ? " is" : "s are"} open right now and this team has seen the details. Reissue ${updated.liveRooms === 1 ? "it" : "them"} so the old ID and password stop working.`,
        "warning",
        9000
      );
    }
  }

  const manualAddForm = (
    <div className="mb-4">
      <form onSubmit={handleManualAdd} className="flex gap-2">
        <input
          type="email"
          required
          value={manualEmail}
          onChange={(e) => setManualEmail(e.target.value)}
          placeholder="Player's email — manually add them"
          className="flex-1 bg-bk-bg border border-bk-border text-bk-heading text-[12px] font-sans px-3 h-[34px]"
        />
        <button
          type="submit"
          disabled={manualSubmitting}
          className="bg-bk-surface border border-bk-border text-bk-body font-sans text-[11px] uppercase tracking-[0.5px] px-3 disabled:opacity-50"
        >
          {manualSubmitting ? "Adding..." : "Add player"}
        </button>
      </form>

      <button
        type="button"
        onClick={() => setShowClubAdd((v) => !v)}
        className="font-sans text-bk-muted text-[11px] underline mt-1.5"
      >
        {showClubAdd ? "Hide" : "Add a club team or player instead"}
      </button>

      {showClubAdd && (
        <div className="bg-bk-surface border border-bk-border p-3 mt-2 flex flex-col gap-2">
          <p className="font-sans text-bk-muted text-[11px]">
            Bypasses registration status/limits — the organizer override valve.
          </p>
          <input
            value={clubQuery}
            onChange={(e) => setClubQuery(e.target.value)}
            placeholder={mode === "solo" ? "Search club or player name" : "Search club or team name"}
            className="w-full bg-bk-bg border border-bk-border text-bk-heading text-[12px] font-sans px-3 h-[34px]"
          />
          {shownClubResults.map((c) =>
            c.kind === "solo" ? (
              <div
                key={c.playerId}
                className="flex items-center justify-between bg-bk-bg border border-bk-border px-3 py-2"
              >
                <span className="font-sans text-[12px] text-bk-body">
                  {c.playerName} <span className="text-bk-muted">· {c.clubName}</span>
                </span>
                <button
                  type="button"
                  disabled={manualSubmitting}
                  onClick={() => addClubSolo(c.playerId)}
                  className="bg-bk-surface border border-bk-border text-bk-body font-sans text-[10px] uppercase tracking-[0.5px] px-2 py-1 disabled:opacity-50"
                >
                  Add
                </button>
              </div>
            ) : (
              <div key={c.teamId} className="bg-bk-bg border border-bk-border px-3 py-2">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-sans text-[12px] text-bk-body">
                    {c.teamName} <span className="text-bk-muted">· {c.clubName}</span>
                  </span>
                  <button
                    type="button"
                    disabled={manualSubmitting || (teamSelection[c.teamId] ?? []).length === 0}
                    onClick={() => addClubTeam(c.teamId)}
                    className="bg-bk-surface border border-bk-border text-bk-body font-sans text-[10px] uppercase tracking-[0.5px] px-2 py-1 disabled:opacity-50"
                  >
                    Add
                  </button>
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {c.members.map((m) => (
                    <label
                      key={m.id}
                      className="flex items-center gap-1 font-sans text-[11px] text-bk-muted"
                    >
                      <input
                        type="checkbox"
                        checked={(teamSelection[c.teamId] ?? []).includes(m.id)}
                        onChange={() => toggleMember(c.teamId, m.id)}
                      />
                      {m.name}
                      {m.role === "substitute" && " (sub)"}
                    </label>
                  ))}
                </div>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );

  if (registrations.length === 0) {
    return (
      <div>
        {manualAddForm}
        {manualError && <p className="text-bk-live text-[11px] font-sans mb-3">{manualError}</p>}
        <EmptyState compact icon={EmptyIcons.users} title="No registrations yet" hint="Entries will appear here as players register." />
      </div>
    );
  }

  return (
    <div>
      {manualAddForm}
      {manualError && <p className="text-bk-live text-[11px] font-sans mb-3">{manualError}</p>}
      <div className="flex flex-col gap-2">
        {registrations.map((r) => {
        const name = r.teamEntry?.name ?? r.player?.user.displayName ?? "Unknown";
        return (
          <div
            key={r.id}
            className="bg-bk-surface border border-bk-border p-3 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="min-w-0">
              <p className="font-sans font-bold text-bk-heading text-sm break-words">{name}</p>
              <div className="flex flex-wrap items-center gap-2 mt-1">
                <span className={`font-sans font-bold text-[10px] uppercase tracking-[1px] px-2 py-1 ${STATUS_BADGE[r.status] ?? "bg-bk-surface-hover text-bk-muted"}`}>
                  {r.status === "waitlisted" ? `waiting list #${queuePlace.get(r.id) ?? "?"}` : r.status}
                </span>
                {r.room && ["pending", "approved"].includes(r.status) && (
                  <span className="font-sans font-bold text-[10px] uppercase tracking-[1px] px-2 py-1 bg-bk-surface-hover text-bk-body">
                    {roomLabel(r.room)}
                  </span>
                )}
                {r.status === "pending" && r.payDueAt && !r.paymentProofUrl && (
                  <span
                    title="A seat opened for this team off the waiting list. If it doesn't pay by this time, the seat goes to the next team."
                    className="font-sans font-bold text-[10px] uppercase tracking-[1px] px-2 py-1 bg-bk-amber/15 text-bk-amber"
                  >
                    Payment due {new Date(r.payDueAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                  </span>
                )}
                {rooms.length > 1 && ["pending", "approved"].includes(r.status) && (
                  <select
                    aria-label={`Move ${name} to another room`}
                    value=""
                    onChange={(e) => void moveToRoom(r.id, e.target.value)}
                    className="bg-bk-bg border border-bk-border text-bk-body text-[11px] font-sans px-2 h-[28px]"
                  >
                    <option value="">Move to room…</option>
                    {rooms.filter((x) => x.id !== r.roomId && x.seatsLeft > 0).map((x) => (
                      <option key={x.id} value={x.id}>{x.label} ({x.seatsLeft} left)</option>
                    ))}
                  </select>
                )}
                {consent && consent[r.id] && (
                  <span
                    title="Parental consent (players under 18)"
                    className={`font-sans font-bold text-[10px] uppercase tracking-[1px] px-2 py-1 ${CONSENT_CHIP[consent[r.id]].cls}`}
                  >
                    {CONSENT_CHIP[consent[r.id]].label}
                  </span>
                )}
                {r.paymentProofUrl && (
                  <a
                    href={`/api/proofs/registration/${r.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-bk-gold-light text-[11px] font-sans underline"
                  >
                    View payment proof
                  </a>
                )}
                {r.paymentProofUrl && r.status !== "rejected" && (
                  <a href={`/disputes/new?registrationId=${r.id}`} className="text-bk-muted text-[11px] font-sans underline">
                    Dispute this payment
                  </a>
                )}
                {r.paymentReference && <span className="font-mono text-[11px] text-bk-heading">ID {r.paymentReference}</span>}
                {(r.paymentProofUrl || r.paymentReference) && <DuplicateProofBadge match={duplicates[r.id]} scope="organizer" />}
                {r.institutionProofPath && <InstitutionProofLink path={r.institutionProofPath} />}
              </div>
              {r.routedInstitution && (
                <p className="font-sans text-[11px] text-bk-muted mt-1">
                  Co-host queue: {r.routedInstitution.name}
                  {r.institutionApprovedAt && r.status === "pending" && " · eligibility approved, waiting for your payment check"}
                </p>
              )}
              {isLan && r.status === "approved" && (
                <div className="flex flex-wrap items-center gap-2 mt-2">
                  <span
                    className={`font-sans text-[10px] uppercase tracking-[0.5px] px-1.5 py-0.5 ${
                      r.checkInStatus === "checked_in"
                        ? "bg-bk-live/20 text-bk-live"
                        : r.checkInStatus === "no_show"
                          ? "bg-bk-live/10 text-bk-live"
                          : "bg-bk-surface border border-bk-border text-bk-muted"
                    }`}
                  >
                    {r.checkInStatus === "checked_in" ? "Checked in" : r.checkInStatus === "no_show" ? "No-show" : "Not here yet"}
                  </span>
                  {r.checkInStatus !== "checked_in" && (
                    <button
                      type="button"
                      onClick={() => setCheckIn(r.id, "checked_in")}
                      className={buttonClass("primary", "sm", "")}
                    >
                      Check in
                    </button>
                  )}
                  {r.checkInStatus === "pending" && (
                    <button
                      type="button"
                      onClick={() => setCheckIn(r.id, "no_show")}
                      className="inline-flex items-center justify-center h-[40px] sm:h-[34px] px-3 font-sans font-bold text-[11px] uppercase tracking-[1.2px] border border-bk-live/60 text-bk-live hover:bg-bk-live/10"
                    >
                      No-show
                    </button>
                  )}
                  {r.checkInStatus !== "pending" && (
                    <button
                      type="button"
                      onClick={() => setCheckIn(r.id, "pending")}
                      className="font-sans text-[11px] underline text-bk-muted"
                    >
                      Undo
                    </button>
                  )}
                </div>
              )}
            </div>
            {r.status === "pending" && (
              <div className="flex gap-2">
                <button
                  onClick={() => handleAction(r.id, "approve")}
                  className={buttonClass("primary", "sm", "")}
                >
                  Approve
                </button>
                <button
                  onClick={() => handleAction(r.id, "reject")}
                  className="inline-flex items-center justify-center h-[40px] sm:h-[34px] px-3 font-sans font-bold text-[11px] uppercase tracking-[1.2px] border border-bk-live/60 text-bk-live hover:bg-bk-live/10"
                >
                  Reject
                </button>
              </div>
            )}
            {r.status === "approved" && (
              <div className="flex flex-wrap items-center gap-3">
                <ResultInput
                  registrationId={r.id}
                  initialPlacement={r.placement}
                  initialPoints={r.points}
                />
                <button
                  onClick={() => openDisqualify(r.id)}
                  className="inline-flex items-center justify-center h-[40px] sm:h-[34px] px-3 font-sans font-bold text-[11px] uppercase tracking-[1.2px] border border-bk-live/60 text-bk-live hover:bg-bk-live/10"
                >
                  Disqualify
                </button>
              </div>
            )}
            {(r.status === "approved" || r.status === "disqualified") && (
              <PenaltyControls
                registrationId={r.id}
                status={r.status}
                role="host"
                myInstitutionId={myInstitutionId}
                policy={noShowPolicy}
                penalties={r.penalties ?? []}
                allowDisqualify={false}
              />
            )}
          </div>
        );
      })}

      {disqualifyingId && (
        <div className="bg-bk-surface border border-bk-live p-3 mt-2 flex flex-col gap-2">
          <p className="font-sans text-bk-heading text-[13px]">Disqualify this registration</p>
          {rules.length > 0 && (
            <select
              value={dqRuleId}
              onChange={(e) => setDqRuleId(e.target.value)}
              className="w-full bg-bk-bg border border-bk-border text-bk-heading text-[12px] font-sans px-3 h-[34px]"
            >
              <option value="">No specific rule cited</option>
              {rules.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title ?? r.description}
                </option>
              ))}
            </select>
          )}
          <textarea
            value={dqReason}
            onChange={(e) => setDqReason(e.target.value)}
            placeholder="Reason for disqualification"
            rows={2}
            className="w-full bg-bk-bg border border-bk-border text-bk-heading text-[12px] font-sans px-3 py-2"
          />
          {dqError && <p className="text-bk-live text-[12px] font-sans">{dqError}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={!dqReason.trim()}
              onClick={() => void submitDisqualify()}
              className="bg-bk-live text-white font-sans font-bold text-[11px] tracking-[0.5px] uppercase px-3 py-1.5 disabled:opacity-50"
            >
              Confirm disqualification
            </button>
            <button
              type="button"
              onClick={() => setDisqualifyingId(null)}
              className="border border-bk-border text-bk-body font-sans text-[11px] uppercase tracking-[0.5px] px-3 py-1.5"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
