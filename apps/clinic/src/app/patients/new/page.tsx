"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AgeBand, DiseaseProfile, Locale, Sex } from "@hk/contracts";
import { api } from "@/lib/api";
import { AGE_LABELS, LOCALE_LABELS, PROFILE_LABELS, SEX_LABELS } from "@/lib/labels";
import { useDoctor } from "@/lib/useDoctor";
import { Icon } from "@/components/Icon";
import { FieldError } from "@/components/States";
import { FicheScan, type FicheFields } from "@/components/FicheScan";

const AGE_HINTS: Record<AgeBand, string> = { child: "moins de 13 ans", teen: "13 à 17 ans", adult: "18 à 64 ans", senior: "65 ans et plus" };
const LOCALE_HINTS: Record<Locale, string> = { fr: "Français", ar: "Arabe", "ar-TN": "Tounsi (darija)" };

/** PDF part 0, step 1: the doctor creates the patient and declares the disease profile and age band. */
export default function NewPatient() {
  const ready = useDoctor();
  const router = useRouter();
  const [displayName, setName] = useState("");
  const [ageBand, setAge] = useState<AgeBand>("adult");
  const [sex, setSex] = useState<Sex | "">("");
  const [locale, setLocale] = useState<Locale>("ar-TN");
  const [profiles, setProfiles] = useState<DiseaseProfile[]>([]);
  const [profileError, setProfileError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"form" | "scan">("form");
  const [fromFiche, setFromFiche] = useState(false);

  function applyFiche(f: FicheFields) {
    setName(f.displayName);
    setAge(f.ageBand);
    setFromFiche(true);
    setMode("form");
  }

  const toggle = (p: DiseaseProfile) => {
    setProfileError(false);
    setProfiles((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!profiles.length) {
      setProfileError(true);
      document.getElementById("profiles")?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.createPatient({ displayName, ageBand, sex: sex || undefined, locale, profiles });
      sessionStorage.setItem(`hk.code.${res.patient.id}`, JSON.stringify(res.activation));
      router.push(`/patients/${res.patient.id}`);
    } catch {
      setError("La création a échoué. Vérifiez la connexion et réessayez : rien n'a été enregistré.");
      setBusy(false);
    }
  }

  if (!ready) return null;
  return (
    <div style={{ maxWidth: 760 }}>
      <Link href="/patients" className="back"><Icon name="arrowLeft" size={16} /> Mes patients</Link>
      <div className="page-head">
        <div>
          <h1>Nouveau patient</h1>
          <p>Après l'enregistrement, vous obtenez un code d'activation à remettre au patient.</p>
        </div>
      </div>

      <div className="choices" role="radiogroup" aria-label="Comment saisir le patient" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))", marginBottom: "var(--s-md)" }}>
        {([["form", "Remplir le formulaire", "edit"], ["scan", "Scanner une fiche patient papier", "camera"]] as const).map(([m, label, icon]) => (
          <label key={m} className="choice">
            <input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} />
            <Icon name={icon} />
            <span>{label}{m === "scan" && <span className="sub">Simulation pour la démo</span>}</span>
          </label>
        ))}
      </div>

      {mode === "scan" ? (
        <FicheScan onConfirm={applyFiche} onCancel={() => setMode("form")} />
      ) : (
      <form className="card" onSubmit={submit}>
        {fromFiche && (
          <p className="sim-label" style={{ whiteSpace: "normal", marginBottom: "var(--s-md)" }} role="status">
            <Icon name="info" size={14} /> Nom et tranche d'âge repris de la fiche scannée (simulation). Vérifiez-les, puis remplissez le reste.
          </p>
        )}
        <p className="note" style={{ marginBottom: "var(--s-lg)" }}>
          <Icon name="shield" />
          <span>
            Vous déclarez le profil de maladie et la tranche d'âge. L'application ne déduit jamais la maladie.
            Utilisez uniquement des patients fictifs pour la démo.
          </span>
        </p>

        <div className="field">
          <label className="label" htmlFor="name">Nom affiché</label>
          <input className="input" id="name" value={displayName} onChange={(e) => setName(e.target.value)} required maxLength={80}
            autoComplete="off" aria-describedby="name-hint" />
          <span className="hint" id="name-hint">Tel qu'il apparaîtra dans votre liste, par exemple « Mounir Ben Salah ».</span>
        </div>

        <fieldset aria-describedby={profileError ? "profiles-error" : "profiles-hint"}>
          <legend>Profil(s) de maladie</legend>
          <span className="hint" id="profiles-hint">Plusieurs choix possibles, par exemple lupus et corticothérapie.</span>
          <div className="choices" id="profiles" tabIndex={-1} style={{ marginTop: "var(--s-xs)" }}>
            {DiseaseProfile.options.map((p) => (
              <label key={p} className="choice">
                <input type="checkbox" checked={profiles.includes(p)} onChange={() => toggle(p)} />
                <span className="mark"><Icon name="check" size={14} strokeWidth={3} /></span>
                {PROFILE_LABELS[p]}
              </label>
            ))}
          </div>
          {profileError && <div style={{ marginTop: "var(--s-xs)" }}><FieldError id="profiles-error">Choisissez au moins un profil de maladie.</FieldError></div>}
        </fieldset>

        <fieldset>
          <legend>Tranche d'âge</legend>
          <span className="hint">Elle adapte la taille du texte, les pictogrammes et la lecture à voix haute. Jamais une règle médicale.</span>
          <div className="choices cols-4" role="radiogroup" style={{ marginTop: "var(--s-xs)" }}>
            {AgeBand.options.map((a) => (
              <label key={a} className="choice">
                <input type="radio" name="age" value={a} checked={ageBand === a} onChange={() => setAge(a)} />
                <span className="mark" />
                <span>{AGE_LABELS[a]}<span className="sub">{AGE_HINTS[a]}</span></span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>Sexe</legend>
          <span className="hint">Facultatif. Sert seulement à formuler les questions.</span>
          <div className="choices cols-3" role="radiogroup" style={{ marginTop: "var(--s-xs)" }}>
            {(["", ...Sex.options] as const).map((x) => (
              <label key={x || "none"} className="choice">
                <input type="radio" name="sex" value={x} checked={sex === x} onChange={() => setSex(x)} />
                <span className="mark" />
                {x ? SEX_LABELS[x] : "Non renseigné"}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>Langue du patient</legend>
          <div className="choices cols-3" role="radiogroup" style={{ marginTop: "var(--s-xs)" }}>
            {Locale.options.map((l) => (
              <label key={l} className="choice">
                <input type="radio" name="locale" value={l} checked={locale === l} onChange={() => setLocale(l)} />
                <span className="mark" />
                <span>
                  <span lang={l === "fr" ? "fr" : "ar"}>{LOCALE_LABELS[l]}</span>
                  {l !== "fr" && <span className="sub">{LOCALE_HINTS[l]}</span>}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {error && <div style={{ marginTop: "var(--s-lg)" }}><FieldError>{error}</FieldError></div>}

        <div className="form-foot">
          <Link href="/patients" className="btn btn-ghost">Annuler</Link>
          <button type="submit" className="btn" disabled={busy}>
            {busy ? <><span className="spinner" aria-hidden="true" /> Création…</> : <><Icon name="key" size={16} /> Créer et obtenir le code</>}
          </button>
        </div>
      </form>
      )}
    </div>
  );
}
