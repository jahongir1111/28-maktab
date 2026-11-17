CREATE TYPE "public"."location_consent_status" AS ENUM('requested', 'active', 'declined', 'revoked');--> statement-breakpoint
CREATE TYPE "public"."location_source" AS ENUM('telegram', 'app');--> statement-breakpoint
CREATE TABLE "location_consents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"parent_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"status" "location_consent_status" DEFAULT 'requested' NOT NULL,
	"consent_version" text NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answered_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid
);
--> statement-breakpoint
CREATE TABLE "location_positions" (
	"student_id" uuid PRIMARY KEY NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"accuracy_m" real,
	"source" "location_source" NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"live_until" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "location_consents" ADD CONSTRAINT "location_consents_parent_id_users_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_consents" ADD CONSTRAINT "location_consents_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_consents" ADD CONSTRAINT "location_consents_revoked_by_users_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_positions" ADD CONSTRAINT "location_positions_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "location_consents_open_uq" ON "location_consents" USING btree ("parent_id","student_id") WHERE "location_consents"."status" in ('requested', 'active');--> statement-breakpoint
CREATE INDEX "location_consents_student_idx" ON "location_consents" USING btree ("student_id","status");