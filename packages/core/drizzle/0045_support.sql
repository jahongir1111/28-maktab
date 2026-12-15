ALTER TYPE "public"."file_kind" ADD VALUE 'support';--> statement-breakpoint
CREATE TABLE "support_messages" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ticket_id" uuid NOT NULL,
	"author_id" uuid,
	"from_owner" boolean NOT NULL,
	"internal" boolean DEFAULT false NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"file_id" uuid,
	"client_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "support_messages_body_chk" CHECK (char_length("support_messages"."body") <= 4000),
	CONSTRAINT "support_messages_content_chk" CHECK (char_length("support_messages"."body") > 0 or "support_messages"."file_id" is not null),
	CONSTRAINT "support_messages_internal_chk" CHECK (not "support_messages"."internal" or "support_messages"."from_owner")
);
--> statement-breakpoint
CREATE TABLE "support_tickets" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" integer GENERATED ALWAYS AS IDENTITY (sequence name "support_tickets_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1001 CACHE 1),
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"kind" text NOT NULL,
	"subject" text NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"priority" text DEFAULT 'normal' NOT NULL,
	"on_behalf_of_school" boolean DEFAULT false NOT NULL,
	"client_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_owner_reply_at" timestamp with time zone,
	"user_read_at" timestamp with time zone,
	"owner_read_at" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	CONSTRAINT "support_tickets_status_chk" CHECK ("support_tickets"."status" in ('new', 'in_review', 'answered', 'waiting_user', 'resolved', 'closed')),
	CONSTRAINT "support_tickets_priority_chk" CHECK ("support_tickets"."priority" in ('normal', 'medium', 'important', 'urgent')),
	CONSTRAINT "support_tickets_kind_chk" CHECK ("support_tickets"."kind" in ('tech_error', 'site_down', 'mobile', 'ai', 'login', 'timetable', 'students', 'teachers', 'feature', 'language', 'other', 'message')),
	CONSTRAINT "support_tickets_subject_chk" CHECK (char_length("support_tickets"."subject") between 3 and 160)
);
--> statement-breakpoint
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_ticket_id_support_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."support_tickets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "support_messages_ticket_idx" ON "support_messages" USING btree ("ticket_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "support_messages_client_uq" ON "support_messages" USING btree ("ticket_id","client_id");--> statement-breakpoint
CREATE INDEX "support_tickets_user_idx" ON "support_tickets" USING btree ("user_id","last_message_at");--> statement-breakpoint
CREATE INDEX "support_tickets_status_idx" ON "support_tickets" USING btree ("status","last_message_at");--> statement-breakpoint
CREATE INDEX "support_tickets_school_idx" ON "support_tickets" USING btree ("school_id","last_message_at");--> statement-breakpoint
CREATE UNIQUE INDEX "support_tickets_number_uq" ON "support_tickets" USING btree ("number");--> statement-breakpoint
CREATE UNIQUE INDEX "support_tickets_client_uq" ON "support_tickets" USING btree ("user_id","client_id");--> statement-breakpoint
-- Grants (as in 0043) and row level security: a school sees only its own tickets and messages (`_tenant`, the
-- API narrows it further to the writer's own), platform mode reads them all (`_platform`, as 0044 gave every
-- table); FORCEd so the policies bind the tables' owner too (shared hosting, docs/MULTI_SCHOOL.md).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'm28_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "support_tickets", "support_messages" TO m28_app;
    GRANT USAGE, SELECT ON SEQUENCE "support_tickets_number_seq" TO m28_app;
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "support_tickets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "support_messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "support_tickets_tenant" ON "support_tickets" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
CREATE POLICY "support_messages_tenant" ON "support_messages" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
CREATE POLICY "support_tickets_platform" ON "support_tickets" USING (current_setting('app.platform', true) = 'on') WITH CHECK (current_setting('app.platform', true) = 'on');--> statement-breakpoint
CREATE POLICY "support_messages_platform" ON "support_messages" USING (current_setting('app.platform', true) = 'on') WITH CHECK (current_setting('app.platform', true) = 'on');--> statement-breakpoint
ALTER TABLE "support_tickets" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "support_messages" FORCE ROW LEVEL SECURITY;
