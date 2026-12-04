import { useCallback, useEffect, useState } from "react";
import { Disclosure } from "./Disclosure.js";
import { color, type ZoneApi } from "@hk/ui";
import type { AnalysisReport } from "../analysisTypes.js";
import { subscribeLive } from "../liveShared.js";
import { Das28Curve } from "./Das28Curve.js";
import { JointMap } from "./JointMap.js";

const COLORS = {
  rouge: { border: color.danger, bg: color.dangerSoft, name: "Rouge" },
  orange: { border: color.warning, bg: color.warningSoft, name: "Orange" },
  facteur: { border: color.primary, bg: color.primarySoft, name: "Facteur" },
  vert: { border: color.success, bg: color.successSoft, name: "Vert" },
} as const;
/** "Orange · consultation sous 48 à 72 h (selon le cahier)": the meaning comes from the guide file. */
const levelLabel = (level: keyof typeof COLORS, guide: AnalysisReport["guide"]) =>
  guide ? `${COLORS[level].name} · ${guide.levels[level]} (selon le cahier)` : COLORS[level].name;
const num = (n: number) => String(n).replace(".", ",");
/** "↑ +2,66" from the earlier score to the new one. */
const change = (now: number, before: number) => {
  const d = Math.round((now - before) * 100) / 100;
  return d === 0 ? "=" : `${d > 0 ? "↑ +" : "↓ −"}${num(Math.abs(d))}`;
};
const STATUS = { detected: "critère du cahier rempli par les réponses", "to-check": "piste à vérifier" } as const;
const ORIGIN = { rule: "règle du cahier", ai: "proposé par l'IA", "rule+ai": "règle du cahier, expliqué par l'IA" } as const;

/**
 * Decision support for the doctor, from the med student's monitoring guide. Each lead shows the guide's
 * hypothesis and criteria, why the data point to it (with the exact facts) and the guide's suggestions.
 * Never shown to the patient.
 */
