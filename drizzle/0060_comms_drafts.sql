ALTER TABLE "comms_cases" ADD COLUMN IF NOT EXISTS "draft_text" text;--> statement-breakpoint
ALTER TABLE "comms_cases" ADD COLUMN IF NOT EXISTS "draft_by" text;--> statement-breakpoint
ALTER TABLE "comms_cases" ADD COLUMN IF NOT EXISTS "draft_at" timestamp;
