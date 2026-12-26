# Sold pieces and the way back (SOLD-1)

**Sold section.** Every category page on the three stores ends with "Already sold", newest first, with a jump link at the top. Each piece shows its photo, title and a "Sold Dec 12, 2026" badge (Alabama time). No price, no marketplace, no link.

- `sold_items` (migration 0080) keeps title, shelves and photo. It is needed because the full eBay sweep deletes listings that have left eBay. Status and sold date are read live from `registry_items`, so a canceled sale drops out by itself.
- `/api/cron/sold` (hourly, :46) adds new sales and copies each photo to R2 as `sold/<registry id>.jpg`. The shelf comes from the eBay mirror, else the FIA draft, else the Nifty capture. A sale with no shelf or no photo is skipped.
- History starts May 29, 2026. Earlier sales have no category on record.
- A category with nothing in stock has no page, so its sold pieces don't show until it is restocked.
- To take one piece out of the section, set the item to archived in FIA.

**The way back.** `ShelfMemory` goes on any page of item cards. When a card is opened it saves the page, its name and the scroll position in the shopper's own browser. `BackLinks` on the product page then shows "Back to Railroads". Without that it shows "More in Railroads", the item's own shelf. Nothing goes in the web address, so product pages stay cacheable.
