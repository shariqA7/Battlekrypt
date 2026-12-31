import { notFound } from "next/navigation";
import { requireStaffPage } from "@/lib/admin-page";
import { hasAccess } from "@/lib/staff-permissions";
import { getGameForAdmin } from "@/lib/services/games-admin";
import { SectionHeading } from "@/components/ui/Panel";
import { listMapsForGame } from "@/lib/services/tournament-maps";
import GameForm from "../GameForm";
import GameMaps from "../GameMaps";
import IdSalesToggle from "./IdSalesToggle";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function EditGamePage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage("games");
  const game = await getGameForAdmin((await params).id);
  if (!game) notFound();
  const maps = await listMapsForGame(game.id);
  const sales = await prisma.game.findUnique({ where: { id: game.id }, select: { allowIdSales: true } });

  return (
    <div className="space-y-5">
      <SectionHeading>{game.name}</SectionHeading>
      <GameForm
        mode="edit"
        game={game}
        canEdit={hasAccess(staff, "games", "edit")}
        canDelete={staff.role === "super_admin"}
      />
      <IdSalesToggle gameId={game.id} initial={!!sales?.allowIdSales} canEdit={hasAccess(staff, "games", "edit")} />
      <GameMaps
        gameId={game.id}
        initial={maps.map((m) => ({ id: m.id, name: m.name, imageUrl: m.imageUrl }))}
        canEdit={hasAccess(staff, "games", "edit")}
      />
    </div>
  );
}
