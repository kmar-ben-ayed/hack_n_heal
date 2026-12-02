"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { ModuleId, routesFor, type ActivationCodeResponse, type PatientWithModules } from "@hk/contracts";
import { MODULE_LABELS_FR, ZONE_LABELS_FR } from "@hk/i18n";
import { createZoneApi, type ClinicPageProps } from "@hk/ui";
import { api, API_URL, session } from "@/lib/api";
import { AGE_LABELS, LOCALE_LABELS, PROFILE_LABELS, SEX_LABELS } from "@/lib/labels";
import { useDoctor } from "@/lib/useDoctor";
import { zones } from "@/zones";
import { AccountBadge } from "@/components/AccountBadge";
import { Icon } from "@/components/Icon";
import { ErrorState, FieldError } from "@/components/States";

const BY_ZONE = (["a", "b", "c"] as const).map((z) => ({
  zone: z,
  modules: ModuleId.options.filter((m) => m.startsWith(`${z}.`)),
}));

/** Labels end in "(optionnel)" or "(repli)"; show that part as a quiet suffix. */
const splitLabel = (label: string) => {
  const m = /^(.*?)\s*(\((?:optionnel|repli)\))$/.exec(label);
  return m ? { name: m[1]!, opt: m[2]! } : { name: label, opt: null };
};

/**
 * Patient page: the activation code, the patient's account status, and the doctor's switch for
 * every module (PDF part 0). A new code also serves as a password reset for the patient.
 */
export default function PatientPage() {
  const ready = useDoctor();
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<PatientWithModules | null>(null);
  const [failed, setFailed] = useState(false);
  const [code, setCode] = useState<ActivationCodeResponse | null>(null);
  const zoneApi = useMemo(() => createZoneApi(API_URL, session.get), []);

  const load = useCallback(() => {
    setFailed(false);
    api.getPatient(id).then(setData).catch(() => setFailed(true));
  }, [id]);

  useEffect(() => {
    if (!ready) return;
    load();
    const stored = sessionStorage.getItem(`hk.code.${id}`);
    if (stored) setCode(JSON.parse(stored));
  }, [ready, id, load]);

  if (!ready) return null;
  if (failed)
    return (
      <>
        <BackLink />
        <div className="card"><ErrorState message="Impossible de charger ce patient." onRetry={load} /></div>
      </>
    );
  if (!data)
    return (
      <>
        <BackLink />
        <div aria-busy="true" aria-label="Chargement du patient">
          <span className="skeleton" style={{ width: 280, height: 32 }} />
          <span className="skeleton" style={{ width: 360, marginTop: 14 }} />
        </div>
      </>
    );

  const { patient, hasAccount } = data;
  const zonePages = routesFor(zones, data.enabledModules, "clinic");

  return (
    <>
      <BackLink />
      <div className="identity">
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1>{patient.displayName}</h1>
          <div className="meta">
            <span className="chips">
              {patient.profiles.map((p) => <span key={p} className="chip">{PROFILE_LABELS[p]}</span>)}
            </span>
            <span className="dot-sep">{AGE_LABELS[patient.ageBand]}</span>
            {patient.sex && <span className="dot-sep">{SEX_LABELS[patient.sex]}</span>}
            <span className="dot-sep" lang={patient.locale === "fr" ? "fr" : "ar"}>{LOCALE_LABELS[patient.locale]}</span>
            {patient.simulated && <span className="dot-sep">Patient fictif</span>}
          </div>
        </div>
        <AccountBadge active={!!hasAccount} />
      </div>

      <div className="grid-detail">
        <ModulesCard data={data} onChange={setData} onReload={load} />
        <aside>
          <AccessCard
            id={id}
            hasAccount={!!hasAccount}
            code={code}
            onCode={(c) => {
              sessionStorage.setItem(`hk.code.${id}`, JSON.stringify(c));
              setCode(c);
            }}
          />
        </aside>
      </div>

      {/* Each zone's pages for this patient (follow-up, alerts, analysis...), from the zone manifests. */}
      {zonePages.map(({ zone, route }) => {
        const Page = route.component as ComponentType<ClinicPageProps>;
        return (
          <section key={zone + route.path} className="zone-page">
            <Page patient={data} api={zoneApi} />
          </section>
        );
      })}
    </>
  );
}

function BackLink() {
  return (
    <Link href="/patients" className="back"><Icon name="arrowLeft" size={16} /> Mes patients</Link>
  );
}

/**
 * Module switches. Each change is sent in order with the full latest list, so two quick clicks
 * never overwrite each other. The switch moves at once; if saving fails we reload the truth.
 */
