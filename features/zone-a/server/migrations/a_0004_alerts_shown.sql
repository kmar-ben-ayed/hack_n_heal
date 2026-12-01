ALTER TABLE "zone_a"."alerts" ADD COLUMN IF NOT EXISTS "shown_to_patient" boolean NOT NULL DEFAULT false;
