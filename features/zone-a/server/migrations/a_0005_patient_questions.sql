CREATE TABLE IF NOT EXISTS "zone_a"."question_answers" (
  "entry_id" uuid PRIMARY KEY REFERENCES "core"."journal_entries"("id"),
  "patient_id" uuid NOT NULL REFERENCES "core"."patients"("id"),
  "reply" text,
  "answered_at" timestamp (3) with time zone NOT NULL,
  "answered_by" uuid NOT NULL REFERENCES "core"."doctors"("id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "question_answers_patient_idx" ON "zone_a"."question_answers" ("patient_id");