function ModulesCard({ data, onChange, onReload }: { data: PatientWithModules; onChange: (d: PatientWithModules) => void; onReload: () => void }) {
  const [enabled, setEnabled] = useState<ModuleId[]>(data.enabledModules);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const latest = useRef(enabled);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const inFlight = useRef(0);
  const id = data.patient.id;

  function toggle(m: ModuleId) {
    const next = latest.current.includes(m) ? latest.current.filter((x) => x !== m) : [...latest.current, m];
    latest.current = next;
    setEnabled(next);
    setStatus("saving");
    inFlight.current++;
    queue.current = queue.current.then(async () => {
      try {
        const saved = await api.setModules(id, latest.current);
        if (--inFlight.current === 0) {
          onChange(saved);
          latest.current = saved.enabledModules;
          setEnabled(saved.enabledModules);
          setStatus("saved");
        }
      } catch {
        inFlight.current = 0;
        setStatus("error");
        onReload();
      }
    });
  }

  // When the parent reloads after an error, take the server's list.
  useEffect(() => {
    if (inFlight.current === 0) {
      latest.current = data.enabledModules;
      setEnabled(data.enabledModules);
    }
  }, [data.enabledModules]);

  return (
    <section className="card" aria-labelledby="modules-title">
      <div className="card-head">
        <h2 id="modules-title">Modules activés</h2>
        <span className="muted small" aria-live="polite">
          {status === "saving" ? "Enregistrement…" : status === "saved" ? "Modifications enregistrées" : `${enabled.length} sur ${ModuleId.options.length}`}
        </span>
      </div>
      <p className="muted" style={{ marginBottom: "var(--s-lg)" }}>
        Le patient ne voit que les modules que vous activez. Vous pouvez les changer à tout moment.
      </p>
      {status === "error" && (
        <div style={{ marginBottom: "var(--s-md)" }}>
          <FieldError>Le dernier changement n'a pas été enregistré. La liste affichée est celle du serveur ; réessayez.</FieldError>
        </div>
      )}
      {BY_ZONE.map(({ zone, modules }) => {
        const on = modules.filter((m) => enabled.includes(m)).length;
        const [letter, ...rest] = ZONE_LABELS_FR[zone].split(" · ");
        return (
          <div key={zone} className="zone-block" role="group" aria-labelledby={`zone-${zone}`}>
            <div className="zone-head">
              <span className="zone-letter" aria-hidden="true">{letter}</span>
              <h3 id={`zone-${zone}`} style={{ fontSize: 16, flex: 1 }}>{rest.join(" · ") || ZONE_LABELS_FR[zone]}</h3>
              <span className="muted small">{on} sur {modules.length}</span>
            </div>
            <div className="zones">
              {modules.map((m) => {
                const { name, opt } = splitLabel(MODULE_LABELS_FR[m]);
                return (
                  <label key={m} className="switch-row">
                    <span className="name">{name} {opt && <span className="opt">{opt}</span>}</span>
                    <span className="switch">
                      <input type="checkbox" role="switch" checked={enabled.includes(m)} onChange={() => toggle(m)} />
                      <span className="track" />
                      <span className="thumb" />
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        );
      })}
    </section>
  );
}

/** The activation code. Re-issuing on an active account resets the password, so it asks first. */
function AccessCard({ id, hasAccount, code, onCode }: { id: string; hasAccount: boolean; code: ActivationCodeResponse | null; onCode: (c: ActivationCodeResponse) => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);

  async function reissue() {
    setBusy(true);
    setError(false);
    try {
      onCode(await api.newCode(id));
      setConfirming(false);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard refused: the code stays selectable */
    }
  }

  return (
    <section className="card" aria-labelledby="access-title">
      <div className="card-head"><h2 id="access-title">Accès du patient</h2></div>
      <p className="muted" style={{ marginBottom: "var(--s-md)" }}>
        {hasAccount
          ? "Le patient se connecte avec son e-mail et son mot de passe."
          : "Pas encore activé : le patient saisit ce code dans l'application, puis choisit son e-mail et son mot de passe."}
      </p>

      {code ? (
        <div className="code-box">
          <span className="code" aria-label={`Code d'activation ${code.code.split("").join(" ")}`}>{code.code}</span>
          <span className="muted small">Usage unique · valable jusqu'au {new Date(code.expiresAt).toLocaleDateString("fr-FR")}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={copy}>
            <Icon name={copied ? "check" : "copy"} size={16} /> {copied ? "Copié" : "Copier le code"}
          </button>
        </div>
      ) : (
        <p className="note">
          <Icon name="key" />
          <span>
            Le code n'est affiché qu'une fois. Générez-en un nouveau si le patient l'a perdu
            {hasAccount && " ou a oublié son mot de passe"}.
          </span>
        </p>
      )}

      <div style={{ marginTop: "var(--s-md)" }}>
        {confirming ? (
          <div className="alert alert-warning" role="alertdialog" aria-labelledby="reset-q">
            <Icon name="alert" />
            <div className="stack-sm" style={{ flex: 1 }}>
              <p id="reset-q">
                Le patient devra choisir un nouveau mot de passe et ses téléphones seront déconnectés.
              </p>
              <div className="row">
                <button type="button" className="btn btn-sm" onClick={reissue} disabled={busy}>
                  {busy ? "Création…" : "Oui, nouveau code"}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirming(false)} disabled={busy}>Annuler</button>
              </div>
            </div>
          </div>
        ) : (
          <button type="button" className="btn btn-secondary btn-block" disabled={busy}
            onClick={() => (hasAccount ? setConfirming(true) : reissue())}>
            <Icon name="refresh" size={16} />
            {busy ? "Création…" : hasAccount ? "Nouveau code (réinitialise le mot de passe)" : "Générer un nouveau code"}
          </button>
        )}
        {error && <div style={{ marginTop: "var(--s-xs)" }}><FieldError>Le code n'a pas pu être créé. Réessayez.</FieldError></div>}
      </div>
    </section>
  );
}
