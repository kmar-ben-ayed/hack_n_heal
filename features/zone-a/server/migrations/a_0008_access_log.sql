CREATE TABLE IF NOT EXISTS "zone_a"."access_log" (
  "id" uuid PRIMARY KEY,
  "patient_id" uuid NOT NULL REFERENCES "core"."patients"("id"),
  "doctor_id" uuid NOT NULL REFERENCES "core"."doctors"("id"),
  "what" text NOT NULL,
  "at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "access_log_patient_idx" ON "zone_a"."access_log" ("patient_id", "at");
