import { useCallback, useEffect, useState } from "react";
import { color, type ClinicPageProps } from "@hk/ui";
import { CONTEXT_FR, describeReadingFr, GlucoseContext, type GlucoseReading } from "../glucose.js";
import { ThresholdsEditor } from "./ThresholdsEditor.js";
import { staticMetric, type ThresholdMetric } from "../thresholds.js";

const GLUCOSE_METRICS = (["a.glucose.after-meal", "a.glucose.fasting", "a.glucose.before-meal", "a.glucose.bedtime", "a.glucose.night"] as ThresholdMetric[]).map(staticMetric);
import { subscribeLive } from "../liveShared.js";

const DAYS = 14;
const COLORS: Record<GlucoseContext, string> = {
  "after-meal": color.primary,
  fasting: color.success,
  "before-meal": color.primary,
  bedtime: color.accent,
  night: color.muted,
  other: color.lineStrong,
};
const when = (iso: string) => new Date(iso).toLocaleString("fr-TN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Readings of the last 14 days as dots, one colour per context. No "normal range" drawn: thresholds are the doctor's. */
function Chart({ readings }: { readings: GlucoseReading[] }) {
  const W = 640;
  const H = 220;
  const pad = { l: 44, r: 12, t: 12, b: 28 };
  const end = Date.now();
  const start = end - DAYS * 86_400_000;
  const shown = readings.filter((r) => Date.parse(r.measuredAt) >= start);
  const top = Math.max(300, ...shown.map((r) => r.valueMgDl)) + 20;
  const x = (iso: string) => pad.l + ((Date.parse(iso) - start) / (end - start)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - v / top) * (H - pad.t - pad.b);
  const ticks = [0, 100, 200, 300, 400, 500, 600].filter((v) => v <= top);
  const days = Array.from({ length: DAYS + 1 }, (_, i) => start + i * 86_400_000);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Glycémies des ${DAYS} derniers jours`} style={{ maxWidth: W }}>
      {ticks.map((v) => (
        <g key={v}>
          <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke={color.line} />
          <text x={pad.l - 6} y={y(v) + 4} fontSize="10" textAnchor="end" fill={color.muted}>{v}</text>
        </g>
      ))}
      {days.filter((_, i) => i % 2 === 0).map((d) => (
        <text key={d} x={x(new Date(d).toISOString())} y={H - 8} fontSize="10" textAnchor="middle" fill={color.muted}>
          {new Date(d).toLocaleDateString("fr-TN", { day: "2-digit", month: "2-digit" })}
        </text>
      ))}
      <text x={4} y={pad.t + 8} fontSize="10" fill={color.muted}>mg/dL</text>
      {shown.map((r) => (
        <circle key={r.entryId} cx={x(r.measuredAt)} cy={y(r.valueMgDl)} r={4.5} fill={COLORS[r.context]}>
          <title>{`${when(r.measuredAt)} · ${describeReadingFr(r)}`}</title>
        </circle>
      ))}
    </svg>
  );
}

/** Doctor's view of the patient's glucose readings: chart, legend and list. Live. */
export function GlucosePage({ patient, api }: ClinicPageProps) {
  const pid = patient.patient.id;
  const [items, setItems] = useState<GlucoseReading[] | null>(null);
  const load = useCallback(() => {
    api.get<GlucoseReading[]>(`/zone-a/patients/${pid}/glucose`).then(setItems, () => undefined);
  }, [api, pid]);
  useEffect(() => {
    load();
    return subscribeLive(api, `/zone-a/patients/${pid}/events`, (e) => {
      if (e.type === "glucose" || e.type === "reconnected" || e.type === "poll") load();
    });
  }, [api, pid, load]);

  const used = new Set(items?.map((r) => r.context));
  return (
    <div className="card">
      <h2>Glycémies</h2>
      {items?.length === 0 && <p className="muted">Pas encore de mesure.</p>}
      {items && items.length > 0 && (
        <>
          <Chart readings={items} />
          <p className="muted">
            {GlucoseContext.options.filter((c) => used.has(c)).map((c) => (
              <span key={c} style={{ marginRight: 12 }}>
                <span style={{ color: COLORS[c] }}>●</span> {CONTEXT_FR[c]}
              </span>
            ))}
          </p>
          <details>
            <summary>Toutes les mesures ({items.length})</summary>
            <table className="table">
              <tbody>
                {items.map((r) => (
                  <tr key={r.entryId}>
                    <td>{when(r.measuredAt)}</td>
                    <td>{describeReadingFr(r)}</td>
                    <td className="muted">{r.note ? `« ${r.note} »` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
      <ThresholdsEditor api={api} patientId={pid} metrics={GLUCOSE_METRICS} />
      <p className="muted">Valeurs saisies par le patient depuis son lecteur. Aucune zone « normale » n'est affichée : les seuils sont ceux que vous fixez.</p>
    </div>
  );
}
