CREATE TABLE "location_zone_exits" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"exited_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"answered_by" uuid,
	"answered_at" timestamp with time zone,
	"returned_at" timestamp with time zone,
	CONSTRAINT "location_zone_exits_status_chk" CHECK ("location_zone_exits"."status" in ('pending', 'allowed', 'denied', 'returned'))
);
--> statement-breakpoint
ALTER TABLE "location_positions" ADD COLUMN "zone_inside" boolean;--> statement-breakpoint
ALTER TABLE "location_shares" ADD COLUMN "persistent" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "school_settings" ADD COLUMN "zone_lat" double precision;--> statement-breakpoint
ALTER TABLE "school_settings" ADD COLUMN "zone_lng" double precision;--> statement-breakpoint
ALTER TABLE "school_settings" ADD COLUMN "zone_radius_m" smallint;--> statement-breakpoint
ALTER TABLE "school_settings" ADD COLUMN "zone_from_min" smallint DEFAULT 480 NOT NULL;--> statement-breakpoint
ALTER TABLE "school_settings" ADD COLUMN "zone_to_min" smallint DEFAULT 900 NOT NULL;--> statement-breakpoint
ALTER TABLE "school_settings" ADD COLUMN "zone_days" smallint DEFAULT 63 NOT NULL;--> statement-breakpoint
ALTER TABLE "location_zone_exits" ADD CONSTRAINT "location_zone_exits_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_zone_exits" ADD CONSTRAINT "location_zone_exits_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_zone_exits" ADD CONSTRAINT "location_zone_exits_answered_by_users_id_fk" FOREIGN KEY ("answered_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "location_zone_exits_student_idx" ON "location_zone_exits" USING btree ("student_id","exited_at");--> statement-breakpoint
ALTER TABLE "school_settings" ADD CONSTRAINT "school_settings_zone_chk" CHECK ((("school_settings"."zone_lat" is null and "school_settings"."zone_lng" is null and "school_settings"."zone_radius_m" is null) or ("school_settings"."zone_lat" between -90 and 90 and "school_settings"."zone_lng" between -180 and 180 and "school_settings"."zone_radius_m" between 50 and 5000)) and "school_settings"."zone_from_min" between 0 and 1439 and "school_settings"."zone_to_min" between 1 and 1440 and "school_settings"."zone_from_min" < "school_settings"."zone_to_min" and "school_settings"."zone_days" between 1 and 127);--> statement-breakpoint
-- School area exits: the same row level security as 0027 (each school sees and writes only its rows).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'm28_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "location_zone_exits" TO m28_app;
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "location_zone_exits" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "location_zone_exits_tenant" ON "location_zone_exits" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);
