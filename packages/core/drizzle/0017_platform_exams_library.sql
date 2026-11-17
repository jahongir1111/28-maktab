CREATE TYPE "public"."exam_attempt_status" AS ENUM('in_progress', 'submitted', 'graded');--> statement-breakpoint
CREATE TYPE "public"."exam_question_type" AS ENUM('single', 'multiple', 'true_false', 'short');--> statement-breakpoint
CREATE TYPE "public"."exam_status" AS ENUM('draft', 'published', 'closed');--> statement-breakpoint
CREATE TYPE "public"."grade_kind" AS ENUM('lesson', 'term', 'semester', 'year');--> statement-breakpoint
CREATE TYPE "public"."library_kind" AS ENUM('book', 'textbook', 'guide', 'file');--> statement-breakpoint
CREATE TYPE "public"."school_application_status" AS ENUM('pending', 'under_review', 'approved', 'rejected');--> statement-breakpoint
ALTER TYPE "public"."attendance_status" ADD VALUE 'left_early';--> statement-breakpoint
ALTER TYPE "public"."file_kind" ADD VALUE 'library';--> statement-breakpoint
ALTER TYPE "public"."user_role" ADD VALUE 'super_admin';--> statement-breakpoint
CREATE TABLE "exam_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exam_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"attempt_no" smallint NOT NULL,
	"status" "exam_attempt_status" DEFAULT 'in_progress' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deadline_at" timestamp with time zone,
	"submitted_at" timestamp with time zone,
	"answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"points" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"score" real,
	"max_score" real DEFAULT 0 NOT NULL,
	"pending_manual" smallint DEFAULT 0 NOT NULL,
	"graded_by" uuid,
	"graded_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "exam_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exam_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"type" "exam_question_type" NOT NULL,
	"text" text NOT NULL,
	"options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"correct" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"points" smallint DEFAULT 1 NOT NULL,
	CONSTRAINT "exam_questions_points_chk" CHECK ("exam_questions"."points" between 1 and 100)
);
--> statement-breakpoint
CREATE TABLE "exams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assignment_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"status" "exam_status" DEFAULT 'draft' NOT NULL,
	"time_limit_min" smallint,
	"max_attempts" smallint DEFAULT 1 NOT NULL,
	"opens_at" timestamp with time zone,
	"closes_at" timestamp with time zone,
	"show_answers" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exams_time_chk" CHECK ("exams"."time_limit_min" is null or "exams"."time_limit_min" between 1 and 300),
	CONSTRAINT "exams_attempts_chk" CHECK ("exams"."max_attempts" between 1 and 10),
	CONSTRAINT "exams_window_chk" CHECK ("exams"."opens_at" is null or "exams"."closes_at" is null or "exams"."opens_at" < "exams"."closes_at")
);
--> statement-breakpoint
CREATE TABLE "library_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"author" text,
	"description" text,
	"kind" "library_kind" NOT NULL,
	"subject_id" uuid,
	"grade_level" smallint,
	"audience" text DEFAULT 'all' NOT NULL,
	"class_id" uuid,
	"file_id" uuid,
	"url" text,
	"downloads" integer DEFAULT 0 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "library_audience_chk" CHECK ("library_items"."audience" in ('all', 'students', 'teachers', 'class')),
	CONSTRAINT "library_class_chk" CHECK (("library_items"."audience" = 'class') = ("library_items"."class_id" is not null)),
	CONSTRAINT "library_grade_chk" CHECK ("library_items"."grade_level" is null or "library_items"."grade_level" between 1 and 11),
	CONSTRAINT "library_source_chk" CHECK ("library_items"."file_id" is not null or "library_items"."url" is not null)
);
--> statement-breakpoint
CREATE TABLE "platform_owner" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"user_id" uuid,
	"applied_password_hash" text NOT NULL,
	"applied_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_owner_single_row" CHECK ("platform_owner"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "school_applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" integer GENERATED ALWAYS AS IDENTITY (sequence name "school_applications_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 101 CACHE 1),
	"school_name" text NOT NULL,
	"region" text NOT NULL,
	"district" text,
	"address" text,
	"contact_name" text NOT NULL,
	"contact_phone" text NOT NULL,
	"contact_email" text,
	"students_count" integer,
	"message" text,
	"status" "school_application_status" DEFAULT 'pending' NOT NULL,
	"review_note" text,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "attendance" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "grades" ADD COLUMN "kind" "grade_kind" DEFAULT 'lesson' NOT NULL;--> statement-breakpoint
ALTER TABLE "grades" ADD COLUMN "term" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "exam_attempts" ADD CONSTRAINT "exam_attempts_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_attempts" ADD CONSTRAINT "exam_attempts_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_attempts" ADD CONSTRAINT "exam_attempts_graded_by_users_id_fk" FOREIGN KEY ("graded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_questions" ADD CONSTRAINT "exam_questions_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exams" ADD CONSTRAINT "exams_assignment_id_teaching_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."teaching_assignments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exams" ADD CONSTRAINT "exams_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_items" ADD CONSTRAINT "library_items_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_items" ADD CONSTRAINT "library_items_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_items" ADD CONSTRAINT "library_items_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_items" ADD CONSTRAINT "library_items_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_owner" ADD CONSTRAINT "platform_owner_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "school_applications" ADD CONSTRAINT "school_applications_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "exam_attempts_no_uq" ON "exam_attempts" USING btree ("exam_id","student_id","attempt_no");--> statement-breakpoint
CREATE INDEX "exam_attempts_student_idx" ON "exam_attempts" USING btree ("student_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "exam_questions_pos_uq" ON "exam_questions" USING btree ("exam_id","position");--> statement-breakpoint
CREATE INDEX "exams_assignment_idx" ON "exams" USING btree ("assignment_id","created_at");--> statement-breakpoint
CREATE INDEX "library_subject_idx" ON "library_items" USING btree ("subject_id");--> statement-breakpoint
CREATE INDEX "library_created_idx" ON "library_items" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "school_applications_number_uq" ON "school_applications" USING btree ("number");--> statement-breakpoint
CREATE INDEX "school_applications_status_idx" ON "school_applications" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "grades_final_uq" ON "grades" USING btree ("student_id","assignment_id","kind","term") WHERE "grades"."kind" <> 'lesson';--> statement-breakpoint
ALTER TABLE "grades" ADD CONSTRAINT "grades_term_chk" CHECK (("grades"."kind" = 'lesson' and "grades"."term" = 0) or ("grades"."kind" = 'term' and "grades"."term" between 1 and 4) or ("grades"."kind" = 'semester' and "grades"."term" between 1 and 2) or ("grades"."kind" = 'year' and "grades"."term" = 0));