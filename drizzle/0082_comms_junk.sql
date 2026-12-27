-- JUNK-1: the inbox's Junk button (lib/comms/junk.ts). New tables only, so
-- the inbox keeps working whether this runs before or after the deploy.
CREATE TABLE IF NOT EXISTS "comms_junk_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue" text NOT NULL,
	"sender" text DEFAULT '' NOT NULL,
	"pattern" text NOT NULL,
	"status" text DEFAULT 'on' NOT NULL,
	"origin" text DEFAULT 'todd' NOT NULL,
	"reason" text,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "comms_junk_rules_uq" ON "comms_junk_rules" USING btree ("venue","sender","pattern");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "comms_junk_samples" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" uuid NOT NULL REFERENCES "comms_cases"("id") ON DELETE cascade,
	"venue" text NOT NULL,
	"kind" text NOT NULL,
	"sender" text DEFAULT '' NOT NULL,
	"subject" text,
	"excerpt" text,
	"rule_id" uuid REFERENCES "comms_junk_rules"("id") ON DELETE set null,
	"marked_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"reviewed_at" timestamp,
	"review_note" text
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "comms_junk_samples_case_uq" ON "comms_junk_samples" USING btree ("case_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "comms_junk_hits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rule_id" uuid NOT NULL REFERENCES "comms_junk_rules"("id") ON DELETE cascade,
	"message_id" uuid REFERENCES "email_messages"("id") ON DELETE cascade,
	"case_id" uuid REFERENCES "comms_cases"("id") ON DELETE cascade,
	"subject" text,
	"at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "comms_junk_hits_message_uq" ON "comms_junk_hits" USING btree ("message_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "comms_junk_hits_case_uq" ON "comms_junk_hits" USING btree ("case_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "comms_junk_hits_rule_idx" ON "comms_junk_hits" USING btree ("rule_id","at");
