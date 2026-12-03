import { z } from "zod";

/**
 * What a doctor can set alert thresholds on, per patient. The rules are core's ThresholdRule; zone A
 * stores them and core/safety evaluates every new value against them. No default thresholds:
 * nothing alerts until the doctor sets a rule.
 */
export const THRESHOLD_METRICS = {
  "a.glucose.after-meal": { label: "Glycémie après repas", unit: "mg/dL", min: 20, max: 600 },
  "a.glucose.fasting": { label: "Glycémie à jeun", unit: "mg/dL", min: 20, max: 600 },
  "a.glucose.before-meal": { label: "Glycémie avant repas", unit: "mg/dL", min: 20, max: 600 },
  "a.glucose.bedtime": { label: "Glycémie au coucher", unit: "mg/dL", min: 20, max: 600 },
  "a.glucose.night": { label: "Glycémie la nuit", unit: "mg/dL", min: 20, max: 600 },
  "a.daily-checkin.fatigue": { label: "Fatigue (point du jour)", unit: "/10", min: 0, max: 10 },
  "a.daily-checkin.douleur": { label: "Douleur (point du jour)", unit: "/10", min: 0, max: 10 },
  "a.symptom-report.intensite": { label: "Intensité d'un symptôme signalé", unit: "/10", min: 0, max: 10 },
  "a.ra-weekly.ra-douleur": { label: "Douleur articulaire (hebdo PR)", unit: "/10", min: 0, max: 10 },
  "a.ra-weekly.ra-globale": { label: "Évaluation globale (hebdo PR)", unit: "/10", min: 0, max: 10 },
  "a.ra-weekly.ra-fatigue": { label: "Fatigue (hebdo PR)", unit: "/10", min: 0, max: 10 },
} as const;
export type ThresholdMetric = keyof typeof THRESHOLD_METRICS;
export const ThresholdMetric = z.enum(Object.keys(THRESHOLD_METRICS) as [ThresholdMetric, ...ThresholdMetric[]]);

/** What the doctor's form shows for one metric (code metrics above, or a weekly questionnaire's scale from data). */
export interface MetricInfo {
  id: string;
  label: string;
  unit: string;
  min: number;
  max: number;
}
export const staticMetric = (id: ThresholdMetric): MetricInfo => ({ id, ...THRESHOLD_METRICS[id] });

/** Levels a doctor's threshold can raise (0 = nothing to do, so not offered). */
const AlertLevel = z.union([z.literal(1), z.literal(2), z.literal(3)]);

/** What the doctor sends for one metric: up to one "above" and one "below" band. Empty = remove. */
export const ThresholdInput = z
  .object({
    above: z.object({ value: z.number(), level: AlertLevel }).optional(),
    below: z.object({ value: z.number(), level: AlertLevel }).optional(),
  })
  .refine((t) => !t.above || !t.below || t.below.value < t.above.value, { message: "the low threshold must be under the high one" });
export type ThresholdInput = z.infer<typeof ThresholdInput>;

const LEVEL_FR = { 1: "à noter", 2: "médecin aujourd'hui", 3: "urgence 190" } as const;

/** "au-dessus de 300 mg/dL → urgence 190 ; en dessous de 70 mg/dL → médecin aujourd'hui" */
export function describeRuleFr(metric: ThresholdMetric | { unit: string }, bands: readonly { above?: number; below?: number; level: number }[]): string {
  const unit = typeof metric === "string" ? THRESHOLD_METRICS[metric].unit : metric.unit;
  return bands
    .map((b) => `${b.above !== undefined ? `au-dessus de ${b.above}` : `en dessous de ${b.below}`} ${unit} → ${LEVEL_FR[b.level as 1 | 2 | 3] ?? `niveau ${b.level}`}`)
    .join(" ; ");
}
