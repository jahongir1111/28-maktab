CREATE TABLE "platform_payment_settings" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"manual_payments_enabled" boolean DEFAULT false NOT NULL,
	"payment_card_number" text,
	"payment_card_holder" text,
	"payment_card_bank" text,
	"payment_instructions" text,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_payment_settings_single_row" CHECK ("platform_payment_settings"."id" = 1),
	CONSTRAINT "platform_payment_settings_card_chk" CHECK ("platform_payment_settings"."payment_card_number" IS NULL OR "platform_payment_settings"."payment_card_number" ~ '^[0-9]{16}$')
);
--> statement-breakpoint
ALTER TABLE "platform_payment_settings" ADD CONSTRAINT "platform_payment_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- The card that SUPER_ADMIN kept in school 28's settings (through @super_adminuz_bot) becomes the platform's card,
-- used by every school. A number that is not exactly 16 digits is not carried over (card payments stay off).
INSERT INTO "platform_payment_settings" ("id", "manual_payments_enabled", "payment_card_number", "payment_card_holder", "payment_card_bank", "payment_instructions", "updated_by", "updated_at")
SELECT 1,
       s."manual_payments_enabled" AND regexp_replace(coalesce(s."payment_card_number", ''), '[^0-9]', '', 'g') ~ '^[0-9]{16}$',
       CASE WHEN regexp_replace(coalesce(s."payment_card_number", ''), '[^0-9]', '', 'g') ~ '^[0-9]{16}$'
            THEN regexp_replace(s."payment_card_number", '[^0-9]', '', 'g') END,
       s."payment_card_holder", s."payment_card_bank", s."payment_instructions", s."updated_by", now()
FROM "school_settings" s
WHERE s."school_id" = '00000000-0000-4000-8000-000000000028'
ON CONFLICT ("id") DO NOTHING;
--> statement-breakpoint
INSERT INTO "platform_payment_settings" ("id") VALUES (1) ON CONFLICT ("id") DO NOTHING;
