import { useCallback, useEffect, useMemo, useState, type ComponentType, type ReactNode } from "react";
import type { ClinicPageProps } from "@hk/ui";
import type { ModuleId } from "@hk/contracts";
import type { PatientQuestion, TemplateId, ZoneAlert } from "../contracts.js";
import type { MetricInfo } from "../thresholds.js";
import { subscribeLive } from "../liveShared.js";
import { AlertBanner } from "./AlertBanner.js";
import { AnalysisPanel } from "./AnalysisPanel.js";
import { DailyCheckinFollowUp, makeFollowUpPage, RaFlareFollowUp, RaHaqFollowUp, RaWeeklyFollowUp, SymptomReportFollowUp } from "./FollowUpPage.js";
import { GlucosePage } from "./GlucosePage.js";
import { SynthesisPage } from "./OverviewPage.js";
import { PatientQuestionsPage } from "./PatientQuestionsPage.js";
import { LabsPage, RaSetupPage } from "./RaPages.js";

type SectionId = "synthese" | "analyse" | "questionnaires" | "bilans" | "glycemies" | "questions";
interface Section {
  id: SectionId;
  label: string;
  hint: string;
  icon: ReactNode;
  count?: number;
  render: () => ReactNode;
}
interface SubPage {
  id: string;
  label: string;
  Page: ComponentType<ClinicPageProps>;
}
interface WeeklyOffered {
  id: TemplateId;
  title_fr: string;
  metrics: MetricInfo[];
}

/** Zone A modules in the order the workspace looks for the first one switched on (it is mounted once). */
export const WORKSPACE_MODULES = ["a.daily-checkin", "a.symptom-form", "a.lab-scan", "a.glucose-postprandial", "a.doctor-question"] as const satisfies readonly ModuleId[];

const has = (props: ClinicPageProps, m: ModuleId) => props.patient.enabledModules.includes(m);

/** 2 px line icons with a text label next to them (DESIGN.md: no emoji, never icon alone). */
const Icon = ({ d }: { d: string }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);
const ICONS = {
  synthese: "M4 5h16M4 12h16M4 19h10",
  analyse: "M3 3v18h18M7 15l4-4 3 3 5-6",
  questionnaires: "M9 4h6v3H9zM7 5H5v16h14V5h-2M8 11h8M8 15h5",
  bilans: "M9 3v6L4 19a1.5 1.5 0 0 0 1.3 2h13.4a1.5 1.5 0 0 0 1.3-2L15 9V3M8 3h8M7 14h10",
  glycemies: "M12 3s-6 7-6 11a6 6 0 0 0 12 0c0-4-6-11-6-11Z",
  questions: "M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z",
} as const;

/** The open section lives in the address (#zone-a=analyse), so the back button and a shared link land on it. */
const HASH = "zone-a";
const readHash = (): string | null => {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.hash.slice(1)).get(HASH);
};
const writeHash = (id: string) => {
  const p = new URLSearchParams(window.location.hash.slice(1));
  p.set(HASH, id);
  window.history.replaceState(null, "", `#${p.toString()}`);
};

/**
 * Zone A on the patient page, in one place: open alerts on top (never hidden behind a tab), then a side
 * menu with one section per feature (summary, analysis, questionnaires, labs, glucose, the patient's
 * questions) instead of one long page. Sections follow the modules the doctor switched on.
 */
