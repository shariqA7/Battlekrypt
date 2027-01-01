export const input = "w-full bg-bk-bg border border-bk-border text-bk-heading text-[13px] font-sans px-3 py-2";
export const label = "block font-sans text-[12px] text-bk-muted mb-1 mt-4";
export const primary = "inline-block bg-bk-primary text-bk-on-primary font-sans font-bold text-[13px] py-2 px-4 disabled:opacity-50";
export const ghost = "inline-block border border-bk-border text-bk-heading font-sans text-[13px] py-2 px-4 disabled:opacity-50";
export const panel = "border border-bk-border bg-bk-surface p-4";
export const STATUS: Record<string, string> = {
  pending_review: "Waiting for review", rejected: "Not approved", active: "Live", reserved: "Reserved",
  awarded: "Offered to a bidder", disputed: "In dispute", negotiating: "Waiting for an agreed price", sold: "Sold", ended_unsold: "Ended unsold", cancelled: "Cancelled",
};
export const when = (d: string | Date | null) => (d ? new Date(d).toLocaleString() : "");
