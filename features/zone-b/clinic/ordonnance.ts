import type { Medication } from "../contracts.js";
import { addDays } from "../domain/schedule.js";

/**
 * Printable prescription built from the plan the doctor typed. The app adds nothing: every line is the
 * doctor's own drug, dose, times and dates. The browser's print dialog saves it as PDF.
 */
const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const fr = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("fr-TN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function when(m: Medication): string {
  if (m.schedule.kind === "weekly") return `une fois par semaine, le ${WEEKDAYS[m.schedule.weekday]} à ${m.schedule.time.replace(":", " h ")}`;
  const t = m.schedule.times.map((x) => x.replace(":", " h "));
  return `${t.length} fois par jour : ${t.join(", ")}`;
}

function lines(m: Medication): string {
  if (m.taper) {
    let from = m.startDate;
    const steps = m.taper.steps.map((s) => {
      const to = addDays(from, s.days - 1);
      const li = `<li>${esc(s.dose)} pendant ${s.days} jour${s.days > 1 ? "s" : ""} (du ${fr(from)} au ${fr(to)})</li>`;
      from = addDays(from, s.days);
      return li;
    });
    return `<p>Décroissance par paliers, ${esc(when(m))} :</p><ol>${steps.join("")}</ol><p>Après le dernier palier : à revoir avec le médecin.</p>`;
  }
  const dates = `À partir du ${fr(m.startDate)}${m.endDate ? ` jusqu'au ${fr(m.endDate)}` : ""}.`;
  return `<p>${esc(m.dose)}, ${esc(when(m))}. ${dates}</p>`;
}

export interface OrdonnanceInfo {
  patientName: string;
  simulated: boolean;
  doctorName: string | null;
  doctorPhone: string | null;
}

export function ordonnanceHtml(meds: Medication[], info: OrdonnanceInfo, day: string): string {
  const items = meds
    .map((m) => `<li class="med"><strong>${esc(m.name)}</strong>${lines(m)}${m.note ? `<p class="note">${esc(m.note)}</p>` : ""}${m.dontStop ? `<p class="note">${esc(m.dontStop)}</p>` : ""}</li>`)
    .join("");
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Ordonnance · ${esc(info.patientName)}</title>
<style>
@page { size: A4; margin: 18mm; }
body { font: 13px/1.5 Georgia, "Times New Roman", serif; color: #1d2a2b; margin: 0 auto; max-width: 720px; padding: 24px; }
header { display: flex; justify-content: space-between; border-bottom: 2px solid #1f6f6b; padding-bottom: 12px; }
header h1 { font-size: 18px; margin: 0; color: #1f6f6b; }
.muted { color: #5b6b6c; font-size: 12px; margin: 2px 0; }
h2 { text-align: center; letter-spacing: .3em; font-size: 16px; margin: 28px 0 8px; }
.patient { margin: 18px 0; }
ol.meds { padding-left: 20px; }
li.med { margin: 0 0 14px; }
li.med p { margin: 2px 0; }
li.med ol { margin: 2px 0 2px 18px; padding: 0; }
.note { font-style: italic; color: #3b4a4b; }
.sign { margin-top: 48px; text-align: right; }
.sign div { display: inline-block; border-top: 1px solid #1d2a2b; padding-top: 4px; min-width: 220px; text-align: center; }
footer { margin-top: 40px; border-top: 1px solid #d9e2e1; padding-top: 8px; font-size: 11px; color: #5b6b6c; }
.sim { border: 1px dashed #b85c38; color: #b85c38; padding: 4px 8px; display: inline-block; font-size: 11px; }
@media print { .noprint { display: none; } }
</style></head><body>
<header><div><h1>${esc(info.doctorName ?? "Médecin")}</h1>${info.doctorPhone ? `<p class="muted">Tél. ${esc(info.doctorPhone)}</p>` : ""}</div>
<div style="text-align:right"><p class="muted">Le ${fr(day)}</p>${info.simulated ? `<p class="sim">Patient fictif · document de démonstration</p>` : ""}</div></header>
<h2>ORDONNANCE</h2>
<p class="patient">Patient(e) : <strong>${esc(info.patientName)}</strong></p>
<ol class="meds">${items}</ol>
<div class="sign"><div>Signature et cachet du médecin</div></div>
<footer>Établie à partir du plan de traitement saisi par le médecin dans TabA3ni · تبعني. L'application n'a ajouté ni modifié aucune dose.</footer>
<p class="noprint" style="margin-top:20px"><button onclick="window.print()">Enregistrer en PDF / imprimer</button></p>
</body></html>`;
}
