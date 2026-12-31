import {
  pgTable,
  text,
  timestamp,
  integer,
  jsonb,
  primaryKey,
  uuid,
  index,
  boolean,
  numeric,
  uniqueIndex,
  date,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { AdapterAccountType } from "next-auth/adapters";

// ─── Inventory ────────────────────────────────────────────────────────────────

// Items captured from Nifty.ai by the Chrome extension. Title is the primary
// stable identifier across recreates. SKU is a storage bin code (not unique).
// niftyId is captured if Nifty exposes one in the inventory page DOM.

export const items = pgTable(
  "items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    niftyId: text("nifty_id").unique(),
    title: text("title").notNull(),
    titleNormalized: text("title_normalized").notNull(), // lowercased, trimmed — used for matching CSV exports
    // Public URL segment for /products/{slug}. Generated at capture time
    // from title; nullable for back-compat with rows captured before
    // Phase 3A (the next sync fills them in).
    slug: text("slug").unique(),
    sku: text("sku"),
    quantity: integer("quantity").default(1).notNull(),
    status: text("status", { enum: ["active", "sold"] })
      .default("active")
      .notNull(),
    heroImage: text("hero_image"),
    price: numeric("price", { precision: 10, scale: 2 }),
    marketplaceUrls: jsonb("marketplace_urls")
      .$type<Partial<Record<MarketplaceKey, string>>>()
      .default({})
      .notNull(),
    niftyImportedAt: timestamp("nifty_imported_at"), // from CSV export "Imported/Created At"
    capturedAt: timestamp("captured_at").defaultNow().notNull(),
    lastSeenInExportAt: timestamp("last_seen_in_export_at"),
    // Phase 2C-1: derived from Nifty privateNotes when it matches a published
    // journal post slug. Used to link items to their haul story.
    haulPostSlug: text("haul_post_slug"),
    // Phase 3B: cached eBay store category ID for "See similar items"
    // on the product page. Populated either by joining ebayListings
    // (free) or by a one-shot Haiku call on first product-page visit.
    ebayStoreCategoryId: text("ebay_store_category_id"),
    // Phase 2C-1: Nifty's own "sold at" timestamp. Captured verbatim so we
    // can show "Sold on June 5" on the haul page.
    soldAt: timestamp("sold_at"),
    // Phase 2C-1: which marketplace converted the sale ("ebay" / "etsy" /
    // "poshmark" / "mercari" / "depop" / "whatnot"). Derived from the
    // marketplaceMetadata block — whichever platform's status was "SOLD".
    soldOnMarketplace: text("sold_on_marketplace"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    titleNormalizedIdx: index("items_title_normalized_idx").on(t.titleNormalized),
    statusIdx: index("items_status_idx").on(t.status),
    haulPostSlugIdx: index("items_haul_post_slug_idx").on(t.haulPostSlug),
    slugIdx: index("items_slug_idx").on(t.slug),
  })
);

export type MarketplaceKey =
  | "ebay"
  | "etsy"
  | "poshmark"
  | "mercari"
  | "depop"
  | "whatnot";

// API keys for the Chrome extension to authenticate POSTs to /api/items.
// Each key gets hashed before storage; the plaintext is shown once at creation.

export const apiKeys = pgTable("api_keys", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  prefix: text("prefix").notNull(), // first 8 chars of the key, for display
  createdAt: timestamp("created_at").defaultNow().notNull(),
  lastUsedAt: timestamp("last_used_at"),
  revokedAt: timestamp("revoked_at"),
});

// ─── eBay Tools ───────────────────────────────────────────────────────────────
// Tables backing the /admin/ebay re-categorization tool. eBay credentials
// (App ID, Cert ID, Dev ID, user token) live in .env.local — see
// PHASE-EBAY-1-SETUP.md. These tables only cache fetched data and decisions.

// Local cache of the seller's eBay Store custom category tree. Populated by
// "Sync categories" in the eBay tool. parentCategoryId is null for top-level
// nodes. CategoryID values are eBay-side numeric IDs stored as text.

export const ebayStoreCategories = pgTable(
  "ebay_store_categories",
  {
    categoryId: text("category_id").primaryKey(),
    parentCategoryId: text("parent_category_id"),
    name: text("name").notNull(),
    order: integer("order").default(0).notNull(),
    isAlabamaRelated: boolean("is_alabama_related").default(false).notNull(),
    isOtherBucket: boolean("is_other_bucket").default(false).notNull(),
    // The Ephemeral State segment (theephemeralstate.com). A category flagged
    // here — or any descendant of one — appears in the TES storefront.
    // Flag the "Found in Other States" parent once and all 50 state
    // children ride along. Manual edits survive re-syncs (same as Alabama).
    isEphemeralState: boolean("is_ephemeral_state").default(false).notNull(),
    // Revelry & Reverence segment (revelryandreverence.com). Same rule as
    // the Ephemeral State flag: a flagged category and all its descendants
    // belong to the store, and manual edits survive re-syncs. A category
    // may carry both flags (sheet music, church ephemera); lib/sites.ts
    // decides which site is the item's home.
    isRevelryReverence: boolean("is_revelry_reverence").default(false).notNull(),
    // With the R&R flag on: list the category in the R&R navigation as a
    // link to its home site's page, and keep its items out of R&R itself
    // (religious postcards stay a TES shelf). Children inherit.
    rnrLinkOut: boolean("rnr_link_out").default(false).notNull(),
    // Home site override: "fia" | "tes" | "rnr", or null for the default
    // order (TES, then R&R, then FIA). Children inherit. Only takes effect
    // when that site shows the item. See placeItem in lib/sites.ts.
    homeSite: text("home_site"),
    // Shipping class for The Ephemeral State cart: "paper" | "media" |
    // "bulky". An item's class is the heaviest class among its two store
    // categories (bulky > media > paper). Default paper — Todd flips the
    // book/magazine categories to media and plates/bottles/signs to bulky
    // in the categories admin.
    shipClass: text("ship_class").default("paper").notNull(),
    // Invoice stock line (COUPON-2): how a buyer of this category's items is
    // told about the rest ("over 4,300 postcards"). invoiceLabel replaces
    // the category name in that line; invoiceCountLevel "self" counts this
    // category (and its subcategories), "parent" starts from its parent.
    // Either way it climbs to the parent, then the whole store, until the
    // count reaches the minimum in the coupon settings.
    invoiceLabel: text("invoice_label"),
    invoiceCountLevel: text("invoice_count_level").default("self").notNull(),
    lastSyncedAt: timestamp("last_synced_at").defaultNow().notNull(),
  },
  (t) => ({
    parentIdx: index("ebay_store_categories_parent_idx").on(t.parentCategoryId),
    alabamaIdx: index("ebay_store_categories_alabama_idx").on(t.isAlabamaRelated),
    ephemeralIdx: index("ebay_store_categories_ephemeral_idx").on(
      t.isEphemeralState
    ),
    rnrIdx: index("ebay_store_categories_rnr_idx").on(t.isRevelryReverence),
  })
);

// Local cache of listings pulled for re-categorization. Only contains the
// subset matching our filter (StoreCategoryID = "Other", StoreCategory2ID
// empty) so the table stays small.

export const ebayListings = pgTable(
  "ebay_listings",
  {
    itemId: text("item_id").primaryKey(),
    sku: text("sku"),
    title: text("title").notNull(),
    primaryImageUrl: text("primary_image_url"),
    storeCategory1Id: text("store_category_1_id"),
    storeCategory2Id: text("store_category_2_id"),
    siteCategoryId: text("site_category_id"),
    siteCategoryName: text("site_category_name"),
    listingType: text("listing_type"),
    quantity: integer("quantity"),
    price: numeric("price", { precision: 10, scale: 2 }),
    description: text("description"),
    // All listing photo URLs (jsonb string array), captured by the full
    // sweep for the TES product-page gallery. primaryImageUrl stays the
    // single-thumbnail fast path.
    imageUrls: jsonb("image_urls"),
    // eBay item specifics (name -> values), fetched per listing by the
    // "Fetch details from eBay" tool on /admin/rnr (lib/rnr/specifics.ts).
    // itemSpecificsAt is stamped once a listing has been looked up.
    itemSpecifics: jsonb("item_specifics").$type<Record<string, string[]>>(),
    itemSpecificsAt: timestamp("item_specifics_at"),
    // Listing start date from GetSellerList ListingDetails.StartTime —
    // the age reference for stale-inventory sale tiers.
    startTime: timestamp("start_time"),
    lastSyncedAt: timestamp("last_synced_at").defaultNow().notNull(),
    // Workbench action tracking (Phase W1): stamped by the enhance queue
    // when a job COMPLETES (skips/failures don't count). "Wiggle" =
    // price_adjust / sku_rename; "substantive" = the AI + APR ops. See
    // WIGGLE_OPS / SUBSTANTIVE_OPS below. Backfilled once from
    // enhance_jobs history via /api/admin/enhance/backfill-last-actions.
    lastWiggleAt: timestamp("last_wiggle_at"),
    lastSubstantiveAt: timestamp("last_substantive_at"),
    // Autorun price bump (see enhance_autoruns + lib/enhance/autorun.ts).
    // priceAnchor is the item's "true" price — wiggles orbit it, so repeated
    // random adjustments never drift. Set on first autorun touch; re-anchored
    // automatically if the live price moves outside the wiggle band (manual
    // or APR reprice).
    priceAnchor: numeric("price_anchor", { precision: 10, scale: 2 }),
    /** Stamped when autorun SELECTS the item for a slice (cycle bookkeeping). */
    lastAutorunAt: timestamp("last_autorun_at"),
    // eBay business Shipping policy on the listing (Phase ESE-1), from
    // GetSellerList SellerProfiles.SellerShippingProfile. Powers the
    // Standard Envelope audit (lib/enhance/ese.ts): envelope policy +
    // ineligible eBay category = a listing to fix. shippingServices is the
    // raw ShippingService code list (jsonb string array) as a second key.
    shippingProfileId: text("shipping_profile_id"),
    shippingProfileName: text("shipping_profile_name"),
    shippingServices: jsonb("shipping_services"),
    // Phase FIA-SHOP-1: package weight + dimensions from the listing's
    // ShippingPackageDetails (set on calculated-shipping listings). Captured
    // free by the full sweep (GetSellerList ReturnAll). Null when eBay has
    // none — the FIA cart then falls back to the ship-class default weight.
    // Weight is the PACKED weight per unit, in ounces; dimensions in inches.
    pkgWeightOz: numeric("pkg_weight_oz", { precision: 8, scale: 2 }),
    pkgLengthIn: numeric("pkg_length_in", { precision: 6, scale: 2 }),
    pkgWidthIn: numeric("pkg_width_in", { precision: 6, scale: 2 }),
    pkgDepthIn: numeric("pkg_depth_in", { precision: 6, scale: 2 }),
    pkgIrregular: boolean("pkg_irregular"),
    // Mail facts (SHIP-2, lib/shipping/mail.ts), refreshed by the
    // search-index cron — NOT by the eBay sync, which leaves them alone.
    // mailSize "6x4" (long × short, inches) and where it came from:
    // "measured" (FIA draft), "title" ("8x10 photo") or "format" (postcard,
    // cabinet card, trading card…). mailSeFit: fits an eBay Standard
    // Envelope. stampOk: flat paper ≤ $20 that fits a USPS large envelope,
    // so FIA/TES can mail it with stamps instead of a parcel.
    mailSize: text("mail_size"),
    mailSizeSource: text("mail_size_source"),
    mailSeFit: boolean("mail_se_fit"),
    stampOk: boolean("stamp_ok"),
    mailCheckedAt: timestamp("mail_checked_at"),
  },
  (t) => ({
    storeCat1Idx: index("ebay_listings_store_cat1_idx").on(t.storeCategory1Id),
    storeCat2Idx: index("ebay_listings_store_cat2_idx").on(t.storeCategory2Id),
    lastWiggleIdx: index("ebay_listings_last_wiggle_idx").on(t.lastWiggleAt),
    lastSubstantiveIdx: index("ebay_listings_last_substantive_idx").on(
      t.lastSubstantiveAt
    ),
    lastAutorunIdx: index("ebay_listings_last_autorun_idx").on(t.lastAutorunAt),
  })
);

// Claude-generated re-categorization suggestions. status flow:
//   pending → auto-applied | applied | skipped | rejected.
// auto-applied = Claude's confidence cleared the auto-apply threshold and the
// change was pushed to eBay without explicit per-item review.

export const ebayCategorySuggestions = pgTable(
  "ebay_category_suggestions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    itemId: text("item_id")
      .notNull()
      .references(() => ebayListings.itemId, { onDelete: "cascade" }),
    suggestedCategory1Id: text("suggested_category_1_id"),
    suggestedCategory2Id: text("suggested_category_2_id"),
    confidence: numeric("confidence", { precision: 4, scale: 3 }).notNull(),
    reasoning: text("reasoning"),
    status: text("status", {
      enum: ["pending", "auto-applied", "applied", "skipped", "rejected"],
    })
      .default("pending")
      .notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    decidedAt: timestamp("decided_at"),
  },
  (t) => ({
    itemIdx: index("ebay_category_suggestions_item_idx").on(t.itemId),
    statusIdx: index("ebay_category_suggestions_status_idx").on(t.status),
  })
);

