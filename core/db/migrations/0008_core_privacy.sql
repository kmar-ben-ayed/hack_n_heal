CREATE TABLE "core"."access_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"patient_id" uuid NOT NULL,
	"doctor_id" uuid NOT NULL,
	"action" text NOT NULL,
	"at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."caregiver_access" (
	"id" uuid PRIMARY KEY NOT NULL,
	"patient_id" uuid NOT NULL,
	"name" text NOT NULL,
	"relation" text,
	"scopes" text[] NOT NULL,
	"code_hash" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"revoked_at" timestamp (3) with time zone,
	CONSTRAINT "caregiver_access_code_hash_unique" UNIQUE("code_hash")
);
--> statement-breakpoint
CREATE TABLE "core"."consents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"patient_id" uuid NOT NULL,
	"version" text NOT NULL,
	"accepted_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "core"."access_log" ADD CONSTRAINT "access_log_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "core"."patients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."access_log" ADD CONSTRAINT "access_log_doctor_id_doctors_id_fk" FOREIGN KEY ("doctor_id") REFERENCES "core"."doctors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."caregiver_access" ADD CONSTRAINT "caregiver_access_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "core"."patients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."consents" ADD CONSTRAINT "consents_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "core"."patients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "access_log_patient_idx" ON "core"."access_log" USING btree ("patient_id","at");--> statement-breakpoint
CREATE INDEX "caregiver_access_patient_idx" ON "core"."caregiver_access" USING btree ("patient_id");--> statement-breakpoint
CREATE UNIQUE INDEX "consents_patient_version_idx" ON "core"."consents" USING btree ("patient_id","version");