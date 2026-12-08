// Saves a listing writer's "religious" answer onto the registry item
// (registry_items.is_religious, source "generator"). A decision Todd made
// by hand (source "manual" or "backfill") is never overwritten; the
// writer may change its own earlier answer on a revision.

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { generatorFlag } from "./religious";

export async function saveGeneratorFlag(
  registryItemId: string | null | undefined,
  title: string | null | undefined,
  religious: boolean | null | undefined
): Promise<void> {
  const value = generatorFlag(title, religious);
  if (!registryItemId || value === null) return;
  try {
    await db.execute(sql`
      UPDATE registry_items SET is_religious = ${value}, religious_source = 'generator', updated_at = now()
      WHERE id = ${registryItemId}::uuid AND (is_religious IS NULL OR religious_source = 'generator')`);
  } catch (err) {
    // Never fail a listing save over this.
    console.error("[rnr flag] could not save the religious flag", err);
  }
}