function Workspace(props: ClinicPageProps) {
  const { patient, api } = props;
  const pid = patient.patient.id;
  const ra = patient.patient.profiles.includes("rheumatoid-arthritis");
  const modules = patient.enabledModules.join();
  const on = (m: ModuleId) => modules.split(",").includes(m);
  const [weekly, setWeekly] = useState<WeeklyOffered[]>([]);
  const [openAlerts, setOpenAlerts] = useState(0);
  const [openQuestions, setOpenQuestions] = useState(0);

  const loadCounts = useCallback(() => {
    api.get<ZoneAlert[]>(`/zone-a/patients/${pid}/alerts`).then((a) => setOpenAlerts(a.filter((x) => !x.acknowledgedAt).length), () => undefined);
    if (on("a.doctor-question"))
      api.get<PatientQuestion[]>(`/zone-a/patients/${pid}/patient-questions`).then((q) => setOpenQuestions(q.filter((x) => !x.answeredAt).length), () => undefined);
  }, [api, pid, modules]);

  useEffect(() => {
    api.get<WeeklyOffered[]>(`/zone-a/patients/${pid}/weekly`).then(setWeekly, () => undefined);
    loadCounts();
    return subscribeLive(api, `/zone-a/patients/${pid}/events`, (e) => {
      if (["alert", "response", "patient-question", "reconnected", "poll"].includes(e.type)) loadCounts();
    });
  }, [api, pid, loadCounts]);

  // Questionnaires: one tab each, so the doctor opens one at a time.
  const forms = useMemo<SubPage[]>(() => {
    const out: SubPage[] = [];
    if (on("a.daily-checkin")) out.push({ id: "daily-checkin", label: "Bilan quotidien", Page: DailyCheckinFollowUp });
    if (on("a.symptom-form")) out.push({ id: "symptom-report", label: "Symptômes signalés", Page: SymptomReportFollowUp });
    if (on("a.daily-checkin")) {
      for (const w of weekly) out.push({ id: w.id, label: w.title_fr.replace(/^questionnaire hebdomadaire/i, "Hebdomadaire"), Page: makeFollowUpPage(w.id, w.title_fr, w.metrics) });
      if (ra)
        out.push(
          { id: "ra-weekly", label: "PR · hebdomadaire", Page: RaWeeklyFollowUp },
          { id: "ra-haq", label: "PR · HAQ", Page: RaHaqFollowUp },
          { id: "ra-flare", label: "PR · poussée", Page: RaFlareFollowUp },
          { id: "ra-setup", label: "PR · dossier", Page: RaSetupPage },
        );
    }
    return out;
  }, [weekly, ra, modules]);

  const summary = has(props, "a.daily-checkin") || has(props, "a.symptom-form");
  const sections: Section[] = [
    ...(summary
      ? [
          { id: "synthese" as const, label: "Synthèse", hint: "Depuis le dernier RDV", icon: <Icon d={ICONS.synthese} />, count: openAlerts, render: () => <SynthesisPage {...props} /> },
          { id: "analyse" as const, label: "Aide à l'analyse", hint: "Cahier de surveillance", icon: <Icon d={ICONS.analyse} />, render: () => <AnalysisPanel api={api} patientId={pid} /> },
        ]
      : []),
    ...(forms.length
      ? [{ id: "questionnaires" as const, label: "Questionnaires", hint: `${forms.length} suivi(s)`, icon: <Icon d={ICONS.questionnaires} />, render: () => <SubTabs props={props} pages={forms} /> }]
      : []),
    ...(has(props, "a.lab-scan") ? [{ id: "bilans" as const, label: "Bilans biologiques", hint: "Saisis par le patient", icon: <Icon d={ICONS.bilans} />, render: () => <LabsPage {...props} /> }] : []),
    ...(has(props, "a.glucose-postprandial") ? [{ id: "glycemies" as const, label: "Glycémies", hint: "Après les repas", icon: <Icon d={ICONS.glycemies} />, render: () => <GlucosePage {...props} /> }] : []),
    ...(has(props, "a.doctor-question")
      ? [{ id: "questions" as const, label: "Questions du patient", hint: "À lire et répondre", icon: <Icon d={ICONS.questions} />, count: openQuestions, render: () => <PatientQuestionsPage {...props} /> }]
      : []),
  ];

  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    const sync = () => setCurrent(readHash());
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const active = sections.find((s) => s.id === current) ?? sections[0];
  const open = (id: SectionId) => {
    setCurrent(id);
    writeHash(id);
  };
  if (!sections.length) return null;

  return (
    <section className="za-ws" aria-labelledby="za-title">
      <style>{CSS}</style>
      <h2 id="za-title" className="sr-only">Suivi clinique et symptômes</h2>
      {/* Open alerts stay above the menu: an alert is never hidden behind a section. */}
      <AlertBanner {...props} />
      <div className="za-grid">
        <nav className="za-nav" aria-label="Sections du suivi clinique">
          {sections.map((s) => (
            <button key={s.id} type="button" className="za-nav-item" aria-current={s.id === active!.id ? "page" : undefined} onClick={() => open(s.id)}>
              <span className="za-nav-icon">{s.icon}</span>
              <span className="za-nav-text">
                <span className="za-nav-label">{s.label}</span>
                <span className="za-nav-hint">{s.hint}</span>
              </span>
              {!!s.count && (
                <span className="za-count" aria-label={`${s.count} à traiter`}>
                  {s.count}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="za-body" key={active!.id}>
          {active!.render()}
        </div>
      </div>
    </section>
  );
}

/** One questionnaire at a time, picked from a row of tabs. */
function SubTabs({ props, pages }: { props: ClinicPageProps; pages: SubPage[] }) {
  const [id, setId] = useState(pages[0]!.id);
  const current = pages.find((p) => p.id === id) ?? pages[0]!;
  const Page = current.Page;
  return (
    <div className="za-sub">
      {pages.length > 1 && (
        <div className="za-tabs" role="tablist" aria-label="Questionnaires">
          {pages.map((p) => (
            <button key={p.id} type="button" role="tab" aria-selected={p.id === current.id} className="za-tab" onClick={() => setId(p.id)}>
              {p.label}
            </button>
          ))}
        </div>
      )}
      <div role="tabpanel">
        <Page key={current.id} {...props} />
      </div>
    </div>
  );
}

/** Mounted once per patient page: by the first zone A module the doctor switched on. */
export const workspaceFor = (module: (typeof WORKSPACE_MODULES)[number]) =>
  function WorkspaceMount(props: ClinicPageProps) {
    const first = WORKSPACE_MODULES.find((m) => has(props, m));
    return first === module ? <Workspace {...props} /> : null;
  };

/** Layout only; every colour, radius and spacing step is a design token (CSS variables from @hk/ui). */
const CSS = `
.za-ws { margin-top: 0; }
.za-head { margin-bottom: var(--s-md); }
.za-eyebrow { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: var(--c-primary); }
.za-eyebrow::before { content: ""; width: 18px; height: 2px; background: var(--c-primary); border-radius: 2px; }
.za-head h2 { margin-top: 4px; }
.za-grid { display: grid; grid-template-columns: 232px minmax(0, 1fr); gap: var(--s-lg); align-items: start; }
.za-ws > .card { margin-bottom: var(--s-md); }
.za-nav { position: sticky; top: var(--s-lg); display: flex; flex-direction: column; gap: 2px; padding: var(--s-xs); background: var(--c-surface); border: 1px solid var(--c-line); border-radius: var(--r-card); }
.za-nav-item { display: flex; align-items: center; gap: var(--s-sm); width: 100%; min-height: 52px; padding: 8px var(--s-sm); border: 0; border-radius: var(--r-control); background: none; font: inherit; color: var(--c-ink-soft); text-align: left; cursor: pointer; transition: background-color 150ms ease, color 150ms ease; }
.za-nav-item:hover { background: var(--c-surface-sunken); color: var(--c-ink); }
.za-nav-item[aria-current="page"] { background: var(--c-primary-soft); color: var(--c-primary); }
.za-nav-item[aria-current="page"] .za-nav-label { font-weight: 600; }
.za-nav-icon { display: inline-flex; flex: none; }
.za-nav-text { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.za-nav-label { font-size: 15px; line-height: 1.3; }
.za-nav-hint { font-size: 12.5px; line-height: 1.3; color: var(--c-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.za-count { flex: none; min-width: 22px; height: 22px; padding: 0 6px; display: inline-flex; align-items: center; justify-content: center; border-radius: var(--r-pill); background: var(--c-warning-soft); color: var(--c-warning); font-size: 12px; font-weight: 600; }
.za-body { min-width: 0; }
/* Vertical rhythm inside the sections: the clinic resets headings and paragraphs to margin 0. */
.za-body .card { padding: var(--s-lg); }
.za-body .card > * + * { margin-top: var(--s-sm); }
.za-body .card > h2 + p, .za-body .card > h3 + p, .za-body .card > h4 + p { margin-top: 4px; }
.za-body h2 { font-size: var(--t-h2); }
.za-body h3 { font-size: 17px; margin-top: var(--s-lg); padding-top: var(--s-md); border-top: 1px solid var(--c-line); }
.za-body .card > h3:first-child, .za-body .card > h2 + h3 { border-top: 0; padding-top: 0; }
.za-body h4 { font-size: 15px; margin-top: var(--s-md); }
.za-body ul { padding-left: 1.2em; margin: 4px 0; }
.za-body li + li { margin-top: 2px; }
.za-body details > summary { cursor: pointer; font-weight: 600; padding: 6px 0; }
.za-body details[open] > summary { margin-bottom: var(--s-xs); }
.za-body table { margin-top: var(--s-xs); }
.za-body table td:first-child, .za-body table th:first-child { min-width: 180px; }
.za-body table th { white-space: normal; }
.za-body table td, .za-body table th { padding: 8px 10px; }
.za-body label { margin-right: 6px; }
.za-body > .card:first-child, .za-sub .card:first-child { margin-top: 0; }
.za-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: var(--s-md); }
.za-tab { font: inherit; font-size: 14px; min-height: 36px; padding: 0 var(--s-sm); border-radius: var(--r-pill); border: 1px solid var(--c-line-strong); background: var(--c-surface); color: var(--c-ink-soft); cursor: pointer; transition: background-color 150ms ease, color 150ms ease, border-color 150ms ease; }
.za-tab:hover { border-color: var(--c-primary); color: var(--c-primary); }
.za-tab[aria-selected="true"] { background: var(--c-primary); border-color: var(--c-primary); color: var(--c-on-primary); font-weight: 600; }
/* Questionnaire page: title, view switch, one view at a time. */
.za-page-head { display: flex; align-items: center; gap: var(--s-sm); }
.za-live { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--c-muted); }
.za-live::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: var(--c-primary); }
.za-body .card > .za-views { margin-top: var(--s-md); flex-wrap: wrap; }
.za-body .card > [role="tabpanel"] { margin-top: var(--s-md); }
.za-empty { padding: var(--s-lg); text-align: center; color: var(--c-muted); background: var(--c-surface-sunken); border-radius: var(--r-control); }
.za-lines { list-style: none; padding: 0 !important; display: grid; gap: 6px; }
.za-lines li { padding: 10px var(--s-sm); background: var(--c-surface-sunken); border-radius: var(--r-control); margin: 0 !important; }
/* Figures as tiles, one number each */
.za-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: var(--s-sm); }
.za-tile { display: flex; flex-direction: column; gap: 2px; padding: 12px var(--s-sm); border: 1px solid var(--c-line); border-radius: var(--r-control); background: var(--c-surface); }
.za-tile-label { font-size: 13px; color: var(--c-ink-soft); }
.za-tile strong { font-size: 24px; line-height: 1.2; font-variant-numeric: tabular-nums; }
.za-tile strong small { font-size: 14px; font-weight: 400; color: var(--c-muted); }
.za-tile-sub { font-size: 12.5px; color: var(--c-muted); }
.za-scores li + li { margin-top: 6px; }
.za-body .chips { display: flex; flex-wrap: wrap; gap: 6px; }
/* Answers timeline */
.za-log { display: flex; flex-direction: column; gap: var(--s-xs); }
.za-entry { border: 1px solid var(--c-line); border-radius: var(--r-control); background: var(--c-surface); }
.za-entry.open { border-color: var(--c-line-strong); }
.za-entry-head { display: flex; align-items: center; gap: var(--s-md); width: 100%; min-height: 60px; padding: 10px var(--s-md); border: 0; background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; border-radius: var(--r-control); transition: background-color 150ms ease; }
.za-entry-head:hover { background: var(--c-surface-sunken); }
.za-date { display: flex; flex-direction: column; align-items: center; justify-content: center; flex: none; width: 64px; padding: 4px 0; border-radius: 8px; background: var(--c-primary-soft); color: var(--c-primary); line-height: 1.25; }
.za-date strong { font-size: 14px; }
.za-date span { font-size: 12px; }
.za-entry-meta { display: flex; flex-direction: column; flex: 1; min-width: 0; line-height: 1.35; }
.za-entry-meta .muted { font-size: 13px; }
.za-chev { flex: none; color: var(--c-muted); transition: transform 150ms ease; }
.za-entry.open .za-chev { transform: rotate(180deg); }
.za-entry-body { padding: 0 var(--s-md) var(--s-md); display: flex; flex-direction: column; gap: var(--s-sm); }
.za-qa { margin: 0; border-top: 1px solid var(--c-line); }
.za-qa-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--s-md); padding: 10px 0; border-bottom: 1px solid var(--c-line); }
.za-qa-row:last-child { border-bottom: 0; }
.za-qa dt { color: var(--c-ink-soft); }
.za-qa dd { margin: 0; font-weight: 600; }
.za-origin { display: inline-block; margin-left: 8px; padding: 0 8px; border-radius: var(--r-pill); font-size: 12px; font-weight: 500; background: var(--c-primary-soft); color: var(--c-primary); vertical-align: 1px; }
/* Doctor's own questions */
.za-questions { display: flex; flex-direction: column; gap: var(--s-md); }
.za-qlist { list-style: none; padding: 0 !important; margin: 0 !important; border: 1px solid var(--c-line); border-radius: var(--r-control); }
.za-qlist li { display: flex; align-items: center; gap: var(--s-md); padding: 12px var(--s-md); margin: 0 !important; }
.za-qlist li + li { border-top: 1px solid var(--c-line); }
.za-qlist li > div { flex: 1; min-width: 0; }
.za-qlist li.off .za-q { color: var(--c-muted); text-decoration: line-through; }
.za-q { font-weight: 500; }
.za-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px !important; }
.za-panel { display: flex; flex-direction: column; gap: var(--s-sm); padding: var(--s-md); border-radius: var(--r-control); background: var(--c-surface-sunken); }
.za-panel h4 { margin: 0 !important; }
.za-checks { display: flex; flex-direction: column; gap: 4px; }
.za-checks label { display: flex; gap: 10px; align-items: flex-start; min-height: 36px; padding: 6px 0; }
@media (max-width: 720px) { .za-qa-row { grid-template-columns: 1fr; gap: 4px; } }
@media (max-width: 1023px) {
  .za-grid { grid-template-columns: 1fr; }
  .za-nav { position: static; flex-direction: row; flex-wrap: wrap; }
  .za-nav-item { width: auto; flex: none; min-height: 44px; }
  .za-nav-hint { display: none; }
}
@media (prefers-reduced-motion: reduce) { .za-nav-item, .za-tab, .za-entry-head, .za-chev { transition: none; } }
`;
