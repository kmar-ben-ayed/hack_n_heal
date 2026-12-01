CREATE TABLE "core"."activation_codes" (
	"code" text PRIMARY KEY NOT NULL,
	"patient_id" uuid NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"used_at" timestamp (3) with time zone
);
--> statement-breakpoint
ALTER TABLE "core"."activation_codes" ADD CONSTRAINT "activation_codes_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "core"."patients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activation_codes_patient_idx" ON "core"."activation_codes" USING btree ("patient_id");