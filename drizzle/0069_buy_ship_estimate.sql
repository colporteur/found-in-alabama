ALTER TABLE "buy_offers" ADD COLUMN IF NOT EXISTS "ship_service" text;--> statement-breakpoint
ALTER TABLE "buy_offers" ADD COLUMN IF NOT EXISTS "ship_estimate" numeric(8, 2);
