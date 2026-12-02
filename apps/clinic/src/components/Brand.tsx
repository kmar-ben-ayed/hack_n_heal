/**
 * Wordmark. The mark is two overlapping circles: the patient's days and the doctor's view,
 * meeting in the shared (accent) part. Colours come from tokens via CSS variables.
 */
export function BrandMark({ size = 32, onDark = false }: { size?: number; onDark?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="9" fill={onDark ? "var(--c-on-primary)" : "var(--c-primary)"} />
      <circle cx="12.5" cy="16" r="6.5" fill="none" stroke={onDark ? "var(--c-primary)" : "var(--c-on-primary)"} strokeWidth="2" />
      <circle cx="19.5" cy="16" r="6.5" fill="none" stroke={onDark ? "var(--c-primary)" : "var(--c-on-primary)"} strokeWidth="2" />
      <path d="M16 10.9a6.5 6.5 0 0 1 0 10.2 6.5 6.5 0 0 1 0-10.2z" fill="var(--c-accent)" />
    </svg>
  );
}
