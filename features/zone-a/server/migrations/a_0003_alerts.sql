CREATE TABLE IF NOT EXISTS "zone_a"."alerts" (
  "id" uuid PRIMARY KEY,
  "entry_id" uuid NOT NULL REFERENCES "core"."journal_entries"("id"),
  "patient_id" uuid NOT NULL REFERENCES "core"."patients"("id"),
  "rule_id" text NOT NULL,
  "level" integer NOT NULL,
  "message_key" text NOT NULL,
  "excerpt" text NOT NULL,
  "created_at" timestamp (3) with time zone NOT NULL,
  "acknowledged_at" timestamp (3) with time zone,
  "acknowledged_by" uuid REFERENCES "core"."doctors"("id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "alerts_entry_rule_idx" ON "zone_a"."alerts" ("entry_id", "rule_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "alerts_patient_idx" ON "zone_a"."alerts" ("patient_id");
