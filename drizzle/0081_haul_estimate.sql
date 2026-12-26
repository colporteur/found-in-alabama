ALTER TABLE "acquisitions" ADD COLUMN IF NOT EXISTS "expected_listings" integer;--> statement-breakpoint
ALTER TABLE "acquisitions" ADD COLUMN IF NOT EXISTS "paid_with" text;
