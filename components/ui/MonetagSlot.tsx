// Mounts the Monetag tag when ads are on, the account isn't ad-free, and Monetag is set up.
import { headers } from "next/headers";
import { getAdContext } from "@/lib/ads";
import { adsenseAllowedIn } from "@/lib/ad-rules";
import MonetagTag from "@/components/ui/MonetagTag";

export default async function MonetagSlot() {
  const ctx = await getAdContext();
  if (!ctx.show || !ctx.monetag.zoneId || !ctx.monetag.tagUrl) return null;
  // Same rule as AdSense: no tracking-based ads in the EU/UK/Switzerland until a consent message is live.
  const country = (await headers()).get("x-vercel-ip-country");
  if (!adsenseAllowedIn(country, ctx.adsense.euConsentReady)) return null;
  return <MonetagTag zoneId={ctx.monetag.zoneId} src={ctx.monetag.tagUrl} />;
}
