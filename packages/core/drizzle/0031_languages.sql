ALTER TABLE "school_settings" ADD COLUMN "languages" text[] DEFAULT ARRAY['uz-Latn']::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "language" text;--> statement-breakpoint
ALTER TABLE "school_settings" ADD CONSTRAINT "school_settings_languages_chk" CHECK ('uz-Latn' = any("school_settings"."languages") and "school_settings"."languages" <@ ARRAY['uz-Latn', 'uz-Cyrl', 'ru', 'en']::text[]);--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_language_chk" CHECK ("users"."language" is null or "users"."language" in ('uz-Latn', 'uz-Cyrl', 'ru', 'en'));