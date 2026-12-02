"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AgeBand, DiseaseProfile, Locale, Sex } from "@hk/contracts";
import { api } from "@/lib/api";
import { AGE_LABELS, LOCALE_LABELS, PROFILE_LABELS, SEX_LABELS } from "@/lib/labels";
import { useDoctor } from "@/lib/useDoctor";

/** PDF part 0, step 1: the doctor creates the patient and declares the disease profile and age band. */
export default function NewPatient() {
  const ready = useDoctor();
  const router = useRouter();
  const [displayName, setName] = useState("");
  const [ageBand, setAge] = useState<AgeBand>("adult");
  const [sex, setSex] = useState<Sex | "">("");
  const [locale, setLocale] = useState<Locale>("ar-TN");
  const [profiles, setProfiles] = useState<DiseaseProfile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const toggle = (p: DiseaseProfile) =>
    setProfiles((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!profiles.length) return setError("Choisissez au moins un profil de maladie.");
    setBusy(true);
    setError(null);
    try {
      const res = await api.createPatient({ displayName, ageBand, sex: sex || undefined, locale, profiles });
      sessionStorage.setItem(`hk.code.${res.patient.id}`, JSON.stringify(res.activation));
      router.push(`/patients/${res.patient.id}`);
    } catch {
      setError("La création a échoué. Réessayez.");
      setBusy(false);
    }
  }

  if (!ready) return null;
  return (
    <form className="card" onSubmit={submit}>
      <h1>Nouveau patient</h1>
      <p className="muted">
        Vous déclarez le profil de maladie et la tranche d'âge. L'application ne déduit jamais la maladie.
        Utilisez des patients fictifs pour la démo.
      </p>
      <label htmlFor="name">Nom affiché</label>
      <input id="name" value={displayName} onChange={(e) => setName(e.target.value)} required maxLength={80} />

      <label>Profil(s) de maladie</label>
      <div className="checks">
        {DiseaseProfile.options.map((p) => (
          <label key={p}>
            <input type="checkbox" checked={profiles.includes(p)} onChange={() => toggle(p)} /> {PROFILE_LABELS[p]}
          </label>
        ))}
      </div>

      <label htmlFor="age">Tranche d'âge</label>
      <select id="age" value={ageBand} onChange={(e) => setAge(e.target.value as AgeBand)}>
        {AgeBand.options.map((a) => <option key={a} value={a}>{AGE_LABELS[a]}</option>)}
      </select>

      <label htmlFor="sex">Sexe</label>
      <select id="sex" value={sex} onChange={(e) => setSex(e.target.value as Sex | "")}>
        <option value="">Non renseigné</option>
        {Sex.options.map((s) => <option key={s} value={s}>{SEX_LABELS[s]}</option>)}
      </select>

      <label htmlFor="locale">Langue du patient</label>
      <select id="locale" value={locale} onChange={(e) => setLocale(e.target.value as Locale)}>
        {Locale.options.map((l) => <option key={l} value={l}>{LOCALE_LABELS[l]}</option>)}
      </select>

      {error && <p className="error">{error}</p>}
      <p>
        <button type="submit" disabled={busy}>Créer et obtenir le code</button>
      </p>
    </form>
  );
}
