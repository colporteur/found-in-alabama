ALTER TABLE "ebay_store_categories" ADD COLUMN IF NOT EXISTS "home_site" text;--> statement-breakpoint
ALTER TABLE "ebay_store_categories" ADD COLUMN IF NOT EXISTS "rnr_link_out" boolean DEFAULT false NOT NULL;
