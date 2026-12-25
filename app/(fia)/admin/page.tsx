// Admin dashboard — a grouped launcher for every tool in the admin.
// The top nav carries the daily drivers; this page makes sure nothing
// we've built is more than one click away.

import { auth } from "@/auth";
import { db, items } from "@/db";
import { emailMessages, tesOrders } from "@/db/schema";
import { and, count, eq, isNull } from "drizzle-orm";
import Link from "next/link";

export default async function AdminDashboard() {
  const session = await auth();

  const [activeRow] = await db
    .select({ count: count() })
    .from(items)
    .where(eq(items.status, "active"));
  const [soldRow] = await db
    .select({ count: count() })
    .from(items)
    .where(eq(items.status, "sold"));
  const [delistRow] = await db
    .select({ count: count() })
    .from(tesOrders)
    .where(
      and(eq(tesOrders.status, "paid"), eq(tesOrders.delistStatus, "pending"))
    );
  const needsDelist = delistRow?.count ?? 0;
  const [unreadMailRow] = await db
    .select({ count: count() })
    .from(emailMessages)
    .where(and(isNull(emailMessages.readAt), isNull(emailMessages.archivedAt)));
  const unreadMail = unreadMailRow?.count ?? 0;

  return (
    <section className="container-content py-12">
      <p className="text-xs uppercase tracking-wider text-brand-earth mb-3">
        Welcome back
      </p>
      <h1 className="font-marker text-4xl md:text-5xl mb-8">
        Hi, {session?.user?.email?.split("@")[0]}.
      </h1>

      <div className="grid gap-4 sm:grid-cols-3 max-w-2xl mb-12">
        <Stat label="Active inventory" value={activeRow?.count ?? 0} />
        <Stat label="Sold" value={soldRow?.count ?? 0} />
        <Link
          href="/admin/tes-orders"
          className={`block border rounded-lg p-5 transition-colors ${
            needsDelist > 0
              ? "bg-red-50 border-red-300 hover:border-red-500"
              : "bg-white border-brand-ink/15 hover:border-brand-yellow"
          }`}
        >
          <p className="text-xs uppercase tracking-wider text-brand-ink/50 mb-2">
            TES delists pending
          </p>
          <p
            className={`font-marker text-3xl ${
              needsDelist > 0 ? "text-red-700" : ""
            }`}
          >
            {needsDelist}
          </p>
        </Link>
      </div>

      <Group title="Sourcing">
        <Tool
          href="/admin/bolo"
          title="Discontinued BOLO"
          desc="Discontinued cleaners, soaps, air fresheners and beauty products that resell high, with thumbnails, comps and live eBay counts. Built for the aisle."
        />
      </Group>

      <Group title="Journal & content">
        <Tool
          href="/admin/draft"
          title="Draft a haul"
          desc="Photos + typed or spoken story → Claude writes the journal post."
        />
        <Tool
          href="/admin/drafts"
          title="Saved drafts"
          desc="Hauls captured but not yet generated or published."
        />
        <Tool
          href="/admin/journal"
          title="Published posts"
          desc="Edit haul posts that are already live on the site."
        />
      </Group>

      <Group title="eBay store">
        <Tool
          href="/admin/ebay/workbench"
          title="Workbench"
          desc="Every listing with SKU classes and last-action dates. Check items, apply wiggles or substantive changes."
        />
        <Tool
          href="/admin/ebay/enhance"
          title="Expert Enhance"
          desc="Batch dashboard: create batches by filter, watch the queue, track AI spend."
        />
        <Tool
          href="/admin/ebay/enhance/history"
          title="Change history & rollback"
          desc="Every mutation the pipeline made, with per-item, per-batch, and 24h rollback."
        />
        <Tool
          href="/admin/ebay/auto-categorize"
          title="Auto-categorize"
          desc='One-button Claude re-categorization of listings stuck in "Other." Also runs automatically on the cron.'
        />
        <Tool
          href="/admin/ebay/subcategories"
          title="Subcategory analyzer"
          desc="Propose data-driven subcategories for crowded store categories from real listing titles."
        />
        <Tool
          href="/admin/ebay/categories"
          title="Store categories"
          desc="Sync the category tree from eBay and flag Alabama-related ones."
        />
        <Tool
          href="/admin/ebay/sales"
          title="Sales & promotions"
          desc="Markdown sales, order discounts, and vouchers."
        />
        <Tool
          href="/admin/ebay/storefront"
          title="Storefront kit"
          desc="Billboard, logo, category tiles, banners and About text for the eBay store, with an upload checklist."
        />
        <Tool
          href="/admin/ebay/newsletters"
          title="Store newsletters"
          desc="Draft eBay Store newsletters from your hauls and schedule them on eBay when you approve."
        />
        <Tool
          href="/admin/ebay/connect"
          title="eBay connection"
          desc="API credentials and token status."
        />
      </Group>

      <Group title="The Ephemeral State">
        <Tool
          href="/admin/hip-readiness"
          title="HipPostcard readiness"
          desc="Review selected inventory, compare existing Hip listings, and find items needing categories or listing details."
        />
        <Tool
          href="/admin/tes-orders"
          title="TES orders & delist queue"
          desc="Paid orders with packing details; red until every item is delisted from Nifty (the extension usually handles it)."
        />
        <Tool
          href="/admin/tes-featured"
          title="Featured categories"
          desc="The home-page featured bar: categories, Explore by State, and custom groups like Collectible Niches."
        />
        <Tool
          href="/admin/ebay/categories"
          title="Segment & shipping flags"
          desc='Same store-categories page: the "Ephemeral" toggle picks what TES sells; the Ship dropdown sets paper/media/bulky.'
        />
        <Tool
          href="https://theephemeralstate.com"
          title="View the site ↗"
          desc="theephemeralstate.com — the storefront itself, as buyers see it."
        />
      </Group>

      <Group title="Revelry & Reverence (not live yet)">
        <Tool
          href="/rnr"
          title="Storefront preview"
          desc="The storefront as it is being built. Only visible while you are signed in; shoppers get a not-found page until launch."
        />
        <Tool
          href="/admin/rnr"
          title="Store preview"
          desc="What the store would contain from the flags so far: counts per shelf, religious-flag suggestions to approve, and the proposed Hymnals, Bibles and Church Cookbooks sections."
        />
        <Tool
          href="/admin/ebay/categories"
          title="Segment flags"
          desc='Same store-categories page: the "R&R" toggle picks what Revelry & Reverence sells. Flag a parent and its children ride along.'
        />
      </Group>

      <Group title="Marketing">
        <Tool
          href="/admin/social"
          title="Social copy"
          desc="Generate per-channel posts for hauls, items, and sales."
        />
        <Tool
          href="/admin/social/queue"
          title="Social queue"
          desc="Scheduled, posted, and failed drafts across all channels."
        />
        <Tool
          href="/admin/settings/posting"
          title="Posting connections"
          desc="BlueSky, Pinterest, and Publer account status."
        />
        <Tool
          href="/admin/newsletter"
          title="Newsletter subscribers"
          desc="Signup list, confirmations, and CSV export."
        />
        <Tool
          href="/admin/newsletter/drafts"
          title="Newsletter drafts"
          desc="Generate, edit, and send the monthly newsletter."
        />
      </Group>

      <Group title="Mail">
        <Tool
          href="/admin/mail"
          title={unreadMail > 0 ? `Inbox (${unreadMail} unread)` : "Inbox"}
          desc="Mail sent to your foundinalabama.com / theephemeralstate.com addresses that are set to the site inbox."
        />
        <Tool
          href="/admin/mail/addresses"
          title="Email addresses"
          desc="Create addresses on either domain; deliver to the site inbox, forward to another address, or both."
        />
      </Group>

      <Group title="Data & setup">
        <Tool
          href="/admin/inventory"
          title="Inventory browser"
          desc="Search and filter every item — active, sold, delisted — by venue, bin, price and age; open one to edit its title, bin, status, notes and cost."
        />
        <Tool
          href="/admin/registry"
          title="Item registry"
          desc="One record per item with every venue listing — cross-venue coverage and the review queue."
        />
        <Tool
          href="/admin/listings"
          title="Listings"
          desc="Items sent from the Scans page or started by hand, on their way to becoming listings."
        />
        <Tool
          href="/admin/ship"
          title="To ship"
          desc="Every venue's sales in one queue: printable pick list by bin, then packed and shipped."
        />
        <Tool
          href="/admin/scenes"
          title="Scene photos"
          desc="Your real scans framed, on an easel or on a wall, shown second on your own sites. On/off switch, and hide any one photo."
        />
        <Tool
          href="/admin/labels"
          title="Inventory labels"
          desc="DYMO 57 × 32 mm labels (title, logo, price) for live items by title or bin, or new listings at intake."
        />
        <Tool
          href="/admin/books"
          title="Books"
          desc="Profit per sale by month — fees, postage, item cost — hauls, and a CSV for tax time."
        />
        <Tool
          href="/admin/connect"
          title="Ask the business"
          desc="Connect Claude (read-only) so you can ask questions about sales, inventory, bins, hauls and the books from any chat."
        />
        <Tool
          href="/admin/stale"
          title="Shake-up"
          desc="Every 180 days a live item comes due for one fresh action: new title + specifics, markdown, new description, or a lot."
        />
        <Tool
          href="/admin/sales"
          title="Sale detection"
          desc="Every sale on every venue, matched to its item, and whether its other listings came down (shadow mode)."
        />
        <Tool
          href="/admin/ai-models"
          title="AI Models"
          desc="Gateway routing table: which model each alias and app uses. Swap models with no deploy."
        />
        <Tool
          href="/admin/api-keys"
          title="API keys"
          desc="Keys for the Chrome extension's inventory capture."
        />
      </Group>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="bg-white border border-brand-ink/15 rounded-lg p-5">
      <p className="text-xs uppercase tracking-wider text-brand-ink/50 mb-2">
        {label}
      </p>
      <p className="font-marker text-3xl">{value.toLocaleString()}</p>
    </div>
  );
}

function Group({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-10">
      <h2 className="text-xs uppercase tracking-wider text-brand-earth mb-3">
        {title}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </div>
  );
}

function Tool({
  href,
  title,
  desc,
}: {
  href: string;
  title: string;
  desc: string;
}) {
  return (
    <Link
      href={href}
      className="block bg-white border border-brand-ink/15 hover:border-brand-yellow rounded-lg p-4 transition-colors"
    >
      <p className="font-medium mb-1">{title} →</p>
      <p className="text-sm text-brand-ink/70 leading-relaxed">{desc}</p>
    </Link>
  );
}
