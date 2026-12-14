"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { buttonClass } from "@/components/ui/Button";

export default function JoinButton({ code, clubId, currentClubName }: { code: string; clubId: string; currentClubName: string | null }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function join() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/club-join/${code}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirmLeave: confirm }),
    });
    if (res.ok) return router.push(`/clubs/${clubId}`);
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    setError(j.error?.message ?? "Couldn't join. Try again.");
  }

  return (
    <div>
      {currentClubName && (
        <label className="flex items-start gap-2 font-sans text-[13px] text-bk-body mb-4 cursor-pointer">
          <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="mt-0.5 w-4 h-4" />
          <span>I&apos;m on <strong>{currentClubName}</strong>&apos;s roster. Take me off it and add me to this club.</span>
        </label>
      )}
      {error && <p role="alert" className="font-sans text-[12px] text-bk-danger mb-3">{error}</p>}
      <button type="button" onClick={join} disabled={busy || (!!currentClubName && !confirm)} className={`${buttonClass("primary", "md")} disabled:opacity-50`}>
        {busy ? "Joining…" : "Join the club"}
      </button>
    </div>
  );
}
