"use client";
import { useState } from "react";
import { input, label, primary } from "@/components/marketplace/ui";

type S = { enabled: boolean; needsReview: boolean; feePercent: string; feeMin: string };

export default function MarketSettingsForm({ initial, canEdit }: { initial: S; canEdit: boolean }) {
  const [s, setS] = useState(initial);
  const [message, setMessage] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const r = await fetch("/api/admin/marketplace-settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...s, feePercent: Number(s.feePercent), feeMin: Number(s.feeMin) }) });
    setMessage(r.ok ? "Saved." : (await r.json().catch(() => null))?.error?.message ?? "That didn’t save.");
  }
  const check = (k: "enabled" | "needsReview", text: string) => (
    <label className="flex gap-2 text-[13px] text-bk-heading mt-3">
      <input type="checkbox" checked={s[k]} onChange={(e) => setS({ ...s, [k]: e.target.checked })} />{text}
    </label>
  );
  const number = (k: "feePercent" | "feeMin", text: string) => (
    <label className={label}>{text}
      <input type="number" min="0" step="0.01" required className={`${input} mt-1`} value={s[k]} onChange={(e) => setS({ ...s, [k]: e.target.value })} />
    </label>
  );
  return (
    <form onSubmit={save} className="max-w-md">
      <fieldset disabled={!canEdit}>
        {check("enabled", "Marketplace is open")}
        {check("needsReview", "An admin reviews each listing before it goes live")}
        {number("feePercent", "Fee (% of the sale)")}
        {number("feeMin", "Minimum fee (USD)")}
        <button className={`${primary} mt-4`}>Save</button>
      </fieldset>
      <p role="status" className="text-[13px] mt-2 text-bk-body">{message}</p>
    </form>
  );
}
