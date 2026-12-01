CREATE SCHEMA IF NOT EXISTS "core";
--> statement-breakpoint
CREATE TABLE "core"."doctors" (
	"id" uuid PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."journal_entries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"patient_id" uuid NOT NULL,
	"zone" text NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"submitted_at" timestamp (3) with time zone NOT NULL,
	"recorded_at" timestamp (3) with time zone NOT NULL,
	"occurred_at" timestamp (3) with time zone,
	"source" text NOT NULL,
	"input_mode" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."patient_modules" (
	"patient_id" uuid NOT NULL,
	"module_id" text NOT NULL,
	"enabled_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "patient_modules_patient_id_module_id_pk" PRIMARY KEY("patient_id","module_id")
);
--> statement-breakpoint
CREATE TABLE "core"."patients" (
	"id" uuid PRIMARY KEY NOT NULL,
	"doctor_id" uuid NOT NULL,
	"display_name" text NOT NULL,
	"age_band" text NOT NULL,
	"locale" text NOT NULL,
	"profiles" text[] NOT NULL,
	"simulated" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "core"."journal_entries" ADD CONSTRAINT "journal_entries_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "core"."patients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."patient_modules" ADD CONSTRAINT "patient_modules_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "core"."patients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."patients" ADD CONSTRAINT "patients_doctor_id_doctors_id_fk" FOREIGN KEY ("doctor_id") REFERENCES "core"."doctors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "journal_patient_submitted_idx" ON "core"."journal_entries" USING btree ("patient_id","submitted_at");--> statement-breakpoint
CREATE INDEX "journal_type_idx" ON "core"."journal_entries" USING btree ("type");