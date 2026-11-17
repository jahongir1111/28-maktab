CREATE TYPE "public"."school_status" AS ENUM('pending', 'under_review', 'approved', 'active', 'suspended', 'rejected');--> statement-breakpoint
CREATE TABLE "schools" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"region" text,
	"district" text,
	"address" text,
	"contact_name" text,
	"contact_phone" text,
	"contact_email" text,
	"status" "school_status" DEFAULT 'pending' NOT NULL,
	"status_reason" text,
	"application_id" uuid,
	"activated_at" timestamp with time zone,
	"suspended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "schools" ("id", "name", "status", "activated_at") VALUES ('00000000-0000-4000-8000-000000000028', coalesce((SELECT "name" FROM "school_settings" ORDER BY "id" LIMIT 1), '28-MAKTAB'), 'active', now()) ON CONFLICT DO NOTHING;--> statement-breakpoint
SELECT set_config('app.school_id', '00000000-0000-4000-8000-000000000028', false);--> statement-breakpoint
ALTER TABLE "school_settings" DROP CONSTRAINT "school_settings_singleton_chk";--> statement-breakpoint
DROP INDEX "classes_name_uq";--> statement-breakpoint
DROP INDEX "subjects_name_uq";--> statement-breakpoint
ALTER TABLE "lesson_times" DROP CONSTRAINT "lesson_times_shift_lesson_number_pk";--> statement-breakpoint
ALTER TABLE "school_settings" DROP CONSTRAINT "school_settings_pkey";--> statement-breakpoint
ALTER TABLE "ai_conversations" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_jobs" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_messages" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_requests" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "announcements" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "attendance" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid;--> statement-breakpoint
ALTER TABLE "certificates" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "class_group_members" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "class_groups" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "classes" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "exam_attempts" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "exam_questions" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "files" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "grades" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "homework" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "homework_submissions" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "import_jobs" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "lesson_times" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "library_items" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "location_consents" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "location_positions" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid;--> statement-breakpoint
ALTER TABLE "online_lesson_materials" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "online_lessons" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "parent_link_codes" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "parent_link_requests" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "parent_links" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_requests" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "phone_verifications" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "premium_bot_links" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "premium_events" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "schedule_entries" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "school_applications" ADD COLUMN "school_id" uuid;--> statement-breakpoint
ALTER TABLE "school_settings" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "student_profiles" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "subjects" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "submission_files" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "teaching_assignments" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "telegram_accounts" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid;--> statement-breakpoint
ALTER TABLE "telegram_identities" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "telegram_link_codes" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid;--> statement-breakpoint
ALTER TABLE "telegram_verifications" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "topic_materials" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid;--> statement-breakpoint
ALTER TABLE "lesson_times" ADD CONSTRAINT "lesson_times_school_id_shift_lesson_number_pk" PRIMARY KEY("school_id","shift","lesson_number");--> statement-breakpoint
ALTER TABLE "school_settings" ADD CONSTRAINT "school_settings_school_id_pk" PRIMARY KEY("school_id");--> statement-breakpoint
CREATE INDEX "schools_status_idx" ON "schools" USING btree ("status");--> statement-breakpoint
ALTER TABLE "ai_conversations" ADD CONSTRAINT "ai_conversations_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_jobs" ADD CONSTRAINT "ai_jobs_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_messages" ADD CONSTRAINT "ai_messages_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_requests" ADD CONSTRAINT "ai_requests_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_group_members" ADD CONSTRAINT "class_group_members_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_groups" ADD CONSTRAINT "class_groups_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "classes" ADD CONSTRAINT "classes_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_attempts" ADD CONSTRAINT "exam_attempts_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_questions" ADD CONSTRAINT "exam_questions_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exams" ADD CONSTRAINT "exams_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grades" ADD CONSTRAINT "grades_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "homework" ADD CONSTRAINT "homework_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "homework_submissions" ADD CONSTRAINT "homework_submissions_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_times" ADD CONSTRAINT "lesson_times_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_items" ADD CONSTRAINT "library_items_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_consents" ADD CONSTRAINT "location_consents_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_positions" ADD CONSTRAINT "location_positions_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_lesson_materials" ADD CONSTRAINT "online_lesson_materials_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_lessons" ADD CONSTRAINT "online_lessons_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parent_link_codes" ADD CONSTRAINT "parent_link_codes_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parent_link_requests" ADD CONSTRAINT "parent_link_requests_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parent_links" ADD CONSTRAINT "parent_links_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_requests" ADD CONSTRAINT "payment_requests_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "phone_verifications" ADD CONSTRAINT "phone_verifications_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "premium_bot_links" ADD CONSTRAINT "premium_bot_links_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "premium_events" ADD CONSTRAINT "premium_events_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schedule_entries" ADD CONSTRAINT "schedule_entries_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "school_applications" ADD CONSTRAINT "school_applications_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "school_settings" ADD CONSTRAINT "school_settings_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_profiles" ADD CONSTRAINT "student_profiles_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subjects" ADD CONSTRAINT "subjects_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submission_files" ADD CONSTRAINT "submission_files_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teaching_assignments" ADD CONSTRAINT "teaching_assignments_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_accounts" ADD CONSTRAINT "telegram_accounts_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_identities" ADD CONSTRAINT "telegram_identities_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_link_codes" ADD CONSTRAINT "telegram_link_codes_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_verifications" ADD CONSTRAINT "telegram_verifications_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_materials" ADD CONSTRAINT "topic_materials_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topics" ADD CONSTRAINT "topics_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "classes_name_uq" ON "classes" USING btree ("school_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "subjects_name_uq" ON "subjects" USING btree ("school_id","name");--> statement-breakpoint
-- The platform owner (SUPER_ADMIN) and what is only theirs belong to no school.
UPDATE "notification_preferences" SET "school_id" = NULL WHERE "user_id" IN (SELECT "id" FROM "users" WHERE "role"::text = 'super_admin');--> statement-breakpoint
UPDATE "notifications" SET "school_id" = NULL WHERE "user_id" IN (SELECT "id" FROM "users" WHERE "role"::text = 'super_admin');--> statement-breakpoint
UPDATE "telegram_link_codes" SET "school_id" = NULL WHERE "user_id" IN (SELECT "id" FROM "users" WHERE "role"::text = 'super_admin');--> statement-breakpoint
UPDATE "telegram_accounts" SET "school_id" = NULL WHERE "user_id" IN (SELECT "id" FROM "users" WHERE "role"::text = 'super_admin');--> statement-breakpoint
UPDATE "users" SET "school_id" = NULL WHERE "role"::text = 'super_admin';--> statement-breakpoint
CREATE INDEX "users_school_idx" ON "users" USING btree ("school_id");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_school_role_chk" CHECK (("users"."role"::text = 'super_admin') = ("users"."school_id" is null));--> statement-breakpoint
SELECT set_config('app.school_id', '', false);
