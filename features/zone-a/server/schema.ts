import { boolean, index, jsonb, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";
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
