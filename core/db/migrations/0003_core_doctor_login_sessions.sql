CREATE TABLE "core"."sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"role" text NOT NULL,
	"subject_id" uuid NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "core"."doctors" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "core"."doctors" ADD COLUMN "password_hash" text;--> statement-breakpoint
CREATE INDEX "sessions_subject_idx" ON "core"."sessions" USING btree ("subject_id");--> statement-breakpoint
ALTER TABLE "core"."doctors" ADD CONSTRAINT "doctors_email_unique" UNIQUE("email");