"use client";

// Player: buy a place in a later stage (semis, finals...) in advance.
//   Not in the tournament -> you buy straight into the stage ("direct entry").
//   Knocked out           -> you buy back in ("comeback").
// The server decides which one you are. Only YOU see which kind it is, and nobody else is ever told you bought a slot.
// Duo and squad games are bought for one of your club's teams.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import FileUpload from "@/components/ui/FileUpload";
import { formatMoney } from "@/lib/money";
import { toast } from "@/lib/toast";

interface Offer {
  selling: boolean;
  stageName?: string;
  currency?: string | null;
  remaining?: number;
  closesAt?: string | null;
  open?: boolean;
  directPrice?: number | null;
  comebackPrice?: number | null;
  needsTeam?: boolean;
  canBuy?: boolean;
  kind?: "direct" | "comeback";
  price?: number | null;
  message?: string;
  mine?: { purchaseId: string; status: string; kind: string };
}
interface TeamOption {
  id: string;
  name: string;
  members: { id: string; name: string; role: string }[];
}

const inputClass = "w-full bg-bk-bg border border-bk-border text-bk-heading text-[13px] font-sans px-3 h-[38px]";
const labelClass = "block font-sans text-[11px] tracking-[0.8px] uppercase text-bk-muted mb-1.5 mt-4";
const primaryBtn = "bg-bk-primary text-bk-on-primary font-sans font-bold text-[12px] tracking-[0.8px] uppercase py-2 px-4 disabled:opacity-50";

