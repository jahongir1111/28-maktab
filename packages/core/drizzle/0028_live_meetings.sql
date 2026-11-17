CREATE TYPE "public"."live_kind" AS ENUM('lesson', 'meeting');--> statement-breakpoint
CREATE TYPE "public"."live_recording_status" AS ENUM('recording', 'processing', 'ready', 'failed', 'deleted');--> statement-breakpoint
CREATE TYPE "public"."meeting_rsvp" AS ENUM('pending', 'going', 'busy');--> statement-breakpoint
CREATE TYPE "public"."parent_meeting_status" AS ENUM('scheduled', 'live', 'ended', 'cancelled');--> statement-breakpoint
ALTER TYPE "public"."file_kind" ADD VALUE 'live_recording';--> statement-breakpoint
ALTER TYPE "public"."location_source" ADD VALUE 'web';--> statement-breakpoint
CREATE TABLE "live_attendance" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"kind" "live_kind" NOT NULL,
	"ref_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"first_joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seconds" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "live_attendance_kind_ref_id_user_id_pk" PRIMARY KEY("kind","ref_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "live_recordings" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "live_kind" NOT NULL,
	"ref_id" uuid NOT NULL,
	"status" "live_recording_status" DEFAULT 'recording' NOT NULL,
	"created_by" uuid,
	"mime" text NOT NULL,
	"chunks" integer DEFAULT 0 NOT NULL,
	"bytes" bigint DEFAULT 0 NOT NULL,
	"file_id" uuid,
	"sd_file_id" uuid,
	"duration_sec" integer,
	"width" smallint,
	"height" smallint,
	"notice" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"retain_until" timestamp with time zone,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "location_shares" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"student_id" uuid PRIMARY KEY NOT NULL,
	"source" "location_source" NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"until" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "online_lesson_audiences" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"lesson_id" uuid NOT NULL,
	"assignment_id" uuid NOT NULL,
	CONSTRAINT "online_lesson_audiences_lesson_id_assignment_id_pk" PRIMARY KEY("lesson_id","assignment_id")
);
--> statement-breakpoint
CREATE TABLE "parent_meeting_invites" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"meeting_id" uuid NOT NULL,
	"parent_id" uuid NOT NULL,
	"rsvp" "meeting_rsvp" DEFAULT 'pending' NOT NULL,
	"rsvp_at" timestamp with time zone,
	"recording_consent_at" timestamp with time zone,
	"recording_sent_at" timestamp with time zone,
	"last_reminder_at" timestamp with time zone,
	"reminders_sent" smallint DEFAULT 0 NOT NULL,
	"recording_viewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "parent_meeting_invites_meeting_id_parent_id_pk" PRIMARY KEY("meeting_id","parent_id")
);
--> statement-breakpoint
CREATE TABLE "parent_meetings" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"class_id" uuid NOT NULL,
	"host_id" uuid,
	"topic" text NOT NULL,
	"agenda" text,
	"starts_at" timestamp with time zone NOT NULL,
	"duration_min" smallint DEFAULT 45 NOT NULL,
	"status" "parent_meeting_status" DEFAULT 'scheduled' NOT NULL,
	"recording_planned" boolean DEFAULT false NOT NULL,
	"live_started_at" timestamp with time zone,
	"live_ended_at" timestamp with time zone,
	"cancel_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "parent_meetings_duration_chk" CHECK ("parent_meetings"."duration_min" between 15 and 240)
);
--> statement-breakpoint
CREATE TABLE "recording_views" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recording_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"quality" text DEFAULT 'hq' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"watched_sec" integer DEFAULT 0 NOT NULL,
	"max_position_sec" integer DEFAULT 0 NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "online_lessons" ADD COLUMN "live_mode" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "online_lessons" ADD COLUMN "live_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "online_lessons" ADD COLUMN "live_ended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "school_settings" ADD COLUMN "lesson_recording_days" smallint DEFAULT 90 NOT NULL;--> statement-breakpoint
