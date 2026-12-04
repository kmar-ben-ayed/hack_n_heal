-- Meal photos, kept out of the append-only journal so they can be deleted (right to erasure, law 2004-63).
CREATE TABLE IF NOT EXISTS "zone_c"."meal_photos" (
  "id" uuid PRIMARY KEY,
  "patient_id" uuid NOT NULL REFERENCES "core"."patients"("id"),
  "mime" text NOT NULL,
  "data_base64" text NOT NULL,
  "bytes" integer NOT NULL,
  "created_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "meal_photos_patient_idx" ON "zone_c"."meal_photos" ("patient_id", "created_at");
