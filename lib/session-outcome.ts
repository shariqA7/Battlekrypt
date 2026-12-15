// What happened to a player's entry, in plain terms, and which "My sessions" tab it belongs on.
export type Outcome =
  | "needs_action" | "upcoming" | "completed" | "missed"
  | "cancelled_by_you" | "cancelled_by_organizer" | "not_accepted" | "payment_expired";
export type SessionTab = "upcoming" | "action" | "completed" | "missed" | "cancelled";

export const OUTCOME_LABEL: Record<Outcome, string> = {
  needs_action: "Needs your attention",
  upcoming: "Coming up",
  completed: "You attended",
  missed: "You didn't check in",
  cancelled_by_you: "You cancelled",
  cancelled_by_organizer: "Cancelled by the organizer",
  not_accepted: "Not accepted",
  payment_expired: "Payment time ran out",
};
export const TAB_OF: Record<Outcome, SessionTab> = {
  needs_action: "action", upcoming: "upcoming", completed: "completed", missed: "missed",
  cancelled_by_you: "cancelled", cancelled_by_organizer: "cancelled", not_accepted: "cancelled", payment_expired: "cancelled",
};
export const TAB_LABEL: Record<SessionTab, string> = {
  upcoming: "Upcoming", action: "Needs action", completed: "Completed", missed: "Missed", cancelled: "Cancelled",
};
export const TAB_ORDER: SessionTab[] = ["upcoming", "action", "completed", "missed", "cancelled"];

export function outcomeOf(r: {
  status: string; checkedInAt: Date | null; choiceStatus: string | null; releaseReason: string | null;
  payDueAt: Date | null; paymentProofUrl: string | null; tournament: { status: string };
}): Outcome {
  if (r.tournament.status === "cancelled") return "cancelled_by_organizer";
  if (r.status === "withdrawn") {
    if (r.releaseReason === "payment_window_expired") return "payment_expired";
    return r.choiceStatus ? "cancelled_by_organizer" : "cancelled_by_you";
  }
  if (r.status === "rejected") return "not_accepted";
  if (r.choiceStatus === "pending") return "needs_action";
  if (r.tournament.status === "completed") {
    if (r.status === "approved") return r.checkedInAt ? "completed" : "missed";
    return "not_accepted";
  }
  if (r.status === "pending" && r.payDueAt && !r.paymentProofUrl) return "needs_action";
  return "upcoming";
}
