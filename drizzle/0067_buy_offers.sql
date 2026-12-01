CREATE TABLE IF NOT EXISTS "buy_offers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"seller_name" text NOT NULL,
	"seller_email" text NOT NULL,
	"seller_city" text,
	"seller_state" text,
	"seller_zip" text,
	"description" text NOT NULL,
	"asking_price" numeric(10, 2),
	"wants_offer" boolean DEFAULT false NOT NULL,
	"shipping_included" boolean,
	"est_weight_lb" numeric(7, 1),
	"handover" text,
	"pay_pref" text,
	"owns_confirmed_at" timestamp,
	"photos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"ip_hash" text,
	"case_id" uuid,
	"alert_sent_at" timestamp,
	"confirm_sent_at" timestamp,
	"submitted_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "buy_offers_status_idx" ON "buy_offers" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "buy_offers_case_idx" ON "buy_offers" USING btree ("case_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "buy_offers_seller_idx" ON "buy_offers" USING btree ("site","seller_email");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "buy_offers_ip_idx" ON "buy_offers" USING btree ("ip_hash","created_at");
