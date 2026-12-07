// GET   /api/organizer/tournaments/:id/group-draw  — approved / pending counts, the groups and who is in them
// POST  /api/organizer/tournaments/:id/group-draw  — { groupCount, capacity } make the groups (if there are none)
//                                                    and draw every approved team into them; with groups already
//                                                    there it reshuffles into those
// PATCH /api/organizer/tournaments/:id/group-draw  — { groupsAnnounceAt } the date shown publicly (null clears it)
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { drawError } from "@/lib/group-draw-http";
import { drawGroups, getGroupDrawState, setGroupsAnnounceAt } from "@/lib/services/group-draw";

type Ctx = { params: Promise<{ id: string }> };
const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(_request: Request, { params }: Ctx) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const result = await getGroupDrawState(auth.organizerProfile.id, (await params).id);
  if (result.error) return drawError(result.error, result.message);
  return NextResponse.json(result.data, { headers: NO_STORE });
}

export async function POST(request: Request, { params }: Ctx) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => ({}));
  const result = await drawGroups(auth.organizerProfile.id, (await params).id, body && typeof body === "object" ? body : {});
  if (result.error) return drawError(result.error, result.message);
  return NextResponse.json({ groups: result.groups, teams: result.teams, sizes: result.sizes, seed: result.seed });
}

export async function PATCH(request: Request, { params }: Ctx) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;
  const body = (await request.json().catch(() => ({}))) as { groupsAnnounceAt?: unknown };
  let at: Date | null = null;
  if (body.groupsAnnounceAt !== null && body.groupsAnnounceAt !== undefined && body.groupsAnnounceAt !== "") {
    const d = typeof body.groupsAnnounceAt === "string" ? new Date(body.groupsAnnounceAt) : null;
    if (!d || Number.isNaN(d.getTime())) return drawError("invalid", "That announcement date isn't valid.");
    at = d;
  }
  const result = await setGroupsAnnounceAt(auth.organizerProfile.id, (await params).id, at);
  if (result.error) return drawError(result.error, result.message);
  return NextResponse.json({ ok: true });
}
