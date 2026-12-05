"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { ModuleId, routesFor, type ActivationCodeResponse, type CoreAlert, type PatientWithModules, type ZoneRoute } from "@hk/contracts";
import { MODULE_LABELS_FR, ZONE_LABELS_FR } from "@hk/i18n";
import { createZoneApi, type ClinicPageProps } from "@hk/ui";
import { api, API_URL, session } from "@/lib/api";
import { AGE_LABELS, LOCALE_LABELS, PROFILE_LABELS, SEX_LABELS } from "@/lib/labels";
import { useDoctor } from "@/lib/useDoctor";
import { zones } from "@/zones";
import { AccountBadge } from "@/components/AccountBadge";
import { AlertBadge, PATIENT_MESSAGE_FR } from "@/components/AlertBadge";
import { BeforeConsultation } from "@/components/BeforeConsultation";
import { Icon, type IconName } from "@/components/Icon";
import { ErrorState, FieldError } from "@/components/States";

const BY_ZONE = (["a", "b", "c"] as const).map((z) => ({
  zone: z,
  modules: ModuleId.options.filter((m) => m.startsWith(`${z}.`)),
}));

/** Labels end in "(optionnel)" or "(repli)"; show that part as a quiet suffix. */
const splitLabel = (label: string) => {
  const m = /^(.*?)\s*(\((?:optionnel|repli)\))$/.exec(label);
  return m ? { name: m[1]!, opt: m[2]! } : { name: label, opt: null };
};

/**
 * Patient page: one section open at a time (clinical follow-up, treatment, lifestyle, patient settings),
 * picked from a tab bar. The settings hold the activation code and the doctor's switch for every module
 * (PDF part 0); a new code also serves as a password reset for the patient.
 */
export default function PatientPage() {
  const ready = useDoctor();
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<PatientWithModules | null>(null);
  const [failed, setFailed] = useState(false);
  const [code, setCode] = useState<ActivationCodeResponse | null>(null);
  const zoneApi = useMemo(() => createZoneApi(API_URL, session.get), []);
  const [section, openSection] = useHashParam("s");

  const load = useCallback(() => {
    setFailed(false);
    api.getPatient(id).then(setData).catch(() => setFailed(true));
  }, [id]);

  useEffect(() => {
    if (!ready) return;
    load();
    const stored = sessionStorage.getItem(`hk.code.${id}`);
    if (stored) setCode(JSON.parse(stored));
  }, [ready, id, load]);

  if (!ready) return null;
  if (failed)
    return (
      <>
        <BackLink />
        <div className="card"><ErrorState message="Impossible de charger ce patient." onRetry={load} /></div>
      </>
    );
  if (!data)
    return (
      <>
        <BackLink />
        <div aria-busy="true" aria-label="Chargement du patient">
          <span className="skeleton" style={{ width: 280, height: 32 }} />
          <span className="skeleton" style={{ width: 360, marginTop: 14 }} />
        </div>
      </>
    );

  const { patient, hasAccount } = data;
  const zonePages = routesFor(zones, data.enabledModules, "clinic");
  const sections: { id: SectionId; label: string; icon: IconName }[] = [
    ...(["a", "b", "c"] as const)
      .filter((z) => zonePages.some((p) => p.zone === `zone-${z}`))
      .map((z) => ({ id: z, label: ZONE_TAB[z], icon: ZONE_ICON[z] })),
    { id: "summary" as const, label: "Avant la consultation", icon: "clock" as const },
    { id: "settings" as const, label: "Réglages", icon: "settings" as const },
  ];
  // No account yet: the doctor's next step is the activation code, so the settings open first.
  const fallback: SectionId = hasAccount ? sections[0]!.id : "settings";
  const active = sections.find((s) => s.id === section)?.id ?? fallback;

  return (
    <>
      <BackLink />
      <div className="identity">
        <span className="avatar" aria-hidden="true">{patient.displayName.slice(0, 1).toUpperCase()}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1>{patient.displayName}</h1>
          <div className="meta">
            <span className="chips">
              {patient.profiles.map((p) => <span key={p} className="chip">{PROFILE_LABELS[p]}</span>)}
            </span>
            <span className="dot-sep">{AGE_LABELS[patient.ageBand]}</span>
            {patient.sex && <span className="dot-sep">{SEX_LABELS[patient.sex]}</span>}
            <span className="dot-sep" lang={patient.locale === "fr" ? "fr" : "ar"}>{LOCALE_LABELS[patient.locale]}</span>
            {patient.simulated && <span className="dot-sep">Patient fictif</span>}
          </div>
        </div>
        <div className="identity-actions">
          <AlertsButton id={id} />
          <AccountBadge active={!!hasAccount} />
        </div>
      </div>

      {/* One section open at a time, picked here: no scrolling past the other zones to reach one. */}
      <nav className="ptabs" aria-label="Sections du dossier patient">
        {sections.map((s) => (
          <button key={s.id} type="button" className={`ptab${s.id === "settings" ? " ptab-end" : ""}`} aria-current={s.id === active ? "page" : undefined} onClick={() => openSection(s.id)}>
            <Icon name={s.icon} size={18} />
            {s.label}
          </button>
        ))}
      </nav>

      <div className="ptab-panel" key={active}>
        {active === "summary" ? (
          <BeforeConsultation id={id} />
        ) : active === "settings" ? (
          <div className="settings-grid">
            <AccessCard
              id={id}
              hasAccount={!!hasAccount}
              code={code}
              onCode={(c) => {
                sessionStorage.setItem(`hk.code.${id}`, JSON.stringify(c));
                setCode(c);
              }}
            />
            <ModulesCard data={data} onChange={setData} onReload={load} />
          </div>
        ) : (
          <ZoneSection zone={active} pages={zonePages.filter((p) => p.zone === `zone-${active}`)} props={{ patient: data, api: zoneApi }} />
        )}
      </div>
    </>
  );
}

