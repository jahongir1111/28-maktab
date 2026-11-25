CREATE TABLE "site_credit" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"telegram" text,
	"instagram" text,
	"phone" text,
	"website" text,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "site_credit" ADD CONSTRAINT "site_credit_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- The platform's own table (no school): the app reads and the platform owner writes it.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'm28_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "site_credit" TO m28_app;
  END IF;
END $$;
