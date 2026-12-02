CREATE TABLE IF NOT EXISTS "zone_a"."doctor_questions" (
  "id" uuid PRIMARY KEY,
  "patient_id" uuid NOT NULL REFERENCES "core"."patients"("id"),
  "doctor_id" uuid NOT NULL REFERENCES "core"."doctors"("id"),
  "target" text NOT NULL,
  "once" boolean NOT NULL,
  "question" jsonb NOT NULL,
  "active" boolean NOT NULL DEFAULT true,
  "created_at" timestamp (3) with time zone NOT NULL,
  "updated_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "doctor_questions_patient_idx" ON "zone_a"."doctor_questions" ("patient_id");
