"use client";
import { useCallback, useEffect, useState } from "react";
import type { JournalEntry, PatientSummaryResponse, SummaryLine } from "@hk/contracts";
import { api } from "@/lib/api";
import { Icon } from "./Icon";
import { ErrorState } from "./States";

const PERIODS = [
  { days: 14, label: "14 jours" },
  { days: 28, label: "4 semaines" },
  { days: 90, label: "3 mois" },
] as const;

const ZONE_FR: Record<SummaryLine["zone"], string> = { core: "Commun", "zone-a": "Suivi clinique", "zone-b": "Traitement", "zone-c": "Hygiène de vie" };

/** What each kind of entry is, in the doctor's words. Unknown types show their code. */
const ENTRY_FR: Record<string, string> = {
  "a.questionnaire-response": "Questionnaire rempli",
  "b.prescription-set": "Plan saisi par le médecin",
  "b.dose": "Réponse à une prise",
  "c.meal": "Repas noté",
  "c.meal-cancel": "Repas retiré",
  "c.activity": "Activité notée",
  "c.energy": "Énergie et sommeil",
  "c.checklist-tick": "Objectif coché",
  "c.hygiene": "Hygiène cochée",
  "c.reminder-tick": "Rappel coché",
  "c.goals-set": "Objectifs du médecin",
  "c.reminders-set": "Rappels du médecin",
  "c.settings-set": "Réglages du médecin",
  "c.review-response": "Bilan de la semaine",
};
const SOURCE_FR: Record<JournalEntry["source"], string> = { patient: "patient", caregiver: "aidant", doctor: "médecin" };
const when = (iso: string) => new Date(iso).toLocaleString("fr-TN", { timeZone: "Africa/Tunis", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const date = (iso: string) => new Date(iso).toLocaleDateString("fr-TN", { timeZone: "Africa/Tunis", day: "2-digit", month: "2-digit", year: "numeric" });

/** A short factual detail for the entries whose payload is simple. Nothing interpreted. */
function detail(e: JournalEntry): string | null {
  const p = e.payload as Record<string, unknown>;
  if (e.type === "b.dose") return `${String(p.slot).replace("T", " ")} · ${p.status === "taken" ? "pris" : "pas pris"}`;
  if (e.type === "c.activity") return `${p.minutes} min`;
  return null;
}

/**
 * Before the consultation (task K2): every zone's lines for the period, highest priority first. Each line opens
 * the dated journal entries behind it, so every statement can be checked. Observations only, never a diagnosis.
 */
export function BeforeConsultation({ id }: { id: string }) {
  const [days, setDays] = useState<number>(28);
  const [data, setData] = useState<PatientSummaryResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [entries, setEntries] = useState<Record<number, JournalEntry[] | "error">>({});

  const load = useCallback(() => {
    setFailed(false);
    setData(null);
    setOpen(null);
    setEntries({});
    const to = new Date();
    const from = new Date(to.getTime() - days * 86_400_000);
    api.patientSummary(id, from.toISOString(), to.toISOString()).then(setData).catch(() => setFailed(true));
  }, [id, days]);
  useEffect(load, [load]);

  async function toggle(i: number, line: SummaryLine) {
    if (open === i) return setOpen(null);
    setOpen(i);
    if (entries[i] && entries[i] !== "error") return;
    try {
      const list = await api.entries(id, line.sourceEntryIds);
      setEntries((e) => ({ ...e, [i]: list }));
    } catch {
      setEntries((e) => ({ ...e, [i]: "error" }));
    }
  }

  return (
    <section className="card stack">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h2 style={{ margin: 0 }}>Avant la consultation</h2>
          <p className="muted small" style={{ margin: 0 }}>
            Ce que le patient a noté, toutes rubriques. Chaque ligne renvoie aux saisies datées qui la justifient.
            {data && ` Du ${date(data.from)} au ${date(data.to)}.`}
          </p>
        </div>
        <div className="segmented" role="group" aria-label="Période">
          {PERIODS.map((p) => (
            <button key={p.days} type="button" aria-pressed={days === p.days} onClick={() => setDays(p.days)}>{p.label}</button>
          ))}
        </div>
      </div>

      {failed ? (
        <ErrorState message="Impossible de charger le résumé." onRetry={load} />
      ) : data === null ? (
        <div aria-busy="true"><span className="skeleton" style={{ width: "80%" }} /><span className="skeleton" style={{ width: "60%", marginTop: 8 }} /></div>
      ) : data.lines.length === 0 ? (
        <p className="muted">Rien de noté sur cette période dans les rubriques activées. L&apos;absence de saisie ne renseigne pas sur l&apos;état du patient : demandez-lui.</p>
      ) : (
        <ul className="stack" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {data.lines.map((l, i) => (
            <li key={i} style={{ borderTop: i ? "1px solid var(--c-line)" : 0, paddingTop: i ? 10 : 0 }}>
              <button
                type="button"
                onClick={() => toggle(i, l)}
                aria-expanded={open === i}
                style={{ all: "unset", cursor: "pointer", display: "flex", gap: 10, alignItems: "flex-start", width: "100%" }}
              >
                <span className={`badge ${l.priority >= 2 ? "badge-warning" : ""}`} style={{ flex: "none" }}>{ZONE_FR[l.zone]}</span>
                <span style={{ flex: 1 }}>{l.text}</span>
                <span className="muted small" style={{ flex: "none" }}>
                  {l.sourceEntryIds.length} saisie{l.sourceEntryIds.length > 1 ? "s" : ""} <Icon name="chevronRight" size={14} />
                </span>
              </button>
              {open === i && (
                <div style={{ margin: "8px 0 4px 0", paddingLeft: 12, borderLeft: "3px solid var(--c-line)" }}>
                  {entries[i] === "error" ? (
                    <p className="field-error" role="alert">Impossible de charger les saisies.</p>
                  ) : !entries[i] ? (
                    <span className="skeleton" style={{ width: 200 }} />
                  ) : (
                    <ul className="small" style={{ margin: 0, paddingLeft: 16 }}>
                      {(entries[i] as JournalEntry[]).map((e) => (
                        <li key={e.id}>
                          {when(e.occurredAt ?? e.submittedAt)} · {ENTRY_FR[e.type] ?? e.type} · par {SOURCE_FR[e.source]}
                          {detail(e) && <> · {detail(e)}</>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
