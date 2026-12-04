import { color } from "@hk/ui";
import type { AnalysisReport } from "../analysisTypes.js";

type Point = AnalysisReport["scores"]["das28Series"][number];

const W = 640;
const H = 200;
const PAD = { left: 34, right: 12, top: 10, bottom: 26 };
const Y_MAX = 8;
type Bands = NonNullable<NonNullable<AnalysisReport["guide"]>["das28Bands"]>;
/** The guide's DAS28 bands (section 3), with the limits read from the clinical reference file. */
const bandsOf = (b: Bands) => [
  { from: 0, to: b.remission_below, fill: color.successSoft, label: "rémission" },
  { from: b.remission_below, to: b.low_max, fill: color.primarySoft, label: "faible" },
  { from: b.low_max, to: b.moderate_max, fill: color.warningSoft, label: "modérée" },
  { from: b.moderate_max, to: Y_MAX, fill: color.dangerSoft, label: "forte" },
];
const num = (n: number) => String(n).replace(".", ",");
const day = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "Africa/Tunis" });

/**
 * Auto-DAS28 over time (DAS28 module PDF, doctor cockpit): every weekly or flare report with a recent CRP or VS,
 * on the guide's bands, with the doctor's reference as a dashed line. Self-assessed: the joints are counted
 * by the patient. Points from a flare report are drawn as squares.
 */
export function Das28Curve({ series, reference, bands }: { series: readonly Point[]; reference: number | null; bands: Bands | null }) {
  if (series.length === 0) return null;
  const BANDS = bands ? bandsOf(bands) : [];
  const t0 = new Date(series[0]!.date).getTime();
  const t1 = new Date(series[series.length - 1]!.date).getTime();
  const span = Math.max(t1 - t0, 1);
  const x = (iso: string) => (series.length === 1 ? (PAD.left + W - PAD.right) / 2 : PAD.left + ((new Date(iso).getTime() - t0) / span) * (W - PAD.left - PAD.right));
  const y = (v: number) => PAD.top + (1 - Math.min(v, Y_MAX) / Y_MAX) * (H - PAD.top - PAD.bottom);
  const path = series.map((p, i) => `${i ? "L" : "M"}${x(p.date).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const ticks = series.length <= 6 ? series : series.filter((_, i) => i % Math.ceil(series.length / 6) === 0 || i === series.length - 1);

  return (
    <figure style={{ margin: "8px 0" }}>
      <figcaption className="muted" style={{ marginBottom: 4 }}>
        Évolution de l'auto-DAS28 ({series.length} mesure{series.length > 1 ? "s" : ""}) · zones du cahier · ● questionnaire hebdomadaire · ■ « mes douleurs ont augmenté »
        {reference !== null && ` · pointillés : référence du médecin ${num(reference)}`}
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Auto-DAS28 : ${series.map((p) => `${day(p.date)} ${num(p.value)}`).join(", ")}`}>
        {BANDS.map((b) => (
          <g key={b.label}>
            <rect x={PAD.left} y={y(b.to)} width={W - PAD.left - PAD.right} height={y(b.from) - y(b.to)} fill={b.fill} />
            <text x={W - PAD.right - 4} y={y(b.to) + 11} fontSize={10} textAnchor="end" fill={color.muted}>{b.label}</text>
          </g>
        ))}
        {BANDS.slice(1).map((b) => b.from).map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke={color.lineStrong} strokeWidth={1} />
            <text x={PAD.left - 4} y={y(v) + 3} fontSize={10} textAnchor="end" fill={color.muted}>{num(v)}</text>
          </g>
        ))}
        {reference !== null && <line x1={PAD.left} x2={W - PAD.right} y1={y(reference)} y2={y(reference)} stroke={color.primary} strokeDasharray="5 4" strokeWidth={1.5} />}
        <path d={path} fill="none" stroke={color.ink} strokeWidth={2} />
        {series.map((p) =>
          p.source === "ra-flare" ? (
            <rect key={p.date} x={x(p.date) - 5} y={y(p.value) - 5} width={10} height={10} fill={color.warning}>
              <title>{`${day(p.date)} · « mes douleurs ont augmenté » · DAS28-${p.kind.toUpperCase()} ${num(p.value)}`}</title>
            </rect>
          ) : (
            <circle key={p.date} cx={x(p.date)} cy={y(p.value)} r={4.5} fill={color.ink}>
              <title>{`${day(p.date)} · questionnaire hebdomadaire · DAS28-${p.kind.toUpperCase()} ${num(p.value)}`}</title>
            </circle>
          ),
        )}
        {ticks.map((p) => (
          <text key={p.date} x={x(p.date)} y={H - 8} fontSize={10} textAnchor="middle" fill={color.muted}>{day(p.date)}</text>
        ))}
      </svg>
    </figure>
  );
}
