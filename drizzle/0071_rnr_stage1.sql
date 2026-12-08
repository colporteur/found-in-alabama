ALTER TABLE "ebay_store_categories" ADD COLUMN IF NOT EXISTS "is_revelry_reverence" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ebay_store_categories_rnr_idx" ON "ebay_store_categories" USING btree ("is_revelry_reverence");--> statement-breakpoint
ALTER TABLE "registry_items" ADD COLUMN IF NOT EXISTS "is_religious" boolean;--> statement-breakpoint
ALTER TABLE "registry_items" ADD COLUMN IF NOT EXISTS "religious_source" text;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "registry_items_religious_idx" ON "registry_items" USING btree ("is_religious") WHERE "is_religious" IS NOT NULL;
