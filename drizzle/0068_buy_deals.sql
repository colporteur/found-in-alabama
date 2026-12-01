ALTER TABLE "buy_offers" ADD COLUMN IF NOT EXISTS "offer_amount" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "buy_offers" ADD COLUMN IF NOT EXISTS "agreed_amount" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "buy_offers" ADD COLUMN IF NOT EXISTS "shipping_payer" text;--> statement-breakpoint
ALTER TABLE "buy_offers" ADD COLUMN IF NOT EXISTS "shipping_cost" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "buy_offers" ADD COLUMN IF NOT EXISTS "tracking_number" text;--> statement-breakpoint
ALTER TABLE "buy_offers" ADD COLUMN IF NOT EXISTS "carrier" text;--> statement-breakpoint
ALTER TABLE "buy_offers" ADD COLUMN IF NOT EXISTS "meet_at" text;--> statement-breakpoint
ALTER TABLE "buy_offers" ADD COLUMN IF NOT EXISTS "moving_on" date;--> statement-breakpoint
ALTER TABLE "buy_offers" ADD COLUMN IF NOT EXISTS "received_on" date;--> statement-breakpoint
ALTER TABLE "buy_offers" ADD COLUMN IF NOT EXISTS "deal_note" text;--> statement-breakpoint
ALTER TABLE "buy_offers" ADD COLUMN IF NOT EXISTS "stage_at" timestamp;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "buy_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"offer_id" uuid NOT NULL REFERENCES "buy_offers"("id") ON DELETE cascade,
	"amount" numeric(10, 2) NOT NULL,
	"method" text,
	"note" text,
	"paid_on" date NOT NULL,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "buy_payments_offer_idx" ON "buy_payments" USING btree ("offer_id","paid_on");
