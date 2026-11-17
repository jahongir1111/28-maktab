ALTER TYPE "public"."import_status" ADD VALUE 'rolled_back';--> statement-breakpoint
ALTER TABLE "import_jobs" ADD COLUMN "undo" jsonb;--> statement-breakpoint
ALTER TABLE "import_jobs" ADD COLUMN "rolled_back_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "import_jobs" ADD COLUMN "rolled_back_by" uuid;--> statement-breakpoint
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_rolled_back_by_users_id_fk" FOREIGN KEY ("rolled_back_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;