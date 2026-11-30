CREATE TABLE IF NOT EXISTS "comms_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue" text NOT NULL,
	"kind" text DEFAULT 'message' NOT NULL,
	"state" text DEFAULT 'needs_reply' NOT NULL,
	"buyer_username" text,
	"title" text,
	"venue_thread_id" text NOT NULL,
	"ref_type" text,
	"ref_id" text,
	"latest_venue_message_id" text,
	"last_inbound_at" timestamp,
	"last_outbound_at" timestamp,
	"last_message_at" timestamp,
	"preview" text,
	"unread" integer DEFAULT 0 NOT NULL,
	"due_at" timestamp,
	"snooze_until" timestamp,
	"resolved_at" timestamp,
	"note" text,
	"updated_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "comms_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" uuid NOT NULL REFERENCES "comms_cases"("id") ON DELETE cascade,
	"source" text NOT NULL,
	"direction" text NOT NULL,
	"venue_message_id" text NOT NULL,
	"sender" text,
	"subject" text,
	"body" text,
	"media" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sent_at" timestamp,
	"sent_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "comms_cases_thread_uq" ON "comms_cases" USING btree ("venue","venue_thread_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "comms_cases_state_idx" ON "comms_cases" USING btree ("state","last_message_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "comms_cases_buyer_idx" ON "comms_cases" USING btree ("buyer_username");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "comms_messages_venue_uq" ON "comms_messages" USING btree ("case_id","venue_message_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "comms_messages_case_idx" ON "comms_messages" USING btree ("case_id","sent_at");