// Cached promotion/sale records that we've created via the Sell Marketing
// API. ebayPromotionId is null until eBay confirms creation. Status mirrors
// eBay's promotion lifecycle (DRAFT → SCHEDULED → RUNNING → ENDED), with
// FAILED added for our local error state.

export const ebaySales = pgTable(
  "ebay_sales",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    saleType: text("sale_type", {
      enum: [
        "MARKDOWN_CATEGORY",
        "MARKDOWN_SKU",
        "ORDER_DISCOUNT",
        "CODELESS_VOUCHER",
      ],
    }).notNull(),
    ebayPromotionId: text("ebay_promotion_id"),
    status: text("status", {
      enum: ["DRAFT", "SCHEDULED", "RUNNING", "PAUSED", "ENDED", "FAILED"],
    })
      .default("DRAFT")
      .notNull(),
    name: text("name").notNull(),
    description: text("description"),
    discountPercent: numeric("discount_percent", { precision: 5, scale: 2 }),
    minSpendAmount: numeric("min_spend_amount", { precision: 10, scale: 2 }),
    // Scope holds the type-specific selection: store category IDs for
    // MARKDOWN_CATEGORY, SKU list for MARKDOWN_SKU, etc. listingIds +
    // autoTierKey are used by the automated stale-inventory sales.
    scope: jsonb("scope")
      .$type<{
        categoryIds?: string[];
        skus?: string[];
        listingIds?: string[];
        appliesToAll?: boolean;
        autoTierKey?: string;
      }>()
      .default({})
      .notNull(),
    startsAt: timestamp("starts_at").notNull(),
    endsAt: timestamp("ends_at").notNull(),
    lastError: text("last_error"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    statusIdx: index("ebay_sales_status_idx").on(t.status),
  })
);

// Audit log for sale operations (create, update, end). Useful for
// debugging eBay rejections and tracing what was sent.

export const ebaySaleAuditLog = pgTable("ebay_sale_audit_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  saleId: uuid("sale_id").references(() => ebaySales.id, {
    onDelete: "cascade",
  }),
  action: text("action").notNull(),
  success: boolean("success").notNull(),
  details: jsonb("details").$type<Record<string, unknown>>(),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Generic key-value settings store. First consumer: "ebaySaleTiers" —
// the configurable age-tier discounts for automated stale-inventory
// sales. Values are JSON; shape is owned by the reading module.

export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// OAuth tokens for the eBay Sell APIs (Marketing, Account, etc.). These
// require a different auth chain than the Auth'n'Auth user token used by
// the Trading API. Single-row table — id is always "singleton".

export const ebayOAuthTokens = pgTable("ebay_oauth_tokens", {
  id: text("id").primaryKey(),
  accessToken: text("access_token").notNull(),
  refreshToken: text("refresh_token").notNull(),
  accessTokenExpiresAt: timestamp("access_token_expires_at").notNull(),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at").notNull(),
  scope: text("scope").notNull(),
  ebayUsername: text("ebay_username"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Audit log of every eBay API operation we perform. Useful for debugging
// failed pushes and seeing what Claude has been doing on Todd's behalf.

export const ebaySyncLog = pgTable("ebay_sync_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  action: text("action").notNull(),
  itemId: text("item_id"),
  success: boolean("success").notNull(),
  itemCount: integer("item_count"),
  details: jsonb("details").$type<Record<string, unknown>>(),
  errorMessage: text("error_message"),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  endedAt: timestamp("ended_at"),
});

// ─── Phase eBay-1.1 — Auto-categorize ────────────────────────────────────────
// Replaces the manual review queue. Each "Run" pulls live "Other" listings
// from eBay, asks Claude for a categorization (with extra weight on Alabama-
// related categories), and pushes ReviseItem back to eBay — no approval step.
//
// Two phases per run:
//   "primary"   — move listings out of the "Other" store category 1
//   "secondary" — fill in a 2nd store category for items missing one
// (secondary only unlocks once primary count is 0)
//
// No persistent listings cache. Each row in ebayAutoCategorizations is a
// one-shot record of what happened to one listing during one run. Rows from
// previous runs are purged when a new run starts so the page always shows
// just the latest activity.

export const ebayAutoCategorizeRuns = pgTable(
  "ebay_auto_categorize_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    phase: text("phase", { enum: ["primary", "secondary"] }).notNull(),
    // "paused" = stopped on an eBay call-quota wall with the queue intact;
    // restarting after the limit resets resumes from queueIndex. (Drizzle
    // text enums are type-level only — no DB constraint, no migration.)
    status: text("status", {
      enum: ["running", "completed", "failed", "cancelled", "paused"],
    })
      .default("running")
      .notNull(),
    initialQueueCount: integer("initial_queue_count"), // count of items eligible at run start (live from eBay)
    // Snapshot of items to process — captured once at run start. Client
    // calls /advance to process one item at a time, incrementing queueIndex.
    queue: jsonb("queue")
      .$type<
        Array<{
          itemId: string;
          title: string;
          primaryImageUrl: string | null;
          price: string | null;
          storeCategory1Id: string | null;
          storeCategory2Id: string | null;
        }>
      >()
      .default([])
      .notNull(),
    queueIndex: integer("queue_index").default(0).notNull(),
    totalAttempted: integer("total_attempted").default(0).notNull(),
    totalApplied: integer("total_applied").default(0).notNull(),
    totalFailed: integer("total_failed").default(0).notNull(),
    totalSkipped: integer("total_skipped").default(0).notNull(),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at").defaultNow().notNull(),
    completedAt: timestamp("completed_at"),
  },
  (t) => ({
    statusIdx: index("ebay_auto_runs_status_idx").on(t.status),
    startedAtIdx: index("ebay_auto_runs_started_at_idx").on(t.startedAt),
  })
);

export const ebayAutoCategorizations = pgTable(
  "ebay_auto_categorizations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id")
      .notNull()
      .references(() => ebayAutoCategorizeRuns.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    title: text("title").notNull(),
    primaryImageUrl: text("primary_image_url"),
    price: numeric("price", { precision: 10, scale: 2 }),
    // Categorization decision
    pickedCategory1Id: text("picked_category_1_id"),
    pickedCategory1Name: text("picked_category_1_name"),
    pickedCategory2Id: text("picked_category_2_id"),
    pickedCategory2Name: text("picked_category_2_name"),
    isAlabamaPick: boolean("is_alabama_pick").default(false).notNull(),
    confidence: numeric("confidence", { precision: 4, scale: 3 }),
    reasoning: text("reasoning"),
    // Outcome
    outcome: text("outcome", {
      enum: ["applied", "ebay_failed", "ebay_ended", "claude_failed", "skipped"],
    }).notNull(),
    errorMessage: text("error_message"),
    decidedAt: timestamp("decided_at").defaultNow().notNull(),
  },
  (t) => ({
    runIdx: index("ebay_auto_cats_run_idx").on(t.runId),
    outcomeIdx: index("ebay_auto_cats_outcome_idx").on(t.outcome),
    decidedAtIdx: index("ebay_auto_cats_decided_at_idx").on(t.decidedAt),
  })
);

// ─── Phase 2D-2 — Social draft queue ─────────────────────────────────────────
// Persisted output of the social copy generator. One row per (generation,
// channel) pair. Source fields are denormalized so the queue page renders
// fast and survives source deletion. content is the per-channel JSON shape
// returned by Claude (see lib/social/channel-styles.ts ChannelOutput).

export const socialDrafts = pgTable(
  "social_drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Source — what this post is about. "sale" = a store-wide sale
    // announcement (monthly sale wizard), not tied to one item/haul.
    sourceType: text("source_type", { enum: ["haul", "item", "sale"] }).notNull(),
    sourceId: text("source_id").notNull(),
    sourceTitle: text("source_title").notNull(), // denormalized for list rendering
    sourceImage: text("source_image"),           // URL for thumbnail in queue
    // Phase 2D-3b: destination URL that adapters can attach to the
    // post (Pinterest's "link" field, etc.). Computed at draft-save time
    // so it survives even if the source's URL pattern changes later.
    sourceUrl: text("source_url"),
    // Generation grouping — all channels from one /generate call share this
    generationId: uuid("generation_id").notNull(),
    contentType: text("content_type", {
      enum: [
        "just-listed",
        "new-haul",
        "throwback",
        "just-sold",
        "sale-announcement",
      ],
    }).notNull(),
    channel: text("channel").notNull(), // ChannelKey ("instagram_feed", etc.)
    // Per-channel JSON content from Claude. Shape varies by channel:
    //   text-with-hashtags: { text, hashtags[] }
    //   text:               { text }
    //   story:              { overlay_text, cta }
    //   pinterest:          { title, description, board_suggestion }
    content: jsonb("content").$type<Record<string, unknown>>().notNull(),
    // Lifecycle
    status: text("status", {
      enum: ["draft", "scheduled", "posted", "skipped", "failed"],
    })
      .default("draft")
      .notNull(),
    scheduledFor: timestamp("scheduled_for"),
    postedAt: timestamp("posted_at"),
    notes: text("notes"),
    // Phase 2D-3: auto-posting tracking
    // Platform's own id for the published post (e.g. BlueSky URI, Pinterest pin id).
    postId: text("post_id"),
    // Publicly-clickable URL to the published post, for display in the queue.
    postUrl: text("post_url"),
    // Last error message if a post attempt failed.
    postError: text("post_error"),
    // How many times we've tried to post this draft (manual + cron combined).
    attemptCount: integer("attempt_count").default(0).notNull(),
    lastAttemptAt: timestamp("last_attempt_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    statusIdx: index("social_drafts_status_idx").on(t.status),
    scheduledForIdx: index("social_drafts_scheduled_for_idx").on(t.scheduledFor),
    generationIdIdx: index("social_drafts_generation_idx").on(t.generationId),
    channelIdx: index("social_drafts_channel_idx").on(t.channel),
  })
);

// ─── Phase 2D-3b — Pinterest OAuth + boards cache ────────────────────────────

// Single-row table storing Pinterest's OAuth tokens. Same singleton
// pattern as ebay_oauth_tokens — Todd's the only user.
export const pinterestOAuthTokens = pgTable("pinterest_oauth_tokens", {
  id: text("id").primaryKey(),
  accessToken: text("access_token").notNull(),
  refreshToken: text("refresh_token").notNull(),
  accessTokenExpiresAt: timestamp("access_token_expires_at").notNull(),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at").notNull(),
  scope: text("scope").notNull(),
  pinterestUsername: text("pinterest_username"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Cache of the user's Pinterest boards. Refreshed on demand from the
// settings page. The adapter matches Claude's board_suggestion against
// these names to pick where each pin goes.
export const pinterestBoards = pgTable(
  "pinterest_boards",
  {
    boardId: text("board_id").primaryKey(),
    name: text("name").notNull(),
    nameNormalized: text("name_normalized").notNull(), // lowercased for fuzzy match
    privacy: text("privacy"), // "public" | "secret" | "protected"
    pinCount: integer("pin_count"),
    isDefault: boolean("is_default").default(false).notNull(),
    lastSyncedAt: timestamp("last_synced_at").defaultNow().notNull(),
  },
  (t) => ({
    nameNormalizedIdx: index("pinterest_boards_name_normalized_idx").on(
      t.nameNormalized
    ),
    isDefaultIdx: index("pinterest_boards_is_default_idx").on(t.isDefault),
  })
);

// ─── Phase 2D-3c — Publer accounts cache + channel mapping ───────────────────
//
// Publer is a multi-channel scheduler we use for Instagram, Facebook, and
// X. The API key + workspace id live in env vars. This table caches the
// list of accounts the user has connected in Publer's UI, and records
// which of OUR ChannelKey values each account maps to. The adapter
// looks up the mapped account at post time.
//
// We don't unique the channel mapping at the DB level — the API code
// clears any existing mapping for a channel before setting a new one.

export const publerAccounts = pgTable(
  "publer_accounts",
  {
    accountId: text("account_id").primaryKey(),
    name: text("name").notNull(),
    provider: text("provider").notNull(), // "instagram" | "facebook" | "twitter" | etc.
    pictureUrl: text("picture_url"),
    /** One of our ChannelKey values, or null if not mapped. */
    mappedToChannel: text("mapped_to_channel"),
    lastSyncedAt: timestamp("last_synced_at").defaultNow().notNull(),
  },
  (t) => ({
    providerIdx: index("publer_accounts_provider_idx").on(t.provider),
    mappedToChannelIdx: index("publer_accounts_mapped_to_channel_idx").on(
      t.mappedToChannel
    ),
  })
);

// ─── Phase 4A — Newsletter subscribers ──────────────────────────────
//
// Email signup list for the monthly newsletter. Same hashed-token pattern
// as api_keys: we store SHA-256 hashes of the confirm and unsubscribe
// tokens, never the plaintext. The raw token only lives in the URL of
// the email we send.

export const newsletterSubscribers = pgTable(
  "newsletter_subscribers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Normalized to lowercase + trimmed at insert time so the unique
    // constraint works as expected.
    email: text("email").notNull().unique(),
    status: text("status", {
      enum: ["pending", "confirmed", "unsubscribed"],
    })
      .default("pending")
      .notNull(),
    confirmTokenHash: text("confirm_token_hash"),
    confirmTokenExpiresAt: timestamp("confirm_token_expires_at"),
    unsubscribeTokenHash: text("unsubscribe_token_hash").notNull(),
    /** Where the signup happened: "footer", "journal_post", etc. */
    source: text("source"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    confirmedAt: timestamp("confirmed_at"),
    unsubscribedAt: timestamp("unsubscribed_at"),
  },
  (t) => ({
    statusIdx: index("newsletter_subscribers_status_idx").on(t.status),
    confirmHashIdx: index("newsletter_subscribers_confirm_hash_idx").on(
      t.confirmTokenHash
    ),
    unsubHashIdx: index("newsletter_subscribers_unsub_hash_idx").on(
      t.unsubscribeTokenHash
    ),
  })
);


// ─── Phase 4B — Newsletter drafts ───────────────────────────────
//
// One row per monthly newsletter Todd works on. Claude generates two
// markdown flavors of each draft (email subscribers → cross-marketplace
// links; eBay subscribers → only eBay links for Seller Hub paste). The
// admin editor lets him refine subject + body for both flavors. Sending
// (Phase 4C) flips the status to "sent" and stamps sentAt.

export const newsletterDrafts = pgTable(
  "newsletter_drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    status: text("status", { enum: ["draft", "sent"] })
      .default("draft")
      .notNull(),
    /** Human-readable label, e.g. "June 2026 newsletter". */
    label: text("label").notNull(),
    /** Subject lines per flavor. */
    emailSubject: text("email_subject").notNull(),
    ebaySubject: text("ebay_subject").notNull(),
    /** Markdown body for each flavor; rendered to HTML at send time. */
    emailBody: text("email_body").notNull(),
    ebayBody: text("ebay_body").notNull(),
    /** Snapshot of the facts Claude was given so we can re-render or audit. */
    factsSnapshot: jsonb("facts_snapshot").$type<Record<string, unknown>>(),
    /** Counts surfaced to admin UI. */
    emailRecipientCount: integer("email_recipient_count"),
    generatedAt: timestamp("generated_at").defaultNow().notNull(),
    sentAt: timestamp("sent_at"),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    statusIdx: index("newsletter_drafts_status_idx").on(t.status),
    generatedAtIdx: index("newsletter_drafts_generated_at_idx").on(
      t.generatedAt
    ),
  })
);


// Per-recipient audit + idempotency for newsletter sends. Looked up at
// send time to skip subscribers we've already processed for this draft.

export const newsletterSendLog = pgTable(
  "newsletter_send_log",
  {
    draftId: uuid("draft_id")
      .notNull()
      .references(() => newsletterDrafts.id, { onDelete: "cascade" }),
    subscriberId: uuid("subscriber_id")
      .notNull()
      .references(() => newsletterSubscribers.id, { onDelete: "cascade" }),
    /** Denormalized so audit survives subscriber deletion. */
    email: text("email").notNull(),
    status: text("status", { enum: ["sent", "failed", "skipped"] }).notNull(),
    /** Resend's message id when sent. */
    resendId: text("resend_id"),
    error: text("error"),
    attemptedAt: timestamp("attempted_at").defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.draftId, t.subscriberId] }),
    draftIdx: index("newsletter_send_log_draft_idx").on(t.draftId),
    statusIdx: index("newsletter_send_log_status_idx").on(t.status),
  })
);

