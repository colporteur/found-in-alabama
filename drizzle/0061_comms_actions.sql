ALTER TABLE "comms_cases" ADD COLUMN IF NOT EXISTS "ext_sig" text;--> statement-breakpoint
ALTER TABLE "comms_cases" ADD COLUMN IF NOT EXISTS "ext_checked_at" timestamp;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "comms_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" uuid NOT NULL REFERENCES "comms_cases"("id") ON DELETE cascade,
	"type" text DEFAULT 'send_reply' NOT NULL,
	"venue" text NOT NULL,
	"body" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"approved_by" text,
	"approved_at" timestamp DEFAULT now() NOT NULL,
	"started_at" timestamp,
	"finished_at" timestamp,
	"attempts" integer DEFAULT 0 NOT NULL,
	"note" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "comms_actions_status_idx" ON "comms_actions" USING btree ("status","approved_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "comms_actions_case_idx" ON "comms_actions" USING btree ("case_id","created_at");
