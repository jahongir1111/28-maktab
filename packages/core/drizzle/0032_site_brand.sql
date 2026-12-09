ALTER TABLE "school_settings" ALTER COLUMN "name" SET DEFAULT '28-Global maktab';--> statement-breakpoint
ALTER TABLE "school_settings" ADD COLUMN "logo_key" text;--> statement-breakpoint
ALTER TABLE "school_settings" ADD COLUMN "logo_mime" text;--> statement-breakpoint
ALTER TABLE "school_settings" ADD COLUMN "logo_updated_at" timestamp with time zone;--> statement-breakpoint
-- The site was renamed «28-Global maktab» (2026-11-19). Only a school still on the old default name changes; a name the
-- administrator typed stays as it is (they can always change it in «Maktab va sozlamalar»).
UPDATE "school_settings" SET "name" = '28-Global maktab' WHERE "name" = '28-MAKTAB';--> statement-breakpoint
UPDATE "schools" SET "name" = '28-Global maktab' WHERE "name" = '28-MAKTAB';
