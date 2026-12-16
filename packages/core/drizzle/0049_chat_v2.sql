ALTER TYPE "public"."file_kind" ADD VALUE 'chat';--> statement-breakpoint
ALTER TYPE "public"."file_kind" ADD VALUE 'avatar';--> statement-breakpoint
CREATE TABLE "chat_bans" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"user_id" uuid PRIMARY KEY NOT NULL,
	"until" timestamp with time zone NOT NULL,
	"reason" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_bans_reason_chk" CHECK ("chat_bans"."reason" is null or char_length("chat_bans"."reason") <= 300)
);
--> statement-breakpoint
CREATE TABLE "chat_blocks" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"blocked_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_blocks_user_id_blocked_id_pk" PRIMARY KEY("user_id","blocked_id"),
	CONSTRAINT "chat_blocks_self_chk" CHECK ("chat_blocks"."user_id" <> "chat_blocks"."blocked_id")
);
--> statement-breakpoint
CREATE TABLE "chat_hidden_messages" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_hidden_messages_message_id_user_id_pk" PRIMARY KEY("message_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "chat_reactions" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"emoji" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_reactions_message_id_user_id_pk" PRIMARY KEY("message_id","user_id"),
	CONSTRAINT "chat_reactions_emoji_chk" CHECK (char_length("chat_reactions"."emoji") between 1 and 8)
);
--> statement-breakpoint
CREATE TABLE "chat_reports" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message_id" uuid NOT NULL,
	"reporter_id" uuid,
	"reason" text,
	"status" text DEFAULT 'open' NOT NULL,
	"action" text,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_reports_status_chk" CHECK ("chat_reports"."status" in ('open', 'resolved', 'dismissed')),
	CONSTRAINT "chat_reports_action_chk" CHECK ("chat_reports"."action" is null or "chat_reports"."action" in ('hidden', 'banned', 'none')),
	CONSTRAINT "chat_reports_reason_chk" CHECK ("chat_reports"."reason" is null or char_length("chat_reports"."reason") <= 300)
);
--> statement-breakpoint
CREATE TABLE "chat_unlocks" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"user_id" uuid PRIMARY KEY NOT NULL,
	"code_hash" text,
	"code_expires_at" timestamp with time zone,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"unlocked_until" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_unlocks_attempts_chk" CHECK ("chat_unlocks"."attempts" between 0 and 20)
);
--> statement-breakpoint
ALTER TABLE "files" DROP CONSTRAINT "files_mime_chk";--> statement-breakpoint
ALTER TABLE "chat_conversations" ALTER COLUMN "user_a" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_conversations" ALTER COLUMN "user_b" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD COLUMN "kind" text DEFAULT 'direct' NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD COLUMN "about" text;--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD COLUMN "class_id" uuid;--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD COLUMN "pinned_message_id" uuid;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "kind" text DEFAULT 'text' NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "file_id" uuid;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "duration_sec" smallint;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "reply_to_id" uuid;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "forwarded_from" text;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "edited_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "edit_history" jsonb;--> statement-breakpoint
ALTER TABLE "chat_participants" ADD COLUMN "last_delivered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chat_participants" ADD COLUMN "role" text DEFAULT 'member' NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_participants" ADD COLUMN "pinned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chat_participants" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chat_participants" ADD COLUMN "joined_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_participants" ADD COLUMN "left_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chat_participants" ADD COLUMN "hidden_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "username" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "bio" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "avatar_file_id" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "last_seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chat_bans" ADD CONSTRAINT "chat_bans_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_bans" ADD CONSTRAINT "chat_bans_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_bans" ADD CONSTRAINT "chat_bans_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_blocks" ADD CONSTRAINT "chat_blocks_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_blocks" ADD CONSTRAINT "chat_blocks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_blocks" ADD CONSTRAINT "chat_blocks_blocked_id_users_id_fk" FOREIGN KEY ("blocked_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_hidden_messages" ADD CONSTRAINT "chat_hidden_messages_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_hidden_messages" ADD CONSTRAINT "chat_hidden_messages_message_id_chat_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."chat_messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_hidden_messages" ADD CONSTRAINT "chat_hidden_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_reactions" ADD CONSTRAINT "chat_reactions_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_reactions" ADD CONSTRAINT "chat_reactions_message_id_chat_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."chat_messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_reactions" ADD CONSTRAINT "chat_reactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_reports" ADD CONSTRAINT "chat_reports_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_reports" ADD CONSTRAINT "chat_reports_message_id_chat_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."chat_messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_reports" ADD CONSTRAINT "chat_reports_reporter_id_users_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_reports" ADD CONSTRAINT "chat_reports_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_unlocks" ADD CONSTRAINT "chat_unlocks_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_unlocks" ADD CONSTRAINT "chat_unlocks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_blocks_blocked_idx" ON "chat_blocks" USING btree ("blocked_id");--> statement-breakpoint
CREATE UNIQUE INDEX "chat_reports_message_reporter_uq" ON "chat_reports" USING btree ("message_id","reporter_id");--> statement-breakpoint
CREATE INDEX "chat_reports_status_idx" ON "chat_reports" USING btree ("status","created_at");--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_reply_to_id_chat_messages_id_fk" FOREIGN KEY ("reply_to_id") REFERENCES "public"."chat_messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chat_conversations_class_uq" ON "chat_conversations" USING btree ("class_id");--> statement-breakpoint
CREATE INDEX "chat_messages_sender_idx" ON "chat_messages" USING btree ("sender_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "users_username_uq" ON "users" USING btree ("username");--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_kind_chk" CHECK ("chat_conversations"."kind" in ('direct', 'group', 'class'));--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_shape_chk" CHECK (("chat_conversations"."kind" = 'direct' and "chat_conversations"."user_a" is not null and "chat_conversations"."user_b" is not null) or ("chat_conversations"."kind" <> 'direct' and "chat_conversations"."user_a" is null and "chat_conversations"."user_b" is null and "chat_conversations"."title" is not null));--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_class_chk" CHECK (("chat_conversations"."kind" = 'class') = ("chat_conversations"."class_id" is not null));--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_title_chk" CHECK ("chat_conversations"."title" is null or char_length("chat_conversations"."title") between 1 and 80);--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_about_chk" CHECK ("chat_conversations"."about" is null or char_length("chat_conversations"."about") between 1 and 300);--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_kind_chk" CHECK ("chat_messages"."kind" in ('text', 'image', 'file', 'voice', 'video_note', 'system'));--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_duration_chk" CHECK ("chat_messages"."duration_sec" is null or "chat_messages"."duration_sec" between 0 and 3600);--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_forwarded_chk" CHECK ("chat_messages"."forwarded_from" is null or char_length("chat_messages"."forwarded_from") between 1 and 120);--> statement-breakpoint
ALTER TABLE "chat_participants" ADD CONSTRAINT "chat_participants_role_chk" CHECK ("chat_participants"."role" in ('owner', 'admin', 'member'));--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_mime_chk" CHECK ("files"."mime" in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_username_chk" CHECK ("users"."username" is null or "users"."username" ~ '^[a-z][a-z0-9_]{3,31}$');--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_bio_chk" CHECK ("users"."bio" is null or char_length("users"."bio") between 1 and 140);-- Hand-written (drizzle-kit cannot express these without a circular import): a profile photo and a pinned message
-- are optional pointers that clear themselves when the file or the message is gone.
ALTER TABLE "users" ADD CONSTRAINT "users_avatar_file_id_files_id_fk" FOREIGN KEY ("avatar_file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_pinned_message_id_chat_messages_id_fk" FOREIGN KEY ("pinned_message_id") REFERENCES "public"."chat_messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Grants (as in 0043/0045) and row level security for the new chat tables: a school sees only its own rows
-- (`_tenant`; the service narrows it to the participants), platform mode reads them all (`_platform`: the owner's
-- moderation of reported messages); FORCEd so the policies bind the tables' owner too (shared hosting).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'm28_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "chat_reactions", "chat_hidden_messages", "chat_blocks", "chat_reports", "chat_bans", "chat_unlocks" TO m28_app;
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "chat_reactions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_hidden_messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_blocks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_reports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_bans" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_unlocks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "chat_reactions_tenant" ON "chat_reactions" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
CREATE POLICY "chat_hidden_messages_tenant" ON "chat_hidden_messages" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
CREATE POLICY "chat_blocks_tenant" ON "chat_blocks" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
CREATE POLICY "chat_reports_tenant" ON "chat_reports" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
CREATE POLICY "chat_bans_tenant" ON "chat_bans" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
CREATE POLICY "chat_unlocks_tenant" ON "chat_unlocks" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
CREATE POLICY "chat_reactions_platform" ON "chat_reactions" USING (current_setting('app.platform', true) = 'on') WITH CHECK (current_setting('app.platform', true) = 'on');--> statement-breakpoint
CREATE POLICY "chat_hidden_messages_platform" ON "chat_hidden_messages" USING (current_setting('app.platform', true) = 'on') WITH CHECK (current_setting('app.platform', true) = 'on');--> statement-breakpoint
CREATE POLICY "chat_blocks_platform" ON "chat_blocks" USING (current_setting('app.platform', true) = 'on') WITH CHECK (current_setting('app.platform', true) = 'on');--> statement-breakpoint
CREATE POLICY "chat_reports_platform" ON "chat_reports" USING (current_setting('app.platform', true) = 'on') WITH CHECK (current_setting('app.platform', true) = 'on');--> statement-breakpoint
CREATE POLICY "chat_bans_platform" ON "chat_bans" USING (current_setting('app.platform', true) = 'on') WITH CHECK (current_setting('app.platform', true) = 'on');--> statement-breakpoint
CREATE POLICY "chat_unlocks_platform" ON "chat_unlocks" USING (current_setting('app.platform', true) = 'on') WITH CHECK (current_setting('app.platform', true) = 'on');--> statement-breakpoint
ALTER TABLE "chat_reactions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_hidden_messages" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_blocks" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_reports" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_bans" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_unlocks" FORCE ROW LEVEL SECURITY;
