"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import FileUpload from "@/components/ui/FileUpload";
import { Panel } from "@/components/ui/Panel";
import { LAUNCH_CURRENCIES } from "@/lib/money";
import { DAY_NAMES, SERIES_TIMEZONES, describeSchedule } from "@/lib/scrim-series-rules";
import { RULE_ACTIONS, RULE_ACTION_LABELS } from "@/lib/rules";
import { formatMoney } from "@/lib/money";

const skipEmpty = (a: string[]) => a.filter(Boolean);
const input = "w-full bg-bk-bg border border-bk-border text-bk-heading text-[13px] font-sans px-3 h-[38px]";
const label = "block font-sans text-[11px] tracking-[0.8px] uppercase text-bk-muted mb-1.5 mt-4";
const today = () => new Date().toISOString().slice(0, 10);
type Game = { id: string; name: string };

export type SeriesInitial = {
  name: string; description: string; bannerUrl: string; gameId: string; mode: string; maxTeamSize: string; maxTeams: string; playersPerRoom: string;
  entryType: string; entryFeeAmount: string; entryFeeCurrency: string; paymentInstructions: string; rulesText: string;
  timezone: string; startDate: string; endDate: string; daysOfWeek: number[]; slotTimes: string[]; skipDates: string[];
  discountTiers: { minSessions: string; percentOff: string }[];
  prizePoolAmount: string; prizePoolCurrency: string; prizeRows: { from: string; to: string; amount: string }[];
  rules: { title: string; description: string; action: string; penaltyPoints: string }[];
};

