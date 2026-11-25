CREATE TABLE "ai_feedback" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"rating" smallint NOT NULL,
	"comment" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_feedback_rating_chk" CHECK ("ai_feedback"."rating" in (-1, 1))
);
--> statement-breakpoint
CREATE TABLE "ai_keys" (
	"provider" text PRIMARY KEY NOT NULL,
	"sealed" text NOT NULL,
	"hint" text NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_policies" (
	"school_id" uuid PRIMARY KEY DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"roles" jsonb NOT NULL,
	"trial_starts_at" timestamp with time zone,
	"trial_ends_at" timestamp with time zone,
	"trial_user_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"decision" text,
	"decided_at" timestamp with time zone,
	"decided_by" uuid,
	"student_price_tiyin" integer,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_policies_decision_chk" CHECK ("ai_policies"."decision" is null or "ai_policies"."decision" in ('all', 'premium_students')),
	CONSTRAINT "ai_policies_price_chk" CHECK ("ai_policies"."student_price_tiyin" is null or "ai_policies"."student_price_tiyin" >= 0),
	CONSTRAINT "ai_policies_trial_chk" CHECK ("ai_policies"."trial_ends_at" is null or "ai_policies"."trial_starts_at" is null or "ai_policies"."trial_ends_at" > "ai_policies"."trial_starts_at")
);
--> statement-breakpoint
CREATE TABLE "ai_student_grants" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"user_id" uuid PRIMARY KEY NOT NULL,
	"until" timestamp with time zone NOT NULL,
	"granted_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_feedback" ADD CONSTRAINT "ai_feedback_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_feedback" ADD CONSTRAINT "ai_feedback_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_feedback" ADD CONSTRAINT "ai_feedback_message_id_ai_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."ai_messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_keys" ADD CONSTRAINT "ai_keys_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_policies" ADD CONSTRAINT "ai_policies_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_policies" ADD CONSTRAINT "ai_policies_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_policies" ADD CONSTRAINT "ai_policies_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_student_grants" ADD CONSTRAINT "ai_student_grants_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_student_grants" ADD CONSTRAINT "ai_student_grants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_student_grants" ADD CONSTRAINT "ai_student_grants_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_feedback_user_message_uq" ON "ai_feedback" USING btree ("user_id","message_id");--> statement-breakpoint
CREATE INDEX "ai_feedback_school_idx" ON "ai_feedback" USING btree ("school_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_student_grants_school_idx" ON "ai_student_grants" USING btree ("school_id","until");--> statement-breakpoint
-- AI tables: ai_keys is the platform's (like ai_settings, no school); the others belong to a school — the same
-- row level security as 0027 (each school sees and writes only its rows).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'm28_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "ai_keys", "ai_policies", "ai_student_grants", "ai_feedback" TO m28_app;
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "ai_policies" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_policies_tenant" ON "ai_policies" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "ai_student_grants" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_student_grants_tenant" ON "ai_student_grants" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);--> statement-breakpoint
ALTER TABLE "ai_feedback" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_feedback_tenant" ON "ai_feedback" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);
