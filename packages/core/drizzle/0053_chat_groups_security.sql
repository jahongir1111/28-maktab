-- 0053 — chat groups: a photo and own rules (chat_conversations.photo_file_id, settings), invite links (chat_invites),
-- and the private folder's security events for the platform owner's «Xavfsizlik markazi» (chat_security_events,
-- file kind 'security_photo'). Additive only. New tables: row level security (school + platform), FORCE.
ALTER TYPE "public"."file_kind" ADD VALUE 'security_photo';--> statement-breakpoint
CREATE TABLE "chat_invites" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_by" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"uses" integer DEFAULT 0 NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_invites_uses_chk" CHECK ("chat_invites"."uses" >= 0)
);
--> statement-breakpoint
CREATE TABLE "chat_security_events" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"attempt" integer,
	"session_id" text,
	"user_agent" text,
	"ip" text,
	"photo_file_id" uuid,
	"photo_taken_at" timestamp with time zone,
	"photo_declined_at" timestamp with time zone,
	"reviewed_at" timestamp with time zone,
	"reviewed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_security_events_kind_chk" CHECK ("chat_security_events"."kind" in ('wrong_password', 'locked', 'reset'))
);
--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD COLUMN "photo_file_id" uuid;--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD COLUMN "settings" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_invites" ADD CONSTRAINT "chat_invites_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_invites" ADD CONSTRAINT "chat_invites_conversation_id_chat_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."chat_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_invites" ADD CONSTRAINT "chat_invites_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_security_events" ADD CONSTRAINT "chat_security_events_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_security_events" ADD CONSTRAINT "chat_security_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_security_events" ADD CONSTRAINT "chat_security_events_photo_file_id_files_id_fk" FOREIGN KEY ("photo_file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_security_events" ADD CONSTRAINT "chat_security_events_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chat_invites_token_uq" ON "chat_invites" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "chat_invites_conversation_idx" ON "chat_invites" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "chat_security_events_created_idx" ON "chat_security_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "chat_security_events_user_idx" ON "chat_security_events" USING btree ("user_id","created_at");--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_photo_file_id_files_id_fk" FOREIGN KEY ("photo_file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'm28_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "chat_invites" TO m28_app;
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "chat_invites" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "chat_invites_tenant" ON "chat_invites" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
CREATE POLICY "chat_invites_platform" ON "chat_invites" USING (current_setting('app.platform', true) = 'on') WITH CHECK (current_setting('app.platform', true) = 'on');--> statement-breakpoint
ALTER TABLE "chat_invites" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'm28_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "chat_security_events" TO m28_app;
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "chat_security_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "chat_security_events_tenant" ON "chat_security_events" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
CREATE POLICY "chat_security_events_platform" ON "chat_security_events" USING (current_setting('app.platform', true) = 'on') WITH CHECK (current_setting('app.platform', true) = 'on');--> statement-breakpoint
ALTER TABLE "chat_security_events" FORCE ROW LEVEL SECURITY;
