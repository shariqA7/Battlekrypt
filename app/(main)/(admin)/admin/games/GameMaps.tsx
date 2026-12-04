"use client";

// A game's official maps: name + picture, kept here once so organizers just pick from a list.
// Pictures upload to the same public game-assets bucket as the game's own pictures.
import { useState } from "react";
import FileUpload from "@/components/ui/FileUpload";
import { Panel } from "@/components/ui/Panel";
import { GAME_BUCKET } from "@/lib/game-details";

export interface GameMap {
  id: string;
  name: string;
  imageUrl: string | null;
}

const input = "bg-bk-bg border border-bk-border text-bk-heading text-[13px] font-sans px-3 h-[34px] w-full disabled:opacity-60";
const label = "block font-sans font-bold text-[11px] uppercase tracking-[0.8px] text-bk-muted mb-1";
const small = "font-sans text-[11px] uppercase tracking-[0.8px] border border-bk-border px-2 h-[28px] disabled:opacity-40 hover:border-bk-gold-from";
const IMAGE_TYPES = "image/png,image/jpeg,image/webp";

export default function GameMaps({ gameId, initial, canEdit }: { gameId: string; initial: GameMap[]; canEdit: boolean }) {
  const [maps, setMaps] = useState<GameMap[]>(initial);
  const [name, setName] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [uploads, setUploads] = useState(0);
  const [renaming, setRenaming] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const base = `/api/admin/games/${gameId}/maps`;

  async function call(key: string, url: string, method: string, body?: unknown): Promise<{ data?: GameMap } | null> {
    setBusy(key);
    setError(null);
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error?.message ?? "Something went wrong.");
        return null;
      }
      return json;
    } finally {
      setBusy(null);
    }
  }

  async function add() {
    const res = await call("add", base, "POST", { name, imageUrl: image });
    if (res?.data) {
      const created = res.data;
      setMaps((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setName("");
      setImage(null);
      setUploads((n) => n + 1);
    }
  }

  async function patch(map: GameMap, body: { name?: string; imageUrl?: string | null }) {
    const res = await call(map.id, `${base}/${map.id}`, "PATCH", body);
    if (res?.data) {
      const updated = res.data;
      setMaps((prev) => prev.map((m) => (m.id === map.id ? updated : m)).sort((a, b) => a.name.localeCompare(b.name)));
      setRenaming((prev) => {
        const next = { ...prev };
        delete next[map.id];
        return next;
      });
    }
  }

  async function remove(map: GameMap) {
    if (!window.confirm(`Delete "${map.name}"? Rooms that already used it keep its name and picture.`)) return;
    const res = await call(map.id, `${base}/${map.id}`, "DELETE");
    if (res) setMaps((prev) => prev.filter((m) => m.id !== map.id));
  }

  return (
    <Panel className="p-5 space-y-4">
      <div>
        <p className="font-sans font-bold text-[15px] text-bk-heading">Maps</p>
        <p className="font-sans text-[12px] text-bk-muted mt-0.5">
          Organizers pick a room&apos;s map from this list. Upload each map once; it is then available to everyone hosting this game.
        </p>
      </div>

      {error && (
        <p role="alert" className="font-sans text-[12px] text-bk-live">
          {error}
        </p>
      )}

      {maps.length === 0 ? (
        <p className="font-sans text-[13px] text-bk-muted">No maps yet.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {maps.map((m) => {
            const draft = renaming[m.id];
            return (
              <li key={m.id} className="border border-bk-border p-3 space-y-2">
                {m.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.imageUrl} alt={`Map: ${m.name}`} className="w-full h-24 object-cover" />
                ) : (
                  <div className="w-full h-24 bg-bk-bg border border-dashed border-bk-border grid place-items-center font-sans text-[11px] text-bk-muted">No picture</div>
                )}
                {draft === undefined ? (
                  <p className="font-sans font-bold text-[14px] text-bk-heading break-words">{m.name}</p>
                ) : (
                  <input className={input} value={draft} maxLength={60} onChange={(e) => setRenaming((p) => ({ ...p, [m.id]: e.target.value }))} aria-label="Map name" />
                )}
                {canEdit && (
                  <div className="flex gap-1 flex-wrap">
                    {draft === undefined ? (
                      <button type="button" className={small} onClick={() => setRenaming((p) => ({ ...p, [m.id]: m.name }))}>Rename</button>
                    ) : (
                      <>
                        <button type="button" className={small} disabled={busy === m.id || !draft.trim()} onClick={() => patch(m, { name: draft })}>Save</button>
                        <button type="button" className={small} onClick={() => setRenaming((p) => { const n = { ...p }; delete n[m.id]; return n; })}>Cancel</button>
                      </>
                    )}
                    {m.imageUrl && <button type="button" className={small} disabled={busy === m.id} onClick={() => patch(m, { imageUrl: null })}>Remove picture</button>}
                    <button type="button" className={`${small} text-bk-live`} disabled={busy === m.id} onClick={() => remove(m)}>Delete</button>
                    <FileUpload
                      key={`${m.id}-${m.imageUrl ?? "none"}`}
                      bucket={GAME_BUCKET}
                      pathPrefix="maps"
                      accept={IMAGE_TYPES}
                      label={m.imageUrl ? "Replace picture" : "Add picture"}
                      onUploaded={(url) => patch(m, { imageUrl: url })}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {canEdit && (
        <div className="border-t border-bk-border pt-4 space-y-3">
          <div>
            <label className={label} htmlFor="new-map-name">New map</label>
            <input id="new-map-name" className={input} value={name} maxLength={60} placeholder="e.g. Erangel" onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            {image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={image} alt="" className="w-40 h-24 object-cover border border-bk-border mb-2" />
            )}
            <FileUpload
              key={`new-map-${uploads}`}
              bucket={GAME_BUCKET}
              pathPrefix="maps"
              accept={IMAGE_TYPES}
              label={image ? "Replace picture" : "Upload picture (optional)"}
              onUploaded={setImage}
            />
          </div>
          <button type="button" className={small} disabled={busy === "add" || !name.trim()} onClick={add}>
            Add map
          </button>
        </div>
      )}
    </Panel>
  );
}