// ─── Haul drafts ──────────────────────────────────────────────────────────────
//
// Saved drafts of haul journal posts. Captures inputs (photos + acquisition
// story + photo notes + location) and optionally the Claude-generated
// narrative. A draft may have only inputs (Claude hasn't run yet) or inputs
// plus generated title/slug/excerpt/body. On publish, the draft is deleted —
// the published post lives on disk and can be re-edited via /admin/journal.
//
// Photos are stored inline as base64 in JSONB. Each draft save request must
// stay under Vercel's 4.5 MB body limit, so ~10 phone photos per save is the
// realistic ceiling. The client-side compression in /admin/draft already
// brings phone photos down to ~200-400 KB each.

export type HaulDraftImage = {
  base64: string;
  mediaType: string;
  fileName: string;
};

export const haulDrafts = pgTable(
  "haul_drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Human-readable label shown in the drafts list. */
    label: text("label").default("").notNull(),
    /** Captured photos: hero (the haul) and context (the source). */
    heroImages: jsonb("hero_images")
      .$type<HaulDraftImage[]>()
      .default([])
      .notNull(),
    contextImages: jsonb("context_images")
      .$type<HaulDraftImage[]>()
      .default([])
      .notNull(),
    /** Free-text inputs the seller captured. */
    acquisitionContext: text("acquisition_context").default("").notNull(),
    photoNotes: text("photo_notes").default("").notNull(),
    contextUrl: text("context_url").default("").notNull(),
    /** Location fields — same shape as the publish frontmatter. */
    city: text("city").default("").notNull(),
    state: text("state").default("Alabama").notNull(),
    vagueLocation: text("vague_location").default("").notNull(),
    /** Generated narrative — null until Claude has run on this draft. */
    title: text("title"),
    slug: text("slug"),
    excerpt: text("excerpt"),
    body: text("body"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    updatedAtIdx: index("haul_drafts_updated_at_idx").on(t.updatedAt),
  })
);

// ─── Expert Enhance portal — Phase 0 ─────────────────────────────────────────
//
// Queue-first batch mutation system for live eBay listings (ReviseItem only —
// never end-and-relist, so Nifty crosslinking stays intact). Phase 0 is the
// scaffolding: batches, jobs, AI call/cost logging, and a pricing lookup
// table. Op handlers arrive in Phases 1+.

/** All planned ops. Handlers are registered per-op in lib/enhance/ops.ts. */
export const ENHANCE_OPS = [
  "price_adjust", // Phase 1 — percent/flat delta with floor. No AI.
  "sku_rename", // Phase 1 — find/replace for bin consolidation. No AI.
  "item_specifics", // Phase 2 — structured extraction (Gemini Flash / GPT-4o-mini)
  "title_remix", // Phase 3 — expert-guide title rewrite (Haiku, cached prompt)
  "description_remix", // Phase 3 — expert-guide description rewrite (Sonnet, cached)
  "price_research", // Phase 4 — Agent Price Researcher reprice
  "price_wiggle", // Autorun — random ±cents around a stored anchor. No AI.
  "store_category", // Redistribute — set store category slots. No AI.
  "supply_reprice", // P5 — live supply snapshot -> raise/lower/hold. No AI.
  "shipping_policy", // SHIP-2 — move to another shipping policy (Standard Envelope). No AI.
] as const;
export type EnhanceOp = (typeof ENHANCE_OPS)[number];

/** Workbench action classes: "wiggles" freshen the listing cheaply… */
export const WIGGLE_OPS: EnhanceOp[] = [
  "price_adjust",
  "sku_rename",
  "price_wiggle",
  "store_category",
];
/** …"substantive changes" add real value via AI or comp research. */
export const SUBSTANTIVE_OPS: EnhanceOp[] = [
  "item_specifics",
  "title_remix",
  "description_remix",
  "price_research",
  "supply_reprice",
];

export const enhanceBatches = pgTable(
  "enhance_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    op: text("op", { enum: ENHANCE_OPS }).notNull(),
    status: text("status", {
      enum: ["pending", "running", "completed", "failed", "cancelled"],
    })
      .default("pending")
      .notNull(),
    /** Human-readable label shown in the batch list. */
    label: text("label").default("").notNull(),
    // Op-specific configuration: percent delta + floor for price_adjust,
    // find/replace strings for sku_rename, guide id + model override for
    // the remix ops, etc. Shape is owned by the op handler.
    config: jsonb("config").$type<Record<string, unknown>>().default({}).notNull(),
    /** Per-batch model override (A/B testing cheaper vs. better). Null = op default. */
    modelOverride: text("model_override"),
    totalJobs: integer("total_jobs").default(0).notNull(),
    completedJobs: integer("completed_jobs").default(0).notNull(),
    failedJobs: integer("failed_jobs").default(0).notNull(),
    skippedJobs: integer("skipped_jobs").default(0).notNull(),
    /** Pre-run estimate shown in the "this batch will cost ~$X, proceed?" gate. */
    estimatedCostUsd: numeric("estimated_cost_usd", { precision: 10, scale: 4 }),
    /** Running actual spend, accumulated from job costs as they complete. */
    actualCostUsd: numeric("actual_cost_usd", { precision: 10, scale: 4 })
      .default("0")
      .notNull(),
    errorMessage: text("error_message"),
    /** Low-priority batches (Autorun slices) only run when nothing normal
     *  is pending — so autorun never starves interactive work. */
    lowPriority: boolean("low_priority").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    startedAt: timestamp("started_at"),
    completedAt: timestamp("completed_at"),
  },
  (t) => ({
    statusIdx: index("enhance_batches_status_idx").on(t.status),
    createdAtIdx: index("enhance_batches_created_at_idx").on(t.createdAt),
  })
);

// ─── Autorun price bump ──────────────────────────────────────────────────────
//
// A standing background process that slowly cycles the whole inventory,
// nudging each price by a random ±amount around its stored anchor (see
// ebay_listings.price_anchor). One autorun active at a time. The cron tick
// refills low-priority price_wiggle slice batches while it runs; cycle
// bookkeeping lives here. See lib/enhance/autorun.ts.

export const enhanceAutoruns = pgTable(
  "enhance_autoruns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    status: text("status", {
      enum: ["running", "stopped", "completed"],
    })
      .default("running")
      .notNull(),
    /** Max absolute wiggle in dollars (e.g. 0.05 → ±5¢ around anchor). */
    amount: numeric("amount", { precision: 10, scale: 2 }).notNull(),
    /** Never price below this. */
    floor: numeric("floor", { precision: 10, scale: 2 }).default("0.99").notNull(),
    /** Per-item pacing: don't re-wiggle an item within this many days. */
    minDaysBetween: integer("min_days_between").default(4).notNull(),
    /** Stop after this many full passes through inventory. Null = run until stopped. */
    maxCycles: integer("max_cycles"),
    /** Completed full passes so far. */
    cycleCount: integer("cycle_count").default(0).notNull(),
    /** Items wiggled at/after this instant count toward the current cycle. */
    cycleStartedAt: timestamp("cycle_started_at").defaultNow().notNull(),
    /** Lifetime completed wiggles across all cycles (display only). */
    totalWiggled: integer("total_wiggled").default(0).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    stoppedAt: timestamp("stopped_at"),
  },
  (t) => ({
    statusIdx: index("enhance_autoruns_status_idx").on(t.status),
  })
);

// One row per listing per batch. before/after JSONB snapshots power the
// three-grain rollback (per item, per batch, per 24h session) in Phase 5 —
// captured from day one so history is complete when that UI lands.

export const enhanceJobs = pgTable(
  "enhance_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => enhanceBatches.id, { onDelete: "cascade" }),
    ebayItemId: text("ebay_item_id").notNull(),
    /** Denormalized for list rendering without joining ebay_listings. */
    sku: text("sku"),
    title: text("title"),
    status: text("status", {
      enum: ["pending", "running", "completed", "failed", "skipped"],
    })
      .default("pending")
      .notNull(),
    attemptCount: integer("attempt_count").default(0).notNull(),
    /** Field values before the mutation — only fields the op touches. */
    before: jsonb("before").$type<Record<string, unknown>>(),
    /** Field values after the mutation succeeded. */
    after: jsonb("after").$type<Record<string, unknown>>(),
    /** Op-specific result detail (AI reasoning, APR job id, etc.). */
    result: jsonb("result").$type<Record<string, unknown>>(),
    /** True once a rollback has restored this job's before snapshot. */
    rolledBack: boolean("rolled_back").default(false).notNull(),
    errorMessage: text("error_message"),
    costUsd: numeric("cost_usd", { precision: 10, scale: 6 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    startedAt: timestamp("started_at"),
    completedAt: timestamp("completed_at"),
  },
  (t) => ({
    batchIdx: index("enhance_jobs_batch_idx").on(t.batchId),
    statusIdx: index("enhance_jobs_status_idx").on(t.status),
    batchStatusIdx: index("enhance_jobs_batch_status_idx").on(t.batchId, t.status),
    itemIdx: index("enhance_jobs_item_idx").on(t.ebayItemId),
  })
);

// Every AI call and HTTP-service call in the enhance pipeline logs here,
// with cost computed at call time from ai_model_pricing. The dashboard's
// today/week/month spend widgets aggregate this table.

export const aiCallLog = pgTable(
  "ai_call_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Which op made the call ("title_remix"), or "adhoc" for one-offs. */
    op: text("op").notNull(),
    batchId: uuid("batch_id").references(() => enhanceBatches.id, {
      onDelete: "set null",
    }),
    jobId: uuid("job_id").references(() => enhanceJobs.id, {
      onDelete: "set null",
    }),
    /** "llm" = token-billed model call; "http_service" = request-billed (APR). */
    category: text("category", { enum: ["llm", "http_service"] }).notNull(),
    provider: text("provider").notNull(), // "anthropic" | "openai" | "gemini" | "apr"
    model: text("model").notNull(), // model string, or service tag like "research"
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    cacheReadTokens: integer("cache_read_tokens"),
    cacheWriteTokens: integer("cache_write_tokens"),
    /** For http_service rows — number of billable requests (usually 1). */
    requestCount: integer("request_count").default(1).notNull(),
    costUsd: numeric("cost_usd", { precision: 10, scale: 6 }).notNull(),
    durationMs: integer("duration_ms"),
    success: boolean("success").default(true).notNull(),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    createdAtIdx: index("ai_call_log_created_at_idx").on(t.createdAt),
    opIdx: index("ai_call_log_op_idx").on(t.op),
    providerModelIdx: index("ai_call_log_provider_model_idx").on(t.provider, t.model),
    batchIdx: index("ai_call_log_batch_idx").on(t.batchId),
  })
);

