CREATE TABLE "director_settings" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"user_id" uuid,
	"applied_password_hash" text NOT NULL,
	"applied_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "director_settings_single_row" CHECK ("director_settings"."id" = 1)
);
--> statement-breakpoint
ALTER TABLE "director_settings" ADD CONSTRAINT "director_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;