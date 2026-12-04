import { useId, useState, type ReactNode } from "react";

/**
 * A small pill that opens what a line is based on, right under it. Replaces the bare browser arrow of
 * <details>: it says what opens, how many items, and turns its chevron when open.
 * Renders two siblings (button, panel): put it in a wrapping flex row so the panel takes the full width.
 */
export function Disclosure({ label, count, children }: { label: string; count?: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button type="button" className="za-disc" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
        </svg>
        <span>{label}</span>
        {count !== undefined && <span className="za-disc-count">{count}</span>}
        <svg className="za-disc-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div id={id} className="za-disc-panel">
          {children}
        </div>
      )}
    </>
  );
}
