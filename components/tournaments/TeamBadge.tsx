"use client";

import { useBranding } from "@/components/layout/BrandingProvider";
import Avatar from "@/components/ui/Avatar";
import ThemedImage from "@/components/ui/ThemedImage";
import { PLACEHOLDERS } from "@/lib/placeholders";

// A team's logo and name. A team with no logo shows the club placeholder (the one an admin may have replaced in
// Branding); a solo player shows their photo or the avatar placeholder.
export default function TeamBadge({ name, logoUrl, kind, size = 28 }: { name: string; logoUrl: string | null; kind: "team" | "solo"; size?: number }) {
  const b = useBranding();
  return (
    <span className="inline-flex items-center gap-2.5 min-w-0">
      {kind === "solo" ? (
        <Avatar src={logoUrl} name={name} size={size} />
      ) : (
        <span style={{ width: size, height: size }} className="relative shrink-0 inline-flex overflow-hidden rounded-md border border-bk-border bg-bk-bg">
          <ThemedImage src={logoUrl || b.defaultClubLogoUrl} srcLight={logoUrl ? null : b.defaultClubLogoLightUrl} fallback={PLACEHOLDERS.club} alt={`${name} logo`} />
        </span>
      )}
      <span className="truncate font-sans text-[14px] text-bk-heading">{name}</span>
    </span>
  );
}
