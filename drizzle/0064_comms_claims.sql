CREATE TABLE IF NOT EXISTS "comms_claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ship_order_id" uuid NOT NULL,
	"case_id" uuid,
	"route" text NOT NULL,
	"reason" text DEFAULT 'lost' NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"amount" numeric(10, 2),
	"earliest_at" timestamp,
	"latest_at" timestamp,
	"filed_at" timestamp,
	"claim_ref" text,
	"paid_amount" numeric(10, 2),
	"note" text,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "comms_claims_order_idx" ON "comms_claims" USING btree ("ship_order_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "comms_claims_status_idx" ON "comms_claims" USING btree ("status","latest_at");
