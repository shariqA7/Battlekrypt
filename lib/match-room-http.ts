import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { banGuard } from "@/lib/services/bans";

// Nothing about a room's credentials may sit in a browser or CDN cache.
export const NO_STORE = { "Cache-Control": "no-store" };

export function jsonError(code: string, message: string, status: number, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error: { code, message, ...extra } }, { status, headers: NO_STORE });
}

/** The signed-in, un-banned player, or the response to send instead. */
export async function requirePlayerForRooms() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { response: jsonError("unauthenticated", "Sign in required.", 401) };

  const banned = await banGuard(user.id);
  if (banned) return { response: banned };

  const playerProfile = await prisma.playerProfile.findUnique({ where: { userId: user.id } });
  if (!playerProfile) return { response: jsonError("not_registered", "You're not registered for this tournament.", 403) };
  return { playerProfile };
}

const ACCESS_MESSAGES: Record<string, [number, string]> = {
  not_found: [404, "Room not found."],
  not_registered: [403, "You're not approved for this tournament."],
  consent_required: [403, "Parental consent is required."],
  lan_no_room: [409, "This is a LAN event: check in at the venue instead of using a room."],
  not_advanced: [403, "Only entries that advanced to this stage can see its rooms."],
};

export function accessError(code: string, message?: string) {
  const [status, fallback] = ACCESS_MESSAGES[code] ?? [403, "Not available."];
  return jsonError(code, message ?? fallback, status);
}