// Editable pricing lookup. Rates are USD per million tokens for llm rows;
// perRequestUsd for http_service rows. Code falls back to hardcoded
// defaults in lib/enhance/cost.ts when a (provider, model) pair is absent,
// and lazily seeds those defaults here so they're visible + editable.

export const aiModelPricing = pgTable(
  "ai_model_pricing",
  {
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    inputPerMTok: numeric("input_per_mtok", { precision: 10, scale: 4 }),
    outputPerMTok: numeric("output_per_mtok", { precision: 10, scale: 4 }),
    cacheReadPerMTok: numeric("cache_read_per_mtok", { precision: 10, scale: 4 }),
    cacheWritePerMTok: numeric("cache_write_per_mtok", { precision: 10, scale: 4 }),
    perRequestUsd: numeric("per_request_usd", { precision: 10, scale: 6 }),
    notes: text("notes"),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.provider, t.model] }),
  })
);

// ─── NextAuth tables (shape required by @auth/drizzle-adapter) ────────────────

export const users = pgTable("user", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name"),
  email: text("email").unique(),
  emailVerified: timestamp("emailVerified", { mode: "date" }),
  image: text("image"),
});

export const accounts = pgTable(
  "account",
  {
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").$type<AdapterAccountType>().notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("providerAccountId").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (account) => ({
    compoundKey: primaryKey({
      columns: [account.provider, account.providerAccountId],
    }),
  })
);

export const sessions = pgTable("session", {
  sessionToken: text("sessionToken").primaryKey(),
  userId: text("userId")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expires: timestamp("expires", { mode: "date" }).notNull(),
});

export const verificationTokens = pgTable(
  "verificationToken",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { mode: "date" }).notNull(),
  },
  (vt) => ({
    compoundKey: primaryKey({ columns: [vt.identifier, vt.token] }),
  })
);

// ─── The Ephemeral State orders ───────────────────────────────────────────────
// Orders placed through theephemeralstate.com's Stripe checkout (TES-2b).
// An order is created "pending" when the Checkout Session is opened and
// flipped to "paid" by the Stripe webhook, which also decrements mirror
// quantities. delistStatus drives the phase-3 flow: paid orders sit
// "pending" until the items are delisted from Nifty (manually via the
// admin orders page for now; Chrome-extension actuator later).

export const tesOrders = pgTable(
  "tes_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    stripeSessionId: text("stripe_session_id").unique(),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    /** pending | paid | canceled */
    status: text("status").default("pending").notNull(),
    email: text("email"),
    shippingName: text("shipping_name"),
    shippingAddress: jsonb("shipping_address"),
    subtotal: numeric("subtotal", { precision: 10, scale: 2 }).notNull(),
    shipping: numeric("shipping", { precision: 10, scale: 2 }).notNull(),
    total: numeric("total", { precision: 10, scale: 2 }).notNull(),
    governingShipClass: text("governing_ship_class").notNull(),
    freeShipping: boolean("free_shipping").default(false).notNull(),
    /** Coupon discount Stripe took off at checkout (invoice coupon codes). */
    discount: numeric("discount", { precision: 10, scale: 2 }),
    couponCode: text("coupon_code"),
    // GIFT-1 (migration 0074) adds gift_paid and gift_bought to this table.
    // They are deliberately NOT declared here: drizzle names every declared
    // column in its INSERTs and SELECTs, so declaring them would break the
    // ordinary checkout if the code were ever deployed before the migration.
    // lib/gift/checkout.ts reads and writes them with plain SQL.
    /** pending | done — has every item been delisted from Nifty? */
    delistStatus: text("delist_status").default("pending").notNull(),
    /**
     * Where the order was placed (Phase HIP-1): "tes" = theephemeralstate.com
     * Stripe checkout; "hip" = a HipPostcard sale ingested by the Hip poller;
     * "fia" = foundinalabama.com Stripe checkout (Phase FIA-SHOP-1).
     * Hip orders reuse this table so the delist queue, the extension and the
     * admin board work them without a second code path.
     */
    source: text("source").default("tes").notNull(),
    /** HipPostcard Sale (Order) id for source = "hip". */
    hipSaleId: integer("hip_sale_id"),
    /**
     * Phase SHIP-1 (Pirate Ship). Pirate Ship has no API, so orders go out
     * as a spreadsheet upload and tracking comes back as a spreadsheet
     * export. pirateExportedAt = last time this order was included in a
     * Pirate Ship CSV; tracking/shippedAt are filled from Pirate Ship's
     * shipment export (matched on the Order ID column = tes_orders.id).
     */
    pirateExportedAt: timestamp("pirate_exported_at"),
    trackingNumber: text("tracking_number"),
    carrier: text("carrier"),
    shippedAt: timestamp("shipped_at"),
    /**
     * Phase FIA-SHOP-1 (source = "fia"): the billable package weight the
     * weight-based quote charged for, and the USPS service it priced
     * ("media" = Media Mail, "ground" = Ground Advantage). The Pirate Ship
     * export uses this weight instead of the ship-class estimate.
     */
    packageWeightOz: numeric("package_weight_oz", { precision: 8, scale: 2 }),
    shipService: text("ship_service"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    paidAt: timestamp("paid_at"),
  },
  (t) => ({
    statusIdx: index("tes_orders_status_idx").on(t.status),
    delistIdx: index("tes_orders_delist_idx").on(t.delistStatus),
    sourceIdx: index("tes_orders_source_idx").on(t.source),
    shippedIdx: index("tes_orders_shipped_idx").on(t.shippedAt),
  })
);

export const tesOrderItems = pgTable(
  "tes_order_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => tesOrders.id, { onDelete: "cascade" }),
    /** eBay item id — the cross-system match key (SKUs are bin numbers). */
    itemId: text("item_id").notNull(),
    title: text("title").notNull(),
    sku: text("sku"),
    unitPrice: numeric("unit_price", { precision: 10, scale: 2 }).notNull(),
    quantity: integer("quantity").notNull(),
    shipClass: text("ship_class").notNull(),
    imageUrl: text("image_url"),
    /** Packed weight per unit used for the FIA quote (ounces); null for TES/Hip. */
    weightOz: numeric("weight_oz", { precision: 8, scale: 2 }),
  },
  (t) => ({
    orderIdx: index("tes_order_items_order_idx").on(t.orderId),
  })
);

// TES recategorize queue (Phase TES-RECAT). Items flagged from the
// theephemeralstate.com storefront (via the Chrome-extension overlay) as
// sitting in the wrong eBay Store Category slot(s). The durable fix must
// happen in NIFTY — the listing's source of truth — or the "Recreate"
// feature reverts it; a direct eBay ReviseItem is not enough. So rows sit
// here "pending" until the extension's actuator rewrites the Store
// categories field in Nifty's eBay section and reports back.
//
// old*/new* are category ids per slot; a null new means "slot unchanged".
// Replacements come either from Todd (mode manual) or from the same AI
// categorizer the admin tool uses (mode ai; fia-cheap gateway alias).

export const tesRecatQueue = pgTable(
  "tes_recat_queue",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** eBay item id — the cross-system match key (SKUs are bin numbers). */
    itemId: text("item_id").notNull(),
    /** Title snapshot — the actuator's Nifty search key. */
    title: text("title").notNull(),
    sku: text("sku"),
    oldCategory1Id: text("old_category_1_id"),
    oldCategory2Id: text("old_category_2_id"),
    newCategory1Id: text("new_category_1_id"),
    newCategory2Id: text("new_category_2_id"),
    /** manual | ai | mixed — how the replacements were chosen. */
    mode: text("mode").notNull(),
    aiConfidence: numeric("ai_confidence", { precision: 4, scale: 3 }),
    aiReasoning: text("ai_reasoning"),
    /** pending | done | manual | failed */
    status: text("status").default("pending").notNull(),
    note: text("note"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    completedAt: timestamp("completed_at"),
  },
  (t) => ({
    statusIdx: index("tes_recat_queue_status_idx").on(t.status),
    itemIdx: index("tes_recat_queue_item_idx").on(t.itemId),
  })
);

// ─── HipPostcard (Phase HIP-1) ────────────────────────────────────────────────
// HipPostcard is the fourth venue. Its listings are imported from eBay by
// Hip's own "Sync with eBay", so every Hip listing carries external_id =
// the eBay item id — the cross-system match key. These tables let the
// FIA app (a) know which Hip listing is which eBay item, (b) record every
// Hip sale it has seen and what it decided, and (c) log every write it
// makes to Hip or eBay on Hip's behalf. Todd's rule: Hip is the lowest-
// priority venue — on a double sale the HIP order is the one canceled.

/** Map of Hip listing id ↔ eBay item id, refreshed by the poller/sweep. */
export const hipListings = pgTable(
  "hip_listings",
  {
    hipId: integer("hip_id").primaryKey(),
    /** eBay item id (Hip's external_id when external_id_type is eBay). */
    externalId: text("external_id"),
    externalIdType: text("external_id_type"),
    privateId: text("private_id"),
    title: text("title").notNull(),
    price: numeric("price", { precision: 10, scale: 2 }),
    quantity: integer("quantity"),
    active: boolean("active").default(true).notNull(),
    closed: boolean("closed").default(false).notNull(),
    url: text("url"),
    hipUpdatedAt: timestamp("hip_updated_at"),
    lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
  },
  (t) => ({
    externalIdx: index("hip_listings_external_idx").on(t.externalId),
    activeIdx: index("hip_listings_active_idx").on(t.active),
  })
);

/**
 * Every Hip sale the poller has ingested. `decision` is the order-level
 * verdict (worst line wins):
 *   hip_wins     — eBay was still active; eBay ended + delist queued
 *   cancel_hip   — eBay already sold/ended; Todd cancels the Hip order
 *   manual_match — a line couldn't be tied to an eBay item id
 *   manual_qty   — multi-quantity line; delist would kill remaining stock
 *   unverified   — eBay couldn't be asked (API error); nothing automated
 *   mixed        — lines disagree; see `lines`
 * `lines` is the per-SaleListing detail (jsonb, see HipSaleLine in
 * lib/hip/ingest.ts). `handledAt` = Todd acknowledged it on the board.
 */
export const hipSales = pgTable(
  "hip_sales",
  {
    hipSaleId: integer("hip_sale_id").primaryKey(),
    buyerUsername: text("buyer_username"),
    buyerEmail: text("buyer_email"),
    total: numeric("total", { precision: 10, scale: 2 }),
    hipCreatedAt: timestamp("hip_created_at"),
    decision: text("decision").default("processing").notNull(),
    reason: text("reason"),
    lines: jsonb("lines").$type<unknown>(),
    tesOrderId: uuid("tes_order_id").references(() => tesOrders.id, {
      onDelete: "set null",
    }),
    handledAt: timestamp("handled_at"),
    processedAt: timestamp("processed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    decisionIdx: index("hip_sales_decision_idx").on(t.decision),
  })
);

/** Audit log of writes made for Hip: end_ebay, close_hip, decrement, … */
export const hipActions = pgTable(
  "hip_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").notNull(),
    hipSaleId: integer("hip_sale_id"),
    hipListingId: integer("hip_listing_id"),
    itemId: text("item_id"),
    ok: boolean("ok").notNull(),
    detail: text("detail"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    createdIdx: index("hip_actions_created_idx").on(t.createdAt),
    itemIdx: index("hip_actions_item_idx").on(t.itemId),
  })
);

// ─── Mail (Phase MAIL-1) ──────────────────────────────────────────────────────
// Addresses Todd assigns himself on foundinalabama.com / theephemeralstate.com.
// Delivery runs on Cloudflare Email Routing (both zones are on Cloudflare):
//   inbox   — rule → the "fia-inbox" Email Worker → POST /api/email/inbound,
//             stored in email_messages and read at /admin/mail
//   forward — native Cloudflare forward rule → forward_to (never touches us)
//   both    — worker rule; we store a copy and tell the worker to forward
// cf_rule_id links the row to its Cloudflare rule; sync_* records the last
// push so a failed Cloudflare call is visible and retryable on the page.

export const emailAddresses = pgTable(
  "email_addresses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Full lowercase address, e.g. "orders@theephemeralstate.com". */
    address: text("address").notNull().unique(),
    localPart: text("local_part").notNull(),
    domain: text("domain").notNull(),
    mode: text("mode", { enum: ["inbox", "forward", "both"] })
      .default("inbox")
      .notNull(),
    forwardTo: text("forward_to"),
    /** Todd's note: what the address is for ("eBay buyers", "auction houses"). */
    label: text("label"),
    enabled: boolean("enabled").default(true).notNull(),
    cfRuleId: text("cf_rule_id"),
    syncStatus: text("sync_status", { enum: ["pending", "ok", "error"] })
      .default("pending")
      .notNull(),
    syncError: text("sync_error"),
    syncedAt: timestamp("synced_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    domainIdx: index("email_addresses_domain_idx").on(t.domain),
  })
);

/**
 * Mail received through the Email Worker. raw_base64 keeps the original
 * RFC 822 message so attachments and the .eml download are always
 * recoverable; text/html bodies are pre-parsed for display. No delete in
 * the UI — archive only.
 */
