// Pure checks for lib/club-profile.ts (no database). Run: npx tsx scripts/club-profile-test.ts
import { cleanSocialUrl, cleanExtras, isAccentColor, pickInGameName } from "../lib/club-profile";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };

ok("a youtube link is accepted", cleanSocialUrl("youtube", "https://www.youtube.com/@falcon") === "https://www.youtube.com/@falcon");
ok("a bare domain gets https", cleanSocialUrl("twitch", "twitch.tv/falcon") === "https://twitch.tv/falcon");
ok("a link to the wrong site is rejected", cleanSocialUrl("youtube", "https://evil.com/youtube.com") === null);
ok("a look-alike host is rejected", cleanSocialUrl("youtube", "https://notyoutube.com/x") === null && cleanSocialUrl("discord", "https://discord.gg.evil.com/x") === null);
ok("http is rejected", cleanSocialUrl("website", "http://example.com") === null);
ok("javascript links are rejected", cleanSocialUrl("website", "javascript:alert(1)") === null);
ok("credentials in a link are rejected", cleanSocialUrl("website", "https://user:pw@example.com") === null);
ok("a website needs a real host", cleanSocialUrl("website", "https://localhost") === null && cleanSocialUrl("website", "https://falcon.gg") !== null);
ok("subdomains of the platform are fine", cleanSocialUrl("instagram", "https://m.instagram.com/falcon") !== null);
ok("accent colors are #rrggbb only", isAccentColor("#1d9e75") && !isAccentColor("red") && !isAccentColor("#fff") && !isAccentColor("url(x)"));

ok("nothing sent = nothing changed", JSON.stringify(cleanExtras({})) === JSON.stringify({ ok: true, data: {} }));
const good = cleanExtras({ bio: "  We play to win.  ", socialLinks: { youtube: "youtube.com/@f", twitch: "", bogus: "x" }, accentColor: "#AABBCC", pinnedTournamentIds: ["a", "b", "a"] });
ok("good input is cleaned", good.ok && good.data.bio === "We play to win." && good.data.accentColor === "#aabbcc" && good.data.pinnedTournamentIds?.length === 2);
ok("blank and unknown social boxes are dropped", good.ok && JSON.stringify(Object.keys(good.data.socialLinks ?? {})) === JSON.stringify(["youtube"]));
ok("all-blank socials clear the links", cleanExtras({ socialLinks: { youtube: "" } }).ok && (() => { const r = cleanExtras({ socialLinks: { youtube: "" } }); return r.ok && r.data.socialLinks === null; })());
ok("a bad social link is an error", !cleanExtras({ socialLinks: { youtube: "https://evil.com" } }).ok);
ok("a too-long About text is an error", !cleanExtras({ bio: "x".repeat(1001) }).ok);
ok("more than 3 pinned is an error", !cleanExtras({ pinnedTournamentIds: ["1", "2", "3", "4"] }).ok);
ok("a banner must be https", !cleanExtras({ bannerUrl: "http://x.com/a.png" }).ok && cleanExtras({ bannerUrl: "https://x.com/a.png" }).ok && cleanExtras({ bannerUrl: null }).ok);

const at = (d: string) => new Date(d);
const seen = [
  { playerId: "p", gameId: "g", name: "OldTag", at: at("2026-01-01") },
  { playerId: "p", gameId: "g", name: "NewTag", at: at("2026-06-01") },
  { playerId: "p", gameId: "h", name: "OtherGame", at: at("2026-07-01") },
  { playerId: "q", gameId: "g", name: "  ", at: at("2026-07-01") },
];
ok("newest in-game name for that game wins", pickInGameName(seen, "p", "g", "handle") === "NewTag");
ok("another game's name is not used", pickInGameName(seen, "p", "z", "handle") === "handle");
ok("blank names fall back to the username", pickInGameName(seen, "q", "g", "qhandle") === "qhandle");
ok("no name and no username shows 'Player', never a real name", pickInGameName([], "x", "g", null) === "Player");

console.log(fails === 0 ? "\nAll checks passed." : `\n${fails} check(s) failed.`);
process.exit(fails === 0 ? 0 : 1);