function StageOffer({
  stage,
  teamGame,
  teams,
  teamId,
  maxMembers,
  paymentInstructions,
}: {
  stage: { id: string; name: string };
  teamGame: boolean;
  teams: TeamOption[];
  teamId: string;
  maxMembers: number;
  paymentInstructions: string | null;
}) {
  const router = useRouter();
  const [offer, setOffer] = useState<Offer | null>(null);
  const [proof, setProof] = useState("");
  const [reference, setReference] = useState("");
  const [members, setMembers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const q = teamGame && teamId ? `?clubTeamId=${encodeURIComponent(teamId)}` : "";
    fetch(`/api/stages/${stage.id}/slots${q}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((o) => live && setOffer(o));
    return () => {
      live = false;
    };
  }, [stage.id, teamGame, teamId]);

  if (!offer || !offer.selling) return null;
  const team = teams.find((t) => t.id === teamId);
  const closes = offer.closesAt ? new Date(offer.closesAt).toLocaleString() : null;

  async function buy() {
    setError(null);
    if (!proof) return setError("Upload your payment screenshot first.");
    if (!reference.trim()) return setError("Enter the transaction ID from your payment.");
    if (teamGame && offer?.kind === "direct" && members.length === 0) return setError("Choose who plays.");
    setBusy(true);
    const res = await fetch(`/api/stages/${stage.id}/slots/purchase`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        paymentProofUrl: proof,
        paymentReference: reference.trim(),
        clubTeamId: teamGame ? teamId : undefined,
        memberPlayerIds: teamGame && offer?.kind === "direct" ? members : undefined,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      return setError(j.error?.message ?? "Couldn't send that. Try again.");
    }
    toast("Sent. The organizer will confirm your slot once they've checked your payment.");
    router.refresh();
    setOffer({ ...offer!, mine: { purchaseId: "", status: "pending", kind: offer!.kind ?? "direct" } });
  }

  return (
    <div className="border border-bk-border bg-bk-surface p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-sans font-bold text-[16px] text-bk-heading">{stage.name}</p>
        <span className="font-sans text-[12px] text-bk-muted">
          {offer.remaining} slot{offer.remaining === 1 ? "" : "s"} left{closes ? ` · sales close ${closes}` : ""}
        </span>
      </div>

      {offer.mine ? (
        <p className="font-sans text-[13px] text-bk-body mt-3">
          {offer.mine.status === "approved" ? "Your slot is confirmed." : "Your slot is waiting for the organizer to confirm your payment."}
        </p>
      ) : teamGame && !teamId ? (
        <p className="font-sans text-[13px] text-bk-muted mt-3">Choose your club team above to see your price.</p>
      ) : offer.canBuy === false && offer.message ? (
        <p className="font-sans text-[13px] text-bk-muted mt-3">{offer.message}</p>
      ) : offer.canBuy ? (
        <>
          <p className="font-sans text-[13px] text-bk-body mt-3">
            {offer.kind === "comeback" ? "Buy back in to this stage." : "Skip ahead and enter this stage directly."}{" "}
            <span className="font-mono text-bk-gold-light">{formatMoney(offer.price ?? 0, offer.currency ?? "USD")}</span>
          </p>
          {teamGame && offer.kind === "direct" && team && (
            <>
              <label className={labelClass}>Who plays (up to {Number.isFinite(maxMembers) ? maxMembers : "any number"})</label>
              <div className="flex flex-col gap-1.5">
                {team.members.map((m) => (
                  <label key={m.id} className="flex items-center gap-2 font-sans text-[13px] text-bk-body cursor-pointer">
                    <input
                      type="checkbox"
                      checked={members.includes(m.id)}
                      disabled={!members.includes(m.id) && members.length >= maxMembers}
                      onChange={(e) => setMembers(e.target.checked ? [...members, m.id] : members.filter((x) => x !== m.id))}
                      className="w-4 h-4"
                    />
                    {m.name}
                    {m.role === "substitute" ? " (sub)" : ""}
                  </label>
                ))}
              </div>
            </>
          )}
          {paymentInstructions && (
            <div className="bg-bk-bg border border-bk-gold-light/40 px-3 py-2.5 mt-4">
              <p className="font-sans text-[11px] tracking-[0.8px] uppercase text-bk-gold-light mb-1">How to pay</p>
              <p className="font-sans text-[13px] text-bk-heading whitespace-pre-wrap">{paymentInstructions}</p>
            </div>
          )}
          <label className={labelClass}>Proof of payment</label>
          <FileUpload bucket="payment-proofs" isPrivate ownerFolder pathPrefix="payment-proofs" label="Upload payment screenshot" onUploaded={setProof} />
          <label className={labelClass}>Transaction ID</label>
          <input className={inputClass} value={reference} maxLength={120} autoComplete="off" placeholder="From your payment receipt" onChange={(e) => setReference(e.target.value)} />
          {error && <p role="alert" className="font-sans text-[12px] text-bk-danger mt-3">{error}</p>}
          <button type="button" disabled={busy} onClick={buy} className={`${primaryBtn} mt-4`}>
            {busy ? "Sending…" : "Buy this slot"}
          </button>
        </>
      ) : (
        <p className="font-sans text-[13px] text-bk-muted mt-3">{offer.open === false ? "Sales for this stage are closed." : "This slot isn't available to you."}</p>
      )}
    </div>
  );
}

export default function StageSlotBuy({
  tournamentId,
  stages,
  teamGame,
  maxMembers,
  paymentInstructions,
  signedIn,
}: {
  tournamentId: string;
  stages: { id: string; name: string }[];
  teamGame: boolean;
  maxMembers: number;
  paymentInstructions: string | null;
  signedIn: boolean;
}) {
  const [teams, setTeams] = useState<TeamOption[]>([]);
  const [teamId, setTeamId] = useState("");

  useEffect(() => {
    if (!teamGame || !signedIn) return;
    fetch(`/api/tournaments/${tournamentId}/club-entries/options`)
      .then((r) => (r.ok ? r.json() : null))
      .then((o) => setTeams(o?.teams ?? []))
      .catch(() => setTeams([]));
  }, [tournamentId, teamGame, signedIn]);

  return (
    <div className="mt-6">
      <p className="font-sans text-[13px] text-bk-body mb-4 max-w-2xl">
        Places in these stages are on sale. Buy one to play the stage without going through the earlier ones, or to come back after being knocked out.
      </p>
      {!signedIn ? (
        <p className="font-sans text-[13px] text-bk-muted">Sign in to see your price.</p>
      ) : teamGame ? (
        <div className="mb-4 max-w-sm">
          <label className={labelClass}>Your club team</label>
          {teams.length === 0 ? (
            <p className="font-sans text-[13px] text-bk-muted">You need to be the owner or on the roster of a club team for this game.</p>
          ) : (
            <select className={inputClass} value={teamId} onChange={(e) => setTeamId(e.target.value)}>
              <option value="">Choose a team</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          )}
        </div>
      ) : null}
      {signedIn && (
        <div className="flex flex-col gap-4">
          {stages.map((s) => (
            <StageOffer key={s.id} stage={s} teamGame={teamGame} teams={teams} teamId={teamId} maxMembers={maxMembers} paymentInstructions={paymentInstructions} />
          ))}
        </div>
      )}
    </div>
  );
}
