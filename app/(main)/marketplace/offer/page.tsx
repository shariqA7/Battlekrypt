import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { getMarketSettings, listOfferOrganizations } from "@/lib/services/id-market";
import { getEnabledCurrencies } from "@/lib/services/currencies";
import SellForm from "../sell/SellForm";

export default async function OfferPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?redirectTo=/marketplace/offer");
  if (!(await getMarketSettings()).enabled) return <main className="max-w-xl mx-auto px-4 py-8 text-bk-body">The marketplace isn’t open yet.</main>;
  const [games, currencies, organizations] = await Promise.all([
    prisma.game.findMany({ where: { isApproved: true, allowIdSales: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    getEnabledCurrencies(),
    listOfferOrganizations(user.id),
  ]);
  return <SellForm games={games} currencies={currencies} organizations={organizations} />;
}
