// Pure rules for the auto-capture queue (capture-queue.ts). No database.

/** How far back to look: older sends are left to the manual sync / Full inventory check. */
export const QUEUE_DAYS = 14;
/** Venues an item is normally on (eBay, Mercari, Poshmark, Depop, Whatnot). */
export const FULL_VENUES = 5;
/** Wait this long after a first capture before taking a second look. */
export const SECOND_LOOK_AFTER_MIN = 10;
/** A re-capture at least this long after the first counts as the second look. */
export const SECOND_LOOK_DONE_MIN = 15;

export type CaptureState = {
  captured: boolean;
  venues: number;
  /** Minutes since the first capture. */
  sinceFirstMin: number;
  /** Minutes between the first capture and the latest one. */
  recapturedAfterMin: number;
  sold: boolean;
};

/** Pure: does this sent item still need the capture to read it? */
export function needsCapture(s: CaptureState): boolean {
  if (!s.captured) return true;
  if (s.sold) return false; // the Sold view sync owns sold items
  if (s.venues >= FULL_VENUES) return false;
  if (s.recapturedAfterMin >= SECOND_LOOK_DONE_MIN) return false; // looked twice: that's all the venues it has
  return s.sinceFirstMin >= SECOND_LOOK_AFTER_MIN;
}