export const emailMessages = pgTable(
  "email_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    addressId: uuid("address_id").references(() => emailAddresses.id, {
      onDelete: "set null",
    }),
    /** Envelope recipient — kept even if the address row is removed. */
    toAddress: text("to_address").notNull(),
    fromAddress: text("from_address"),
    fromName: text("from_name"),
    replyTo: text("reply_to"),
    subject: text("subject"),
    messageIdHeader: text("message_id_header"),
    sentAt: timestamp("sent_at"),
    receivedAt: timestamp("received_at").defaultNow().notNull(),
    textBody: text("text_body"),
    htmlBody: text("html_body"),
    attachments: jsonb("attachments")
      .$type<{ filename: string; mimeType: string; size: number }[]>()
      .default([])
      .notNull(),
    rawBase64: text("raw_base64"),
    rawSize: integer("raw_size"),
    /** Message was over the worker's size cap; only headers reached us. */
    truncated: boolean("truncated").default(false).notNull(),
    forwardedTo: text("forwarded_to"),
    readAt: timestamp("read_at"),
    archivedAt: timestamp("archived_at"),
  },
  (t) => ({
    receivedIdx: index("email_messages_received_idx").on(t.receivedAt),
    toIdx: index("email_messages_to_idx").on(t.toAddress),
    archivedIdx: index("email_messages_archived_idx").on(t.archivedAt),
  })
);

// ─── Item Registry (Phase REG-1) ──────────────────────────────────────────────
// One record per physical item, with every venue listing for it. Built from
// data the app already has (Nifty capture `items`, the eBay mirror
// `ebay_listings`, `hip_listings`) by lib/registry/sync.ts, and kept current
// by the hourly registry-sync cron plus the Nifty capture route. Additive:
// nothing else reads these tables yet. SKU stays a storage-bin code — the
// registry id is the item identity.

export const registryItems = pgTable(
  "registry_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** draft | live | sold | shipped | archived */
    status: text("status").default("live").notNull(),
    title: text("title").notNull(),
    titleNormalized: text("title_normalized").notNull(),
    /** Storage bin (the Nifty/eBay SKU field). Not unique. */
    binSku: text("bin_sku"),
    category: text("category"),
    isbn: text("isbn"),
    preIsbn: boolean("pre_isbn").default(false).notNull(),
    originCountry: text("origin_country"),
    /** Embargoed / restricted origin — kept off venues that prohibit it. */
    restrictedOrigin: boolean("restricted_origin").default(false).notNull(),
    /** items.id of the Nifty capture row, when there is one. */
    niftyItemRef: uuid("nifty_item_ref"),
    niftyId: text("nifty_id"),
    primaryEbayItemId: text("primary_ebay_item_id"),
    haulPostSlug: text("haul_post_slug"),
    /** Books (Phase 4e): the haul it came from (optional) and/or its own cost.
     *  Cost basis = unit_cost, else the haul's total split evenly. */
    acquisitionId: uuid("acquisition_id").references((): AnyPgColumn => acquisitions.id, { onDelete: "set null" }),
    unitCost: numeric("unit_cost", { precision: 10, scale: 2 }),
    soldAt: timestamp("sold_at"),
    soldOnVenue: text("sold_on_venue"),
    /** Inventory browser: Todd's own notes on the item (FIA only). */
    notes: text("notes"),
    /** Fields Todd edited in FIA (title, bin_sku, status) — the Nifty sync
     *  leaves these alone so his edit isn't overwritten an hour later. */
    fiaLocked: text("fia_locked").array().default(sql`'{}'::text[]`).notNull(),
    /** "Codes religious" (Revelry & Reverence): true puts the item in that
     *  store whatever its category (a Noah's Ark cookie jar); false means
     *  Todd looked and said no; null means nobody has looked.
     *  religiousSource: manual | backfill | generator. */
    isReligious: boolean("is_religious"),
    religiousSource: text("religious_source"),
    /** ebay_backfill | nifty_backfill | intake | manual */
    createdFrom: text("created_from").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    niftyRefUq: uniqueIndex("registry_items_nifty_ref_uq")
      .on(t.niftyItemRef)
      .where(sql`${t.niftyItemRef} IS NOT NULL`),
    ebayUq: uniqueIndex("registry_items_ebay_uq")
      .on(t.primaryEbayItemId)
      .where(sql`${t.primaryEbayItemId} IS NOT NULL`),
    statusIdx: index("registry_items_status_idx").on(t.status),
    binIdx: index("registry_items_bin_idx").on(t.binSku),
    titleNormIdx: index("registry_items_title_norm_idx").on(t.titleNormalized),
    acqIdx: index("registry_items_acquisition_idx").on(t.acquisitionId),
    haulSlugIdx: index("registry_items_haul_post_slug_idx").on(t.haulPostSlug),
    religiousIdx: index("registry_items_religious_idx")
      .on(t.isReligious)
      .where(sql`${t.isReligious} IS NOT NULL`),
  })
);

export const venueListings = pgTable(
  "venue_listings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    registryItemId: uuid("registry_item_id")
      .notNull()
      .references(() => registryItems.id, { onDelete: "cascade" }),
    /** ebay | mercari | poshmark | depop | whatnot | hip | etsy | tes | fia | … */
    venue: text("venue").notNull(),
    /** The venue's own listing id (URL-decoded). */
    venueListingId: text("venue_listing_id").notNull(),
    url: text("url"),
    /** live | sold | ended | unknown */
    status: text("status").default("unknown").notNull(),
    price: numeric("price", { precision: 10, scale: 2 }),
    /** ebay_sync | nifty_capture | hip_sync | manual | sale_email */
    linkSource: text("link_source").notNull(),
    /** exact | title | manual */
    linkConfidence: text("link_confidence").default("exact").notNull(),
    lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    venueIdUq: uniqueIndex("venue_listings_venue_id_uq").on(
      t.venue,
      t.venueListingId
    ),
    itemIdx: index("venue_listings_item_idx").on(t.registryItemId),
    venueStatusIdx: index("venue_listings_venue_status_idx").on(
      t.venue,
      t.status
    ),
  })
);

/** Matches the sync couldn't settle on its own. Open rows are recomputed on
 *  every sync; dismissed/resolved rows are left alone. */
export const registryReview = pgTable(
  "registry_review",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").notNull(),
    registryItemId: uuid("registry_item_id").references(() => registryItems.id, {
      onDelete: "cascade",
    }),
    detail: jsonb("detail").$type<Record<string, unknown>>().default({}).notNull(),
    /** open | resolved | dismissed */
    status: text("status").default("open").notNull(),
    resolvedBy: text("resolved_by"),
    resolvedAt: timestamp("resolved_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    kindItemUq: uniqueIndex("registry_review_kind_item_uq").on(
      t.kind,
      t.registryItemId
    ),
    statusIdx: index("registry_review_status_idx").on(t.status, t.kind),
  })
);

/** Per-venue connection state for the health view. */
export const venueStatus = pgTable("venue_status", {
  venue: text("venue").primaryKey(),
  /** connected | via_nifty | expired | suspended | disconnected */
  state: text("state").notNull(),
  note: text("note"),
  checkedAt: timestamp("checked_at").defaultNow().notNull(),
});

// ─── Sale detection (Phase SALES-1, shadow mode) ──────────────────────────────
// Every sale signal from every venue, tied to a registry item, plus the
// listings that SHOULD come down because of it and whether they did. Nothing
// here acts on a marketplace: Nifty keeps delisting; this records and scores
// it (lib/sales/pipeline.ts, /admin/sales).

export const saleEvents = pgTable(
  "sale_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** ebay_events | hip | stripe | email | manual */
    source: text("source").notNull(),
    /** eBay item id, Hip sale id, tes_order_items id, email_messages id. */
    sourceRef: text("source_ref").notNull(),
    /** Line within the source (bundles / multi-item orders). */
    line: integer("line").default(0).notNull(),
    /** Venue the item sold on: ebay | hip | tes | fia | mercari | poshmark | depop | whatnot */
    venue: text("venue").notNull(),
    venueListingId: text("venue_listing_id"),
    ebayItemId: text("ebay_item_id"),
    title: text("title"),
    titleTruncated: boolean("title_truncated").default(false).notNull(),
    price: numeric("price", { precision: 10, scale: 2 }),
    orderRef: text("order_ref"),
    soldAt: timestamp("sold_at"),
    detectedAt: timestamp("detected_at").defaultNow().notNull(),
    registryItemId: uuid("registry_item_id").references(() => registryItems.id, {
      onDelete: "set null",
    }),
    /** exact_id | ebay_id | title_exact | title_prefix | manual */
    matchMethod: text("match_method"),
    /** pending | matched | ambiguous | unmatched | duplicate | ignored */
    status: text("status").default("pending").notNull(),
    /** double_sale = the same item also sold on another venue. */
    flag: text("flag"),
    /** Registry ids the matcher couldn't choose between. */
    candidates: jsonb("candidates").$type<string[]>(),
    duplicateOf: uuid("duplicate_of"),
    /** Set once delist_plans rows were written for this sale. */
    plannedAt: timestamp("planned_at"),
    resolvedBy: text("resolved_by"),
    note: text("note"),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    sourceUq: uniqueIndex("sale_events_source_uq").on(t.source, t.sourceRef, t.line),
    statusIdx: index("sale_events_status_idx").on(t.status),
    itemIdx: index("sale_events_item_idx").on(t.registryItemId),
    detectedIdx: index("sale_events_detected_idx").on(t.detectedAt),
  })
);

export const delistPlans = pgTable(
  "delist_plans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    saleEventId: uuid("sale_event_id")
      .notNull()
      .references(() => saleEvents.id, { onDelete: "cascade" }),
    registryItemId: uuid("registry_item_id").references(() => registryItems.id, {
      onDelete: "set null",
    }),
    venue: text("venue").notNull(),
    venueListingId: text("venue_listing_id").notNull(),
    /** delist | end_ebay | close_hip | decrement */
    plannedAction: text("planned_action").notNull(),
    plannedAt: timestamp("planned_at").defaultNow().notNull(),
    /** pending | done | still_live | failed_nifty | unverified */
    outcome: text("outcome").default("pending").notNull(),
    outcomeAt: timestamp("outcome_at"),
    evidence: jsonb("evidence").$type<Record<string, unknown>>(),
    checkedAt: timestamp("checked_at"),
  },
  (t) => ({
    legUq: uniqueIndex("delist_plans_leg_uq").on(t.saleEventId, t.venue, t.venueListingId),
    outcomeIdx: index("delist_plans_outcome_idx").on(t.outcome),
    venueIdIdx: index("delist_plans_venue_id_idx").on(t.venue, t.venueListingId),
  })
);

/** One row per email_messages row the sale parser has looked at. */
export const saleEmailScans = pgTable("sale_email_scans", {
  messageId: uuid("message_id")
    .primaryKey()
    .references(() => emailMessages.id, { onDelete: "cascade" }),
  /** sale | nifty_alert | ignored | error */
  result: text("result").notNull(),
  detail: text("detail"),
  scannedAt: timestamp("scanned_at").defaultNow().notNull(),
});

/** Nifty's own failure notices — the benchmark's "Nifty missed it" signal. */
export const niftyAlerts = pgTable(
  "nifty_alerts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    messageId: uuid("message_id")
      .notNull()
      .unique()
      .references(() => emailMessages.id, { onDelete: "cascade" }),
    /** nifty_failed_delist | nifty_failed_adjust | nifty_reconnect */
    kind: text("kind").notNull(),
    title: text("title"),
    titleNormalized: text("title_normalized"),
    soldVenue: text("sold_venue"),
    /** [{ venue, reason }] */
    failed: jsonb("failed").$type<{ venue: string; reason: string }[]>().default([]).notNull(),
    /** Reconnect notices: the venue to reconnect. */
    venue: text("venue"),
    registryItemId: uuid("registry_item_id").references(() => registryItems.id, {
      onDelete: "set null",
    }),
    receivedAt: timestamp("received_at").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    receivedIdx: index("nifty_alerts_received_idx").on(t.receivedAt),
    titleIdx: index("nifty_alerts_title_idx").on(t.titleNormalized),
  })
);

// ─── Listing intake + drafts (Phase LIST-1) ───────────────────────────────────
// One draft per physical item on its way to becoming a listing. Created by
// "Send to listing" on the PC (PhotoXfer / Scans page / Scanroom) or by the
// manual lister in the admin, with a registry item created at the same
// moment — the item's id exists before any text is written, so drafts are
// never matched back by title or SKU. Photos are copies in R2; originals on
// the PC are never touched. Nothing here publishes anywhere.

