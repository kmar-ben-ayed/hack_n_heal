"use client";
import { useCallback, useEffect, useState } from "react";
import { PhoneNumber, type DoctorProfile } from "@hk/contracts";
import { api } from "@/lib/api";
import { useDoctor } from "@/lib/useDoctor";
import { ErrorState } from "@/components/States";

/**
 * The practice's numbers (task K7). The patient's emergency sheet shows SAMU 190 first and largest, then
 * these two. A number left empty is shown to the patient as "not filled in", never replaced by another.
 */
export default function Profile() {
  const ready = useDoctor();
  const [profile, setProfile] = useState<DoctorProfile | null>(null);
  const [failed, setFailed] = useState(false);
  const [phone, setPhone] = useState("");
  const [secretary, setSecretary] = useState("");
  const [notice, setNotice] = useState<"saved" | "invalid" | "error" | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    api
      .doctorProfile()
      .then((p) => {
        setProfile(p);
        setPhone(p.phone ?? "");
        setSecretary(p.secretaryPhone ?? "");
      })
      .catch(() => setFailed(true));
  }, []);
  useEffect(() => {
    if (ready) load();
  }, [ready, load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    const value = (s: string) => (s.trim() ? s.trim() : null);
    const p = value(phone);
    const sp = value(secretary);
    if ((p && !PhoneNumber.safeParse(p).success) || (sp && !PhoneNumber.safeParse(sp).success)) return setNotice("invalid");
    setBusy(true);
    try {
      setProfile(await api.updateDoctorProfile({ phone: p, secretaryPhone: sp }));
      setNotice("saved");
    } catch {
      setNotice("error");
    } finally {
      setBusy(false);
    }
  }

  if (!ready) return null;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Mon cabinet</h1>
          <p>{profile?.displayName ?? " "}</p>
        </div>
      </div>
      {failed ? (
        <div className="card"><ErrorState message="Impossible de charger votre profil." onRetry={load} /></div>
      ) : (
        <form className="card stack" onSubmit={save} style={{ maxWidth: 560 }}>
          <h2>Numéros pour vos patients</h2>
          <p className="muted">
            Le bouton « Urgence » de l&apos;application patient propose d&apos;abord le SAMU (190), puis ces deux numéros.
            Un numéro laissé vide est affiché comme « non renseigné ».
          </p>
          <label className="stack">Mon numéro (cabinet ou portable)
            <input className="input" type="tel" inputMode="tel" placeholder="ex. +216 71 000 000" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <label className="stack">Secrétariat du cabinet
            <input className="input" type="tel" inputMode="tel" placeholder="ex. +216 71 000 001" value={secretary} onChange={(e) => setSecretary(e.target.value)} />
          </label>
          <div className="row">
            <button type="submit" className="btn" disabled={busy || profile === null}>Enregistrer</button>
          </div>
          {notice === "saved" && <p role="status">Numéros enregistrés. Vos patients les voient dans leur bouton « Urgence ».</p>}
          {notice === "invalid" && <p role="alert" className="field-error">Un numéro contient des chiffres et des espaces, avec un + au début si besoin (6 à 20 caractères).</p>}
          {notice === "error" && <p role="alert" className="field-error">Connexion impossible. Réessayez.</p>}
        </form>
      )}
    </>
  );
}
