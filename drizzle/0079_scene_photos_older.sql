-- SCENE-2: scene photos for older postcards, listed before FIA kept the scans
-- (docs/SCENES.md). One row per eBay listing. Own sites only, like 0078.
CREATE TABLE IF NOT EXISTS "scene_photos_older" (
	"item_id" text PRIMARY KEY NOT NULL,
	"status" text NOT NULL,
	"family" text,
	"scene_id" text,
	"url" text,
	"width" integer,
	"height" integer,
	"sizes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"size_from" text,
	"reason" text,
	"source" text NOT NULL,
	"version" integer NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "scene_photos_older_status_idx" ON "scene_photos_older" USING btree ("status","updated_at");
