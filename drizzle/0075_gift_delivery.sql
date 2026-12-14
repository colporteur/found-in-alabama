-- GIFT-1 bounce alerts: which Resend email carried the code, and what
-- became of it (checked by /api/cron/gift).
ALTER TABLE "gift_cards" ADD COLUMN IF NOT EXISTS "recipient_email_id" text;--> statement-breakpoint
ALTER TABLE "gift_cards" ADD COLUMN IF NOT EXISTS "delivery_status" text;--> statement-breakpoint
ALTER TABLE "gift_cards" ADD COLUMN IF NOT EXISTS "delivery_checked_at" timestamp;--> statement-breakpoint
ALTER TABLE "gift_cards" ADD COLUMN IF NOT EXISTS "bounced_at" timestamp;--> statement-breakpoint
ALTER TABLE "gift_cards" ADD COLUMN IF NOT EXISTS "bounce_alert_at" timestamp;
