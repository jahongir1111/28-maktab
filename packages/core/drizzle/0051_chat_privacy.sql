-- Chat, «ADVANCED UPDATE»: the private folder's own password (scrypt hash only), wrong tries and a pause, chat privacy
-- settings per person, and pupils' requests for groups with other classes (approved by the school administration).
-- Additive only: existing rows keep their values (failed_count 0; no password until the person makes one).
CREATE TABLE "chat_group_requests" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"requested_by" uuid NOT NULL,
	"title" text NOT NULL,
	"about" text,
	"member_ids" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"reason" text,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"conversation_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_group_requests_status_chk" CHECK ("chat_group_requests"."status" in ('pending', 'approved', 'rejected', 'cancelled')),
	CONSTRAINT "chat_group_requests_title_chk" CHECK (char_length("chat_group_requests"."title") between 1 and 80),
	CONSTRAINT "chat_group_requests_about_chk" CHECK ("chat_group_requests"."about" is null or char_length("chat_group_requests"."about") <= 300),
	CONSTRAINT "chat_group_requests_reason_chk" CHECK ("chat_group_requests"."reason" is null or char_length("chat_group_requests"."reason") <= 300)
);
--> statement-breakpoint
ALTER TABLE "chat_unlocks" ADD COLUMN "password_hash" text;--> statement-breakpoint
ALTER TABLE "chat_unlocks" ADD COLUMN "password_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chat_unlocks" ADD COLUMN "failed_count" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_unlocks" ADD COLUMN "locked_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chat_unlocks" ADD COLUMN "alerted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "chat_settings" jsonb;--> statement-breakpoint
ALTER TABLE "chat_group_requests" ADD CONSTRAINT "chat_group_requests_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_group_requests" ADD CONSTRAINT "chat_group_requests_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_group_requests" ADD CONSTRAINT "chat_group_requests_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_group_requests" ADD CONSTRAINT "chat_group_requests_conversation_id_chat_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."chat_conversations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_group_requests_status_idx" ON "chat_group_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "chat_group_requests_requester_idx" ON "chat_group_requests" USING btree ("requested_by","created_at");--> statement-breakpoint
ALTER TABLE "chat_unlocks" ADD CONSTRAINT "chat_unlocks_failed_chk" CHECK ("chat_unlocks"."failed_count" between 0 and 100);--> statement-breakpoint
-- Grants and row level security for the new table, as for the other chat tables (0049): a school sees only its own
-- rows, platform mode reads them all; FORCEd so the policies bind the tables' owner too (shared hosting).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'm28_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "chat_group_requests" TO m28_app;
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "chat_group_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "chat_group_requests_tenant" ON "chat_group_requests" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
CREATE POLICY "chat_group_requests_platform" ON "chat_group_requests" USING (current_setting('app.platform', true) = 'on') WITH CHECK (current_setting('app.platform', true) = 'on');--> statement-breakpoint
ALTER TABLE "chat_group_requests" FORCE ROW LEVEL SECURITY;