export function AnalysisPanel({ api, patientId }: { api: ZoneApi; patientId: string }) {
  const [report, setReport] = useState<AnalysisReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [showOthers, setShowOthers] = useState(false);
  /** Which of the patient's guides (by profile); the server's default first. */
  const [guide, setGuide] = useState<string | null>(null);
  const load = useCallback(() => {
    setLoading(true);
    api.get<AnalysisReport>(`/zone-a/patients/${patientId}/analysis${guide ? `?guide=${encodeURIComponent(guide)}` : ""}`).then(
      (r) => (setReport(r), setLoading(false)),
      () => setLoading(false),
    );
  }, [api, patientId, guide]);
  useEffect(() => {
    load();
    return subscribeLive(api, `/zone-a/patients/${patientId}/events`, (e) => {
      if (["response", "glucose", "alert", "visit", "labs", "ra-setup", "reconnected", "poll"].includes(e.type)) load();
    });
  }, [api, patientId, load]);

  if (!report) return loading ? <p className="muted">Analyse en cours…</p> : null;
  if (!report.supported) return null;
  const r3 = report.scores.rapid3;
  const others = report.items.filter((it) => it.level !== "rouge" && it.level !== "orange").length;
  return (
    <div className="card" style={{ margin: "16px 0" }}>
      <h3 style={{ marginTop: 6 }}>Aide à l'analyse · pistes à vérifier {loading && <span className="muted">· mise à jour…</span>}</h3>
      {report.guides.length > 1 && (
        <p role="group" aria-label="Cahier de surveillance">
          {report.guides.map((g) => (
            <button key={g.profile} className={g.profile === report.profile ? undefined : "secondary"} aria-pressed={g.profile === report.profile} onClick={() => setGuide(g.profile)} style={{ marginRight: 6 }}>
              {g.title_fr}
            </button>
          ))}
        </p>
      )}
      <p className="chips">
        <span className="chip">Médecin seulement</span>
        <span className="chip">Cahier {report.weekly ? report.weekly.title_fr.replace(/^questionnaire hebdomadaire\s*/i, "") : "PR"}</span>
        {report.model ? <span className="badge badge-primary" title={`Explications rédigées par l'assistant IA (${report.model}), vérifiées point par point`}>Explications : assistant IA</span> : <span className="chip">Sans IA</span>}
        {report.dropped > 0 && <span className="badge badge-warning">{report.dropped} proposition(s) IA écartée(s)</span>}
      </p>
      <p className="muted">Pistes à vérifier : ne remplace ni l'examen clinique ni votre jugement.</p>

      {report.weekly ? <GuideScores report={report} /> : (
        <>
          <p><strong>Scores</strong></p>
          <ul className="za-scores">
            <li>
            {r3 ? (
              <>
                RAPID3 simplifié {r3.score}/30 ({r3.band}){r3.previous !== null && `, semaine précédente ${r3.previous}/30`} <span className="muted">· approximation (fonction sur un seul item)</span>
              </>
            ) : (
              <span className="muted">RAPID3 : pas encore de questionnaire hebdomadaire</span>
            )}
            </li>
            <li>
            {report.scores.das28.computable ? (
              <>
                <strong>Auto-DAS28-{report.scores.das28.kind.toUpperCase()} {num(report.scores.das28.value)}</strong> ({report.scores.das28.band})
                {report.scores.das28.previous !== null && `, précédent ${num(report.scores.das28.previous)} (${change(report.scores.das28.value, report.scores.das28.previous)})`}
                {report.scores.das28.reference !== null && `, référence du médecin ${num(report.scores.das28.reference)} (${change(report.scores.das28.value, report.scores.das28.reference)})`}{" "}
                <span className="muted">
                  · auto-évalué : articulations comptées par le patient, à confirmer à l'examen ·{" "}
                  {report.scores.das28.source === "ra-flare" ? "« mes douleurs ont augmenté »" : "questionnaire hebdomadaire"} du{" "}
                  {new Date(report.scores.das28.date).toLocaleDateString("fr-FR", { timeZone: "Africa/Tunis" })}
                </span>
              </>
            ) : (
              <span className="muted">DAS28 non calculable ({report.scores.das28.reason})</span>
            )}
            </li>
            <li>
            {report.scores.haq ? (
              <>
                HAQ simplifié {String(report.scores.haq.score).replace(".", ",")}/3{report.scores.haq.previous !== null && `, précédent ${String(report.scores.haq.previous).replace(".", ",")}`}
                {report.scores.haq.due && <strong> · à refaire (plus de 3 mois)</strong>} <span className="muted">· approximation</span>
              </>
            ) : (
              <span className="muted">HAQ : pas encore rempli</span>
            )}
            </li>
          </ul>
          <Das28Curve series={report.scores.das28Series} bands={report.guide?.das28Bands ?? null} reference={report.scores.das28.computable ? report.scores.das28.reference : null} />
          <JointMap joints={report.scores.joints} />
        </>
      )}

      {report.items.length === 0 && (
        <p className="muted">
          {report.weekly && !report.weekly.date ? "Pas de questionnaire hebdomadaire rempli sur la période : aucune réponse à comparer au cahier." : "Aucune situation du cahier évoquée par les réponses de la période."}
        </p>
      )}
      {[...report.items.filter((it) => it.level === "rouge" || it.level === "orange"), ...(showOthers ? report.items.filter((it) => it.level !== "rouge" && it.level !== "orange") : [])].map((it) => {
        const c = COLORS[it.level];
        return (
          <div key={it.situationId} style={{ borderLeft: `4px solid ${c.border}`, background: c.bg, borderRadius: 6, padding: "8px 12px", margin: "8px 0" }}>
            <p className="chips" style={{ margin: 0 }}>
              <span className="badge" style={{ background: "var(--c-surface)", color: c.border }}>{levelLabel(it.level, report.guide)}</span>
              <span className="chip">{STATUS[it.status]}</span>
              <span className="chip">{ORIGIN[it.origin]}</span>
            </p>
            <p style={{ margin: "4px 0" }}><strong>{it.hypothesis_fr}</strong></p>
            {it.rationale_fr && <p style={{ margin: "4px 0" }}>{it.rationale_fr}</p>}
            {it.missing_fr && <p style={{ margin: "4px 0" }}><strong>{it.missing_fr.startsWith("réponse manquante") ? "À vérifier, données manquantes :" : "Critère du cahier non rempli :"}</strong> {it.missing_fr}</p>}
            <div className="za-disc-row">
              <Disclosure label="Sources" count={it.basis.length + 1}>
                <ul>
                  {it.basis.map((b) => <li key={b}>{report.facts[b] ?? b}</li>)}
                  <li>Critères du cahier : {it.criteria_fr}</li>
                </ul>
              </Disclosure>
            </div>
            {it.suggestions.length > 0 && (
              <>
                <p style={{ margin: "6px 0 2px" }} className="muted">Suggestions du cahier :</p>
                <ul style={{ margin: 0 }}>{it.suggestions.map((s) => <li key={s.id}>{s.text_fr}</li>)}</ul>
              </>
            )}
          </div>
        );
      })}
      {others > 0 && (
        <button className="btn btn-secondary btn-sm" onClick={() => setShowOthers((v) => !v)}>
          {showOthers ? "Masquer les autres pistes" : `Autres pistes : facteurs d'aggravation, suivi standard (${others})`}
        </button>
      )}
    </div>
  );
}

const day = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { timeZone: "Africa/Tunis" });

/**
 * Scores of a guide other than RA's, computed from the weekly answers when every input the guide names is
 * collected; otherwise "non calculable" with what is missing (never shown as a low value).
 */
function GuideScores({ report }: { report: AnalysisReport }) {
  const w = report.weekly!;
  return (
    <div>
      <p style={{ marginBottom: 4 }}>
        <strong>{w.title_fr}</strong> : {w.date ? `dernier rempli le ${day(w.date)}` : <span className="muted">pas rempli sur la période</span>}
      </p>
      <p style={{ margin: "4px 0" }}><strong>Scores du cahier :</strong></p>
      <ul style={{ marginTop: 0 }}>
        {report.scores.guide.map((s) => (
          <li key={s.id}>
            {s.computable ? (
              <>
                <strong>{s.name_fr} : {num(s.value!)}</strong> ({s.band})
                {s.previous !== null && `, précédent ${num(s.previous)} (${change(s.value!, s.previous)})`}
                {s.relevantChange !== null && <span className="muted"> · variation pertinente selon le cahier : {num(s.relevantChange)}</span>}
                <div className="za-disc-row">
                  <Disclosure label="Calcul (pré-calculé, à confirmer)" count={s.inputs.length}>
                    <ul>
                      {s.inputs.map((i) => <li key={i.label_fr}>{i.label_fr} : {i.value}</li>)}
                      <li>Lecture du cahier : {s.thresholds_fr}</li>
                    </ul>
                  </Disclosure>
                </div>
              </>
            ) : (
              <>
                {s.name_fr} <span className="badge badge-warning" style={{ marginLeft: 6 }}>non calculable</span>
                <div className="za-disc-row">
                  <Disclosure label="Ce qui manque" count={s.missing.length}>
                    <ul>{s.missing.map((m) => <li key={m}>{m}</li>)}</ul>
                  </Disclosure>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
