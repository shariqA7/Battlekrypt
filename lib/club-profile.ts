// Club public page rules (pure, no database).
//   - The extras (banner, About, social links, accent color, pinned trophies) belong to PAID club plans
//     (Plan.limits.enhancedProfile). Everything competitive on the page is the same for every club.
//   - The roster shows IN-GAME names only, never a real name.

export const SOCIAL_PLATFORMS = ["website", "youtube", "twitch", "discord", "instagram", "facebook", "tiktok"] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

const HOSTS: Record<Exclude<SocialPlatform, "website">, string[]> = {
  youtube: ["youtube.com", "youtu.be"],
  twitch: ["twitch.tv"],
  discord: ["discord.gg", "discord.com"],
  instagram: ["instagram.com"],
  facebook: ["facebook.com", "fb.com", "fb.me"],
  tiktok: ["tiktok.com"],
};

export const BIO_MAX = 1000;
export const MAX_PINNED = 3;

/** A clean https URL for a platform, or null when it isn't one (wrong site, http, junk). */
export function cleanSocialUrl(platform: SocialPlatform, raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (!text || text.length > 300) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (platform !== "website") {
    const ok = HOSTS[platform].some((h) => host === h || host.endsWith(`.${h}`));
    if (!ok) return null;
  } else if (!host.includes(".")) {
    return null;
  }
  return url.toString();
}

export function isAccentColor(v: unknown): v is string {
  return typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);
}

export interface ExtrasInput {
  bannerUrl?: unknown;
  bio?: unknown;
  socialLinks?: unknown;
  accentColor?: unknown;
  pinnedTournamentIds?: unknown;
}

export interface CleanExtras {
  bannerUrl?: string | null;
  bio?: string | null;
  socialLinks?: Record<string, string> | null;
  accentColor?: string | null;
  pinnedTournamentIds?: string[];
}

/** Validates only the fields that were sent. Returns the clean values, or the first problem. */
export function cleanExtras(input: ExtrasInput): { ok: true; data: CleanExtras } | { ok: false; message: string } {
  const data: CleanExtras = {};

  if (input.bannerUrl !== undefined) {
    if (input.bannerUrl === null || input.bannerUrl === "") data.bannerUrl = null;
    else if (typeof input.bannerUrl === "string" && /^https:\/\//i.test(input.bannerUrl) && input.bannerUrl.length <= 600) data.bannerUrl = input.bannerUrl;
    else return { ok: false, message: "The banner must be an uploaded image." };
  }

  if (input.bio !== undefined) {
    if (input.bio === null) data.bio = null;
    else if (typeof input.bio === "string") {
      const bio = input.bio.trim();
      if (bio.length > BIO_MAX) return { ok: false, message: `The About text can be at most ${BIO_MAX} characters.` };
      data.bio = bio || null;
    } else return { ok: false, message: "The About text must be text." };
  }

  if (input.socialLinks !== undefined) {
    if (input.socialLinks === null) data.socialLinks = null;
    else if (typeof input.socialLinks === "object" && !Array.isArray(input.socialLinks)) {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(input.socialLinks as Record<string, unknown>)) {
        if (!(SOCIAL_PLATFORMS as readonly string[]).includes(k)) continue;
        if (typeof v === "string" && !v.trim()) continue; // a blank box = no link
        const url = cleanSocialUrl(k as SocialPlatform, v);
        if (!url) return { ok: false, message: k === "website" ? "The website must be a valid https link." : `The ${k} link must be a https link to ${k}.` };
        out[k] = url;
      }
      data.socialLinks = Object.keys(out).length ? out : null;
    } else return { ok: false, message: "Social links are not valid." };
  }

  if (input.accentColor !== undefined) {
    if (input.accentColor === null || input.accentColor === "") data.accentColor = null;
    else if (isAccentColor(input.accentColor)) data.accentColor = input.accentColor.toLowerCase();
    else return { ok: false, message: "Choose a color like #1d9e75." };
  }

  if (input.pinnedTournamentIds !== undefined) {
    if (!Array.isArray(input.pinnedTournamentIds) || input.pinnedTournamentIds.some((x) => typeof x !== "string")) {
      return { ok: false, message: "Pinned trophies are not valid." };
    }
    const ids = [...new Set(input.pinnedTournamentIds as string[])];
    if (ids.length > MAX_PINNED) return { ok: false, message: `You can pin up to ${MAX_PINNED} trophies.` };
    data.pinnedTournamentIds = ids;
  }
  return { ok: true, data };
}

export interface NameSighting {
  playerId: string;
  gameId: string;
  name: string | null;
  at: Date | null;
}

/**
 * The in-game name to show for a player in a game: the newest one they used in a tournament of that game.
 * Falls back to the player's platform username, then "Player". A real name is never used.
 */
export function pickInGameName(sightings: NameSighting[], playerId: string, gameId: string, username: string | null): string {
  const mine = sightings
    .filter((s) => s.playerId === playerId && s.gameId === gameId && s.name && s.name.trim())
    .sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0));
  return mine[0]?.name?.trim() || username?.trim() || "Player";
}
