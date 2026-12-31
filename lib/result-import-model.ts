// Result-screenshot import: what is sent to the vision model and how its answer is read (pure: no network,
// no database). The call itself is in lib/services/result-import.ts.
//
// Cost is mostly OUTPUT tokens, so the answer is asked for in the shortest form: one `rank,name,kills` line
// per player, nothing else. The screenshot is shrunk in the browser before upload (about 1,600 px on the
// long edge), which also cuts the image tokens.

export const RESULT_READ_MODEL = "claude-haiku-5-5";
export const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
export const ANTHROPIC_VERSION = "2023-06-01";
// Plenty for a full lobby (25 teams x 4 players x ~15 tokens); a longer answer means something went wrong.
export const MAX_OUTPUT_TOKENS = 1500;
export const CALL_TIMEOUT_MS = 40_000;

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];
// After the browser shrinks it a screenshot is well under this; the host refuses request bodies above ~4.5 MB.
export const MAX_IMAGE_BYTES = 3_500_000;
export const MIN_IMAGE_BYTES = 2_000;

// US dollars per million tokens. Check these against Anthropic's price list and edit here when it changes:
// they only feed the cost log (costUsd), never what an organizer is charged.
export const PRICE_USD_PER_MTOK = { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 } as const;

export const RESULT_READ_PROMPT = [
  "You read the end-of-match results screen of a mobile battle royale game (for example PUBG Mobile). Reply with data only.",
  "",
  "Write one line for every player row you can see, in the order they appear on screen, in exactly this form:",
  "rank,name,kills",
  "",
  "Rules:",
  "- rank: the team's rank number printed beside that team's block of players. Every player of a team gets the same rank. The winning team may show a medal or crown instead of a number: its rank is 1. If a rank is hidden or unreadable, write ?",
  "- name: the player's name exactly as printed, including any team tag and symbols. Do not translate, correct or shorten it. Keep Arabic, Urdu and other scripts as they are.",
  "- kills: the number printed before the word \"elimination\" or \"eliminations\". \"1 elimination\" is 1 and \"0 eliminations\" is 0. If unreadable, write ?",
  "- Ignore everything that is not a player row: the game logo, buttons such as Continue, menus, backgrounds and any other text.",
  "- The list may be cut off at the top or bottom of the screen. Write only rows you can actually see. Never guess a missing row.",
  "- No headings, no explanations, no code fences, no blank lines.",
  "- If the image is not a results screen, reply with the single word NONE.",
].join("\n");

/** Game names go into the request, so keep them short and plain. */
export function cleanGameName(name: unknown): string {
  return typeof name === "string" ? name.replace(/[^\p{L}\p{N} :'.&+-]/gu, "").trim().slice(0, 40) : "";
}

/** The image type from its first bytes. The type the browser claims is never trusted. */
export function sniffImageType(b: Uint8Array): ImageType | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "image/png";
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

/** The body of the request to the Messages API. The fixed instructions are marked cacheable. */
export function buildRequestBody(imageBase64: string, mediaType: ImageType, gameName: unknown) {
  const game = cleanGameName(gameName);
  return {
    model: RESULT_READ_MODEL,
    max_tokens: MAX_OUTPUT_TOKENS,
    temperature: 0,
    system: [{ type: "text", text: RESULT_READ_PROMPT, cache_control: { type: "ephemeral" } }],
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: mediaType, data: imageBase64 } },
          { type: "text", text: game ? `Game: ${game}. Read this results screenshot.` : "Read this results screenshot." },
        ],
      },
    ],
  };
}

export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);

/** Text, token counts and whether the answer was cut off, from the API's JSON. Null if it isn't an answer. */
export function parseModelResponse(json: unknown): { text: string; usage: ModelUsage; truncated: boolean } | null {
  if (!json || typeof json !== "object") return null;
  const j = json as { content?: unknown; usage?: Record<string, unknown>; stop_reason?: unknown };
  if (!Array.isArray(j.content)) return null;
  const text = j.content
    .filter((b): b is { type: string; text: string } => !!b && typeof b === "object" && (b as { type?: unknown }).type === "text" && typeof (b as { text?: unknown }).text === "string")
    .map((b) => b.text)
    .join("\n");
  const u = j.usage ?? {};
  return {
    text,
    usage: {
      inputTokens: num(u.input_tokens),
      outputTokens: num(u.output_tokens),
      cacheReadTokens: num(u.cache_read_input_tokens),
      cacheWriteTokens: num(u.cache_creation_input_tokens),
    },
    truncated: j.stop_reason === "max_tokens",
  };
}

/** What one call cost in US dollars (6 decimals), for the cost log. */
export function estimateCostUsd(u: ModelUsage): number {
  const p = PRICE_USD_PER_MTOK;
  const usd = (u.inputTokens * p.input + u.outputTokens * p.output + u.cacheReadTokens * p.cacheRead + u.cacheWriteTokens * p.cacheWrite) / 1_000_000;
  return Math.round(usd * 1e6) / 1e6;
}
