"use client";
// A small "i" button that explains a setting. Opens on hover, keyboard focus or tap; closes on Escape,
// a tap elsewhere, or tapping it again.
import { useEffect, useId, useRef, useState } from "react";

export default function InfoTip({ text, label = "More information" }: { text: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <span ref={ref} className="relative inline-block align-middle ml-1.5" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button type="button" aria-label={label} aria-expanded={open} aria-describedby={open ? id : undefined} onClick={() => setOpen((o) => !o)}
        className="w-[18px] h-[18px] rounded-full border border-bk-muted text-bk-muted text-[11px] leading-none font-sans font-bold hover:text-bk-gold-light hover:border-bk-gold-light">i</button>
      {open && (
        <span id={id} role="tooltip" className="absolute z-20 left-0 top-6 w-[260px] max-w-[70vw] normal-case tracking-normal bg-bk-bg border border-bk-border px-3 py-2 font-sans text-[12px] font-normal text-bk-body shadow-lg">
          {text}
        </span>
      )}
    </span>
  );
}
