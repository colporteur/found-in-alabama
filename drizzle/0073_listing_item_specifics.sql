-- eBay item specifics on the listing mirror (artist, label, speed, author,
-- publisher...), for the Revelry & Reverence product pages. Filled by the
-- "Fetch details from eBay" tool on /admin/rnr, one GetItem call per listing.
-- item_specifics_at is stamped when a listing has been looked up, whether
-- or not eBay had any specifics for it.
ALTER TABLE "ebay_listings" ADD COLUMN IF NOT EXISTS "item_specifics" jsonb;--> statement-breakpoint
ALTER TABLE "ebay_listings" ADD COLUMN IF NOT EXISTS "item_specifics_at" timestamp;
