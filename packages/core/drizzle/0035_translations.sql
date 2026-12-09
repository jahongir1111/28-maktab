CREATE TABLE "translations" (
	"locale" text NOT NULL,
	"key" text NOT NULL,
	"text" text NOT NULL,
	"status" text NOT NULL,
	"source" text NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "translations_locale_key_pk" PRIMARY KEY("locale","key"),
	CONSTRAINT "translations_status_chk" CHECK ("translations"."status" in ('auto', 'reviewed')),
	CONSTRAINT "translations_text_chk" CHECK (char_length("translations"."text") between 1 and 2000),
	CONSTRAINT "translations_locale_chk" CHECK ("translations"."locale" ~ '^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?$')
);
--> statement-breakpoint
ALTER TABLE "school_settings" DROP CONSTRAINT "school_settings_languages_chk";--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT "users_language_chk";--> statement-breakpoint
ALTER TABLE "translations" ADD CONSTRAINT "translations_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "school_settings" ADD CONSTRAINT "school_settings_languages_chk" CHECK ('uz-Latn' = any("school_settings"."languages") and cardinality("school_settings"."languages") <= 50 and array_to_string("school_settings"."languages", ',') ~ '^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?(,[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?)*$');--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_language_chk" CHECK ("users"."language" is null or "users"."language" ~ '^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?$');--> statement-breakpoint
-- The language checks only got wider (every value allowed before is still allowed): no data changes.
-- translations is the platform's own table (no school_id, the same for every school): no row level security.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'm28_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "translations" TO m28_app;
  END IF;
END $$;
