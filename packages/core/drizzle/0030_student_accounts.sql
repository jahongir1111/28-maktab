ALTER TABLE "school_settings" ADD COLUMN "login_style" text DEFAULT 'familiya.ism' NOT NULL;--> statement-breakpoint
ALTER TABLE "school_settings" ADD COLUMN "student_password_hash" text;--> statement-breakpoint
ALTER TABLE "school_settings" ADD COLUMN "student_password_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "school_settings" ADD CONSTRAINT "school_settings_login_style_chk" CHECK ("school_settings"."login_style" in ('familiya.ism', 'ism.familiya'));