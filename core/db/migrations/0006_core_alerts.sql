CREATE TABLE "core"."alerts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"patient_id" uuid NOT NULL,
	"zone" text NOT NULL,
	"rule_id" text NOT NULL,
	"level" integer NOT NULL,
	"message_key" text NOT NULL,
	"excerpt" text,
	"source_entry_ids" uuid[] NOT NULL,
	"dedupe_key" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"seen_at" timestamp (3) with time zone,
	"seen_by" uuid
);
--> statement-breakpoint
ALTER TABLE "core"."alerts" ADD CONSTRAINT "alerts_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "core"."patients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."alerts" ADD CONSTRAINT "alerts_seen_by_doctors_id_fk" FOREIGN KEY ("seen_by") REFERENCES "core"."doctors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "alerts_event_idx" ON "core"."alerts" USING btree ("patient_id","zone","rule_id","dedupe_key");--> statement-breakpoint
CREATE INDEX "alerts_patient_idx" ON "core"."alerts" USING btree ("patient_id","created_at");