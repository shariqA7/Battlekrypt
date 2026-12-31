"use client";
import { useState } from "react";
import { panel } from "@/components/marketplace/ui";

export default function IdSalesToggle({ gameId, initial, canEdit }: { gameId: string; initial: boolean; canEdit: boolean }) {
  const [on, setOn] = useState(initial);
  const [error, setError] = useState("");
  async function change(allowed: boolean) {
    setError("");
    const r = await fetch(`/api/admin/games/${gameId}/id-sales`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ allowed }) });
    if (r.ok) setOn(allowed);
    else setError("That didn’t save. Try again.");
  }
  return (
    <div className={panel}>
      <label className="flex gap-2 text-[13px] text-bk-heading">
        <input type="checkbox" checked={on} disabled={!canEdit} onChange={(e) => change(e.target.checked)} />
        Accounts of this game can be listed for sale
      </label>
      <p className="text-[12px] text-bk-muted mt-1">Check the publisher’s account-trading rules before turning this on.</p>
      {error && <p role="alert" className="text-bk-live text-[12px]">{error}</p>}
    </div>
  );
}
