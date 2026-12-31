// Shared HTTP helpers for the Game ID marketplace routes.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import type { Fail } from "@/lib/services/id-market";

export function marketFail(r: Fail) {
  return NextResponse.json({ error: { code: r.error, message: r.message } }, { status: r.status });
}

export const isFail = (r: unknown): r is Fail => !!r && typeof r === "object" && "error" in r && "status" in r;

/** Buyers and sellers act through their account; a player profile is made on first use. */
export async function ensurePlayer(userId: string) {
  return (await prisma.playerProfile.findUnique({ where: { userId } })) ?? prisma.playerProfile.create({ data: { userId } });
}
