import { boolean, index, jsonb, pgSchema, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";

/**
 * Tables in the `core` schema, owned by Kmar. Zone tables live in zone_a / zone_b / zone_c
 * and may reference these, never each other. Consents come with task 6.
 */
export const core = pgSchema("core");

export const doctors = core.table("doctors", {
  id: uuid("id").primaryKey(),
  displayName: text("display_name").notNull(),
  /** Demo login only (task 3). Not production authentication. */
  email: text("email").unique(),
  passwordHash: text("password_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const patients = core.table("patients", {
  id: uuid("id").primaryKey(),
  doctorId: uuid("doctor_id").notNull().references(() => doctors.id),
  displayName: text("display_name").notNull(),
  ageBand: text("age_band").notNull(),
  /** "female" | "male", declared by the doctor. Null when not filled in. */
  sex: text("sex"),
  locale: text("locale").notNull(),
  /** Declared by the doctor, e.g. {lupus, corticotherapy}. Never inferred. */
  profiles: text("profiles").array().notNull(),
  simulated: boolean("simulated").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /**
   * Set by the patient after redeeming an activation code, used for later logins.
   * Stored lower case. A new code from the doctor lets the patient set them again (reset).
   */
  email: text("email").unique(),
  passwordHash: text("password_hash"),
});

/** One row per module switched on by the doctor for this patient. */
export const patientModules = core.table(
  "patient_modules",
  {
    patientId: uuid("patient_id").notNull().references(() => patients.id),
    moduleId: text("module_id").notNull(),
    enabledAt: timestamp("enabled_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.patientId, t.moduleId] })],
);

/** Append-only: a database trigger (second migration) refuses UPDATE and DELETE. */
export const journalEntries = core.table(
  "journal_entries",
  {
    id: uuid("id").primaryKey(),
    patientId: uuid("patient_id").notNull().references(() => patients.id),
    zone: text("zone").notNull(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true, precision: 3 }).notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true, precision: 3 }).notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true, precision: 3 }),
    source: text("source").notNull(),
    inputMode: text("input_mode").notNull(),
  },
  (t) => [
    index("journal_patient_submitted_idx").on(t.patientId, t.submittedAt),
    index("journal_type_idx").on(t.type),
  ],
);

/**
 * One-time activation codes (PDF part 0). The doctor gets one when creating a patient;
 * the patient types it once. Single use, expires, and issuing a new code ends the old one.
 */
export const activationCodes = core.table(
  "activation_codes",
  {
    code: text("code").primaryKey(),
    patientId: uuid("patient_id").notNull().references(() => patients.id),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, precision: 3 }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true, precision: 3 }),
  },
  (t) => [index("activation_codes_patient_idx").on(t.patientId)],
);

/** Login sessions for doctors and activated patients. Only a hash of the token is stored. */
export const sessions = core.table(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    /** "patient-setup" is the short session an activation code gives: it can only set email and password. */
    role: text("role").$type<"doctor" | "patient" | "patient-setup">().notNull(),
    subjectId: uuid("subject_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, precision: 3 }).notNull(),
  },
  (t) => [index("sessions_subject_idx").on(t.subjectId)],
);
