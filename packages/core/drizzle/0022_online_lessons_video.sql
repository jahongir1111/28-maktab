ALTER TYPE "public"."file_kind" ADD VALUE 'lesson_video';--> statement-breakpoint
ALTER TYPE "public"."file_kind" ADD VALUE 'lesson_material';--> statement-breakpoint
CREATE TABLE "online_lesson_materials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lesson_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"title" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "files" DROP CONSTRAINT "files_mime_chk";--> statement-breakpoint
ALTER TABLE "online_lessons" ALTER COLUMN "meeting_url" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "link" text;--> statement-breakpoint
ALTER TABLE "online_lessons" ADD COLUMN "topic" text;--> statement-breakpoint
ALTER TABLE "online_lessons" ADD COLUMN "chapter" text;--> statement-breakpoint
ALTER TABLE "online_lessons" ADD COLUMN "video_url" text;--> statement-breakpoint
ALTER TABLE "online_lessons" ADD COLUMN "video_file_id" uuid;--> statement-breakpoint
ALTER TABLE "online_lessons" ADD COLUMN "notify_parents" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "online_lessons" ADD COLUMN "notified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "online_lesson_materials" ADD CONSTRAINT "online_lesson_materials_lesson_id_online_lessons_id_fk" FOREIGN KEY ("lesson_id") REFERENCES "public"."online_lessons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_lesson_materials" ADD CONSTRAINT "online_lesson_materials_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_lesson_materials" ADD CONSTRAINT "online_lesson_materials_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "online_lesson_materials_lesson_idx" ON "online_lesson_materials" USING btree ("lesson_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "online_lesson_materials_file_uq" ON "online_lesson_materials" USING btree ("file_id");--> statement-breakpoint
ALTER TABLE "online_lessons" ADD CONSTRAINT "online_lessons_video_file_id_files_id_fk" FOREIGN KEY ("video_file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "online_lessons_starts_idx" ON "online_lessons" USING btree ("starts_at");--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_mime_chk" CHECK ("files"."mime" in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'));--> statement-breakpoint
-- Lessons made before this version were announced when they were created.
UPDATE "online_lessons" SET "notified_at" = "created_at" WHERE "notified_at" IS NULL;
