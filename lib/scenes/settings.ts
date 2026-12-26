// The scene photo switches, in app_settings (edited at /admin/scenes).
//   show   buyers see the photos. This is THE off switch.
//   make   new photos are made on the hour.
//   off    families switched off one at a time, and "older" for older postcards.
// Both switches start off. A missing or broken row means off.
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { appSettings } from "@/db/schema";
import { FAMILIES, OLDER } from "./choose";

const KEY = "scenePhotos";
export type SceneSettings = { show: boolean; make: boolean; off: string[] };

export function normalizeSceneSettings(v: unknown): SceneSettings {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const known = new Set<string>([...FAMILIES.map((f) => f.key), OLDER.key]);
  return {
    show: o.show === true,
    make: o.make === true,
    off: Array.isArray(o.off) ? [...new Set(o.off.map(String))].filter((k) => known.has(k)) : [],
  };
}

export async function getSceneSettings(): Promise<SceneSettings> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, KEY)).limit(1);
  return normalizeSceneSettings(row?.value);
}

export async function setSceneSettings(v: unknown): Promise<SceneSettings> {
  const value = normalizeSceneSettings(v);
  await db.insert(appSettings).values({ key: KEY, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
  return value;
}
