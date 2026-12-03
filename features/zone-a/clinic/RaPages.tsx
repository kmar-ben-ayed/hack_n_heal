import { useCallback, useEffect, useState, type FormEvent } from "react";
import { color, type ClinicPageProps } from "@hk/ui";
import type { ClinicalReference } from "../contracts.js";
import { COMORBIDITY_FR, LAB_FIELDS, RaSetup, type LabField, type LabResult } from "../ra.js";
import { subscribeLive } from "../liveShared.js";

type Treatment = ClinicalReference["treatments"][number];
type Limit = ClinicalReference["lab_limits"][number];
const FIELDS = Object.keys(LAB_FIELDS) as LabField[];
const fr = (n: number) => String(n).replace(".", ",");
const SYMPTOMATIC = ["ains", "antalgiques", "corticoides"] as const;

/**
 * The doctor's RA setup (guide section 1A): serology, reference DAS28, background treatment protocol,
 * symptomatic drugs allowed, steroid start date, lab frequency, vigilance profile, last infiltration.
 * It feeds the decision support (drug monitoring points, overdue labs, aggravating factors). RA patients only.
 */
export function RaSetupPage({ patient, api }: ClinicPageProps) {
  const pid = patient.patient.id;
  const [setup, setSetup] = useState<RaSetup>(RaSetup.parse({}));
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api.get<{ setup: RaSetup | null; treatments: Treatment[] }>(`/zone-a/patients/${pid}/ra-setup`).then(
      (r) => (setTreatments(r.treatments), r.setup && setSetup(r.setup)),
      () => undefined,
    );
  }, [api, pid]);
  useEffect(load, [load]);
  if (!patient.patient.profiles.includes("rheumatoid-arthritis")) return null;

  const set = <K extends keyof RaSetup>(k: K, v: RaSetup[K]) => setSetup((s) => ({ ...s, [k]: v }));
  const opt = (v: string) => (v.trim() === "" ? undefined : v.trim());
  const tri = (v: boolean | undefined, on: (x: boolean | undefined) => void, label: string) => (
    <label style={{ marginRight: 14 }}>
      {label}{" "}
      <select className="input" style={{ width: "auto" }} value={v === undefined ? "" : v ? "yes" : "no"} onChange={(e) => on(e.target.value === "" ? undefined : e.target.value === "yes")}>
        <option value="">non renseigné</option>
        <option value="yes">oui</option>
        <option value="no">non</option>
      </select>
    </label>
  );
  const background = treatments.filter((t) => !["ains", "antalgiques", "corticoides", "infiltration"].includes(t.id));
  const protocol = (id: string) => setup.treatments.find((t) => t.id === id);
  const toggleTreatment = (id: string, on: boolean) => set("treatments", on ? [...setup.treatments, { id }] : setup.treatments.filter((t) => t.id !== id));
  const editTreatment = (id: string, k: "dose" | "route" | "day" | "since", v: string) =>
    set("treatments", setup.treatments.map((t) => (t.id === id ? { ...t, [k]: opt(v) } : t)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = RaSetup.safeParse(setup);
    if (!parsed.success) return setError(parsed.error.issues.map((i) => `${i.path.join(".")} : ${i.message}`).join(" ; "));
    try {
      const r = await api.put<{ updatedAt: string }>(`/zone-a/patients/${pid}/ra-setup`, parsed.data);
      setSaved(new Date(r.updatedAt).toLocaleString("fr-TN"));
    } catch {
      setError("Enregistrement impossible.");
    }
  }

  return (
    <form onSubmit={submit} className="card" style={{ margin: "16px 0" }}>
      <h3 style={{ marginTop: 6 }}>Dossier polyarthrite (paramétrage du médecin)</h3>
      <p className="muted" style={{ marginTop: 0 }}>Section 1A du cahier de surveillance. Sert à l'aide à l'analyse : points de surveillance des traitements, bilans en retard, facteurs d'aggravation.</p>

      <h4>Profil de la maladie</h4>
      <label style={{ marginRight: 14 }}>
        Sérologie{" "}
        <select className="input" style={{ width: "auto" }} value={setup.serology} onChange={(e) => set("serology", e.target.value as RaSetup["serology"])}>
          <option value="unknown">non renseignée</option>
          <option value="seropositive">séropositive</option>
          <option value="seronegative">séronégative</option>
        </select>
      </label>
      {tri(setup.rf, (v) => set("rf", v), "FR positif")}
      {tri(setup.antiCcp, (v) => set("antiCcp", v), "Anti-CCP positifs")}
      {tri(setup.highTitres, (v) => set("highTitres", v), "Taux élevés")}
      {tri(setup.erosive, (v) => set("erosive", v), "Érosive")}
      <label>
        DAS28 de référence{" "}
        <input className="input" type="number" step="0.01" min={0} max={10} style={{ width: 80 }} value={setup.das28Reference ?? ""} onChange={(e) => set("das28Reference", e.target.value === "" ? undefined : Number(e.target.value))} />
      </label>

      <h4>Traitement de fond (protocole)</h4>
      {background.map((t) => {
        const p = protocol(t.id);
        return (
          <div key={t.id} style={{ margin: "4px 0" }}>
            <label>
              <input type="checkbox" checked={!!p} onChange={(e) => toggleTreatment(t.id, e.target.checked)} /> <strong>{t.name_fr}</strong> <span className="muted">({t.class_fr}, {t.route_fr})</span>
            </label>
            {p && (
              <div style={{ marginLeft: 24 }}>
                <input className="input" placeholder="Dose" value={p.dose ?? ""} onChange={(e) => editTreatment(t.id, "dose", e.target.value)} style={{ width: 120 }} />{" "}
                <input className="input" placeholder="Voie" value={p.route ?? ""} onChange={(e) => editTreatment(t.id, "route", e.target.value)} style={{ width: 120 }} />{" "}
                <input className="input" placeholder="Jour de prise" value={p.day ?? ""} onChange={(e) => editTreatment(t.id, "day", e.target.value)} style={{ width: 120 }} />{" "}
                <label className="muted">depuis <input className="input" style={{ width: "auto" }} type="date" value={p.since ?? ""} onChange={(e) => editTreatment(t.id, "since", e.target.value)} /></label>
                <p className="muted" style={{ margin: "2px 0" }}>Surveillance (cahier) : {t.monitoring_fr}</p>
              </div>
            )}
          </div>
        );
      })}

      <h4>Traitements symptomatiques autorisés</h4>
      {SYMPTOMATIC.map((id) => (
        <label key={id} style={{ marginRight: 14 }}>
          <input
            type="checkbox"
            checked={setup.symptomaticAllowed.includes(id)}
            onChange={(e) => set("symptomaticAllowed", e.target.checked ? [...setup.symptomaticAllowed, id] : setup.symptomaticAllowed.filter((x) => x !== id))}
          />{" "}
          {treatments.find((t) => t.id === id)?.name_fr ?? id}
        </label>
      ))}
      <p>
        <label>
          Corticoïdes depuis le <input className="input" style={{ width: "auto" }} type="date" value={setup.corticoidsSince ?? ""} onChange={(e) => set("corticoidsSince", opt(e.target.value))} />
        </label>{" "}
        <span className="muted">(alerte du cahier au-delà de 6 mois)</span>
      </p>
      <p>
        <label>
          Bilan biologique (NFS, transaminases, créatinine) toutes les{" "}
          <input className="input" type="number" min={1} max={52} style={{ width: 60 }} value={setup.labEveryWeeks ?? ""} onChange={(e) => set("labEveryWeeks", e.target.value === "" ? undefined : Number(e.target.value))} /> semaines
        </label>
      </p>

      <h4>Profil de vigilance</h4>
      <p>
        Comorbidités :{" "}
        {(Object.keys(COMORBIDITY_FR) as (keyof typeof COMORBIDITY_FR)[]).map((c) => (
          <label key={c} style={{ marginRight: 12 }}>
            <input type="checkbox" checked={setup.comorbidities.includes(c)} onChange={(e) => set("comorbidities", e.target.checked ? [...setup.comorbidities, c] : setup.comorbidities.filter((x) => x !== c))} /> {COMORBIDITY_FR[c]}
          </label>
        ))}
      </p>
      <label style={{ marginRight: 14 }}>
        Tabac{" "}
        <select className="input" style={{ width: "auto" }} value={setup.smoker} onChange={(e) => set("smoker", e.target.value as RaSetup["smoker"])}>
          <option value="unknown">non renseigné</option>
          <option value="yes">fumeur actif</option>
          <option value="former">ancien fumeur</option>
          <option value="no">non-fumeur</option>
        </select>
      </label>
      <label style={{ marginRight: 14 }}>
        Grossesse{" "}
        <select className="input" style={{ width: "auto" }} value={setup.pregnancy} onChange={(e) => set("pregnancy", e.target.value as RaSetup["pregnancy"])}>
          <option value="none">non concernée</option>
          <option value="project">projet de grossesse</option>
          <option value="pregnant">grossesse en cours</option>
          <option value="postpartum">post-partum</option>
        </select>
      </label>
      {setup.pregnancy === "postpartum" && (
        <label>
          Accouchement le <input className="input" style={{ width: "auto" }} type="date" value={setup.deliveryDate ?? ""} onChange={(e) => set("deliveryDate", opt(e.target.value))} />
        </label>
      )}
      <p>{tri(setup.dmardFailure, (v) => set("dmardFailure", v), "Activité élevée persistante ou échec des traitements de fond conventionnels")}</p>

      <h4>Dernière infiltration</h4>
      <label>
        Date{" "}
        <input className="input" style={{ width: "auto" }}
          type="date"
          value={setup.lastInfiltration?.date ?? ""}
          onChange={(e) => set("lastInfiltration", e.target.value ? { date: e.target.value, joint: setup.lastInfiltration?.joint } : undefined)}
        />
      </label>{" "}
      {setup.lastInfiltration && (
        <input className="input" style={{ width: "auto" }} placeholder="Articulation" value={setup.lastInfiltration.joint ?? ""} onChange={(e) => set("lastInfiltration", { date: setup.lastInfiltration!.date, joint: opt(e.target.value) })} />
      )}
      <span className="muted"> (surveillance du cahier : 7 à 14 jours)</span>

      <p>
        <button className="btn btn-sm" type="submit">Enregistrer le dossier</button> {saved && <span className="muted">Enregistré ({saved}).</span>}
        {error && <span style={{ color: color.danger }}> {error}</span>}
      </p>
    </form>
  );
}

