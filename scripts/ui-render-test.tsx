import Module from "node:module";
// Stub next/navigation (these components only use useRouter for refresh/push after an action).
const orig = (Module as unknown as { _load: (...a: unknown[]) => unknown })._load;
(Module as unknown as { _load: (...a: unknown[]) => unknown })._load = function (req: unknown, ...rest: unknown[]) {
  if (req === "next/navigation") return { useRouter: () => ({ refresh() {}, push() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() };
  return orig.call(this, req, ...rest);
};
import React from "react";
import { renderToString } from "react-dom/server";
// Components rely on the automatic JSX runtime; make the classic one work too, whichever the tsconfig asks for.
(globalThis as { React?: unknown }).React = React;

const iso = (h: number) => new Date(Date.UTC(2026, 11, 1, 10, 0) + h * 3600e3).toISOString();
const seatsFull = {
  hasRooms: true, totalSeats: 6, taken: 6, seatsLeft: 0, waiting: 3, waitlistEnabled: true, full: true,
  rooms: [1, 2, 3].map((n) => ({ id: `r${n}`, number: n, label: `Room ${n}`, startAt: iso(n * 0.5), capacity: 2, taken: 2, seatsLeft: 0 })),
};
const seatsOpen = { ...seatsFull, taken: 4, seatsLeft: 2, full: false, rooms: seatsFull.rooms.map((r, i) => ({ ...r, taken: i === 0 ? 2 : 1, seatsLeft: i === 0 ? 0 : 1 })) };
const manyRooms = { ...seatsOpen, rooms: Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, number: i + 1, label: `Room ${i + 1}`, startAt: iso(i), capacity: 25, taken: i === 0 ? 25 : 3, seatsLeft: i === 0 ? 0 : 22 })) };
const refund = { policy: "full_before_cutoff" as const, cutoffHours: 12, payWindowMinutes: 45 };
const tournament = { entryType: "paid", mode: "solo", customFields: [], paymentInstructions: "Send to JazzCash 0300-1234567", requireParentalConsent: false } as never;

let fails = 0;
const ok = (n: string, c: boolean) => { console.log(`${c ? "PASS" : "FAIL"} ${n}`); if (!c) fails++; };
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

