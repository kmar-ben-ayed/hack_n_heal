import { boolean, index, jsonb, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { QuestionContent } from "../contracts.js";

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
