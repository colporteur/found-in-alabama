CREATE TABLE IF NOT EXISTS "buy_estimates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"offer_id" uuid NOT NULL REFERENCES "buy_offers"("id") ON DELETE cascade,
	"resale_low" numeric(10, 2) NOT NULL,
	"resale_high" numeric(10, 2) NOT NULL,
	"confidence" text NOT NULL,
	"recommendation" text NOT NULL,
	"buy_price" numeric(10, 2),
	"shipping_assumed" numeric(10, 2),
	"min_pct" numeric(5, 2) NOT NULL,
	"max_pct" numeric(5, 2) NOT NULL,
	"summary" text NOT NULL,
	"breakdown" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "buy_estimates_offer_idx" ON "buy_estimates" USING btree ("offer_id","created_at");
