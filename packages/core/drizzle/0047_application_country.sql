ALTER TABLE "school_applications" ADD COLUMN "country_code" text;--> statement-breakpoint
ALTER TABLE "school_applications" ADD CONSTRAINT "school_applications_country_code_chk" CHECK ("school_applications"."country_code" is null or "school_applications"."country_code" ~ '^[A-Z]{2}$');--> statement-breakpoint
-- Earlier applications were all written with «O‘zbekiston» as the default country: give them its code (only those).
UPDATE "school_applications" SET "country_code" = 'UZ' WHERE "country_code" IS NULL AND lower(replace(replace(replace("country", '‘', ''), '''', ''), 'ʻ', '')) IN ('ozbekiston', 'uzbekistan', 'узбекистан', 'ўзбекистон');
