"use client";

// The player's room list for their group. Each room shows its map and start time. Before its reveal
// time the button is disabled and a countdown runs against the SERVER's clock; at 00:00 the ID and
// password appear on their own (no extra click), then an expiry countdown runs and they disappear.
import { useCallback, useEffect, useRef, useState } from "react";
import CopyButton from "@/components/invoices/CopyButton";
import LocalDate from "@/components/ui/LocalDate";
import { formatCountdown } from "@/lib/match-room-countdown";
import { phaseOf, type MatchRoomPhase } from "@/lib/match-rooms";

interface RoomView {
  id: string;
  number: number;
  name: string | null;
  mapName: string | null;
  mapImageUrl: string | null;
  startAt: string;
  state: "active" | "forfeited" | "completed";
  revealAt: string | null;
  expiresAt: string | null;
  credentialsSet: boolean;
  attempt: number;
}

interface Creds {
  roomId: string;
  roomPassword: string;
  expiresAt: string;
  attempt: number; // which attempt these belong to: a reissue makes them stale
}

type Fetched = "idle" | "failed";

const LIST_REFRESH_MS = 30_000;

export default function MatchRoomsPanel({ tournamentId }: { tournamentId: string }) {
  const [rooms, setRooms] = useState<RoomView[] | null>(null);
  const [myGroup, setMyGroup] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [creds, setCreds] = useState<Record<string, Creds>>({});
  const [fetched, setFetched] = useState<Record<string, Fetched>>({});
  // server time minus this device's time, so a wrong phone clock can't open a room early or late
  const offsetRef = useRef(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const inflight = useRef<Set<string>>(new Set());

  const serverNow = useCallback(() => Date.now() + offsetRef.current, []);

  const loadList = useCallback(async () => {
    try {
      const res = await fetch(`/api/tournaments/${tournamentId}/match-rooms`, { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) {
        setRooms(null);
        setMessage(
          res.status === 401
            ? "Sign in to see your rooms."
            : body.error?.code === "not_registered"
              ? "Rooms appear here once your registration is approved."
              : (body.error?.message ?? "Rooms aren't available.")
        );
        return;
      }
      offsetRef.current = new Date(body.now).getTime() - Date.now();
      setNowMs(serverNow());
      setMessage(null);
      setRooms(body.rooms);
      setMyGroup(body.myGroup ?? null);
      // A reissued room (higher attempt) makes any credentials we hold for it stale.
      setCreds((prev) => {
        const next: Record<string, Creds> = {};
        for (const r of body.rooms as RoomView[]) {
          if (prev[r.id] && prev[r.id].attempt === r.attempt) next[r.id] = prev[r.id];
        }
        return next;
      });
      setFetched((prev) => {
        const next: Record<string, Fetched> = {};
        for (const r of body.rooms as RoomView[]) {
          const keep = prev[r.id];
          next[r.id] = keep === "failed" ? keep : "idle";
        }
        return next;
      });
    } catch {
      setMessage("Couldn't load your rooms. Check your connection.");
    }
  }, [tournamentId, serverNow]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadList();
    const t = setInterval(loadList, LIST_REFRESH_MS);
    return () => clearInterval(t);
  }, [loadList]);

  // One ticker for every countdown on the page.
  useEffect(() => {
    const t = setInterval(() => setNowMs(serverNow()), 1000);
    return () => clearInterval(t);
  }, [serverNow]);

  const fetchCreds = useCallback(
    async (room: RoomView) => {
      if (inflight.current.has(room.id)) return;
      inflight.current.add(room.id);
      try {
        const res = await fetch(`/api/match-rooms/${room.id}/credentials`, { cache: "no-store" });
        const body = await res.json();
        if (res.ok) {
          offsetRef.current = new Date(body.now).getTime() - Date.now();
          setCreds((p) => ({
            ...p,
            [room.id]: { roomId: body.roomId, roomPassword: body.roomPassword, expiresAt: body.expiresAt, attempt: room.attempt },
          }));
          setFetched((p) => ({ ...p, [room.id]: "idle" }));
        } else if (body.error?.code === "not_live") {
          // Our clock and the server's disagree by a moment (or the organizer changed something):
          // refresh the list and let the next tick try again.
          if (body.now) offsetRef.current = new Date(body.now).getTime() - Date.now();
          setFetched((p) => ({ ...p, [room.id]: "idle" }));
          loadList();
        } else {
          setFetched((p) => ({ ...p, [room.id]: "failed" }));
        }
      } catch {
        setFetched((p) => ({ ...p, [room.id]: "failed" }));
      } finally {
        inflight.current.delete(room.id);
      }
    },
    [loadList]
  );

  // When a room's countdown reaches 00:00 and the organizer has set the details, fetch them.
  useEffect(() => {
    if (!rooms) return;
    // Deferred a tick: the fetch updates state, which belongs in a callback, not the effect body.
    const t = setTimeout(() => {
      for (const r of rooms) {
        const phase = phaseFor(r, nowMs);
        if (phase === "live" && !creds[r.id] && fetched[r.id] === "idle") void fetchCreds(r);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [rooms, nowMs, creds, fetched, fetchCreds]);

  // While a room is waiting on the organizer, check back often so details show up quickly.
  useEffect(() => {
    if (!rooms?.some((r) => phaseFor(r, serverNow()) === "awaiting")) return;
    const t = setInterval(loadList, 10_000);
    return () => clearInterval(t);
  }, [rooms, nowMs, loadList, serverNow]);

  if (message) {
    return (
      <section aria-labelledby="matchrooms-h" className="mb-6">
        <p id="matchrooms-h" className="font-sans font-medium text-bk-heading text-sm mb-2">Your rooms</p>
        <p className="font-sans text-[13px] text-bk-muted">{message}</p>
      </section>
    );
  }
  if (!rooms) return null;
  if (rooms.length === 0) {
    return (
      <section aria-labelledby="matchrooms-h" className="mb-6">
        <p id="matchrooms-h" className="font-sans font-medium text-bk-heading text-sm mb-2">Your rooms</p>
        <p className="font-sans text-[13px] text-bk-muted">The organizer hasn&apos;t added any rooms for your group yet.</p>
      </section>
    );
  }

  return (
    <section aria-labelledby="matchrooms-h" className="mb-6">
      <p id="matchrooms-h" className="font-sans font-medium text-bk-heading text-sm mb-2">
        Your rooms{myGroup ? ` · ${myGroup}` : ""}
      </p>
      <ul className="flex flex-col gap-3">
        {rooms.map((room) => (
          <RoomCard
            key={room.id}
            room={room}
            nowMs={nowMs}
            creds={creds[room.id]}
            fetchState={fetched[room.id] ?? "idle"}
            onRetry={() => fetchCreds(room)}
          />
        ))}
      </ul>
    </section>
  );
}

function phaseFor(room: RoomView, nowMs: number): MatchRoomPhase {
  return phaseOf(
    room.state,
    room.credentialsSet,
    room.revealAt ? new Date(room.revealAt) : null,
    room.expiresAt ? new Date(room.expiresAt) : null,
    new Date(nowMs)
  );
}

function RoomCard({
  room, nowMs, creds, fetchState, onRetry,
}: {
  room: RoomView;
  nowMs: number;
  creds: Creds | undefined;
  fetchState: Fetched;
  onRetry: () => void;
}) {
  const phase = phaseFor(room, nowMs);
  const title = room.name?.trim() || `Room ${room.number}`;
  const secondsTo = (iso: string | null) => (iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - nowMs) / 1000)) : 0);
  const expiring = room.expiresAt ? secondsTo(room.expiresAt) : 0;

  return (
    <li className="border border-bk-border bg-bk-surface p-4">
      <div className="flex gap-3">
        {room.mapImageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={room.mapImageUrl} alt={room.mapName ? `Map: ${room.mapName}` : "Map"} className="h-14 w-24 object-cover shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <p className="font-sans font-bold text-[14px] text-bk-heading break-words">{title}</p>
          <p className="font-sans text-[12px] text-bk-muted">
            {room.mapName ? `${room.mapName} · ` : ""}
            <LocalDate iso={room.startAt} format="long" />
          </p>
          {room.attempt > 1 && phase !== "forfeited" && (
            <p className="font-sans text-[11px] text-bk-amber mt-0.5">Rescheduled by the organizer</p>
          )}
        </div>
      </div>

      <div className="mt-3">
        {phase === "not_scheduled" && (
          <p className="font-sans text-[12px] text-bk-muted">The reveal time hasn&apos;t been set yet.</p>
        )}

        {phase === "countdown" && room.revealAt && (
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              disabled
              aria-disabled="true"
              className="font-sans text-[12px] px-3 py-1.5 border border-bk-border text-bk-faint cursor-not-allowed"
            >
              Reveal room
            </button>
            <div className="text-right">
              <p className="font-mono text-[18px] text-bk-teal" role="timer" aria-live="off">
                {formatCountdown(secondsTo(room.revealAt))}
              </p>
              <p className="font-sans text-[11px] text-bk-muted">
                opens at <LocalDate iso={room.revealAt} format="long" />
              </p>
            </div>
          </div>
        )}

        {phase === "awaiting" && (
          <p className="font-sans text-[12px] text-bk-amber">The organizer is adding the room details. They&apos;ll appear here as soon as they&apos;re in.</p>
        )}

        {phase === "live" && !creds && (
          fetchState === "failed" ? (
            <div className="flex items-center gap-3">
              <p className="font-sans text-[12px] text-bk-muted">Couldn&apos;t load the room details.</p>
              <button type="button" onClick={onRetry} className="font-sans text-[12px] text-bk-gold-light underline">Retry</button>
            </div>
          ) : (
            <p className="font-sans text-[12px] text-bk-muted">Opening the room…</p>
          )
        )}

        {phase === "live" && creds && (
          <div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 items-center">
              <dt className="font-sans text-[11px] uppercase tracking-[0.8px] text-bk-muted">Room ID</dt>
              <dd className="font-mono text-[15px] text-bk-gold-light break-all">
                {creds.roomId}
                <CopyButton value={creds.roomId} />
              </dd>
              <dt className="font-sans text-[11px] uppercase tracking-[0.8px] text-bk-muted">Password</dt>
              <dd className="font-mono text-[15px] text-bk-gold-light break-all">
                {creds.roomPassword}
                <CopyButton value={creds.roomPassword} />
              </dd>
            </dl>
            <p className="mt-2 font-sans text-[12px] text-bk-teal">
              Join the room before it expires:{" "}
              <span className="font-mono" role="timer" aria-live="off">{formatCountdown(expiring)}</span>
            </p>
          </div>
        )}

        {phase === "expired" && (
          <p className="font-sans text-[12px] text-bk-muted">Expired. These room details are no longer shown.</p>
        )}
        {phase === "forfeited" && (
          <p className="font-sans text-[12px] text-bk-live">This room was cancelled by the organizer.</p>
        )}
        {phase === "completed" && <p className="font-sans text-[12px] text-bk-muted">Match finished.</p>}
      </div>
    </li>
  );
}