export const listingDrafts = pgTable(
  "listing_drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    registryItemId: uuid("registry_item_id").references(() => registryItems.id, {
      onDelete: "set null",
    }),
    /** uploading | ready | generating | review | approved | in_nifty | published | sent_back | discarded */
    status: text("status").default("uploading").notNull(),
    /** scans | scanroom | photoxfer | estate | manual */
    source: text("source").notNull(),
    /** Stable id of the source item (PC folder path, …) — re-sends are idempotent. */
    sourceRef: text("source_ref"),
    /** Human label of where it came from ("scans2 / 19 Hello from ALASKA"). */
    sourceLabel: text("source_label"),
    /** What intake knew: size, planned SKU, SKU class, match confidence, … */
    facts: jsonb("facts").$type<Record<string, unknown>>().default({}).notNull(),
    /** Todd's notes for the writer (condition, story, anything known). */
    notes: text("notes"),
    titleHint: text("title_hint"),
    /** Storage bin (Planned SKU). */
    binSku: text("bin_sku"),
    weightOz: numeric("weight_oz", { precision: 8, scale: 2 }),
    quantity: integer("quantity").default(1).notNull(),
    // Listing content (written by the generator in LIST-2, or by hand).
    title: text("title"),
    description: text("description"),
    condition: text("condition"),
    conditionNote: text("condition_note"),
    ebayCategoryId: text("ebay_category_id"),
    ebayCategoryName: text("ebay_category_name"),
    itemSpecifics: jsonb("item_specifics").$type<Record<string, string | string[]>>(),
    price: numeric("price", { precision: 10, scale: 2 }),
    /** Per-venue overrides, e.g. { poshmark: 15 }. */
    venuePrices: jsonb("venue_prices").$type<Record<string, number>>(),
    /** hand | ai — who wrote the current content. */
    writtenBy: text("written_by"),
    reviewNote: text("review_note"),
    /** envelope | calculated | media — suggested eBay shipping policy (LIST-2). */
    shippingProfile: text("shipping_profile"),
    /** What the writer used and decided: tier, model, guides, confidence,
     *  price rationale, supply snapshot, flags, cost (LIST-2). */
    aiMeta: jsonb("ai_meta").$type<Record<string, unknown>>(),
    generationStartedAt: timestamp("generation_started_at"),
    generationError: text("generation_error"),
    approvedBy: text("approved_by"),
    /** Up to two eBay store category ids (LIST-3). */
    storeCategoryIds: jsonb("store_category_ids").$type<string[]>(),
    /** The Nifty draft created by the bridge (LIST-3), when it was sent,
     *  the last send error, and the bridge's warnings (fields it couldn't fill). */
    niftyItemId: text("nifty_item_id"),
    niftySentAt: timestamp("nifty_sent_at"),
    niftyError: text("nifty_error"),
    niftyWarnings: jsonb("nifty_warnings").$type<string[]>(),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
    approvedAt: timestamp("approved_at"),
  },
  (t) => ({
    sourceRefUq: uniqueIndex("listing_drafts_source_ref_uq")
      .on(t.source, t.sourceRef)
      .where(sql`${t.sourceRef} IS NOT NULL`),
    statusIdx: index("listing_drafts_status_idx").on(t.status, t.createdAt),
    itemIdx: index("listing_drafts_item_idx").on(t.registryItemId),
  })
);

export const draftPhotos = pgTable(
  "draft_photos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    draftId: uuid("draft_id")
      .notNull()
      .references(() => listingDrafts.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    /** cover | front | back | inside | detail | other */
    role: text("role"),
    storageKey: text("storage_key").notNull().unique(),
    url: text("url").notNull(),
    originalName: text("original_name"),
    sha256: text("sha256"),
    bytes: integer("bytes"),
    contentType: text("content_type").notNull(),
    /** Set once the object is confirmed in storage. */
    uploadedAt: timestamp("uploaded_at"),
    /** Rotation Todd applied on the draft page (0/90/180/270, clockwise).
     *  url then points at a rotated copy; original_url keeps the first one. */
    rotation: integer("rotation").default(0).notNull(),
    originalUrl: text("original_url"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    draftPosUq: uniqueIndex("draft_photos_draft_pos_uq").on(t.draftId, t.position),
  })
);

// ── AI runs (Phase LIST-2) ──────────────────────────────────────────────────
// One row per model call the listing writer makes (identify, write, retry),
// so models can later be compared on cost, confidence and sell-through.
// ai_call_log keeps the cross-app cost log; this table keeps the listing
// detail (tier, guides and their versions, confidence, the parsed output).
export const aiRuns = pgTable(
  "ai_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    draftId: uuid("draft_id").references(() => listingDrafts.id, { onDelete: "cascade" }),
    /** listing-writer */
    app: text("app").notNull(),
    /** identify | write */
    step: text("step").notNull(),
    /** simple | general | premium */
    tier: text("tier"),
    /** What was asked for, and what the gateway says actually ran. */
    model: text("model").notNull(),
    resolvedModel: text("resolved_model"),
    /** [{ id, version }] of the Expert Guides in the prompt. */
    guides: jsonb("guides").$type<Array<{ id: string; version: string | null }>>(),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    cacheReadTokens: integer("cache_read_tokens"),
    costUsd: numeric("cost_usd", { precision: 10, scale: 6 }),
    durationMs: integer("duration_ms"),
    confidence: numeric("confidence", { precision: 4, scale: 3 }),
    success: boolean("success").default(true).notNull(),
    error: text("error"),
    output: jsonb("output").$type<Record<string, unknown>>(),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    draftIdx: index("ai_runs_draft_idx").on(t.draftId, t.createdAt),
  })
);

// ── eBay category aspects cache (Phase LIST-3) ──────────────────────────────
// Item specifics each eBay category accepts, from the Taxonomy API
// (lib/ebay/taxonomy.ts). Refreshed when older than 30 days.
export const ebayCategoryAspects = pgTable("ebay_category_aspects", {
  categoryId: text("category_id").primaryKey(),
  aspects: jsonb("aspects").$type<unknown[]>().notNull(),
  fetchedAt: timestamp("fetched_at").defaultNow().notNull(),
});

// ── Fulfillment (Phase 4) ───────────────────────────────────────────────────
// The to-ship queue: one ship_order per package to send, built from
// sale_events (lib/fulfillment/queue.ts). Website orders and Hip sales group
// by their order; marketplace sales start as one order each until buyer
// capture (4b) can combine them. Nothing here is sent to any marketplace.
export const shipOrders = pgTable(
  "ship_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    venue: text("venue").notNull(),
    /** stripe:<tes_orders.id> | hip:<hip_sale_id> | sale:<sale_events.id> | ebay:<orderId> */
    orderKey: text("order_key").notNull(),
    venueOrderId: text("venue_order_id"),
    buyerName: text("buyer_name"),
    buyerUsername: text("buyer_username"),
    shipTo: jsonb("ship_to").$type<Record<string, unknown>>(),
    soldAt: timestamp("sold_at"),
    /** to_pick | packed | shipped | cancelled | merged (lines moved to merged_into) */
    status: text("status").default("to_pick").notNull(),
    /** From the venue's order when known (eBay Fulfillment API). */
    orderTotal: numeric("order_total", { precision: 10, scale: 2 }),
    shippingPaid: numeric("shipping_paid", { precision: 10, scale: 2 }),
    venueFees: numeric("venue_fees", { precision: 10, scale: 2 }),
    /** Sales tax the buyer paid (eBay order; Mercari sale email). Marketplaces collect and remit it. */
    salesTax: numeric("sales_tax", { precision: 10, scale: 2 }),
    /** Mercari's buyer protection fee, from the sale email. */
    buyerFee: numeric("buyer_fee", { precision: 10, scale: 2 }),
    /** Website orders: the coupon discount taken at checkout. */
    discount: numeric("discount", { precision: 10, scale: 2 }),
    /** Invoice stock line shelf Todd picked on the Ship page (COUPON-2b):
     *  a store category id, "store" for the whole store, or null = automatic. */
    pitchCategoryId: text("pitch_category_id"),
    /** COUPON-2c: a custom search for the stock line instead of a shelf —
     *  { site, q, category?, min?, max?, label? }. Wins over pitchCategoryId. */
    pitchSearch: jsonb("pitch_search").$type<{ site: "fia" | "tes"; q: string; category?: string | null; min?: number | null; max?: number | null; label?: string | null }>(),
    pickPrintedAt: timestamp("pick_printed_at"),
    invoicePrintedAt: timestamp("invoice_printed_at"),
    packedAt: timestamp("packed_at"),
    shippedAt: timestamp("shipped_at"),
    trackingNumber: text("tracking_number"),
    carrier: text("carrier"),
    /** What the postage cost Todd (books). Null = not entered. */
    shippingCost: numeric("shipping_cost", { precision: 10, scale: 2 }),
    mergedInto: uuid("merged_into"),
    note: text("note"),
    updatedBy: text("updated_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    keyUq: uniqueIndex("ship_orders_key_uq").on(t.venue, t.orderKey),
    statusIdx: index("ship_orders_status_idx").on(t.status, t.soldAt),
  })
);

export const shipOrderLines = pgTable(
  "ship_order_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => shipOrders.id, { onDelete: "cascade" }),
    saleEventId: uuid("sale_event_id").references(() => saleEvents.id, { onDelete: "set null" }),
    registryItemId: uuid("registry_item_id").references(() => registryItems.id, { onDelete: "set null" }),
    /** eBay legacy item id / venue line id, for lines that came from a venue order. */
    ebayItemId: text("ebay_item_id"),
    venueLineId: text("venue_line_id"),
    title: text("title"),
    binSku: text("bin_sku"),
    quantity: integer("quantity").default(1).notNull(),
    price: numeric("price", { precision: 10, scale: 2 }),
    imageUrl: text("image_url"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    saleUq: uniqueIndex("ship_order_lines_sale_uq").on(t.saleEventId),
    orderIdx: index("ship_order_lines_order_idx").on(t.orderId),
  })
);

/** "More from the same shelf" per package: the AI's answer and Todd's own
 *  picks (migration 0084, lib/shop/shelf-match.ts). */
export const invoiceMatches = pgTable("invoice_matches", {
  shipOrderId: uuid("ship_order_id").primaryKey(),
  /** What the answer was for; a changed order, shelf or search asks again. */
  matchKey: text("match_key"),
  about: text("about"),
  sure: boolean("sure"),
  picks: jsonb("picks").$type<Array<{ id: string; title: string }>>(),
  model: text("model"),
  matchedAt: timestamp("matched_at"),
  /** The four offered when Todd chose, and what he chose instead. */
  shown: jsonb("shown").$type<Array<{ id: string; title: string }>>(),
  chosen: jsonb("chosen").$type<Array<{ id: string; title: string }>>(),
  chosenAt: timestamp("chosen_at"),
});

/** Shipping given back when a buyer's separate orders went out in one package
 *  (migration 0083, lib/fulfillment/refunds.ts). A record only. */
export const shipRefunds = pgTable(
  "ship_refunds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    venue: text("venue").notNull(),
    buyerUsername: text("buyer_username"),
    buyerName: text("buyer_name"),
    orderIds: uuid("order_ids").array().notNull(),
    /** What each order paid when the refund was worked out: { id, ref, title, paid }[] */
    orders: jsonb("orders").$type<Array<{ id: string; ref: string | null; title: string; paid: number | null }>>().notNull(),
    shippingPaid: numeric("shipping_paid", { precision: 10, scale: 2 }).notNull(),
    shippingCost: numeric("shipping_cost", { precision: 10, scale: 2 }).notNull(),
    refund: numeric("refund", { precision: 10, scale: 2 }).notNull(),
    refundedOn: date("refunded_on").notNull(),
    /** Set when Todd removes the record; the row is kept. */
    voidedAt: timestamp("voided_at"),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    ordersIdx: index("ship_refunds_orders_idx").using("gin", t.orderIds),
    dayIdx: index("ship_refunds_day_idx").on(t.refundedOn),
  })
);

// ── Books (Phase 4e) ────────────────────────────────────────────────────────
// A haul / estate sale / auction lot: what was paid for a group of items.
// Items point at it from registry_items.acquisition_id (optional).
export const acquisitions = pgTable("acquisitions", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  acquiredOn: date("acquired_on"),
  /** estate_sale | auction | thrift | yard_sale | online | other */
  kind: text("kind"),
  totalCost: numeric("total_cost", { precision: 10, scale: 2 }),
  notes: text("notes"),
  /** The journal post for this haul (its URL slug). Items whose Nifty
   *  Private Notes carry that slug count toward this haul unless they
   *  were tied to a haul by hand. One books haul per journal post. */
  postSlug: text("post_slug"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => ({
  postSlugUq: uniqueIndex("acquisitions_post_slug_uq").on(t.postSlug).where(sql`${t.postSlug} IS NOT NULL`),
}));

// ── Shake-up (Phase 5a) ─────────────────────────────────────────────────────
// What the stale-inventory report did to an item and when, so the 180-day
// rhythm knows each item's last shake-up and which round comes next.
export const staleActions = pgTable(
  "stale_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ebayItemId: text("ebay_item_id").notNull(),
    registryItemId: uuid("registry_item_id"),
    /** rewrite | describe | markdown | bundle | skip */
    action: text("action").notNull(),
    batchId: uuid("batch_id"),
    note: text("note"),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    itemIdx: index("stale_actions_item_idx").on(t.ebayItemId, t.createdAt),
  })
);

