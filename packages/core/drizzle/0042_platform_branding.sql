CREATE TABLE "platform_branding" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"name" text DEFAULT '28-Global Maktab' NOT NULL,
	"logo_key" text,
	"logo_mime" text,
	"logo_updated_at" timestamp with time zone,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_branding_single_row" CHECK ("platform_branding"."id" = 1)
);
--> statement-breakpoint
ALTER TABLE "platform_branding" ADD CONSTRAINT "platform_branding_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- The platform's own table (no school): the app reads it and only the platform owner writes it.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'm28_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "platform_branding" TO m28_app;
  END IF;
END $$;
--> statement-breakpoint
-- The platform's own school carried the site's default name («28-MAKTAB», later «28-Global maktab» — 0032): now
-- the main site's name lives in platform_branding, and the school's own name is «28-Maktab» until its
-- director renames it. A name its administration chose is kept as it is.
UPDATE "schools" SET "name" = '28-Maktab' WHERE "id" = '00000000-0000-4000-8000-000000000028' AND "name" IN ('28-MAKTAB', '28-Global maktab');--> statement-breakpoint
UPDATE "school_settings" SET "name" = '28-Maktab' WHERE "school_id" = '00000000-0000-4000-8000-000000000028' AND "name" IN ('28-MAKTAB', '28-Global maktab');
