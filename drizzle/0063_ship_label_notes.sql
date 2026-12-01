CREATE TABLE IF NOT EXISTS "ship_label_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue" text NOT NULL,
	"order_ref" text NOT NULL,
	"label_via" text,
	"label_via_at" timestamp,
	"tracking_checked_at" timestamp,
	"tracking_checks" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ship_label_notes_order_idx" ON "ship_label_notes" USING btree ("venue","order_ref");
