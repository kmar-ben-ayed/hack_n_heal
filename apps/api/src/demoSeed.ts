import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { parse } from "yaml";
import { CONSENT_VERSION, type DiseaseProfile, type PatientId } from "@hk/contracts";
import { acceptConsent, createPatient, createZoneServices, defaultModulesFor, ensureDemoDoctor, issueActivationCode, setModules, setPatientCredentials } from "@hk/auth";
import { doctors, patients, type Db } from "@hk/db";
import { makeEntry, type JournalStore, type NewEntry } from "@hk/journal";
import { checkMissedDoses } from "@hk/zone-b/server";

/**
 * The demo patient (task K3): one fictitious lupus patient on a prednisone taper, with four weeks of entries
 * in zones A, B and C, so the clinic page, the before-consultation card and the patient app are all filled.
 * Every record is simulated. The scenario's numbers come from data/synthetic/demo-lupus-prednisone.yaml and
 * the taper from data/test-cases (the same steps as B1's tests).
 */

const DATA = fileURLToPath(new URL("../../../data/", import.meta.url));
const DAY_MS = 86_400_000;
const OFFSET = 3_600_000; // Tunisia, UTC+1
const PRED = "5eed0000-0000-4000-8000-0000000000b1";
const HCQ = "5eed0000-0000-4000-8000-0000000000b2";

interface Scenario {
  patient: { displayName: string; ageBand: "adult"; sex: "female" | "male"; locale: "fr" | "ar" | "ar-TN"; profiles: DiseaseProfile[]; email: string; password: string };
  doctor: { phone: string; secretaryPhone: string };
  days: number;
  treatment: {
    taper_case: string;
    taper_started_days_ago: number;
    prednisone: { times: string[]; dont_stop: string };
    hydroxychloroquine: { dose: string; times: string[]; missed_rule: { count: number; windowDays: number; level: 1 | 2 | 3 }; watch_effects: string[] };
    sick_day_plan: string;
    taken_share: number;
    missed_last_evenings: number;
  };
  checkin: { answer_share: number; fatigue: Range; pain: Range; day: Range };
  lifestyle: { meal_share: number; activity_days_per_week: number; energy_share: number; governorate?: string; uv_index_max?: number };
}
interface Range {
  start: number;
  end: number;
}

export function loadScenario(file = `${DATA}synthetic/demo-lupus-prednisone.yaml`): Scenario {
  return parse(readFileSync(file, "utf8")) as Scenario;
}

/** A small deterministic random generator, so every seed gives the same demo. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const tunisDay = (d: Date) => new Date(d.getTime() + OFFSET).toISOString().slice(0, 10);
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
/** "2026-12-03" + "08:00" (Tunis) as an instant, plus some minutes. */
const at = (day: string, time: string, plusMinutes = 0) => new Date(Date.parse(`${day}T${time}:00Z`) - OFFSET + plusMinutes * 60_000).toISOString();

/** Daily check-in questions (zone A template "daily-checkin", version 1), copied as shown to the patient. */
const scale = (id: string, topic: string, fr: string, minFr: string, maxFr: string) => ({
  id,
  origin: "static" as const,
  topic,
  text: { fr },
  answer: { type: "scale" as const, min: 0, max: 10, minLabel: { fr: minFr }, maxLabel: { fr: maxFr } },
});
const CHECKIN = {
  day: scale("journee", "autres", "Sur 10, comment s'est passée votre journée dans l'ensemble ?", "Très mal", "Très bien"),
  fatigue: scale("fatigue", "intensite", "Sur 10, quel a été votre niveau de fatigue aujourd'hui ?", "Aucune fatigue", "Épuisé"),
  pain: scale("douleur", "intensite", "Sur 10, quel a été votre niveau de douleur aujourd'hui ?", "Aucune douleur", "La pire imaginable"),
};

export interface SeedResult {
  created: boolean;
  patientId: string;
  email: string;
  password: string;
  activationCode: string | null;
  entries: number;
}

/**
 * Seeds the demo patient for the demo doctor. Safe to run twice: if the demo patient already exists, nothing
 * is added (the journal is append-only, so start from an empty database to reseed).
 */
