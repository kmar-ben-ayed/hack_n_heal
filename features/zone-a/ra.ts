import { z } from "zod";

/**
 * Rheumatoid arthritis, from the med student's monitoring guide ("Cahier de surveillance PR"):
 * the doctor's setup (section 1A), lab results entered by the patient (section 1B) and the 28 joints of
 * the DAS28 (section 3). Shared by the server, the clinic and the patient app (no server code here).
 */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "AAAA-MM-JJ");

/** Section 1A: set by the doctor for an RA patient. */
export const RaSetup = z.object({
  serology: z.enum(["seropositive", "seronegative", "unknown"]).default("unknown"),
  rf: z.boolean().optional(),
  antiCcp: z.boolean().optional(),
  /** High FR / anti-CCP titres (poor-prognosis factor, guide section 4A). */
  highTitres: z.boolean().optional(),
  erosive: z.boolean().optional(),
  das28Reference: z.number().min(0).max(10).optional(),
  /** Treatments of the guide's table (ids from the reference), with the doctor's protocol. */
  treatments: z
    .array(z.object({ id: z.string(), dose: z.string().max(80).optional(), route: z.string().max(80).optional(), day: z.string().max(40).optional(), since: isoDate.optional() }))
    .max(10)
    .default([]),
  /** Symptomatic treatments the patient may take (ains, antalgiques, corticoides). */
  symptomaticAllowed: z.array(z.enum(["ains", "antalgiques", "corticoides"])).default([]),
  /** Start of steroid treatment, for the "more than 6 months" alert. */
  corticoidsSince: isoDate.optional(),
  /** Lab check every N weeks (NFS, transaminases, créatinine). */
  labEveryWeeks: z.number().int().min(1).max(52).optional(),
  comorbidities: z.array(z.enum(["hta", "diabete", "cardiovasculaire", "osteoporose", "depression"])).default([]),
  smoker: z.enum(["yes", "no", "former", "unknown"]).default("unknown"),
  pregnancy: z.enum(["none", "project", "pregnant", "postpartum"]).default("none"),
  deliveryDate: isoDate.optional(),
  /** Persistent high activity or failure of conventional DMARDs (poor-prognosis factor). */
  dmardFailure: z.boolean().optional(),
  lastInfiltration: z.object({ date: isoDate, joint: z.string().max(60).optional() }).optional(),
});
export type RaSetup = z.infer<typeof RaSetup>;

export const COMORBIDITY_FR = { hta: "HTA", diabete: "diabète", cardiovasculaire: "risque cardiovasculaire", osteoporose: "ostéoporose", depression: "dépression" } as const;

/** Section 1B: lab results typed by the patient from their report (journal entry "a.lab-result"). */
export const LAB_ENTRY_TYPE = "a.lab-result";
export const LAB_MODULE = "a.lab-scan";
export const LAB_FIELDS = {
  crp: { label: "CRP", unit: "mg/L", max: 500 },
  vs: { label: "VS (1re heure)", unit: "mm/h", max: 200 },
  gb: { label: "Globules blancs", unit: "G/L", max: 100 },
  hb: { label: "Hémoglobine", unit: "g/dL", max: 25 },
  plaquettes: { label: "Plaquettes", unit: "G/L", max: 2000 },
  asat: { label: "ASAT (transaminases)", unit: "UI/L", max: 5000 },
  alat: { label: "ALAT (transaminases)", unit: "UI/L", max: 5000 },
  creatinine: { label: "Créatininémie", unit: "µmol/L", max: 3000 },
  // Lupus guide (sections 1B and 5): "protéinurie supérieure ou égale à 0,5 g/24h".
  proteinurie: { label: "Protéinurie des 24 h", unit: "g/24h", max: 50 },
} as const;
export type LabField = keyof typeof LAB_FIELDS;

export const LabResultInput = z
  .object({
    sampledOn: isoDate,
    /** "scan": read from a document the patient attached, then checked by the patient. */
    source: z.enum(["manual", "scan"]).optional(),
    ...Object.fromEntries(Object.entries(LAB_FIELDS).map(([k, f]) => [k, z.number().min(0).max(f.max).optional()])),
  } as { sampledOn: typeof isoDate; source: z.ZodOptional<z.ZodEnum<["manual", "scan"]>> } & Record<LabField, z.ZodOptional<z.ZodNumber>>)
  .refine((r) => (Object.keys(LAB_FIELDS) as LabField[]).some((k) => r[k] !== undefined), { message: "at least one value" });
export type LabResultInput = z.infer<typeof LabResultInput>;
export interface LabResult extends LabResultInput {
  entryId: string;
  submittedAt: string;
}

/** The 28 joints of the DAS28 (guide section 3), for the joint counts of the weekly questionnaire. */
const SIDES = [
  ["d", "droit"],
  ["g", "gauche"],
] as const;
const FINGERS = ["pouce", "index", "majeur", "annulaire", "auriculaire"] as const;
export const JOINTS_28: { id: string; label: string }[] = [
  ...SIDES.flatMap(([s, w]) => [
    { id: `epaule-${s}`, label: `Épaule ${w === "droit" ? "droite" : "gauche"}` },
    { id: `coude-${s}`, label: `Coude ${w}` },
    { id: `poignet-${s}`, label: `Poignet ${w}` },
    { id: `genou-${s}`, label: `Genou ${w}` },
  ]),
  ...SIDES.flatMap(([s, w]) => FINGERS.map((f, i) => ({ id: `mcp${i + 1}-${s}`, label: `${f[0]!.toUpperCase() + f.slice(1)} ${w === "droit" ? "droit" : "gauche"}, base (MCP)` }))),
  ...SIDES.flatMap(([s, w]) => FINGERS.map((f, i) => ({ id: `ipp${i + 1}-${s}`, label: `${f[0]!.toUpperCase() + f.slice(1)} ${w === "droit" ? "droit" : "gauche"}, milieu (IPP)` }))),
];

/**
 * Where each of the 28 joints sits on the joint map (patient picker and clinic map), in % of its panel.
 * Seen from behind, like the patient looks at their own body and the backs of their hands: the right side
 * is on the right. Hands are drawn large so each joint stays easy to touch.
 */
export type JointPanel = "body" | "main-g" | "main-d";
const FINGER_X = [85, 66, 50, 35, 20]; // left hand: thumb on the right (towards the body), little finger on the left
export const JOINT_POSITIONS: Record<string, { panel: JointPanel; x: number; y: number }> = {
  "epaule-g": { panel: "body", x: 30, y: 22 },
  "coude-g": { panel: "body", x: 22, y: 40 },
  "poignet-g": { panel: "body", x: 16, y: 56 },
  "genou-g": { panel: "body", x: 40, y: 78 },
  "epaule-d": { panel: "body", x: 70, y: 22 },
  "coude-d": { panel: "body", x: 78, y: 40 },
  "poignet-d": { panel: "body", x: 84, y: 56 },
  "genou-d": { panel: "body", x: 60, y: 78 },
  ...Object.fromEntries(
    (["g", "d"] as const).flatMap((s) =>
      FINGER_X.flatMap((fx, i) => {
        const x = s === "g" ? fx : 100 - fx;
        const thumb = i === 0;
        return [
          [`mcp${i + 1}-${s}`, { panel: `main-${s}` as JointPanel, x, y: thumb ? 74 : 60 }],
          [`ipp${i + 1}-${s}`, { panel: `main-${s}` as JointPanel, x, y: thumb ? 52 : 32 }],
        ];
      }),
    ),
  ),
};
