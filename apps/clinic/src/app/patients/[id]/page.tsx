"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState, type ComponentType } from "react";
import { ModuleId, routesFor, type ActivationCodeResponse, type PatientWithModules } from "@hk/contracts";
import { MODULE_LABELS_FR, ZONE_LABELS_FR } from "@hk/i18n";
import { createZoneApi, type ClinicPageProps } from "@hk/ui";
import { api, API_URL, session } from "@/lib/api";
import { AGE_LABELS, LOCALE_LABELS, PROFILE_LABELS, SEX_LABELS } from "@/lib/labels";
import { useDoctor } from "@/lib/useDoctor";
import { zones } from "@/zones";

const BY_ZONE = (["a", "b", "c"] as const).map((z) => ({
  zone: z,
  modules: ModuleId.options.filter((m) => m.startsWith(`${z}.`)),
}));

/**
 * Patient page: the activation code, the patient's account status, and the doctor's switch for
 * every module (PDF part 0). A new code also serves as a password reset for the patient.
 */
export default function PatientPage() {
  const ready = useDoctor();
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<PatientWithModules | null>(null);
  const [code, setCode] = useState<ActivationCodeResponse | null>(null);
  const [saving, setSaving] = useState(false);
  const zoneApi = useMemo(() => createZoneApi(API_URL, session.get), []);

  useEffect(() => {
    if (!ready) return;
    api.getPatient(id).then(setData);
    const stored = sessionStorage.getItem(`hk.code.${id}`);
    if (stored) setCode(JSON.parse(stored));
  }, [ready, id]);

  async function toggle(m: ModuleId) {
    if (!data) return;
    const next = data.enabledModules.includes(m) ? data.enabledModules.filter((x) => x !== m) : [...data.enabledModules, m];
    setSaving(true);
    setData(await api.setModules(id, next));
    setSaving(false);
  }

  async function reissue() {
    const c = await api.newCode(id);
    sessionStorage.setItem(`hk.code.${id}`, JSON.stringify(c));
    setCode(c);
  }

  if (!data) return <p className="muted">Chargement…</p>;
  const { patient, enabledModules, hasAccount } = data;
  const zonePages = routesFor(zones, enabledModules, "clinic");

  return (
    <>
      <p><Link href="/patients">← Mes patients</Link></p>
      <div className="card">
        <h1>{patient.displayName}</h1>
        <p className="muted">
          {patient.profiles.map((p) => PROFILE_LABELS[p]).join(" + ")} · {AGE_LABELS[patient.ageBand]} ·{" "}
          {patient.sex && `${SEX_LABELS[patient.sex]} · `}
          {LOCALE_LABELS[patient.locale]}
          {patient.simulated && " · patient fictif"}
        </p>
      </div>

      <div className="card">
        <h2>Accès du patient</h2>
        <p>
          {hasAccount
            ? "Compte créé : le patient se connecte avec son e-mail et son mot de passe."
            : "Pas encore activé : le patient doit saisir le code, puis choisir son e-mail et son mot de passe."}
        </p>
        {code ? (
          <>
            <div className="code">{code.code}</div>
            <p className="muted">
              À remettre au patient. Usage unique, valable jusqu'au {new Date(code.expiresAt).toLocaleDateString("fr-FR")}.
            </p>
          </>
        ) : (
          <p className="muted">
            Le code n'est affiché qu'une fois. Générez-en un nouveau si le patient l'a perdu
            {hasAccount && " ou a oublié son mot de passe : il pourra en choisir un nouveau et ses autres appareils seront déconnectés"}.
          </p>
        )}
        <button className="secondary" onClick={reissue}>
          {hasAccount ? "Nouveau code (réinitialiser le mot de passe)" : "Générer un nouveau code"}
        </button>
      </div>

      <div className="card">
        <h2>Modules activés {saving && <span className="muted">· enregistrement…</span>}</h2>
        <p className="muted">Vous activez ou désactivez chaque module pour ce patient. Le patient ne voit que les modules activés.</p>
        <div className="zones">
          {BY_ZONE.map(({ zone, modules }) => (
            <div key={zone} className="checks">
              <strong>{ZONE_LABELS_FR[zone]}</strong>
              {modules.map((m) => (
                <label key={m}>
                  <input type="checkbox" checked={enabledModules.includes(m)} onChange={() => toggle(m)} />
                  {MODULE_LABELS_FR[m]}
                </label>
              ))}
            </div>
          ))}
        </div>
      </div>

      {zonePages.map(({ zone, route }) => {
        const Page = route.component as ComponentType<ClinicPageProps>;
        return <Page key={zone + route.path} patient={data} api={zoneApi} />;
      })}
    </>
  );
}
