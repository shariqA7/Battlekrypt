"use client";

// Shows the first batch from the server, then loads the next one as the person scrolls.
import { useCallback, useEffect, useRef, useState, type ComponentProps } from "react";
import TournamentCard from "@/components/tournaments/TournamentCard";
import { toCard } from "@/lib/tournament-card";
import { PAGE_SIZE } from "@/lib/tournament-filters";

type Card = ComponentProps<typeof TournamentCard>["t"] & { id: string };

export default function TournamentList({ initial, total, query }: { initial: Card[]; total: number; query: string }) {
  const [items, setItems] = useState(initial);
  const [page, setPage] = useState(1);
  const [failed, setFailed] = useState(false);
  const [done, setDone] = useState(initial.length >= total);
  const busy = useRef(false);
  const end = useRef<HTMLDivElement>(null);

  const loadMore = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setFailed(false);
    try {
      const res = await fetch(`/api/tournaments?${query}&page=${page + 1}&limit=${PAGE_SIZE}`);
      if (!res.ok) throw new Error();
      const body = await res.json();
      const next: Card[] = body.data.map(toCard);
      setItems((old) => [...old, ...next.filter((n) => !old.some((o) => o.id === n.id))]);
      setDone(next.length === 0 || (page + 1) * PAGE_SIZE >= body.total);
      setPage(page + 1);
    } catch {
      setFailed(true);
    } finally {
      busy.current = false;
    }
  }, [page, query]);

  useEffect(() => {
    if (done || failed || !end.current) return;
    const seen = new IntersectionObserver(([e]) => e.isIntersecting && loadMore(), { rootMargin: "200px" });
    seen.observe(end.current);
    return () => seen.disconnect();
  }, [done, failed, loadMore]);

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {items.map((t) => (
          <TournamentCard key={t.id} t={t} />
        ))}
      </div>
      <div ref={end} aria-live="polite" className="py-8 text-center font-sans text-sm text-bk-muted">
        {failed ? (
          <button type="button" onClick={loadMore} className="rounded-xl border border-bk-border px-4 py-2 text-bk-heading">Couldn&apos;t load more. Try again</button>
        ) : done ? (
          `You've reached the end. ${total} tournament${total !== 1 ? "s" : ""} found.`
        ) : (
          "Loading more..."
        )}
      </div>
    </>
  );
}
