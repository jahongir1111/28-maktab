-- Tariff prices decided by the school (2026-11): 1 oy — 25 000, 2 oy — 45 000, 1 yil — 240 000,
-- 3 yil — 600 000 so'm (prices in tiyin: 1 so'm = 100 tiyin).
-- Only a plan that still has its first seed price and that nobody has edited is changed: a price the
-- director has set on the website is kept. Orders already created keep the amount they were made with.
UPDATE "subscription_plans" SET "price_tiyin" = 2500000, "updated_at" = now() WHERE "id" = '1m' AND "price_tiyin" = 4000000 AND "updated_by" IS NULL;--> statement-breakpoint
UPDATE "subscription_plans" SET "price_tiyin" = 4500000, "updated_at" = now() WHERE "id" = '2m' AND "price_tiyin" = 8000000 AND "updated_by" IS NULL;--> statement-breakpoint
UPDATE "subscription_plans" SET "price_tiyin" = 24000000, "updated_at" = now() WHERE "id" = '1y' AND "price_tiyin" = 48000000 AND "updated_by" IS NULL;--> statement-breakpoint
UPDATE "subscription_plans" SET "price_tiyin" = 60000000, "updated_at" = now() WHERE "id" = '3y' AND "price_tiyin" = 114000000 AND "updated_by" IS NULL;
