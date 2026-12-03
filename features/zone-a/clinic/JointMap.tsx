import { color } from "@hk/ui";
import type { AnalysisReport } from "../analysisTypes.js";
import { JOINT_POSITIONS, JOINTS_28, type JointPanel } from "../ra.js";

type Joints = NonNullable<AnalysisReport["scores"]["joints"]>;

const LABEL = new Map(JOINTS_28.map((j) => [j.id, j.label]));
/** Where each panel sits in the drawing (same % coordinates as the patient's map). */
const PANELS: Record<JointPanel, { x: number; y: number; w: number; h: number; title: string }> = {
  body: { x: 0, y: 14, w: 190, h: 250, title: "Corps (vu de dos)" },
  "main-g": { x: 200, y: 14, w: 190, h: 120, title: "Main gauche (dos)" },
  "main-d": { x: 410, y: 14, w: 190, h: 120, title: "Main droite (dos)" },
};
/** Rounded shapes of the figure, in % of the panel: x, y, w, h. */
const BODY = [[42, 1, 16, 12], [33, 15, 34, 42], [14, 18, 15, 44], [71, 18, 15, 44], [36, 55, 12, 42], [52, 55, 12, 42]] as const;
const hand = (side: "g" | "d") => {
  const m = (x: number, w: number) => (side === "g" ? x : 100 - x - w);
  return [[m(14, 64), 50, 64, 46], ...[66, 50, 35, 20].map((fx) => [m(fx - 6, 12), 18, 12, 46]), [m(78, 14), 44, 14, 36]] as [number, number, number, number][];
};
const FIGURES: Record<JointPanel, readonly (readonly [number, number, number, number])[]> = { body: BODY, "main-g": hand("g"), "main-d": hand("d") };
const day = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { timeZone: "Africa/Tunis" });

/**
 * The 28 joints as the patient marked them (DAS28 module PDF, cockpit): painful joints filled, swollen joints
 * ringed. Self-assessed, to confirm at the examination.
 */
export function JointMap({ joints }: { joints: Joints | null }) {
  if (!joints) return null;
  const tender = new Set(joints.tender);
  const swollen = new Set(joints.swollen);
  const names = (ids: string[]) => (ids.length ? ids.map((j) => LABEL.get(j) ?? j).join(", ") : "aucune");
  return (
    <figure style={{ margin: "8px 0" }}>
      <figcaption className="muted" style={{ marginBottom: 4 }}>
        Articulations marquées par le patient ({joints.source === "ra-flare" ? "« mes douleurs ont augmenté »" : "questionnaire hebdomadaire"} du {day(joints.date)}) · ● douloureuse (NAD {tender.size}) · ◯ gonflée (NAG {swollen.size}) · à confirmer à l'examen
      </figcaption>
      <svg viewBox="0 0 600 270" width="100%" style={{ maxWidth: 640 }} role="img" aria-label={`Douloureuses : ${names(joints.tender)}. Gonflées : ${names(joints.swollen)}.`}>
        {(Object.keys(PANELS) as JointPanel[]).map((id) => {
          const p = PANELS[id];
          const X = (v: number) => p.x + (v / 100) * p.w;
          const Y = (v: number) => p.y + (v / 100) * p.h;
          return (
            <g key={id}>
              <text x={p.x + p.w / 2} y={10} fontSize={11} textAnchor="middle" fill={color.muted}>{p.title}</text>
              {FIGURES[id].map(([x, y, w, h], i) => (
                <rect key={i} x={X(x)} y={Y(y)} width={(w / 100) * p.w} height={(h / 100) * p.h} rx={Math.min((w / 100) * p.w, (h / 100) * p.h) / 2} fill={color.surfaceSunken} />
              ))}
              {Object.entries(JOINT_POSITIONS)
                .filter(([, j]) => j.panel === id)
                .map(([jid, j]) => {
                  const t = tender.has(jid);
                  const s = swollen.has(jid);
                  return (
                    <g key={jid}>
                      {s && <circle cx={X(j.x)} cy={Y(j.y)} r={9} fill="none" stroke={color.primary} strokeWidth={2.5} />}
                      <circle cx={X(j.x)} cy={Y(j.y)} r={5} fill={t ? color.warning : color.surface} stroke={t ? color.warning : color.muted} strokeWidth={1.5}>
                        <title>{`${LABEL.get(jid)}${t ? " · douloureuse" : ""}${s ? " · gonflée" : ""}`}</title>
                      </circle>
                    </g>
                  );
                })}
            </g>
          );
        })}
      </svg>
      <p className="muted" style={{ margin: "2px 0" }}>Douloureuses : {names(joints.tender)} · Gonflées : {names(joints.swollen)}</p>
    </figure>
  );
}
