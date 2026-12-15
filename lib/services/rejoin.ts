// Applies lib/rejoin-rules.ts: finds the player's latest no-cost cancellation of this session or series.
import { prisma } from "@/lib/prisma";
import { rejoinBlock } from "@/lib/rejoin-rules";

export async function checkRejoin(
  t: { id: string; seriesId: string | null; startAt: Date | null; rejoinCooldownHours: number },
  playerIds: string[], now = new Date(),
) {
  if (t.rejoinCooldownHours <= 0) return null;
  const last = await prisma.registration.findFirst({
    where: {
      OR: [{ playerId: { in: playerIds } }, { teamEntry: { members: { some: { playerId: { in: playerIds } } } } }],
      status: "withdrawn",
      // Only a cancellation that cost nothing: a full refund or a free entry. A half refund or no refund already
      // cost the player. Not the player's doing: the organizer cancelled, or the payment window ran out.
      refundPercent: 100, choiceStatus: null, releaseReason: null,
      withdrawnAt: { gte: new Date(now.getTime() - t.rejoinCooldownHours * 3_600_000) },
      tournament: t.seriesId ? { OR: [{ id: t.id }, { seriesId: t.seriesId }] } : { id: t.id },
    },
    orderBy: { withdrawnAt: "desc" },
    select: { withdrawnAt: true },
  });
  return rejoinBlock(last?.withdrawnAt ?? null, t.startAt, now, t.rejoinCooldownHours);
}
