import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";

// Prize distribution (D3). One row = a finishing-position range and what EACH
// team in that range wins, e.g. {1,1,750000} or {4,8,50000} ("4th-8th, $50,000
// each"). The whole split can't pay out more than the prize pool.

import { parsePrizeTiers, totalPayout, checkAgainstPool, type PrizeTierInput } from "@/lib/prize-tier-rules";
export { parsePrizeTiers, totalPayout, checkAgainstPool };
export type { PrizeTierInput };

// Replace a tournament's split in one transaction (empty list clears it).
export function replacePrizeTiers(tournamentId: string, tiers: PrizeTierInput[]): Prisma.PrismaPromise<unknown>[] {
  return [
    prisma.prizeTier.deleteMany({ where: { tournamentId } }),
    ...(tiers.length
      ? [
          prisma.prizeTier.createMany({
            data: tiers.map((t) => ({ tournamentId, positionFrom: t.from, positionTo: t.to, amount: t.amount })),
          }),
        ]
      : []),
  ];
}

// "1st", "2nd", "3rd", "4th", 11th..13th, 21st ...
export function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

export function placeLabel(from: number, to: number): string {
  return from === to ? `${ordinal(from)} place` : `${ordinal(from)}–${ordinal(to)}`;
}
