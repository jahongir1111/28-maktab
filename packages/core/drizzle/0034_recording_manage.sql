CREATE TABLE "live_recording_audiences" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"recording_id" uuid NOT NULL,
	"assignment_id" uuid NOT NULL,
	CONSTRAINT "live_recording_audiences_recording_id_assignment_id_pk" PRIMARY KEY("recording_id","assignment_id")
);
--> statement-breakpoint
ALTER TABLE "live_recordings" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "live_recordings" ADD COLUMN "essential" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "live_recording_audiences" ADD CONSTRAINT "live_recording_audiences_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_recording_audiences" ADD CONSTRAINT "live_recording_audiences_recording_id_live_recordings_id_fk" FOREIGN KEY ("recording_id") REFERENCES "public"."live_recordings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_recording_audiences" ADD CONSTRAINT "live_recording_audiences_assignment_id_teaching_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."teaching_assignments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "live_recording_audiences_assignment_idx" ON "live_recording_audiences" USING btree ("assignment_id");--> statement-breakpoint
ALTER TABLE "live_recordings" ADD CONSTRAINT "live_recordings_title_chk" CHECK ("live_recordings"."title" is null or char_length("live_recordings"."title") between 1 and 120);--> statement-breakpoint
-- The new school table: the same row level security as 0027.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'm28_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "live_recording_audiences" TO m28_app;
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "live_recording_audiences" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "live_recording_audiences_tenant" ON "live_recording_audiences" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);
