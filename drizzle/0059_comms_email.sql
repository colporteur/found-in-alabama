ALTER TABLE "comms_cases" ADD COLUMN IF NOT EXISTS "open_url" text;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "comms_email_log" (
	"message_id" uuid PRIMARY KEY NOT NULL REFERENCES "email_messages"("id") ON DELETE cascade,
	"venue" text NOT NULL,
	"kind" text NOT NULL,
	"attention" boolean DEFAULT false NOT NULL,
	"username" text,
	"title" text,
	"amount" numeric(10, 2),
	"case_id" uuid REFERENCES "comms_cases"("id") ON DELETE set null,
	"at" timestamp,
	"scanned_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "comms_email_log_feed_idx" ON "comms_email_log" USING btree ("attention","at");
