CREATE TABLE IF NOT EXISTS "comms_problems" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"keys" text[] DEFAULT '{}' NOT NULL,
	"venue" text NOT NULL,
	"kind" text NOT NULL,
	"source" text NOT NULL,
	"kind_by" text,
	"ship_order_id" uuid,
	"order_ref" text,
	"ebay_item_id" text,
	"item_title" text,
	"case_id" uuid,
	"opened_at" timestamp NOT NULL,
	"escalated" boolean DEFAULT false NOT NULL,
	"refunded" numeric(10, 2),
	"closed_at" timestamp,
	"dismissed" boolean DEFAULT false NOT NULL,
	"note" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "comms_problems_order_idx" ON "comms_problems" USING btree ("ship_order_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "comms_problems_opened_idx" ON "comms_problems" USING btree ("opened_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "comms_problems_keys_idx" ON "comms_problems" USING gin ("keys");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "comms_problem_scans" (
	"case_id" uuid PRIMARY KEY NOT NULL,
	"scanned_at" timestamp DEFAULT now() NOT NULL
);