type SectionId = "summary" | "a" | "b" | "c" | "settings";
const ZONE_ICON: Record<"a" | "b" | "c", IconName> = { a: "activity", b: "pill", c: "leaf" };
/** Short tab names; the full zone names stay in the settings. */
const ZONE_TAB: Record<"a" | "b" | "c", string> = { a: "Suivi clinique", b: "Traitement", c: "Hygiène de vie" };

/** Names of the zone pages in the side menu; pages sharing a name are one entry (only one of them shows). */
const PAGE_LABELS: Record<string, string> = {
  "b/plan": "Plan de traitement",
  "b/plan-dose": "Plan de traitement",
  "b/adherence": "Suivi de la prise",
  "c/goals": "Objectifs",
  "c/reminders": "Rappels",
  "c/review": "Repas et hygiène de vie",
};
const pageLabel = (zone: string, route: ZoneRoute) => PAGE_LABELS[`${zone}${route.path}`] ?? (zone === "a" ? "Suivi clinique" : MODULE_LABELS_FR[route.moduleId]);

/** The open section and sub-page live in the address (#s=b&b=1), so a reload or a shared link lands there. */
function useHashParam(key: string): [string | null, (v: string) => void] {
  const [value, setValue] = useState<string | null>(null);
  useEffect(() => {
    const sync = () => setValue(new URLSearchParams(window.location.hash.slice(1)).get(key));
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [key]);
  const set = useCallback(
    (v: string) => {
      const p = new URLSearchParams(window.location.hash.slice(1));
      p.set(key, v);
      window.history.replaceState(null, "", `#${p.toString()}`);
      setValue(v);
    },
    [key],
  );
  return [value, set];
}

/**
 * A zone's pages. One page: shown as is (zone A brings its own menu). Several: a side menu, one open at a time.
 */
function ZoneSection({ zone, pages, props }: { zone: string; pages: { zone: string; route: ZoneRoute }[]; props: ClinicPageProps }) {
  const groups = useMemo(() => {
    const out: { label: string; routes: ZoneRoute[] }[] = [];
    for (const { route } of pages) {
      const label = pageLabel(zone, route);
      const g = out.find((x) => x.label === label);
      if (g) g.routes.push(route);
      else out.push({ label, routes: [route] });
    }
    return out;
  }, [zone, pages]);
  const [picked, setPicked] = useHashParam(zone);
  const current = groups.find((g) => slug(g.label) === picked) ?? groups[0];
  const render = (routes: ZoneRoute[]) =>
    routes.map((r) => {
      const Page = r.component as ComponentType<ClinicPageProps>;
      return <Page key={r.path} {...props} />;
    });
  if (!current) return null;
  if (groups.length === 1) return <div className="zone-page">{render(current.routes)}</div>;
  return (
    <div className="subnav-grid">
      <nav className="subnav" aria-label="Pages de la section">
        {groups.map((g) => (
          <button key={g.label} type="button" className="subnav-item" aria-current={g === current ? "page" : undefined} onClick={() => setPicked(slug(g.label))}>
            {g.label}
          </button>
        ))}
      </nav>
      <div className="zone-page" key={current.label}>{render(current.routes)}</div>
    </div>
  );
}
const slug = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-");

const ZONE_SHORT: Record<CoreAlert["zone"], string> = { core: "Commun", "zone-a": "Zone A", "zone-b": "Zone B", "zone-c": "Zone C" };
const when = (iso: string) => new Date(iso).toLocaleString("fr-TN", { timeZone: "Africa/Tunis", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/**
 * Alerts raised by any zone through core (task K1), behind a button at the top of the record that shows how
 * many are open, so it is visible from every section. Open ones first, highest level first; the doctor marks
 * each as seen. Zone A's own alerts stay on its follow-up page.
 */
function AlertsButton({ id }: { id: string }) {
  const [show, setShow] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [list, setList] = useState<CoreAlert[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => {
    setFailed(false);
    api.patientAlerts(id).then(setList).catch(() => setFailed(true));
  }, [id]);
  useEffect(load, [load]);
  useEffect(() => {
    if (!show) return;
    const away = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setShow(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setShow(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [show]);

  async function seen(a: CoreAlert) {
    setBusy(a.id);
    try {
      const updated = await api.markAlertSeen(id, a.id);
      setList((l) => l && l.map((x) => (x.id === a.id ? updated : x)));
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  }

  const open = (list ?? []).filter((a) => !a.seenAt).sort((a, b) => b.level - a.level || b.createdAt.localeCompare(a.createdAt));
  const seenCount = (list ?? []).length - open.length;
  const tone = open.some((a) => a.level === 3) ? " alerts-danger" : open.length ? " alerts-open" : "";
  return (
    <div className="alerts-wrap" ref={box}>
      <button
        type="button"
        className={`alerts-btn${tone}`}
        aria-expanded={show}
        aria-haspopup="dialog"
        aria-label={open.length ? `Alertes : ${open.length} nouvelle${open.length > 1 ? "s" : ""}` : "Alertes"}
        onClick={() => setShow((v) => !v)}
      >
        <Icon name="warning" size={20} />
        <span>Alertes</span>
        {open.length > 0 && <span className="alerts-dot">{open.length}</span>}
      </button>
      {show && (
    <div className={`card stack alerts-card alerts-panel${tone}`} role="dialog" aria-label="Alertes">
      <div className="alerts-head">
        <span className="alerts-icon" aria-hidden="true"><Icon name="warning" size={22} /></span>
        <h2 style={{ margin: 0 }}>Alertes</h2>
        {open.length > 0 && <span className="alerts-count">{open.length} nouvelle{open.length > 1 ? "s" : ""}</span>}
      </div>
      {failed ? (
        <ErrorState message="Impossible de charger les alertes." onRetry={load} />
      ) : list === null ? (
        <span className="skeleton" style={{ width: 200 }} />
      ) : open.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>Aucune nouvelle alerte.{seenCount ? ` ${seenCount} déjà vue${seenCount > 1 ? "s" : ""}.` : ""}</p>
      ) : (
        <ul className="stack" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {open.map((a) => (
            <li key={a.id} className={`stack alert-item alert-item-${a.level}`} style={{ gap: 4 }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <AlertBadge level={a.level} />
                <span className="muted small">{ZONE_SHORT[a.zone]} · {when(a.createdAt)}</span>
              </div>
              {a.excerpt && <span>{a.excerpt}</span>}
              <span className="muted small">{PATIENT_MESSAGE_FR[a.messageKey] ?? a.messageKey}</span>
              <div>
                <button type="button" className="btn btn-secondary btn-sm" disabled={busy === a.id} onClick={() => seen(a)}>
                  <Icon name="check" size={14} /> Marquer comme vue
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
      )}
    </div>
  );
}

function BackLink() {
  return (
    <Link href="/patients" className="back"><Icon name="arrowLeft" size={16} /> Mes patients</Link>
  );
}

/**
 * Module switches. Each change is sent in order with the full latest list, so two quick clicks
 * never overwrite each other. The switch moves at once; if saving fails we reload the truth.
 */
function ModulesCard({ data, onChange, onReload }: { data: PatientWithModules; onChange: (d: PatientWithModules) => void; onReload: () => void }) {
  const [enabled, setEnabled] = useState<ModuleId[]>(data.enabledModules);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const latest = useRef(enabled);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const inFlight = useRef(0);
  const id = data.patient.id;

  function toggle(m: ModuleId) {
    const next = latest.current.includes(m) ? latest.current.filter((x) => x !== m) : [...latest.current, m];
    latest.current = next;
    setEnabled(next);
    setStatus("saving");
    inFlight.current++;
    queue.current = queue.current.then(async () => {
      try {
        const saved = await api.setModules(id, latest.current);
        if (--inFlight.current === 0) {
          onChange(saved);
          latest.current = saved.enabledModules;
          setEnabled(saved.enabledModules);
          setStatus("saved");
        }
      } catch {
        inFlight.current = 0;
        setStatus("error");
        onReload();
      }
    });
  }

  // When the parent reloads after an error, take the server's list.
  useEffect(() => {
    if (inFlight.current === 0) {
      latest.current = data.enabledModules;
      setEnabled(data.enabledModules);
    }
  }, [data.enabledModules]);

  return (
    <section className="card" aria-labelledby="modules-title">
      <div className="card-head">
        <h2 id="modules-title">Modules activés</h2>
        <span className="muted small" aria-live="polite">
          {status === "saving" ? "Enregistrement…" : status === "saved" ? "Modifications enregistrées" : `${enabled.length} sur ${ModuleId.options.length}`}
        </span>
      </div>
      <p className="muted" style={{ marginBottom: "var(--s-lg)" }}>
        Le patient ne voit que les modules activés.
      </p>
      {status === "error" && (
        <div style={{ marginBottom: "var(--s-md)" }}>
          <FieldError>Le dernier changement n'a pas été enregistré. La liste affichée est celle du serveur ; réessayez.</FieldError>
        </div>
      )}
      {BY_ZONE.map(({ zone, modules }) => {
        const on = modules.filter((m) => enabled.includes(m)).length;
        const [letter, ...rest] = ZONE_LABELS_FR[zone].split(" · ");
        return (
          <div key={zone} className="zone-block" role="group" aria-labelledby={`zone-${zone}`}>
            <div className="zone-head">
              <span className="zone-letter" aria-hidden="true">{letter}</span>
              <h3 id={`zone-${zone}`} style={{ fontSize: 16, flex: 1 }}>{rest.join(" · ") || ZONE_LABELS_FR[zone]}</h3>
              <span className="muted small">{on} sur {modules.length}</span>
            </div>
            <div className="zones">
              {modules.map((m) => {
                const { name, opt } = splitLabel(MODULE_LABELS_FR[m]);
                return (
                  <label key={m} className="switch-row">
                    <span className="name">{name} {opt && <span className="opt">{opt}</span>}</span>
                    <span className="switch">
                      <input type="checkbox" role="switch" checked={enabled.includes(m)} onChange={() => toggle(m)} />
                      <span className="track" />
                      <span className="thumb" />
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        );
      })}
    </section>
  );
}

/** The activation code. Re-issuing on an active account resets the password, so it asks first. */
function AccessCard({ id, hasAccount, code, onCode }: { id: string; hasAccount: boolean; code: ActivationCodeResponse | null; onCode: (c: ActivationCodeResponse) => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);

  async function reissue() {
    setBusy(true);
    setError(false);
    try {
      onCode(await api.newCode(id));
      setConfirming(false);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard refused: the code stays selectable */
    }
  }

  return (
    <section className="card" aria-labelledby="access-title">
      <div className="card-head"><h2 id="access-title">Accès du patient</h2></div>
      <p className="muted" style={{ marginBottom: "var(--s-md)" }}>
        {hasAccount
          ? "Le patient se connecte avec son e-mail et son mot de passe."
          : "Pas encore activé : le patient saisit ce code dans l'application, puis choisit son e-mail et son mot de passe."}
      </p>

      {code ? (
        <div className="code-box">
          <span className="code" aria-label={`Code d'activation ${code.code.split("").join(" ")}`}>{code.code}</span>
          <span className="muted small">Usage unique · valable jusqu'au {new Date(code.expiresAt).toLocaleDateString("fr-FR")}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={copy}>
            <Icon name={copied ? "check" : "copy"} size={16} /> {copied ? "Copié" : "Copier le code"}
          </button>
        </div>
      ) : (
        <p className="note">
          <Icon name="key" />
          <span>
            Le code n'est affiché qu'une fois. Générez-en un nouveau si le patient l'a perdu
            {hasAccount && " ou a oublié son mot de passe"}.
          </span>
        </p>
      )}

      <div style={{ marginTop: "var(--s-md)" }}>
        {confirming ? (
          <div className="alert alert-warning" role="alertdialog" aria-labelledby="reset-q">
            <Icon name="alert" />
            <div className="stack-sm" style={{ flex: 1 }}>
              <p id="reset-q">
                Le patient devra choisir un nouveau mot de passe et ses téléphones seront déconnectés.
              </p>
              <div className="row">
                <button type="button" className="btn btn-sm" onClick={reissue} disabled={busy}>
                  {busy ? "Création…" : "Oui, nouveau code"}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirming(false)} disabled={busy}>Annuler</button>
              </div>
            </div>
          </div>
        ) : (
          <button type="button" className="btn btn-secondary btn-block" disabled={busy}
            onClick={() => (hasAccount ? setConfirming(true) : reissue())}>
            <Icon name="refresh" size={16} />
            {busy ? "Création…" : hasAccount ? "Nouveau code (réinitialise le mot de passe)" : "Générer un nouveau code"}
          </button>
        )}
        {error && <div style={{ marginTop: "var(--s-xs)" }}><FieldError>Le code n'a pas pu être créé. Réessayez.</FieldError></div>}
      </div>
    </section>
  );
}
