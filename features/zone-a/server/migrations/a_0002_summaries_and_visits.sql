CREATE TABLE IF NOT EXISTS "zone_a"."response_summaries" (
  "entry_id" uuid PRIMARY KEY REFERENCES "core"."journal_entries"("id"),
  "patient_id" uuid NOT NULL REFERENCES "core"."patients"("id"),
  "summary" jsonb NOT NULL,
  "created_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "response_summaries_patient_idx" ON "zone_a"."response_summaries" ("patient_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "zone_a"."patient_visits" (
  "patient_id" uuid PRIMARY KEY REFERENCES "core"."patients"("id"),
  "last_visit_at" timestamp (3) with time zone NOT NULL,
  "updated_at" timestamp (3) with time zone NOT NULL
);
