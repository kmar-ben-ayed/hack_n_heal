ALTER TABLE "core"."patients" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "core"."patients" ADD COLUMN "password_hash" text;--> statement-breakpoint
ALTER TABLE "core"."patients" ADD CONSTRAINT "patients_email_unique" UNIQUE("email");