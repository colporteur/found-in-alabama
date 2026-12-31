-- SHELF-MATCH: "More from the same shelf" on the second invoice label
-- (lib/shop/shelf-match.ts, docs/SHELF-MATCH.md). One row per package: what
-- the AI chose, and what Todd chose by hand, which later answers learn from.
-- New table only.
CREATE TABLE IF NOT EXISTS "invoice_matches" (
	"ship_order_id" uuid PRIMARY KEY NOT NULL,
	"match_key" text,
	"about" text,
	"sure" boolean,
	"picks" jsonb,
	"model" text,
	"matched_at" timestamp,
	"shown" jsonb,
	"chosen" jsonb,
	"chosen_at" timestamp
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "invoice_matches_chosen_idx" ON "invoice_matches" USING btree ("chosen_at") WHERE "chosen" IS NOT NULL;
