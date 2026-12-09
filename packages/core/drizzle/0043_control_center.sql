ALTER TYPE "public"."school_application_status" ADD VALUE 'needs_info' BEFORE 'approved';--> statement-breakpoint
ALTER TYPE "public"."school_status" ADD VALUE 'archived';--> statement-breakpoint
CREATE SEQUENCE "public"."school_code_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1001 CACHE 1;--> statement-breakpoint
CREATE TABLE "doctor_fixes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" integer GENERATED ALWAYS AS IDENTITY (sequence name "doctor_fixes_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"kind" text NOT NULL,
	"target" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"finding_id" text,
	"title" text NOT NULL,
	"plan" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"risk" text DEFAULT 'low' NOT NULL,
	"needs_backup" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'proposed' NOT NULL,
	"test_result" jsonb,
	"apply_result" jsonb,
	"verify_result" jsonb,
	"backup_run_id" uuid,
	"created_by" uuid,
	"approved_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"tested_at" timestamp with time zone,
	"approved_at" timestamp with time zone,
	"applied_at" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"rejected_at" timestamp with time zone,
	CONSTRAINT "doctor_fixes_status_chk" CHECK ("doctor_fixes"."status" in ('proposed', 'tested', 'test_failed', 'applied', 'verified', 'failed', 'rejected')),
	CONSTRAINT "doctor_fixes_risk_chk" CHECK ("doctor_fixes"."risk" in ('low', 'medium', 'high'))
);
--> statement-breakpoint
CREATE TABLE "school_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"token_sealed" text,
	"full_name" text NOT NULL,
	"phone" text,
	"make_director" boolean DEFAULT true NOT NULL,
	"application_id" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"used_by" uuid,
	"revoked_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "school_subscriptions" (
	"school_id" uuid DEFAULT (nullif(current_setting('app.school_id', true), ''))::uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"students_limit" integer,
	"price_tiyin" bigint,
	"paid" boolean DEFAULT false NOT NULL,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	CONSTRAINT "school_subscriptions_plan_chk" CHECK ("school_subscriptions"."plan" in ('trial', 'basic', 'standard', 'premium')),
	CONSTRAINT "school_subscriptions_period_chk" CHECK ("school_subscriptions"."ends_at" > "school_subscriptions"."starts_at")
);
--> statement-breakpoint
ALTER TABLE "school_applications" ADD COLUMN "teachers_count" integer;--> statement-breakpoint
ALTER TABLE "school_applications" ADD COLUMN "school_number" text;--> statement-breakpoint
ALTER TABLE "school_applications" ADD COLUMN "country" text DEFAULT 'O‘zbekiston' NOT NULL;--> statement-breakpoint
ALTER TABLE "school_applications" ADD COLUMN "director_name" text;--> statement-breakpoint
ALTER TABLE "school_applications" ADD COLUMN "director_phone" text;--> statement-breakpoint
ALTER TABLE "school_applications" ADD COLUMN "info_request" text;--> statement-breakpoint
ALTER TABLE "school_applications" ADD COLUMN "info_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "school_applications" ADD COLUMN "info_reply" text;--> statement-breakpoint
ALTER TABLE "school_applications" ADD COLUMN "info_replied_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "school_applications" ADD COLUMN "track_hash" text;--> statement-breakpoint
ALTER TABLE "school_settings" ADD COLUMN "brand_color" text;--> statement-breakpoint
-- School codes: the platform's own school is MK0028, the others MK1001, MK1002… in the order they joined.
ALTER TABLE "schools" ADD COLUMN "code" text;--> statement-breakpoint
UPDATE "schools" SET "code" = 'MK0028' WHERE "id" = '00000000-0000-4000-8000-000000000028';--> statement-breakpoint
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT "id" FROM "schools" WHERE "code" IS NULL ORDER BY "created_at", "id" LOOP
    UPDATE "schools" SET "code" = 'MK' || nextval('school_code_seq')::text WHERE "id" = r."id";
  END LOOP;
END $$;--> statement-breakpoint
ALTER TABLE "schools" ALTER COLUMN "code" SET DEFAULT ('MK' || nextval('school_code_seq')::text);--> statement-breakpoint
ALTER TABLE "schools" ALTER COLUMN "code" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "schools" ADD COLUMN "country" text;--> statement-breakpoint
ALTER TABLE "schools" ADD COLUMN "school_number" text;--> statement-breakpoint
ALTER TABLE "schools" ADD COLUMN "director_user_id" uuid;--> statement-breakpoint
ALTER TABLE "schools" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "doctor_fixes" ADD CONSTRAINT "doctor_fixes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doctor_fixes" ADD CONSTRAINT "doctor_fixes_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "school_invites" ADD CONSTRAINT "school_invites_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "school_invites" ADD CONSTRAINT "school_invites_application_id_school_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."school_applications"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "school_invites" ADD CONSTRAINT "school_invites_used_by_users_id_fk" FOREIGN KEY ("used_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "school_invites" ADD CONSTRAINT "school_invites_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "school_subscriptions" ADD CONSTRAINT "school_subscriptions_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "school_subscriptions" ADD CONSTRAINT "school_subscriptions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "school_subscriptions" ADD CONSTRAINT "school_subscriptions_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "doctor_fixes_number_uq" ON "doctor_fixes" USING btree ("number");--> statement-breakpoint
CREATE INDEX "doctor_fixes_status_idx" ON "doctor_fixes" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "school_invites_token_uq" ON "school_invites" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "school_invites_school_idx" ON "school_invites" USING btree ("school_id","created_at");--> statement-breakpoint
CREATE INDEX "school_subscriptions_school_idx" ON "school_subscriptions" USING btree ("school_id","ends_at");--> statement-breakpoint
ALTER TABLE "schools" ADD CONSTRAINT "schools_director_user_id_users_id_fk" FOREIGN KEY ("director_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "school_applications_track_uq" ON "school_applications" USING btree ("track_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "schools_code_uq" ON "schools" USING btree ("code");--> statement-breakpoint
-- The director of each school: the platform's own school keeps the director from the server settings
-- (director_settings), every other school its first administrator. The owner can change it later.
UPDATE "schools" s SET "director_user_id" = d."user_id" FROM "director_settings" d
  WHERE s."id" = '00000000-0000-4000-8000-000000000028' AND s."director_user_id" IS NULL AND d."user_id" IS NOT NULL;--> statement-breakpoint
UPDATE "schools" s SET "director_user_id" = (
  SELECT u."id" FROM "users" u WHERE u."school_id" = s."id" AND u."role" = 'admin' AND u."is_active" ORDER BY u."created_at", u."id" LIMIT 1
) WHERE s."director_user_id" IS NULL;--> statement-breakpoint
-- Grants (as in 0041/0042) and row level security for the table that has a school (each school sees only its
-- own subscription; the invites and the doctor's fixes are the platform's own records, read in platform mode).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'm28_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "school_invites", "school_subscriptions", "doctor_fixes" TO m28_app;
    GRANT USAGE, SELECT, UPDATE ON SEQUENCE "school_code_seq", "doctor_fixes_number_seq" TO m28_app;
  END IF;
END $$;--> statement-breakpoint
-- The platform's own tables: row level security on and no policy — a school connection (m28_app) sees none of
-- their rows (like school_applications); platform mode (the database owner) reads them.
ALTER TABLE "school_invites" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "doctor_fixes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "school_subscriptions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "school_subscriptions_tenant" ON "school_subscriptions" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid);
