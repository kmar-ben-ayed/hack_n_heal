import { boolean, index, integer, jsonb, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { DoctorSummary, QuestionContent } from "../contracts.js";

/** Zone A tables, in schema zone_a. They reference core.* only (see migrations/). */
export const zoneA = pgSchema("zone_a");

export const doctorQuestions = zoneA.table(
  "doctor_questions",
  {
    id: uuid("id").primaryKey(),
    patientId: uuid("patient_id").notNull(),
    doctorId: uuid("doctor_id").notNull(),
    target: text("target").notNull(),
    once: boolean("once").notNull(),
    question: jsonb("question").$type<QuestionContent>().notNull(),
    active: boolean("active").notNull().default(true),
    catalogId: text("catalog_id"),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 }).notNull(),
  },
  (t) => [index("doctor_questions_patient_idx").on(t.patientId)],
);

/** Which zone A migration files were applied (see migrate.ts). */
export const migrations = zoneA.table("_migrations", {
  name: text("name").primaryKey(),
  appliedAt: timestamp("applied_at", { withTimezone: true }).notNull().defaultNow(),
});

/** The doctor's summary of each submission, written once after it arrives (AI or factual). */
export const responseSummaries = zoneA.table("response_summaries", {
  entryId: uuid("entry_id").primaryKey(),
  patientId: uuid("patient_id").notNull(),
  summary: jsonb("summary").$type<DoctorSummary>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull(),
});

/** The last appointment, set by the doctor: the overview summarizes everything since then. */
export const patientVisits = zoneA.table("patient_visits", {
  patientId: uuid("patient_id").primaryKey(),
  lastVisitAt: timestamp("last_visit_at", { withTimezone: true, precision: 3 }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 }).notNull(),
});

/** The next appointment, planned by the doctor (shown on the clinic calendar). */
export const nextVisits = zoneA.table("next_visits", {
  patientId: uuid("patient_id").primaryKey(),
  nextVisitAt: timestamp("next_visit_at", { withTimezone: true, precision: 3 }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 }).notNull(),
});

/** Alerts decided by core/safety (e.g. crisis wording): one per submission and rule, acknowledged by the doctor. */
export const alerts = zoneA.table("alerts", {
  id: uuid("id").primaryKey(),
  entryId: uuid("entry_id").notNull(),
  patientId: uuid("patient_id").notNull(),
  ruleId: text("rule_id").notNull(),
  level: integer("level").notNull(),
  messageKey: text("message_key").notNull(),
  /** What triggered it, verbatim (the patient's words). */
  excerpt: text("excerpt").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull(),
  acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true, precision: 3 }),
  acknowledgedBy: uuid("acknowledged_by"),
  /** True when the patient's app showed 190 at the time (raised on sending); false when found later (back-fill). */
  shownToPatient: boolean("shown_to_patient").notNull().default(false),
});

/** The doctor's answer to a patient's question (the question itself is a journal entry a.doctor-question). */
export const questionAnswers = zoneA.table("question_answers", {
  entryId: uuid("entry_id").primaryKey(),
  patientId: uuid("patient_id").notNull(),
  /** Optional written reply; null = handled at the consultation. */
  reply: text("reply"),
  answeredAt: timestamp("answered_at", { withTimezone: true, precision: 3 }).notNull(),
  answeredBy: uuid("answered_by").notNull(),
});

/** The doctor's alert thresholds for a patient: one core ThresholdRule per metric, evaluated by core/safety. */
export const thresholdRules = zoneA.table("threshold_rules", {
  id: text("id").primaryKey(),
  patientId: uuid("patient_id").notNull(),
  metric: text("metric").notNull(),
  rule: jsonb("rule").$type<import("@hk/contracts").ThresholdRule>().notNull(),
  setBy: uuid("set_by").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 }).notNull(),
});

/**
 * Who looked at a patient's zone A data, and when (medical secrecy, law 2004-63). Written by the API
 * when a doctor reads it; the patient can see it. Live refreshes are grouped (one line per 10 minutes).
 */
export const accessLog = zoneA.table("access_log", {
  id: uuid("id").primaryKey(),
  patientId: uuid("patient_id").notNull(),
  doctorId: uuid("doctor_id").notNull(),
  what: text("what").notNull(),
  at: timestamp("at", { withTimezone: true, precision: 3 }).notNull(),
});

/** The doctor's RA setup for a patient (guide section 1A). */
export const raSetup = zoneA.table("ra_setup", {
  patientId: uuid("patient_id").primaryKey(),
  setup: jsonb("setup").$type<import("../ra.js").RaSetup>().notNull(),
  setBy: uuid("set_by").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 }).notNull(),
});

/**
 * Photos a patient attached to a questionnaire answer (e.g. a skin lesion). Only the patient and their doctor
 * read them; every doctor view is written to the access log. Never sent to the AI.
 */
export const photos = zoneA.table("photos", {
  id: uuid("id").primaryKey(),
  patientId: uuid("patient_id").notNull(),
  mime: text("mime").notNull(),
  dataBase64: text("data_base64").notNull(),
  bytes: integer("bytes").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull(),
});
