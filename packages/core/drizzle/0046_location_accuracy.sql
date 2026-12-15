ALTER TABLE "location_shares" ADD COLUMN "gps_state" text;--> statement-breakpoint
ALTER TABLE "location_shares" ADD COLUMN "gps_state_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "location_shares" ADD COLUMN "last_contact_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "location_shares" ADD CONSTRAINT "location_shares_gps_state_chk" CHECK ("location_shares"."gps_state" is null or "location_shares"."gps_state" in ('on', 'off', 'denied', 'unavailable'));