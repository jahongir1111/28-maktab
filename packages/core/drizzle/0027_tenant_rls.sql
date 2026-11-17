-- Tenant isolation at the database level (docs/MULTI_SCHOOL.md): the application runs its queries as
-- role m28_app (no BYPASSRLS) with app.school_id set per connection; each school's rows are invisible
-- and unwritable from another school. Creating the role needs CREATEROLE (or a superuser): without it the
-- migration still succeeds, the platform stays in single-school mode and monitoring says so.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'm28_app') THEN
    BEGIN
      CREATE ROLE m28_app NOLOGIN;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'm28_app: rol yaratilmadi (huquq yetmaydi) — bitta maktab rejimi';
    END;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'm28_app') THEN
    BEGIN
      EXECUTE format('GRANT m28_app TO %I', current_user);
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'm28_app: % rolga a''zo qilinmadi', current_user;
    END;
    GRANT USAGE ON SCHEMA public TO m28_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO m28_app;
    GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO m28_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO m28_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO m28_app;
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "users_tenant" ON "users" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "audit_logs_tenant" ON "audit_logs" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "classes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "classes_tenant" ON "classes" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "lesson_times" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "lesson_times_tenant" ON "lesson_times" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "subjects" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "subjects_tenant" ON "subjects" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "student_profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "student_profiles_tenant" ON "student_profiles" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "class_groups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "class_groups_tenant" ON "class_groups" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "class_group_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "class_group_members_tenant" ON "class_group_members" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "teaching_assignments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "teaching_assignments_tenant" ON "teaching_assignments" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "parent_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "parent_links_tenant" ON "parent_links" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "parent_link_codes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "parent_link_codes_tenant" ON "parent_link_codes" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "schedule_entries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "schedule_entries_tenant" ON "schedule_entries" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "homework" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "homework_tenant" ON "homework" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "grades" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "grades_tenant" ON "grades" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "attendance" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "attendance_tenant" ON "attendance" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "announcements" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "announcements_tenant" ON "announcements" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "notifications_tenant" ON "notifications" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "telegram_accounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "telegram_accounts_tenant" ON "telegram_accounts" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "telegram_link_codes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "telegram_link_codes_tenant" ON "telegram_link_codes" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "school_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "school_settings_tenant" ON "school_settings" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "ai_conversations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_conversations_tenant" ON "ai_conversations" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "ai_messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_messages_tenant" ON "ai_messages" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "ai_usage" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_usage_tenant" ON "ai_usage" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "topics" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "topics_tenant" ON "topics" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "files" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "files_tenant" ON "files" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "topic_materials" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "topic_materials_tenant" ON "topic_materials" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "homework_submissions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "homework_submissions_tenant" ON "homework_submissions" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "submission_files" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "submission_files_tenant" ON "submission_files" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "certificates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "certificates_tenant" ON "certificates" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "import_jobs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "import_jobs_tenant" ON "import_jobs" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "ai_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_requests_tenant" ON "ai_requests" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "ai_jobs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_jobs_tenant" ON "ai_jobs" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "phone_verifications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "phone_verifications_tenant" ON "phone_verifications" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "payments_tenant" ON "payments" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "subscriptions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "subscriptions_tenant" ON "subscriptions" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "premium_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "premium_events_tenant" ON "premium_events" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "location_consents" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "location_consents_tenant" ON "location_consents" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "location_positions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "location_positions_tenant" ON "location_positions" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "exams" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "exams_tenant" ON "exams" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "exam_questions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "exam_questions_tenant" ON "exam_questions" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "exam_attempts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "exam_attempts_tenant" ON "exam_attempts" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "library_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "library_items_tenant" ON "library_items" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "payment_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "payment_requests_tenant" ON "payment_requests" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "premium_bot_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "premium_bot_links_tenant" ON "premium_bot_links" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "parent_link_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "parent_link_requests_tenant" ON "parent_link_requests" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "online_lessons" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "online_lessons_tenant" ON "online_lessons" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "online_lesson_materials" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "online_lesson_materials_tenant" ON "online_lesson_materials" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "notification_preferences" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "notification_preferences_tenant" ON "notification_preferences" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "telegram_identities" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "telegram_identities_tenant" ON "telegram_identities" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "telegram_verifications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "telegram_verifications_tenant" ON "telegram_verifications" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
-- Platform tables: a school sees only its own row of «schools»; applications and the owner's settings only in platform mode.
ALTER TABLE "schools" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "schools_own_row" ON "schools" FOR SELECT USING ("id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "school_applications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "platform_owner" ENABLE ROW LEVEL SECURITY;