ALTER TABLE "school_settings" ADD COLUMN "meeting_recording_days" smallint DEFAULT 60 NOT NULL;--> statement-breakpoint
ALTER TABLE "live_attendance" ADD CONSTRAINT "live_attendance_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_attendance" ADD CONSTRAINT "live_attendance_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_recordings" ADD CONSTRAINT "live_recordings_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_recordings" ADD CONSTRAINT "live_recordings_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_recordings" ADD CONSTRAINT "live_recordings_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_recordings" ADD CONSTRAINT "live_recordings_sd_file_id_files_id_fk" FOREIGN KEY ("sd_file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_shares" ADD CONSTRAINT "location_shares_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_shares" ADD CONSTRAINT "location_shares_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_lesson_audiences" ADD CONSTRAINT "online_lesson_audiences_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_lesson_audiences" ADD CONSTRAINT "online_lesson_audiences_lesson_id_online_lessons_id_fk" FOREIGN KEY ("lesson_id") REFERENCES "public"."online_lessons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_lesson_audiences" ADD CONSTRAINT "online_lesson_audiences_assignment_id_teaching_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."teaching_assignments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parent_meeting_invites" ADD CONSTRAINT "parent_meeting_invites_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parent_meeting_invites" ADD CONSTRAINT "parent_meeting_invites_meeting_id_parent_meetings_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."parent_meetings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parent_meeting_invites" ADD CONSTRAINT "parent_meeting_invites_parent_id_users_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parent_meetings" ADD CONSTRAINT "parent_meetings_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parent_meetings" ADD CONSTRAINT "parent_meetings_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parent_meetings" ADD CONSTRAINT "parent_meetings_host_id_users_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recording_views" ADD CONSTRAINT "recording_views_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recording_views" ADD CONSTRAINT "recording_views_recording_id_live_recordings_id_fk" FOREIGN KEY ("recording_id") REFERENCES "public"."live_recordings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recording_views" ADD CONSTRAINT "recording_views_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "live_recordings_ref_idx" ON "live_recordings" USING btree ("kind","ref_id");--> statement-breakpoint
CREATE INDEX "live_recordings_status_idx" ON "live_recordings" USING btree ("status");--> statement-breakpoint
CREATE INDEX "live_recordings_retain_idx" ON "live_recordings" USING btree ("retain_until");--> statement-breakpoint
CREATE UNIQUE INDEX "live_recordings_open_uq" ON "live_recordings" USING btree ("kind","ref_id") WHERE "live_recordings"."status" = 'recording';--> statement-breakpoint
CREATE INDEX "online_lesson_audiences_assignment_idx" ON "online_lesson_audiences" USING btree ("assignment_id");--> statement-breakpoint
CREATE INDEX "parent_meeting_invites_parent_idx" ON "parent_meeting_invites" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "parent_meetings_class_idx" ON "parent_meetings" USING btree ("class_id","starts_at");--> statement-breakpoint
CREATE INDEX "parent_meetings_starts_idx" ON "parent_meetings" USING btree ("starts_at");--> statement-breakpoint
CREATE INDEX "recording_views_recording_idx" ON "recording_views" USING btree ("recording_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "subscriptions_trial_uq" ON "subscriptions" USING btree ("user_id") WHERE "subscriptions"."source" = 'trial';--> statement-breakpoint
ALTER TABLE "online_lessons" ADD CONSTRAINT "online_lessons_live_mode_chk" CHECK ("online_lessons"."live_mode" in ('none', 'platform'));--> statement-breakpoint
ALTER TABLE "school_settings" ADD CONSTRAINT "school_settings_recording_days_chk" CHECK ("school_settings"."lesson_recording_days" between 1 and 365 and "school_settings"."meeting_recording_days" between 1 and 365);--> statement-breakpoint
-- New school tables: the same row level security as 0027 (each school sees and writes only its rows).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'm28_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "online_lesson_audiences", "parent_meetings", "parent_meeting_invites", "live_attendance", "live_recordings", "recording_views", "location_shares" TO m28_app;
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "online_lesson_audiences" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "online_lesson_audiences_tenant" ON "online_lesson_audiences" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "parent_meetings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "parent_meetings_tenant" ON "parent_meetings" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "parent_meeting_invites" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "parent_meeting_invites_tenant" ON "parent_meeting_invites" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "live_attendance" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "live_attendance_tenant" ON "live_attendance" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "live_recordings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "live_recordings_tenant" ON "live_recordings" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "recording_views" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "recording_views_tenant" ON "recording_views" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "location_shares" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "location_shares_tenant" ON "location_shares" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);
