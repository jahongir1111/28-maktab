ALTER TYPE "public"."payment_request_status" ADD VALUE 'created';--> statement-breakpoint
ALTER TYPE "public"."payment_request_status" ADD VALUE 'waiting_for_receipt';--> statement-breakpoint
ALTER TYPE "public"."payment_request_status" ADD VALUE 'receipt_submitted';--> statement-breakpoint
ALTER TYPE "public"."payment_request_status" ADD VALUE 'expired';--> statement-breakpoint
CREATE TABLE "premium_bot_links" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"plan_id" text,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "payment_requests_open_uq";--> statement-breakpoint
ALTER TABLE "payment_requests" ADD COLUMN "source" text DEFAULT 'web' NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_requests" ADD COLUMN "telegram_user_id" bigint;--> statement-breakpoint
ALTER TABLE "payment_requests" ADD COLUMN "receipt_submitted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payment_requests" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "premium_bot_links" ADD CONSTRAINT "premium_bot_links_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "premium_bot_links" ADD CONSTRAINT "premium_bot_links_plan_id_subscription_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."subscription_plans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "premium_bot_links_user_idx" ON "premium_bot_links" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "payment_requests_user_idx" ON "payment_requests" USING btree ("user_id","status");