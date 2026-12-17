// Finds an existing club or organization whose name is too close to a new one (lib/name-similarity.ts).
// Names the person already owns are skipped: an organization may keep a same-name club on a paid plan,
// and someone re-registering after a disbandment shouldn't clash with their own old club.
import { prisma } from "@/lib/prisma";
import { isSimilarName } from "@/lib/name-similarity";

export async function findSimilarName(name: string, excludeUserId?: string): Promise<string | null> {
  const [clubs, orgs, applications] = await Promise.all([
    prisma.clubProfile.findMany({ where: { status: { not: "disbanded" } }, select: { clubName: true, userId: true } }),
    prisma.organizerProfile.findMany({ select: { orgName: true, userId: true } }),
    prisma.organizationApplication.findMany({ select: { orgName: true, userId: true } }),
  ]);
  const others = [
    ...clubs.map((c) => ({ name: c.clubName, userId: c.userId })),
    ...orgs.map((o) => ({ name: o.orgName, userId: o.userId })),
    ...applications.map((o) => ({ name: o.orgName, userId: o.userId })),
  ].filter((o) => o.userId !== excludeUserId);
  return others.find((o) => isSimilarName(name, o.name))?.name ?? null;
}

export const similarNameMessage = (existing: string) => `A similar name already exists: ${existing}. Please choose a different name.`;

/** The message for a taken organization name: names the close match when there is one. */
export async function orgNameTakenMessage(name: string, excludeUserId?: string) {
  const existing = await findSimilarName(name, excludeUserId);
  return existing ? similarNameMessage(existing) : "That organization name is already taken.";
}
