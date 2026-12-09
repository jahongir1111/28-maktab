-- Additive: one more kind of live room ('broadcast': the administration's stream to the school or chosen
-- classes) and its table, isolated per school like every school-owned table (row level security).
ALTER TYPE "public"."live_kind" ADD VALUE 'broadcast';--> statement-breakpoint
CREATE TABLE "school_broadcasts" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"scope" text NOT NULL,
	"class_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"to_students" boolean DEFAULT true NOT NULL,
	"to_teachers" boolean DEFAULT true NOT NULL,
	"to_parents" boolean DEFAULT false NOT NULL,
	"record" boolean DEFAULT true NOT NULL,
	"host_id" uuid,
	"status" text DEFAULT 'live' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "school_broadcasts_scope_chk" CHECK ("school_broadcasts"."scope" in ('school', 'classes')),
	CONSTRAINT "school_broadcasts_status_chk" CHECK ("school_broadcasts"."status" in ('live', 'ended'))
);
--> statement-breakpoint
ALTER TABLE "school_broadcasts" ADD CONSTRAINT "school_broadcasts_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "school_broadcasts" ADD CONSTRAINT "school_broadcasts_host_id_users_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "school_broadcasts_started_idx" ON "school_broadcasts" USING btree ("started_at");--> statement-breakpoint
-- The same row level security as 0027 (each school sees and writes only its rows).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'm28_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "school_broadcasts" TO m28_app;
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "school_broadcasts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "school_broadcasts_tenant" ON "school_broadcasts" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);
