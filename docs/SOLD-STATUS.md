# When an item counts as sold (Jan 2027)

**The problem.** Sold items went back to "available" on the haul pages. Nifty
keeps an item under its Listed tab while any marketplace still says Listed, and
the suspended Etsy shop says that forever. A scan of Listed brought sold items
back in as active, and the hourly sync believed it over FIA's own sale record.
Folding an eBay-only duplicate into its Nifty item also dropped the sale's link.

**The rule** (`lib/registry/sold-rule.ts`). Sold if either is true:

1. Nifty says Sold, or one marketplace says Sold and every other one except
   Etsy says Sold or Delisted.
2. FIA has a matched sale that still stands.

A sale stops standing when the item is in stock on eBay and the sale was on
eBay, or that listing started after the sale (a return, relisted), or it has
several units. A listing left up after a sale elsewhere is a missed delist.

**A returned item** comes back once it is relisted on eBay and Nifty's Listed
view has been synced. To do it by hand, set the status to live in
`/admin/inventory`; a status set by hand always wins.

**Where it applies:** the capture endpoint, the registry sync (which also marks
the `items` row sold, since haul pages, product pages and newsletters read
that), and checkout on all three stores (`lib/tes/live-check.ts`), which
refuses an item with a standing sale even if eBay still shows it in stock.

Tests: `npx tsx --test lib/registry/sold-rule.test.mts`
