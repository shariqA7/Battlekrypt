import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { sellerEligibility } from "@/lib/services/id-market";
import { getEnabledCurrencies } from "@/lib/services/currencies";
import SellForm from "./SellForm";

export default async function Sell() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?redirectTo=/marketplace/sell");
  const eligibility = await sellerEligibility(user.id);
  if (!eligibility.ok) return <main className="max-w-xl mx-auto px-4 py-8 text-bk-body"><h1 className="text-2xl font-bold text-bk-heading mb-2">Sell an account</h1><p>{eligibility.message}</p></main>;
  const games = await prisma.game.findMany({ where: { isApproved: true, allowIdSales: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const currencies = await getEnabledCurrencies();
  return <SellForm games={games} currencies={currencies} />;
}
