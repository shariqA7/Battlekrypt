"use client";

// The paid extras of the public club page: banner, About, social links, accent color, pinned trophies.
import { useState } from "react";
import FileUpload from "@/components/ui/FileUpload";
import { buttonClass } from "@/components/ui/Button";
import { SOCIAL_PLATFORMS, BIO_MAX, MAX_PINNED } from "@/lib/club-profile";

interface Trophy { tournamentId: string; name: string; gameName: string }
interface Initial { bannerUrl: string | null; bio: string | null; socialLinks: Record<string, string>; accentColor: string | null; pinnedTournamentIds: string[]; trophies: Trophy[] }

const field = "w-full bg-bk-bg border border-bk-border text-bk-heading text-[13px] font-sans px-3 h-[38px]";
const label = "block font-sans text-[11px] tracking-[0.8px] uppercase text-bk-muted mb-1.5 mt-5";

export default function ClubProfileEditor({ clubId, initial }: { clubId: string; initial: Initial }) {
  const [banner, setBanner] = useState(initial.bannerUrl ?? "");
  const [bio, setBio] = useState(initial.bio ?? "");
  const [links, setLinks] = useState<Record<string, string>>(initial.socialLinks);
  const [accent, setAccent] = useState(initial.accentColor ?? "");
  const [pinned, setPinned] = useState<string[]>(initial.pinnedTournamentIds);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save() {
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/club/me/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bannerUrl: banner || null, bio: bio || null, socialLinks: links, accentColor: accent || null, pinnedTournamentIds: pinned }),
    });
    setBusy(false);
    if (res.ok) return setMsg({ ok: true, text: "Saved. Your public page is updated." });
    const j = await res.json().catch(() => ({}));
    setMsg({ ok: false, text: j.error?.message ?? "Couldn't save. Try again." });
  }

  return (
    <div>
      <label className={label}>Banner</label>
      {banner && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={banner} alt="" className="w-full h-28 object-cover mb-2" />
      )}
      <FileUpload bucket="tournament-assets" pathPrefix={`club-banners/${clubId}`} preset="photo" label={banner ? "Replace banner" : "Upload banner"} onUploaded={setBanner} />
      {banner && <button type="button" onClick={() => setBanner("")} className="font-sans text-[12px] text-bk-muted underline mt-2">Remove banner</button>}

      <label className={label} htmlFor="club-bio">About ({bio.length}/{BIO_MAX})</label>
      <textarea id="club-bio" value={bio} maxLength={BIO_MAX} onChange={(e) => setBio(e.target.value)} rows={5} className="w-full bg-bk-bg border border-bk-border text-bk-heading text-[13px] font-sans px-3 py-2" placeholder="Who you are and what you play for." />

      <label className={label}>Links</label>
      <div className="flex flex-col gap-2">
        {SOCIAL_PLATFORMS.map((p) => (
          <div key={p} className="flex items-center gap-2">
            <span className="w-[80px] font-sans text-[12px] text-bk-body capitalize shrink-0">{p}</span>
            <input className={field} value={links[p] ?? ""} onChange={(e) => setLinks((prev) => ({ ...prev, [p]: e.target.value }))} placeholder={p === "website" ? "https://yourclub.gg" : `https://${p}.com/...`} />
          </div>
        ))}
      </div>

      <label className={label} htmlFor="club-accent">Accent color</label>
      <div className="flex items-center gap-3">
        <input id="club-accent" type="color" value={/^#[0-9a-f]{6}$/i.test(accent) ? accent : "#1d9e75"} onChange={(e) => setAccent(e.target.value)} className="h-[38px] w-14 bg-bk-bg border border-bk-border" />
        <span className="font-mono text-[12px] text-bk-body">{accent || "none"}</span>
        {accent && <button type="button" onClick={() => setAccent("")} className="font-sans text-[12px] text-bk-muted underline">Clear</button>}
      </div>

      <label className={label}>Pin up to {MAX_PINNED} trophies to the top</label>
      {initial.trophies.length === 0 ? (
        <p className="font-sans text-[13px] text-bk-muted">Your club hasn&apos;t won a tournament yet. Trophies you win will show here.</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {initial.trophies.map((t) => (
            <label key={t.tournamentId} className="flex items-center gap-2 font-sans text-[13px] text-bk-body cursor-pointer">
              <input
                type="checkbox"
                className="w-4 h-4"
                checked={pinned.includes(t.tournamentId)}
                disabled={!pinned.includes(t.tournamentId) && pinned.length >= MAX_PINNED}
                onChange={(e) => setPinned(e.target.checked ? [...pinned, t.tournamentId] : pinned.filter((x) => x !== t.tournamentId))}
              />
              {t.name} <span className="text-bk-muted">· {t.gameName}</span>
            </label>
          ))}
        </div>
      )}

      {msg && <p role={msg.ok ? "status" : "alert"} className={`font-sans text-[12px] mt-5 ${msg.ok ? "text-bk-teal" : "text-bk-danger"}`}>{msg.text}</p>}
      <button type="button" disabled={busy} onClick={save} className={`${buttonClass("primary", "md")} mt-5`}>{busy ? "Saving…" : "Save"}</button>
    </div>
  );
}
