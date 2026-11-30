CREATE TABLE IF NOT EXISTS "comms_offers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue" text NOT NULL,
	"venue_offer_id" text NOT NULL,
	"item_ref" text,
	"title" text,
	"buyer" text,
	"amount" numeric(10, 2) NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"asking" numeric(10, 2),
	"original" numeric(10, 2),
	"listed_at" timestamp,
	"floor" numeric(10, 2),
	"verdict" text NOT NULL,
	"reason" text,
	"status" text DEFAULT 'open' NOT NULL,
	"acted_by" text,
	"acted_at" timestamp,
	"error" text,
	"expires_at" timestamp,
	"case_id" uuid REFERENCES "comms_cases"("id") ON DELETE set null,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "comms_offers_venue_offer_idx" ON "comms_offers" USING btree ("venue","venue_offer_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "comms_offers_status_idx" ON "comms_offers" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "comms_offers_case_idx" ON "comms_offers" USING btree ("case_id");
