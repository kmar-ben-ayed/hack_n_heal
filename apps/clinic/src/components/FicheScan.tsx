"use client";
import { useState } from "react";
import type { AgeBand } from "@hk/contracts";
import { Icon } from "./Icon";

/**
 * SIMULATED scan of a paper patient fiche, for the demo (said on screen). It always shows the same fictitious
 * fiche and the same reading. Each value is linked to the spot it was read from; what cannot be read says so and
 * stays empty. The disease profile is never filled from the fiche: the doctor declares it.
 */
export interface FicheFields {
  displayName: string;
  ageBand: AgeBand;
}

type Field = { key: string; label: string; value: string | null; box: [number, number, number, number] };

const FIELDS: Field[] = [
  { key: "name", label: "Nom et prénom", value: "Mounira Trabelsi", box: [96, 92, 250, 30] },
  { key: "birth", label: "Date de naissance", value: "12/03/1968 · tranche d'âge : adulte", box: [150, 134, 130, 30] },
  { key: "sex", label: "Sexe", value: null, box: [72, 176, 90, 30] },
  { key: "lang", label: "Langue parlée", value: null, box: [180, 176, 166, 30] },
];

function Fiche({ active }: { active: string | null }) {
  const hand = { fontFamily: "'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive", fill: "#1d3a8a" } as const;
  return (
    <svg viewBox="0 0 360 420" role="img" aria-label="Fiche patient papier fictive, photographiée" style={{ width: "100%", height: "auto", borderRadius: 8, background: "#e9e4d8" }}>
      <g transform="rotate(-1.2 180 210)">
        <rect x="18" y="16" width="324" height="390" fill="#fbf8f1" stroke="#cfc6b3" />
        <text x="180" y="46" textAnchor="middle" fontSize="14" fontWeight="700" fill="#333">FICHE PATIENT</text>
        <text x="180" y="64" textAnchor="middle" fontSize="9" fill="#777">Cabinet fictif · exemple de démonstration</text>
        <g fontSize="10" fill="#444">
          <text x="32" y="112">Nom / Prénom :</text>
          <text x="32" y="154">Date de naissance :</text>
          <text x="32" y="196">Sexe :</text>
          <text x="176" y="196">Langue :</text>
          <text x="32" y="238">Antécédents :</text>
          <text x="32" y="300">Traitement en cours :</text>
        </g>
        <g fontSize="15" {...hand}>
          <text x="104" y="113">Mounira Trabelsi</text>
          <text x="158" y="155">12/03/1968</text>
          {/* Smudged writing: the reading says it could not read it. */}
          <text x="80" y="197" opacity="0.35" style={{ filter: "blur(1.4px)" }}>F?</text>
          <text x="224" y="197" opacity="0.3" style={{ filter: "blur(1.6px)" }}>arabe/tun.</text>
          <text x="40" y="262" fontSize="13">voir dossier hospitalier</text>
          <text x="40" y="324" fontSize="13">voir ordonnance jointe</text>
        </g>
        <g stroke="#ddd5c4">
          {[118, 160, 202, 268, 330, 352, 374].map((y) => <line key={y} x1="30" x2="330" y1={y} y2={y} />)}
        </g>
      </g>
      {FIELDS.map((f, i) => {
        const [x, y, w, h] = f.box;
        const on = active === f.key;
        const color = f.value ? "#1f7a4d" : "#b54708";
        return (
          <g key={f.key}>
            <rect x={x} y={y} width={w} height={h} rx="4" fill={on ? `${color}22` : "none"} stroke={color} strokeWidth={on ? 2.5 : 1.5} strokeDasharray={f.value ? undefined : "4 3"} />
            <circle cx={x} cy={y} r="8" fill={color} />
            <text x={x} y={y + 3.5} textAnchor="middle" fontSize="10" fontWeight="700" fill="#fff">{i + 1}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function FicheScan({ onConfirm, onCancel }: { onConfirm: (f: FicheFields) => void; onCancel: () => void }) {
  const [step, setStep] = useState<"start" | "reading" | "read">("start");
  const [active, setActive] = useState<string | null>(null);

  function read() {
    setStep("reading");
    window.setTimeout(() => setStep("read"), 900);
  }

  return (
    <div className="card">
      <p className="sim-label" style={{ whiteSpace: "normal", marginBottom: "var(--s-md)" }}>
        <Icon name="info" size={14} /> Lecture simulée pour la démo : la même fiche fictive et la même lecture à chaque fois. Aucune vraie fiche n'est lue.
      </p>
      {step === "start" ? (
        <div className="empty">
          <div className="empty-art"><Icon name="camera" size={40} /></div>
          <h2>Scanner une fiche patient papier</h2>
          <p>La lecture propose le nom et la tranche d'âge. Vous vérifiez chaque champ avant de créer le patient.</p>
          <div className="row" style={{ justifyContent: "center" }}>
            <button type="button" className="btn" onClick={read}><Icon name="camera" size={16} /> Lire la fiche de démonstration</button>
            <button type="button" className="btn btn-ghost" onClick={onCancel}>Remplir le formulaire</button>
          </div>
        </div>
      ) : step === "reading" ? (
        <div className="empty" role="status"><span className="spinner" aria-hidden="true" /><p>Lecture de la fiche…</p></div>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "var(--s-lg)", alignItems: "start" }}>
            <Fiche active={active} />
            <div>
              <h2 style={{ fontSize: "var(--t-h3)", marginBottom: "var(--s-xs)" }}>Ce que la lecture propose</h2>
              <p className="hint" style={{ marginBottom: "var(--s-sm)" }}>Chaque valeur renvoie à l'endroit de la fiche où elle a été lue.</p>
              <ol className="stack-sm" style={{ listStyle: "none", padding: 0, margin: 0 }}>
                {FIELDS.map((f, i) => (
                  <li key={f.key}>
                    <button type="button" className="choice" style={{ width: "100%", textAlign: "left" }} aria-pressed={active === f.key}
                      onMouseEnter={() => setActive(f.key)} onFocus={() => setActive(f.key)} onClick={() => setActive(f.key)}>
                      <span className="badge" style={{ fontFamily: "var(--f-mono)" }}>{i + 1}</span>
                      <span>
                        {f.label}
                        <span className="sub">
                          {f.value ?? <span style={{ color: "var(--c-warning)" }}>Lecture impossible : à remplir par vous</span>}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
              <p className="note" style={{ marginTop: "var(--s-md)" }}>
                <Icon name="shield" />
                <span>Le profil de maladie n'est jamais rempli depuis la fiche : vous le déclarez dans le formulaire.</span>
              </p>
            </div>
          </div>
          <div className="form-foot">
            <button type="button" className="btn btn-ghost" onClick={onCancel}>Remplir sans la fiche</button>
            <button type="button" className="btn" onClick={() => onConfirm({ displayName: "Mounira Trabelsi", ageBand: "adult" })}>
              <Icon name="check" size={16} /> Utiliser ces valeurs dans le formulaire
            </button>
          </div>
        </>
      )}
    </div>
  );
}
