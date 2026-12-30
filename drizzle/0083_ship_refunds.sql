-- SHIP-REFUND: shipping given back when one buyer's separate orders went out
-- in one package (lib/fulfillment/refunds.ts). New table only.
CREATE TABLE IF NOT EXISTS "ship_refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue" text NOT NULL,
	"buyer_username" text,
	"buyer_name" text,
	"order_ids" uuid[] NOT NULL,
	"orders" jsonb NOT NULL,
	"shipping_paid" numeric(10, 2) NOT NULL,
	"shipping_cost" numeric(10, 2) NOT NULL,
	"refund" numeric(10, 2) NOT NULL,
	"refunded_on" date NOT NULL,
	"voided_at" timestamp,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ship_refunds_orders_idx" ON "ship_refunds" USING gin ("order_ids");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ship_refunds_day_idx" ON "ship_refunds" USING btree ("refunded_on");
