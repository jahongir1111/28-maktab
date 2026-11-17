CREATE TABLE "bot_status" (
	"bot" "user_role" PRIMARY KEY NOT NULL,
	"configured" boolean DEFAULT false NOT NULL,
	"state" text DEFAULT 'stopped' NOT NULL,
	"mode" text DEFAULT 'off' NOT NULL,
	"username" text,
	"error" text,
	"started_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "import_jobs" ADD COLUMN "slips_via" text;--> statement-breakpoint
ALTER TABLE "import_jobs" ADD COLUMN "slips_expire_at" timestamp with time zone;