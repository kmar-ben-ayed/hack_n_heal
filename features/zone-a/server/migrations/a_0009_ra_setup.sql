CREATE TABLE IF NOT EXISTS "zone_a"."ra_setup" (
  "patient_id" uuid PRIMARY KEY REFERENCES "core"."patients"("id"),
  "setup" jsonb NOT NULL,
  "set_by" uuid NOT NULL REFERENCES "core"."doctors"("id"),
  "updated_at" timestamp (3) with time zone NOT NULL
);
