CREATE TABLE IF NOT EXISTS "zone_a"."threshold_rules" (
  "id" text PRIMARY KEY,
  "patient_id" uuid NOT NULL REFERENCES "core"."patients"("id"),
  "metric" text NOT NULL,
  "rule" jsonb NOT NULL,
  "set_by" uuid NOT NULL REFERENCES "core"."doctors"("id"),
  "updated_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "threshold_rules_patient_metric_idx" ON "zone_a"."threshold_rules" ("patient_id", "metric");