// ── Ask the business (Phase 5b) ─────────────────────────────────────────────
// OAuth for the read-only FIA connector in the Claude app. Clients register
// themselves (Dynamic Client Registration); Todd approves each connection on
// /admin/connect while signed in. Only SHA-256 hashes of codes and tokens
// are stored.
export const mcpClients = pgTable("mcp_clients", {
  id: text("id").primaryKey(),
  name: text("name"),
  redirectUris: jsonb("redirect_uris").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const mcpTokens = pgTable(
  "mcp_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: text("client_id").notNull(),
    /** code | access | refresh */
    kind: text("kind").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    /** One approval = one grant; every code/access/refresh token of it shares this. */
    grantId: uuid("grant_id").notNull(),
    codeChallenge: text("code_challenge"),
    redirectUri: text("redirect_uri"),
    expiresAt: timestamp("expires_at").notNull(),
    usedAt: timestamp("used_at"),
    revokedAt: timestamp("revoked_at"),
    lastUsedAt: timestamp("last_used_at"),
    createdBy: text("created_by"),
    /** "read", or "read listings" when Todd let this connection write the
     *  listing drafts he sends to Claude. Same value on every token of a grant. */
    scope: text("scope").default("read").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    grantIdx: index("mcp_tokens_grant_idx").on(t.grantId),
  })
);

// ── Inventory browser ───────────────────────────────────────────────────────
// Every edit Todd makes to an item in FIA. Today edits stay in FIA; when FIA
// takes over from Nifty, a pusher sends unpushed edits to the venues the
// item is live on (pushed_at / push_result).
export const registryItemEdits = pgTable(
  "registry_item_edits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    registryItemId: uuid("registry_item_id").notNull(),
    /** title | bin_sku | status | notes | unit_cost | acquisition_id */
    field: text("field").notNull(),
    oldValue: text("old_value"),
    newValue: text("new_value"),
    editedBy: text("edited_by"),
    editedAt: timestamp("edited_at").defaultNow().notNull(),
    pushedAt: timestamp("pushed_at"),
    pushResult: jsonb("push_result"),
  },
  (t) => ({
    itemIdx: index("registry_item_edits_item_idx").on(t.registryItemId, t.editedAt),
  })
);

// ─── Lot pool (LIST-POOL) ────────────────────────────────────────────────────
// Pieces waiting to become part of a lot. "pooled" = a listing draft set
// aside in the LOTPOOL bin (not for sale anywhere); "candidate" = an item
// still listed on its own (stale inventory) suggested for a lot — it must be
// delisted everywhere (by hand, for now) before the lot is listed. Groups are
// lots being formed; "List this lot now" turns one into a lot draft.

export const lotGroups = pgTable("lot_groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** Postcards stay with postcards unless this is on. */
  allowMix: boolean("allow_mix").default(false).notNull(),
  /** forming | listed | dissolved */
  status: text("status").default("forming").notNull(),
  suggestedPrice: numeric("suggested_price", { precision: 10, scale: 2 }),
  reason: text("reason"),
  lotDraftId: uuid("lot_draft_id"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const lotPool = pgTable(
  "lot_pool",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** pooled | candidate */
    kind: text("kind").notNull(),
    /** waiting | in_lot | released */
    status: text("status").default("waiting").notNull(),
    draftId: uuid("draft_id"),
    registryItemId: uuid("registry_item_id"),
    groupId: uuid("group_id").references(() => lotGroups.id, { onDelete: "set null" }),
    title: text("title"),
    identification: text("identification"),
    isPostcard: boolean("is_postcard").default(false).notNull(),
    estValue: numeric("est_value", { precision: 10, scale: 2 }),
    photoUrl: text("photo_url"),
    note: text("note"),
    /** The bin it had before LOTPOOL (pooled), put back on release. */
    prevBin: text("prev_bin"),
    /** Todd has put it in the physical LOTPOOL bin. */
    movedAt: timestamp("moved_at"),
    /** Candidate: Todd confirmed it's delisted on every marketplace. */
    delistedAt: timestamp("delisted_at"),
    addedBy: text("added_by"),
    addedAt: timestamp("added_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    draftUq: uniqueIndex("lot_pool_draft_uq").on(t.draftId).where(sql`${t.draftId} IS NOT NULL AND ${t.status} = 'waiting'`),
    itemUq: uniqueIndex("lot_pool_item_uq").on(t.registryItemId).where(sql`${t.registryItemId} IS NOT NULL AND ${t.status} = 'waiting'`),
    groupIdx: index("lot_pool_group_idx").on(t.groupId),
  })
);

// ─── Invoice coupon codes (COUPON-1) ─────────────────────────────────────────
// One code per package, printed on its invoice; good once on either website
// (both check out through the same Stripe account, where it is a promotion
// code with max_redemptions 1 and an expiry). Percent and lifetime come from
// app_settings 'coupons' at issue time.
export const couponCodes = pgTable("coupon_codes", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(),
  percent: numeric("percent", { precision: 5, scale: 2 }).notNull(),
  shipOrderId: uuid("ship_order_id").unique(),
  venue: text("venue"),
  issuedAt: timestamp("issued_at").defaultNow().notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  stripeCouponId: text("stripe_coupon_id"),
  stripePromoId: text("stripe_promo_id"),
  /** Which site the code was pitched for (prefix FIA / TES); works on both. */
  site: text("site"),
  redeemedAt: timestamp("redeemed_at"),
  /** tes_orders.id of the order that used it */
  redeemedOrderId: uuid("redeemed_order_id"),
});

// ── Fix requests (FIX-1) ────────────────────────────────────────────────────
// Todd asks Claude to fix a written draft (one, or a batch with one note)
// before approving it. `before` is the draft as it was when he asked, so a
// fix can be undone; Claude's `summary` says what it changed.
export const listingFixes = pgTable(
  "listing_fixes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    draftId: uuid("draft_id")
      .notNull()
      .references(() => listingDrafts.id, { onDelete: "cascade" }),
    /** Same id on every fix made by one batch request. */
    groupId: uuid("group_id"),
    note: text("note").notNull(),
    topics: text("topics").array().default(sql`'{}'::text[]`).notNull(),
    /** open → done (Claude) → accepted | undone; or cancelled */
    status: text("status").default("open").notNull(),
    before: jsonb("before").notNull(),
    summary: text("summary"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    createdBy: text("created_by"),
    doneAt: timestamp("done_at"),
    doneBy: text("done_by"),
    resolvedAt: timestamp("resolved_at"),
  },
  (t) => ({
    draftIdx: index("listing_fixes_draft_idx").on(t.draftId),
    statusIdx: index("listing_fixes_status_idx").on(t.status),
  })
);

// Expert Guide learning loop (Phase 5c): which Expert Guide each sold or live
// item belongs to, so a guide can show Todd's own results next to the market
// survey. One row per registry item. guide_id NULL = "no guide covers this".
// method: keyword (the linker's guess; re-scored when guides change) |
// claude | manual (decided; never overwritten by the linker).
export const itemGuideLinks = pgTable(
  "item_guide_links",
  {
    registryItemId: uuid("registry_item_id")
      .primaryKey()
      .references(() => registryItems.id, { onDelete: "cascade" }),
    guideId: text("guide_id"),
    method: text("method").default("keyword").notNull(),
    score: integer("score").default(0).notNull(),
    /** The runner-up guide from another branch of the library, if any. */
    altGuideId: text("alt_guide_id"),
    /** false = a weak or missing keyword match that Claude or Todd should settle. */
    confident: boolean("confident").default(false).notNull(),
    linkedBy: text("linked_by"),
    linkedAt: timestamp("linked_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    guideIdx: index("item_guide_links_guide_idx").on(t.guideId),
    reviewIdx: index("item_guide_links_review_idx").on(t.confident, t.method),
  })
);

// ─── Lot Builder (LIST-BUILD) ────────────────────────────────────────────────
// A sort session: one batch of a single item type (LP records, sewing
// patterns…) that Todd already knows is lot material. Every piece is a
// listing draft (status "sorting") that keeps its own photos and a number
// that never changes. Claude identifies each piece through the connector,
// flags the ones to pull and sell alone or that need another photo, and
// proposes numbered lots; Todd adjusts and builds them (lib/listings/lot-build.ts).

export const lotBuilds = pgTable(
  "lot_builds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The sender's name for the batch (one Scans-page send = one key). */
    key: text("key").notNull(),
    name: text("name").notNull(),
    /** What the batch is, in Todd's words ("LP records"); routes the Expert Guides. */
    kind: text("kind"),
    /** open | closed */
    status: text("status").default("open").notNull(),
    /** lots (Lot Builder sort) | preview (Preview Mode: discard / lot pool / lot / single) */
    mode: text("mode").default("lots").notNull(),
    note: text("note"),
    /** Claude's summary of the sort plan. */
    planNote: text("plan_note"),
    plannedAt: timestamp("planned_at"),
    plannedBy: text("planned_by"),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({ keyUq: uniqueIndex("lot_builds_key_uq").on(t.key) })
);

export const lotBuildLots = pgTable(
  "lot_build_lots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    buildId: uuid("build_id")
      .notNull()
      .references(() => lotBuilds.id, { onDelete: "cascade" }),
    /** Stable lot number (the physical pile); never reused inside a build. */
    no: integer("no").notNull(),
    name: text("name").notNull(),
    reason: text("reason"),
    suggestedPrice: numeric("suggested_price", { precision: 10, scale: 2 }),
    guideId: text("guide_id"),
    /** proposed | built | dissolved */
    status: text("status").default("proposed").notNull(),
    lotDraftId: uuid("lot_draft_id"),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({ noUq: uniqueIndex("lot_build_lots_no_uq").on(t.buildId, t.no) })
);

export const lotBuildPieces = pgTable(
  "lot_build_pieces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    buildId: uuid("build_id")
      .notNull()
      .references(() => lotBuilds.id, { onDelete: "cascade" }),
    draftId: uuid("draft_id").notNull(),
    /** Piece number in the order sent; never changes. */
    n: integer("n").notNull(),
    /** sorting | in_lot (its lot was built) | pulled (sent on as a single) | removed */
    state: text("state").default("sorting").notNull(),
    identification: text("identification"),
    estValue: numeric("est_value", { precision: 10, scale: 2 }),
    /** lot | pull | need_photo */
    verdict: text("verdict"),
    reason: text("reason"),
    /** For need_photo: exactly what to photograph. */
    photoRequest: text("photo_request"),
    lotNo: integer("lot_no"),
    /** Todd placed or overruled this piece: Claude's later passes leave it alone. */
    locked: boolean("locked").default(false).notNull(),
    lookedAt: timestamp("looked_at"),
    /** How many photos the piece had when Claude last looked. */
    photosSeen: integer("photos_seen").default(0).notNull(),
    decidedBy: text("decided_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    nUq: uniqueIndex("lot_build_pieces_n_uq").on(t.buildId, t.n),
    draftUq: uniqueIndex("lot_build_pieces_draft_uq").on(t.draftId),
  })
);

// ── Customer-communication hub (Phase COMMS-1) ──────────────────────────────
// One case per buyer conversation (eBay conversation id; later, one per
// buyer + order on the email-only venues), with every message on it.
// Message bodies live here only — never in the repo (it is public).
export const commsCases = pgTable(
  "comms_cases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    venue: text("venue").notNull(),
    /** message | ebay_notice (FROM_EBAY) — offers, cases etc. join in later phases. */
    kind: text("kind").default("message").notNull(),
    /** needs_reply | waiting | resolved */
    state: text("state").default("needs_reply").notNull(),
    buyerUsername: text("buyer_username"),
    title: text("title"),
    /** The venue's own thread id (eBay conversationId). */
    venueThreadId: text("venue_thread_id").notNull(),
    /** listing | order … and its id, when the venue ties the thread to one. */
    refType: text("ref_type"),
    refId: text("ref_id"),
    /** Newest message id seen from the venue — a change means "fetch the thread". */
    latestVenueMessageId: text("latest_venue_message_id"),
    lastInboundAt: timestamp("last_inbound_at"),
    lastOutboundAt: timestamp("last_outbound_at"),
    lastMessageAt: timestamp("last_message_at"),
    preview: text("preview"),
    unread: integer("unread").default(0).notNull(),
    /** Nearest deadline, when one is known (later phases). */
    dueAt: timestamp("due_at"),
    snoozeUntil: timestamp("snooze_until"),
    resolvedAt: timestamp("resolved_at"),
    /** A reply prepared for Todd to review (by Claude through the connector, or Quick draft). */
    draftText: text("draft_text"),
    draftBy: text("draft_by"),
    draftAt: timestamp("draft_at"),
    /** Where to read/answer this on the venue (email-only venues). */
    openUrl: text("open_url"),
    /** Extension reads (COMMS-4): what the venue's list last showed, and when the conversation was last read in full. */
    extSig: text("ext_sig"),
    extCheckedAt: timestamp("ext_checked_at"),
    note: text("note"),
    updatedBy: text("updated_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    threadUq: uniqueIndex("comms_cases_thread_uq").on(t.venue, t.venueThreadId),
    stateIdx: index("comms_cases_state_idx").on(t.state, t.lastMessageAt),
    buyerIdx: index("comms_cases_buyer_idx").on(t.buyerUsername),
  })
);

export const commsMessages = pgTable(
  "comms_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    caseId: uuid("case_id")
      .notNull()
      .references(() => commsCases.id, { onDelete: "cascade" }),
    /** ebay_api | email | portal | extension */
    source: text("source").notNull(),
    /** in | out */
    direction: text("direction").notNull(),
    venueMessageId: text("venue_message_id").notNull(),
    sender: text("sender"),
    subject: text("subject"),
    body: text("body"),
    media: jsonb("media").$type<{ name?: string; type?: string; url?: string }[]>().default([]).notNull(),
    sentAt: timestamp("sent_at"),
    sentBy: text("sent_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    msgUq: uniqueIndex("comms_messages_venue_uq").on(t.caseId, t.venueMessageId),
    caseIdx: index("comms_messages_case_idx").on(t.caseId, t.sentAt),
  })
);

