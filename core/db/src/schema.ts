import { boolean, index, integer, jsonb, pgSchema, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

/**
 * Tables in the `core` schema, owned by Kmar. Zone tables live in zone_a / zone_b / zone_c
 * and may reference these, never each other. Consents, caregiver access and the access log: task K6.
 */
export const core = pgSchema("core");

export const doctors = core.table("doctors", {
  id: uuid("id").primaryKey(),
  displayName: text("display_name").notNull(),
  /** Demo login only (task 3). Not production authentication. */
  email: text("email").unique(),
  passwordHash: text("password_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** Numbers the patient's emergency sheet calls after SAMU 190 (task K7). Set by the doctor; null until then. */
  phone: text("phone"),
  secretaryPhone: text("secretary_phone"),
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
    /** sha256 (hex) of the code, never the code itself (see hashActivationCode in @hk/auth). */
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

/**
 * Alerts from every zone (task K1). A zone never writes here directly: it calls
 * `ZoneServices.raiseAlert`, which lets core/safety decide the level from the doctor's rule.
 * Level 0 is never stored. Re-raising the same event (same dedupe key) can only raise the level.
 */
export const alerts = core.table(
  "alerts",
  {
    id: uuid("id").primaryKey(),
    patientId: uuid("patient_id").notNull().references(() => patients.id),
    zone: text("zone").notNull(),
    ruleId: text("rule_id").notNull(),
    /** 1 to 3 (escalation ladder). */
    level: integer("level").notNull(),
    messageKey: text("message_key").notNull(),
    /** Short factual text from the zone, in the doctor's language (what was observed, never a diagnosis). */
    excerpt: text("excerpt"),
    sourceEntryIds: uuid("source_entry_ids").array().notNull(),
    /** Same event raised twice = same key. Defaults to the alert id (every raise is new). */
    dedupeKey: text("dedupe_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull(),
    /** When the doctor marked it as seen. A higher level for the same event opens it again. */
    seenAt: timestamp("seen_at", { withTimezone: true, precision: 3 }),
    seenBy: uuid("seen_by").references(() => doctors.id),
  },
  (t) => [
    uniqueIndex("alerts_event_idx").on(t.patientId, t.zone, t.ruleId, t.dedupeKey),
    index("alerts_patient_idx").on(t.patientId, t.createdAt),
  ],
);

/** The patient's consent, one row per accepted text version (task K6, law 2004-63). Never updated. */
export const consents = core.table(
  "consents",
  {
    id: uuid("id").primaryKey(),
    patientId: uuid("patient_id").notNull().references(() => patients.id),
    version: text("version").notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true, precision: 3 }).notNull(),
  },
  (t) => [uniqueIndex("consents_patient_version_idx").on(t.patientId, t.version)],
);

/**
 * Relatives the patient lets see part of their follow-up (task K6). The patient chooses the parts
 * (scopes) and can change or remove them at any time; a removed caregiver keeps its row with revokedAt.
 * The relative opens the view with a code; only its SHA-256 is stored.
 */
export const caregiverAccess = core.table(
  "caregiver_access",
  {
    id: uuid("id").primaryKey(),
    patientId: uuid("patient_id").notNull().references(() => patients.id),
    name: text("name").notNull(),
    relation: text("relation"),
    scopes: text("scopes").array().notNull(),
    codeHash: text("code_hash").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true, precision: 3 }),
  },
  (t) => [index("caregiver_access_patient_idx").on(t.patientId)],
);

/** Every time a doctor opens something of a patient's record (task K6). The patient sees it grouped by day. */
export const accessLog = core.table(
  "access_log",
  {
    id: uuid("id").primaryKey(),
    patientId: uuid("patient_id").notNull().references(() => patients.id),
    doctorId: uuid("doctor_id").notNull().references(() => doctors.id),
    /** Method and route, e.g. "GET /zone-b/patients/:patientId/adherence". */
    action: text("action").notNull(),
    at: timestamp("at", { withTimezone: true, precision: 3 }).notNull(),
  },
  (t) => [index("access_log_patient_idx").on(t.patientId, t.at)],
);

/**
 * A doctor's signup (identity, Ordre registration, practice, scans). The check of the Ordre registry and of the
 * scans is SIMULATED for the demo: a button turns the application into a doctor account. Scans are not stored,
 * only their file name, type and size.
 */
export const doctorApplications = core.table("doctor_applications", {
  id: uuid("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  displayName: text("display_name").notNull(),
  details: jsonb("details").$type<Record<string, unknown>>().notNull(),
  documents: jsonb("documents").$type<{ kind: string; fileName: string; size: number }[]>().notNull(),
  phoneVerifiedAt: timestamp("phone_verified_at", { withTimezone: true }).notNull(),
  /** "pending" | "verified" */
  status: text("status").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  doctorId: uuid("doctor_id").references(() => doctors.id),
});

/** Appointment requests from the patient to their own doctor; the doctor confirms or declines. */
export const appointments = core.table(
  "appointments",
  {
    id: uuid("id").primaryKey(),
    patientId: uuid("patient_id").notNull().references(() => patients.id),
    doctorId: uuid("doctor_id").notNull().references(() => doctors.id),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    /** "requested" | "confirmed" | "declined" | "cancelled" */
    status: text("status").notNull(),
    /** The patient's own words, optional. */
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [index("appointments_doctor_idx").on(t.doctorId, t.startsAt), index("appointments_patient_idx").on(t.patientId, t.startsAt)],
);
