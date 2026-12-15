"use client";
// Loads one Monetag tag (in-page push or vignette), only on public browsing pages. The server
// decides whether ads are on at all (switch in Admin > Ads, ad-free accounts, EU rule); this
// decides WHERE. Never on payment/join, login, dashboards, admin, club or organizer pages.
import { useEffect } from "react";
import { usePathname } from "next/navigation";

const BROWSE = [/^\/$/, /^\/tournaments\/?$/, /^\/tournaments\/[^/]+\/?$/, /^\/rankings(\/|$)/, /^\/players(\/|$)/, /^\/organizers(\/|$)/];
export const monetagAllowedOn = (path: string) => BROWSE.some((re) => re.test(path));

export default function MonetagTag({ zoneId, src }: { zoneId: string; src: string }) {
  const path = usePathname();
  const allowed = monetagAllowedOn(path);
  useEffect(() => {
    if (!allowed) return;
    const s = document.createElement("script");
    s.dataset.zone = zoneId;
    s.src = src;
    s.async = true;
    document.body.appendChild(s);
    return () => { s.remove(); };
  }, [allowed, zoneId, src]);
  return null;
}