// Replies Todd approved for a venue with no API (COMMS-4). Approved anywhere
// (phone included); carried out by the Chrome extension at his desk.
export const commsActions = pgTable(
  "comms_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    caseId: uuid("case_id")
      .notNull()
      .references(() => commsCases.id, { onDelete: "cascade" }),
    /** send_reply — offers join in a later phase. */
    type: text("type").default("send_reply").notNull(),
    venue: text("venue").notNull(),
    body: text("body").notNull(),
    /** queued | sending | sent | failed | cancelled. "sending" is never handed out twice. */
    status: text("status").default("queued").notNull(),
    approvedBy: text("approved_by"),
    approvedAt: timestamp("approved_at").defaultNow().notNull(),
    startedAt: timestamp("started_at"),
    finishedAt: timestamp("finished_at"),
    attempts: integer("attempts").default(0).notNull(),
    note: text("note"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    statusIdx: index("comms_actions_status_idx").on(t.status, t.approvedAt),
    caseIdx: index("comms_actions_case_idx").on(t.caseId, t.createdAt),
  })
);

// Every buyer offer the rule has looked at (COMMS-5), once: what was offered,
// the prices it was judged against, what the rule said and what was done.
// The audit trail for automatic acceptances, and what stops a second answer.
export const commsOffers = pgTable(
  "comms_offers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    venue: text("venue").notNull(),
    venueOfferId: text("venue_offer_id").notNull(),
    /** eBay item id. */
    itemRef: text("item_ref"),
    title: text("title"),
    buyer: text("buyer"),
    /** Per item. */
    amount: numeric("amount", { precision: 10, scale: 2 }).notNull(),
    quantity: integer("quantity").default(1).notNull(),
    asking: numeric("asking", { precision: 10, scale: 2 }),
    original: numeric("original", { precision: 10, scale: 2 }),
    listedAt: timestamp("listed_at"),
    floor: numeric("floor", { precision: 10, scale: 2 }),
    /** accept | leave — what the rule said. */
    verdict: text("verdict").notNull(),
    reason: text("reason"),
    /** open | accepting | accepted | declined | failed | gone */
    status: text("status").default("open").notNull(),
    actedBy: text("acted_by"),
    actedAt: timestamp("acted_at"),
    error: text("error"),
    expiresAt: timestamp("expires_at"),
    caseId: uuid("case_id").references(() => commsCases.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    offerIdx: uniqueIndex("comms_offers_venue_offer_idx").on(t.venue, t.venueOfferId),
    statusIdx: index("comms_offers_status_idx").on(t.status, t.createdAt),
    caseIdx: index("comms_offers_case_idx").on(t.caseId),
  })
);

// Every marketplace notification email the hub has looked at (COMMS-2):
// the "already handled" marker, and — for the ones that need no reply —
// the Activity feed (likes digests, ship reminders, payouts).
export const commsEmailLog = pgTable(
  "comms_email_log",
  {
    messageId: uuid("message_id")
      .primaryKey()
      .references(() => emailMessages.id, { onDelete: "cascade" }),
    venue: text("venue").notNull(),
    kind: text("kind").notNull(),
    attention: boolean("attention").default(false).notNull(),
    username: text("username"),
    title: text("title"),
    amount: numeric("amount", { precision: 10, scale: 2 }),
    caseId: uuid("case_id").references(() => commsCases.id, { onDelete: "set null" }),
    at: timestamp("at"),
    scannedAt: timestamp("scanned_at").defaultNow().notNull(),
  },
  (t) => ({
    feedIdx: index("comms_email_log_feed_idx").on(t.attention, t.at),
  })
);

// The inbox's Junk button (JUNK-1, migration 0082). See lib/comms/junk.ts.
// Kept in tables of their own: the inbox reads none of these until they exist.
export const commsJunkRules = pgTable(
  "comms_junk_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    venue: text("venue").notNull(),
    /** Sender address; "" = any sender at that marketplace. */
    sender: text("sender").default("").notNull(),
    /** Tidied subject, * where the wording varies. */
    pattern: text("pattern").notNull(),
    /** on | off | suggested (by Claude, waiting on Todd) | dismissed */
    status: text("status").default("on").notNull(),
    /** todd | claude */
    origin: text("origin").default("todd").notNull(),
    reason: text("reason"),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({ ruleUq: uniqueIndex("comms_junk_rules_uq").on(t.venue, t.sender, t.pattern) })
);

/** What Todd marked as junk: the examples Claude learns from. */
export const commsJunkSamples = pgTable(
  "comms_junk_samples",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    caseId: uuid("case_id").notNull().references(() => commsCases.id, { onDelete: "cascade" }),
    venue: text("venue").notNull(),
    kind: text("kind").notNull(),
    sender: text("sender").default("").notNull(),
    subject: text("subject"),
    excerpt: text("excerpt"),
    ruleId: uuid("rule_id").references(() => commsJunkRules.id, { onDelete: "set null" }),
    markedBy: text("marked_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    reviewedAt: timestamp("reviewed_at"),
    reviewNote: text("review_note"),
  },
  (t) => ({ caseUq: uniqueIndex("comms_junk_samples_case_uq").on(t.caseId) })
);

/** What a filter has caught, so it can be checked and put back. */
export const commsJunkHits = pgTable(
  "comms_junk_hits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ruleId: uuid("rule_id").notNull().references(() => commsJunkRules.id, { onDelete: "cascade" }),
    messageId: uuid("message_id").references(() => emailMessages.id, { onDelete: "cascade" }),
    caseId: uuid("case_id").references(() => commsCases.id, { onDelete: "cascade" }),
    subject: text("subject"),
    at: timestamp("at").defaultNow().notNull(),
  },
  (t) => ({
    messageUq: uniqueIndex("comms_junk_hits_message_uq").on(t.messageId),
    caseUq: uniqueIndex("comms_junk_hits_case_uq").on(t.caseId),
    ruleIdx: index("comms_junk_hits_rule_idx").on(t.ruleId, t.at),
  })
);

// ─── GIFT-1: gift certificates (migration 0074) ─────────────────────────────
// Stored money, not a discount. balance_cents is what can be spent right
// now (amounts held by an open checkout are already taken out of it);
// gift_card_tx is the record of every change. See lib/gift/.
export const giftCards = pgTable(
  "gift_cards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** GIFT + 12 characters, stored without dashes. */
    code: text("code").notNull().unique(),
    /** The store it was bought on (branding only; it spends on all three). */
    site: text("site").notNull(),
    amountCents: integer("amount_cents").notNull(),
    balanceCents: integer("balance_cents").notNull(),
    /** pending (not paid yet) | active | held (Todd is checking it) | void */
    status: text("status").default("pending").notNull(),
    buyerName: text("buyer_name"),
    buyerEmail: text("buyer_email"),
    recipientName: text("recipient_name"),
    recipientEmail: text("recipient_email"),
    fromName: text("from_name"),
    message: text("message"),
    /** email | mail (a printed certificate Todd posts) */
    delivery: text("delivery").default("email").notNull(),
    mailTo: jsonb("mail_to"),
    /** Email it on this day (US Central) instead of at once. */
    sendOn: date("send_on"),
    /** tes_orders.id of the order that bought it. */
    sourceOrderId: uuid("source_order_id"),
    issuedAt: timestamp("issued_at"),
    expiresAt: timestamp("expires_at"),
    recipientSentAt: timestamp("recipient_sent_at"),
    buyerSentAt: timestamp("buyer_sent_at"),
    mailedAt: timestamp("mailed_at"),
    /** Why it is held or was voided. */
    note: text("note"),
    /** Migration 0075: the Resend email that carried the code, and what
     *  became of it (delivered, bounced, …), checked by /api/cron/gift. */
    recipientEmailId: text("recipient_email_id"),
    deliveryStatus: text("delivery_status"),
    deliveryCheckedAt: timestamp("delivery_checked_at"),
    bouncedAt: timestamp("bounced_at"),
    bounceAlertAt: timestamp("bounce_alert_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    statusIdx: index("gift_cards_status_idx").on(t.status, t.createdAt),
    orderIdx: index("gift_cards_order_idx").on(t.sourceOrderId),
  })
);

export const giftCardTx = pgTable(
  "gift_card_tx",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cardId: uuid("card_id").notNull(),
    /** issue | hold | redeem | released | refund | void | adjust */
    kind: text("kind").notNull(),
    /** Always positive; the kind says which way it moved the balance. */
    amountCents: integer("amount_cents").notNull(),
    /** tes_orders.id the hold / redemption / refund belongs to. */
    orderId: uuid("order_id"),
    holdExpiresAt: timestamp("hold_expires_at"),
    /** On a redeem row (migration 0076): how much of it has been put back. */
    refundedCents: integer("refunded_cents").default(0).notNull(),
    note: text("note"),
    at: timestamp("at").defaultNow().notNull(),
  },
  (t) => ({
    cardIdx: index("gift_card_tx_card_idx").on(t.cardId, t.at),
    orderIdx: index("gift_card_tx_order_idx").on(t.orderId),
  })
);

/** GIFT-1 (migration 0076): wrong gift certificate codes typed, by visitor
 *  (a hash of the address), so guessing can be slowed. lib/gift/limit.ts. */
export const giftCodeTries = pgTable(
  "gift_code_tries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ipHash: text("ip_hash").notNull(),
    at: timestamp("at").defaultNow().notNull(),
  },
  (t) => ({ ipIdx: index("gift_code_tries_ip_idx").on(t.ipHash, t.at) })
);

// eBay Store newsletters prepared in FIA (migration 0077). A row reaches
// eBay only when Todd approves it; see lib/ebay/newsletters.ts.
export const ebayNewsletters = pgTable(
  "ebay_newsletters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** eBay's campaign type: ITEM_SHOWCASE, WELCOME, … */
    type: text("type").notNull(),
    /** draft | scheduled | cancelled | failed */
    status: text("status").default("draft").notNull(),
    subject: text("subject").default("").notNull(),
    message: text("message").default("").notNull(),
    audienceCodes: jsonb("audience_codes").$type<string[]>().default([]).notNull(),
    itemIds: jsonb("item_ids").$type<string[]>().default([]).notNull(),
    categoryId: text("category_id"),
    haulSlug: text("haul_slug"),
    scheduleAt: timestamp("schedule_at"),
    ebayCampaignId: text("ebay_campaign_id"),
    ebayStatus: text("ebay_status"),
    lastError: text("last_error"),
    approvedAt: timestamp("approved_at"),
    cancelledAt: timestamp("cancelled_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    statusIdx: index("ebay_newsletters_status_idx").on(t.status, t.scheduleAt),
  })
);

// "In a scene" photos for Todd's own sites (migration 0078, docs/SCENES.md).
// One row per listing draft: a finished photo, or why there isn't one.
export const scenePhotos = pgTable(
  "scene_photos",
  {
    draftId: uuid("draft_id")
      .primaryKey()
      .references(() => listingDrafts.id, { onDelete: "cascade" }),
    /** ready | none (no scene suits it) | held (true size unsure) | error */
    status: text("status").notNull(),
    family: text("family"),
    sceneId: text("scene_id"),
    url: text("url"),
    width: integer("width"),
    height: integer("height"),
    /** True sizes of the pieces shown, in inches: [[5.5, 3.5], …]. */
    sizes: jsonb("sizes").$type<Array<[number, number]>>().default([]).notNull(),
    /** Pieces in the listing (a lot of 8 shows six). */
    pieces: integer("pieces").default(1).notNull(),
    reason: text("reason"),
    /** SCENES_VERSION when made; raising it remakes every photo. */
    version: integer("version").notNull(),
    /** Todd hid this one. */
    hidden: boolean("hidden").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    statusIdx: index("scene_photos_status_idx").on(t.status, t.updatedAt),
  })
);

/** Scene photos for older postcards, by eBay listing (migration 0079). */
export const scenePhotosOlder = pgTable(
  "scene_photos_older",
  {
    itemId: text("item_id").primaryKey(),
    status: text("status").notNull(),
    family: text("family"),
    sceneId: text("scene_id"),
    url: text("url"),
    width: integer("width"),
    height: integer("height"),
    sizes: jsonb("sizes").$type<Array<[number, number]>>().default([]).notNull(),
    /** scan (measured) | stated (in the listing) | standard | continental */
    sizeFrom: text("size_from"),
    reason: text("reason"),
    /** Fingerprint of the listing's photo and text; a change remakes it. */
    source: text("source").notNull(),
    version: integer("version").notNull(),
    hidden: boolean("hidden").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    statusIdx: index("scene_photos_older_status_idx").on(t.status, t.updatedAt),
  }),
);

/** Sold pieces for the category pages (migration 0080, lib/shop/sold.ts). */
export const soldItems = pgTable(
  "sold_items",
  {
    registryItemId: uuid("registry_item_id").primaryKey(),
    title: text("title").notNull(),
    category1Id: text("category_1_id").notNull(),
    category2Id: text("category_2_id"),
    /** The marketplace's photo, and our own copy once it is made. */
    imageUrl: text("image_url").notNull(),
    photoUrl: text("photo_url"),
    photoTries: integer("photo_tries").default(0).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    cat1Idx: index("sold_items_category_1_idx").on(t.category1Id),
    cat2Idx: index("sold_items_category_2_idx").on(t.category2Id),
  }),
);
