"use client";

// Club owner: share a join link, and put yourself on your own team as a player.
import { useEffect, useState } from "react";
import { buttonClass } from "@/components/ui/Button";

interface Team { id: string; name: string; gameName: string }
interface Game { id: string; name: string }
interface Link { id: string; code: string; state: string; role: string; teamName: string | null; gameName: string; uses: number; maxUses: number; expiresAt: string }

const field = "w-full bg-bk-bg border border-bk-border text-bk-heading text-[13px] font-sans px-3 h-[38px]";
const lbl = "block font-sans text-[11px] tracking-[0.8px] uppercase text-bk-muted mb-1.5 mt-4";
const STATE: Record<string, string> = { ok: "Active", revoked: "Switched off", expired: "Expired", used_up: "Used up" };

export default function JoinPanel({ teams, games }: { teams: Team[]; games: Game[] }) {
  const [links, setLinks] = useState<Link[] | null>(null);
  const [reloads, setReloads] = useState(0);
  const [target, setTarget] = useState(teams[0] ? `team:${teams[0].id}` : games[0] ? `game:${games[0].id}` : "");
  const [role, setRole] = useState("player");
  const [days, setDays] = useState("7");
  const [uses, setUses] = useState("10");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/club/join-links")
      .then((r) => (r.ok ? r.json() : []))
      .then((rows) => { if (live) setLinks(rows); })
      .catch(() => { if (live) setLinks([]); });
    return () => { live = false; };
  }, [reloads]);

  const spot = () => {
    const [kind, id] = target.split(":");
    return kind === "team" ? { teamId: id } : { gameId: id };
  };

  async function call(url: string, body: object) {
    setBusy(true);
    setMsg(null);
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setBusy(false);
    if (res.ok) return true;
    const j = await res.json().catch(() => ({}));
    setMsg({ ok: false, text: j.error?.message ?? "Something went wrong." });
    return false;
  }

  async function make() {
    if (await call("/api/club/join-links", { ...spot(), role, expiresInDays: Number(days), maxUses: Number(uses) })) {
      setMsg({ ok: true, text: "Link made. Copy it and send it to your players." });
      setReloads((n) => n + 1);
    }
  }
  async function joinSelf() {
    if (await call("/api/club/join-self", { ...spot(), role })) setMsg({ ok: true, text: "You're on the roster. Set yourself as captain from your team settings if you lead it." });
  }
  async function revoke(id: string) {
    await fetch(`/api/club/join-links/${id}`, { method: "DELETE" });
    setReloads((n) => n + 1);
  }
  async function copy(code: string) {
    await navigator.clipboard.writeText(`${window.location.origin}/join/club/${code}`);
    setCopied(code);
    setTimeout(() => setCopied(null), 2000);
  }

  if (teams.length === 0 && games.length === 0) return <p className="font-sans text-[13px] text-bk-muted">Create a team first, then you can share a link for it.</p>;

  return (
    <div>
      <label className={lbl} htmlFor="join-target">Where do they join?</label>
      <select id="join-target" className={field} value={target} onChange={(e) => setTarget(e.target.value)}>
        {teams.length > 0 && <optgroup label="Teams">{teams.map((t) => <option key={t.id} value={`team:${t.id}`}>{t.name} · {t.gameName}</option>)}</optgroup>}
        {games.length > 0 && <optgroup label="Solo players in a game">{games.map((g) => <option key={g.id} value={`game:${g.id}`}>{g.name}</option>)}</optgroup>}
      </select>
      <label className={lbl} htmlFor="join-role">Role</label>
      <select id="join-role" className={field} value={role} onChange={(e) => setRole(e.target.value)}>
        <option value="player">Player</option>
        <option value="substitute">Substitute (teams only)</option>
      </select>

      <div className="grid grid-cols-2 gap-3">
        <div><label className={lbl} htmlFor="join-days">Link lasts (days)</label><input id="join-days" className={field} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} /></div>
        <div><label className={lbl} htmlFor="join-uses">People who can use it</label><input id="join-uses" className={field} inputMode="numeric" value={uses} onChange={(e) => setUses(e.target.value)} /></div>
      </div>

      {msg && <p role={msg.ok ? "status" : "alert"} className={`font-sans text-[12px] mt-4 ${msg.ok ? "text-bk-teal" : "text-bk-danger"}`}>{msg.text}</p>}
      <div className="flex flex-wrap gap-2 mt-5">
        <button type="button" disabled={busy} onClick={make} className={buttonClass("primary", "md")}>Make a join link</button>
        <button type="button" disabled={busy} onClick={joinSelf} className={buttonClass("outline", "md")}>Join this spot myself</button>
      </div>

      <p className="font-sans font-bold text-bk-heading text-base mt-8 mb-3">Your links</p>
      {links === null ? <p className="font-sans text-[13px] text-bk-muted">Loading…</p> : links.length === 0 ? <p className="font-sans text-[13px] text-bk-muted">No links yet.</p> : (
        <ul className="flex flex-col gap-3">
          {links.map((l) => (
            <li key={l.id} className="border border-bk-border bg-bk-surface p-4">
              <p className="font-sans text-[14px] text-bk-heading break-words">{[l.gameName, l.teamName, l.role === "substitute" ? "substitute" : null].filter(Boolean).join(" · ")}</p>
              <p className="font-sans text-[12px] text-bk-muted mt-1">{STATE[l.state] ?? l.state} · {l.uses}/{l.maxUses} used · until {new Date(l.expiresAt).toLocaleDateString()}</p>
              {l.state === "ok" && (
                <div className="flex flex-wrap gap-2 mt-3">
                  <button type="button" onClick={() => copy(l.code)} className={buttonClass("outline", "sm")}>{copied === l.code ? "Copied" : "Copy link"}</button>
                  <button type="button" onClick={() => revoke(l.id)} className={buttonClass("ghost", "sm")}>Switch off</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
