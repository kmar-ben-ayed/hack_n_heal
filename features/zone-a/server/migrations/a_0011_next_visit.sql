CREATE TABLE IF NOT EXISTS "zone_a"."next_visits" (
  "patient_id" uuid PRIMARY KEY REFERENCES "core"."patients"("id"),
  "next_visit_at" timestamp (3) with time zone NOT NULL,
  "updated_at" timestamp (3) with time zone NOT NULL
);
