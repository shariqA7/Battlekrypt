import { notFound } from "next/navigation";
import { requireStaffPage } from "@/lib/admin-page";
import { hasAccess } from "@/lib/staff-permissions";
import { getGameForAdmin } from "@/lib/services/games-admin";
import { SectionHeading } from "@/components/ui/Panel";
import { listMapsForGame } from "@/lib/services/tournament-maps";
import GameForm from "../GameForm";
import GameMaps from "../GameMaps";

export const dynamic = "force-dynamic";

export default async function EditGamePage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage("games");
  const game = await getGameForAdmin((await params).id);
  if (!game) notFound();
  const maps = await listMapsForGame(game.id);

  return (
    <div className="space-y-5">
      <SectionHeading>{game.name}</SectionHeading>
      <GameForm
        mode="edit"
        game={game}
        canEdit={hasAccess(staff, "games", "edit")}
        canDelete={staff.role === "super_admin"}
      />
      <GameMaps
        gameId={game.id}
        initial={maps.map((m) => ({ id: m.id, name: m.name, imageUrl: m.imageUrl }))}
        canEdit={hasAccess(staff, "games", "edit")}
      />
    </div>
  );
}