/** Lab results typed by the patient (guide section 1B), with the guide's limits. Live. */
export function LabsPage({ patient, api }: ClinicPageProps) {
  const pid = patient.patient.id;
  const [data, setData] = useState<{ results: LabResult[]; limits: Limit[] } | null>(null);
  const load = useCallback(() => {
    api.get<{ results: LabResult[]; limits: Limit[] }>(`/zone-a/patients/${pid}/labs`).then(setData, () => undefined);
  }, [api, pid]);
  useEffect(() => {
    load();
    return subscribeLive(api, `/zone-a/patients/${pid}/events`, (e) => {
      if (e.type === "labs" || e.type === "reconnected" || e.type === "poll") load();
    });
  }, [api, pid, load]);
  if (!data) return <p className="muted">Chargement…</p>;
  const limitOf = (f: LabField) => data.limits.find((l) => l.id === f);
  const outside = (f: LabField, v: number) => {
    const l = limitOf(f);
    return !!l && ((l.low !== undefined && v < l.low) || (l.high !== undefined && v > l.high));
  };
  const shown = FIELDS.filter((f) => data.results.some((r) => r[f] !== undefined));
  return (
    <div className="card">
      <h2>Bilans biologiques saisis par le patient</h2>
      <p className="muted">
        Valeurs recopiées par le patient depuis son compte rendu. Les valeurs en dehors des limites du référentiel
         sont en gras.
      </p>
      {data.results.length === 0 ? (
        <p className="muted">Aucun bilan saisi.</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Prélèvement</th>
              {shown.map((f) => {
                const l = limitOf(f);
                return (
                  <th key={f}>
                    {LAB_FIELDS[f].label} <span className="muted">({LAB_FIELDS[f].unit}{l ? `, ${l.low !== undefined ? `≥ ${fr(l.low)}` : `≤ ${fr(l.high!)}`}` : ""})</span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {data.results.map((r) => (
              <tr key={r.entryId}>
                <td>
                  {new Date(`${r.sampledOn}T12:00:00Z`).toLocaleDateString("fr-TN")}
                  {r.source === "scan" && <span className="muted"> · lu sur le document joint, vérifié par le patient</span>}
                </td>
                {shown.map((f) => (
                  <td key={f} style={r[f] !== undefined && outside(f, r[f]!) ? { fontWeight: 700 } : undefined}>
                    {r[f] !== undefined ? fr(r[f]!) : "–"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
