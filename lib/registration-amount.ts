// What one entry actually paid. A booking with a discount paid less than the list price for each of its
// sessions, so a refund (or a dispute) for that session is for THAT amount. No discount: the entry fee.
type Money = { toString(): string } | number | null | undefined;

export function entryAmount(reg: { paidAmount?: Money }, tournament: { entryFeeAmount?: Money }): number | null {
  const v = reg.paidAmount ?? tournament.entryFeeAmount;
  return v === null || v === undefined ? null : Number(v.toString());
}

/** What a refund pays out: the entry amount times the share that comes back (100 when not set). */
export function refundAmount(reg: { paidAmount?: Money }, tournament: { entryFeeAmount?: Money }, percent: number | null | undefined): number | null {
  const full = entryAmount(reg, tournament);
  return full === null ? null : Math.round(full * (percent ?? 100)) / 100;
}
