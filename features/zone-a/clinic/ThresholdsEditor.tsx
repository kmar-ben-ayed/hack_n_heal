import { useCallback, useEffect, useMemo, useState } from "react";
import type { ThresholdRule } from "@hk/contracts";
import type { ZoneApi } from "@hk/ui";
import { describeRuleFr, type MetricInfo } from "../thresholds.js";

type Level = 1 | 2 | 3;
const LEVELS: { value: Level; label: string }[] = [
  { value: 1, label: "1 · à noter (résumé)" },
  { value: 2, label: "2 · contacter le médecin aujourd'hui" },
  { value: 3, label: "3 · urgence, appeler le 190" },
];

interface Row {
  above: string;
  aboveLevel: Level;
  below: string;
  belowLevel: Level;
}
const emptyRow: Row = { above: "", aboveLevel: 2, below: "", belowLevel: 2 };

function rowOf(rule?: ThresholdRule): Row {
  if (!rule) return emptyRow;
  const a = rule.bands.find((b) => b.above !== undefined);
  const b = rule.bands.find((x) => x.below !== undefined);
  return { above: a ? String(a.above) : "", aboveLevel: (a?.level as Level) ?? 2, below: b ? String(b.below) : "", belowLevel: (b?.level as Level) ?? 2 };
}

/**
 * The doctor's alert thresholds for some metrics of this patient. Nothing alerts until a threshold is
 * set; the level then comes from core/safety and the patient sees that level's fixed message.
 */
export function ThresholdsEditor({ api, patientId, metrics: infos, inline = false }: { api: ZoneApi; patientId: string; metrics: MetricInfo[]; inline?: boolean }) {
  // Keyed on the ids, not the array: a new array each render would reload the thresholds in a loop.
  const key = infos.map((i) => i.id).join("\n");
  const metrics = useMemo(() => (key ? key.split("\n") : []), [key]);
  const info = (m: string) => infos.find((i) => i.id === m)!;
  const [rules, setRules] = useState<ThresholdRule[]>([]);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.get<ThresholdRule[]>(`/zone-a/patients/${patientId}/thresholds`).then((all) => {
      setRules(all);
      setRows(Object.fromEntries(metrics.map((m) => [m, rowOf(all.find((r) => r.metric === m))])));
    }, () => undefined);
  }, [api, patientId, metrics]);
  useEffect(load, [load]);

  async function save(m: string) {
    const r = rows[m] ?? emptyRow;
    setError(null);
    setSaved(null);
    try {
      await api.put(`/zone-a/patients/${patientId}/thresholds/${m}`, {
        ...(r.above.trim() ? { above: { value: Number(r.above.replace(",", ".")), level: r.aboveLevel } } : {}),
        ...(r.below.trim() ? { below: { value: Number(r.below.replace(",", ".")), level: r.belowLevel } } : {}),
      });
      setSaved(m);
      load();
    } catch {
      setError(`Seuil refusé pour « ${info(m).label} » (valeurs entre ${info(m).min} et ${info(m).max}, le seuil bas sous le seuil haut).`);
    }
  }

  const set = (m: string, patch: Partial<Row>) => setRows((cur) => ({ ...cur, [m]: { ...(cur[m] ?? emptyRow), ...patch } }));
  return (
    <Fold inline={inline} title={`Seuils d'alerte (${rules.filter((r) => metrics.includes(r.metric)).length} défini(s))`}>
      <p className="muted">Aucune alerte tant qu'aucun seuil n'est fixé.</p>
      {metrics.map((m) => {
        const r = rows[m] ?? emptyRow;
        const rule = rules.find((x) => x.metric === m);
        const unit = info(m).unit;
        return (
          <div key={m} className="stack-sm" style={{ padding: "12px 0", borderTop: "1px solid var(--c-line)" }}>
            <p>
              <strong>{info(m).label}</strong> <span className="muted">{rule ? `· actuel : ${describeRuleFr(info(m), rule.bands)}` : "· aucun seuil"}</span>
            </p>
            {(["above", "below"] as const).map((side) => (
              <div key={side} className="row">
                <label className="row" style={{ gap: 8 }}>
                  <span style={{ minWidth: 110 }}>{side === "above" ? "Au-dessus de" : "En dessous de"}</span>
                  <input className="input" style={{ width: 80 }} inputMode="decimal" value={r[side]} onChange={(e) => set(m, { [side]: e.target.value })} />
                  <span className="muted">{unit.trim()} →</span>
                </label>
                <select className="input" style={{ width: "auto" }} aria-label={`Niveau ${side === "above" ? "au-dessus" : "en dessous"}`} value={r[`${side}Level`]} onChange={(e) => set(m, { [`${side}Level`]: Number(e.target.value) as Level })}>
                  {LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                </select>
              </div>
            ))}
            <div className="row">
              <button className="btn btn-secondary btn-sm" onClick={() => save(m)}>Enregistrer</button>
              {saved === m && <span className="muted">enregistré</span>}
            </div>
          </div>
        );
      })}
      {error && <p className="field-error">{error}</p>}
    </Fold>
  );
}

/** Folded under a title, or shown as is when the page already gives it its own tab. */
function Fold({ inline, title, children }: { inline: boolean; title: string; children: import("react").ReactNode }) {
  if (inline) return <div>{children}</div>;
  return (
    <details>
      <summary style={{ cursor: "pointer", fontWeight: 600 }}>{title}</summary>
      {children}
    </details>
  );
}
