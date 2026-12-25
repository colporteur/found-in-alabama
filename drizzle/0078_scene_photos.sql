-- SCENE-1: "in a scene" photos for Todd's own sites (docs/SCENES.md). One row
-- per listing draft: a finished photo, or why there isn't one. Nothing here
-- reaches Nifty, eBay or any other marketplace.
CREATE TABLE IF NOT EXISTS "scene_photos" (
	"draft_id" uuid PRIMARY KEY NOT NULL REFERENCES "listing_drafts"("id") ON DELETE cascade,
	"status" text NOT NULL,
	"family" text,
	"scene_id" text,
	"url" text,
	"width" integer,
	"height" integer,
	"sizes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"pieces" integer DEFAULT 1 NOT NULL,
	"reason" text,
	"version" integer NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "scene_photos_status_idx" ON "scene_photos" USING btree ("status","updated_at");
