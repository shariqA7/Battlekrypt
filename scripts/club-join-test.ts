// Pure checks for lib/club-join.ts (no database). Run: npx tsx scripts/club-join-test.ts
import { linkState, cleanLinkOptions, newJoinCode, isJoinCode } from "../lib/club-join";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };

const now = new Date("2026-12-12T12:00:00Z");
const link = (o: object = {}) => ({ revokedAt: null as Date | null, expiresAt: new Date("2026-12-19T12:00:00Z"), uses: 0, maxUses: 10, ...o });
ok("a fresh link is usable", linkState(link(), now) === "ok");
ok("a revoked link is not", linkState(link({ revokedAt: now }), now) === "revoked");
ok("an expired link is not", linkState(link({ expiresAt: new Date("2026-12-12T11:59:59Z") }), now) === "expired");
ok("it expires exactly at the expiry time", linkState(link({ expiresAt: now }), now) === "expired");
ok("a used-up link is not", linkState(link({ uses: 10 }), now) === "used_up" && linkState(link({ uses: 9 }), now) === "ok");
ok("revoked wins over expired", linkState(link({ revokedAt: now, expiresAt: new Date("2020-01-01") }), now) === "revoked");

const d = cleanLinkOptions({});
ok("defaults are 7 days and 10 uses", d.ok && d.expiresInDays === 7 && d.maxUses === 10);
ok("custom values are accepted", cleanLinkOptions({ expiresInDays: "14", maxUses: 5 }).ok);
ok("0 days, 31 days, 0 uses, 101 uses are rejected", !cleanLinkOptions({ expiresInDays: 0 }).ok && !cleanLinkOptions({ expiresInDays: 31 }).ok && !cleanLinkOptions({ maxUses: 0 }).ok && !cleanLinkOptions({ maxUses: 101 }).ok);
ok("fractions and text are rejected", !cleanLinkOptions({ maxUses: 2.5 }).ok && !cleanLinkOptions({ expiresInDays: "soon" }).ok);

const codes = new Set(Array.from({ length: 200 }, () => newJoinCode()));
ok("codes are unique and well formed", codes.size === 200 && [...codes].every(isJoinCode));
ok("junk is not a code", !isJoinCode("short") && !isJoinCode("../../etc/passwd") && !isJoinCode(null) && !isJoinCode("a".repeat(23)));

console.log(fails === 0 ? "\nAll checks passed." : `\n${fails} check(s) failed.`);
process.exit(fails === 0 ? 0 : 1);
