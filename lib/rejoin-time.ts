// Turns the moment a player may join again into plain words in their own time zone. Safe in the browser.
export function formatRejoinAt(untilIso: string, now: Date = new Date()): string {
  const until = new Date(untilIso);
  const time = until.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const sameDay = until.toDateString() === now.toDateString();
  const when = sameDay ? `today at ${time}` : `${until.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })} at ${time}`;
  const mins = Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 60_000));
  const left = mins < 60 ? `${mins} min` : mins % 60 === 0 ? `${mins / 60} hr` : `${Math.floor(mins / 60)} hr ${mins % 60} min`;
  return `${when} (in ${left})`;
}

/** The message for a failed join: the exact time when the player has to wait, otherwise the server's text. */
export function joinErrorText(error: { code?: string; message?: string; until?: string } | undefined, fallback: string): string {
  if (error?.code === "rejoin_cooldown" && error.until) {
    return `You recently cancelled this session. You can join again ${formatRejoinAt(error.until)}.`;
  }
  return error?.message ?? fallback;
}
