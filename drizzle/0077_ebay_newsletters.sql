-- NEWS-1: eBay Store newsletters prepared in FIA. One row per newsletter,
-- from draft to scheduled on eBay. Nothing here sends anything by itself;
-- a row reaches eBay only when Todd approves it in /admin/ebay/newsletters.
CREATE TABLE IF NOT EXISTS "ebay_newsletters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"subject" text DEFAULT '' NOT NULL,
	"message" text DEFAULT '' NOT NULL,
	"audience_codes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"item_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"category_id" text,
	"haul_slug" text,
	"schedule_at" timestamp,
	"ebay_campaign_id" text,
	"ebay_status" text,
	"last_error" text,
	"approved_at" timestamp,
	"cancelled_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ebay_newsletters_status_idx" ON "ebay_newsletters" USING btree ("status","schedule_at");
