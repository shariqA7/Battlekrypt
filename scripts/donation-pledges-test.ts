// Pure checks for lib/donation-pledges.ts (no database). Run: npx tsx scripts/donation-pledges-test.ts
import { addMonths, nextDueAfterPayment, reminderAction, cleanPledgeAmount, isPledgeAction } from "../lib/donation-pledges";

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };
const d = (s: string) => new Date(s);
const iso = (x: Date) => x.toISOString().slice(0, 10);

ok("a normal month", iso(addMonths(d("2026-12-15T10:00:00Z"), 1)) === "2027-01-15");
ok("31 Jan + 1 month is the end of February", iso(addMonths(d("2027-01-31T10:00:00Z"), 1)) === "2027-02-28");
ok("leap year February", iso(addMonths(d("2028-01-31T10:00:00Z"), 1)) === "2028-02-29");
ok("december rolls into the next year", iso(addMonths(d("2026-12-31T00:00:00Z"), 1)) === "2027-01-31");
ok("the time of day is kept", addMonths(d("2026-12-15T10:30:00Z"), 1).toISOString() === "2027-01-15T10:30:00.000Z");

const now = d("2026-12-20T00:00:00Z");
ok("paid on time: next due is a month after the due date", iso(nextDueAfterPayment(d("2026-12-18T00:00:00Z"), now)) === "2027-01-18");
ok("paid very late: never in the past, a month from now", iso(nextDueAfterPayment(d("2026-08-01T00:00:00Z"), now)) === "2027-01-20");

const p = (o: object = {}) => ({ status: "active", nextDueAt: d("2026-12-19T00:00:00Z"), remindersSent: 0, lastRemindedAt: null as Date | null, hasPending: false, ...o });
ok("not due yet: nothing", reminderAction(p({ nextDueAt: d("2026-12-21T00:00:00Z") }), now) === "none");
ok("due: first reminder", reminderAction(p(), now) === "remind");
ok("reminded yesterday: wait", reminderAction(p({ remindersSent: 1, lastRemindedAt: d("2026-12-19T00:00:00Z") }), now) === "none");
ok("reminded 3 days ago: remind again", reminderAction(p({ remindersSent: 1, lastRemindedAt: d("2026-12-17T00:00:00Z") }), now) === "remind");
ok("3 reminders sent and 3 days passed: pause", reminderAction(p({ remindersSent: 3, lastRemindedAt: d("2026-12-17T00:00:00Z") }), now) === "pause");
ok("3 reminders sent but too soon: wait", reminderAction(p({ remindersSent: 3, lastRemindedAt: d("2026-12-19T12:00:00Z") }), now) === "none");
ok("a payment waiting for approval stops reminders", reminderAction(p({ hasPending: true }), now) === "none");
ok("paused or cancelled pledges are left alone", reminderAction(p({ status: "paused" }), now) === "none" && reminderAction(p({ status: "cancelled" }), now) === "none");

ok("amounts: 500, 12.5, 12.50 are fine", cleanPledgeAmount(500) === 500 && cleanPledgeAmount("12.5") === 12.5 && cleanPledgeAmount("12.50") === 12.5);
ok("amounts: zero, negative, 3 decimals, text, huge are not", cleanPledgeAmount(0) === null && cleanPledgeAmount(-5) === null && cleanPledgeAmount(1.234) === null && cleanPledgeAmount("abc") === null && cleanPledgeAmount(99_999_999) === null);
ok("actions", isPledgeAction("pause") && isPledgeAction("amount") && !isPledgeAction("delete") && !isPledgeAction(undefined));

console.log(fails === 0 ? "\nAll checks passed." : `\n${fails} check(s) failed.`);
process.exit(fails === 0 ? 0 : 1);
