import { useCallback, useEffect, useState } from "react";
import type { ClinicPageProps } from "@hk/ui";
import type { PatientQuestion } from "../contracts.js";
import { subscribeLive } from "../liveShared.js";

const when = (iso: string) => new Date(iso).toLocaleString("fr-TN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** The patient's questions for the doctor: unanswered first, live. Reply in writing or mark as handled. */
export function PatientQuestionsPage({ patient, api }: ClinicPageProps) {
  const pid = patient.patient.id;
  const [items, setItems] = useState<PatientQuestion[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [live, setLive] = useState(false);

  const load = useCallback(() => {
    api.get<PatientQuestion[]>(`/zone-a/patients/${pid}/patient-questions`).then(setItems, () => undefined);
  }, [api, pid]);

  useEffect(() => {
    load();
    return subscribeLive(api, `/zone-a/patients/${pid}/events`, (e) => {
      if (e.type === "patient-question" || e.type === "reconnected" || e.type === "poll") load();
      setLive(e.type !== "poll");
    });
  }, [api, pid, load]);

  async function answer(q: PatientQuestion, withReply: boolean) {
    await api.put(`/zone-a/patients/${pid}/patient-questions/${q.entryId}/answer`, withReply ? { reply: drafts[q.entryId] ?? "" } : {});
    setDrafts((d) => ({ ...d, [q.entryId]: "" }));
    load();
  }

  const open = items?.filter((q) => !q.answeredAt) ?? [];
  const done = items?.filter((q) => q.answeredAt) ?? [];
  return (
    <div className="card">
      <h2>
        Questions du patient {open.length > 0 && <span className="badge badge-warning">{open.length} sans réponse</span>} {live && <span className="muted">· en direct</span>}
      </h2>
      {items?.length === 0 && <p className="muted">Aucune question pour l'instant.</p>}
      {open.map((q) => (
        <div key={q.entryId} style={{ borderLeft: "4px solid var(--c-primary)", padding: "4px 12px", margin: "12px 0" }}>
          <p className="muted" style={{ margin: 0 }}>{when(q.askedAt)}</p>
          <p style={{ margin: "4px 0" }}><strong>« {q.text} »</strong></p>
          <textarea className="input" rows={2} value={drafts[q.entryId] ?? ""} onChange={(e) => setDrafts((d) => ({ ...d, [q.entryId]: e.target.value }))} placeholder="Réponse écrite (facultative)" maxLength={2000} />
          <p>
            <button className="btn btn-sm" disabled={!(drafts[q.entryId] ?? "").trim()} onClick={() => answer(q, true)}>Envoyer la réponse</button>{" "}
            <button className="btn btn-secondary btn-sm" onClick={() => answer(q, false)}>Répondre au rendez-vous</button>
          </p>
        </div>
      ))}
      {done.length > 0 && (
        <details>
          <summary>Questions traitées ({done.length})</summary>
          {done.map((q) => (
            <p key={q.entryId}>
              <span className="muted">{when(q.askedAt)}</span> « {q.text} »<br />
              <span className="muted">{q.reply ? `Votre réponse : ${q.reply}` : "Traitée au rendez-vous"} · {when(q.answeredAt!)}</span>
            </p>
          ))}
        </details>
      )}
    </div>
  );
}