// edit: the series already exists. Its game, mode, team size, free-or-paid and start date are fixed. A change
// applies to future sessions nobody has joined yet; sessions that have players keep their original terms.
export default function SeriesForm({
  maxSlots, maxDays, onDone, edit,
}: { maxSlots: number | null; maxDays: number | null; onDone?: () => void; edit?: { id: string; initial: SeriesInitial } }) {
  const router = useRouter();
  const [games, setGames] = useState<Game[]>([]);
  const i = edit?.initial;
  const [f, setF] = useState({
    name: i?.name ?? "", description: i?.description ?? "", bannerUrl: i?.bannerUrl ?? "", gameId: i?.gameId ?? "", mode: i?.mode ?? "squad",
    maxTeamSize: i?.maxTeamSize ?? "4", maxTeams: i?.maxTeams ?? "20", playersPerRoom: i?.playersPerRoom ?? "",
    entryType: i?.entryType ?? "free", entryFeeAmount: i?.entryFeeAmount ?? "", entryFeeCurrency: i?.entryFeeCurrency ?? "PKR",
    paymentInstructions: i?.paymentInstructions ?? "", rulesText: i?.rulesText ?? "",
    timezone: i?.timezone ?? "Asia/Karachi", startDate: i?.startDate ?? today(), endDate: i?.endDate ?? "", nonStop: edit ? !i?.endDate : false,
  });
  const [days, setDays] = useState<number[]>(i?.daysOfWeek ?? [0, 1, 2, 3, 4, 5, 6]);
  const [slots, setSlots] = useState<string[]>(i?.slotTimes ?? ["20:00"]);
  const [skip, setSkip] = useState<string[]>(i?.skipDates ?? []);
  const [skipInput, setSkipInput] = useState("");
  const [tiers, setTiers] = useState<{ minSessions: string; percentOff: string }[]>(i?.discountTiers ?? []);
  const [note, setNote] = useState<string | null>(null);
  const [prizeAmount, setPrizeAmount] = useState(i?.prizePoolAmount ?? "");
  const [prizeCurrency, setPrizeCurrency] = useState(i?.prizePoolCurrency ?? "PKR");
  const [prizeRows, setPrizeRows] = useState<{ from: string; to: string; amount: string }[]>(i?.prizeRows ?? []);
  const [rules, setRules] = useState<{ title: string; description: string; action: string; penaltyPoints: string }[]>(i?.rules ?? []);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/games").then((r) => r.json()).then((d) => setGames(d.data ?? [])).catch(() => setGames([]));
  }, []);

  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const toggleDay = (d: number) => setDays((x) => (x.includes(d) ? x.filter((y) => y !== d) : [...x, d]));
  const canAddSlot = maxSlots === null || slots.length < maxSlots;

  async function submit() {
    setBusy(true); setError(null); setNote(null);
    const body = {
      name: f.name, description: f.description, bannerUrl: f.bannerUrl, maxTeams: f.maxTeams, playersPerRoom: f.playersPerRoom || undefined,
      paymentInstructions: f.paymentInstructions,
      rules: rules.filter((r) => r.description.trim()).map((r) => ({ title: r.title, description: r.description, action: r.action, penaltyPoints: r.action === "point_deduction" ? Number(r.penaltyPoints) : null })),
      prizePoolAmount: Number(prizeAmount) > 0 ? prizeAmount : undefined, prizePoolCurrency: Number(prizeAmount) > 0 ? prizeCurrency : undefined,
      prizeTiers: Number(prizeAmount) > 0 ? prizeRows.filter((r) => r.from && r.amount) : [], timezone: f.timezone, daysOfWeek: days, slotTimes: skipEmpty(slots), skipDates: skip,
      discountTiers: f.entryType === "paid" ? tiers : [], endDate: f.nonStop ? null : f.endDate || null,
      entryFeeAmount: f.entryType === "paid" ? f.entryFeeAmount : undefined, entryFeeCurrency: f.entryType === "paid" ? f.entryFeeCurrency : undefined,
    };
    const res = edit
      ? await fetch(`/api/organizer/scrim-series/${edit.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "edit", ...body }) })
      : await fetch("/api/organizer/scrim-series", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...body, gameId: f.gameId, mode: f.mode, maxTeamSize: f.mode === "squad" ? Number(f.maxTeamSize) : undefined, entryType: f.entryType, startDate: f.startDate }),
        });
    setBusy(false);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data.error?.message ?? "Something went wrong.");
    if (edit) {
      setNote(`Saved. ${data.updatedSessions ?? 0} upcoming session(s) updated${data.removedSessions ? `, ${data.removedSessions} removed` : ""}${data.created ? `, ${data.created} added` : ""}${data.keptWithPlayers ? `. ${data.keptWithPlayers} session(s) with players keep their original terms` : ""}.`);
    } else {
      onDone?.();
    }
    router.refresh();
  }

  const preview = days.length && slots.length ? describeSchedule({ daysOfWeek: days, slotTimes: slots }) : null;

  return (
    <Panel className="p-5 mb-6">
      <p className="font-sans font-bold text-bk-heading text-[15px] mb-1">{edit ? "Edit this series" : "New recurring scrim series"}</p>
      <p className="font-sans text-[12px] text-bk-muted">Set it up once. We create each day&apos;s scrim automatically, about two weeks ahead, each with its own room and sign-ups.</p>

      <label className={label}>Name</label>
      <input className={input} value={f.name} maxLength={80} onChange={(e) => set("name", e.target.value)} placeholder="Night Scrims" />
      <label className={label}>Description (optional)</label>
      <textarea className={`${input} h-24 py-2`} value={f.description} maxLength={2000} onChange={(e) => set("description", e.target.value)} />
      <label className={label}>Banner (optional)</label>
      <div className="flex items-center gap-3">
        {f.bannerUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={f.bannerUrl} alt="" className="h-12 border border-bk-border" />
        )}
        <FileUpload bucket="tournament-assets" pathPrefix="series" preset="photo" label={f.bannerUrl ? "Replace banner" : "Upload banner"} onUploaded={(u) => set("bannerUrl", u)} />
      </div>

      <div className="grid sm:grid-cols-3 gap-x-4">
        <div><label className={label}>Game</label>
          <select className={input} disabled={!!edit} value={f.gameId} onChange={(e) => set("gameId", e.target.value)}>
            <option value="">Choose…</option>{games.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select></div>
        <div><label className={label}>Mode</label>
          <select className={input} disabled={!!edit} value={f.mode} onChange={(e) => set("mode", e.target.value)}>
            <option value="solo">Solo</option><option value="duo">Duo</option><option value="squad">Squad</option>
          </select></div>
        {f.mode === "squad" && <div><label className={label}>Players per squad</label><input type="number" min={3} max={6} className={input} disabled={!!edit} value={f.maxTeamSize} onChange={(e) => set("maxTeamSize", e.target.value)} /></div>}
        <div><label className={label}>Capacity (teams or players)</label><input type="number" min={2} max={500} className={input} value={f.maxTeams} onChange={(e) => set("maxTeams", e.target.value)} /></div>
        <div><label className={label}>Players per room (optional)</label><input type="number" min={2} className={input} value={f.playersPerRoom} onChange={(e) => set("playersPerRoom", e.target.value)} /></div>
      </div>
      {f.mode !== "solo" && <p className="font-sans text-[11px] text-bk-muted mt-2">Team games are entered through a club team.</p>}

      <p className="font-sans font-bold text-bk-heading text-[13px] mt-6">When does it run?</p>
      <label className={label}>Days</label>
      <div className="flex flex-wrap gap-2 mb-2">
        {[["Every day", [0, 1, 2, 3, 4, 5, 6]], ["Weekdays", [1, 2, 3, 4, 5]], ["Weekends", [0, 6]]].map(([t, v]) => (
          <button key={t as string} type="button" onClick={() => setDays(v as number[])} className="border border-bk-border text-bk-body font-sans text-[12px] px-3 h-[30px]">{t as string}</button>
        ))}
      </div>
      <div className="flex flex-wrap gap-3">
        {DAY_NAMES.map((n, i) => (
          <label key={n} className="flex items-center gap-1.5 font-sans text-[13px] text-bk-body"><input type="checkbox" checked={days.includes(i)} onChange={() => toggleDay(i)} /> {n.slice(0, 3)}</label>
        ))}
      </div>
      <label className={label}>Start times{maxSlots !== null ? ` (up to ${maxSlots} per day on your plan)` : ""}</label>
      <div className="flex flex-wrap items-center gap-2">
        {slots.map((t, i) => (
          <span key={i} className="flex items-center gap-1">
            <input type="time" className={`${input} !w-[130px]`} value={t} onChange={(e) => setSlots((s) => s.map((x, j) => (j === i ? e.target.value : x)))} />
            {slots.length > 1 && <button type="button" aria-label="Remove time" onClick={() => setSlots((s) => s.filter((_, j) => j !== i))} className="text-bk-muted px-1">×</button>}
          </span>
        ))}
        {canAddSlot && <button type="button" onClick={() => setSlots((s) => [...s, "22:00"])} className="border border-bk-border text-bk-body font-sans text-[12px] px-3 h-[34px]">+ Add a time</button>}
      </div>
      <div className="grid sm:grid-cols-3 gap-x-4">
        <div><label className={label}>Time zone</label>
          <select className={input} value={f.timezone} onChange={(e) => set("timezone", e.target.value)}>{SERIES_TIMEZONES.map((z) => <option key={z}>{z}</option>)}</select></div>
        <div><label className={label}>Starts</label><input type="date" min={today()} className={input} disabled={!!edit} value={f.startDate} onChange={(e) => set("startDate", e.target.value)} /></div>
        <div><label className={label}>Ends</label><input type="date" className={input} disabled={f.nonStop} value={f.endDate} onChange={(e) => set("endDate", e.target.value)} /></div>
      </div>
      <label className="flex items-center gap-2 font-sans text-[13px] text-bk-body mt-3">
        <input type="checkbox" checked={f.nonStop} onChange={(e) => set("nonStop", e.target.checked)} disabled={maxDays !== null} />
        Run non-stop (no end date){maxDays !== null && <span className="text-bk-muted"> — not on your plan (up to {maxDays} days)</span>}
      </label>
      <label className={label}>Days off (optional)</label>
      <div className="flex flex-wrap items-center gap-2">
        {skip.map((d) => <button key={d} type="button" onClick={() => setSkip((s) => s.filter((x) => x !== d))} className="border border-bk-border text-bk-body font-mono text-[12px] px-2 h-[28px]">{d} ×</button>)}
        <input type="date" className={`${input} !w-[160px]`} value={skipInput} onChange={(e) => setSkipInput(e.target.value)} />
        <button type="button" onClick={() => { if (skipInput && !skip.includes(skipInput)) setSkip((s) => [...s, skipInput]); setSkipInput(""); }} className="border border-bk-border text-bk-body font-sans text-[12px] px-3 h-[34px]">Add</button>
      </div>
      {preview && <p className="font-sans text-[13px] text-bk-gold-light mt-3">{preview}</p>}

      <p className="font-sans font-bold text-bk-heading text-[13px] mt-6">Entry</p>
      <div className="grid sm:grid-cols-3 gap-x-4">
        <div><label className={label}>Entry</label>
          <select className={input} disabled={!!edit} value={f.entryType} onChange={(e) => set("entryType", e.target.value)}><option value="free">Free</option><option value="paid">Paid (per session)</option></select></div>
        {f.entryType === "paid" && <>
          <div><label className={label}>Fee per session</label><input type="number" min={1} className={input} value={f.entryFeeAmount} onChange={(e) => set("entryFeeAmount", e.target.value)} /></div>
          <div><label className={label}>Currency</label><select className={input} value={f.entryFeeCurrency} onChange={(e) => set("entryFeeCurrency", e.target.value)}>{LAUNCH_CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></div>
        </>}
      </div>
      {f.entryType === "paid" && <>
        <label className={label}>How should players pay?</label>
        <textarea className={`${input} h-20 py-2`} value={f.paymentInstructions} maxLength={1000} onChange={(e) => set("paymentInstructions", e.target.value)} placeholder="Easypaisa / JazzCash number, bank details…" />
      </>}
      {f.entryType === "paid" && (
        <>
          <label className={label}>Discounts for booking several sessions (optional)</label>
          <p className="font-sans text-[11px] text-bk-muted mb-2">For example: book 10 sessions, get 10% off; book 30, get 25% off. A player who books that many sessions at once pays less per session.</p>
          <div className="space-y-2">
            {tiers.map((t, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <span className="font-sans text-[12px] text-bk-body">Book</span>
                <input type="number" min={2} max={40} className={`${input} !w-[80px]`} value={t.minSessions} onChange={(e) => setTiers((x) => x.map((y, j) => (j === i ? { ...y, minSessions: e.target.value } : y)))} />
                <span className="font-sans text-[12px] text-bk-body">or more sessions, get</span>
                <input type="number" min={1} max={90} className={`${input} !w-[80px]`} value={t.percentOff} onChange={(e) => setTiers((x) => x.map((y, j) => (j === i ? { ...y, percentOff: e.target.value } : y)))} />
                <span className="font-sans text-[12px] text-bk-body">% off</span>
                <button type="button" aria-label="Remove discount" onClick={() => setTiers((x) => x.filter((_, j) => j !== i))} className="text-bk-muted px-1">×</button>
              </div>
            ))}
            {tiers.length < 5 && <button type="button" onClick={() => setTiers((x) => [...x, { minSessions: "", percentOff: "" }])} className="border border-bk-border text-bk-body font-sans text-[12px] px-3 h-[34px]">+ Add a discount</button>}
          </div>
        </>
      )}
      <p className="font-sans font-bold text-bk-heading text-[13px] mt-6">Prize (optional)</p>
      <p className="font-sans text-[11px] text-bk-muted mt-1">A cash prize for every session. Split it completely by finishing place. Each session is checked against your limits (and your security deposit) when it is created.</p>
      <div className="flex flex-wrap items-center gap-2 mt-2">
        <input type="number" min={0} className={`${input} !w-[140px]`} placeholder="Prize pool" value={prizeAmount} onChange={(e) => setPrizeAmount(e.target.value)} />
        <select className={`${input} !w-[90px]`} value={prizeCurrency} onChange={(e) => setPrizeCurrency(e.target.value)} aria-label="Prize currency">{LAUNCH_CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
      </div>
      {Number(prizeAmount) > 0 && (() => {
        const used = prizeRows.reduce((n, r) => n + (Number(r.amount) || 0) * Math.max(0, (Number(r.to || r.from) || 0) - (Number(r.from) || 0) + 1), 0);
        const pool = Number(prizeAmount);
        return (
          <div className="mt-2 space-y-2">
            {prizeRows.map((r, k) => (
              <div key={k} className="flex flex-wrap items-center gap-2">
                <span className="font-sans text-[12px] text-bk-body">Places</span>
                <input type="number" min={1} className={`${input} !w-[70px]`} value={r.from} onChange={(e) => setPrizeRows((x) => x.map((y, j) => (j === k ? { ...y, from: e.target.value } : y)))} />
                <span className="font-sans text-[12px] text-bk-body">to</span>
                <input type="number" min={1} className={`${input} !w-[70px]`} placeholder={r.from} value={r.to} onChange={(e) => setPrizeRows((x) => x.map((y, j) => (j === k ? { ...y, to: e.target.value } : y)))} />
                <span className="font-sans text-[12px] text-bk-body">each win</span>
                <input type="number" min={0} className={`${input} !w-[110px]`} value={r.amount} onChange={(e) => setPrizeRows((x) => x.map((y, j) => (j === k ? { ...y, amount: e.target.value } : y)))} />
                <button type="button" aria-label="Remove prize" onClick={() => setPrizeRows((x) => x.filter((_, j) => j !== k))} className="text-bk-muted px-1">×</button>
              </div>
            ))}
            <button type="button" onClick={() => setPrizeRows((x) => [...x, { from: String(x.length ? (Number(x[x.length - 1].to || x[x.length - 1].from) || 0) + 1 : 1), to: "", amount: "" }])} className="border border-bk-border text-bk-body font-sans text-[12px] px-3 h-[34px]">+ Add a place</button>
            <p className={`font-mono text-[12px] ${Math.abs(used - pool) < 0.005 ? "text-bk-gold-light" : "text-bk-live"}`}>
              Split: {formatMoney(used, prizeCurrency)} of {formatMoney(pool, prizeCurrency)} {Math.abs(used - pool) < 0.005 ? "✓" : used > pool ? "(too much)" : "(not fully split yet)"}
            </p>
          </div>
        );
      })()}

      <p className="font-sans font-bold text-bk-heading text-[13px] mt-6">Rules (optional)</p>
      <p className="font-sans text-[11px] text-bk-muted mt-1">Each rule says what players must not do and what happens when they do. Every session gets these rules.</p>
      <div className="mt-2 space-y-3">
        {rules.map((r, k) => (
          <div key={k} className="border border-bk-border p-3">
            <div className="flex flex-wrap gap-2">
              <input className={`${input} !w-[200px]`} placeholder="Title (optional)" maxLength={80} value={r.title} onChange={(e) => setRules((x) => x.map((y, j) => (j === k ? { ...y, title: e.target.value } : y)))} />
              <select className={`${input} !w-[190px]`} value={r.action} onChange={(e) => setRules((x) => x.map((y, j) => (j === k ? { ...y, action: e.target.value } : y)))} aria-label="What happens">
                {RULE_ACTIONS.map((a) => <option key={a} value={a}>{RULE_ACTION_LABELS[a]}</option>)}
              </select>
              {r.action === "point_deduction" && <input type="number" min={1} className={`${input} !w-[110px]`} placeholder="Points" value={r.penaltyPoints} onChange={(e) => setRules((x) => x.map((y, j) => (j === k ? { ...y, penaltyPoints: e.target.value } : y)))} />}
              <button type="button" aria-label="Remove rule" onClick={() => setRules((x) => x.filter((_, j) => j !== k))} className="text-bk-muted px-1">×</button>
            </div>
            <textarea className={`${input} h-16 py-2 mt-2`} placeholder="The rule, in plain words" maxLength={500} value={r.description} onChange={(e) => setRules((x) => x.map((y, j) => (j === k ? { ...y, description: e.target.value } : y)))} />
          </div>
        ))}
        {rules.length < 30 && <button type="button" onClick={() => setRules((x) => [...x, { title: "", description: "", action: "warning", penaltyPoints: "" }])} className="border border-bk-border text-bk-body font-sans text-[12px] px-3 h-[34px]">+ Add a rule</button>}
      </div>

      {error && <p className="text-bk-live text-[12px] font-sans mt-4" role="alert">{error}</p>}
      {note && <p className="text-bk-gold-light text-[12px] font-sans mt-4" role="status">{note}</p>}
      <button type="button" disabled={busy} onClick={submit} className="mt-5 bg-white text-bk-bg font-sans font-bold text-[12px] tracking-[0.8px] uppercase px-5 py-3 disabled:opacity-50">
        {busy ? (edit ? "Saving…" : "Creating…") : edit ? "Save changes" : "Create series"}
      </button>
    </Panel>
  );
}
