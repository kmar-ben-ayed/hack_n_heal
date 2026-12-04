CREATE TABLE IF NOT EXISTS "zone_a"."photos" (
  "id" uuid PRIMARY KEY,
  "patient_id" uuid NOT NULL REFERENCES "core"."patients"("id"),
  "mime" text NOT NULL,
  "data_base64" text NOT NULL,
  "bytes" integer NOT NULL,
  "created_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "photos_patient_idx" ON "zone_a"."photos" ("patient_id", "created_at");
