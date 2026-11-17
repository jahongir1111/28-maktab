ALTER TYPE "public"."file_kind" ADD VALUE 'exam_image';--> statement-breakpoint
ALTER TABLE "exam_questions" ADD COLUMN "image_file_id" uuid;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "topic" text;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "source_name" text;--> statement-breakpoint
ALTER TABLE "exam_questions" ADD CONSTRAINT "exam_questions_image_file_id_files_id_fk" FOREIGN KEY ("image_file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "exam_questions_image_idx" ON "exam_questions" USING btree ("image_file_id");--> statement-breakpoint
CREATE INDEX "exams_closing_idx" ON "exams" USING btree ("status","closes_at");