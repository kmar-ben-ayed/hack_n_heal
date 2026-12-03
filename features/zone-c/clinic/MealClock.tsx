import { useRef, type KeyboardEvent, type PointerEvent } from "react";

const SIZE = 132;
const C = SIZE / 2;
const R = C - 6;
const DAY = 24 * 60;

/** "07:30" ↔ minutes since midnight. */
export const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const toTime = (m: number) => {
  const x = ((Math.round(m) % DAY) + DAY) % DAY;
  return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
};
/**
 * The time after the minute hand moved from minute `prev` to minute `next` (0 to 59), from `now`
 * (minutes since midnight). Passing 12 o'clock clockwise adds an hour, anticlockwise takes one off.
 */
export function turn(now: number, prev: number, next: number): string {
  const hourStep = prev > 45 && next < 15 ? 1 : prev < 15 && next > 45 ? -1 : 0;
  return toTime((Math.floor(now / 60) + hourStep) * 60 + next);
}

/** The analog face is 12 h: the words say which half of the day. */
const partOfDay = (m: number) => (m < 300 ? "nuit" : m < 720 ? "matin" : m < 1080 ? "après-midi" : "soir");

/** A point on the face, `angle` in degrees clockwise from 12 o'clock. */
const at = (angle: number, length: number) => {
  const a = (angle * Math.PI) / 180;
  return { x: C + length * Math.sin(a), y: C - length * Math.cos(a) };
};

/**
 * A clock face the doctor can set by dragging: the pointer moves the minute hand, and the hour
 * follows when it passes 12, as on a real clock. Arrow keys move one minute (page keys, 15 minutes).
 * The hands always show the exact time chosen. With no time set, the hands rest in grey at 12.
 */
export function MealClock({ label, value, fallback, onChange }: { label: string; value: string | null; fallback: string; onChange: (time: string) => void }) {
  const ref = useRef<SVGSVGElement>(null);
  const last = useRef<number | null>(null);
  const m = value ? toMinutes(value) : null;
  const shown = m ?? 0;
  const minuteAngle = (shown % 60) * 6;
  const hourAngle = ((shown / 60) % 12) * 30;
  const hour = at(hourAngle, R * 0.5);
  const minute = at(minuteAngle, R * 0.78);
  const ink = m === null ? "var(--c-line-strong)" : "var(--c-ink)";

  /** The minute under the pointer, 0 to 59. */
  const minuteAt = (e: PointerEvent) => {
    const box = ref.current!.getBoundingClientRect();
    const x = e.clientX - box.left - box.width / 2;
    const y = e.clientY - box.top - box.height / 2;
    const angle = ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
    return Math.round(angle / 6) % 60;
  };
  const move = (e: PointerEvent) => {
    const now = m ?? toMinutes(fallback);
    const next = minuteAt(e);
    const prev = last.current ?? now % 60;
    last.current = next;
    onChange(turn(now, prev, next));
  };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 15, PageDown: -15 }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    onChange(toTime((m ?? toMinutes(fallback)) + step));
  };

  return (
    <svg
      ref={ref}
      width={SIZE}
      height={SIZE}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      role="slider"
      tabIndex={0}
      aria-label={`${label} : heure`}
      aria-valuemin={0}
      aria-valuemax={DAY - 1}
      aria-valuenow={m ?? undefined}
      aria-valuetext={value ? `${value}, ${partOfDay(m!)}` : "pas d'heure"}
      onKeyDown={key}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        last.current = null;
        move(e);
      }}
      onPointerMove={(e) => e.buttons === 1 && move(e)}
      onPointerUp={() => (last.current = null)}
      style={{ cursor: "grab", touchAction: "none", outlineOffset: 4 }}
    >
      <circle cx={C} cy={C} r={R} fill="var(--c-surface)" stroke={m === null ? "var(--c-line-strong)" : "var(--c-primary)"} strokeWidth={2.5} />
      {Array.from({ length: 60 }, (_, i) => {
        const big = i % 5 === 0;
        const a = at(i * 6, R - 3);
        const b = at(i * 6, R - (big ? 11 : 6));
        return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--c-muted)" strokeWidth={big ? 2 : 1} />;
      })}
      {[12, 3, 6, 9].map((n) => {
        const p = at(n * 30, R - 22);
        return <text key={n} x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central" fontSize={12} fill="var(--c-ink-soft)" style={{ userSelect: "none" }}>{n}</text>;
      })}
      <line x1={C} y1={C} x2={hour.x} y2={hour.y} stroke={ink} strokeWidth={5} strokeLinecap="round" />
      <line x1={C} y1={C} x2={minute.x} y2={minute.y} stroke={m === null ? ink : "var(--c-primary)"} strokeWidth={3} strokeLinecap="round" />
      <circle cx={minute.x} cy={minute.y} r={m === null ? 0 : 6} fill="var(--c-primary)" />
      <circle cx={C} cy={C} r={4} fill={ink} />
    </svg>
  );
}

export { partOfDay };
