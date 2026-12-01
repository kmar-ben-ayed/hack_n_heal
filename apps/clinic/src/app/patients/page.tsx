"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { PatientWithModules } from "@hk/contracts";
import { api } from "@/lib/api";
import { AGE_LABELS, PROFILE_LABELS } from "@/lib/labels";
import { useDoctor } from "@/lib/useDoctor";

export default function Patients() {
  const ready = useDoctor();
  const [rows, setRows] = useState<PatientWithModules[] | null>(null);
  useEffect(() => {
    if (ready) api.listPatients().then(setRows).catch(() => setRows([]));
  }, [ready]);

  return (
    <div className="card">
      <p style={{ float: "right" }}>
        <Link className="btn" href="/patients/new">Nouveau patient</Link>
      </p>
      <h1>Mes patients</h1>
      {rows === null ? (
        <p className="muted">Chargement…</p>
      ) : rows.length === 0 ? (
        <p className="muted">Aucun patient pour l'instant.</p>
      ) : (
        <table>
          <thead>
            <tr><th>Patient</th><th>Profil</th><th>Tranche d'âge</th><th>Modules</th><th>Compte</th></tr>
          </thead>
          <tbody>
            {rows.map(({ patient, enabledModules, hasAccount }) => (
              <tr key={patient.id}>
                <td><Link href={`/patients/${patient.id}`}>{patient.displayName}</Link></td>
                <td>{patient.profiles.map((p) => PROFILE_LABELS[p]).join(" + ")}</td>
                <td>{AGE_LABELS[patient.ageBand]}</td>
                <td>{enabledModules.length}</td>
                <td>{hasAccount ? "Activé" : "En attente du code"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
