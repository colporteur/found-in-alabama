-- SOLD-1: a lasting record of sold pieces for the store pages (docs/SOLD.md).
-- The eBay mirror drops listings once they leave eBay, so the title, photo
-- and shelves are kept here. The sold date and status stay in registry_items.
CREATE TABLE IF NOT EXISTS "sold_items" (
	"registry_item_id" uuid PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"category_1_id" text NOT NULL,
	"category_2_id" text,
	"image_url" text NOT NULL,
	"photo_url" text,
	"photo_tries" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sold_items_category_1_idx" ON "sold_items" USING btree ("category_1_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sold_items_category_2_idx" ON "sold_items" USING btree ("category_2_id");--> statement-breakpoint
INSERT INTO "sold_items" ("registry_item_id", "title", "category_1_id", "category_2_id", "image_url")
SELECT id, title, cat1, NULLIF(cat2, cat1), img FROM (
  SELECT r.id, r.title,
    COALESCE(e.store_category_1_id, d.cats->>0, i.ebay_store_category_id) AS cat1,
    CASE WHEN e.item_id IS NOT NULL THEN e.store_category_2_id ELSE d.cats->>1 END AS cat2,
    COALESCE(e.primary_image_url, i.hero_image) AS img
  FROM registry_items r
  LEFT JOIN ebay_listings e ON e.item_id = r.primary_ebay_item_id
  LEFT JOIN items i ON i.id = r.nifty_item_ref
  LEFT JOIN LATERAL (SELECT x.store_category_ids AS cats FROM listing_drafts x WHERE x.registry_item_id = r.id ORDER BY x.updated_at DESC LIMIT 1) d ON true
  WHERE r.status IN ('sold', 'shipped') AND r.sold_at IS NOT NULL
) s WHERE cat1 IS NOT NULL AND img IS NOT NULL
ON CONFLICT DO NOTHING;