export async function seedDemo(db: Db, opts: { doctorEmail: string; doctorPassword: string; now?: Date; scenario?: Scenario }): Promise<SeedResult> {
  const sc = opts.scenario ?? loadScenario();
  const now = opts.now ?? new Date();
  const doctorId = await ensureDemoDoctor(db, { email: opts.doctorEmail, password: opts.doctorPassword });
  await db.update(doctors).set({ phone: sc.doctor.phone, secretaryPhone: sc.doctor.secretaryPhone }).where(eq(doctors.id, doctorId));

  const [existing] = await db.select({ id: patients.id }).from(patients).where(eq(patients.email, sc.patient.email.toLowerCase()));
  if (existing) return { created: false, patientId: existing.id, email: sc.patient.email, password: sc.patient.password, activationCode: null, entries: 0 };

  const { patient } = await createPatient(db, doctorId, {
    displayName: sc.patient.displayName,
    ageBand: sc.patient.ageBand,
    sex: sc.patient.sex,
    locale: sc.patient.locale,
    profiles: sc.patient.profiles,
  });
  const patientId = patient.id as PatientId;
  await setModules(db, patientId, [...defaultModulesFor(sc.patient.profiles), "b.taper-calendar", "b.dont-stop", "b.emergency-card", "b.side-effects", "b.sick-day-plan", "b.prescription-photo", "c.activity", "c.meal-log"]);
  await setPatientCredentials(db, patientId, sc.patient.email, sc.patient.password);
  // The fictitious patient has used the app for weeks: they accepted the consent text when they activated.
  await acceptConsent(db, patientId, CONSENT_VERSION);
  const code = await issueActivationCode(db, patientId);

  const services = createZoneServices(db);
  const journal: JournalStore = services.journal;
  let entries = 0;
  const add = async (e: NewEntry) => {
    await journal.append(makeEntry(e, () => new Date(Math.min(Date.parse(e.submittedAt ?? now.toISOString()) + 5_000, now.getTime()))));
    entries++;
  };
  const rand = rng(20261204);
  const today = tunisDay(now);
  const first = addDays(today, -(sc.days - 1));
  const lerp = (r: Range, i: number) => r.start + ((r.end - r.start) * i) / Math.max(1, sc.days - 1);

  // ---- Zone B: the doctor's plan (taper from the shared test case) and the patient's answers.
  const taperCase = parse(readFileSync(`${DATA}test-cases/${sc.treatment.taper_case}`, "utf8")) as { plan: { steps: { dose_mg: number; days: number }[] } };
  const taperStart = addDays(today, -sc.treatment.taper_started_days_ago);
  const t = sc.treatment;
  const plan = {
    medications: [
      {
        id: PRED,
        name: "Prednisone",
        dose: `${taperCase.plan.steps[0]!.dose_mg} mg`,
        schedule: { kind: "daily", times: t.prednisone.times },
        shape: "round",
        color: "white",
        note: "Le matin, pendant le petit-déjeuner",
        startDate: taperStart,
        taper: { steps: taperCase.plan.steps.map((s) => ({ dose: `${s.dose_mg} mg`, days: s.days })) },
        dontStop: t.prednisone.dont_stop,
        steroidCard: true,
      },
      {
        id: HCQ,
        name: "Hydroxychloroquine",
        dose: t.hydroxychloroquine.dose,
        schedule: { kind: "daily", times: t.hydroxychloroquine.times },
        shape: "oval",
        color: "white",
        note: "Pendant le repas du soir",
        startDate: addDays(first, -60),
        missedRule: t.hydroxychloroquine.missed_rule,
        watchEffects: t.hydroxychloroquine.watch_effects,
      },
    ],
  };
  await add({ patientId, zone: "zone-b", type: "b.prescription-set", payload: plan, source: "doctor", submittedAt: at(first, "09:30") });
  await add({ patientId, zone: "zone-b", type: "b.sick-day-plan", payload: { text: t.sick_day_plan }, source: "doctor", submittedAt: at(first, "09:35") });

  const stepDose = (day: string): boolean => {
    let from = taperStart;
    for (const s of taperCase.plan.steps) {
      const to = addDays(from, s.days - 1);
      if (from <= day && day <= to) return true;
      from = addDays(to, 1);
    }
    return false;
  };
  for (let i = 0; i < sc.days; i++) {
    const day = addDays(first, i);
    const intakes = [
      ...(stepDose(day) && day >= taperStart ? t.prednisone.times.map((time) => ({ id: PRED, time })) : []),
      ...t.hydroxychloroquine.times.map((time) => ({ id: HCQ, time })),
    ];
    for (const { id, time } of intakes) {
      if (Date.parse(at(day, time)) > now.getTime()) continue;
      const lastEvenings = id === HCQ && i >= sc.days - 1 - t.missed_last_evenings && day < today;
      const isTodayHcqEvening = id === HCQ && day === today;
      const r = rand();
      const status = lastEvenings ? "not-taken" : r < t.taken_share ? "taken" : r < t.taken_share + (1 - t.taken_share) / 2 ? "not-taken" : null;
      if (!status || isTodayHcqEvening) continue; // no answer: stays "unrecorded"
      await add({ patientId, zone: "zone-b", type: "b.dose", payload: { medicationId: id, slot: `${day}T${time}`, status }, submittedAt: at(day, time, 20 + Math.floor(rand() * 90)) });
    }
  }

  // ---- Zone A: daily check-in about 5 days out of 7, fatigue rising over the period.
  for (let i = 0; i < sc.days; i++) {
    const day = addDays(first, i);
    if (day === today || rand() > sc.checkin.answer_share) continue;
    const jitter = () => Math.round((rand() - 0.5) * 2);
    const clamp = (n: number) => Math.max(0, Math.min(10, n));
    const startedAt = at(day, "21:00", Math.floor(rand() * 40));
    const answeredAt = new Date(Date.parse(startedAt) + 60_000).toISOString();
    const items = [
      { question: CHECKIN.day, value: clamp(Math.round(lerp(sc.checkin.day, i)) + jitter()), answeredAt },
      { question: CHECKIN.fatigue, value: clamp(Math.round(lerp(sc.checkin.fatigue, i)) + jitter()), answeredAt },
      { question: CHECKIN.pain, value: clamp(Math.round(lerp(sc.checkin.pain, i)) + jitter()), answeredAt },
    ];
    const completedAt = new Date(Date.parse(startedAt) + 120_000).toISOString();
    await add({
      patientId,
      zone: "zone-a",
      type: "a.questionnaire-response",
      payload: { templateId: "daily-checkin", templateVersion: 1, sessionId: globalThis.crypto.randomUUID(), startedAt, completedAt, items },
      submittedAt: completedAt,
    });
  }

  // ---- Zone C: the doctor's settings (region, a DEMO sun-card threshold), then meals, walks, energy and sleep.
  if (sc.lifestyle.governorate) {
    const settings = { governorate: sc.lifestyle.governorate, showNumbersToMinor: false, mealRhythm: "usual", uvIndexMax: sc.lifestyle.uv_index_max ?? null, heatMaxC: null };
    await add({ patientId, zone: "zone-c", type: "c.settings-set", payload: settings, source: "doctor", submittedAt: at(first, "09:40") });
  }
  // ---- Zone C: meals, walks, energy and sleep.
  const MEALS = [
    { slot: "breakfast", time: "07:30", items: [{ foodId: "bread-baguette", measure: "piece", count: 1 }] },
    { slot: "lunch", time: "13:00", items: [{ foodId: "ojja", measure: "plate", count: 1 }, { foodId: "bread-baguette", measure: "piece", count: 1 }] },
    { slot: "dinner", time: "20:00", items: [{ foodId: "lablabi", measure: "bowl", count: 1 }] },
  ] as const;
  for (let i = 0; i < sc.days; i++) {
    const day = addDays(first, i);
    for (const m of MEALS) {
      const eatenAt = at(day, m.time);
      if (Date.parse(eatenAt) > now.getTime() || rand() > sc.lifestyle.meal_share) continue;
      await add({
        patientId,
        zone: "zone-c",
        type: "c.meal",
        payload: { eatenAt, slot: m.slot, items: m.items, sharedPlate: rand() < 0.3, saltAddedAtTable: rand() < 0.2, photoRef: null, verification: "unverified" },
        occurredAt: eatenAt,
        submittedAt: at(day, m.time, 30),
      });
    }
    if (day < today && rand() < sc.lifestyle.activity_days_per_week / 7) {
      const doneAt = at(day, "18:00");
      await add({ patientId, zone: "zone-c", type: "c.activity", payload: { doneAt, kind: "walk", minutes: 20 + 10 * Math.floor(rand() * 3) }, occurredAt: doneAt, submittedAt: at(day, "18:45") });
    }
    if (day < today && rand() < sc.lifestyle.energy_share) {
      const tired = i > sc.days / 2;
      await add({
        patientId,
        zone: "zone-c",
        type: "c.energy",
        payload: { day, energy: tired ? (rand() < 0.6 ? "low" : "medium") : rand() < 0.5 ? "medium" : "high", sleep: rand() < 0.3 ? "poor" : "fair" },
        submittedAt: at(day, "21:30"),
      });
    }
  }

  // The missed-dose rule is met on the last evenings: the doctor sees the alert in the patient list.
  await checkMissedDoses(services, patientId, now);
  return { created: true, patientId, email: sc.patient.email, password: sc.patient.password, activationCode: code.code, entries };
}