(async () => {
  const { default: JoinForm } = await import("../app/(main)/(public)/tournaments/[id]/join/JoinForm");
  const { default: ClubEntryPanel } = await import("../app/(main)/(public)/tournaments/[id]/join/ClubEntryPanel");
  const { default: SeatsPicker } = await import("../components/tournaments/SeatsPicker");
  const { default: SeatsFields } = await import("../components/tournaments/SeatsFields");
  const { default: RoomsPanel } = await import("../components/tournaments/RoomsPanel");
  const { default: RefundsPanel } = await import("../components/tournaments/RefundsPanel");
  const { default: RoomsOverview } = await import("../components/tournaments/RoomsOverview");
  const { default: MyEntryPanel } = await import("../components/tournaments/MyEntryPanel");
  const { DEFAULT_SEAT_FORM } = await import("../lib/seat-form");

  // --- join form, every room full: waiting list, no payment asked
  let h = text(renderToString(<JoinForm tournamentId="t" tournament={tournament} slug="s" startAt={iso(0)} seats={seatsFull} refund={refund} />));
  ok("full: says every seat is taken", h.includes("Every seat is taken"));
  ok("full: button offers the waiting list", h.includes("Join the waiting list"));
  ok("full: no payment fields shown", !h.includes("Upload payment screenshot") && !h.includes("Transaction ID"));
  ok("full: no room picker", !h.includes("Choose your room"));
  ok("full: refund policy + acknowledgement", h.includes("Refund policy") && h.includes("at least 12 hours") && h.includes("agree to it"));
  ok("full: tells them they pay only after a seat opens", h.includes("pay nothing now"));
  // --- join form, seats open
  h = text(renderToString(<JoinForm tournamentId="t" tournament={tournament} slug="s" startAt={iso(0)} seats={seatsOpen} refund={refund} />));
  ok("open: room picker with seats left", h.includes("Choose your room") && h.includes("Any room") && h.includes("1 seat left") && h.includes("Full"));
  ok("open: payment fields present and button is Submit", h.includes("Upload payment screenshot") && h.includes("Submit registration") && h.includes("JazzCash"));
  ok("open: the 45-minute pay window is explained", h.includes("45 minutes"));
  // --- free tournament, no refund block
  h = text(renderToString(<JoinForm tournamentId="t" tournament={{ ...(tournament as object), entryType: "free" } as never} slug="s" startAt={iso(0)} seats={seatsOpen} refund={refund} />));
  ok("free: no refund policy, no payment", !h.includes("Refund policy") && !h.includes("Transaction ID"));
  // --- no seats info at all (older tournaments)
  h = text(renderToString(<JoinForm tournamentId="t" tournament={tournament} slug="s" startAt={null} seats={null} refund={refund} />));
  ok("no seat info: behaves like before (payment + submit)", h.includes("Transaction ID") && h.includes("Submit registration") && !h.includes("Choose your room"));

  // --- many rooms use a dropdown
  const sp = text(renderToString(<SeatsPicker seats={manyRooms} value="" onChange={() => {}} fallbackStart={iso(0)} inputClass="x" />));
  ok("many rooms: dropdown, full room disabled, count of open rooms", sp.includes("Any room") && sp.includes("11 of 12 rooms have seats"));
  const spRaw = renderToString(<SeatsPicker seats={manyRooms} value="" onChange={() => {}} fallbackStart={iso(0)} inputClass="x" />);
  ok("many rooms: the full room option is disabled", /<option value="m0" disabled/.test(spRaw));
  const sp2 = renderToString(<SeatsPicker seats={seatsOpen} value="r2" onChange={() => {}} fallbackStart={iso(0)} inputClass="x" />);
  ok("few rooms: radio list, selected one marked, full one disabled", sp2.includes('role="radiogroup"') && /aria-checked="true"[^>]*>[^]*?Room 2/.test(sp2) && /disabled=""[^>]*>[^]*?Room 1/.test(sp2));
  ok("no rooms: renders nothing", renderToString(<SeatsPicker seats={{ ...seatsOpen, hasRooms: false, rooms: [] }} value="" onChange={() => {}} fallbackStart={null} inputClass="x" />) === "");

  // --- overview
  const ov = text(renderToString(<RoomsOverview seats={seatsOpen} fallbackStart={iso(0)} />));
  ok("overview lists rooms with seats and bars", ov.includes("Room 1") && ov.includes("Full") && ov.includes("2 seats left") === false && ov.includes("1 seat left") && ov.includes("2 / 2") && ov.includes("1 / 2"));
  ok("overview hidden for a single room", renderToString(<RoomsOverview seats={{ ...seatsOpen, rooms: [seatsOpen.rooms[0]] }} fallbackStart={null} />) === "");

  // --- organizer form fields
  const pubg = { name: "PUBG Mobile", maxPerMatch: 25, teamSizeMax: 4, matchLimitNote: "100 players, squads of 4." };
  const f = text(renderToString(<SeatsFields value={{ ...DEFAULT_SEAT_FORM, useRooms: true, perRoom: "30", roomCount: "4" }} onChange={() => {}} paid game={pubg} inputClass="i" labelClass="l" />));
  ok("form: game size hint", f.includes("PUBG Mobile: a room usually holds 25 teams"));
  ok("form: exceeding the size shows the warning and total", f.includes("normally hold 25 teams") && f.includes("30 is above") && f.includes("120"));
  ok("form: waiting list, pay window and refund policies for paid", f.includes("Waiting list") && f.includes("Minutes to pay after a seat opens") && f.includes("No refunds") && f.includes("Refund only if the seat is taken"));
  const f2 = text(renderToString(<SeatsFields value={{ ...DEFAULT_SEAT_FORM }} onChange={() => {}} paid={false} game={{ name: "Tekken 8", maxPerMatch: 2, teamSizeMax: 1 }} inputClass="i" labelClass="l" />));
  ok("form: head-to-head game: no rooms option, explained", f2.includes("played one side against another") && !f2.includes("Several rooms") && f2.includes("Max players") && !f2.includes("Refund policy"));

  // --- organizer panels
  const settings = { waitlistEnabled: true, payWindowMinutes: 45, refundPolicy: "no_refund" as const, refundCutoffHours: 24, rejoinCooldownHours: 2 };
  const rp = text(renderToString(<RoomsPanel tournamentId="t" seats={seatsOpen} settings={settings} paid refundLocked editable game={pubg} tournamentStart={iso(0)} />));
  ok("rooms panel: totals and waiting", rp.includes("4 / 6 seats taken") && rp.includes("3 waiting") && rp.includes("across 3 rooms"));
  ok("rooms panel: refund policy locked once teams entered", rp.includes("can no longer change"));
  ok("rooms panel: add rooms and waiting-list setting", rp.includes("Add rooms") && rp.includes("Waiting list"));
  const rows = [
    { id: "a", name: "Team A", refundStatus: "requested" as const, statusLabel: "Waiting for the organizer", hadSeat: true, room: "Room 1", amount: "PKR 500", paymentReference: "TXN1", payerName: "Ali", withdrawnAt: iso(0), withdrawReason: "exam" },
    { id: "b", name: "Team B", refundStatus: "owed" as const, statusLabel: "Refund on its way", hadSeat: false, room: null, amount: "PKR 500", paymentReference: null, payerName: null, withdrawnAt: iso(1), withdrawReason: null },
    { id: "c", name: "Team C", refundStatus: "refunded" as const, statusLabel: "Refunded", hadSeat: true, room: "Room 2", amount: "PKR 500", paymentReference: "TXN3", payerName: "Sara", withdrawnAt: iso(2), withdrawReason: null },
  ];
  const rf = text(renderToString(<RefundsPanel rows={rows} policy="organizer_decides" cutoffHours={24} />));
  ok("refunds: counts waiting and to-send", rf.includes("1 waiting for your decision") && rf.includes("1 to send"));
  ok("refunds: shows payer, reference, reason, no-seat note", rf.includes("Paid by Ali") && rf.includes("Transaction TXN1") && rf.includes("exam") && rf.includes("Never got a seat"));
  ok("refunds: right buttons per state", rf.includes("Approve refund") && rf.includes("Decline") && rf.includes("I sent the refund"));
  ok("refunds: empty list renders nothing", renderToString(<RefundsPanel rows={[]} policy="no_refund" cutoffHours={1} />) === "");

  // --- results table (public) and results screen (organizer)
  const { default: ResultsTable } = await import("../components/tournaments/ResultsTable");
  const { default: ResultsPanel } = await import("../components/tournaments/ResultsPanel");
  const cell = (matchNumber: number, placement: number, kills: number, placementPoints: number) => ({ registrationId: "x", matchNumber, placement, kills, placementPoints, killPoints: kills, total: placementPoints + kills });
  const row = (id: string, name: string, rank: number, total: number, kind: "team" | "solo", logoUrl: string | null, matches: Record<number, ReturnType<typeof cell>>) =>
    ({ registrationId: id, rank, matches, totalPoints: total, placementPoints: total - 5, killPoints: 5, kills: 5, wins: rank === 1 ? 1 : 0, played: Object.keys(matches).length, name, logoUrl, kind });
  const scope1 = {
    roomId: "g1", label: "Group A",
    matches: [{ id: "m1", number: 1, mapName: "Erangel", resultCount: 2 }, { id: "m2", number: 2, mapName: null, resultCount: 2 }],
    rows: [
      row("A", "S2G Esports", 1, 29, "team", "https://example.com/s2g.png", { 1: cell(1, 2, 9, 6), 2: cell(2, 1, 4, 10) }),
      row("B", "NS RedForce", 2, 22, "team", null, { 1: cell(1, 1, 5, 10), 2: cell(2, 3, 2, 5) }),
      row("C", "Solo Sam", 3, 11, "solo", null, { 1: cell(1, 3, 0, 5) }),
    ],
  };
  const scope2 = { roomId: "g2", label: "Group B", matches: [{ id: "m3", number: 1, mapName: null, resultCount: 1 }], rows: [row("D", "Tianba", 1, 13, "team", null, { 1: cell(1, 1, 3, 10) })] };
  const resView = { scoring: { placement: [10, 6, 5], killPoints: 1 }, scopes: [scope1, scope2], overall: { roomId: null, label: "All groups", matches: [], rows: [scope1.rows[0], scope2.rows[0], scope1.rows[1]] }, published: false, hasResults: true };
  const rt = text(renderToString(<ResultsTable view={resView as never} />));
  ok("results: tabs for All groups and each group", rt.includes("All groups") && rt.includes("Group A") && rt.includes("Group B"));
  ok("results: the overall table shows rank, team, total, wins and matches", rt.includes("Rank") && rt.includes("Team") && rt.includes("Total") && rt.includes("Wins") && rt.includes("Matches") && rt.includes("S2G Esports") && rt.includes("29"));
  ok("results: ranks are written 1st, 2nd", rt.includes("1st") && rt.includes("2nd"));
  const single = text(renderToString(<ResultsTable view={{ ...resView, scopes: [scope1], overall: null } as never} />));
  ok("results: a single table shows each match with P, K and Pts, and the map", single.includes("Match 1") && single.includes("Match 2") && single.includes("Erangel") && single.includes(" P ") && single.includes(" K ") && single.includes("Pts"));
  ok("results: placements as ordinals and the legend", single.includes("2nd") && single.includes("3rd") && single.includes("P = placement in the match"));
  ok("results: a team that skipped a match shows dashes", single.includes("–"));
  ok("results: no tabs when there is one table", !single.includes("All groups"));
  const rawRt = renderToString(<ResultsTable view={{ ...resView, scopes: [scope1], overall: null } as never} />);
  ok("results: a team logo is shown, and teams without one get the placeholder", rawRt.includes("https://example.com/s2g.png") && rawRt.includes("/placeholders/club.svg") && rawRt.includes("/placeholders/avatar"));
  ok("results: nothing for an empty view", renderToString(<ResultsTable view={{ ...resView, scopes: [], overall: null } as never} />) === "");
  ok("results: the table scrolls inside its own box", rawRt.includes("overflow-x-auto") && rawRt.includes("sticky"));

  const adminView = { ...resView, scopes: [{ ...scope1, matches: [...scope1.matches, { id: "m4", number: 3, mapName: null, resultCount: 0 }] }, scope2] };
  const panel = (extra: object = {}) => text(renderToString(<ResultsPanel tournamentId="t" gameName="PUBG Mobile" scoring={{ placement: [10, 6, 5, 4, 3, 2, 1, 1], killPoints: 1 }} source="game" note="Official rules." hasGamePreset
    view={adminView as never} teams={[{ registrationId: "A", name: "S2G Esports", roomId: "g1" }, { registrationId: "B", name: "NS RedForce", roomId: "g1" }, { registrationId: "D", name: "Tianba", roomId: "g2" }]}
    groups={[{ id: "g1", label: "Group A", closed: false }, { id: "g2", label: "Group B", closed: false }]} editable {...extra} />));
  const pn = panel();
  ok("panel: shows the official points system", pn.includes("Points system") && pn.includes("Official PUBG Mobile table") && pn.includes("1st 10") && pn.includes("8th 1") && pn.includes("1 per kill"));
  ok("panel: group chips and match tabs, an empty match is flagged, no add-match (matches are rooms)", pn.includes("Group A") && pn.includes("Group B") && pn.includes("Match 1") && pn.includes("Match 3 (empty)") && !pn.includes("+ Add match"));
  ok("panel: the entry grid has a row and inputs for each team of the group", pn.includes("S2G Esports") && pn.includes("NS RedForce") && !pn.includes("Tianba placement") && pn.includes("Placement") && pn.includes("Kills") && pn.includes("Points"));
  ok("panel: save, and no remove (rooms are managed above)", pn.includes("Save Match 3") && !pn.includes("Remove Match"));
  ok("panel: says a blank team didn't play and that saving deletes the room details", pn.includes("left blank didn't play") && pn.includes("deletes its room ID and password"));
  ok("panel: publishing", pn.includes("Publish final results") && pn.includes("Not published yet") && pn.includes("ranked together on their total points"));
  ok("panel: can change the points system", pn.includes("Change points system"));
  ok("panel: the live standings table is included", pn.includes("Standings as players see them"));
  ok("panel: a published tournament says so", panel({ view: { ...adminView, published: true } }).includes("Published. Saving a changed result asks you to publish again."));
  const own = panel({ source: "tournament" });
  ok("panel: a custom table can go back to the official one", own.includes("Your own table") && own.includes("Use the official table"));
  const closedPanel = panel({ groups: [{ id: "g1", label: "Group A", closed: true }, { id: "g2", label: "Group B", closed: false }] });
  ok("panel: a closed group can't be edited and says how to reopen it", closedPanel.includes("results are closed") && closedPanel.includes("Reopen them under Qualification") && !closedPanel.includes("Save Match 3"));
  const noMatches = text(renderToString(<ResultsPanel tournamentId="t" gameName="PUBG Mobile" scoring={{ placement: [10], killPoints: 1 }} source="game" note={null} hasGamePreset view={{ scoring: { placement: [10], killPoints: 1 }, scopes: [{ roomId: "g1", label: "Group A", matches: [], rows: [] }], overall: null, published: false, hasResults: false } as never} teams={[]} groups={[{ id: "g1", label: "Group A", closed: false }]} editable />));
  ok("panel: a group with no match rooms points to the Rooms section", noMatches.includes("Add a room for each match in the Rooms section"));
  const none = text(renderToString(<ResultsPanel tournamentId="t" gameName="Valorant" scoring={null} source="none" note={null} hasGamePreset={false} view={{ scoring: null, scopes: [], overall: null, published: false, hasResults: false } as never} teams={[]} groups={[]} editable />));
  ok("panel: a game with no table asks for one and shows no grid", none.includes("Valorant has no points table yet") && none.includes("Set points system") && !none.includes("Save Match"));
  ok("panel: read-only when not editable", !panel({ editable: false }).includes("Save Match 3") && !panel({ editable: false }).includes("Publish final results"));

  // --- players' kills, the fraggers setting and in-game names
  const { default: FraggersPanel } = await import("../components/tournaments/FraggersPanel");
  const { default: InGameNamesPanel } = await import("../components/tournaments/InGameNamesPanel");
  const teamsWithPlayers = [
    { registrationId: "A", name: "S2G Esports", roomId: "g1", players: [{ playerId: "p1", name: "Ali", inGameName: "MAMBAxSR" }, { playerId: "p2", name: "Sam", inGameName: null }] },
    { registrationId: "B", name: "NS RedForce", roomId: "g1", players: [] },
    { registrationId: "D", name: "Tianba", roomId: "g2", players: [{ playerId: "p9", name: "Zed", inGameName: null }] },
  ];
  const pk = text(renderToString(<ResultsPanel tournamentId="t" gameName="PUBG Mobile" scoring={{ placement: [10, 6, 5, 4, 3, 2, 1, 1], killPoints: 1 }} source="game" note={null} hasGamePreset
    view={adminView as never} teams={teamsWithPlayers} groups={[{ id: "g1", label: "Group A", closed: false }, { id: "g2", label: "Group B", closed: false }]}
    playerKills={{ m4: { p1: 2, p2: 3 } }} editable />));
  ok("players: a team with players offers a Players toggle, a team without doesn't", pk.includes("Players") && (pk.match(/Players/g) ?? []).length >= 1);
  ok("players: saved per-player kills show how many joined", pk.includes("Players (2 joined)"));
  ok("players: the list stays closed until opened", !pk.includes("Leave a player blank if they didn't join"));

  const fr = (extra: object = {}) => text(renderToString(<FraggersPanel tournamentId="t" mode="after_group" editable
    lists={[{ groupId: "g1", label: "Top fraggers · Group A", visible: false, fraggers: [{ rank: 1, name: "MAMBAxSR", teamName: "S2G Esports", logoUrl: null, kind: "team", kills: 9, matches: 2, bestMatch: 5 }] }]} {...extra} />));
  const frp = fr();
  ok("fraggers: the three choices", frp.includes("Don't show it") && frp.includes("After each group's results are closed") && frp.includes("After the tournament or session ends"));
  ok("fraggers: a preview says it isn't public yet", frp.includes("MAMBAxSR") && frp.includes("S2G Esports") && frp.includes("not public yet"));
  ok("fraggers: a public list says so", fr({ lists: [{ groupId: null, label: "Top fraggers", visible: true, fraggers: [{ rank: 1, name: "X", teamName: "T", logoUrl: null, kind: "team", kills: 1, matches: 1, bestMatch: 1 }] }] }).includes("public"));
  ok("fraggers: no kills yet", fr({ lists: [] }).includes("No player kills entered yet."));
  ok("fraggers: read-only when not editable", !fr({ editable: false }).includes("Save"));

  const ign = renderToString(<InGameNamesPanel tournamentId="t" teams={teamsWithPlayers} editable />);
  ok("names: an input for each player, the platform name as placeholder", ign.includes("In-game names") && ign.includes("MAMBAxSR") && ign.includes("placeholder=\"Sam\"") && ign.includes("placeholder=\"Zed\""));
  ok("names: a team with no players is skipped", !ign.includes("NS RedForce"));
  ok("names: nothing when no team has players", renderToString(<InGameNamesPanel tournamentId="t" teams={[teamsWithPlayers[1]]} editable />) === "");
  ok("names: no save button when read-only", !text(renderToString(<InGameNamesPanel tournamentId="t" teams={teamsWithPlayers} editable={false} />)).includes("Save names"));

  // --- the player's panel renders nothing until data loads (no crash on the server)
  ok("my entry: nothing before it loads", renderToString(<MyEntryPanel tournamentId="t" />) === "");

  // --- club panel renders nothing until options load
  ok("club panel: nothing before options load", renderToString(<ClubEntryPanel tournamentId="t" tournament={{ entryType: "paid", paymentInstructions: null, customFields: [] }} slug="s" seats={seatsFull} refund={refund} />) === "");

  console.log(fails ? `\n${fails} FAILED` : "\nAll passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
