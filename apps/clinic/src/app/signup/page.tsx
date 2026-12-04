"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { DoctorApplicationStatus, DoctorDocument, DoctorSignupRequest } from "@hk/contracts";
import { ApiError, api } from "@/lib/api";
import { BrandMark } from "@/components/Brand";
import { Icon } from "@/components/Icon";
import { FieldError } from "@/components/States";

/**
 * Doctor signup. Real: the form, its checks, the stored application and the account made from it.
 * SIMULATED for the demo, and said on screen: the SMS (the code is shown here) and the check of the Ordre
 * registry and of the scans (a button validates the application). Scans never leave the computer: only their
 * name and size are sent.
 */
const GOVERNORATES = ["Ariana", "Béja", "Ben Arous", "Bizerte", "Gabès", "Gafsa", "Jendouba", "Kairouan", "Kasserine", "Kébili", "Le Kef", "Mahdia",
  "La Manouba", "Médenine", "Monastir", "Nabeul", "Sfax", "Sidi Bouzid", "Siliana", "Sousse", "Tataouine", "Tozeur", "Tunis", "Zaghouan"];
const DOCS: { kind: DoctorDocument; label: string; required: boolean }[] = [
  { kind: "cin", label: "Carte d'identité nationale (CIN)", required: true },
  { kind: "ordre-card", label: "Carte ou attestation d'inscription à l'Ordre", required: true },
  { kind: "md-diploma", label: "Diplôme de docteur en médecine (et équivalence le cas échéant)", required: true },
  { kind: "specialty-diploma", label: "Diplôme de spécialité", required: false },
];
const LANGS = [["ar", "Arabe"], ["fr", "Français"], ["ar-TN", "Tounsi (darija)"], ["en", "Anglais"]] as const;
const ERRORS: Record<string, string> = {
  "wrong-sms-code": "Le code SMS est faux ou a expiré. Demandez un nouveau code.",
  "missing-documents": "Ajoutez la CIN, la carte de l'Ordre et le diplôme de docteur en médecine.",
  "email-taken": "Un compte ou une demande existe déjà avec cette adresse e-mail.",
  "invalid-request": "Certains champs ne sont pas valides. Vérifiez le numéro de CIN (8 chiffres), le téléphone et les dates.",
};
const KEY = "hk.signup.application";

type Files = Partial<Record<DoctorDocument, { fileName: string; size: number }>>;

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <label className="label" htmlFor={id}>{label}</label>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

