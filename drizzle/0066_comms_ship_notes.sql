CREATE TABLE IF NOT EXISTS "comms_ship_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ship_order_id" uuid NOT NULL,
	"buyer_username" text,
	"ebay_item_id" text,
	"item_title" text,
	"body" text,
	"status" text DEFAULT 'ready' NOT NULL,
	"reason" text,
	"venue_message_id" text,
	"case_id" uuid,
	"sent_at" timestamp,
	"sent_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "comms_ship_notes_order_idx" ON "comms_ship_notes" USING btree ("ship_order_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "comms_ship_notes_status_idx" ON "comms_ship_notes" USING btree ("status","created_at");
