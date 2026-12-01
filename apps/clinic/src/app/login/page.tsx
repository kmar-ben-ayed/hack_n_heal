"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, session } from "@/lib/api";

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const s = await api.login(email, password);
      session.set(s.token);
      router.push("/patients");
    } catch {
      setError("Email ou mot de passe incorrect.");
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <h1>Connexion médecin</h1>
      <p className="muted">Compte de démonstration uniquement.</p>
      <label htmlFor="email">Email</label>
      <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <label htmlFor="password">Mot de passe</label>
      <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      {error && <p className="error">{error}</p>}
      <p>
        <button type="submit">Se connecter</button>
      </p>
    </form>
  );
}
