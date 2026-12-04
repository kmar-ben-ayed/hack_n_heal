"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError, api, session } from "@/lib/api";
import { BrandMark } from "@/components/Brand";
import { Icon } from "@/components/Icon";
import { FieldError } from "@/components/States";
import { TilePattern } from "@/components/TilePattern";

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const s = await api.login(email, password);
      session.set(s.token);
      router.push("/patients");
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === "pending-verification"
          ? "Votre demande de compte attend encore la vérification de l'Ordre et de vos pièces."
          : err instanceof ApiError
          ? "Email ou mot de passe incorrect."
          : "Connexion au serveur impossible. Vérifiez que l'API est démarrée, puis réessayez.",
      );
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <section className="auth-panel" aria-label="HackNHeal">
        <TilePattern />
        <span className="brand">
          <BrandMark onDark />
          <span className="brand-name">HackNHeal<span className="brand-sub">Espace médecin</span></span>
        </span>
        <p className="auth-promise">Ce que vit le patient entre deux consultations, enfin visible.</p>
        <ul className="auth-points">
          <li><Icon name="shield" /> Vous fixez le plan, les objectifs et les seuils d'alerte. L'application ne décide jamais à votre place.</li>
          <li><Icon name="file" /> Avant chaque consultation, un résumé d'une page où chaque ligne renvoie à sa source.</li>
          <li><Icon name="users" /> Vos patients suivent votre plan en arabe, en français ou en darija.</li>
        </ul>
      </section>

      <main className="auth-main">
        <form className="auth-form" onSubmit={submit} noValidate={false}>
          <h1>Connexion</h1>
          <p className="muted" style={{ marginBottom: "var(--s-lg)" }}>Compte de démonstration uniquement.</p>

          <div className="field">
            <label className="label" htmlFor="email">Adresse e-mail</label>
            <input className="input" id="email" type="email" autoComplete="username" value={email}
              onChange={(e) => setEmail(e.target.value)} required aria-invalid={!!error} />
          </div>
          <div className="field">
            <div className="row">
              <label className="label" htmlFor="password">Mot de passe</label>
              <span className="spacer" />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShow((s) => !s)} aria-controls="password" aria-pressed={show}>
                {show ? "Masquer" : "Afficher"}
              </button>
            </div>
            <input className="input" id="password" type={show ? "text" : "password"} autoComplete="current-password"
              value={password} onChange={(e) => setPassword(e.target.value)} required aria-invalid={!!error}
              aria-describedby={error ? "login-error" : undefined} />
          </div>
          {error && <div style={{ marginTop: "var(--s-md)" }}><FieldError id="login-error">{error}</FieldError></div>}

          <button type="submit" className="btn btn-block" disabled={busy} style={{ marginTop: "var(--s-lg)" }}>
            {busy ? <><span className="spinner" aria-hidden="true" /> Connexion…</> : "Se connecter"}
          </button>
          <p className="muted" style={{ marginTop: "var(--s-lg)", textAlign: "center" }}>
            Pas encore de compte ? <Link href="/signup">Créer un compte médecin</Link>
          </p>
          <p className="sim-label" style={{ marginTop: "var(--s-lg)" }}>
            <Icon name="info" size={14} /> Démo · données simulées. N'entrez jamais de données réelles.
          </p>
        </form>
      </main>
    </div>
  );
}
