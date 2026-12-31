"use client";

// The site's one filter control: pick which filters to use, then pick values.
// Values live in the URL (comma-separated), so a filtered view can be shared.
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export type FilterDef = { key: string; label: string; options: { value: string; label: string }[] };

export default function FilterBar({ filters, searchPlaceholder = "Search...", showSearch = true, searchKey = "search", className = "mb-6" }: { filters: FilterDef[]; searchPlaceholder?: string; showSearch?: boolean; searchKey?: string; className?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const values = (key: string) => (params.get(key) ?? "").split(",").filter(Boolean);
  const [added, setAdded] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState<string[]>([]);
  const [search, setSearch] = useState(params.get(searchKey) ?? "");
  // "Clear filters" elsewhere on the page empties the URL, so empty the box too.
  const urlSearch = params.get(searchKey) ?? "";
  const [seenSearch, setSeenSearch] = useState(urlSearch);
  if (urlSearch !== seenSearch) {
    setSeenSearch(urlSearch);
    if (!urlSearch) setSearch("");
  }
  const root = useRef<HTMLDivElement>(null);
  const shown = filters.filter((f) => added.includes(f.key) || values(f.key).length > 0);

  function push(change: Record<string, string>) {
    const next = new URLSearchParams(params.toString());
    Object.entries(change).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    next.delete("page");
    router.push(next.size ? `${pathname}?${next}` : pathname, { scroll: false });
  }

  useEffect(() => {
    if (search === (params.get(searchKey) ?? "")) return;
    const timer = setTimeout(() => push({ [searchKey]: search }), 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  useEffect(() => {
    const away = (e: Event) => !root.current?.contains(e.target as Node) && setOpen(null);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, []);

  const clearAll = () => {
    setAdded([]);
    setOpen(null);
    push(Object.fromEntries(filters.map((f) => [f.key, ""])));
  };
  const apply = () => {
    setAdded(draft);
    setOpen(null);
    push(Object.fromEntries(filters.filter((f) => !draft.includes(f.key)).map((f) => [f.key, ""])));
  };
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const btn = "rounded-xl border px-3 min-h-[40px] font-sans text-[13px] font-semibold";
  const idle = "border-bk-border bg-bk-surface text-bk-heading";
  const active = "border-bk-gold-light bg-bk-surface-hover text-bk-gold-light";
  const pop = "bk-glass absolute z-30 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-2xl overflow-hidden";
  const row = "flex items-center gap-3 px-4 py-2.5 border-b border-bk-border-soft font-sans text-[13px] text-bk-heading cursor-pointer";

  return (
    <div ref={root} className={className}>
      <div className={`relative flex gap-2 ${showSearch ? "" : "justify-end"}`}>
        {showSearch && <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={searchPlaceholder} aria-label={searchPlaceholder} className={`${btn} ${idle} flex-1 min-w-0 font-normal`} />}
        <button type="button" aria-expanded={open === "menu"} onClick={() => { setDraft(shown.map((f) => f.key)); setOpen(open === "menu" ? null : "menu"); }} className={`${btn} ${shown.length ? active : idle}`}>
          Filters{shown.length > 0 && ` (${shown.length})`}
        </button>
        {open === "menu" && (
          <div className={`${pop} right-0 top-full`}>
            <div className="max-h-72 overflow-y-auto">
              {filters.map((f) => (
                <label key={f.key} className={row}>
                  <input type="checkbox" checked={draft.includes(f.key)} onChange={() => setDraft(toggle(draft, f.key))} />
                  {f.label}
                </label>
              ))}
            </div>
            <div className="flex gap-2 p-3">
              <button type="button" onClick={() => setDraft([])} className={`${btn} ${idle} flex-1`}>Clear all</button>
              <button type="button" onClick={apply} className={`${btn} flex-1 border-bk-primary bg-bk-primary text-bk-on-primary`}>Apply</button>
            </div>
          </div>
        )}
      </div>

      {shown.length > 0 && (
        <div className="mt-3 flex flex-wrap items-start gap-2">
          {shown.map((f) => {
            const picked = values(f.key);
            const one = f.options.find((o) => o.value === picked[0])?.label ?? picked[0];
            return (
              <div key={f.key} className="sm:relative">
                <button type="button" aria-expanded={open === f.key} onClick={() => setOpen(open === f.key ? null : f.key)} className={`${btn} ${picked.length ? active : idle}`}>
                  {picked.length === 1 ? `${f.label}: ${one}` : picked.length ? `${f.label} (${picked.length})` : f.label} ▾
                </button>
                {open === f.key && (
                  <div className={`${pop} left-4 sm:left-0`}>
                    <div className="max-h-72 overflow-y-auto">
                      {f.options.map((o) => (
                        <label key={o.value} className={row}>
                          <input type="checkbox" checked={picked.includes(o.value)} onChange={() => { setAdded((a) => (a.includes(f.key) ? a : [...a, f.key])); push({ [f.key]: toggle(picked, o.value).join(",") }); }} />
                          {o.label}
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          <button type="button" onClick={clearAll} className={`${btn} ${idle} sm:ml-auto`}>✕ Clear all</button>
        </div>
      )}
    </div>
  );
}