export default function Signup() {
  const [f, setF] = useState({
    firstNameLatin: "", lastNameLatin: "", fullNameArabic: "", birthDate: "", sex: "" as "" | "female" | "male", cin: "", phone: "", email: "",
    password: "", smsCode: "", registrationNumber: "", crom: "", specialty: "", practiceType: "private" as "private" | "public" | "clinic",
    address: "", governorate: "Tunis", hours: "", languages: ["ar", "fr"] as string[], inpdp: false, sworn: false,
  });
  const [files, setFiles] = useState<Files>({});
  const [demoCode, setDemoCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [app, setApp] = useState<DoctorApplicationStatus | null>(null);

  // A reload shows the application already sent from this browser.
  useEffect(() => {
    let id: string | null = null;
    try {
      id = window.localStorage.getItem(KEY);
    } catch {}
    if (id) api.signupStatus(id).then(setApp, () => {});
  }, []);

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((cur) => ({ ...cur, [k]: v }));
  const input = (k: keyof typeof f, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input className="input" id={k} value={f[k] as string} onChange={(e) => set(k, e.target.value as never)} required {...extra} />
  );

  async function sendSms() {
    setError(null);
    try {
      const r = await api.signupSms(f.phone);
      setDemoCode(r.demoCode);
    } catch {
      setError("Numéro de téléphone non valide (8 chiffres au moins, par exemple +216 20 123 456).");
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!f.sex) return setError("Indiquez le sexe.");
    if (!f.languages.length) return setError("Choisissez au moins une langue de consultation.");
    const documents = DOCS.flatMap((d) => (files[d.kind] ? [{ kind: d.kind, ...files[d.kind]! }] : []));
    if (DOCS.some((d) => d.required && !files[d.kind])) return setError(ERRORS["missing-documents"]!);
    const req: DoctorSignupRequest = {
      identity: { firstNameLatin: f.firstNameLatin, lastNameLatin: f.lastNameLatin, fullNameArabic: f.fullNameArabic, birthDate: f.birthDate, sex: f.sex, cin: f.cin, phone: f.phone, email: f.email },
      smsCode: f.smsCode,
      password: f.password,
      ordre: { registrationNumber: f.registrationNumber, crom: f.crom, specialty: f.specialty },
      practice: { type: f.practiceType, address: f.address, governorate: f.governorate, hours: f.hours, languages: f.languages as DoctorSignupRequest["practice"]["languages"] },
      documents,
      inpdpConsent: f.inpdp as true,
      swornStatement: f.sworn as true,
    };
    setBusy(true);
    try {
      const a = await api.signup(req);
      try {
        window.localStorage.setItem(KEY, a.id);
      } catch {}
      setApp(a);
      window.scrollTo(0, 0);
    } catch (err) {
      setError(err instanceof ApiError ? (ERRORS[err.code] ?? "La demande n'a pas pu être envoyée.") : "Connexion au serveur impossible. Réessayez.");
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    if (!app) return;
    setBusy(true);
    try {
      setApp(await api.simulateVerification(app.id));
    } catch {
      setError("La vérification simulée a échoué. Réessayez.");
    } finally {
      setBusy(false);
    }
  }

  function restart() {
    try {
      window.localStorage.removeItem(KEY);
    } catch {}
    setApp(null);
  }

  return (
    <main id="main" className="content">
      <div className="content-inner" style={{ maxWidth: 760 }}>
        <Link href="/login" className="back"><Icon name="arrowLeft" size={16} /> Connexion</Link>
        <div className="row" style={{ marginBottom: "var(--s-md)" }}>
          <BrandMark />
          <span className="brand-name">HackNHeal<span className="brand-sub">Espace médecin</span></span>
        </div>

        {app ? (
          <section className="card stack" aria-live="polite">
            <h1>{app.status === "verified" ? "Votre compte est actif" : "Demande envoyée"}</h1>
            <p className="muted">{app.displayName}</p>
            {app.status === "pending" ? (
              <>
                <p className="note"><Icon name="clock" /><span>Votre demande attend la vérification de votre inscription au registre de l'Ordre des médecins et de vos pièces. Vous ne pouvez pas encore vous connecter.</span></p>
                <div>
                  <h2 style={{ fontSize: "var(--t-h3)", marginBottom: "var(--s-xs)" }}>Pièces déclarées</h2>
                  <ul className="stack-sm" style={{ paddingLeft: "1.2em" }}>
                    {app.documents.map((d) => <li key={d.kind}>{DOCS.find((x) => x.kind === d.kind)?.label} · <span className="muted">{d.fileName}</span></li>)}
                  </ul>
                </div>
                <p className="sim-label" style={{ whiteSpace: "normal" }}>
                  <Icon name="info" size={14} /> Démo : la vérification est simulée. En production, une personne vérifie le registre de l'Ordre et les pièces ; le médecin ne valide jamais sa propre demande.
                </p>
                <div className="row">
                  <button type="button" className="btn" onClick={verify} disabled={busy}><Icon name="shield" size={16} /> Simuler la vérification</button>
                  <button type="button" className="btn btn-ghost" onClick={restart}>Nouvelle demande</button>
                </div>
              </>
            ) : (
              <>
                <p className="note"><Icon name="checkCircle" /><span>Inscription à l'Ordre et pièces vérifiées (simulation). Vous pouvez vous connecter avec votre adresse e-mail et votre mot de passe.</span></p>
                <div className="row"><Link href="/login" className="btn">Se connecter</Link></div>
              </>
            )}
            {error && <FieldError>{error}</FieldError>}
          </section>
        ) : (
          <form onSubmit={submit}>
            <div className="page-head">
              <div>
                <h1>Créer un compte médecin</h1>
                <p>Votre compte est ouvert après vérification de votre inscription à l'Ordre des médecins et de vos pièces.</p>
              </div>
            </div>
            <p className="sim-label" style={{ whiteSpace: "normal", marginBottom: "var(--s-md)" }}>
              <Icon name="info" size={14} /> Démo : le SMS et la vérification de l'Ordre sont simulés. Utilisez uniquement des données fictives.
            </p>

            <section className="card" aria-labelledby="s-id">
              <div className="card-head"><h2 id="s-id">1. Identité</h2></div>
              <div className="grid-2">
                <Field id="firstNameLatin" label="Prénom (lettres latines)">{input("firstNameLatin", { maxLength: 60, autoComplete: "given-name" })}</Field>
                <Field id="lastNameLatin" label="Nom (lettres latines)">{input("lastNameLatin", { maxLength: 60, autoComplete: "family-name" })}</Field>
              </div>
              <div style={{ marginTop: "var(--s-lg)" }}>
                <Field id="fullNameArabic" label="Nom et prénom en arabe">{input("fullNameArabic", { maxLength: 120, dir: "rtl", lang: "ar" })}</Field>
              </div>
              <div className="grid-2" style={{ marginTop: "var(--s-lg)" }}>
                <Field id="birthDate" label="Date de naissance">{input("birthDate", { type: "date", max: "2002-12-31" })}</Field>
                <Field id="cin" label="Numéro de CIN" hint="8 chiffres">{input("cin", { inputMode: "numeric", pattern: "\\d{8}", maxLength: 8 })}</Field>
              </div>
              <fieldset style={{ marginTop: "var(--s-lg)" }}>
                <legend>Sexe</legend>
                <div className="choices cols-3">
                  {([["female", "Femme"], ["male", "Homme"]] as const).map(([v, l]) => (
                    <label key={v} className="choice">
                      <input type="radio" name="sex" checked={f.sex === v} onChange={() => set("sex", v)} required />
                      <span className="mark" />{l}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div style={{ marginTop: "var(--s-lg)" }}>
                <Field id="email" label="Adresse e-mail professionnelle">{input("email", { type: "email", autoComplete: "email", maxLength: 200 })}</Field>
              </div>
              <div className="field" style={{ marginTop: "var(--s-lg)" }}>
                <label className="label" htmlFor="phone">Téléphone mobile</label>
                <div className="row" style={{ flexWrap: "nowrap" }}>
                  {input("phone", { type: "tel", autoComplete: "tel", placeholder: "+216 20 123 456" })}
                  <button type="button" className="btn btn-secondary" onClick={sendSms} disabled={f.phone.replace(/\D/g, "").length < 8}>Recevoir le code</button>
                </div>
                {demoCode && (
                  <p className="sim-label" style={{ whiteSpace: "normal" }} role="status">
                    <Icon name="info" size={14} /> SMS simulé : votre code est <strong style={{ fontFamily: "var(--f-mono)", letterSpacing: "0.1em" }}>{demoCode}</strong> (valable 10 minutes).
                  </p>
                )}
              </div>
              <div style={{ marginTop: "var(--s-lg)" }}>
                <Field id="smsCode" label="Code reçu par SMS" hint="6 chiffres">{input("smsCode", { inputMode: "numeric", pattern: "\\d{6}", maxLength: 6, autoComplete: "one-time-code" })}</Field>
              </div>
              <div style={{ marginTop: "var(--s-lg)" }}>
                <Field id="password" label="Mot de passe" hint="8 caractères au moins.">{input("password", { type: "password", minLength: 8, autoComplete: "new-password" })}</Field>
              </div>
            </section>

            <section className="card" aria-labelledby="s-ordre">
              <div className="card-head"><h2 id="s-ordre">2. Ordre des médecins</h2></div>
              <div className="grid-2">
                <Field id="registrationNumber" label="Numéro d'inscription à l'Ordre">{input("registrationNumber", { maxLength: 20 })}</Field>
                <Field id="crom" label="Conseil régional (CROM)" hint="Par exemple « CROM de Tunis ».">{input("crom", { maxLength: 60 })}</Field>
              </div>
              <div style={{ marginTop: "var(--s-lg)" }}>
                <Field id="specialty" label="Spécialité" hint="Par exemple « Médecine interne » ou « Endocrinologie ».">{input("specialty", { maxLength: 80 })}</Field>
              </div>
            </section>

            <section className="card" aria-labelledby="s-practice">
              <div className="card-head"><h2 id="s-practice">3. Exercice</h2></div>
              <fieldset>
                <legend>Type d'exercice</legend>
                <div className="choices cols-3">
                  {([["private", "Cabinet privé"], ["public", "Hôpital public"], ["clinic", "Clinique"]] as const).map(([v, l]) => (
                    <label key={v} className="choice">
                      <input type="radio" name="ptype" checked={f.practiceType === v} onChange={() => set("practiceType", v)} />
                      <span className="mark" />{l}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div style={{ marginTop: "var(--s-lg)" }}>
                <Field id="address" label="Adresse du lieu d'exercice">{input("address", { maxLength: 200, autoComplete: "street-address" })}</Field>
              </div>
              <div className="grid-2" style={{ marginTop: "var(--s-lg)" }}>
                <div className="field">
                  <label className="label" htmlFor="governorate">Gouvernorat</label>
                  <select className="input" id="governorate" value={f.governorate} onChange={(e) => set("governorate", e.target.value)}>
                    {GOVERNORATES.map((g) => <option key={g}>{g}</option>)}
                  </select>
                </div>
                <Field id="hours" label="Horaires de consultation" hint="Par exemple « Lun-ven 9h-17h ».">{input("hours", { maxLength: 200 })}</Field>
              </div>
              <fieldset style={{ marginTop: "var(--s-lg)" }}>
                <legend>Langues de consultation</legend>
                <div className="choices cols-4">
                  {LANGS.map(([v, l]) => (
                    <label key={v} className="choice">
                      <input type="checkbox" checked={f.languages.includes(v)}
                        onChange={() => set("languages", f.languages.includes(v) ? f.languages.filter((x) => x !== v) : [...f.languages, v])} />
                      <span className="mark"><Icon name="check" size={14} strokeWidth={3} /></span>{l}
                    </label>
                  ))}
                </div>
              </fieldset>
            </section>

            <section className="card" aria-labelledby="s-docs">
              <div className="card-head"><h2 id="s-docs">4. Pièces justificatives</h2></div>
              <p className="note" style={{ marginBottom: "var(--s-md)" }}>
                <Icon name="shield" /><span>Pour la démo, vos fichiers ne quittent pas votre ordinateur : seuls leur nom et leur taille sont envoyés.</span>
              </p>
              <div className="stack">
                {DOCS.map((d) => (
                  <div key={d.kind} className="field">
                    <label className="label" htmlFor={`doc-${d.kind}`}>{d.label}{d.required ? "" : " (facultatif)"}</label>
                    <input className="input" id={`doc-${d.kind}`} type="file" accept="image/*,application/pdf" required={d.required}
                      style={{ paddingTop: 10 }}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        setFiles((cur) => ({ ...cur, [d.kind]: file ? { fileName: file.name.slice(0, 160), size: Math.max(1, file.size) } : undefined }));
                      }} />
                  </div>
                ))}
              </div>
            </section>

            <section className="card" aria-labelledby="s-consent">
              <div className="card-head"><h2 id="s-consent">5. Consentement et déclaration</h2></div>
              <div className="stack-sm">
                <label className="choice">
                  <input type="checkbox" checked={f.inpdp} onChange={(e) => set("inpdp", e.target.checked)} required />
                  <span className="mark"><Icon name="check" size={14} strokeWidth={3} /></span>
                  <span>J'accepte le traitement de mes données personnelles pour l'ouverture et la gestion de mon compte (loi organique n° 2004-63, INPDP).</span>
                </label>
                <label className="choice">
                  <input type="checkbox" checked={f.sworn} onChange={(e) => set("sworn", e.target.checked)} required />
                  <span className="mark"><Icon name="check" size={14} strokeWidth={3} /></span>
                  <span>Je certifie sur l'honneur l'exactitude des informations et des pièces fournies.</span>
                </label>
              </div>
              {error && <div style={{ marginTop: "var(--s-lg)" }}><FieldError>{error}</FieldError></div>}
              <div className="form-foot">
                <Link href="/login" className="btn btn-ghost">Annuler</Link>
                <button type="submit" className="btn" disabled={busy}>
                  {busy ? <><span className="spinner" aria-hidden="true" /> Envoi…</> : "Envoyer ma demande"}
                </button>
              </div>
            </section>
          </form>
        )}
      </div>
    </main>
  );
}
