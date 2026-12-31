// Only what a card shows is sent to the browser.
const KEYS = ["id", "slug", "name", "bannerUrl", "type", "mode", "status", "startAt", "competitiveTier", "entryType", "entryFeeAmount", "entryFeeCurrency", "prizePoolAmount", "prizePoolCurrency", "venueType", "venueCity", "audienceScope", "minAge", "country", "registrationCount", "maxTeams"] as const;

export function toCard(t: Record<string, unknown> & { game: { name: string } }) {
  const card: Record<string, unknown> = Object.fromEntries(KEYS.map((k) => [k, t[k]]));
  card.game = { name: t.game.name };
  return JSON.parse(JSON.stringify(card));
}
