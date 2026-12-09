-- Additive: new columns and one table. The status check of location_zone_exits is only widened
-- (one more allowed value, 'uncertain') — every existing row still satisfies it; no data is changed.
CREATE TABLE "device_battery_snapshots" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"student_id" uuid PRIMARY KEY NOT NULL,
	"level_pct" smallint NOT NULL,
	"charging" boolean,
	"source" text NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "device_battery_level_chk" CHECK ("device_battery_snapshots"."level_pct" between 0 and 100),
	CONSTRAINT "device_battery_source_chk" CHECK ("device_battery_snapshots"."source" in ('app', 'web'))
);
--> statement-breakpoint
ALTER TABLE "location_zone_exits" DROP CONSTRAINT "location_zone_exits_status_chk";--> statement-breakpoint
ALTER TABLE "location_positions" ADD COLUMN "zone_outside_count" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "location_shares" ADD COLUMN "paused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "location_shares" ADD COLUMN "paused_by" uuid;--> statement-breakpoint
ALTER TABLE "location_shares" ADD COLUMN "silent_notified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "location_zone_exits" ADD COLUMN "class_id" uuid;--> statement-breakpoint
ALTER TABLE "location_zone_exits" ADD COLUMN "teacher_id" uuid;--> statement-breakpoint
ALTER TABLE "location_zone_exits" ADD COLUMN "confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "location_zone_exits" ADD COLUMN "exit_lat" double precision;--> statement-breakpoint
ALTER TABLE "location_zone_exits" ADD COLUMN "exit_lng" double precision;--> statement-breakpoint
ALTER TABLE "location_zone_exits" ADD COLUMN "exit_accuracy_m" real;--> statement-breakpoint
ALTER TABLE "location_zone_exits" ADD COLUMN "parents_notified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "device_battery_snapshots" ADD CONSTRAINT "device_battery_snapshots_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_battery_snapshots" ADD CONSTRAINT "device_battery_snapshots_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_shares" ADD CONSTRAINT "location_shares_paused_by_users_id_fk" FOREIGN KEY ("paused_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_zone_exits" ADD CONSTRAINT "location_zone_exits_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_zone_exits" ADD CONSTRAINT "location_zone_exits_teacher_id_users_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "location_zone_exits_teacher_idx" ON "location_zone_exits" USING btree ("teacher_id","exited_at");--> statement-breakpoint
ALTER TABLE "location_zone_exits" ADD CONSTRAINT "location_zone_exits_status_chk" CHECK ("location_zone_exits"."status" in ('uncertain', 'pending', 'allowed', 'denied', 'returned'));--> statement-breakpoint
-- Battery readings: the same row level security as 0027 (each school sees and writes only its rows).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'm28_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "device_battery_snapshots" TO m28_app;
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "device_battery_snapshots" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "device_battery_snapshots_tenant" ON "device_battery_snapshots" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);
