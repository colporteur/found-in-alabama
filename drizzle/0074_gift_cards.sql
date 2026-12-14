-- GIFT-1: gift certificates sold on the three storefronts. A certificate is
-- stored money, not a discount: gift_cards holds what can be spent now and
-- gift_card_tx is the record of everything that changed it.
CREATE TABLE IF NOT EXISTS "gift_cards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"site" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"balance_cents" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"buyer_name" text,
	"buyer_email" text,
	"recipient_name" text,
	"recipient_email" text,
	"from_name" text,
	"message" text,
	"delivery" text DEFAULT 'email' NOT NULL,
	"mail_to" jsonb,
	"send_on" date,
	"source_order_id" uuid,
	"issued_at" timestamp,
	"expires_at" timestamp,
	"recipient_sent_at" timestamp,
	"buyer_sent_at" timestamp,
	"mailed_at" timestamp,
	"note" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "gift_cards_code_unique" UNIQUE("code"),
	CONSTRAINT "gift_cards_balance_check" CHECK ("balance_cents" >= 0)
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "gift_card_tx" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"card_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"order_id" uuid,
	"hold_expires_at" timestamp,
	"note" text,
	"at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "gift_cards_status_idx" ON "gift_cards" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "gift_cards_order_idx" ON "gift_cards" USING btree ("source_order_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "gift_cards_send_idx" ON "gift_cards" USING btree ("send_on") WHERE "recipient_sent_at" IS NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "gift_card_tx_card_idx" ON "gift_card_tx" USING btree ("card_id","at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "gift_card_tx_order_idx" ON "gift_card_tx" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "gift_card_tx_hold_idx" ON "gift_card_tx" USING btree ("hold_expires_at") WHERE "kind" = 'hold';
--> statement-breakpoint
ALTER TABLE "tes_orders" ADD COLUMN IF NOT EXISTS "gift_paid" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "tes_orders" ADD COLUMN IF NOT EXISTS "gift_bought" numeric(10, 2);
