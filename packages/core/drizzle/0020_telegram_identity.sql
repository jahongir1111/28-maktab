CREATE TYPE "public"."telegram_verification_status" AS ENUM('started', 'identify', 'code_sent', 'linked', 'expired', 'cancelled', 'locked');--> statement-breakpoint
CREATE TABLE "telegram_bot_profiles" (
	"purpose" text PRIMARY KEY NOT NULL,
	"username" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "telegram_bot_profiles_purpose_chk" CHECK ("telegram_bot_profiles"."purpose" in ('account', 'premium'))
);
--> statement-breakpoint
CREATE TABLE "telegram_identities" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"telegram_user_id" bigint NOT NULL,
	"chat_id" bigint NOT NULL,
	"telegram_username" text,
	"verified_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "telegram_outbox" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"bot" text NOT NULL,
	"chat_id" bigint NOT NULL,
	"text" text NOT NULL,
	"reply_markup" jsonb,
	"dedupe_key" text,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	CONSTRAINT "telegram_outbox_bot_chk" CHECK ("telegram_outbox"."bot" in ('account', 'premium'))
);
--> statement-breakpoint
CREATE TABLE "telegram_verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"start_token_hash" text NOT NULL,
	"status" "telegram_verification_status" DEFAULT 'started' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"telegram_user_id" bigint,
	"chat_id" bigint,
	"telegram_username" text,
	"identify_attempts" smallint DEFAULT 0 NOT NULL,
	"code_hash" text,
	"code_expires_at" timestamp with time zone,
	"code_attempts" smallint DEFAULT 0 NOT NULL,
	"codes_issued" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "telegram_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "telegram_identities" ADD CONSTRAINT "telegram_identities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_verifications" ADD CONSTRAINT "telegram_verifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "telegram_identities_tg_uq" ON "telegram_identities" USING btree ("telegram_user_id");--> statement-breakpoint
CREATE INDEX "telegram_outbox_pending_idx" ON "telegram_outbox" USING btree ("bot","created_at") WHERE "telegram_outbox"."sent_at" is null and "telegram_outbox"."failed_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "telegram_outbox_dedupe_uq" ON "telegram_outbox" USING btree ("dedupe_key");--> statement-breakpoint
CREATE UNIQUE INDEX "telegram_verifications_token_uq" ON "telegram_verifications" USING btree ("start_token_hash");--> statement-breakpoint
CREATE INDEX "telegram_verifications_user_idx" ON "telegram_verifications" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "telegram_verifications_tg_idx" ON "telegram_verifications" USING btree ("telegram_user_id","created_at");