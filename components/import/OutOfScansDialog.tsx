"use client";

// Shown when the organizer has no screenshot scans left: Cancel, or go to the plans page, where they can
// upgrade their plan or buy a pack of scans.
import Link from "next/link";

export default function OutOfScansDialog({ open, onClose, resetsAt, held = 0 }: { open: boolean; onClose: () => void; resetsAt?: string | null; held?: number }) {
  if (!open) return null;
  const when = resetsAt ? new Date(resetsAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4"
      onClick={onClose}
      onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="no-scans-title" className="bg-bk-surface border border-bk-border max-w-md w-full p-5" onClick={(e) => e.stopPropagation()}>
        <h2 id="no-scans-title" className="font-sans font-bold text-[16px] text-bk-heading">No more image imports left</h2>
        <p className="font-sans text-[13px] text-bk-body mt-2">
          You&apos;ve used all your screenshot scans.
          {held > 0 ? ` ${held} screenshot${held === 1 ? " was" : "s were"} not read.` : ""}
          {when ? ` Your plan's scans come back on ${when}.` : ""} You can upgrade your plan or buy a pack of scans.
        </p>
        <div className="flex flex-wrap gap-2 mt-4 justify-end">
          <button type="button" autoFocus onClick={onClose} className="font-sans font-bold text-[12px] tracking-[0.8px] uppercase px-4 min-h-[44px] sm:min-h-[38px] border border-bk-border text-bk-heading hover:border-bk-gold-light">
            Cancel
          </button>
          <Link href="/plans#scans" className="font-sans font-bold text-[12px] tracking-[0.8px] uppercase px-4 min-h-[44px] sm:min-h-[38px] inline-flex items-center bg-bk-primary text-bk-on-primary">
            Upgrade or buy scans
          </Link>
        </div>
      </div>
    </div>
  );
}
