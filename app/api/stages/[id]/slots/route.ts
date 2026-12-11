// GET /api/stages/:id/slots[?clubTeamId=] — what this stage sells (team games: pass the club team) (public: counts and the viewer's own price only; never who bought)
// PUT /api/stages/:id/slots — organizer sets the sale.
//      Body: { slotCount, slotCurrency, directPriceAmount, comebackPriceAmount, slotSalesCloseAt }
//      A blank (null) price turns that kind of sale off; send all-null to stop selling.
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { requireOrganizer } from "@/lib/auth-helpers";
import { getStageSlotOffer, setStageSlots } from "@/lib/services/stage-slots";
import { dateField, moneyField, slotFail } from "@/lib/stage-slot-http";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const player = user ? await prisma.playerProfile.findUnique({ where: { userId: user.id }, select: { id: true } }) : null;
  const clubTeamId = new URL(req.url).searchParams.get("clubTeamId");
  const offer = await getStageSlotOffer(id, player?.id, clubTeamId);
  if (!offer) return NextResponse.json({ error: { code: "not_found", message: "Stage not found." } }, { status: 404 });
  return NextResponse.json(offer);
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;

  const body = await request.json().catch(() => ({}));
  const direct = moneyField(body.directPriceAmount);
  const comeback = moneyField(body.comebackPriceAmount);
  const close = dateField(body.slotSalesCloseAt);
  const count = body.slotCount === undefined ? undefined : body.slotCount === null || body.slotCount === "" ? null : Number(body.slotCount);
  if (direct === "invalid" || comeback === "invalid" || close === "invalid" || (count !== undefined && count !== null && !Number.isFinite(count))) {
    return NextResponse.json({ error: { code: "validation", message: "Check the numbers and dates you entered." } }, { status: 400 });
  }
  const currency = body.slotCurrency === undefined ? undefined : typeof body.slotCurrency === "string" && body.slotCurrency ? body.slotCurrency.toUpperCase().slice(0, 8) : null;

  const result = await setStageSlots(id, auth.organizerProfile.id, {
    slotCount: count,
    slotCurrency: currency,
    directPriceAmount: direct,
    comebackPriceAmount: comeback,
    slotSalesCloseAt: close,
  });
  if ("error" in result) return slotFail(result);
  return NextResponse.json(result.data);
}
