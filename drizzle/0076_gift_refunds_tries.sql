-- GIFT-1: refunds back onto a certificate, and a limit on wrong codes.
-- refunded_cents sits on the redemption row so a refund can never exceed
-- what that order took from that certificate, even if pressed twice.
ALTER TABLE "gift_card_tx" ADD COLUMN IF NOT EXISTS "refunded_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "gift_code_tries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ip_hash" text NOT NULL,
	"at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "gift_code_tries_ip_idx" ON "gift_code_tries" USING btree ("ip_hash","at");
